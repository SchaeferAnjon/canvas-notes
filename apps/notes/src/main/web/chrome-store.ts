/**
 * 从 Chrome 应用商店装插件（不经过用户的 Chrome）。商店页在内置浏览器里认不出这是 Chrome（没有 chrome.webstorePrivate），
 * 「添加至 Chrome」是灰的；所以在插件面板里认出商店的详情页，点「安装」时从商店公开的下载地址拿 .crx，验签名，解开，
 * manifest 里补上开发者公钥（key），加载后的插件 id 和商店里一样。
 * 商店来的包都要带商店自己的签名（crx.ts 的 PUBLISHER_KEY_HASH）：商店页点安装、自动更新（ext-update.ts）、第一次启动自动装
 * （ext-bundled.ts）都走这里的 downloadCrx、unpackCrx / unpackCrxTo。从用户 Chrome 导入的是拷文件夹，不走这条。
 * 测试：CN_STORE_TEST_ORIGIN=<本机假商店>（它的 /detail/… 也算商店页），CN_CRX_URL=<下载地址，{id} 换成插件 id>，
 * CN_STORE_TEST_PUBLISHER=<假商店签名公钥的 SHA-256 十六进制>（只在测试模式认，e2e/fake-crx.ts 的 TEST_PUBLISHER），
 * CN_EXT_UPDATE_URL=<本机假更新服务器>（代替 clients2.google.com/service/update2/crx）。
 */
import { atomicAppend, dayOf, timeOf } from '@cn/atomic'
import type { Session } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { E2E } from '../test-mode'
import { readZip } from '../zip'
import { PUBLISHER_KEY_HASH, readCrx } from './crx'
import { webRequestChain } from './web-request-chain'

const STORE_HOSTS = ['chromewebstore.google.com', 'chrome.google.com']
/** 包最大多少（商店的插件大多几 MB，AdBlock 81 MB） */
const MAX_BYTES = 200 * 1024 * 1024
/** Chrome 应用商店的更新地址（manifest 的 update_url、商店装的插件都是它；Chromium extension_urls::GetWebstoreUpdateUrl） */
export const STORE_UPDATE_URL = 'https://clients2.google.com/service/update2/crx'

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

/**
 * 测试模式：内置浏览器不真的打开 Chrome 应用商店（插件页「发现」里推荐的扩展程序、左栏「Chrome 应用商店」），
 * 记一条「打开 Chrome 应用商店 <网址>」（同 test-mode.ts 的 cnScreen，测试读它看跳去哪），请求拦掉
 */
export function guardStoreInTest(ses: Session) {
  if (!E2E) return
  webRequestChain(ses).onBeforeRequest((d, cb) => {
    let host = ''
    try {
      host = new URL(d.url).hostname
    } catch {
      // 不是网址的照常走
    }
    if (!STORE_HOSTS.includes(host)) return cb({})
    if (d.resourceType === 'mainFrame') (globalThis as unknown as { cnScreen?: string[] }).cnScreen?.push(`打开 Chrome 应用商店 ${d.url}`)
    cb({ cancel: true })
  })
}

/** manifest 的 update_url 是不是商店的（照 Chromium extension_urls::IsWebstoreUpdateUrl：主机名和路径一样就算，不管 http / https） */
export function isStoreUpdateUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false
  try {
    const u = new URL(url)
    const s = new URL(STORE_UPDATE_URL)
    return u.hostname === s.hostname && u.pathname === s.pathname
  } catch {
    return false
  }
}

/** 商店签名的公钥哈希：真的那一个；测试模式再认 CN_STORE_TEST_PUBLISHER（假商店用自己的钥匙签） */
export function storePublishers(): string[] {
  const test = process.env.CN_STORE_TEST_PUBLISHER
  return E2E && test && /^[0-9a-f]{64}$/.test(test) ? [PUBLISHER_KEY_HASH, test] : [PUBLISHER_KEY_HASH]
}

