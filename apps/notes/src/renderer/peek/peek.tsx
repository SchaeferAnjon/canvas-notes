/**
 * 按住 ⌘ 悬停弹出那一篇（task-hqula，照 Obsidian 的页面预览）。用户：「文章里面的链接 能不能也做成 Obsidian 那样
 * 按住 Command 把鼠标滑上去的时候 另一篇文章就会弹出来?」
 *
 * - 按住 ⌘ 停在链接上（或先停着再按 ⌘，点一下 ⌘ 就松开也算）：弹出一个浮窗，里面是整篇，和打开这篇时同一套画法（doc-editing.ts 的 docLook：标题、提示块、图片、公式、表格、
 *   视频卡、时刻块、白板卡、AI 块，注释和位置行藏着；task-nxz77 以前这里另列了一份清单，漏了视频块，注释和图片原文露出来），只读、能滚；
 *   链到某几行、某个标题、某个块的滚到那里，那几行左边一道强调色竖线 + 淡底（同 ⌘点打开时闪的那道）。
 *   白板卡弹那块白板（列和卡）转到那张卡；PDF 页码弹那一页（框画出来）；网页弹网址和那几个字；库里没有的照实说。
 *   库里的 HTML 弹那一页（中间栏同一套沙箱，脚本照常跑），滚到链接指的那一段；视频、压缩包这些看不了的只弹一行小条（文件名 · 打开）（task-rl73y）。
 * - 指着的就是中间正开着的那篇（笔记、PDF、HTML）：⌘ 悬停时那一段在中间看得见就不弹、闪一下，不在屏上照旧弹浮窗；单点中间滚过去（here.ts，task-rl73y）。
 * - 弹出来以后一直留着（⌘预览常驻）：松开 ⌘、鼠标移开都不收，点浮窗外面、Esc（收最上面一层）、按着 ⌘ 停到另一个链接上（换成那一篇）才收；
 *   浮窗里能滚、能点链接（点一下在上面再套一层、⌘点打开，和别处一样）；浮窗里的链接再 ⌘ 悬停也套一层（最多 MAX_DEPTH 层）。
 * - 左键点链接（cite.tsx 的点法）弹的也是这个浮窗（clickPeek）：链接点开和悬停同一套预览，同一个链接上再点一下收起。
 * - 快：按下 ⌘（或按着 ⌘ 移到链接上）就去认、去读，文件列表用记着的那份（files/store.ts 的 listFiles），整篇读好一次画出来。
 * - 认链接、开法全用 cite.tsx 的（findCite / pageCite / openCite）：点一下出预览、⌘点打开、⇧⌘点开在后面照旧，⌘ 悬停弹出后再 ⌘点 = 打开。
 * - 哪里的链接都认：AI 回答、旁支、讲解卡、白板卡里的 a.cite；读 PDF 的「第 N 页」；文档编辑器和只读文档（梦游对照、浮窗自己）里的
 *   .cm-wikilink / .cm-link；别处标了 data-peek-href / data-peek-wiki 的（数据库格子、读 PDF 笔记里的双链）。
 * 开着的那篇用编辑器里的字；几千行的也不卡：浮窗里是 CodeMirror，只画看得见的那一截。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { onRemoteDismiss } from '@cn/design/dismiss'
import { anchorLines, type CiteAnchor, pageLinkOf, splitDoc, unitId } from '@cn/format'
import { EditorState, type Extension, Facet, Prec, RangeSetBuilder } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { headingScroll } from '../heading-jump'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Root } from 'react-dom/client'
import { ipcOn } from '../crash/ipc'
import { guardedRoot } from '../crash/root'
import type { CommitInfo } from '../../shared/api'
import { t } from '../../shared/i18n'
import { titleOf } from '../../shared/layout'
import { parseFragment } from '../../shared/web-link'
import { docLook, noteIndexFeed } from '../doc-editing'
import { rangeBox } from '../doc-zoom'
import { editorHost } from '../editor-host'
import { type BranchFiles, citeClicks, findCite, type Found, openCite, pageCite, pageOfOpenPdf, setClickPreview } from '../cite'
import { citeAuto } from '../cite-names'
import { app } from '../ctx/actions'
import { linkAt } from '../ctx/editor-menu'
import { usePdfPage, usePdfQuote } from '../doc-board/pdf-page'
import { listFiles } from '../files/store'
import { keyFor } from '../keys'
import { hideLinkCard } from '../link-card'
import { Markdown } from '../md-render'
import { prettyUrl } from '../md-link'
import { NoteDoc } from '../note-doc'
import { Favicon } from '../web/favicons'
import { HTML_SANDBOX, type HtmlSpot, htmlNav, htmlSpot, navUrl, vaultUrl } from '../reading/html-frame'
import { hereOf } from './here'
import './peek.css'

/**
 * 按下 ⌘ / 按着 ⌘ 移到链接上，等多久才弹：⌘ 点别处、按 ⌘S 这种快捷键时鼠标正好停在链接上，不顺手弹出来常驻；
 * 按着 ⌘ 扫过一串链接时不一路换。认链接、读文件和它同时跑，弹出来总共 100 ms 上下（要求 150 ms 内）
 */
const OPEN_MS = 80
/** 要弹的时候窗口正失焦（按住 ⌘ 时 CheatSheet 这类软件弹了浮层、切到别的软件）：等它回来多久，过了不弹 */
const REFOCUS_MS = 1500
/** 最多套几层 */
const MAX_DEPTH = 6
const W = 520
const H = 460
const EDGE = 8
const GAP = 6

/** 只读文档里链接指着梦游分支上才有的文件时开那一份（梦游对照登记，和 citeClicks 的 branch 一样） */
export const peekBranch = Facet.define<() => BranchFiles, (() => BranchFiles) | null>({ combine: (v) => v[0] ?? null })

/** 指着的一个链接：el 是浮窗贴着的那个元素；key 认「还是不是同一个」；from：文档里的照文档的开法（右栏 AI 跟着换），别处照引用的 */
type Link = { el: HTMLElement; key: string; label: string; resolve(): Promise<Found> }
type Layer = { el: HTMLDivElement; root: Root; src: HTMLElement; key: string; press: number }

