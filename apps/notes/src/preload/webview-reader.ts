/**
 * 右栏网页预加载（隔离环境）里给「读」用的两件事：
 * 1. 阅读视图：界面要正文时，用 Readability 抽正文，拆成一块块（标题、段落、列表项、公式、图），交给中间栏的对照读（spec 2.4）。
 * 2. 框一块问：按住 ⌘ 在网页上拖一个框（和 PDF 一样），松手后把框的位置、框里的字、上面的小标题和网址交给界面（spec 3「网页上问」）。
 *    框画在 shadow DOM 里，网页的样式碰不到；框旁边的工具栏在界面那边画（web/WebBoxBar.tsx，和 PDF、HTML 同一个，照设置 › 选中小条的表，task-4y6p0）。
 *    焦点在网页里时 ↵ 讲解一下、⌘↵ 引用、esc 取消照旧在这里认。
 */
import { Readability } from '@mozilla/readability'
import { ipcRenderer } from 'electron'
import type { ReaderBlock, ReaderPage, WebBox } from '../shared/web-reader'
import { isPageKey } from './page-keys'
import { headAbove } from './webview-head'
import { openPageTrCard, TR_CARD_HOST } from './tr-card'
import { fixLazyImages, stripNoise } from './webview-page'

// ---------------------------------------------------------------- 阅读视图

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

/** 公式：MathML、KaTeX、MathJax，维基百科的 <math> 后备图 */
function formulaOf(el: Element): ReaderBlock | null {
  const img = el.querySelector('img.mwe-math-fallback-image-display, img.mwe-math-fallback-image-inline, img')
  const alt = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? img?.getAttribute('alt') ?? el.textContent ?? ''
  const src = img?.getAttribute('src')
  return { kind: 'formula', text: norm(alt), ...(src ? { src: new URL(src, document.baseURI).href } : {}) }
}

const MATH = '.mwe-math-element, math, .katex-display, .MathJax_Display, mjx-container[display="true"]'

/**
 * Readability 会把只有公式的小容器（维基百科的 <dl><dd>）当杂物删掉：先把块级公式换成一段
 * 一段「⟦公式 图片网址⟧ 公式的字」（Readability 会去掉属性，只好写在字里），它当正文留着，拆块时再认回公式
 */
function keepMath(doc: Document) {
  for (const el of Array.from(doc.querySelectorAll(MATH))) {
    const block = el.querySelector('.mwe-math-fallback-image-display') || el.matches('.katex-display, .MathJax_Display, mjx-container[display="true"]') || (el.tagName === 'MATH' && el.getAttribute('display') === 'block')
    if (!block || !el.isConnected) continue
    const f = formulaOf(el)
    if (!f) continue
    const p = doc.createElement('p')
    p.textContent = `⟦公式 ${f.src ?? ''}⟧ ${f.text || '公式'}`
    el.replaceWith(p)
  }
}

function walk(node: Element, out: ReaderBlock[]) {
  for (const el of Array.from(node.children)) {
    const tag = el.tagName
    const math = /^(P|DD|DIV|LI|DL)$/.test(tag) ? /^\s*⟦公式 ([^⟧]*)⟧\s*([\s\S]*)$/.exec(el.textContent ?? '') : null
    if (math) {
      out.push({ kind: 'formula', text: norm(math[2]!), ...(math[1] ? { src: math[1] } : {}) })
    } else if (el.matches(MATH) && (tag !== 'MATH' || el.getAttribute('display') === 'block' || !el.parentElement?.closest('p, li'))) {
      const f = formulaOf(el)
      if (f) out.push(f)
    } else if (/^H[1-6]$/.test(tag)) {
      const t = norm(el.textContent ?? '')
      if (t) out.push({ kind: 'heading', text: t })
    } else if (tag === 'P' || tag === 'LI' || tag === 'BLOCKQUOTE' || tag === 'DD' || tag === 'DT' || tag === 'FIGCAPTION') {
      // 段落里夹着的块级公式单独拿出来
      const display = el.querySelector('.mwe-math-element:has(.mwe-math-fallback-image-display), .katex-display, mjx-container[display="true"]')
      const t = norm(el.textContent ?? '')
      if (display && t.length < 2 + norm(display.textContent ?? '').length) {
        const f = formulaOf(display)
        if (f) out.push(f)
      } else if (t) out.push({ kind: 'text', text: t })
      if (tag === 'LI' && el.querySelector('ul, ol')) walk(el.querySelector('ul, ol')!, out)
    } else if (tag === 'IMG') {
      const src = el.getAttribute('src')
      if (src && !src.startsWith('data:')) out.push({ kind: 'figure', text: norm(el.getAttribute('alt') ?? ''), src: new URL(src, document.baseURI).href })
    } else if (tag === 'PRE' || tag === 'TABLE') {
      // 代码和表格不翻译，原样当一段字放着（不送去翻）
      const t = (el.textContent ?? '').trim()
      if (t) out.push({ kind: 'formula', text: t.slice(0, 2000) })
    } else walk(el, out)
  }
}

