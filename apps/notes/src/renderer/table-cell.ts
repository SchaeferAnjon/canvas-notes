/**
 * 文档表格一格里的字：平时怎么画、点进去怎么改（用户选 B，2026-11-26「表格编辑不露记号」）。
 * 平时和改字时是同一套认法（cellTokens）、同一种样子：**粗**、*斜*、~~删除线~~、`代码`、[字](网址)、[[双链]]、==高亮== 的记号都不露，
 * 公式排好。改字时是一个小编辑器（CodeMirror），文字照旧是这一格的 Markdown 原文，记号藏着、光标跨过去，
 * 写回文件时还是原来的记号，「打开再保存文件不变」不受影响。
 *
 * 光标正好在记号边上（屏上同一个地方，原文里有两三个位置）时停哪一边，决定接着打的字是什么样子：
 * - 加粗、斜体、删除线、高亮：跟左边的字一个样子（像 Notion、Word）。在加粗字后面接着打还是加粗，在加粗字前面打是普通字；
 * - 链接、双链、行内代码：边上打的字落在外面，不并进去（在双链后面打字不会改了它指的那篇，在链接后面打字不会变成链接的一部分）；
 * - 公式是一整颗：从左边按 → 、从右边按 ←、点它，露出写法来改，光标走开又排好；退格先选中它，再按一次才删。
 * 退格、Delete 删的是看得见的字；一处加粗的字删光了，两边的记号跟着拿掉；跨着记号的删除只删看得见的字，不剩半个记号。
 */
import { CELL_BR, emphasisPair, inlineMath, parseMdLink, wikiShown } from '@cn/format'
import { history, redo, redoDepth, standardKeymap, undo, undoDepth } from '@codemirror/commands'
import { Annotation, ChangeSet, type ChangeSpec, EditorSelection, EditorState, findClusterBreak, Prec, type Range, Transaction, type TransactionSpec } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { isKey } from './keys'
import { renderTex } from './tex'

export type TokKind = 'bold' | 'italic' | 'strike' | 'code' | 'link' | 'wiki' | 'hl' | 'math' | 'br'
/** 整颗的写法（公式、格里的换行 <br>）：不露记号，画成一整颗 */
type Whole = 'math' | 'br'

/** 一处写法：整段 [from, to)，看得见的字 [inFrom, inTo)（两头是记号）；公式的 inFrom / inTo 是写法里 LaTeX 的两头 */
export interface Tok {
  kind: TokKind
  from: number
  to: number
  inFrom: number
  inTo: number
  tex?: string
}

/** 接着打的字跟左边的字一个样子（在后面打并进去）；别的（链接、双链、代码）边上打的字落在外面 */
const INCLUSIVE = new Set<TokKind>(['bold', 'italic', 'strike', 'hl'])

const MARKS = /(\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]*\]\([^)]*\)|==[^=]+==)/g

