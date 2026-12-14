import { contentBlocks, imageEmbed, imageOnly, isVideoPath, resolveLink, splitImageAlt, toggleTask, type MdBlock } from '@cn/format'
import { wireVideo } from './media/video-player'
import { fitWrittenWidth } from './img-fit'
import { parseTaskLine } from '@cn/tasks'
import { syntaxTree } from '@codemirror/language'
import { type EditorState, type Range, StateField, type Text } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { editorHost } from './editor-host'
import { type Hidden, hiddenSyntax, wholeBlock } from './hidden-syntax'
import { inVideoBlock } from './video/block-head'
import { cellTakesSel, editCell, pasteGrid, tableCellFlush, tableEditField, tableNav, TableWidget } from './table-edit'
import { isVizUrl, vizHost, VizWidget } from './viz-embed'
import { parseCallout } from './callout'
import { calloutFolded, toggleFold } from './fold-block'
import { openPageLink } from './page-link'
import { retakeCrop } from './reading/crop-fill'
import { t as tNow } from '../shared/i18n'

/** 图下面那行说明怎么显示：读 PDF、网页框一块问写进笔记的「我框的」（文件里照旧这么写，打开再保存不变）界面上写「框选截图」（2026-11-28 界面文字） */
const capShown = (caption: string) => caption.trim().replace(/^我框的(?= · 译文$|$)/, '框选截图')

/**
 * 文档模式里画成控件的 md：待办的勾选框、表格、图片、嵌着的可视化（库里的 HTML，viz-embed.ts）。
 * 只加装饰不改文字；点勾选框改的是 md 里的 [ ] / [x] 那一个字。
 */

// ---------- 待办 ----------

class TaskBox extends WidgetType {
  /** hi：⏫ 的（勾选框黄边，同待办三处，task-kzr3n） */
  constructor(
    readonly checked: boolean,
    readonly hi = false,
  ) {
    super()
  }
  eq(o: TaskBox) {
    return o.checked === this.checked && o.hi === this.hi
  }
  toDOM(view: EditorView) {
    const box = document.createElement('span')
    box.className = 'cm-taskbox' + (this.checked ? ' on' : '') + (this.hi ? ' hi' : '')
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.checked))
    box.setAttribute('aria-label', this.checked ? '已完成，点一下取消' : '点一下勾上')
    box.addEventListener('mousedown', (e) => {
      e.preventDefault()
      if (view.state.readOnly) return
      const line = view.state.doc.lineAt(view.posAtDOM(box))
      const next = toggleTask(line.text)
      if (next === line.text) return
      view.dispatch({ changes: { from: line.from, to: line.to, insert: next }, userEvent: 'input.toggle' })
    })
    return box
  }
  ignoreEvent() {
    return true
  }
}

function taskDecos(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = []
  const doc = view.state.doc
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== 'TaskMarker') return
        const mark = node.node.parent?.parent?.firstChild
        if (!mark || mark.name !== 'ListMark') return
        const checked = /x/i.test(doc.sliceString(node.from, node.to))
        let end = node.to
        if (doc.sliceString(end, end + 1) === ' ') end++
        const hi = !checked && parseTaskLine(doc.lineAt(node.from).text)?.prio === 3
        out.push(Decoration.replace({ widget: new TaskBox(checked, hi) }).range(mark.from, end))
        if (checked) out.push(Decoration.mark({ class: 'cm-task-done' }).range(end, doc.lineAt(end).to))
      },
    })
  }
  return Decoration.set(out, true)
}

/** 只有换成勾选框的「- [x] 」是一整颗（光标一下跨过去）；勾上的那条的字（划线的 mark）不是：不然退格一下整条字全删了 */
function boxesOf(decos: DecorationSet): DecorationSet {
  const out: Range<Decoration>[] = []
  for (const it = decos.iter(); it.value; it.next()) if (it.value.point) out.push(it.value.range(it.from, it.to))
  return Decoration.set(out, true)
}

const tasks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    boxes: DecorationSet
    constructor(view: EditorView) {
      this.decorations = taskDecos(view)
      this.boxes = boxesOf(this.decorations)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
        this.decorations = taskDecos(u.view)
        this.boxes = boxesOf(this.decorations)
      }
    }
  },
  {
    decorations: (v) => v.decorations,
    provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.boxes ?? Decoration.none),
  },
)

