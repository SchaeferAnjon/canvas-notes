/**
 * 测试用的 Chrome 插件包（.crx 第 3 版）：照 Chromium crx3.proto 拼头、用一把新钥匙签名，zip 用「存储」不压缩。
 * 单元测试（test/chrome-ext-api.test.ts）和「从 Chrome 应用商店装」的 e2e 都用它。
 */
import { createHash, generateKeyPairSync, type KeyObject, sign } from 'node:crypto'

function crc32(buf: Buffer): number {
  let c = ~0
  for (const b of buf) {
    c ^= b
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c >>> 0
}

/** 不压缩的 zip */
export function storedZip(files: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let off = 0
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content)
    const n = Buffer.from(name)
    const crc = crc32(data)
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(20, 4)
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(data.length, 18)
    lh.writeUInt32LE(data.length, 22)
    lh.writeUInt16LE(n.length, 26)
    locals.push(lh, n, data)
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt16LE(20, 4)
    ch.writeUInt16LE(20, 6)
    ch.writeUInt32LE(crc, 16)
    ch.writeUInt32LE(data.length, 20)
    ch.writeUInt32LE(data.length, 24)
    ch.writeUInt16LE(n.length, 28)
    ch.writeUInt32LE(off, 42)
    centrals.push(ch, n)
    off += 30 + n.length + data.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(off, 16)
  return Buffer.concat([...locals, cd, end])
}

const varint = (n: number) => {
  const out: number[] = []
  while (n > 127) {
    out.push((n % 128) | 128)
    n = Math.floor(n / 128)
  }
  out.push(n)
  return Buffer.from(out)
}
const field = (no: number, bytes: Buffer) => Buffer.concat([varint(no * 8 + 2), varint(bytes.length), bytes])

export interface FakeCrx {
  id: string
  crx: Buffer
}

/**
 * 拼一个 crx3。tamper：签完再改 zip 的一个字节（验签名要报错）；otherKey：再加一份商店那样的证明（用另一把钥匙）
 */
export function buildCrx(files: Record<string, string | Buffer>, opts: { tamper?: boolean; otherKey?: boolean } = {}): FakeCrx {
  const dev = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const spki = dev.publicKey.export({ type: 'spki', format: 'der' })
  const idHex = createHash('sha256').update(spki).digest('hex').slice(0, 32)
  const id = [...idHex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')
  const zip = storedZip(files)
  const signed = field(1, Buffer.from(idHex, 'hex'))
  const len = Buffer.alloc(4)
  len.writeUInt32LE(signed.length)
  const msg = Buffer.concat([Buffer.from('CRX3 SignedData\0', 'latin1'), len, signed, zip])
  const proof = (k: { publicKey: KeyObject; privateKey: KeyObject }) =>
    field(2, Buffer.concat([field(1, k.publicKey.export({ type: 'spki', format: 'der' })), field(2, sign('sha256', msg, k.privateKey))]))
  const proofs = [proof(dev), ...(opts.otherKey ? [proof(generateKeyPairSync('rsa', { modulusLength: 2048 }))] : [])]
  // 10000 号字段的键 = 10000 * 8 + 2
  const header = Buffer.concat([...proofs, Buffer.concat([varint(10000 * 8 + 2), varint(signed.length), signed])])
  const head = Buffer.alloc(12)
  head.write('Cr24', 0, 'latin1')
  head.writeUInt32LE(3, 4)
  head.writeUInt32LE(header.length, 8)
  const body = Buffer.from(zip)
  if (opts.tamper) body[body.length - 30] = body[body.length - 30]! ^ 1
  return { id, crx: Buffer.concat([head, header, body]) }
}