// ---------- 量快慢（测试实例里挂到 window.__cnPeek，e2e/peek-speed.spec.ts 读） ----------

type Times = Record<string, number>
let times: Times = {}
const stamp = (k: string) => void (times[k] ??= performance.now())
function startTimes() {
  times = { at: performance.now() }
  if (!window.cnCrash?.e2e) return
  const w = window as unknown as { __cnPeek?: Times[] }
  ;(w.__cnPeek ??= []).push(times)
}

// ---------- 读 ----------

/** 一篇笔记的字：开着的用编辑器里的（还没存的也算），别的直接读那一个文件（一次几毫秒，不用先把整个库列一遍看修改时间） */
async function noteText(path: string): Promise<string> {
  const live = [...NoteDoc.open].find((d) => d.path === path)
  if (live) return live.text
  return (await window.cn.readNote(path)).text
}

/** 梦游分支上那一份（那次提交里的） */
const branchText = (path: string, rev: string) => window.cn.diffFiles({ kind: 'version', hash: rev, path }).then((r) => r.files[0]?.after ?? '')

// ---------- 认指着的是哪个链接 ----------

const ids = new WeakMap<object, number>()
let nextId = 0
const idOf = (o: object) => {
  let n = ids.get(o)
  if (n === undefined) ids.set(o, (n = ++nextId))
  return n
}
const baseOf = (el: Element) => el.closest<HTMLElement>('[data-cite-base]')?.dataset.citeBase ?? ''
const textOf = (el: Element) => el.textContent ?? ''

function linkUnder(at: Element | null): Link | null {
  if (!at?.closest) return null
  const cite = at.closest<HTMLElement>('a.cite')
  if (cite) {
    const link = { href: cite.dataset.href, wiki: cite.dataset.wiki, label: textOf(cite) }
    const base = baseOf(cite)
    return { el: cite, key: 'e' + idOf(cite), label: link.label, resolve: () => findCite(link, base) }
  }
  // 光写页码的「第 4 页」：读 PDF 的 AI 回答、读 PDF 的笔记里是开着的那份；白板卡里按这块白板的来源、前后的页码链接找
  const pg = at.closest<HTMLElement>('a.pg[data-page]')
  if (pg) {
    const page = Number(pg.dataset.page)
    const label = textOf(pg)
    const pdf = pg.closest<HTMLElement>('[data-cite-pdf]')?.dataset.citePdf ?? pg.closest<HTMLElement>('[data-peek-pdf]')?.dataset.peekPdf
    if (pdf) return { el: pg, key: 'e' + idOf(pg), label, resolve: () => pageOfOpenPdf(pdf, page, pg.dataset.text) }
    const card = pg.closest<HTMLElement>('[data-from]')
    const note = baseOf(pg)
    if (!card || !note) return null
    const href = pg.dataset.href ?? `#page=${page}`
    return { el: pg, key: 'e' + idOf(pg), label, resolve: async () => pageCite(note, href, await noteText(note), Number(card.dataset.from), label) }
  }
  const mark = at.closest<HTMLElement>('[data-peek-href], [data-peek-wiki]')
  if (mark) {
    const link = { href: mark.dataset.peekHref, wiki: mark.dataset.peekWiki, label: textOf(mark) }
    const base = baseOf(mark)
    return { el: mark, key: 'e' + idOf(mark), label: link.label, resolve: () => findCite(link, base) }
  }
  const ed = at.closest<HTMLElement>('.cm-editor')
  return ed ? editorLink(ed, at) : null
}

/** 编辑器（文档、梦游对照、浮窗里）的双链和 [字](链接)：相对这一篇认，和 ⌘点一样 */
function editorLink(ed: HTMLElement, at: Element): Link | null {
  const view = EditorView.findFromDOM(ed)
  if (!view) return null
  const base = view.state.facet(editorHost).path()
  const branch = view.state.facet(peekBranch)
  const vid = idOf(view)
  const wiki = at.closest<HTMLElement>('.cm-wikilink')
  if (wiki) {
    const w = wiki.dataset.wiki ?? ''
    const line = view.state.doc.lineAt(view.posAtDOM(wiki, 0))
    return { el: wiki, key: `cm${vid}:${line.from}:${w}`, label: wiki.dataset.target ?? textOf(wiki), resolve: () => findCite({ wiki: w }, base, branch?.()) }
  }
  const el = at.closest<HTMLElement>('.cm-link')
  if (!el) return null
  const pos = view.posAtDOM(el, 0)
  const line = view.state.doc.lineAt(pos)
  const hit = linkAt(line.text, pos - line.from)
  if (!hit || hit.kind === 'image') return null
  if (hit.kind === 'wiki') return { el, key: `cm${vid}:${line.from}:${hit.target}`, label: hit.target, resolve: () => findCite({ wiki: hit.target }, base, branch?.()) }
  const { url, text } = hit
  return {
    el,
    key: `cm${vid}:${line.from}:${url}`,
    label: text,
    resolve: () => (pageLinkOf(base, url) ? pageCite(base, url, view.state.doc.toString(), pos, text) : findCite({ href: url, label: text }, base, branch?.())),
  }
}

// ---------- 几层浮窗 ----------

const layers: Layer[] = []
let meta = false
/** 这一次按住 ⌘ 是第几次（浮窗记着自己是哪一次按着时弹的：按 ⌘S 这种快捷键时顺手弹出来的，按下那个键就收） */
let press = 0
let px = -1
let py = -1
let openT: ReturnType<typeof setTimeout> | undefined
let openKey = ''
/** 正等着弹的那个链接（按下 ⌘ 时认出来的）：⌘ 已经松开也接着弹，只要鼠标还在它上面（task-qeodu） */
let pending: HTMLElement | null = null
let token = 0
/** 指着的链接就是中间正开着的那篇、已经闪过了（还停在它上面时不再闪）；移到别的链接上清掉 */
let hereKey = ''