/** 格子里的写法（一层，不套着）：先认公式（和正文同一个认法）和换行 <br>（@cn/format 的 CELL_BR，AI 回答、白板卡里的表格同一个认法），它们之间的字再认记号 */
export function cellTokens(text: string): Tok[] {
  const out: Tok[] = []
  let last = 0
  const marks = (to: number) => {
    const part = text.slice(last, to)
    const re = new RegExp(MARKS.source, 'g')
    for (let m = re.exec(part); m; m = re.exec(part)) {
      const from = last + m.index
      // [字](链接)：照 CommonMark 认到成对的「)」（目标里带括号的，task-r79us），和正文同一个认法
      const lk = m[0].startsWith('[') && !m[0].startsWith('[[') ? parseMdLink(part, m.index) : null
      if (lk && !lk.image) {
        out.push({ kind: 'link', from, to: last + lk.to, inFrom: from + 1, inTo: last + lk.textTo })
        re.lastIndex = lk.to
        continue
      }
      const t = m[0]
      // 加粗、斜体、删除线两头的记号照正文的规则认（@cn/format 的 emphasisPair，task-87ztb）：认不上的从下一个字再找
      const star = t[0] === '*' ? (t[1] === '*' ? 2 : 1) : t.startsWith('~~') ? 2 : 0
      if (star && !emphasisPair(part, m.index, m.index + t.length, star)) {
        re.lastIndex = m.index + 1
        continue
      }
      const end = from + t.length
      if (t.startsWith('**')) out.push({ kind: 'bold', from, to: end, inFrom: from + 2, inTo: end - 2 })
      else if (t.startsWith('~~')) out.push({ kind: 'strike', from, to: end, inFrom: from + 2, inTo: end - 2 })
      else if (t.startsWith('==')) out.push({ kind: 'hl', from, to: end, inFrom: from + 2, inTo: end - 2 })
      else if (t.startsWith('`')) out.push({ kind: 'code', from, to: end, inFrom: from + 1, inTo: end - 1 })
      else if (t.startsWith('[[')) {
        // 只露别名或笔记名（[[课程/第五讲]] 露「第五讲」），和正文、白板卡同一个认法
        const s = wikiShown(t.slice(2, -2))
        out.push({ kind: 'wiki', from, to: end, inFrom: from + 2 + s.from, inTo: from + 2 + s.to })
      } else if (t.startsWith('[')) out.push({ kind: 'link', from, to: end, inFrom: from + 1, inTo: from + t.indexOf('](') })
      else out.push({ kind: 'italic', from, to: end, inFrom: from + 1, inTo: end - 1 })
    }
  }
  const math: Tok[] = inlineMath(text).map((m) => ({ kind: 'math', from: m.from, to: m.to, inFrom: m.from + m.open, inTo: m.to - m.close, tex: m.tex }))
  const br: Tok[] = [...text.matchAll(CELL_BR)].map((m) => ({ kind: 'br' as const, from: m.index, to: m.index + m[0].length, inFrom: m.index, inTo: m.index })).filter((b) => !math.some((x) => b.from < x.to && b.to > x.from))
  for (const t of [...math, ...br].sort((a, b) => a.from - b.from)) {
    marks(t.from)
    out.push(t)
    last = t.to
  }
  marks(text.length)
  return out
}

/** 一处写法藏着的记号：[from, inFrom) 和 [inTo, to)（公式、换行不算，它们整颗画成排好的样子） */
function hiddenOf(t: Tok): [number, number][] {
  if (t.kind === 'math' || t.kind === 'br') return []
  return [
    [t.from, t.inFrom],
    [t.inTo, t.to],
  ]
}

function hiddenRanges(toks: Tok[]): { from: number; to: number; tok: Tok; close: boolean }[] {
  const out: { from: number; to: number; tok: Tok; close: boolean }[] = []
  for (const t of toks)
    hiddenOf(t).forEach(([a, b], i) => {
      if (b > a) out.push({ from: a, to: b, tok: t, close: i === 1 })
    })
  return out.sort((x, y) => x.from - y.from)
}

// ---------- 平时：画成字 ----------

/** 格子里画出来的字对应原文哪一段（点一格时换回原文第几个字）：exact 的照搬原文，不是的（公式）整颗算 */
export const rawAt = new WeakMap<Node, { from: number; to: number; exact: boolean }>()

function rawText(s: string, from: number) {
  const n = document.createTextNode(s)
  rawAt.set(n, { from, to: from + s.length, exact: true })
  return n
}

/** 一处写法外面套的那一层：平时和改字时是同一种元素、同一个 class（样子一模一样） */
function wrapOf(kind: Exclude<TokKind, Whole>): { tag: string; cls?: string } {
  switch (kind) {
    case 'bold':
      return { tag: 'b' }
    case 'italic':
      return { tag: 'i' }
    case 'code':
      return { tag: 'code' }
    case 'strike':
      return { tag: 'span', cls: 'cm-strike' }
    case 'link':
      return { tag: 'span', cls: 'cm-link' }
    case 'wiki':
      return { tag: 'span', cls: 'cm-wikilink' }
    case 'hl':
      return { tag: 'span', cls: 'cm-hl' }
  }
}

function mathEl(tex: string, raw: string): HTMLElement {
  const t = renderTex(tex, false)
  const el = document.createElement('span')
  if (t.html !== null) {
    el.className = 'cm-math'
    el.innerHTML = t.html
  } else {
    el.className = 'cm-math-err'
    el.title = t.error
    el.textContent = raw
  }
  return el
}