/** 行首打 [] 再打空格 → 待办「- [ ] 」 */
const taskInput = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== ' ' || from !== to) return false
  const line = view.state.doc.lineAt(from)
  const m = /^([ \t]*)\[( |x|X)?\]$/.exec(line.text.slice(0, from - line.from))
  if (!m) return false
  const box = m[2] && m[2] !== ' ' ? '[x]' : '[ ]'
  const insert = `- ${box} `
  view.dispatch({
    changes: { from: line.from + m[1]!.length, to: from, insert },
    selection: { anchor: line.from + m[1]!.length + insert.length },
    userEvent: 'input.type',
  })
  return true
})

// ---------- 表格、图片 ----------

/**
 * 一整行只有一张图：`![说明](地址)`，或者套着链接的 `[![说明](地址)](网址)`（剪藏整页时维基百科的图都套着链接，第 8 轮 r8-img2）。
 * 这一行在段落里（白板卡片里图片下一行紧跟「—— [来源](网址)」，第 8 轮 r8-img1）也画成图，段里别的行照旧是字
 */
// 认法全软件一份（@cn/format note-link.ts 的 imageOnly，照 CommonMark：文件名带括号、【】、%20、<尖括号> 的图也认，task-r79us；
// 以前一条正则写 [^)\s]*，「附件/图(1).png」在第一个「)」就断了，整行露着原文）
const imageLine = imageOnly

/**
 * 读 PDF 配对笔记里一段的「我框的」「整页」图（task-yp8l7）：往上找这一段回到 PDF 的那一行「[第 N 页](x.pdf#page=N&rect=…)」（新写法往下找「—— [第 N 页](…)」），
 * 点图和 ⌘点那个页码一样打开 PDF、翻过去、框闪一下。不是这种图（上面几行没有页码链接、隔着别的段落）返回 null
 */
function cropBack(doc: Text, from: number): { href: string; at: number; label: string } | null {
  const n = doc.lineAt(from).number
  for (let k = n - 1; k >= Math.max(1, n - 4); k--) {
    const l = doc.line(k)
    const m = /^\[(第\s*\d+\s*页)\]\(([^)\s]+)\)/.exec(l.text)
    if (m) return { href: m[2]!, at: l.from + 1, label: m[1]! }
    if (l.text.trim() && !/^!\[/.test(l.text)) break
  }
  // AI 对话记笔记的新写法（@cn/format ai-note.ts）：来源行「—— [第 N 页](…)」在图下面
  for (let k = n + 1; k <= Math.min(doc.lines, n + 4); k++) {
    const l = doc.line(k)
    const m = /^—— \[(第\s*\d+\s*页)\]\(([^)\s]+)\)/.exec(l.text)
    if (m) return { href: m[2]!, at: l.from + 4, label: m[1]! }
    if (l.text.trim()) return null
  }
  return null
}

/** 课程笔记（plugins/course-notes/main/note.ts 写的，属性 type: course-note）里说明是时间的那张图：每段的关键画面 */
function isKeyFrame(doc: Text, caption: string): boolean {
  if (!/^\d{1,2}(?::\d{2}){1,2}$/.test(caption.trim())) return false
  const head = doc.sliceString(0, Math.min(doc.length, 800))
  return /^---\n[\s\S]*?^type: course-note$[\s\S]*?^---$/m.test(head)
}

