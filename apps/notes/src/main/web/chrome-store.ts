/**
 * 从 Chrome 应用商店装插件（不经过用户的 Chrome）。商店页在内置浏览器里认不出这是 Chrome（没有 chrome.webstorePrivate），
 * 「添加至 Chrome」是灰的；所以在插件面板里认出商店的详情页，点「安装」时从商店公开的下载地址拿 .crx，验签名，解开，
 * manifest 里补上开发者公钥（key），加载后的插件 id 和商店里一样。
 * 测试：CN_STORE_TEST_ORIGIN=<本机假商店>（它的 /detail/… 也算商店页），CN_CRX_URL=<下载地址，{id} 换成插件 id>。
 */
import type { Session } from 'electron'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { readZip } from '../zip'
import { readCrx } from './crx'

const STORE_HOSTS = ['chromewebstore.google.com', 'chrome.google.com']
/** 包最大多少（商店的插件大多几 MB） */
const MAX_BYTES = 200 * 1024 * 1024

/** 商店详情页的网址 → 插件 id；不是就 null */
export function storeIdOf(url: string, testOrigin = process.env.CN_STORE_TEST_ORIGIN): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const store = (u.protocol === 'https:' && STORE_HOSTS.includes(u.hostname)) || (!!testOrigin && u.origin === testOrigin)
  if (!store) return null
  const m = /^(?:\/webstore)?\/detail\/(?:[^/]+\/)?([a-p]{32})(?:[/?#]|$)/.exec(u.pathname)
  return m ? m[1]! : null
}

export function crxUrl(id: string): string {
  const t = process.env.CN_CRX_URL
  if (t) return t.replace('{id}', id)
  return `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${process.versions.chrome}&acceptformat=crx2,crx3&x=id%3D${id}%26uc`
}

/** 用网页那个会话下载（代理、网络设置和网页一样） */
export async function downloadCrx(ses: Session, id: string): Promise<Buffer> {
  const res = await ses.fetch(crxUrl(id), { signal: AbortSignal.timeout(90_000), bypassCustomProtocolHandlers: true })
  if (res.status === 204 || res.status === 404) throw new Error('商店里没有这个插件，或者它不让下载')
  if (!res.ok) throw new Error(`下载插件包失败（${res.status}）`)
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_BYTES) throw new Error('插件包太大')
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_BYTES) throw new Error('插件包太大')
  return buf
}

/** 验签名、解开到 dest（先解到旁边再换名，解一半不留坏的），manifest 补上 key；回 manifest */
export function unpackCrx(buf: Buffer, id: string, dest: string): Record<string, unknown> {
  const crx = readCrx(buf, id)
  const files = readZip(crx.zip)
  const raw = files.get('manifest.json')
  if (!raw) throw new Error('插件包里没有 manifest.json')
  const manifest = JSON.parse(raw.toString('utf8').replace(/^﻿/, '')) as Record<string, unknown>
  manifest.key = crx.key
  const tmp = `${dest}.unpacking-${process.pid}`
  rmSync(tmp, { recursive: true, force: true })
  const root = normalize(tmp) + sep
  for (const [name, data] of files) {
    const p = normalize(join(tmp, name))
    if (!p.startsWith(root)) throw new Error(`插件包里的文件名不对：${name}`)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, name === 'manifest.json' ? JSON.stringify(manifest, null, 2) : data)
  }
  rmSync(dest, { recursive: true, force: true })
  mkdirSync(dirname(dest), { recursive: true })
  renameSync(tmp, dest)
  return manifest
}