/** 网断了、服务器连不上（下次再试），不是包本身的错 */
export function isNetworkError(e: unknown): boolean {
  const msg = String((e as Error)?.message ?? e)
  return /net::ERR_|fetch failed|Failed to fetch|aborted|timed? ?out/i.test(msg) || (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError'
}

/** 问更新的地址（测试换成本机假服务器） */
export function updateServer(): string {
  return process.env.CN_EXT_UPDATE_URL || STORE_UPDATE_URL
}

export function crxUrl(id: string): string {
  const t = process.env.CN_CRX_URL
  if (t) return t.replace('{id}', id)
  return `${STORE_UPDATE_URL}?response=redirect&prodversion=${process.versions.chrome}&acceptformat=crx2,crx3&x=id%3D${id}%26uc`
}

/**
 * 用网页那个会话下载（代理、网络设置和网页一样）。url 不给就是这个插件在商店的最新版；自动更新给更新服务器答的地址，
 * 连带它答的 SHA-256（sha256），下完核对
 */
export async function downloadCrx(ses: Session, id: string, o: { url?: string; sha256?: string } = {}): Promise<Buffer> {
  // AdBlock 81 MB：慢网上 90 秒下不完，给 10 分钟
  const res = await ses.fetch(o.url ?? crxUrl(id), { signal: AbortSignal.timeout(600_000), bypassCustomProtocolHandlers: true })
  if (res.status === 204 || res.status === 404) throw new Error('商店里没有这个插件，或者它不让下载')
  if (!res.ok) throw new Error(`下载插件包失败（${res.status}）`)
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_BYTES) throw new Error('插件包太大')
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_BYTES) throw new Error('插件包太大')
  if (o.sha256 && createHash('sha256').update(buf).digest('hex') !== o.sha256.toLowerCase()) throw new Error('插件包和更新服务器说的不一样，可能被改过')
  return buf
}

/**
 * 验签名（要有商店签名）、解到一个新文件夹 dir（先解到旁边再换名，解一半不留坏的；dir 已有的先挪开），manifest 补上 key；回 manifest。
 * 自动更新用它解到暂存处，核对过再换上（ext-update.ts）
 */
export function unpackCrxTo(buf: Buffer, id: string, dir: string): Record<string, unknown> {
  const crx = readCrx(buf, id, storePublishers())
  const files = readZip(crx.zip)
  const raw = files.get('manifest.json')
  if (!raw) throw new Error('插件包里没有 manifest.json')
  const manifest = JSON.parse(raw.toString('utf8').replace(/^﻿/, '')) as Record<string, unknown>
  manifest.key = crx.key
  const tmp = `${dir}.unpacking-${process.pid}`
  rmSync(tmp, { recursive: true, force: true })
  const root = normalize(tmp) + sep
  for (const [name, data] of files) {
    const p = normalize(join(tmp, name))
    if (!p.startsWith(root)) throw new Error(`插件包里的文件名不对：${name}`)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, name === 'manifest.json' ? JSON.stringify(manifest, null, 2) : data)
  }
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dirname(dir), { recursive: true })
  renameSync(tmp, dir)
  return manifest
}

/** 商店页点安装：解开换到 dest，已经装着的旧版本挪进回收处（recycleOld） */
export function unpackCrx(buf: Buffer, id: string, dest: string): Record<string, unknown> {
  const staged = `${dest}.new-${process.pid}`
  const manifest = unpackCrxTo(buf, id, staged)
  if (existsSync(dest)) recycleOld(dest)
  renameSync(staged, dest)
  return manifest
}

/**
 * 换下来的旧版本插件文件夹（<设置目录>/web/extensions/<id>）挪进回收处：web/回收/<日期>/extensions/<id> <版本>/，
 * 回收/记录.txt 记一行（同库里的回收处，@cn/atomic sweepTemps）。每个插件只留最近换下的一版（AdBlock 一版解开 340 MB，每周一版），
 * 更早换下的这时清掉。回挪到哪
 */
export function recycleOld(dir: string): string {
  const id = dir.split(sep).pop()!
  let version = ''
  try {
    const v = (JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, '')) as { version?: unknown }).version
    if (typeof v === 'string' && /^[\d.]{1,32}$/.test(v)) version = v
  } catch {
    // 旧的 manifest 坏了、不在：照样挪，名字里不写版本
  }
  const recycle = join(dirname(dir), '..', '回收')
  const now = new Date()
  // 同一个插件以前换下的
  if (existsSync(recycle))
    for (const day of readdirSync(recycle)) {
      const ext = join(recycle, day, 'extensions')
      if (!existsSync(ext)) continue
      for (const name of readdirSync(ext)) if (name === id || name.startsWith(`${id} `)) rmSync(join(ext, name), { recursive: true, force: true })
    }
  const to = join(recycle, dayOf(now), 'extensions', version ? `${id} ${version}` : id)
  mkdirSync(dirname(to), { recursive: true })
  renameSync(dir, to)
  void atomicAppend(join(recycle, '记录.txt'), `${timeOf(now)} 换下插件 ${id} 的旧版本 ${version || '（版本不明）'} → ${to.slice(recycle.length + 1)}\n`).catch((e: unknown) =>
    console.warn('[ext] 记回收记录失败', e),
  )
  return to
}