const nameOfSrc = (src: string) => {
  const last = src.replace(/[?#].*$/, '').split('/').pop() || src
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}
const vaultPathOfSrc = (src: string) => (src.startsWith('cn-file://vault/') ? src.slice('cn-file://vault/'.length).replace(/[?#].*$/, '').split('/').map(decodeURIComponent).join('/') : null)

/**
 * 看大图（PropsAttach.tsx 的 DocBigView 接 cn:big-view）：一组图和视频的地址按先后排，从第 at 个看起，← → 切。
 * 文档里点图（openBigView）、白板上双击图卡（DocBoardView）都走这一个（偏好「图片原比例最高400」：各处点开看大图同一个查看器）。
 * from：从哪里点开的（它不在了大图跟着关）；back：关掉以后把焦点还回去
 */
export function showBigView(srcs: string[], at: number, from: Element, back?: () => void) {
  if (!srcs.length) return
  const items = srcs.map((src) => ({ path: vaultPathOfSrc(src) ?? nameOfSrc(src), src, ...(isVideoPath(src) ? { video: true } : {}) }))
  window.dispatchEvent(new CustomEvent('cn:big-view', { detail: { items, at: Math.max(0, Math.min(at, items.length - 1)), from, ...(back ? { back } : {}) } }))
}

/** 文档里点图：这一篇里画出来的全部图按先后排，从点的那一个看起 */
function openBigView(view: EditorView, from: number) {
  const srcs: string[] = []
  let at = 0
  view.state.field(widgets).between(0, view.state.doc.length, (_f, _t, d) => {
    const w = d.spec.widget
    if (!(w instanceof ImageWidget)) return
    if (w.from === from) at = srcs.length
    srcs.push(w.src)
  })
  // 关掉时光标放回点开时的那处（选中的那张图）：焦点还回来时页面上的选区落在图后面一行，编辑器读回来会差几个字
  const sel = view.state.selection
  showBigView(srcs, at, view.dom, () => view.dom.isConnected && (view.hasFocus || view.focus(), view.dispatch({ selection: sel })))
}


class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly from: number,
    /** Obsidian 写法 ![[图.png|300]]：| 后面那截是宽或说明，就地改说明只认 ![说明](…)，这种不给改 */
    readonly embed = false,
    /** 这一行行首（套着链接的图 [![…](…)](…)，![ 不在行首） */
    readonly start = from,
    /** 段落里的一行（上下还有字）：不靠空行隔开 */
    readonly inPara = false,
  ) {
    super()
  }
  eq(o: ImageWidget) {
    return o.src === this.src && o.alt === this.alt && o.from === this.from && o.embed === this.embed && o.start === this.start && o.inPara === this.inPara
  }
  toDOM(view: EditorView) {
    const fig = document.createElement('div')
    // 段落里的一行图（白板卡片里图下面紧跟「—— 出处」）：下面那行字就是它的说明，不再留「加说明…」那一行的高（设计复审：出处离自己的图 33、离下一张 16，像下一张的图注）
    fig.className = 'cm-image' + (this.inPara ? ' in-para' : '')
    // 「我框的|268」：说明只露前半，图照写着的宽显示（读 PDF 的笔记写的是框在 PDF 上 100% 时的宽，Obsidian 的写法）
    const { caption, width } = splitImageAlt(this.embed && /^\d/.test(this.alt) ? '|' + this.alt : this.alt)
    const video = isVideoPath(this.src)
    // 本地视频（![](x.mp4)、![[x.mp4]]，task-va5o6）：画成播放器，播放规则见 media/video-player.ts；宽、说明、存在哪、点了看大图都同图
    if (video) {
      const v = document.createElement('video')
      v.src = this.src
      if (width) fitWrittenWidth(v, width)
      v.addEventListener('error', () => {
        fig.classList.add('broken')
        fig.textContent = tNow('视频打不开：{name}', { name: caption || nameOfSrc(this.src) })
      })
      wireVideo(v, { onOpen: () => openBigView(view, this.from) })
      fig.appendChild(v)
    }
    const img = document.createElement('img')
    img.alt = caption
    img.draggable = false
    // 视频不读成图（读了会报「图片打不开」把播放器换掉）
    if (!video) img.src = this.src
    if (width) fitWrittenWidth(img, width)
    img.addEventListener('error', () => {
      fig.classList.add('broken')
      // 「我框的」照界面的叫法写「框选截图」（DESIGN.md 界面文字：写进笔记的「我框的」界面显示「框选截图」）
      fig.textContent = `图片打不开：${capShown(caption) || (this.embed ? decodeURIComponent(new URL(this.src).pathname.slice(1)) : this.src)}`
    })
    if (!video) fig.appendChild(img)
    // 「我框的」图（PDF、网页、视频上框一块问记进来的）：照原图比例整张显示，不受普通图的最高 400 限（task-xickf：视频框的那张下面一截被裁掉）
    const framed = !this.embed && /^((?:框选截图|我框的)(?: · 译文)?|整页)$/.test(caption.trim())
    if (framed) img.classList.add('framed')
    // 课程笔记每段的关键画面（属性 type: course-note，图的说明是时间「01:23」）：整张显示，不受普通图的最高 400 限；只看显示，文件不改，旧笔记一样
    else if (!video && !this.embed && isKeyFrame(view.state.doc, caption)) img.classList.add('keyframe')
    // 配对笔记里那一段的「我框的」图：点图回到 PDF 那一页、框闪一下（task-yp8l7）；ParaRead 对照看法里框的译文那张写「我框的 · 译文」
    const back = framed ? cropBack(view.state.doc, this.from) : null
    // 库里的图：悬停时写它存在哪（附件 / 未命名 3 / 截图 1.png），能在访达中显示（CN-40）
    const rel = this.src.startsWith('cn-file://vault/') ? this.src.slice('cn-file://vault/'.length).split('/').map(decodeURIComponent).join('/') : null
    // 打不开的「我框的」「整页」图（链接写了、库里没有那张图，ParaRead 0.2.7 写出过，task-up6cz）：后面一颗「重新截图」，
    // 点了才照这一段页码链接里的框重截、写到链接指的那个文件（笔记的字不动）。译文那张画布笔记截不了，不给
    if (back && rel && /^(?:我框的|整页)$/.test(caption.trim())) {
      const href = back.href
      img.addEventListener('error', () => fig.append(this.retakeButton(view, fig, href, rel)))
    }
    if (back) {
      img.classList.add('jump')
      img.title = tNow('点击返回 PDF {label}', { label: back.label })
      img.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        const now = cropBack(view.state.doc, this.from) ?? back
        openPageLink(view.state.facet(editorHost).path(), now.href, view.state.doc.toString(), now.at, now.label)
      })
    } else {
      // 点图：软件里看大图，← → 切这一篇里别的图（按下照旧选中这一块，看完按退格还能删）
      img.addEventListener('click', (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && openBigView(view, this.from))
    }
    // 图下面一行：左边说明，右边悬停时写它存在哪（不压在图上，task-xickf）
    const foot = document.createElement('div')
    foot.className = 'cm-image-foot'
    // 说明（alt）写在图下面一行（DESIGN.v3 6.5）；没写说明时什么都不显示，悬停才出一行灰字「加说明…」，点了就地写
    const cap = document.createElement('div')
    cap.className = 'cm-image-cap' + (caption.trim() ? '' : ' add')
    cap.textContent = capShown(caption) || '加说明…'
    if (this.embed && !caption.trim()) cap.hidden = true
    cap.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || view.state.readOnly || this.embed) return
      e.preventDefault()
      e.stopPropagation()
      this.editCaption(view, cap)
    })
    foot.appendChild(cap)
    if (rel) {
      const tag = document.createElement('div')
      tag.className = 'cm-image-tag'
      const where = document.createElement('span')
      where.textContent = rel.split('/').join(' / ')
      const show = document.createElement('button')
      show.type = 'button'
      show.tabIndex = -1
      show.textContent = '在访达中显示'
      show.addEventListener('mousedown', (e) => {
        e.preventDefault()
        e.stopPropagation()
        void window.cnMenu.reveal(rel)
      })
      tag.append(where, show)
      foot.appendChild(tag)
    }
    fig.appendChild(foot)
    fig.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return
      // 当视频放的：点画面、控制条都交给播放器（点了才放）；要选中这一块点下面那行或左边的把手
      if (e.target instanceof HTMLVideoElement && e.target.dataset.mode !== 'loop') return
      e.preventDefault()
      // 点图选中这一块（再按退格删掉）；光标不进原文
      const end = view.state.doc.lineAt(this.from).to
      view.focus()
      view.dispatch({ selection: { anchor: this.start, head: end } })
    })
    return fig
  }
  /** 「重新截图」：点了照框重截、写进库，这一块换成画好的图；截不成在底栏说原因，按钮能再点 */
  private retakeButton(view: EditorView, fig: HTMLElement, href: string, to: string): HTMLButtonElement {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'cm-image-retake'
    b.textContent = tNow('重新截图')
    b.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || b.disabled) return
      e.preventDefault()
      e.stopPropagation()
      b.disabled = true
      const host = view.state.facet(editorHost)
      retakeCrop(host.path(), href, to).then(
        () => {
          const fresh = this.toDOM(view)
          fig.className = fresh.className
          fig.replaceChildren(...fresh.childNodes)
        },
        (err: Error) => {
          b.disabled = false
          host.notice(String(err.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
        },
      )
    })
    return b
  }
  /** 就地改说明：回车写进 ![说明](…)，Esc 不改；写着宽度（「|268」）的改的是前半，宽度留着 */
  private editCaption(view: EditorView, cap: HTMLElement) {
    const { caption, size } = splitImageAlt(this.alt)
    const input = document.createElement('input')
    input.className = 'cm-image-capin'
    input.value = caption
    input.placeholder = '加说明…'
    input.setAttribute('aria-label', '图片说明')
    cap.replaceChildren(input)
    cap.classList.remove('add')
    cap.classList.add('editing')
    let done = false
    const finish = (save: boolean) => {
      if (done) return
      done = true
      const v = input.value.replace(/[[\]\n]/g, ' ').trim()
      const at = this.from
      const alt = view.state.doc.sliceString(at, at + 2 + this.alt.length + 1)
      if (save && v !== caption && alt === `![${this.alt}]`) view.dispatch({ changes: { from: at + 2, to: at + 2 + this.alt.length, insert: v + size }, userEvent: 'input.caption' })
      else {
        cap.classList.remove('editing')
        cap.classList.toggle('add', !caption.trim())
        cap.textContent = capShown(caption) || '加说明…'
      }
      view.focus()
    }
    input.addEventListener('mousedown', (e) => e.stopPropagation())
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter' && !e.isComposing) (e.preventDefault(), finish(true))
      else if (e.key === 'Escape') (e.preventDefault(), finish(false))
    })
    input.addEventListener('blur', () => finish(true))
    input.focus()
  }
  ignoreEvent() {
    return true
  }
}