/** 格子里的 md 画成字（记号不露、公式排好） */
export function renderCell(text: string, into: HTMLElement) {
  let last = 0
  for (const t of cellTokens(text)) {
    if (t.from > last) into.append(rawText(text.slice(last, t.from), last))
    if (t.kind === 'math' || t.kind === 'br') {
      const el = t.kind === 'math' ? mathEl(t.tex!, text.slice(t.from, t.to)) : document.createElement('br')
      rawAt.set(el, { from: t.from, to: t.to, exact: false })
      into.append(el)
    } else {
      const w = wrapOf(t.kind)
      const el = document.createElement(w.tag)
      if (w.cls) el.className = w.cls
      el.append(rawText(text.slice(t.inFrom, t.inTo), t.inFrom))
      into.append(el)
    }
    last = t.to
  }
  if (last < text.length) into.append(rawText(text.slice(last), last))
}

// ---------- 光标停在记号的哪一边 ----------

/**
 * 屏上同一个地方原文里有几个位置（中间隔着藏起来的记号）：挑一个。
 * 左边紧挨着的是加粗这类（跟左边走）：停在它里面；是链接这类：停在它外面；左边没有写法（右边是写法开头）：停在它前面
 */
export function settle(toks: Tok[], pos: number): number {
  const hid = hiddenRanges(toks)
  let s = pos
  let e = pos
  for (const h of hid) if (h.from < pos && pos < h.to) (s = h.from), (e = h.to)
  for (let again = true; again; ) {
    again = false
    for (const h of hid) {
      if (h.to === s && h.from < s) (s = h.from), (again = true)
      if (h.from === e && h.to > e) (e = h.to), (again = true)
    }
  }
  if (s === e) return pos
  const first = hid.find((h) => h.from === s)
  if (!first?.close) return s
  return INCLUSIVE.has(first.tok.kind) ? first.tok.inTo : first.tok.to
}

/** pos 往 forward 那边跳过藏着的记号以后的位置 */
function skipHidden(toks: Tok[], pos: number, forward: boolean): number {
  const hid = hiddenRanges(toks)
  for (let again = true; again; ) {
    again = false
    for (const h of hid)
      if (forward ? h.from === pos && h.to > pos : h.to === pos && h.from < pos) {
        pos = forward ? h.to : h.from
        again = true
      }
  }
  return pos
}

/** 光标前面 / 后面还有没有看得见的字（←→ 到头了跨到隔壁格） */
export function atVisibleEdge(text: string, pos: number, forward: boolean): boolean {
  const p = skipHidden(cellTokens(text), pos, forward)
  return forward ? p >= text.length : p <= 0
}

/** 关着（排好的样子）的公式：光标不在它里面 */
function closedMath(toks: Tok[], sel: { from: number; to: number }): Tok[] {
  return toks.filter((t) => t.kind === 'math' && !(sel.from > t.from && sel.from < t.to) && !(sel.to > t.from && sel.to < t.to))
}

// ---------- 改字：看守 ----------

/** 自己有意改的（看守算好了的、换记号的）：不再过看守 */
const settled = Annotation.define<boolean>()

function union(xs: [number, number][]): [number, number][] {
  const s = xs.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  for (const [a, b] of s) {
    const l = out[out.length - 1]
    if (l && a <= l[1]) l[1] = Math.max(l[1], b)
    else out.push([a, b])
  }
  return out
}

function subtract(xs: [number, number][], [a, b]: [number, number]): [number, number][] {
  const out: [number, number][] = []
  for (const [x, y] of xs) {
    if (b <= x || a >= y) out.push([x, y])
    else {
      if (a > x) out.push([x, a])
      if (b < y) out.push([b, y])
    }
  }
  return out
}

/**
 * 每一下改动过一遍：
 * - 贴进来、拖进来的换行当空格（md 表格一格只能一行）；
 * - 删除盖住记号但没盖住整处写法的：只删看得见的字（不剩半个记号）；一处写法的字删光了，两边的记号一起拿掉；
 * - 光标停在记号边上时照 settle 挑一边。
 */