function readerPage(): ReaderPage {
  const clone = document.cloneNode(true) as Document
  for (const o of Array.from(clone.querySelectorAll('cn-orig'))) o.replaceWith(...Array.from(o.childNodes))
  for (const t of Array.from(clone.querySelectorAll('cn-tr'))) t.remove()
  fixLazyImages(clone)
  stripNoise(clone)
  keepMath(clone)
  const article = new Readability<Node>(clone, { charThreshold: 200, serializer: (n) => n }).parse()
  const root = (article?.content as Element | null | undefined) ?? clone.querySelector('main, article, [role=main]') ?? clone.body
  const blocks: ReaderBlock[] = []
  if (root) walk(root, blocks)
  return {
    url: location.href,
    title: norm(article?.title || document.title || location.hostname),
    site: location.hostname.replace(/^www\./, ''),
    blocks: blocks.slice(0, 3000),
  }
}

ipcRenderer.on('cn:reader', (_e, id: number) => {
  try {
    ipcRenderer.sendToHost('cn:read:page', id, readerPage(), null)
  } catch (e) {
    ipcRenderer.sendToHost('cn:read:page', id, null, `网页正文抽不出来：${(e as Error).message}`)
  }
})

// ---------------------------------------------------------------- 框一块问

let host: HTMLDivElement | null = null
let root: ShadowRoot | null = null
let frame: HTMLDivElement | null = null
let start: { x: number; y: number } | null = null
let boxed: WebBox | null = null

/** 框画在 shadow DOM 里，网页的样式碰不到；工具栏在界面那边画（web/WebBoxBar.tsx，照设置 › 选中小条的表，task-4y6p0） */
function ensure() {
  if (host) return
  host = document.createElement('div')
  host.id = 'cn-box-host'
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none'
  root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>
    .fr{position:fixed;display:none;border:1.5px solid #9a48ad;background:rgba(154,72,173,.12);border-radius:3px}
  </style><div class="fr"></div>`
  frame = root.querySelector('.fr')
  document.documentElement.appendChild(host)
}

type BoxKey = 'explain' | 'quote'

/** 框着的这块弹着译文小卡（这时框留着、工具栏收起，键不再当讲解、引用） */
let trOpen = false

/**
 * 工具栏上点了「翻译」（界面发 cn:tr-box，task-7g4l8）：框里的字在框下面弹译文小卡（tr-card.ts，和选字小条、PDF、文档同一张），
 * 不进右栏 AI 对话；框里没有字（图）直接说，卡上照样能问 AI。卡上「问 AI」才把这块交给界面（tr-ask，带译文）；关了卡框一起取消
 */
function translateBox() {
  const b = boxed
  if (!b) return
  const r = b.rect
  trOpen = true
  openPageTrCard({
    text: b.text,
    rect: { left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h },
    ...(b.text.trim() ? {} : { error: '框选区域内没有可选的文字' }),
    ask: (tr) => ipcRenderer.sendToHost('cn:read:box', { ...b, action: 'tr-ask', bar: { x: r.x, y: r.y + r.h + 8, w: r.w, h: 0 }, ...(tr ? { tr } : {}) }),
    onClose: (asked) => {
      trOpen = false
      if (!asked && boxed === b) clear('cancel')
    },
  })
}

/** 框着、焦点在网页里按了键（↵ 讲解一下、⌘↵ 引用）：交给界面，和点工具栏上那一颗走同一条路（App 的 onWebBox） */
function act(k: BoxKey) {
  if (boxed) ipcRenderer.sendToHost('cn:read:box', { ...boxed, action: k })
}

function place(x0: number, y0: number, x1: number, y1: number) {
  if (!frame) return
  frame.style.display = 'block'
  frame.style.left = `${Math.min(x0, x1)}px`
  frame.style.top = `${Math.min(y0, y1)}px`
  frame.style.width = `${Math.abs(x1 - x0)}px`
  frame.style.height = `${Math.abs(y1 - y0)}px`
}

/** 框里的字：和框相交的文字节点；first 是第一个（找它上面的小标题） */
function textIn(r: { x: number; y: number; w: number; h: number }): { text: string; first: Node | null } {
  const out: string[] = []
  let first: Node | null = null
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let n = walker.nextNode(); n && out.join(' ').length < 4000; n = walker.nextNode()) {
    const t = n.textContent ?? ''
    if (!t.trim() || n.parentElement?.closest(`#cn-clip-host, #cn-box-host, #cn-mark-host, #${TR_CARD_HOST}`)) continue
    range.selectNodeContents(n)
    const b = range.getBoundingClientRect()
    if (b.right < r.x || b.left > r.x + r.w || b.bottom < r.y || b.top > r.y + r.h || !b.width) continue
    first ??= n
    out.push(t.trim())
  }
  return { text: norm(out.join(' ')), first }
}