/** ![[图.png]] 里写的名字或路径 → 能显示的地址：主进程照 Obsidian 的找法定到库里哪个文件（attachments.ts） */
export const embedImageSrc = (notePath: string, target: string) => `cn-file://embed/${target.split('/').map(encodeURIComponent).join('/')}?from=${encodeURIComponent(notePath)}`

/** 笔记里写的图片地址 → 能显示的地址：库里的文件走 cn-file://，网址原样 */
export function imageSrc(notePath: string, url: string): string {
  if (/^(https?:|data:)/.test(url)) return url
  const p = resolveLink(notePath, url)
  return p ? 'cn-file://vault/' + p.split('/').map(encodeURIComponent).join('/') : url
}

/** 光标一动就要重画，块按文字缓存，文字没变不重找 */
const blockCache = new WeakMap<Text, MdBlock[]>()

function blockWidgets(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = []
  const path = state.facet(editorHost).path()
  let blocks = blockCache.get(state.doc)
  if (!blocks) blockCache.set(state.doc, (blocks = contentBlocks(state.doc.toString())))
  for (const b of blocks) {
    if (b.kind === 'table') {
      // 光标在哪都画成表格（方向 A：不露「| a | b |」），点格子就地改（table-edit.ts）
      const src = state.doc.sliceString(b.from, b.to)
      const ed = state.field(tableEditField, false)
      out.push(Decoration.replace({ widget: new TableWidget(src, b.from, ed && ed.table === b.from ? { row: ed.row, col: ed.col, all: ed.all, sel: ed.sel, caret: ed.caret, span: ed.span } : null), block: true }).range(b.from, b.to))
    } else if (b.kind === 'image' || b.kind === 'paragraph') {
      // 视频块里的截图由 video/doc-widgets 画
      if (inVideoBlock(state, b.from)) continue
      // Obsidian 写法 ![[图.png]]、![[图.png|300]] 单独一行：一样画成图
      const em = b.kind === 'paragraph' ? imageEmbed(state.doc.sliceString(b.from, b.to)) : null
      if (em) {
        out.push(Decoration.replace({ widget: new ImageWidget(embedImageSrc(path, em.target), em.alt, b.from, true), block: true }).range(b.from, b.to))
        continue
      }
      // 光标在哪都画成图，不露 ![说明](附件/…) 原文（CN-86、CN-40）；段落里单独占一行的图也画（白板卡片的图下面紧跟来源行）
      for (let n = state.doc.lineAt(b.from).number, last = state.doc.lineAt(b.to).number; n <= last; n++) {
        const line = state.doc.line(n)
        const img = imageLine(line.text)
        if (!img) continue
        // 库里的 HTML（可视化，task-m552v）：一块能拖的图，不是一张打不开的图片
        const viz = isVizUrl(img.url) ? resolveLink(path, img.url.replace(/#.*$/, '')) : null
        if (viz) {
          const host = state.facet(vizHost)
          out.push(Decoration.replace({ widget: new VizWidget(viz, img.alt, line.from + img.at, host.src(viz), !!host.pending), block: true }).range(line.from, line.to))
          continue
        }
        out.push(Decoration.replace({ widget: new ImageWidget(imageSrc(path, img.url), img.alt, line.from + img.at, false, line.from, line.from !== b.from || line.to !== b.to), block: true }).range(line.from, line.to))
      }
    }
  }
  calloutWidgets(state, out)
  return Decoration.set(out, true)
}

const QUOTE = /^\s*>\s?/
const FENCE_IN = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/
const ROW = /^\s*\|.*\|\s*$/
const DELIM = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/

/** 这份文字里提示块有没有表格、代码块（没有的话光标动了不用重画） */
const quotedIn = new WeakMap<Text, boolean>()

/**
 * 提示块（`> [!ai] AI 回答 · …` 这些）里的表格、代码块（task-83vl3：AI 对话的回答插进文档写成 [!ai] 块，回答里常带表格、代码；
 * task-6cxtc：网页上讲解一下写进那篇的 [!ai] 块同一套）：每行去掉「> 」照文档里的样子画（表格同文档的表格、宽了自己横着滚；
 * 代码块等宽、--card 底的一块），套在提示块的底里。点进去（光标在那几行里）露原文、能改，点出来又画回去；块外的表格是点格子就地改，
 * 提示块里的行前面有「> 」，就地改写回去会丢「> 」，所以这里是把光标放进那一行原文。提示块收着时不画（整块正文藏着）。
 * 普通引文（剪藏进来的一段，task-6cxtc）里的代码块同样画成一块，外面接着引文的竖线；普通引文里的表格不在这里画
 */
function calloutWidgets(state: EditorState, out: Range<Decoration>[]) {
  const doc = state.doc
  const heads = state.selection.ranges.map((r) => r.head)
  const editing = (from: number, to: number) => heads.some((h) => h >= from && h <= to)
  let any = false
  for (let n = 1; n <= doc.lines; n++) {
    const first = doc.line(n)
    if (!QUOTE.test(first.text)) continue
    const head = first.text.startsWith('>') ? parseCallout(first.text) : null
    let last = n
    while (last < doc.lines && QUOTE.test(doc.line(last + 1).text)) last++
    if (!head || !calloutFolded(state, first.from)) {
      // 提示块从头一行下面算起（头一行是块头），普通引文从头一行算起
      const start = head ? n + 1 : n
      const body = Array.from({ length: last - start + 1 }, (_, k) => ({ n: start + k, text: doc.line(start + k).text.replace(QUOTE, '') }))
      for (let i = 0; i < body.length; ) {
        const t = body[i]!.text
        const fence = FENCE_IN.exec(t)
        if (fence) {
          const j = body.findIndex((b, k) => k > i && b.text.trim().startsWith(fence[1]!) && b.text.trim().replace(/[`~]/g, '') === '')
          if (j > 0) {
            any = true
            const lines = body.slice(i + 1, j)
            const from = doc.line(body[i]!.n).from
            const to = doc.line(body[j]!.n).to
            // 每一行代码在文里从哪儿起（「> 」后面）：点哪一行光标放进哪一行
            const starts = lines.map((b) => {
              const l = doc.line(b.n)
              return l.from + (QUOTE.exec(l.text)?.[0].length ?? 0)
            })
            if (!editing(from, to)) out.push(Decoration.replace({ widget: new QuotedCode(lines.map((b) => b.text).join('\n'), fence[2] ?? '', body[j]!.n === last, starts, !head), block: true }).range(from, to))
            i = j + 1
            continue
          }
        }
        // AI 块里一行 ![可视化 · 标题](x.html)（回答里的图记进笔记，task-5rk3i：图在 AI 块里原来的位置）：同块外一样画成能拖的图
        const img = head ? imageLine(t) : null
        const viz = img && isVizUrl(img.url) ? resolveLink(state.facet(editorHost).path(), img.url.replace(/#.*$/, '')) : null
        if (img && viz) {
          any = true
          const line = doc.line(body[i]!.n)
          const host = state.facet(vizHost)
          out.push(Decoration.replace({ widget: new VizWidget(viz, img.alt, line.from + (QUOTE.exec(line.text)?.[0].length ?? 0) + img.at, host.src(viz), !!host.pending), block: true }).range(line.from, line.to))
          i++
          continue
        }
        if (head && ROW.test(t) && i + 1 < body.length && DELIM.test(body[i + 1]!.text)) {
          let j = i + 2
          while (j < body.length && ROW.test(body[j]!.text)) j++
          any = true
          const src = body.slice(i, j).map((b) => b.text).join('\n')
          const from = doc.line(body[i]!.n).from
          const to = doc.line(body[j - 1]!.n).to
          if (!editing(from, to)) out.push(Decoration.replace({ widget: new TableWidget(src, from, null, { bot: body[j - 1]!.n === last }), block: true }).range(from, to))
          i = j
          continue
        }
        i++
      }
    }
    n = last
  }
  quotedIn.set(doc, any)
}

/** 提示块里的代码块：等宽 12.5/1.65，--card 底、圆角 8，长行照文档里的代码块折行；点哪儿光标放进那一行原文的那个字 */
class QuotedCode extends WidgetType {
  constructor(
    readonly code: string,
    readonly lang: string,
    readonly bot: boolean,
    /** 每一行代码在文里从哪儿起（「> 」后面） */
    readonly starts: number[],
    /** 在普通引文里（不是提示块）：外面接着引文的竖线，不铺块的底 */
    readonly plain = false,
  ) {
    super()
  }
  eq(o: QuotedCode) {
    return o.code === this.code && o.lang === this.lang && o.bot === this.bot && o.starts.join() === this.starts.join() && o.plain === this.plain
  }
  toDOM(view: EditorView) {
    const box = document.createElement('div')
    box.className = 'cm-inquote' + (this.plain ? ' q' : this.bot ? ' bot' : '')
    const pre = document.createElement('pre')
    pre.className = 'cm-inquote-code'
    if (this.lang) pre.dataset.lang = this.lang
    pre.textContent = this.code
    box.appendChild(pre)
    pre.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || view.state.readOnly) return
      e.preventDefault()
      // 点到第几行第几个字
      const at = document.caretRangeFromPoint(e.clientX, e.clientY)
      const off = at && pre.contains(at.startContainer) ? at.startOffset : 0
      const before = this.code.slice(0, off)
      const row = Math.min(this.starts.length - 1, before.split('\n').length - 1)
      const col = off - (before.lastIndexOf('\n') + 1)
      const start = this.starts[Math.max(0, row)]
      if (start === undefined) return
      view.focus()
      view.dispatch({ selection: { anchor: Math.min(start + col, view.state.doc.lineAt(start).to) }, userEvent: 'select.pointer' })
    })
    return box
  }
  ignoreEvent() {
    return true
  }
}

const widgets = StateField.define<DecorationSet>({
  create: blockWidgets,
  // 提示块里的表格、代码块跟着光标露原文：文里有这种块时光标动了也重画（别的块部件 eq 不变，不重画 DOM）
  update: (v, tr) =>
    tr.docChanged || tr.effects.some((e) => e.is(editCell) || e.is(toggleFold)) || (tr.selection && quotedIn.get(tr.state.doc)) ? blockWidgets(tr.state) : v,
  provide: (f) => [
    EditorView.decorations.from(f),
    // 图片、表格是一整块（表格的格子在部件里就地改）
    EditorView.atomicRanges.of((view) => {
      const out: Range<Decoration>[] = []
      view.state.field(f).between(0, view.state.doc.length, (from, to, d) => void ((d.spec.widget instanceof ImageWidget || d.spec.widget instanceof TableWidget || d.spec.widget instanceof VizWidget || d.spec.widget instanceof QuotedCode) && out.push(d.range(from, to))))
      return Decoration.set(out)
    }),
    hiddenSyntax.of((state) => {
      const out: Hidden[] = []
      // 单独成段的图、表格靠空行和正文隔开（sep）；段落里的一行图（下面紧跟来源行）只藏它自己这一行
      state.field(f).between(0, state.doc.length, (from, to, d) => {
        const w = d.spec.widget
        // 提示块里的表格、代码块是提示块正文的几行，不当单独成段的块
        if ((w instanceof TableWidget && !w.quoted) || w instanceof ImageWidget || w instanceof VizWidget) out.push(wholeBlock(state.doc, from, to, !(w instanceof ImageWidget && w.inPara)))
      })
      return out
    }),
  ],
})

export const mdWidgets = [tableEditField, cellTakesSel, tableCellFlush, tableNav, pasteGrid, tasks, taskInput, widgets]