const under = () => (px < 0 ? null : document.elementFromPoint(px, py))
/** n 在第几层浮窗里（最里面那层），不在浮窗里是 -1 */
const depthOf = (n: Node | null) => layers.findLastIndex((l) => !!n && l.el.contains(n))
/** 链接卡（浮窗里指着 [字](网址) 出的）：点在它上面不收浮窗 */
const onCard = (n: Element | null) => !!n?.closest?.('.lk-card-host')

/** 从第 i 层起都收掉 */
function closeFrom(i: number) {
  for (const l of layers.splice(Math.max(0, i))) {
    l.root.unmount()
    l.el.remove()
  }
}

/** 浮窗里 ⌘点打开了：先藏起来，等开好（cite.tsx 那边还要读那个链接）再拆 */
function closeSoon() {
  cancelOpen()
  const gone = layers.splice(0)
  for (const l of gone) l.el.style.display = 'none'
  setTimeout(() => gone.forEach((l) => (l.root.unmount(), l.el.remove())), 1500)
}

function cancelOpen() {
  clearTimeout(openT)
  openT = undefined
  openKey = ''
  pending = null
  token++
}

/**
 * 按着 ⌘ 指着 at：是链接就弹出来（换掉同一层原来那个）。一指上就去认、去读，等的那一下（OPEN_MS）和读文件叠在一起
 */
function want(at: Element | null) {
  // 松开了 ⌘（点一下 ⌘ 就松开）：正等着弹的那个链接鼠标还在上面就接着等，移开了才算了（触控板上手指一碰就有一两像素的移动）
  if (!meta && pending && at && pending.contains(at)) return
  const link = meta ? linkUnder(at) : null
  if (link?.key !== hereKey) hereKey = ''
  if (!link) return cancelOpen()
  if (link.key === hereKey) return cancelOpen()
  const parent = depthOf(link.el)
  const next = layers[parent + 1]
  if (next && (next.src === link.el || next.key === link.key)) return cancelOpen()
  if (parent + 1 >= MAX_DEPTH) return cancelOpen()
  if (openKey === link.key) return
  cancelOpen()
  openKey = link.key
  pending = link.el
  const my = token
  startTimes()
  const ready = load(link)
  ready.catch(() => {})
  openT = setTimeout(() => void ready.then((got) => my === token && show(link, parent, got)), OPEN_MS)
}

type Loaded = { found: Found; text: string | null }

/** 认出是什么，是笔记的连字一起读好（浮窗一画出来就是整篇，不再空一下） */
async function load(link: Link): Promise<Loaded> {
  return readFound(await link.resolve())
}

async function readFound(found: Found): Promise<Loaded> {
  stamp('resolved')
  const md = 'path' in found && /\.md$/i.test(found.path)
  // 读不出来（刚删了）：头上照样写是哪篇，正文空着
  const text = !md || found.kind === 'outside' ? null : await (found.kind === 'branch' ? branchText(found.path, found.rev) : noteText(found.path)).catch(() => null)
  stamp('text')
  return { found, text }
}

function show(link: Link, parent: number, got: Loaded) {
  // 窗口这会儿失焦：等它回来再弹，鼠标还在链接上就照样弹；REFOCUS_MS 没回来算了（⌘Tab 切走了）
  if (away) {
    const my = token
    const back = () => {
      clearTimeout(giveUp)
      if (my === token) show(link, parent, got)
    }
    const giveUp = setTimeout(() => {
      backs.delete(back)
      if (my === token) cancelOpen()
    }, REFOCUS_MS)
    backs.add(back)
    return
  }
  openT = undefined
  openKey = ''
  pending = null
  // 不看 ⌘ 还按没按着：按下那一下就定了要弹（点一下 ⌘ 比认链接、读文件快，以前松开就作废，所以时有时无，task-qeodu）；
  // 这中间按了别的键（⌘S）、按下了鼠标、移开了都已经 cancelOpen
  if (!link.el.isConnected) return
  const at = under()
  if (!at || !link.el.contains(at)) return
  // 指着的是中间正开着的那篇：那一段看得见就不弹、闪一下（这一层上面原来弹着的收掉）；不在屏上照旧弹浮窗，不挪中间正在读的位置
  const here = hereOf(got.found, link.label, link.el)
  if (!here) return mount(link.el, link.key, parent, got, link.label, press)
  hereKey = link.key
  const pressed = press
  void here.hover().then((r) => {
    // 回话前已经移开、松了 ⌘、换了一次 ⌘：不弹
    const at = under()
    if (hereKey !== link.key || press !== pressed || !link.el.isConnected || !at || !link.el.contains(at)) return
    if (r !== 'hidden') return closeFrom(parent + 1)
    hereKey = ''
    mount(link.el, link.key, parent, got, link.label, press)
  })
}

/** 在第 parent 层上面挂一层浮窗，贴着 src；press：⌘ 悬停时是这一次按 ⌘ 的编号，左键点开的是 -1（按 ⌘S 这种键时不收） */
function mount(src: HTMLElement, key: string, parent: number, got: Loaded, label: string, pressed: number) {
  closeFrom(parent + 1)
  hideLinkCard()
  const el = document.createElement('div')
  el.className = 'pk'
  el.dataset.depth = String(layers.length)
  el.style.zIndex = String(990 + layers.length)
  document.body.appendChild(el)
  const root = guardedRoot(el, 'peek')
  const layer: Layer = { el, root, src, key, press: pressed }
  layers.push(layer)
  // 软件按名字认的链接（AI 回答里没写成链接的名字）：多一行为什么认、「不是这篇」（cite-names.tsx，左键点和 ⌘ 悬停一样）
  const auto = citeAuto(src, () => closeFrom(layers.indexOf(layer)))
  flushSync(() => root.render(<Peek c={got.found} text={got.text} label={label} auto={auto} />))
  stamp('head')
  placeLayer(layer)
  requestAnimationFrame(() => stamp('shown'))
}

