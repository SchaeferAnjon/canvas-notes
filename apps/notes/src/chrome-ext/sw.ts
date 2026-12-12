/**
 * 扩展程序的后台（task-katl3）：连本机的画布笔记（127.0.0.1:27491，main/chrome-ext.ts），配对拿令牌，剪藏、截图、划线、记下这一刻交给它保存；
 * 画布笔记没开、保存失败时先暂存在扩展程序里（chrome.storage.local 的 queue），每 30 秒和每次有动静时再试，保存成功才从暂存里删；
 * 工具栏图标：这一页库里有笔记时亮一个小点，暂存里有东西时写个数；网页上把以前剪过、划过的那几段标出来（content.ts）。
 * 令牌只在 chrome.storage.local（网页读不到），不打印、不进网页那边。
 */
import { CHROME_EXT_PORT, type ChromeDest, type ChromeDests, type ChromeItem, type ChromePageInfo, type ChromeSel } from '../shared/chrome-ext'
import { setVideoTestOrigin, videoOf } from '../shared/video'
import { tagMathJaxInPage } from '../preload/mathjax-tag'
import { chrome, type Tab } from './chrome'
import { langReady, t } from './t'
import type { Conn, Job, JobResult, PopupInfo, ToPage, ToSw, VideoInfo } from './msg'

const store = chrome.storage.local
const VERSION = chrome.runtime.getManifest().version
const ACC = '#8a4fa3'

/** 暂存的一条：什么时候、试过几次、上次为什么没保存成 */
interface Queued {
  id: string
  at: number
  tries: number
  why: string
  item: ChromeItem
}

// ---------------------------------------------------------------- 和画布笔记说话

async function base(): Promise<string> {
  const { port } = await store.get('port')
  return `http://127.0.0.1:${typeof port === 'number' ? port : CHROME_EXT_PORT}`
}

async function token(): Promise<string | null> {
  const { token: t } = await store.get('token')
  return typeof t === 'string' ? t : null
}

/** 发一个请求；连不上（画布笔记没开）是 null */
async function call(path: string, o: { body?: unknown; ms?: number } = {}): Promise<{ status: number; body: Record<string, unknown> } | null> {
  const tok = await token()
  try {
    // 都用 POST：Chrome 只给扩展程序发的 POST 带上 Origin，软件靠它认出是这个扩展程序
    const r = await fetch(`${await base()}${path}`, {
      method: 'POST',
      headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), 'Content-Type': 'application/json' },
      body: JSON.stringify(o.body ?? {}),
      signal: AbortSignal.timeout(o.ms ?? 8000),
    })
    const body = (await r.json().catch(() => ({}))) as Record<string, unknown>
    return { status: r.status, body }
  } catch {
    return null
  }
}

let conn: Conn = { state: 'offline' }

/** 敲门：画布笔记开着没有、配对了没有 */
async function hello(): Promise<Conn> {
  const r = await call('/hello', { body: { v: VERSION }, ms: 3000 })
  if (!r || r.status !== 200) conn = { state: 'offline' }
  else {
    conn = { state: r.body.paired === true ? 'connected' : 'unpaired', app: String(r.body.version ?? ''), course: r.body.course === true }
    // 界面文字跟着画布笔记的语言
    if ((r.body.lang === 'zh' || r.body.lang === 'en') && (await store.get('lang')).lang !== r.body.lang) await store.set({ lang: r.body.lang })
  }
  return conn
}

async function pair(): Promise<Conn | { error: string }> {
  const r = await call('/pair', { body: {}, ms: 120_000 })
  if (!r) return { error: t('画布笔记未打开') }
  if (r.status !== 200 || typeof r.body.token !== 'string') return { error: String(r.body.error ?? r.status) }
  await store.set({ token: r.body.token })
  const c = await hello()
  void flush()
  return c
}

// ---------------------------------------------------------------- 暂存

