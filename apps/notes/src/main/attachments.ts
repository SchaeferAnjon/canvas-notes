/**
 * 附件：文档里插图片时把文件拷进库的「附件/」，笔记里写相对链接；
 * 界面用 cn-file://vault/<库里的路径> 显示库里的图片（只认库里的图片文件）；
 * cn-file://app/backgrounds/<文件名> 是设置里自己选的窗口背景，cn-file://app/pasted/<文件名> 是 AI 输入框里粘贴的图，cn-file://app/thumbs/<文件名> 是课件封面（都存在软件设置目录）。
 * cn-file://rev/<提交号>/<库里的路径>.html 是那次提交里的 HTML（梦游对照里还没收下的可视化、历史里那一版，task-m552v），同一个沙箱规矩。
 */
import { dialog, ipcMain, net, protocol, type BrowserWindow } from 'electron'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { attachmentDir, IMAGE_EXTS, isVideoPath, pickEmbed, VIDEO_EXTS } from '@cn/format'
import { EXT_SCHEME } from '../shared/bookmarkkeeper'
import { blob } from './diff'
import type { Vault } from './vault'
import { atomicCopy } from '@cn/atomic'
import { NAV } from './html-nav'

export const ATTACHMENTS = '附件'
export const IMAGE_EXT: string[] = [...IMAGE_EXTS]
/** 文档、白板里画得出来的：图和视频（task-va5o6） */
const MEDIA_EXT = new Set<string>([...IMAGE_EXTS, ...VIDEO_EXTS])
const extOf = (p: string) => extname(p).slice(1).toLowerCase()

const VIDEO_TYPE: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }

/**
 * 库里的视频：照 Range 一段段给（<video> 拖进度条、先读文件尾的 moov 都靠它；整个读进内存的话几百 MB 的视频会卡住）。
 * 不带 Range 的请求给整个文件
 */