export const cellGuard = EditorState.transactionFilter.of((tr) => {
  if (tr.annotation(settled) || (!tr.docChanged && !tr.selection)) return tr
  const start = tr.startState
  const text = start.doc.toString()
  const toks = cellTokens(text)
  let changes: ChangeSet = tr.changes
  let touched = false
  if (tr.docChanged) {
    const specs: ChangeSpec[] = []
    const marked = toks.filter((t) => t.kind !== 'math' && t.kind !== 'br')
    const user = ['input', 'delete', 'move'].some((e) => tr.isUserEvent(e))
    tr.changes.iterChanges((fA, tA, _fB, _tB, ins) => {
      let insert = ins.toString()
      if (/[\r\n]/.test(insert)) {
        insert = insert.replace(/\r\n?|\n/g, ' ')
        touched = true
      }
      let cuts: [number, number][] = tA > fA ? [[fA, tA]] : []
      // 撤回、重做是回到以前的原样：不拦
      if (tA > fA && user) {
        for (const t of marked) {
          if ((fA <= t.from && tA >= t.to) || tA <= t.from || fA >= t.to) continue
          for (const h of hiddenOf(t))
            if (h[1] > h[0] && fA < h[1] && tA > h[0]) {
              cuts = subtract(cuts, h)
              touched = true
            }
        }
        // 一处写法里看得见的字全删了（又不是整处都选中）：记号一起拿掉
        for (const t of marked) {
          if (t.inTo <= t.inFrom || (fA <= t.from && tA >= t.to)) continue
          const left = cuts.reduce((n, c) => n - Math.max(0, Math.min(c[1], t.inTo) - Math.max(c[0], t.inFrom)), t.inTo - t.inFrom)
          if (left === 0 && !insert) {
            cuts = union([...cuts, ...hiddenOf(t)])
            touched = true
          }
        }
      }
      cuts = union(cuts)
      const at = cuts.length ? cuts[0]![0] : fA
      if (!cuts.length && insert) specs.push({ from: at, insert })
      cuts.forEach(([a, b], i) => specs.push({ from: a, to: b, insert: i === 0 ? insert : '' }))
    })
    if (touched) changes = ChangeSet.of(specs, start.doc.length)
  }
  const newText = changes.apply(start.doc).toString()
  let sel: EditorSelection | undefined
  if (touched) {
    // 改过的：光标落在第一处改动的后面（打的字后面、删掉的地方）
    let end = -1
    changes.iterChangedRanges((_fA, _tA, _fB, tB) => {
      if (end < 0) end = tB
    })
    sel = EditorSelection.single(Math.max(0, end))
  } else sel = tr.selection ?? (tr.docChanged ? start.selection.map(changes) : undefined)
  if (sel && sel.main.empty) {
    const n = settle(cellTokens(newText), sel.main.head)
    if (n !== sel.main.head) {
      sel = EditorSelection.single(n)
      touched = true
    }
  }
  if (!touched) return tr
  const spec: TransactionSpec = {
    changes,
    ...(sel ? { selection: sel } : {}),
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
    annotations: [settled.of(true), ...(tr.annotation(Transaction.userEvent) ? [Transaction.userEvent.of(tr.annotation(Transaction.userEvent)!)] : []), ...(tr.annotation(Transaction.addToHistory) === false ? [Transaction.addToHistory.of(false)] : [])],
  }
  return spec
})

// ---------- 改字：画法 ----------

class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly raw: string,
    readonly at: number,
  ) {
    super()
  }
  eq(o: MathWidget) {
    return o.tex === this.tex && o.raw === this.raw && o.at === this.at
  }
  toDOM(view: EditorView) {
    const el = mathEl(this.tex, this.raw)
    // 点排好的公式：露出写法来改（光标放进去）
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      const t = cellTokens(view.state.doc.toString()).find((x) => x.kind === 'math' && x.from === view.posAtDOM(el))
      if (t) view.dispatch({ selection: { anchor: t.inFrom }, userEvent: 'select.pointer' })
      view.focus()
    })
    return el
  }
  ignoreEvent() {
    return true
  }
}

/** 格里的换行 <br>：改字时也画成换行，一整颗（光标跨过、退格整颗删） */
class BrWidget extends WidgetType {
  toDOM() {
    return document.createElement('br')
  }
  eq() {
    return true
  }
}
const brWidget = new BrWidget()

const markDecos = new Map<string, Decoration>()
function markDeco(kind: Exclude<TokKind, Whole>) {
  let d = markDecos.get(kind)
  if (!d) {
    const w = wrapOf(kind)
    markDecos.set(kind, (d = Decoration.mark({ tagName: w.tag, ...(w.cls ? { class: w.cls } : {}) })))
  }
  return d
}
const hide = Decoration.replace({})