/**
 * 剪藏小窗「截图 · 框选」（task-m73jf）：下一次拖动不用按 ⌘ 也画框，框好交给 cb（不出工具栏、不放进 AI 输入框）；Esc 取消。
 * 框的样子、量法和按住 ⌘ 框一块是同一套
 */
let armed: ((r: { x: number; y: number; w: number; h: number }) => void) | null = null
let armedUp = 0
export function armBox(cb: (r: { x: number; y: number; w: number; h: number }) => void) {
  armed = cb
  document.documentElement.style.cursor = 'crosshair'
}
function disarm() {
  armed = null
  document.documentElement.style.cursor = ''
}

/** 收起框；tell：告诉界面（cancel：取消了，截图拿掉；gone：网页滚了框没了，截图留着），界面收起工具栏 */
function clear(tell: 'cancel' | 'gone' | null) {
  const had = !!boxed
  boxed = null
  start = null
  if (frame) frame.style.display = 'none'
  if (tell && (had || tell === 'cancel')) ipcRenderer.sendToHost('cn:read:box', { action: tell })
}

if (location.protocol === 'http:' || location.protocol === 'https:' || location.protocol === 'file:') {
  // 按住 ⌘ 拖：框；不按 ⌘ 是网页自己的（选字、点链接）。⌘ 点一下不拖还是网页自己的（⌘ 点链接开新标签）
  let down: { x: number; y: number } | null = null
  let saved = ''
  window.addEventListener(
    'pointerdown',
    (e) => {
      down = (e.metaKey || armed) && e.button === 0 ? { x: e.clientX, y: e.clientY } : null
    },
    true,
  )
  // 剪藏的框选等着拖：按下不让网页开始选字、拖图（拖图会变成系统的拖放，松手收不到）
  window.addEventListener('mousedown', (e) => armed && e.button === 0 && e.preventDefault(), true)
  window.addEventListener('dragstart', (e) => (armed || start) && e.preventDefault(), true)
  window.addEventListener(
    'pointermove',
    (e) => {
      if (down && !start && (e.metaKey || armed) && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
        ensure()
        clear(boxed ? 'gone' : null)
        start = down
        saved = document.documentElement.style.userSelect
        document.documentElement.style.userSelect = 'none'
      }
      if (!start) return
      e.preventDefault()
      window.getSelection()?.removeAllRanges()
      place(start.x, start.y, e.clientX, e.clientY)
    },
    true,
  )
  window.addEventListener(
    'pointerup',
    (e) => {
      down = null
      if (!start) return
      e.preventDefault()
      e.stopPropagation()
      document.documentElement.style.userSelect = saved
      const s = start
      start = null
      const w = Math.abs(e.clientX - s.x)
      const h = Math.abs(e.clientY - s.y)
      if (w < 14 || h < 14) return clear(null)
      const r = { x: Math.min(s.x, e.clientX), y: Math.min(s.y, e.clientY), w, h }
      if (armed) {
        // 剪藏的框选：框交给剪藏，框收起（截图在界面那边截，框先收掉才不进图）
        const cb = armed
        disarm()
        armedUp = Date.now()
        clear(null)
        setTimeout(() => cb(r), 60)
        return
      }
      const got = textIn(r)
      const head = headAbove(got.first)
      boxed = { rect: r, text: got.text, url: location.href, title: document.title, vw: window.innerWidth, vh: window.innerHeight, ...(head ? { head } : {}) }
      // 框好就把图交给界面：右栏 AI 输入框里先放好截图，界面在框旁边摆工具栏
      ipcRenderer.sendToHost('cn:read:box', { ...boxed, action: 'stage' })
    },
    true,
  )
  // ⌘ 拖完松手时网页会收到一次 click，别让它点到链接
  window.addEventListener(
    'click',
    (e) => {
      if ((e.metaKey && boxed) || Date.now() - armedUp < 400) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (armed && e.key === 'Escape') return disarm()
      if (!boxed || trOpen) return
      if (e.key === 'Escape') return clear('cancel')
      // 框着、焦点还在网页里：⌘↵ 引用（同选字的小条），↵ 讲解一下
      if (isPageKey(e, 'quote-selection')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        act('quote')
      } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.isComposing) {
        e.preventDefault()
        e.stopImmediatePropagation()
        act('explain')
      }
    },
    true,
  )
  // 网页滚了：框对不上了，收起（截图留着），界面收起工具栏；弹着译文小卡时只藏框，卡跟着网页走，关卡时一起收
  window.addEventListener(
    'scroll',
    () => {
      if (!boxed) return
      if (!trOpen) return clear('gone')
      if (frame) frame.style.display = 'none'
    },
    true,
  )
  // 工具栏上点了「翻译」（task-7g4l8）
  ipcRenderer.on('cn:tr-box', () => translateBox())
  // 界面那边发出去了、或取消了：收起框（工具栏界面自己收）
  ipcRenderer.on('cn:read:clear', () => clear(null))
}