/**
 * 左键点一个链接（cite.tsx 的点法：AI 回答、白板卡、梦游对照、浮窗里……）：弹出的和 ⌘ 悬停是同一个浮窗（链接点开和悬停同一套预览，
 * 2026-11-26 用户：「鼠标左键这里和悬停预览用同一套吧」）。同一个链接上再点一下收起；点在浮窗里的链接上是在它上面再套一层
 */
function clickPeek(src: HTMLElement, found: Found, label: string) {
  const parent = depthOf(src)
  const next = layers[parent + 1]
  if (next?.src === src) return closeFrom(parent + 1)
  if (parent + 1 >= MAX_DEPTH) return
  cancelOpen()
  // 指着的是中间正开着的那篇：不弹，中间滚到那一段、闪一下，不开新标签
  const here = hereOf(found, label, src)
  if (here) {
    closeFrom(parent + 1)
    return here.click()
  }
  const my = token
  startTimes()
  void readFound(found).then((got) => my === token && src.isConnected && mount(src, 'c' + idOf(src), parent, got, label, -1))
}

/** 左键点开的那层还开着：点的是不是它的链接（同一个链接上再点一下是收起，按下时先别收）；⌘ 悬停弹的照旧按下就收 */
const isSrc = (n: Element | null) => !!n && layers.some((l) => l.press === -1 && l.src.contains(n))

/** 贴着它的链接放；右栏「相关」那种整栏都是条目的：浮窗放在那一栏左边，顶和这一条对齐（设计页 44 1.4），不盖住别的条目 */
function placeLayer(l: Layer) {
  const beside = l.src.closest<HTMLElement>('[data-peek-side="left"]')
  if (beside) placeLeft(l.el, l.src.getBoundingClientRect(), beside.getBoundingClientRect())
  else place(l.el, l.src.getBoundingClientRect())
}

/** 链接没了（换了标签、关了那一篇、收下了那一条）：从它那层起收掉；还在的跟着链接挪 */
function follow() {
  const gone = layers.findIndex((l) => !l.src.isConnected || !l.src.getClientRects().length)
  if (gone >= 0) closeFrom(gone)
  for (const l of layers) placeLayer(l)
}
let followQueued = false
function followSoon() {
  if (followQueued || !layers.length) return
  followQueued = true
  requestAnimationFrame(() => {
    followQueued = false
    follow()
  })
}

/** 定宽：一般 max 那么宽；只有一行小条的（.pk-line）按字的宽，最宽 max。返回定下的宽 */
function fitWidth(el: HTMLElement, max: number): number {
  if (!el.querySelector('.pk-line')) {
    el.style.width = `${max}px`
    return max
  }
  el.style.width = 'max-content'
  const w = Math.min(max, Math.ceil(el.getBoundingClientRect().width))
  el.style.width = `${w}px`
  return w
}

/**
 * 浮窗能放的地方：窗口里去掉右图标栏和底栏（task-nxz77：以前贴着窗口右下角放，盖住右图标栏最下面的 AI 圆钮，
 * 浮窗右下角露出被裁掉一半的圆钮）。vw / vh 是能放到的右边、下边
 */
function room(): { vw: number; vh: number } {
  const rail = document.querySelector('nav.abar.right')?.getBoundingClientRect()
  const bar = document.querySelector('footer.status')?.getBoundingClientRect()
  return {
    vw: rail?.width ? Math.min(window.innerWidth, rail.left + EDGE) : window.innerWidth,
    vh: bar?.height ? Math.min(window.innerHeight, bar.top + EDGE) : window.innerHeight,
  }
}

/** 放在 box 左边（右边离 box 左边线 GAP），顶对着 r 的顶，上下不出窗口 */
function placeLeft(el: HTMLElement, r: DOMRect, box: DOMRect) {
  const { vh } = room()
  const w = fitWidth(el, Math.min(W, box.left - GAP - EDGE))
  const h = Math.min(H, vh - 2 * EDGE)
  el.style.maxHeight = `${h}px`
  el.style.left = `${box.left - GAP - w}px`
  el.style.top = `${Math.max(EDGE, Math.min(r.top, vh - EDGE - h))}px`
  el.style.bottom = ''
  el.dataset.side = 'left'
}

/** 贴着链接：下面放得下这个浮窗（或比上面宽敞）放下面，不然翻到上面，不盖住链接；左右不出窗口。链接滚出窗口了：贴着那条窗口边留着 */
function place(el: HTMLElement, r: DOMRect) {
  const { vw, vh } = room()
  const w = fitWidth(el, Math.min(W, vw - 2 * EDGE))
  const top = Math.max(EDGE - GAP, Math.min(r.top, vh - EDGE))
  const bottom = Math.max(EDGE, Math.min(r.bottom, vh - EDGE + GAP))
  const below = vh - bottom - GAP - EDGE
  const above = top - GAP - EDGE
  // 按浮窗实际要多高算（短的一篇只有一两段）：下面放得下就放下面，不往上翻去盖别的
  el.style.maxHeight = `${H}px`
  const need = Math.min(H, el.offsetHeight)
  const down = below >= need || below >= above
  const h = Math.max(120, Math.min(H, down ? below : above))
  el.style.maxHeight = `${h}px`
  el.style.left = `${Math.max(EDGE, Math.min(r.left, vw - EDGE - w))}px`
  el.style.top = down ? `${bottom + GAP}px` : ''
  // CSS 的 bottom 从窗口下沿量，不是从能放的下边（底栏上面）量
  el.style.bottom = down ? '' : `${window.innerHeight - top + GAP}px`
  el.dataset.side = down ? 'below' : 'above'
}

/** 按着 ⌘ 时浮窗里的链接也和文档里一样变色（.cn-meta，NoteDoc 只管自己那份） */
function metaClass() {
  for (const l of layers) for (const e of l.el.querySelectorAll('.cm-editor')) e.classList.toggle('cn-meta', meta)
}