/** 暂存的读写排一个队（同时有剪藏进来和在保存时不互相盖掉） */
let qturn: Promise<unknown> = Promise.resolve()
function inQueue<T>(f: (q: Queued[]) => Promise<{ q?: Queued[]; out: T }>): Promise<T> {
  const run = qturn.then(async () => {
    const { queue } = await store.get('queue')
    const r = await f(Array.isArray(queue) ? (queue as Queued[]) : [])
    if (r.q) await store.set({ queue: r.q })
    return r.out
  })
  qturn = run.catch(() => undefined)
  return run
}
const pendingCount = () => inQueue(async (q) => ({ out: q.length }))

async function enqueue(item: ChromeItem, why: string) {
  await inQueue(async (q) => ({ q: [...q, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), tries: 0, why, item }], out: null }))
  void badgeActive()
}

/** 为什么没保存成（写在小窗里） */
function whyOf(r: { status: number; body: Record<string, unknown> } | null): string {
  if (!r) return t('画布笔记未打开')
  if (r.status === 401) return t('未配对')
  return String(r.body.error ?? `HTTP ${r.status}`)
}

let flushing = false
/** 暂存的一条一条保存：成功的才删，失败的留着记下原因 */
async function flush(): Promise<void> {
  if (flushing) return
  flushing = true
  try {
    const list = await inQueue(async (q) => ({ out: q }))
    if (!list.length) return
    if ((await hello()).state !== 'connected') return
    for (const one of list) {
      const r = await call('/save', { body: one.item, ms: 120_000 })
      if (r?.status === 200) await inQueue(async (q) => ({ q: q.filter((x) => x.id !== one.id), out: null }))
      else {
        await inQueue(async (q) => ({ q: q.map((x) => (x.id === one.id ? { ...x, tries: x.tries + 1, why: whyOf(r) } : x)), out: null }))
        // 连不上了、令牌不认了：后面的也不用试
        if (!r || r.status === 401 || r.status === 503) break
      }
    }
  } finally {
    flushing = false
    void badgeActive()
    void refreshActive()
  }
}

/** 交给画布笔记保存；没开、出错先暂存（不丢）。格式不对（400）的不暂存 */
async function save(item: ChromeItem): Promise<JobResult> {
  if (conn.state !== 'connected') await hello()
  const r = conn.state === 'offline' ? null : await call('/save', { body: item, ms: 120_000 })
  if (r?.status === 200) return { saved: { path: String(r.body.path), title: String(r.body.title) } }
  if (r?.status === 400) return { error: whyOf(r) }
  const why = whyOf(r)
  await enqueue(item, why)
  return { queued: true, why }
}

// ---------------------------------------------------------------- 网页那边

/** 网页脚本放进这一页（已经在就不放第二次） */
async function inject(tabId: number) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => !!(globalThis as { __cnExt?: boolean }).__cnExt })
  if (!r?.result) await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
}
async function toPage<T>(tabId: number, msg: ToPage): Promise<T> {
  await inject(tabId)
  return chrome.tabs.sendMessage<T>(tabId, msg)
}

const isWeb = (url: string | undefined): url is string => !!url && /^https?:\/\//i.test(url)

/** 这一页对应哪几篇（软件那边 shared/page-notes.ts 算的），按标签页记一份（点网页上的小标时找回是哪篇） */
const pages = new Map<number, ChromePageInfo>()
async function pageInfo(url: string): Promise<ChromePageInfo | null> {
  if (conn.state !== 'connected' || !isWeb(url)) return null
  const r = await call('/page', { body: { url } })
  return r?.status === 200 ? (r.body as unknown as ChromePageInfo) : null
}

/** 暂存里这一页的划线、剪的一段：画布笔记没开时网页上也标出来 */
async function pendingMarks(url: string): Promise<ChromePageInfo['marks']> {
  const q = await inQueue(async (x) => ({ out: x }))
  const same = (u: string) => u.replace(/#.*$/, '') === url.replace(/#.*$/, '')
  return q.flatMap((x, i) => ((x.item.kind === 'sel' || x.item.kind === 'line') && same(x.item.url) ? [{ id: `q:${i}`, quote: x.item.sel.text, text: x.item.sel.text }] : []))
}

/** 这一页：图标上的小点、网页上的记号 */
async function refreshTab(tab: Tab) {
  if (tab.id === undefined || !isWeb(tab.url)) return
  const info = await pageInfo(tab.url)
  if (info) pages.set(tab.id, info)
  else pages.delete(tab.id)
  await badge(tab.id, !!info?.notes.length)
  const marks = [...(info?.marks ?? []), ...(await pendingMarks(tab.url))]
  // 没什么要标的页不放网页脚本进去（放过的发个空的，把旧记号清掉）
  const [has] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => !!(globalThis as { __cnExt?: boolean }).__cnExt }).catch(() => [])
  if (!marks.length && !has?.result) return
  await toPage(tab.id, { op: 'marks', marks, color: ACC }).catch(() => undefined)
}

