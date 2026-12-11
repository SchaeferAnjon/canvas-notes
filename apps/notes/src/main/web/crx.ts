/**
 * Chrome 插件包（.crx，第 3 版）：拆出里面的 zip，验签名。
 * 格式照 Chromium 的 components/crx_file/crx3.proto：
 *   "Cr24" | 版本 3（uint32 LE）| 头长（uint32 LE）| 头（protobuf CrxFileHeader）| zip
 *   CrxFileHeader：2 = sha256_with_rsa 证明（可以几个），3 = sha256_with_ecdsa 证明，10000 = signed_header_data（SignedData：1 = crx_id，16 字节）
 *   证明 AsymmetricKeyProof：1 = 公钥（SPKI DER），2 = 签名
 *   签的内容："CRX3 SignedData\0" + uint32 LE(signed_header_data 长度) + signed_header_data + zip
 * 插件 id 是开发者公钥 SHA-256 的前 16 字节，每半字节写成 a-p。要有一份证明的公钥正好算出这个 id，且它的签名对得上；
 * 每一份证明的签名都要对（应用商店自己的那份也一样）。
 * 从商店来的包（商店页点安装、自动更新、第一次启动自动装，见 chrome-store.ts）还要带 Chrome 应用商店自己的签名：
 * 照 Chromium 的 VerifierFormat::CRX3_WITH_PUBLISHER_PROOF，有一份证明的公钥 SHA-256 等于 PUBLISHER_KEY_HASH。
 */
import { createHash, verify } from 'node:crypto'

/**
 * Chrome 应用商店的公钥（SPKI DER）的 SHA-256。出处：Chromium components/crx_file/crx_verifier.cc 的 kPublisherKeyHash
 * （https://source.chromium.org/chromium/chromium/src/+/main:components/crx_file/crx_verifier.cc）。
 * 商店下的包里那份 ECDSA 证明的公钥就是它（2026-12-11 拿沉浸式翻译、AdBlock、Global Speed 三个真包核过）。
 */
export const PUBLISHER_KEY_HASH = '61f7f2a6bfcf74cd0bc1fe2497cc9b04254c658f79f2145392867ea8366367cf'

/** 公钥（SPKI DER）→ 插件 id */
export function extensionId(spki: Buffer): string {
  return [...createHash('sha256').update(spki).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')
}

interface Field {
  no: number
  bytes: Buffer
}

/** 只认长度前缀（wire type 2）的字段，别的类型跳过 */
function fields(buf: Buffer): Field[] {
  const out: Field[] = []
  let p = 0
  const varint = () => {
    let v = 0
    let shift = 0
    for (;;) {
      if (p >= buf.length) throw new Error('插件包的头坏了')
      const b = buf[p++]!
      v += (b & 0x7f) * 2 ** shift
      if (!(b & 0x80)) return v
      shift += 7
      if (shift > 49) throw new Error('插件包的头坏了')
    }
  }
  while (p < buf.length) {
    const key = varint()
    const no = Math.floor(key / 8)
    const type = key & 7
    if (type === 2) {
      const len = varint()
      if (p + len > buf.length) throw new Error('插件包的头坏了')
      out.push({ no, bytes: buf.subarray(p, p + len) })
      p += len
    } else if (type === 0) varint()
    else if (type === 1) p += 8
    else if (type === 5) p += 4
    else throw new Error('插件包的头坏了')
  }
  return out
}

export interface Crx {
  id: string
  /** 开发者公钥（base64 的 SPKI DER）：写进 manifest 的 key，加载后的 id 才和商店里一样 */
  key: string
  zip: Buffer
}

/**
 * 拆开、验签名；expectId 给了就要对得上。publishers 给了（公钥 SHA-256 的十六进制）：要有一份证明的公钥是其中之一，
 * 从商店来的包传 [PUBLISHER_KEY_HASH]（chrome-store.ts 的 storePublishers）
 */
export function readCrx(buf: Buffer, expectId?: string, publishers?: readonly string[]): Crx {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'Cr24') throw new Error('不是 Chrome 插件包（.crx）')
  const version = buf.readUInt32LE(4)
  if (version !== 3) throw new Error(`插件包是第 ${version} 版格式，只认第 3 版`)
  const headerLen = buf.readUInt32LE(8)
  if (12 + headerLen > buf.length) throw new Error('插件包不完整')
  const header = buf.subarray(12, 12 + headerLen)
  const zip = buf.subarray(12 + headerLen)
  const top = fields(header)
  const signed = top.find((f) => f.no === 10000)?.bytes
  if (!signed) throw new Error('插件包没有签名信息')
  const crxId = fields(signed).find((f) => f.no === 1)?.bytes
  if (!crxId || crxId.length !== 16) throw new Error('插件包没有插件 id')
  const id = [...crxId.toString('hex')].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')
  const len = Buffer.alloc(4)
  len.writeUInt32LE(signed.length)
  const msg = Buffer.concat([Buffer.from('CRX3 SignedData\0', 'latin1'), len, signed, zip])
  const proofs = top
    .filter((f) => f.no === 2 || f.no === 3)
    .map((f) => {
      const parts = fields(f.bytes)
      return { rsa: f.no === 2, key: parts.find((x) => x.no === 1)?.bytes, sig: parts.find((x) => x.no === 2)?.bytes }
    })
  if (!proofs.length) throw new Error('插件包没有签名')
  let developer: Buffer | null = null
  let publisher = false
  for (const pr of proofs) {
    if (!pr.key || !pr.sig) throw new Error('插件包的签名不完整')
    const ok = verify('sha256', msg, { key: pr.key, format: 'der', type: 'spki' }, pr.sig)
    if (!ok) throw new Error('插件包的签名对不上，可能被改过')
    if (extensionId(pr.key) === id) developer = pr.key
    if (publishers?.includes(createHash('sha256').update(pr.key).digest('hex'))) publisher = true
  }
  if (!developer) throw new Error('插件包里没有和插件 id 对得上的签名')
  if (publishers && !publisher) throw new Error('插件包里没有 Chrome 应用商店的签名')
  if (expectId && expectId !== id) throw new Error(`下载到的是另一个插件（${id}）`)
  return { id, key: developer.toString('base64'), zip }
}