function decos(state: EditorState): { all: DecorationSet; atomic: DecorationSet } {
  const text = state.doc.toString()
  const toks = cellTokens(text)
  const closed = new Set(closedMath(toks, state.selection.main))
  const all: Range<Decoration>[] = []
  const atomic: Range<Decoration>[] = []
  for (const t of toks) {
    if (t.kind === 'br') {
      const d = Decoration.replace({ widget: brWidget }).range(t.from, t.to)
      all.push(d)
      atomic.push(d)
      continue
    }
    if (t.kind === 'math') {
      if (!closed.has(t)) continue
      const d = Decoration.replace({ widget: new MathWidget(t.tex!, text.slice(t.from, t.to), t.from) }).range(t.from, t.to)
      all.push(d)
      atomic.push(d)
      continue
    }
    if (t.inFrom > t.from) all.push(hide.range(t.from, t.inFrom)), atomic.push(hide.range(t.from, t.inFrom))
    if (t.inTo > t.inFrom) all.push(markDeco(t.kind).range(t.inFrom, t.inTo))
    if (t.to > t.inTo) all.push(hide.range(t.inTo, t.to)), atomic.push(hide.range(t.inTo, t.to))
  }
  return { all: Decoration.set(all, true), atomic: Decoration.set(atomic, true) }
}

const look = ViewPlugin.fromClass(
  class {
    d: { all: DecorationSet; atomic: DecorationSet }
    constructor(view: EditorView) {
      this.d = decos(view.state)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet) this.d = decos(u.state)
    }
  },
  {
    decorations: (p) => p.d.all,
    provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.d.atomic ?? Decoration.none),
  },
)

// ---------- 改字：按键 ----------

/** ←→：按看得见的字走（跨过记号不白按），走进关着的公式露出写法 */
function moveVisible(forward: boolean, extend: boolean) {
  return (view: EditorView): boolean => {
    const { state } = view
    const sel = state.selection.main
    const text = state.doc.toString()
    const toks = cellTokens(text)
    if (!extend && !sel.empty) {
      view.dispatch({ selection: EditorSelection.cursor(forward ? sel.to : sel.from), userEvent: 'select' })
      return true
    }
    let p = skipHidden(toks, sel.head, forward)
    const math = closedMath(toks, { from: sel.head, to: sel.head }).find((t) => (forward ? t.from === p : t.to === p))
    if (math) {
      const to = extend ? (forward ? math.to : math.from) : forward ? math.inFrom : math.inTo
      view.dispatch({ selection: extend ? EditorSelection.range(sel.anchor, to) : EditorSelection.cursor(to), userEvent: 'select', annotations: settled.of(true) })
      return true
    }
    // 格里的换行 <br>：一下跨过整颗（到下一行头 / 上一行尾）
    const br = toks.find((t) => t.kind === 'br' && (forward ? t.from === p : t.to === p))
    if (br) {
      const to = forward ? br.to : br.from
      view.dispatch({ selection: extend ? EditorSelection.range(sel.anchor, to) : EditorSelection.cursor(to), userEvent: 'select', annotations: settled.of(true) })
      return true
    }
    if (forward ? p >= text.length : p <= 0) return true
    p = findClusterBreak(text, p, forward)
    if (extend) view.dispatch({ selection: EditorSelection.range(sel.anchor, p), userEvent: 'select' })
    else view.dispatch({ selection: EditorSelection.cursor(p), userEvent: 'select' })
    return true
  }
}

/** 退格、Delete：删看得见的字；挨着关着的公式先选中它 */
function deleteVisible(forward: boolean) {
  return (view: EditorView): boolean => {
    const { state } = view
    const sel = state.selection.main
    if (!sel.empty) return false
    const text = state.doc.toString()
    const toks = cellTokens(text)
    const p = skipHidden(toks, sel.head, forward)
    const math = closedMath(toks, sel).find((t) => (forward ? t.from === p : t.to === p))
    if (math) {
      view.dispatch({ selection: EditorSelection.range(math.from, math.to), userEvent: 'select', annotations: settled.of(true) })
      return true
    }
    if (forward ? p >= text.length : p <= 0) return true
    const q = findClusterBreak(text, p, forward)
    view.dispatch({ changes: forward ? { from: p, to: q } : { from: q, to: p }, userEvent: forward ? 'delete.forward' : 'delete.backward' })
    return true
  }
}

const MARK_OF: Record<'bold' | 'italic' | 'hl', string> = { bold: '**', italic: '*', hl: '==' }