/**
 * 窗口真失焦了（切到别的软件、别的软件弹了浮层抢走焦点）。焦点进了软件里嵌的小框、右栏网页不算：窗口也收到 blur，但 document.hasFocus() 还是真的。
 * 窗口回来（focus）、软件窗口或嵌的页面里又收到按键，就是回来了
 */
let away = false
/** 等窗口回来再弹的 */
const backs = new Set<() => void>()
function cameBack() {
  away = false
  const list = [...backs]
  backs.clear()
  for (const f of list) f()
}

/** 按着 ⌘ 没有：换了才算（窗口的 keydown 和主进程转来的同一下各到一次，只算一次）。松开不收正等着的那个（want 管移开） */
function setMeta(on: boolean) {
  if (on === meta) return false
  meta = on
  if (on) {
    press++
    hereKey = ''
  }
  metaClass()
  return true
}

/** 按下 ⌘：鼠标底下是链接就去认、去弹（窗口的 keydown、主进程转来的 peek:key 都走这里） */
function metaDown() {
  if (setMeta(true)) want(under())
}

/** 按着 ⌘ 时按了别的键（⌘S、⌘K 这些快捷键）：按的是键，不是要看那一篇。这一次按住 ⌘ 时才弹出来的收掉，之前就开着的留着 */
function comboKey() {
  cancelOpen()
  const mine = layers.findIndex((l) => l.press === press)
  if (mine >= 0) closeFrom(mine)
}

/** 嵌的页面里按的键（软件窗口自己收不到的那些）：esc 收最上面一层（浮窗里出的链接卡开着时先收卡，那是它自己的事） */
function remoteKey(what: 'down' | 'up' | 'key' | 'esc') {
  cameBack()
  if (what === 'down') return metaDown()
  if (what === 'up') return void setMeta(false)
  if (what === 'key') return comboKey()
  cancelOpen()
  if (layers.length && !document.querySelector('.lk-card-host:not([hidden])')) closeFrom(layers.length - 1)
}

const MODS = new Set(['Meta', 'Control', 'Shift', 'Alt'])

/**
 * main.tsx 里装一次。弹出来以后一直留着（⌘预览常驻，用户：「按了 cmd 之后一直出现，点击空白才消失」）：
 * 松开 ⌘、鼠标移开都不收；点浮窗外面、按 Esc、按着 ⌘ 停到另一个链接上（换成那一篇）才收。
 */
export function installPeek() {
  setClickPreview({ show: clickPeek, hide: () => closeFrom(0) })
  // 文件列表先列好记着：第一次 ⌘ 悬停也不用等主进程走一遍整个库（还没打开库时列不出来，用到时再列）
  requestIdleCallback(() => void listFiles().catch(() => {}), { timeout: 3000 })
  window.addEventListener(
    'pointermove',
    (e) => {
      px = e.clientX
      py = e.clientY
      setMeta(e.metaKey || e.ctrlKey)
      want(e.target as Element)
    },
    true,
  )
  // 焦点在右栏网页里时窗口收不到按键：主进程转来（main/peek-keys.ts）；嵌的 HTML 小框里的在下面 message 那里
  ipcOn(window.cn.onPeekKey, 'cn.onPeekKey')(remoteKey)
  window.addEventListener(
    'keydown',
    (e) => {
      cameBack()
      if (e.key === 'Meta' || e.key === 'Control') {
        if (!e.repeat) metaDown()
        return
      }
      if (MODS.has(e.key)) return
      if (e.key !== 'Escape') {
        if (e.metaKey || e.ctrlKey) comboKey()
        else cancelOpen()
        // 按键可能换了标签、关了那一篇：链接没了的收掉
        return followSoon()
      }
      cancelOpen()
      // esc 收最上面一层；浮窗里出的链接卡开着时先收卡（它们自己接）
      if (!layers.length || document.querySelector('.lk-card-host:not([hidden])')) return
      e.preventDefault()
      e.stopPropagation()
      closeFrom(layers.length - 1)
    },
    true,
  )
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'Meta' || e.key === 'Control') setMeta(false)
    },
    true,
  )
  // 窗口失焦：⌘ 当成松开了（回来以后按没按着，下一次按键、鼠标移动会说）。正等着弹的不作废，show 等窗口回来再弹：
  // 按住 ⌘ 时 CheatSheet 这类软件弹浮层抢走一下焦点，回来照样弹；⌘Tab 切走了不回来就不弹（task-qeodu）
  window.addEventListener('blur', () => {
    setMeta(false)
    // 焦点进了嵌的小框时 hasFocus 在 blur 之后才变回真：下一轮再看
    setTimeout(() => (away = !document.hasFocus()))
  })
  window.addEventListener('focus', cameBack)
  // 点浮窗外面（空白处、别的地方）：都收；点在第 i 层里：它上面那几层收；点在链接卡上、点在左键点开它的那个链接上（再点一下是收起，click 时管）不算。按下了就不再弹（⌘点是要打开，不是看）
  window.addEventListener(
    'pointerdown',
    (e) => {
      cancelOpen()
      const at = e.target as Element
      if (layers.length && !onCard(at) && !isSrc(at)) closeFrom(depthOf(at) + 1)
    },
    true,
  )
  // 点进网页（webview 里的按下不冒泡到软件窗口）：都收；在网页里按 Esc：收最上面一层（公共的 onRemoteDismiss）
  onRemoteDismiss((what) => {
    if (!layers.length) return
    cancelOpen()
    closeFrom(what === 'down' ? 0 : layers.length - 1)
  })
  // 嵌的 HTML 小框（AI 回答里的图、中间栏的 HTML、笔记里的可视化、浮窗里的 HTML；焦点在它里面时软件收不到按键）：它报来的按键（main/peek-keys.ts 的 KEYS）
  window.addEventListener('message', (e) => {
    const what = (e.data as { cnKey?: unknown } | null)?.cnKey
    if (what !== 'down' && what !== 'up' && what !== 'key' && what !== 'esc') return
    if (![...document.querySelectorAll('iframe')].some((f) => f.contentWindow === e.source)) return
    remoteKey(what)
  })
  // 浮窗里 ⌘点链接：照旧打开（cite.tsx 接），浮窗跟着收
  window.addEventListener(
    'click',
    (e) => {
      const at = e.target as Element
      if ((e.metaKey || e.ctrlKey) && e.button === 0 && depthOf(at) >= 0 && linkUnder(at)) closeSoon()
    },
    true,
  )
  // 链接所在的那一栏滚了、窗口变了：浮窗跟着链接挪（不收）
  window.addEventListener('scroll', followSoon, true)
  window.addEventListener('resize', followSoon)
}

