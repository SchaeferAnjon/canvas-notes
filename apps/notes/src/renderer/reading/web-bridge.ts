/**
 * 右栏网页和「读」之间的桥：
 * - 阅读视图：向网页预加载要正文块（preload/webview-reader.ts 回 cn:read:page）；
 * - 框着问：网页里按住 ⌘ 框好一块，预加载发 cn:read:box，这里截那一块的图、交给订阅的人（App 决定进哪个 AI、笔记记到哪）。
 */
import type { ReaderPage, WebBox } from '../../shared/web-reader'
import type { WebviewEl } from '../web/WebView'

let seq = 0
const waiting = new Map<number, { resolve(p: ReaderPage): void; reject(e: Error): void }>()

/**
 * 网页发来的：stage 框好了（截图放进输入框）、explain / quote 按了键、cancel 取消、gone 网页滚了框没了（截图留着）；
 * 工具条（界面这边画，web/WebBoxBar.tsx，task-4y6p0）点了的：explain、translate、quote、copy、cmd（自己加的那颗）、settings（翻译设置）、cancel；
 * translate 不往下交（task-7g4l8）：叫网页在框下面弹译文小卡（preload/tr-card.ts），工具栏收起；卡上点了「问 AI」网页才发 tr-ask（带译文 tr）
 */
export type BoxAction = 'stage' | 'explain' | 'translate' | 'tr-ask' | 'quote' | 'copy' | 'settings' | 'cancel' | 'cmd' | 'gone'
export interface WebBoxEvent {
  action: BoxAction
  box?: WebBox
  wcId: number
  /** 发来的那个网页（问完记到哪篇以后收起它的框：clearWebBox） */
  view: WebviewEl
  /** cmd：自己加的那颗命令的 id */
  cmd?: string
}
const subs = new Set<(e: WebBoxEvent) => void>()

export function onWebBox(cb: (e: WebBoxEvent) => void): () => void {
  subs.add(cb)
  return () => subs.delete(cb)
}

/** 现在框着的那一块（工具条画在它旁边）；没框着是 null */
export type ShownBox = { box: WebBox; wcId: number; view: WebviewEl }
let shown: ShownBox | null = null
const shownSubs = new Set<() => void>()
const setShown = (v: ShownBox | null) => {
  if (v === shown) return
  shown = v
  for (const f of shownSubs) f()
}
export const shownWebBox = () => shown
export function onShownWebBox(f: () => void): () => void {
  shownSubs.add(f)
  return () => shownSubs.delete(f)
}

function emit(e: WebBoxEvent) {
  if (e.action === 'stage' && e.box) setShown({ box: e.box, wcId: e.wcId, view: e.view })
  else if ((e.action === 'cancel' || e.action === 'gone') && shown?.view === e.view) setShown(null)
  for (const s of subs) s(e)
}

/** 工具条上点了一颗：和网页里按了键走同一条路（App 的 onWebBox）；bar 是工具条在网页里的位置（问「记到哪篇」的弹层贴它） */
export function webBoxAct(action: BoxAction, opts: { cmd?: string; bar?: WebBox['bar'] } = {}) {
  const s = shown
  if (!s) return
  if (action === 'translate') {
    // 翻译：网页在框下面弹译文小卡、跟着网页滚，不进右栏 AI 对话；框留着，工具栏收起（卡关了网页报 cancel，问了 AI 报 tr-ask）
    s.view.send('cn:tr-box')
    return setShown(null)
  }
  if (action === 'cancel') clearWebBox(s.view)
  emit({ action, wcId: s.wcId, view: s.view, box: { ...s.box, ...(opts.bar ? { bar: opts.bar } : {}) }, ...(opts.cmd ? { cmd: opts.cmd } : {}) })
}

export function webReadIpc(el: WebviewEl, channel: string, args: unknown[]) {
  if (channel === 'cn:read:page') {
    const [id, page, error] = args as [number, ReaderPage | null, string | null]
    const w = waiting.get(id)
    if (!w) return
    waiting.delete(id)
    if (page && Array.isArray(page.blocks)) w.resolve(page)
    else w.reject(new Error(error ?? '网页正文抽不出来'))
  } else if (channel === 'cn:read:box') {
    const b = args[0] as (Partial<WebBox> & { action?: BoxAction }) | undefined
    if (!b?.action) return
    let wcId: number
    try {
      wcId = el.getWebContentsId()
    } catch {
      return
    }
    const ok = b.rect && typeof b.url === 'string' && typeof b.text === 'string'
    // 工具条在哪：四个数都对才用
    const bar = b.bar
    if (bar && ![bar.x, bar.y, bar.w, bar.h].every((n) => typeof n === 'number' && Number.isFinite(n))) delete b.bar
    // 译文小卡上点了「问 AI」带来的译文（task-7g4l8）
    if (b.tr !== undefined && (typeof b.tr !== 'string' || !b.tr.trim())) delete b.tr
    else if (b.tr) b.tr = b.tr.slice(0, 20_000)
    emit({ action: b.action, wcId, view: el, ...(ok ? { box: b as WebBox } : {}) })
  }
}

/** 这个网页的正文块（阅读视图） */
export function readerOf(el: WebviewEl): Promise<ReaderPage> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      waiting.delete(id)
      reject(new Error('网页太久没回应，阅读视图没打开'))
    }, 20_000)
    waiting.set(id, {
      resolve: (p) => (clearTimeout(t), resolve(p)),
      reject: (e) => (clearTimeout(t), reject(e)),
    })
    el.send('cn:reader', id)
  })
}

/** 网页那边的框和工具条收起来（发出去了、取消了） */
export function clearWebBox(el: WebviewEl | null) {
  el?.send('cn:read:clear')
  if (el && shown?.view === el) setShown(null)
}

// ---------------------------------------------------------------- 阅读视图开在中间栏

/** 开着的阅读视图的正文（按网址）；重开软件后没有，要回网页再开一次 */
const pages = new Map<string, ReaderPage>()
const openSubs = new Set<(p: ReaderPage) => void>()
export const readerPage = (url: string) => pages.get(url) ?? null

export function onOpenWebRead(cb: (p: ReaderPage) => void): () => void {
  openSubs.add(cb)
  return () => openSubs.delete(cb)
}

/** 右栏网页 → 中间栏「<标题> · 阅读视图」 */
export async function openWebRead(el: WebviewEl) {
  const p = await readerOf(el)
  if (!p.blocks.some((b) => b.kind === 'text' || b.kind === 'heading')) throw new Error('这一页没抽出正文，阅读视图打不开')
  pages.set(p.url, p)
  for (const s of openSubs) s(p)
}