async function badge(tabId: number, noted: boolean) {
  const n = await pendingCount()
  const text = noted ? '•' : n ? String(n) : ''
  await chrome.action.setBadgeBackgroundColor({ tabId, color: noted ? ACC : '#8e8e93' })
  await chrome.action.setBadgeText({ tabId, text })
}

async function activeTab(): Promise<Tab | null> {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true })
  return t ?? null
}
async function badgeActive() {
  const t = await activeTab()
  if (t?.id !== undefined) await badge(t.id, !!pages.get(t.id)?.notes.length)
}
async function refreshActive() {
  const t = await activeTab()
  if (t) await refreshTab(t).catch(() => undefined)
}

// ---------------------------------------------------------------- 截图

const b64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1)

async function bytesToB64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** 截可见区域，裁出 rect 那一块（CSS 像素 × dpr）；maxSide 给了就缩到长边不超过它 */
async function capture(tab: Tab, rect: { x: number; y: number; w: number; h: number } | null, dpr: number, o: { type: 'image/png' | 'image/jpeg'; maxSide?: number } = { type: 'image/png' }): Promise<string> {
  const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
  if (!rect && o.type === 'image/png' && !o.maxSide) return b64Of(url)
  const bmp = await createImageBitmap(await (await fetch(url)).blob())
  const sx = rect ? Math.round(rect.x * dpr) : 0
  const sy = rect ? Math.round(rect.y * dpr) : 0
  const sw = rect ? Math.round(rect.w * dpr) : bmp.width
  const sh = rect ? Math.round(rect.h * dpr) : bmp.height
  const k = o.maxSide ? Math.min(1, o.maxSide / Math.max(sw, sh)) : 1
  const c = new OffscreenCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)))
  c.getContext('2d')!.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height)
  return bytesToB64(await c.convertToBlob({ type: o.type, ...(o.type === 'image/jpeg' ? { quality: 0.82 } : {}) }))
}

// ---------------------------------------------------------------- 小窗交来的事

/** 剪藏设置里抽正文的选项：连着时从软件拿，没连上用上次拿到的 */
async function clipOpt(dests: ChromeDests | null): Promise<ChromeDests['clip']> {
  if (dests) {
    await store.set({ clipOpt: dests.clip })
    return dests.clip
  }
  const { clipOpt: saved } = await store.get('clipOpt')
  return (saved as ChromeDests['clip'] | undefined) ?? { math: true, code: true, whole: false }
}

async function dests(url: string): Promise<ChromeDests | null> {
  if (conn.state !== 'connected') return null
  const r = await call('/dests', { body: { url } })
  return r?.status === 200 ? (r.body as unknown as ChromeDests) : null
}

/** 网页的标题：视频网站去掉「 - YouTube」「_哔哩哔哩_bilibili」 */
const cleanTitle = (s: string) => s.replace(/\s+-\s+YouTube$/i, '').replace(/_哔哩哔哩_bilibili$/i, '').trim()