/**
 * ⌘B、⌘I、⇧⌘M：选中的字加粗、斜体、高亮，全都已经是了就取消（只取消选中的那几个字，两边的照旧）；
 * 没选字：光标在一处里面整处取消，不然是光标所在的词。格子里的写法不套着：链接、代码、公式里的字不加
 */
export function toggleCellMark(text: string, from: number, to: number, kind: 'bold' | 'italic' | 'hl', wordAt: (p: number) => { from: number; to: number } | null): { text: string; from: number; to: number } | null {
  const mark = MARK_OF[kind]
  const toks = cellTokens(text)
  if (from === to) {
    const t = toks.find((x) => x.kind === kind && x.inFrom <= from && from <= x.inTo)
    if (t) {
      const out = text.slice(0, t.from) + text.slice(t.inFrom, t.inTo) + text.slice(t.to)
      const at = from - (t.inFrom - t.from)
      return { text: out, from: at, to: at }
    }
    const w = wordAt(from)
    if (!w || w.to <= w.from) return null
    from = w.from
    to = w.to
  }
  const inside = toks.find((x) => x.kind === kind && x.inFrom <= from && to <= x.inTo)
  if (inside) {
    const a = text.slice(inside.inFrom, from)
    const b = text.slice(from, to)
    const c = text.slice(to, inside.inTo)
    const head = a ? mark + a + mark : ''
    const out = text.slice(0, inside.from) + head + b + (c ? mark + c + mark : '') + text.slice(inside.to)
    const at = inside.from + head.length
    return { text: out, from: at, to: at + b.length }
  }
  // 加上：同一种写法挨着、盖着的并成一处；别的写法整颗留着不动，只给它们中间的普通字加
  let F = from
  let T = to
  for (const x of toks) {
    if (x.to <= F || x.from >= T) continue
    F = Math.min(F, x.from)
    T = Math.max(T, x.to)
  }
  let out = ''
  let pos = F
  let selFrom = -1
  let selTo = -1
  // 两头的空白留在记号外面（「** 字**」不算加粗）
  const plain = (s: string) => {
    const lead = /^\s*/.exec(s)![0]
    const trail = /\s*$/.exec(s.slice(lead.length))![0]
    const core = s.slice(lead.length, s.length - trail.length)
    if (!core) {
      out += s
      return
    }
    out += lead + mark
    if (selFrom < 0) selFrom = F + out.length
    out += core
    selTo = F + out.length
    out += mark + trail
  }
  let buf = ''
  for (const x of toks) {
    if (x.to <= F || x.from >= T) continue
    buf += text.slice(pos, x.from)
    if (x.kind === kind) buf += text.slice(x.inFrom, x.inTo)
    else {
      plain(buf)
      buf = ''
      out += text.slice(x.from, x.to)
    }
    pos = x.to
  }
  buf += text.slice(pos, T)
  plain(buf)
  if (selFrom < 0) return null
  return { text: text.slice(0, F) + out + text.slice(T), from: selFrom, to: selTo }
}

function toggleKey(kind: 'bold' | 'italic' | 'hl') {
  return (view: EditorView): boolean => {
    const { state } = view
    const s = state.selection.main
    const r = toggleCellMark(state.doc.toString(), s.from, s.to, kind, (p) => state.wordAt(p))
    if (!r) return true
    const old = state.doc.toString()
    let a = 0
    while (a < old.length && a < r.text.length && old[a] === r.text[a]) a++
    let ea = old.length
    let eb = r.text.length
    while (ea > a && eb > a && old[ea - 1] === r.text[eb - 1]) ea--, eb--
    view.dispatch({ changes: { from: a, to: ea, insert: r.text.slice(a, eb) }, selection: EditorSelection.range(r.from, r.to), userEvent: 'input.format', annotations: settled.of(true) })
    return true
  }
}

// ---------- 改字：编辑器 ----------

export interface CellEditorOpts {
  text: string
  /** 光标放在原文第几个字后面（不给：末尾）；all：全选 */
  caret?: number
  all?: boolean
  label: string
  /** 表格的按键（走格、出表、Esc……）：处理了返回 true */
  nav: (e: KeyboardEvent, view: EditorView) => boolean
  /** ⌘Z 时格子里还没有能撤的：撤文档上一步 */
  undoDoc: (redo: boolean) => void
  /** 贴进来的是几行几格（交给表格铺开）：返回 true 时编辑器不收 */
  gridPaste: (text: string) => boolean
  /** 格子里的字变了（输入法拼字时不算，拼完那一下算）：马上写回文档，不等离开这一格 */
  onChange: () => void
  /** ⌘点在原文第 at 个字上：是链接就打开、返回 true（改字时和不改时一样能 ⌘点开链接） */
  openLink: (e: MouseEvent, text: string, at: number) => boolean
}