// ---------- 浮窗里画什么 ----------

type PdfFound = Extract<Found, { kind: 'pdf' }>

const folderOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const folderName = (p: string) => folderOf(p) || t('库根目录')
const lineText = (from: number, to: number) => (to > from ? t('第 {from}–{to} 行', { from, to }) : t('第 {line} 行', { line: from }))
const anchorText = (a: CiteAnchor) => ('line' in a ? lineText(a.line, a.end) : 'block' in a ? t('^{block} 那一段', { block: a.block }) : t('「{heading}」那一段', { heading: a.heading }))
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i
const HTML = /\.html?$/i

/** 读一样东西：还在读是 null */
function useLoad<T>(key: string, load: () => Promise<T>): T | null {
  const [got, setGot] = useState<{ key: string; v: T } | null>(null)
  useEffect(() => {
    let live = true
    void load().then((v) => live && setGot({ key, v }))
    return () => void (live = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return got?.key === key ? got.v : null
}

/** 引到的那几行：一块淡底、左边 2px 强调色竖线（同 insert-flash 的那道，挂在 .cm-editor 上，左沿在正文左边外 8，垫在字下面，一直亮着）；行上记 pk-hit（测试认） */
function hitLines(from: number, to: number): Extension {
  const span = (view: EditorView) => {
    const d = view.state.doc
    const a = Math.max(1, Math.min(from, d.lines))
    return { a, z: Math.max(a, Math.min(to, d.lines)) }
  }
  const bar = ViewPlugin.fromClass(
    class {
      el = document.createElement('div')
      constructor(readonly view: EditorView) {
        this.el.className = 'pk-hitbar'
        this.el.setAttribute('aria-hidden', 'true')
        view.dom.appendChild(this.el)
        this.place()
      }
      update(u: ViewUpdate) {
        if (u.geometryChanged || u.heightChanged || u.viewportChanged) this.place()
      }
      place() {
        this.view.requestMeasure({
          key: this,
          // 和打开文档那道竖线（insert-flash.ts）同一处换算（doc-zoom.ts 的 rangeBox）：浮窗哪天跟着缩放，也不会放大两次
          read: (view) => {
            const { a, z } = span(view)
            return rangeBox(view, { from: view.state.doc.line(a).from, to: view.state.doc.line(z).from })
          },
          write: (m) => {
            this.el.style.top = `${Math.round(m.top)}px`
            this.el.style.height = `${Math.max(4, Math.round(m.height))}px`
          },
        })
      }
      destroy() {
        this.el.remove()
      }
    },
  )
  const tint = EditorView.decorations.of((view) => {
    const { a, z } = span(view)
    const d = view.state.doc
    const b = new RangeSetBuilder<Decoration>()
    for (let n = a; n <= z; n++) b.add(d.line(n).from, d.line(n).from, Decoration.line({ class: 'pk-hit' }))
    return b.finish()
  })
  return [tint, bar]
}

/** 正文开头的「# 标题」不画（头上那一行已经写了），连着下面的空行；属性和打开时一样（藏起来，书摘那一行照画）*/
function hideTitle(text: string): Extension {
  const lines = text.split('\n')
  let i = 0
  let pos = 0
  const skip = () => (pos += lines[i++]!.length + 1)
  if (/^---\s*$/.test(lines[0] ?? '')) {
    skip()
    while (i < lines.length && !/^---\s*$/.test(lines[i]!)) skip()
    if (i < lines.length) skip()
  }
  while (i < lines.length && !lines[i]!.trim()) skip()
  if (!/^#\s/.test(lines[i] ?? '')) return []
  const from = pos
  skip()
  while (i < lines.length - 1 && !lines[i]!.trim()) skip()
  const to = Math.min(text.length, pos - 1)
  return Prec.highest(EditorView.decorations.of(Decoration.set([Decoration.replace({ block: true }).range(from, to)])))
}

/** 整篇：文档同一套实时预览，只读；带了几行 / 标题 / 块的滚到那里、那几行亮着 */
function DocView(props: { path: string; text: string; anchor?: CiteAnchor; range?: { from: number; to: number } | null; branch?: () => BranchFiles }) {
  const { path, text, anchor } = props
  const host = useRef<HTMLDivElement>(null)
  // 链到一个标题的框整节，到下一个同级标题前（2026-11-27 用户看对比图选的）；节比浮窗长时标题停在浮窗顶上，往下滚着看，底条一直框到节末
  const range = useMemo(() => props.range ?? (anchor ? anchorLines(text, anchor, { section: true }) : null), [text, anchor, props.range])
  useEffect(() => {
    const ext: Extension[] = [
      citeClicks(path, props.branch),
      ...(props.branch ? [peekBranch.of(props.branch)] : []),
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      EditorView.lineWrapping,
      // 和打开这篇时同一套画法（视频卡、时刻块、图片、公式、表格、提示块、位置行藏起来……），不另列一份
      docLook({ path: () => path, notice: (s) => app().notice(s) }),
      noteIndexFeed,
      hideTitle(text),
      ...(range ? [hitLines(range.from, range.to)] : []),
    ]
    stamp('text')
    const view = new EditorView({ parent: host.current!, state: EditorState.create({ doc: text, extensions: ext }) })
    stamp('view')
    requestAnimationFrame(() => stamp('shown'))
    view.dom.classList.toggle('cn-meta', meta)
    if (range) {
      const line = view.state.doc.line(Math.max(1, Math.min(range.from, view.state.doc.lines)))
      // 标题：和点开以后同一个滚法（heading-jump.ts），停在最上方；几行、一段滚到当中
      const head = !!anchor && 'heading' in anchor
      view.dispatch({ effects: head ? headingScroll(line.from) : EditorView.scrollIntoView(line.from, { y: 'center', yMargin: 16 }) })
    }
    return () => view.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, text, range])
  return (
    <>
      {anchor && !range && <p className="pk-msg">{t('未找到{where}，打开后定位到上次查看的位置', { where: anchorText(anchor) })}</p>}
      <div className="doc pk-doc" ref={host} data-testid="peek-doc" />
    </>
  )
}

/** 整篇（字在弹出前已经读好） */
function NoteBody(props: { path: string; text: string | null; anchor?: CiteAnchor }) {
  if (props.text === null) return null
  return <DocView path={props.path} text={props.text} anchor={props.anchor} />
}

/** 白板里的一张卡：画那块白板（一列一列，卡上是卡的字），转到那张卡、外圈亮着；白板上认不出那张卡就当文档看，滚到它那几行 */
function BoardBody({ path, id, text }: { path: string; id: string; text: string | null }) {
  const board = useMemo(() => (text === null ? null : splitDoc(text)), [text])
  const cols = useMemo(() => (board ? [...board.columns.filter((c) => c.cards.length || c.title).map((c) => ({ title: c.title, cards: c.cards })), ...(board.placed.length ? [{ title: null, cards: board.placed }] : [])] : []), [board])
  const has = cols.some((c) => c.cards.some((u) => unitId(u) === id))
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const hit = host.current?.querySelector<HTMLElement>('.pk-card.hit')
    const body = host.current?.closest<HTMLElement>('.pk-body')
    if (!hit || !body) return
    const a = hit.getBoundingClientRect()
    const b = body.getBoundingClientRect()
    body.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2)
    body.scrollTop += a.top + a.height / 2 - (b.top + b.height / 2)
  }, [cols])
  if (text === null) return null
  if (!has) {
    const i = text.split('\n').findIndex((l) => new RegExp(`<!--\\s*card\\b.*\\bid="?${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"?(\\s|-->)`).test(l))
    return <DocView path={path} text={text} range={i < 0 ? null : { from: i + 2, to: i + 2 }} />
  }
  return (
    <div className="pk-board" ref={host} data-testid="peek-board">
      {cols.map((c, ci) => (
        <div className={'pk-col' + (c.title === null ? ' bare' : '')} key={ci}>
          {c.title !== null && <h4>{c.title}</h4>}
          {c.cards.map((u, ui) => (
            <div key={ui} className={'pk-card' + (unitId(u) === id ? ' hit' : '')} data-id={unitId(u) ?? undefined}>
              <Markdown text={u.text.replace(/^\s*<!--.*-->\s*$/gm, '').trim()} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** PDF 那一页：整页，框画出来、滚到框在的那一截 */
function PageBody({ c }: { c: PdfFound }) {
  // 带着引的那句（页码链接跳到段）：框出点了会跳到的那一段，找到的在后一页 / 前一页就画那一页；找着的时候先不画
  const q = usePdfQuote(c.path, c.mtimeMs, c.page ?? 1, c.rect ? undefined : c.text)
  const page = q?.page ?? c.page ?? 1
  const url = usePdfPage(q === undefined ? null : c.path, c.mtimeMs, page, 960)
  const box = useRef<HTMLSpanElement>(null)
  const r = c.rect ?? q?.rect
  const center = () => {
    const b = box.current
    const body = b?.closest<HTMLElement>('.pk-body')
    if (!b || !body) return
    const a = b.getBoundingClientRect()
    const o = body.getBoundingClientRect()
    body.scrollTop += a.top + a.height / 2 - (o.top + o.height / 2)
  }
  if (url === 'failed') return <p className="pk-msg">{t('这一页画不出来')}</p>
  return (
    <div className="pk-pdf" data-testid="peek-pdf">
      <div className="pk-page">
        {url && <img src={url} alt="" onLoad={center} />}
        {/* 按引的那句找到的那一段：框往外放 3（屏幕像素，不跟页一起缩），不贴着字 */}
        {url && r && (
          <span
            ref={box}
            className="box"
            data-testid="peek-pdf-box"
            style={c.rect ? { left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%` } : { left: `calc(${r[0] * 100}% - 3px)`, top: `calc(${r[1] * 100}% - 3px)`, width: `calc(${r[2] * 100}% + 6px)`, height: `calc(${r[3] * 100}% + 6px)` }}
          />
        )}
      </div>
    </div>
  )
}

function CommitBody({ hash }: { hash: string }) {
  const info = useLoad<CommitInfo | null>(hash, () => window.cn.commitInfo(hash))
  if (!info) return null
  return (
    <div className="pk-files">
      {info.files.slice(0, 12).map((f) => (
        <div key={f.path}>
          <Codicon name={/\.pdf$/i.test(f.path) ? 'file-pdf' : 'file'} size={12} />
          <span className="nm">{/\.md$/i.test(f.path) ? titleOf(f.path) : baseName(f.path)}</span>
          {f.added > 0 && <span className="pl">{`+${f.added}`}</span>}
          {f.removed > 0 && <span className="mi">{`−${f.removed}`}</span>}
        </div>
      ))}
    </div>
  )
}

/**
 * 库里的 HTML（task-rl73y）：和中间栏同一套沙箱（reading/html-frame.ts，只许它自己的脚本，不联网），脚本照常跑（滑块、动画能动）；
 * 载好后滚到链接指的那一段、那一段一直亮着（有 # 的按 id / 字找，没有的按链接文字找，找不到从头显示）
 */
function HtmlBody({ src, spot, title }: { src: string; spot: HtmlSpot | null; title: string }) {
  return (
    <div className="pk-html">
      <iframe
        src={navUrl(src)}
        sandbox={HTML_SANDBOX}
        title={title}
        data-testid="peek-html"
        onLoad={(e) => {
          stamp('shown')
          if (spot) htmlNav(e.currentTarget, spot, { place: 'top', flash: 'hold' })
        }}
      />
    </div>
  )
}

/** 正文能滚的那一格：下面还有时下沿渐隐（.more），滚到底去掉 */
function Body({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    const check = () => el.classList.toggle('more', el.scrollTop + el.clientHeight < el.scrollHeight - 2)
    const ro = new ResizeObserver(check)
    ro.observe(el)
    const mo = new MutationObserver(check)
    mo.observe(el, { childList: true, subtree: true })
    el.addEventListener('scroll', check, { passive: true })
    check()
    return () => (ro.disconnect(), mo.disconnect(), el.removeEventListener('scroll', check))
  }, [])
  return (
    <div className="pk-body" ref={ref}>
      {children}
    </div>
  )
}

function Peek({ c, text, label, auto }: { c: Found; text: string | null; label: string; auto?: ReactNode }) {
  let icon: CodiconName = 'file'
  let title = label
  let sub = ''
  let at: string | null = null
  let open = t('打开')
  let body: ReactNode = null
  switch (c.kind) {
    case 'note':
      title = titleOf(c.path)
      sub = folderName(c.path)
      at = c.anchor ? anchorText(c.anchor) : null
      body = <NoteBody path={c.path} text={text} anchor={c.anchor} />
      break
    case 'row':
      icon = 'database'
      title = titleOf(c.path)
      sub = (baseName(c.folder) || t('库根目录')) + ' · ' + t('一行', { ctx: '数据库' })
      body = <NoteBody path={c.path} text={text} />
      break
    case 'todo':
      icon = 'checklist'
      title = titleOf(c.path)
      sub = folderName(c.path)
      at = lineText(c.line, c.line)
      body = <NoteBody path={c.path} text={text} anchor={{ line: c.line, end: c.line }} />
      break
    case 'branch':
      icon = 'git-branch'
      title = /\.md$/i.test(c.path) ? titleOf(c.path) : baseName(c.path)
      sub = t('梦游分支上的 · 收下后才在库里')
      open = t('打开分支上那份')
      if (/\.md$/i.test(c.path)) body = <NoteBody path={c.path} text={text} />
      else if (HTML.test(c.path)) body = <HtmlBody src={vaultUrl(`${c.rev}/${c.path}`, 'rev')} spot={htmlSpot(c.path, undefined, label)} title={title} />
      break
    case 'board':
      icon = 'layout'
      title = titleOf(c.path)
      sub = folderName(c.path) + ' · ' + t('白板里的一张卡')
      open = t('打开白板')
      body = <BoardBody path={c.path} id={c.id} text={text} />
      break
    case 'pdf':
      icon = 'file-pdf'
      title = baseName(c.path)
      sub = folderName(c.path)
      at = c.page ? t('第 {page} 页', { page: c.page }) : null
      if (c.page) open = c.text ? t('翻到这段') : t('翻到这页')
      body = <PageBody c={c} />
      break
    case 'file':
      title = baseName(c.path)
      sub = folderName(c.path)
      // 视频、压缩包这些浮窗里看不了的：只有头上一行（文件名 · 文件夹 · 打开 ⌘点），不再下面空一块写「无法预览」
      if (IMAGE.test(c.path))
        body = (
          <div className="pk-img">
            <img src={vaultUrl(c.path)} alt="" />
          </div>
        )
      else if (HTML.test(c.path)) body = <HtmlBody src={vaultUrl(c.path)} spot={htmlSpot(c.path, c.hash, label)} title={title} />
      break
    case 'web': {
      sub = prettyUrl(c.url.replace(/#.*$/, ''))
      open = t('右栏打开')
      const quote = parseFragment(c.url)?.text
      body = (
        <div className="pk-web" data-testid="peek-web">
          {quote && <p className="q">{quote}</p>}
          <p className="url">{c.url}</p>
        </div>
      )
      break
    }
    case 'commit':
      icon = 'git-commit'
      sub = c.hash.slice(0, 7)
      open = t('查看此次改动')
      body = <CommitBody hash={c.hash} />
      break
    case 'chat':
      icon = 'comment-discussion'
      sub = t('AI 对话里的一条回答')
      open = t('回到 AI 对话')
      break
    case 'outside':
      icon = 'warning'
      sub = t('不在库里：{path}', { path: c.path })
      break
    default:
      icon = 'warning'
      body = <p className="pk-msg">{t('库中未找到此笔记')}</p>
  }
  const canOpen = c.kind !== 'missing' && c.kind !== 'outside'
  const html = (c.kind === 'file' || c.kind === 'branch') && HTML.test(c.path)
  // 只有头上一行的（看不了的文件、AI 对话里的一条、库外的）：一行小条，贴着链接、按字的宽
  const line = !body && !auto
  return (
    <div className={`pk-in k-${c.kind}` + (html ? ' k-html' : '') + (line ? ' pk-line' : '')} role="dialog" aria-label={t('预览「{title}」', { title: title || label })} data-testid="peek">
      <div className="pk-head">
        {c.kind === 'web' ? <Favicon url={c.url} size={14} /> : <Codicon name={icon} size={14} />}
        <b className="pk-t">{title || label}</b>
        <span className="pk-sub">
          <span className="f">{sub}</span>
          {at && <span className="pk-sep">{' · '}</span>}
          {at && <span className="at">{at}</span>}
        </span>
        {canOpen && (
          <button type="button" className="pk-open" onClick={() => (closeSoon(), openCite(c, 'open', label))}>
            {open} <span className="k">{keyFor('cmd-click')}</span>
          </button>
        )}
        {/* 库里找不到：用这个名字打开搜索（和底栏「库中未找到「…」」旁边那颗一样，task-r79us）；和「打开 ⌘点」同一个位置、同一个样子 */}
        {c.kind === 'missing' && (
          <button type="button" className="pk-open" onClick={() => (closeSoon(), app().search(c.label))}>
            {t('搜索')}
          </button>
        )}
      </div>
      {auto}
      {body && <Body>{body}</Body>}
    </div>
  )
}