async function runJob(tab: Tab, job: Job): Promise<JobResult> {
  const tabId = tab.id!
  const url = tab.url ?? ''
  if (!isWeb(url)) return { error: t('只能保存 http(s) 网页') }
  const title = tab.title ?? ''
  const dest: ChromeDest = job.dest
  let item: ChromeItem
  if (job.what === 'page') {
    const opt = await clipOpt(await dests(url))
    // MathJax 3 的公式原文先记到容器上（网页自己的世界里跑，和右栏网页同一个函数）
    await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: tagMathJaxInPage }).catch(() => undefined)
    const p = await toPage<{ url: string; title: string; byline?: string; published?: string; markdown: string } | { error: string }>(tabId, { op: 'extract', opt })
    if ('error' in p) return { error: p.error }
    item = { kind: 'page', url: p.url, title: p.title, markdown: p.markdown, ...(p.byline ? { byline: p.byline } : {}), ...(p.published ? { published: p.published } : {}), dest }
  } else if (job.what === 'sel' || job.what === 'line') {
    const s = await toPage<(ChromeSel & { url: string; title: string }) | null>(tabId, { op: 'sel' })
    if (!s) return { error: t('先在网页上选中文字') }
    const sel = { text: s.text, ...(s.md ? { md: s.md } : {}), ...(s.head ? { head: s.head } : {}) }
    item = job.what === 'sel' ? { kind: 'sel', url: s.url, title: s.title, sel, dest } : { kind: 'line', url: s.url, title: s.title, sel, ...(job.note.trim() ? { note: job.note.trim() } : {}), dest }
  } else if (job.what === 'shot') {
    if (job.range === 'box') {
      const box = await toPage<{ rect: { x: number; y: number; w: number; h: number }; dpr: number } | null>(tabId, { op: 'box' })
      if (!box) return { error: t('已取消') }
      item = { kind: 'shot', url, title, png: await capture(tab, box.rect, box.dpr), dest }
    } else item = { kind: 'shot', url, title, png: await capture(tab, null, 1), dest }
  } else {
    if (!videoOf(url)) return { error: t('此页面没有视频') }
    const v = await toPage<VideoInfo | { error: string }>(tabId, { op: 'video' })
    if ('error' in v) return { error: v.error }
    const jpeg = v.frame ? b64Of(v.frame) : await capture(tab, v.rect, v.dpr, { type: 'image/jpeg', maxSide: 1280 })
    item = { kind: 'moment', url, title: v.title || cleanTitle(title), t: v.t, duration: v.duration, jpeg, dest }
  }
  const r = await save(item)
  await refreshTab(tab).catch(() => undefined)
  // 框选截图、记下这一刻时小窗已经关了：结果在网页上说一句
  if (job.what === 'shot' || job.what === 'moment') await toPage(tabId, { op: 'toast', text: toastOf(r) }).catch(() => undefined)
  return r
}

const toastOf = (r: JobResult) => ('saved' in r ? t('已保存到《{title}》', { title: r.saved.title }) : 'queued' in r ? t('已加入待保存：画布笔记打开后自动保存') : r.error)

/** 打开画布笔记（canvas-notes:// 深链：系统先把软件打开）。测试里换成记录（self.cnOpenApp） */
function openApp() {
  const rec = (self as unknown as { cnOpenApp?: (u: string) => void }).cnOpenApp
  if (rec) return rec('canvas-notes://open')
  void chrome.tabs.create({ url: 'canvas-notes://open', active: true })
}

async function info(tabId?: number): Promise<PopupInfo> {
  const c = await hello()
  const tab = tabId !== undefined ? await chrome.tabs.get(tabId) : await activeTab()
  const url = tab?.url ?? ''
  const web = isWeb(url) && tab?.id !== undefined
  const [page, d, sel] = await Promise.all([
    web ? pageInfo(url) : null,
    web ? dests(url) : null,
    // 网页正在换页、网页脚本没回话：最多等 3 秒，小窗照样打开（只是「选中的内容」点不了）
    web ? Promise.race([toPage<(ChromeSel & { url: string; title: string }) | null>(tab.id!, { op: 'sel' }).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 3000))]) : null,
  ])
  if (web && page) pages.set(tab.id!, page)
  const pending = await pendingCount()
  // 小窗打开时连上了、暂存里有东西：顺手保存
  if (c.state === 'connected' && pending) void flush()
  return {
    conn: c,
    tab: tab && tab.id !== undefined ? { id: tab.id, url, title: tab.title ?? '' } : null,
    page,
    dests: d,
    sel: sel ? { text: sel.text, ...(sel.md ? { md: sel.md } : {}), ...(sel.head ? { head: sel.head } : {}), preview: sel.text.replace(/\s+/g, ' ').trim().slice(0, 120) } : null,
    video: !!videoOf(url),
    pending,
  }
}