export async function videoResponse(abs: string, range: string | null): Promise<Response> {
  let size: number
  try {
    size = (await stat(abs)).size
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return new Response('文件不在了', { status: 404 })
    throw e
  }
  const type = VIDEO_TYPE[extOf(abs)] ?? 'application/octet-stream'
  const body = (start: number, end: number) => Readable.toWeb(createReadStream(abs, { start, end })) as ReadableStream<Uint8Array>
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
  if (!m || (!m[1] && !m[2])) return new Response(size ? body(0, size - 1) : '', { headers: { 'content-type': type, 'content-length': String(size), 'accept-ranges': 'bytes' } })
  // bytes=-500：最后 500 个字节
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  if (start >= size || start > end) return new Response('', { status: 416, headers: { 'content-range': `bytes */${size}` } })
  start = Math.max(0, start)
  end = Math.max(start, end)
  return new Response(body(start, end), {
    status: 206,
    headers: { 'content-type': type, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes' },
  })
}

/**
 * 要在 app ready 之前调，而且整个软件只能调一次，所以书签管家页面的 cn-ext 也在这里登记
 * （它的文件在 main/web/bookmarkkeeper/ 里提供）
 */
export function registerFileScheme() {
  protocol.registerSchemesAsPrivileged([
    // stream：<video> 才能一段段读库里的视频（task-va5o6）
    { scheme: 'cn-file', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
    { scheme: EXT_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ])
}

/** 库里 HTML 的隔离规则：脚本和样式只能是文件里自己写的，连不了网、拿不到别的文件 */
export const HTML_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:"

/**
 * 嵌在笔记里、梦游对照里的可视化（地址带 ?fit，task-m552v）：末尾加一小段脚本，把这一页有多高报给外面，
 * 外面的 iframe 跟着变高（renderer/viz-embed.ts fitFrame），图不再被截在 260 高的框里、要在里面再滚一层。文件本身不动
 */
const FIT = Buffer.from(
  "<script>(()=>{let l=0;const r=()=>{const h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h&&h!==l){l=h;parent.postMessage({cnFit:h},'*')}};addEventListener('load',r);new ResizeObserver(r).observe(document.documentElement)})()</script>",
)
/**
 * 软件的主题送进小框（task-5rk3i，?theme=<JSON>）：AI 画的图、笔记里嵌的可视化只写 var(--cn-text) 这类颜色，值是软件这一刻的主题；
 * 再把这一页的 color-scheme 定成和软件一样（深色主题里小框不再垫一大块白底：页面和外面的 color-scheme 不一样时浏览器给它铺不透明的底）。
 * 加在 <head> 最前面（页面自己的脚本跑之前就有颜色）；之后换主题外面 postMessage({ cnTheme }) 进来再换（renderer/reading/html-frame.ts）。
 * 只认 --cn- 开头的名字和 color-scheme，值里不许有 < 和分号以外的花样
 */
const THEME_KEY = /^--cn-[a-z0-9-]{1,24}$/
function themeJs(raw: string | null): Buffer | null {
  if (raw === null) return null
  let t: unknown
  try {
    t = JSON.parse(raw)
  } catch {
    return null
  }
  if (!t || typeof t !== 'object' || Array.isArray(t)) return null
  const ok: Record<string, string> = {}
  for (const [k, v] of Object.entries(t as Record<string, unknown>)) if ((THEME_KEY.test(k) || k === 'color-scheme') && typeof v === 'string' && /^[#(),.%\w\s-]{1,80}$/.test(v)) ok[k] = v
  const init = JSON.stringify(ok).replace(/</g, '\\u003c')
  return Buffer.from(
    `<script>(()=>{const d=document.documentElement,K=/^--cn-[a-z0-9-]{1,24}$/;const a=t=>{for(const k in t){const v=String(t[k]);if(k==='color-scheme')d.style.colorScheme=v;else if(K.test(k))d.style.setProperty(k,v)}};a(${init});addEventListener('message',e=>{if(e.source===parent&&e.data&&e.data.cnTheme)a(e.data.cnTheme)})})()</script>`,
  )
}

/** 主题那段放在哪：<head> 后面；没有 <head> 放 <html> 后面；都没有放 <!doctype> 后面（放最前面会让页面进怪异模式） */
function headAt(body: Buffer): number {
  const s = body.subarray(0, 4096).toString('latin1')
  for (const re of [/<head(?:\s[^>]*)?>/i, /<html(?:\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const m = re.exec(s)
    if (m) return m.index + m[0].length
  }
  return 0
}

/**
 * 页面自己按「系统是深色还是浅色」换色的（以前做的可视化写 @media (prefers-color-scheme: dark)，task-5rk3i）：小框里的系统偏好跟的是 macOS，
 * 软件选了深色主题、系统是浅色时它照浅色画，一大块白底。送进小框的这一份把 prefers-color-scheme 的判断换成软件这一刻的深浅
 * （样式表和脚本里的 matchMedia 都认），文件本身不动
 */
function followTone(body: Buffer, theme: string | null): Buffer {
  const tone = theme ? (/"color-scheme":"(dark|light)"/.exec(theme)?.[1] ?? null) : null
  const s = body.toString('utf8')
  if (!tone || !/prefers-color-scheme/i.test(s)) return body
  return Buffer.from(s.replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (_m, t: string) => (t.toLowerCase() === tone ? '(min-width: 0px)' : '(max-width: -1px)')))
}

/** 页面里提到 katex（调用全局的 katex 排公式，FIG_RULE）：软件自带的 KaTeX 整段写进 <head>（katex-inline.ts，小框规则不变） */
const usesKatex = (body: Buffer) => /\bkatex\b/i.test(body.toString('latin1'))

/** 页面里加的脚本：?theme 主题、用到时的 KaTeX（<head> 最前面），?fit 报高度、?nav 到那一段（html-nav.ts）（末尾） */
type Tail = { fit: boolean; nav: boolean; theme: string | null }
const htmlRes = async (raw: Uint8Array, tail: Tail) => {
  const body = followTone(Buffer.from(raw), tail.theme)
  const head = [themeJs(tail.theme), usesKatex(body) ? (await import('./katex-inline')).KATEX_HEAD : null].filter((x): x is Buffer => !!x)
  const at = head.length ? headAt(body) : 0
  const parts = head.length ? [body.subarray(0, at), ...head, body.subarray(at)] : [body]
  return new Response(new Uint8Array(Buffer.concat([...parts, ...(tail.fit ? [FIT] : []), ...(tail.nav ? [NAV] : [])])), {
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': HTML_CSP },
  })
}

/**
 * AI 回答里还没存成文件的图（task-5rk3i）：代码先放在内存里，用 cn-file://mem/<号>.html 交给小框，同库里的 HTML 一个沙箱、一条规则。
 * 号是内容的摘要（同一段代码同一个号）；最多记 300 份，多了先扔最早的
 */
const mem = new Map<string, Buffer>()
export function memPut(html: string): string {
  const id = createHash('sha1').update(html).digest('hex').slice(0, 16)
  mem.delete(id)
  mem.set(id, Buffer.from(html))
  while (mem.size > 300) mem.delete(mem.keys().next().value!)
  return id
}

async function vaultHtml(abs: string, tail: Tail): Promise<Response> {
  try {
    return await htmlRes(await readFile(abs), tail)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return new Response('文件不在了', { status: 404 })
    throw e
  }
}

/** 拷进 附件/（或别的库里文件夹），名字重了加序号；返回库里的相对路径 */
export async function copyIntoVault(vault: Vault, src: string, folder: string = ATTACHMENTS): Promise<string> {
  const dir = vault.abs(folder)
  await mkdir(dir, { recursive: true })
  const ext = extname(src)
  const base = basename(src, ext)
  for (let n = 1; ; n++) {
    const name = `${base}${n > 1 ? ` ${n}` : ''}${ext}`
    try {
      await stat(join(dir, name))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      await atomicCopy(src, join(dir, name))
      return `${folder}/${name}`
    }
  }
}

/** 库里的图片和视频文件（全库列一遍；一篇里几张 ![[…]] 接连来问，3 秒内用同一份） */
let imagesSeen: { root: string; at: number; paths: Promise<string[]> } | null = null
async function vaultImages(root: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (dir: string) => {
    for (const ent of await readdir(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules') continue
      if (ent.isDirectory()) await walk(join(dir, ent.name))
      else if (ent.isFile() && MEDIA_EXT.has(extOf(ent.name))) out.push(relative(root, join(dir, ent.name)).split(sep).join('/'))
    }
  }
  await walk(root)
  return out
}

async function embedPath(vault: Vault, from: string, link: string): Promise<string | null> {
  const fresh = () => (imagesSeen = { root: vault.root, at: Date.now(), paths: vaultImages(vault.root) })
  if (!imagesSeen || imagesSeen.root !== vault.root || Date.now() - imagesSeen.at > 3000) fresh()
  const hit = pickEmbed(await imagesSeen!.paths, from, link)
  if (hit && (await stat(vault.abs(hit)).catch(() => null))) return hit
  // 找到的已经不在了（笔记刚重命名、移走，附件文件夹跟着挪了）：那一份列表肯定过时，不管多新都重列。
  // 只有一个都没找到、那一份又是刚列的，才不重列（一篇里几张找不到的 ![[…]] 接连来问，不每张都走一遍全库）。
  // 以前「刚列的」也挡住了前一种：打开笔记不到 300 毫秒就改名，新名字那篇的 ![[讲解.mp4]] 拿到旧路径 404，播放器换成「视频打不开」不再回来
  if (!hit && Date.now() - imagesSeen!.at < 300) return null
  return pickEmbed(await fresh().paths, from, link)
}

/** 梦游分支上还没收下的 HTML（梦游做的可视化，收下前预览）：dream-main 交进来怎么读 */
let dreamHtml: ((rel: string) => Promise<string | null>) | null = null
export const setDreamHtml = (f: (rel: string) => Promise<string | null>) => (dreamHtml = f)

export function registerAttachments(getVault: () => Vault, getWin: () => BrowserWindow | null, appDir: string) {
  protocol.handle('cn-file', (req) => {
    const url = new URL(req.url)
    const parts = url.pathname.slice(1).split('/').map(decodeURIComponent)
    const rel = parts.join('/')
    // 库里的 HTML（读 PDF 时做的可视化）：放在没有来源的沙箱 iframe 里跑，只许它自己的脚本和样式，不联网
    const tail = { fit: url.searchParams.has('fit'), nav: url.searchParams.has('nav'), theme: url.searchParams.get('theme') }
    // AI 回答里还没存成文件的图：内存里那一份
    if (url.host === 'mem') {
      const b = /^[0-9a-f]{16}\.html$/.test(rel) ? mem.get(rel.slice(0, 16)) : undefined
      return b ? htmlRes(b, tail) : new Response('这张图已不在内存里', { status: 404 })
    }
    if (url.host === 'vault' && /\.html?$/i.test(rel)) return vaultHtml(getVault().abs(rel), tail)
    // 那次提交里的 HTML（梦游对照、历史）：同一个沙箱规矩；第一节是提交号
    if (url.host === 'rev' && /\.html?$/i.test(rel) && /^[0-9a-f]{7,40}$/.test(parts[0] ?? '') && parts.length > 1)
      return blob(getVault().root, parts[0]!, parts.slice(1).join('/')).then((b) => (b ? htmlRes(new Uint8Array(b), tail) : new Response('那一版里没有这个文件', { status: 404 })))
    // 梦游分支上的 HTML：同一个沙箱规矩
    if (url.host === 'dream' && /\.html?$/i.test(rel) && dreamHtml)
      return dreamHtml(rel).then((t) => (t === null ? new Response('梦游报告里没有这个文件', { status: 404 }) : htmlRes(Buffer.from(t), tail)))
    if (!MEDIA_EXT.has(extOf(rel))) return new Response('不认识的文件', { status: 404 })
    // 库里的视频（task-va5o6）：照 Range 给
    const range = req.headers.get('range')
    const file = (p: string) => (isVideoPath(p) ? videoResponse(getVault().abs(p), range) : net.fetch(pathToFileURL(getVault().abs(p)).toString()))
    if (url.host === 'vault') return file(rel)
    // Obsidian 写法的图片 ![[图.png]]、视频 ![[片段.mp4]]：照 Obsidian 的找法定到库里哪个文件（from 是写着它的那篇笔记）
    if (url.host === 'embed')
      return embedPath(getVault(), url.searchParams.get('from') ?? '', rel).then((p) => (p ? file(p) : new Response('库里没有这个文件', { status: 404 })))
    // 设置目录里的：自己选的窗口背景、AI 输入框里粘贴的图
    if (url.host === 'app' && parts.length === 2 && (parts[0] === 'backgrounds' || parts[0] === 'pasted' || parts[0] === 'thumbs') && !/[\\/]|^\.\.?$/.test(parts[1]!))
      return net.fetch(pathToFileURL(join(appDir, parts[0], parts[1]!)).toString())
    return new Response('不认识的文件', { status: 404 })
  })
  ipcMain.handle('attach:pickImage', async (_e, note: unknown) => {
    const vault = getVault()
    const win = getWin()
    const opts = { title: '插入图片', buttonLabel: '插入', properties: ['openFile' as const], filters: [{ name: '图片', extensions: IMAGE_EXT }] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths[0]) return null
    // 拷进这篇自己的附件文件夹（CN-40 A）
    const folder = typeof note === 'string' && /\.md$/i.test(note) && !note.split('/').includes('..') ? attachmentDir(note) : ATTACHMENTS
    return copyIntoVault(vault, r.filePaths[0], folder)
  })
}