/** 一格里的小编辑器：和不改时一样的样子，记号藏着；value 是这一格的原文 */
export class CellEditor {
  readonly view: EditorView
  constructor(parent: HTMLElement, o: CellEditorOpts) {
    this.view = new EditorView({
      parent,
      state: EditorState.create({
        doc: o.text,
        extensions: [
          history(),
          cellGuard,
          look,
          EditorView.lineWrapping,
          // cm-cellin 是能打字的那一层（焦点在它上面），cm-cellbox 是外框
          EditorView.contentAttributes.of({ class: 'cm-cellin', 'aria-label': o.label, 'aria-multiline': 'false', spellcheck: 'false' }),
          EditorView.editorAttributes.of({ class: 'cm-cellbox' }),
          Prec.highest(
            EditorView.domEventHandlers({
              keydown: (e, view) => {
                if (e.isComposing || e.keyCode === 229) return false
                const mod = e.metaKey || e.ctrlKey
                if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
                  e.preventDefault()
                  const re = e.shiftKey
                  // 格子里有能撤（重做）的先撤格子里的；没有了、字也和进来时一样，撤的是文档上一步
                  // （格子里撤过又撤回到原样的不算：那几下已经写回文档了，再撤文档会把撤掉的字又带回来）
                  if ((re ? redoDepth : undoDepth)(view.state) > 0) (re ? redo : undo)(view)
                  else if (undoDepth(view.state) === 0 && redoDepth(view.state) === 0) o.undoDoc(re)
                  return true
                }
                if (isKey(e, 'bold')) return e.preventDefault(), toggleKey('bold')(view)
                if (isKey(e, 'italic')) return e.preventDefault(), toggleKey('italic')(view)
                if (isKey(e, 'highlight')) return e.preventDefault(), toggleKey('hl')(view)
                if (o.nav(e, view)) {
                  e.preventDefault()
                  return true
                }
                return false
              },
              mousedown: (e, view) => {
                if (!(e.metaKey || e.ctrlKey)) return false
                const at = view.posAtCoords({ x: e.clientX, y: e.clientY })
                return at !== null && o.openLink(e, view.state.doc.toString(), at)
              },
              paste: (e) => {
                const t = e.clipboardData?.getData('text/plain') ?? ''
                // 几行几格：编辑器不收，往上交给表格（table-edit.ts clip）
                return !!t && o.gridPaste(t)
              },
            }),
          ),
          Prec.high(
            keymap.of([
              { key: 'ArrowRight', run: moveVisible(true, false), shift: moveVisible(true, true) },
              { key: 'ArrowLeft', run: moveVisible(false, false), shift: moveVisible(false, true) },
              { key: 'Backspace', run: deleteVisible(false) },
              { key: 'Delete', run: deleteVisible(true) },
              // 格子里不换行（回车、⇧回车在 nav 里走格）
              { key: 'Mod-Enter', run: () => true },
            ]),
          ),
          keymap.of(standardKeymap),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.view.composing) o.onChange()
          }),
        ],
      }),
    })
    // 键不往上冒（正文、表格的选中键都不该收到）；全局命令窗口在捕获时就收了（keys.ts listenAppKeys）
    for (const t of ['keydown', 'keyup', 'mousedown', 'input', 'beforeinput'] as const) this.view.dom.addEventListener(t, (e) => e.stopPropagation())
    // 输入法拼完：拼字时没写回的这里写（拼完那一下编辑器不一定再发一次改动）
    this.view.contentDOM.addEventListener('compositionend', () => queueMicrotask(() => !this.view.composing && o.onChange()))
    const at = o.caret === undefined ? o.text.length : Math.min(o.caret, o.text.length)
    this.view.dispatch({ selection: o.all ? EditorSelection.range(0, o.text.length) : EditorSelection.cursor(at) })
  }
  get value() {
    return this.view.state.doc.toString()
  }
  get dom() {
    return this.view.dom
  }
  focus() {
    this.view.focus()
  }
  selection() {
    return this.view.state.selection.main
  }
  destroy() {
    this.view.destroy()
  }
}