async function onMessage(msg: ToSw, sender: { tab?: Tab }): Promise<unknown> {
  await originRead
  await langReady
  switch (msg.op) {
    case 'info':
      return info(msg.tabId)
    case 'pair':
      return pair()
    case 'job':
      return runJob(await chrome.tabs.get(msg.tabId), msg.job)
    case 'open': {
      const r = await call('/open', { body: { path: msg.path } })
      return r?.status === 200 ? { ok: true } : { error: whyOf(r) }
    }
    case 'openApp':
      return openApp()
    case 'settings': {
      const r = await call('/settings', { body: {} })
      if (!r) openApp()
      return { ok: r?.status === 200 }
    }
    case 'course': {
      if (msg.method === 'outline') return courseOutline(msg.tabId)
      return course(msg.method, msg.args)
    }
    case 'mark': {
      // 点了网页上的小标：在画布笔记里打开那一篇（id 是「第几篇:第几条」）
      const tab = sender.tab
      if (tab?.id === undefined) return null
      const page = pages.get(tab.id) ?? (tab.url ? await pageInfo(tab.url) : null)
      const i = Number(msg.ids[0]?.split(':')[0])
      const note = page?.notes[i]
      if (note) await call('/open', { body: { path: note.path } })
      return null
    }
  }
}

/** 交给画布笔记的课程笔记插件（renderer/plugins/course-notes/chrome.ts） */
async function course(method: string, args: unknown[]): Promise<{ value: unknown } | { error: string }> {
  const r = await call('/course', { body: { method, args }, ms: 60_000 })
  return r?.status === 200 ? { value: r.body.value ?? null } : { error: whyOf(r) }
}

/**
 * 这一页是哪门课：画布笔记说要取哪几个网址（课程目录的接口），在这一页里取（网页脚本带着这个网站在 Chrome 里的登录，
 * 和网页自己发的请求一样；Coursera 登录了才列出 Notebook、测验），取到的交给画布笔记认。不是课程页是 null
 */
async function courseOutline(tabId: number): Promise<{ value: unknown } | { error: string }> {
  const tab = await chrome.tabs.get(tabId)
  const url = tab.url ?? ''
  if (!isWeb(url)) return { value: null }
  const urls = await course('urls', [url])
  if ('error' in urls) return urls
  const want = Array.isArray(urls.value) ? urls.value.filter((u): u is string => typeof u === 'string') : []
  if (!want.length) return { value: null }
  const fetched: Record<string, string> = {}
  for (const u of want) fetched[u] = await toPage<string>(tabId, { op: 'fetch', url: u })
  return course('outline', [{ url, title: tab.title ?? '', fetched }])
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  onMessage(msg as ToSw, sender).then(reply, (e: Error) => reply({ error: e.message }))
  return true
})

// 测试：本机的假视频站当成 YouTube（和软件那边的 CN_VIDEO_TEST_ORIGIN 一样；正式用时 storage 里没有这一项）
const testOrigin = (v: unknown) => setVideoTestOrigin(typeof v === 'string' && /^http:\/\/127\.0\.0\.1:\d+$/.test(v) ? v : null)
const originRead = store.get('videoTestOrigin').then((r) => testOrigin(r.videoTestOrigin))
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'local' && 'videoTestOrigin' in ch) testOrigin(ch.videoTestOrigin!.newValue)
})

// 每 30 秒：画布笔记打开了没有，暂存的保存进去
chrome.alarms.create('flush', { periodInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'flush') void flush()
})
chrome.runtime.onStartup.addListener(() => void flush())
chrome.runtime.onInstalled.addListener(() => void hello().then(() => flush()))
chrome.tabs.onUpdated.addListener((_id, ch, tab) => {
  // 载完的标签页（不管在不在前面）：图标小点、网页上的记号；顺手看看暂存能不能保存了
  if (ch.status === 'complete') void hello().then(() => refreshTab(tab)).then(() => flush()).catch(() => undefined)
})
chrome.tabs.onActivated.addListener(({ tabId }) => void chrome.tabs.get(tabId).then((t) => refreshTab(t)).catch(() => undefined))
void hello().then(() => flush())
