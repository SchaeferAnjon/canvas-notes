/**
 * 文档里的普通 Markdown 表格（DESIGN.v3 6.5，方向 A：平时一个记号都看不到；task-cle3x 照 Notion 的简单表格补手感）。
 * 光标在哪都画成表格。格子有两种状态，和数据库表格同一套格子焦点（grid-focus.ts）：
 * - 改字：点一格就在这一格里打字（一个输入框，光标落在点的地方），字写回 md 里这一格两条竖线之间；
 *   Tab / ⇧Tab 走格（最后一格 Tab 加一行），回车到下一行同一列（最后一行回车加一行），↑↓ 上下一格，←→ 字走到头跨到隔壁格，
 *   第一行再 ↑、最后一行再 ↓ 出表回到正文；Esc 停下、这一格变成「选中」。
 * - 选中：一格蓝框（cn-cell-sel），方向键 / Tab 走格，回车进改字、直接打字换掉这一格，退格清空，⌘C ⌘X ⌘V 一格或一块，Esc 回正文。
 * 悬停一行左边出行把手（拖着挪行，点开：上面 / 下面加一行、上移 / 下移、删掉这一行），一列上边出列把手（拖着挪列，点开：左边 / 右边加一列、
 * 左移 / 右移、升序 / 降序、靠左 / 居中 / 靠右、删掉这一列）；两列之间的竖线能拖宽窄（存在第二行「-」的个数里，见 @cn/format table-ops）。
 * 照 Obsidian 1.5 补的（task-84e7a）：鼠标挨着表格右边框、下边框出细条「+」，点了在最后加一列、一行；右键一格出表格那几项
 * （和把手菜单同一份 menuItems：加删行列、挪行挪列、按这一列升序 / 降序、对齐），文档右键菜单的剪切、复制、粘贴照留（table-ctx.ts）；
 * 点行把手、列把手选中整行、整列（菜单跟着出来），选中后 ⌘C 复制、退格清空、菜单里删掉；格子里连点三下选中整张表（同表格旁边退格选中整块）。
 * 只看、选中、进出格子不改字时文件一字节不变；改一格只动那一格；每一样改动一次 ⌘Z 撤回。
 */
import { codiconSvg } from '@cn/design/codicon-svg'
import { trackDrag } from '@cn/design/drag-end'
import {
  addTableRow,
  deleteTableCol,
  deleteTableRow,
  findBlocks,
  gridToTable,
  insertTableCol,
  insertTableRow,
  type MdBlock,
  moveTableCol,
  moveTableRow,
  type ParsedTable,
  parseTable,
  pasteTableCells,
  setTableAlign,
  setTableCell,
  setTableWidths,
  sortTableRows,
  type TableAlign,
  tableWidths,
} from '@cn/format'
import { redo, undo } from '@codemirror/commands'
import { type ChangeSet, EditorSelection, EditorState, Prec, StateEffect, StateField, type Text, Transaction } from '@codemirror/state'
import { EditorView, keymap, WidgetType } from '@codemirror/view'
import { linkAt } from './link-at'
import { editorHost } from './editor-host'
import { gridKey, gridText, parseGridText, tabFrom } from './grid-focus'
import { pointIn, rectIn, toLocal } from './doc-zoom'
import { hiddenOk } from './hidden-syntax'
import { setTableCtx } from './table-ctx'
import { openTableMenu, type TableMenuItem, tableMenuOpen } from './table-menu'
import { CellEditor, atVisibleEdge, rawAt, renderCell } from './table-cell'
import { fadeEdges } from './tex'
import { t as tNow } from '../shared/i18n'

/** 这一格的状态：第几行（-1 表头）、第几列 */
export interface CellAt {
  table: number
  row: number
  col: number
  /** 用 Tab、回车走到这一格：格子里的字全选上，直接打字就换掉（像表格软件） */
  all?: boolean
  /** 选中这一格（蓝框），不是在改字 */
  sel?: boolean
  /** 改字时光标放在第几个字后面（不给：末尾） */
  caret?: number
  /** 选中整行（row）、整列（col）：点行把手、列把手选的（照 Obsidian）；row / col 是这一行第一格、这一列表头那一格。只和 sel 一起用 */
  span?: 'row' | 'col'
}
type Cell = Omit<CellAt, 'table'>

export const editCell = StateEffect.define<CellAt | null>()

/** 从 from 起那张表最后一行的行尾：从表头那一行往下，以「|」开头的行都是这张表（不整篇找块：走格时每一下都过这里） */
function tableEnd(doc: Text, from: number): number {
  let last = doc.lineAt(from)
  while (last.number < doc.lines && doc.line(last.number + 1).text.trimStart().startsWith('|')) last = doc.line(last.number + 1)
  return last.to
}

/** 正文接图的那一处（doc-image-drop.ts 登记）：格子上贴图、拖图时交给它，pos 是这张表末尾 */
export const cellImageInto = new WeakMap<EditorView, (dt: DataTransfer, pos: number, paste: boolean) => void>()

export const tableEditField = StateField.define<CellAt | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(editCell)) return e.value
    return v && tr.docChanged ? { ...v, table: tr.changes.mapPos(v.table, 1) } : v
  },
})

/**
 * 进一格（改字或选中）时，文档的选区还盖着这张表（点过表格旁边、退格选中过整块）：收成选区末尾一点
 * （收到表格开头那一点时，光标挨着上面的空行，空行撑开，整张表往下跳 14）。
 * 不收的话整张表一直铺着选中的底色（atomic-blocks.ts 的 cm-blk-selbg），点哪一格看着都还是整张表被选中
 */
export const cellTakesSel = EditorState.transactionFilter.of((tr) => {
  for (const e of tr.effects) {
    if (!e.is(editCell) || !e.value) continue
    const s = tr.newSelection.main
    if (!s.empty && s.from <= e.value.table && s.to > e.value.table) return [tr, { selection: EditorSelection.cursor(s.to), sequential: true }]
    // 文档的光标在这张表外面（点格子不经过正文编辑器，它还停在上一次点的地方）：挪到这张表末尾。
    // 往光标处插东西的入口（记下这一刻、AI 回答、剪藏、粘贴截图……）认文档的光标，光标在格子里时就插在这张表后面，
    // 以前插到了打开这篇时光标停的那一段后面（task-b9xuk 插入矩阵「表格格子里」那一列）
    if (s.empty && tr.newSelection.ranges.length === 1) {
      if (e.value.table > tr.newDoc.length) continue
      const end = tableEnd(tr.newDoc, e.value.table)
      if (s.head < e.value.table || s.head > end) return [tr, { selection: EditorSelection.cursor(end), sequential: true }]
    }
  }
  return tr
})

/** 点表格左右两边的空白（block-flow.ts MarginClicks）：高度落在哪张表上，就进那张表这一行离得近的那一格；不在表上返回 false */
export function enterTableBeside(view: EditorView, x: number, y: number): boolean {
  for (const el of Array.from(view.contentDOM.children) as HTMLElement[]) {
    const c = ctls.get(el)
    if (!c) continue
    const r = el.getBoundingClientRect()
    if (y >= r.top && y <= r.bottom) return c.enterBeside(x, y)
  }
  return false
}

/** 下一帧开始改这一格（刚插进来的表格：部件这一帧才画出来） */
export function editCellLater(view: EditorView, table: number, row: number, col: number) {
  view.dispatch({ effects: editCell.of({ table, row, col }) })
}

/**
 * 格子失焦（点了正文别处）后还没写回的那一格：失焦时等这一轮点击走完（setTimeout 0）才写回，光标好留在点的地方。
 * 可 Chromium 先处理输入、后跑定时器：点完马上打字，字先进了正文，表格跟着挪了位置、部件重画，下一个键落进格子。
 * 所以编辑器收到下一个键、输入法、粘贴之前，先把这一格写回去
 */
const pendingCommit = new WeakMap<EditorView, () => void>()

const flushCell = (_e: Event, view: EditorView) => {
  const run = pendingCommit.get(view)
  if (run) {
    pendingCommit.delete(view)
    run()
  }
  return false
}

export const tableCellFlush = Prec.highest(EditorView.domEventHandlers({ keydown: flushCell, beforeinput: flushCell, compositionstart: flushCell, paste: flushCell, drop: flushCell }))

function tableAt(text: string, from: number): MdBlock | null {
  return findBlocks(text).find((b) => b.kind === 'table' && b.from === from) ?? null
}

const shown = (md: string) => md.replace(/\\\|/g, '|')

const sameCell = (a: Cell | null, b: Cell | null) =>
  a === b || (!!a && !!b && a.row === b.row && a.col === b.col && !!a.all === !!b.all && !!a.sel === !!b.sel && a.caret === b.caret && a.span === b.span)

/** 每列至少多宽（和 CSS 的 6em 一样，13px 字） */
const MIN_COL = 78
/** 列宽比例 → colgroup 里的百分比 */
const pct = (ws: number[]) => ws.map((r) => (r * 100).toFixed(3) + '%')
/** 表格右边、下边的「+」：鼠标离边框里面几像素、外面几像素以内算挨着（条 12 宽，贴在边框外 3 像素，外面到 18 为止） */
const NEAR_IN = 6
const NEAR_OUT = 18

const ctls = new WeakMap<HTMLElement, TableCtl>()

// 右键一格：文档的右键菜单从这里要表格那几项（只给能改的表）
setTableCtx((e) => {
  const td = (e.target as HTMLElement | null)?.closest?.('td,th') as HTMLElement | null
  const wrap = td?.closest('[data-part="表格"]') as HTMLElement | null // 不翻：e2e 也认的 data-part
  const c = wrap ? ctls.get(wrap) : undefined
  return c && td && c.editable ? c.ctxMenu(td, e) : null
})
/** 把手的深色提示（和块把手同一个样子 .blk-tip：悬停 0.4 秒，贴在下面 6） */
const tip = {
  el: null as HTMLDivElement | null,
  timer: undefined as ReturnType<typeof setTimeout> | undefined,
  /** mid：贴着按钮正中下面（表格下边那条「+」很宽，贴左边会离加号很远） */
  show(btn: HTMLElement, text: string, mid = false) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      if (!btn.isConnected || !btn.matches(':hover')) return
      if (!this.el) {
        this.el = document.createElement('div')
        this.el.className = 'blk-tip'
        this.el.setAttribute('role', 'tooltip')
        document.body.appendChild(this.el)
      }
      const r = btn.getBoundingClientRect()
      this.el.textContent = text
      this.el.style.left = Math.round(mid ? r.left + r.width / 2 - 12 : r.left - 4) + 'px'
      this.el.style.top = Math.round(r.bottom + 6) + 'px'
      this.el.hidden = false
    }, 400)
  },
  hide() {
    clearTimeout(this.timer)
    if (this.el) this.el.hidden = true
  },
}

/** 现在露着把手的那张表 */
let gripsOn: TableCtl | null = null

export class TableWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly from: number,
    readonly editing: Cell | null,
    /** 提示块里的表格（每行「> 」开头，src 是去掉「> 」的；task-83vl3）：只看不改，外面套一层提示块的底；bot：它是提示块最后一块 */
    readonly quoted: { bot: boolean } | null = null,
  ) {
    super()
  }
  eq(o: TableWidget) {
    return o.src === this.src && o.from === this.from && sameCell(o.editing, this.editing) && o.quoted?.bot === this.quoted?.bot
  }
  toDOM(view: EditorView) {
    const c = new TableCtl(view, this)
    ctls.set(c.root, c)
    return c.root
  }
  /** 只是换了改哪一格、哪一格的字变了：在原来的 DOM 上改（横滑的位置、悬停的把手都留着，不闪） */
  updateDOM(dom: HTMLElement, view: EditorView) {
    const c = ctls.get(dom)
    return !!c && c.view === view && c.update(this)
  }
  ignoreEvent() {
    return true
  }
  destroy(dom: HTMLElement) {
    ctls.get(dom)?.destroy()
    ctls.delete(dom)
  }
}

/** 一张画出来的表：格子、输入框、把手、拖列宽 */
class TableCtl {
  readonly root: HTMLElement
  /** 横着滚的那一层（data-part="表格"） */
  readonly wrap: HTMLDivElement
  private table!: HTMLTableElement
  private t!: ParsedTable
  private src = ''
  private cols = 0
  private widths: number[] | null = null
  /** cells[行 + 1][列]：表头是第 0 行 */
  private cells: HTMLTableCellElement[][] = []
  private cur: Cell | null = null
  private input: CellEditor | null = null
  /** 写回正在改的那一格并换到 next（null：不再改格子） */
  private commit: ((next: Cell | null, opts?: { addRow?: boolean; keepSel?: boolean; leave?: 'up' | 'down'; then?: (v: EditorView) => void }) => void) | null = null
  private readonly quoted: { bot: boolean } | null
  private readonly unfade: () => void
  private readonly ro: ResizeObserver
  private rowGrip: HTMLButtonElement | null = null
  private colGrip: HTMLButtonElement | null = null
  private drop: HTMLDivElement | null = null
  private hover: { row: number; col: number } | null = null
  private hideTimer: ReturnType<typeof setTimeout> | undefined
  private dragging = false
  /** 表格右边、下边的细条「+」：点了加一列、加一行（照 Obsidian 1.5.3） */
  private addCol: HTMLButtonElement | null = null
  private addRow: HTMLButtonElement | null = null
  /** 选中整行、整列时框住那一行 / 列的一圈（格子各自铺淡底，框只画一个，格子之间的线不把框截断） */
  private selBox: HTMLDivElement | null = null

  constructor(
    readonly view: EditorView,
    w: TableWidget,
  ) {
    this.quoted = w.quoted
    this.wrap = document.createElement('div')
    this.wrap.className = 'cm-table scroll-x'
    this.wrap.dataset.part = '表格' // 不翻：e2e 认的 data-part
    // 放不下横着滚时，哪一边还有列哪一边渐隐（和公式同一套，task-c22p9）
    this.unfade = fadeEdges(this.wrap)
    this.ro = new ResizeObserver(() => {
      this.layout()
      this.placeSelBox()
    })
    this.ro.observe(this.wrap)
    this.build(w.src)
    if (this.quoted) {
      const box = document.createElement('div')
      box.className = 'cm-inquote' + (this.quoted.bot ? ' bot' : '')
      box.appendChild(this.wrap)
      this.root = box
      return
    }
    // 整块还是横着滚的那一层（对比标签按它打整块红绿、老的测试按它量横滑）；把手画在编辑器外框上，不被横滑截掉
    this.root = this.wrap
    if (!view.state.readOnly) {
      this.handles()
      this.takeImages()
    }
    this.setCell(w.editing)
  }

  /**
   * 格子上贴图、拖图进来：格子是部件，正文编辑器的粘贴、拖放不收这里的，以前什么都没插（task-b9xuk 插入矩阵「表格格子里」）。
   * 交给正文接图的那一处（doc-image-drop.ts），插在这张表后面，和正文里贴图、拖图同一套；字照旧交给格子自己
   */
  private takeImages() {
    const take = (e: Event, dt: DataTransfer, paste: boolean) => {
      const put = cellImageInto.get(this.view)
      if (!put) return
      e.preventDefault()
      e.stopPropagation()
      // 贴完光标跟到图下面那一段：焦点先还给正文（这一格失焦时照常写回）
      if (paste) this.view.focus()
      put(dt, tableEnd(this.view.state.doc, this.pos()), paste)
    }
    const image = (dt: DataTransfer | null) => !!dt && Array.from(dt.items).some((i) => i.kind === 'file' && i.type.startsWith('image/'))
    this.root.addEventListener('paste', (e) => {
      const dt = (e as ClipboardEvent).clipboardData
      // 字和图都有时贴字（同正文：粘贴优先文字）
      if (dt && image(dt) && !dt.getData('text/plain')) take(e, dt, true)
    })
    this.root.addEventListener('dragover', (e) => {
      if (Array.from((e as DragEvent).dataTransfer?.types ?? []).includes('Files')) e.preventDefault()
    })
    this.root.addEventListener('drop', (e) => {
      const dt = (e as DragEvent).dataTransfer
      if (dt && image(dt)) take(e, dt, false)
    })
  }

  get editable() {
    return !this.quoted && !this.view.state.readOnly
  }

  /** 这张表现在从文档哪里开始（部件记的位置可能是上面改动以前的） */
  private pos(): number {
    return this.view.posAtDOM(this.root)
  }

  private rows() {
    return this.t.rows.length
  }

  private cell(row: number, col: number) {
    return this.cells[row + 1]?.[col] ?? null
  }

  /** 这一格显示、改的字：转义的竖线「\\|」显示成「|」（写回时 setTableCell 再转义） */
  private text(row: number, col: number) {
    return shown((row < 0 ? this.t.head[col] : this.t.rows[row]?.[col])?.text ?? '')
  }

  // ---------- 画 ----------

  private build(src: string) {
    this.src = src
    this.t = parseTable(src, { kind: 'table', from: 0, to: src.length })
    this.cols = Math.max(this.t.head.length, ...this.t.rows.map((r) => r.length))
    this.widths = tableWidths(src, { kind: 'table', from: 0, to: src.length })
    const table = document.createElement('table')
    // 每列至少多宽（CSS 的 --cols）：窄栏里不挤成一字一行，放不下就在这一块里横着滚（task-c22p9）
    table.style.setProperty('--cols', String(this.cols))
    // 拖过列宽：照比例；ResizeObserver 再看放不放得下（layout）
    if (this.widths) this.setCols(pct(this.widths), '', table)
    this.cells = []
    const head = table.createTHead().insertRow()
    this.cells.push(Array.from({ length: this.cols }, (_, k) => this.makeCell(head, 'th', -1, k)))
    const body = table.createTBody()
    this.t.rows.forEach((_, i) => {
      const tr = body.insertRow()
      this.cells.push(Array.from({ length: this.cols }, (_, k) => this.makeCell(tr, 'td', i, k)))
    })
    this.table?.remove()
    this.table = table
    this.wrap.prepend(table)
    this.layout()
  }

  private makeCell(tr: HTMLTableRowElement, tag: 'th' | 'td', row: number, col: number) {
    const el = document.createElement(tag)
    el.dataset.row = String(row)
    el.dataset.col = String(col)
    const a = this.t.align[col]
    if (a) el.style.textAlign = a
    renderCell(this.text(row, col), el)
    tr.appendChild(el)
    el.addEventListener('mousedown', (e) => this.cellDown(e, row, col))
    if (this.editable) el.addEventListener('keydown', (e) => this.selKey(e, row, col))
    return el
  }

  /** 部件换了：字变了的格子重画，换到要改 / 选中的那一格；行数、列数、列宽变了就整张重画 */
  update(w: TableWidget): boolean {
    if (!!w.quoted !== !!this.quoted || w.quoted?.bot !== this.quoted?.bot) return false
    if (w.src !== this.src) {
      const t = parseTable(w.src, { kind: 'table', from: 0, to: w.src.length })
      const cols = Math.max(t.head.length, ...t.rows.map((r) => r.length))
      const widths = tableWidths(w.src, { kind: 'table', from: 0, to: w.src.length })
      const shape = t.rows.length === this.t.rows.length && cols === this.cols && JSON.stringify(widths) === JSON.stringify(this.widths) && t.align.join() === this.t.align.join()
      if (!shape) {
        this.closeCell()
        this.build(w.src)
        this.cur = null
      } else {
        const old = this.t
        this.t = t
        this.src = w.src
        for (let r = -1; r < t.rows.length; r++)
          for (let k = 0; k < cols; k++) {
            const was = shown((r < 0 ? old.head[k] : old.rows[r]?.[k])?.text ?? '')
            const el = this.cell(r, k)
            if (!el || was === this.text(r, k) || (this.cur && !this.cur.sel && this.cur.row === r && this.cur.col === k)) continue
            el.textContent = ''
            renderCell(this.text(r, k), el)
          }
      }
    }
    this.setCell(w.editing)
    this.placeSelBox()
    if (this.hover) this.placeGrips()
    return true
  }

  /**
   * 列宽：拖过的表每列都放得下 6em 时照比例（百分比）铺满外框，和没拖过的表一样宽；有一列窄过 6em 才按像素撑宽，在这一块里横着滚。
   * 以前一律换成像素：各列取整加起来多出一两像素，表格外圈的边框又在声明的宽度外面，表比外框宽，
   * 拖完列宽底下就冒出横向滚动条、右边框被截掉（41nk）
   */
  private layout() {
    if (!this.widths || !this.table.isConnected) return
    const W = this.wrap.clientWidth
    if (!W) return
    if (this.widths.every((r) => r * W >= MIN_COL)) this.setCols(pct(this.widths), '')
    else this.setColPx(this.widths.map((r) => Math.max(MIN_COL, Math.round(r * W))))
  }

  /** 拖着时每列的像素（整张表就是这几列加起来那么宽） */
  private setColPx(px: number[]) {
    this.setCols(
      px.map((x) => x + 'px'),
      px.reduce((a, x) => a + x, 0) + 'px',
    )
  }

  /** 每列的 CSS 宽写进 colgroup（没有就建）；tw 整张表的宽，'' 照 CSS 撑满外框 */
  private setCols(w: string[], tw: string, table = this.table) {
    let cg = table.querySelector('colgroup')
    if (!cg) {
      cg = document.createElement('colgroup')
      for (let k = 0; k < this.cols; k++) cg.appendChild(document.createElement('col'))
      table.prepend(cg)
      table.classList.add('sized')
    }
    Array.from(cg.children).forEach((c, k) => ((c as HTMLElement).style.width = w[k] ?? MIN_COL + 'px'))
    table.style.width = tw
  }

  // ---------- 改字、选中 ----------

  private closeCell() {
    const c = this.cur
    if (!c) return
    // 先撒手再拿掉输入框：拿掉时它失焦，失焦那一下看到不归它管了就不写回
    const input = this.input
    this.input = null
    this.commit = null
    this.cur = null
    if (input) pendingCommit.delete(this.view)
    if (c.span) this.markSpan(c, false)
    const el = this.cell(c.row, c.col)
    if (el) {
      el.classList.remove('editing', 'cn-cell-edit', 'cn-cell-sel')
      el.removeAttribute('tabindex')
      if (input) {
        input.destroy()
        el.textContent = ''
        renderCell(this.text(c.row, c.col), el)
      }
    }
  }

  /** 换到这一格（改字或选中）；同一格同一种状态不动 */
  private setCell(c: Cell | null, now = false) {
    if (!this.editable) c = null
    if (sameCell(c, this.cur)) return
    // 刚打字进来的那一格（同一格、已经在改字）：不重开输入框，打的字留着
    if (c && this.cur && !c.sel && !this.cur.sel && c.row === this.cur.row && c.col === this.cur.col && this.input) {
      this.cur = c
      return
    }
    this.closeCell()
    if (!c) return
    const el = this.cell(c.row, c.col)
    if (!el) return
    this.cur = c
    if (c.sel) {
      // 整行、整列：每一格铺淡底、外面一圈框，键盘焦点在第一格上（复制、清空、方向键都从它算）
      if (c.span) this.markSpan(c, true)
      else el.classList.add('cn-cell-sel')
      el.tabIndex = 0
      // 点把手选中、菜单跟着弹出来：焦点留给菜单（↑↓ 回车、Esc），菜单关了再还给这一格（menu 的 onClose）
      const take = () => el.isConnected && this.cur === c && !(c.span && tableMenuOpen()) && el.focus()
      if (now) take()
      else queueMicrotask(() => (el.isConnected ? take() : requestAnimationFrame(take)))
      return
    }
    this.openInput(el, c, now)
  }

  /** 换到这一格（改字或选中）：正在改的那一格先写回去 */
  private go(next: Cell) {
    if (this.commit && this.cur && !this.cur.sel) this.commit(next)
    else this.view.dispatch({ effects: editCell.of({ table: this.pos(), ...next }) })
  }

  /** 选中的整行 / 整列有哪几格 [行, 列]；c 不是整行整列时就是它自己 */
  private spanCells(c: Cell): [number, number][] {
    if (c.span === 'row') return Array.from({ length: this.cols }, (_, k) => [c.row, k])
    if (c.span === 'col') return Array.from({ length: this.rows() + 1 }, (_, r) => [r - 1, c.col])
    return [[c.row, c.col]]
  }

  /** 这一格在选中的整行 / 整列里 */
  private inSel(row: number, col: number) {
    const c = this.cur
    return !!c?.sel && this.spanCells(c).some(([r, k]) => r === row && k === col)
  }

  private markSpan(c: Cell, on: boolean) {
    for (const [r, k] of this.spanCells(c)) this.cell(r, k)?.classList.toggle('tbl-sel', on)
    if (!on) {
      this.selBox?.remove()
      this.selBox = null
      return
    }
    this.selBox ??= document.createElement('div')
    this.selBox.className = 'tbl-selbox'
    this.wrap.appendChild(this.selBox)
    this.placeSelBox()
  }

  /** 框跟着格子：横着滚、列宽变了、字变多行高变了都重摆 */
  private placeSelBox() {
    const c = this.cur
    if (!this.selBox || !c?.span) return
    const cells = this.spanCells(c)
    const a = this.cell(...cells[0]!)?.getBoundingClientRect()
    const z = this.cell(...cells[cells.length - 1]!)?.getBoundingClientRect()
    if (!a || !z) return
    // 屏幕上量的换成表格那一层里的（中间栏放大时不被放大两次，doc-zoom.ts）
    const r = rectIn(this.wrap, { left: a.left, top: a.top, right: z.right, bottom: z.bottom })
    Object.assign(this.selBox.style, { left: r.left + this.wrap.scrollLeft + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' })
  }

  /** 这一格的小编辑器：字写回 md 里这一格；键盘照文件头说的走 */
  private openInput(el: HTMLTableCellElement, c: Cell, now: boolean, seed?: string) {
    const { row, col } = c
    const text = this.text(row, col)
    const view = this.view
    const rows = this.rows()
    const cols = this.cols
    let done = false
    let input: CellEditor | null = null
    // 一下一下的写回不进撤销；记下它们合起来的改动（written）、第一次写回前的文档（before）、最后一次写回后的文档（after）。
    // 离开时照原样倒回去（也不进撤销），再一次写进最终的字：⌘Z 一下撤回这一格，回到原来的每一个字节。
    // 用改动本身倒回去，不重新比字：比出来的改动和写回时的不一定一样，撤销记录里以前的改动（刚加的一行）会对不上位置
    let written: { set: ChangeSet; before: Text; after: Text } | null = null
    let tangled = false
    const commit = (next: Cell | null, opts: { addRow?: boolean; keepSel?: boolean; leave?: 'up' | 'down'; then?: (v: EditorView) => void } = {}) => {
      if (done || !input) return
      done = true
      pendingCommit.delete(view)
      const value = input.value
      const from = this.pos()
      let doc = view.state.doc.toString()
      let b = tableAt(doc, from)
      if (!b) return view.dispatch({ effects: editCell.of(null) })
      // 打的字一下一下写回过（sync，不进撤销）：表还是写回后的样子就先还原成进来时的原文（也不进撤销），
      // 下面照原来一样一次写进最终的字，⌘Z 一下撤回这一格、回到原来的每一个字节
      // 写回以后文档又被别处改过（外面改了文件）：不倒回，照现在的样子写最终的字
      if (written && !tangled && view.state.doc === written.after) {
        view.dispatch({ changes: written.set.invert(written.before), annotations: [hiddenOk.of(true), Transaction.addToHistory.of(false)] })
        doc = view.state.doc.toString()
        b = tableAt(doc, from)
        if (!b) return view.dispatch({ effects: editCell.of(null) })
      }
      let out = value === text ? doc : setTableCell(doc, b, row, col, value)
      if (opts.addRow) {
        const b2 = tableAt(out, from)
        if (b2) out = addTableRow(out, b2)
      }
      const after = tableAt(out, from)
      view.dispatch({
        changes: out === doc ? [] : minimalChange(doc, out),
        effects: editCell.of(next ? { table: from, ...next } : null),
        ...(next || opts.keepSel || opts.leave ? {} : { selection: { anchor: after ? Math.min(out.length, after.to) : from } }),
        userEvent: 'input.table',
        annotations: hiddenOk.of(true),
      })
      if (opts.leave && after) leaveTable(view, after, opts.leave)
      else if (!next && !opts.keepSel) view.focus()
      opts.then?.(view)
    }
    /**
     * 格子里的字一变就写回文档（不等离开这一格）：以前等离开时（失焦后的定时器里）才写回，
     * 这中间文档还是旧的、显示「已存」，⌘S 存不进去，关掉标签打的字就没了；机器忙、定时器晚跑时点完外面马上看文件也还是旧的
     */
    const sync = () => {
      if (done || !input || input.value === this.text(row, col)) return
      const doc = view.state.doc.toString()
      const b = tableAt(doc, this.pos())
      if (!b) return
      const out = setTableCell(doc, b, row, col, input.value)
      if (out === doc) return
      const before = view.state.doc
      if (written && before !== written.after) {
        tangled = true
        written = null
      }
      const set = view.state.changes(minimalChange(doc, out))
      view.dispatch({ changes: set, userEvent: 'input.table', annotations: [hiddenOk.of(true), Transaction.addToHistory.of(false)] })
      written = { set: written ? written.set.compose(set) : set, before: written ? written.before : before, after: view.state.doc }
    }
    const go = (r: number, k: number, more: Partial<Cell> = {}) => commit({ row: r, col: k, ...more })
    /** 表格的键：走格、出表、Esc；别的交给小编辑器 */
    const nav = (e: KeyboardEvent, ed: EditorView): boolean => {
      if (e.metaKey || e.ctrlKey || e.altKey) return false
      const s = ed.state.selection.main
      const value = ed.state.doc.toString()
      // 光标前面 / 后面没有看得见的字了（藏着的记号不算）
      const atStart = s.empty && atVisibleEdge(value, s.head, false)
      const atEnd = s.empty && atVisibleEdge(value, s.head, true)
      if (e.key === 'Tab') {
        const at = { row: row + 1, col }
        const to = tabFrom(at, { rows: rows + 1, cols }, e.shiftKey ? -1 : 1)
        if (to.row === at.row && to.col === at.col) {
          // 最后一格 Tab：加一行，进新一行第一格（第一格 ⇧Tab 不动）
          if (!e.shiftKey) commit({ row: rows, col: 0, all: true }, { addRow: true })
          return true
        }
        go(to.row - 1, to.col, { all: true })
        return true
      }
      if (e.key === 'Enter') {
        // md 表格一格只能一行：⇧回车也不在格子里换行
        if (e.shiftKey) return true
        if (row >= rows - 1) commit({ row: row + 1, col, all: true }, { addRow: true })
        else go(row + 1, col, { all: true })
        return true
      }
      if (e.key === 'Escape') {
        // 停下：打的字留着（像 Notion），这一格变成选中
        go(row, col, { sel: true })
        return true
      }
      if (e.key === 'ArrowUp' && !e.shiftKey) {
        if (row < 0) commit(null, { leave: 'up' })
        else go(row - 1, col)
        return true
      }
      if (e.key === 'ArrowDown' && !e.shiftKey) {
        if (row >= rows - 1) commit(null, { leave: 'down' })
        else go(row + 1, col)
        return true
      }
      if (e.key === 'ArrowLeft' && !e.shiftKey && atStart) {
        const to = tabFrom({ row: row + 1, col }, { rows: rows + 1, cols }, -1)
        if (to.row === row + 1 && to.col === col) return true
        go(to.row - 1, to.col)
        return true
      }
      if (e.key === 'ArrowRight' && !e.shiftKey && atEnd) {
        const to = tabFrom({ row: row + 1, col }, { rows: rows + 1, cols }, 1)
        if (to.row === row + 1 && to.col === col) return true
        go(to.row - 1, to.col, { caret: 0 })
        return true
      }
      return false
    }
    el.textContent = ''
    el.classList.add('editing', 'cn-cell-edit')
    // 和不改时一样的样子（记号藏着、加粗就是加粗），一样折行、跟着字长高，至少和原来的格子一样高（这一行不缩、表格不跳）
    const minH = el.clientHeight
    const ed = new CellEditor(el, {
      text: seed ?? text,
      caret: c.caret,
      all: c.all,
      label: row < 0 ? tNow('表头第 {col} 格', { col: col + 1 }) : tNow('第 {row} 行第 {col} 格', { row: row + 1, col: col + 1 }),
      nav,
      // 格子里还没改过字：⌘Z 撤的是文档上一步（加的行、改的上一格）
      undoDoc: (re) => commit({ row, col, sel: true }, { then: (v) => (re ? redo : undo)(v) }),
      onChange: sync,
      openLink: (e, t, at) => this.openLink(e, t, at),
      gridPaste: (t) => {
        const g = parseGridText(t)
        return !(g.length === 1 && g[0]!.length === 1)
      },
    })
    input = ed
    ed.dom.style.minHeight = minH + 'px'
    this.input = ed
    this.commit = commit
    // 点了正文别处：这一格的字写回去，光标留在点的地方
    ed.view.contentDOM.addEventListener('blur', () => {
      // 这个框已经收掉了（贴一块、加删行列时先收的）：不再写回
      if (done || this.input !== ed) return
      const run = () => commit(null, { keepSel: true })
      pendingCommit.set(view, run)
      setTimeout(run, 0)
    })
    const take = () => {
      if (!ed.dom.isConnected || this.input !== ed) return
      ed.focus()
    }
    // 编辑器这一轮画完就把焦点给新格子（微任务，下一个按键之前）；还没挂上就等下一帧
    if (now) take()
    else queueMicrotask(() => (ed.dom.isConnected ? take() : requestAnimationFrame(take)))
  }

  /** 点一格：进这一格改字，光标落在点的地方（格子里有记号、公式的落在末尾） */
  private cellDown(e: MouseEvent, row: number, col: number) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.cm-cellbox')) return
    // ⌘点格子里的双链、网址：打开（和正文里 ⌘点同一个开法）；点的不是链接照旧进这一格
    if (this.openLink(e, this.text(row, col), caretAt(this.cell(row, col)!, e))) return
    if (this.view.state.readOnly) return
    e.preventDefault()
    // 提示块里的表格（每行前面有「> 」，就地改写回去会丢「> 」）：光标放进这一行原文（「> 」后面），这一块露出原文能改（md-widgets.ts calloutWidgets）
    if (this.quoted) {
      const first = this.view.state.doc.lineAt(this.pos()).number
      const line = this.view.state.doc.line(Math.min(this.view.state.doc.lines, first + (row < 0 ? 0 : row + 2)))
      this.view.focus()
      this.view.dispatch({ selection: { anchor: line.from + (/^\s*>\s?/.exec(line.text)?.[0].length ?? 0) }, userEvent: 'select.pointer' })
      return
    }
    this.go({ row, col, caret: caretAt(this.cell(row, col)!, e) })
  }

  /**
   * ⌘点格子里的链接（text：这一格的原文，at：点在原文第几个字上）：交给正文 ⌘点那一套开（editorHost.openLink）。
   * 格子是部件（ignoreEvent），正文编辑器的点击不收这里的；以前 ⌘点也只是进格子改字，格子里的链接一个都打不开
   */
  private openLink(e: MouseEvent, text: string, at: number | undefined): boolean {
    const open = this.view.state.facet(editorHost).openLink
    if (!open || at === undefined || !(e.metaKey || e.ctrlKey) || e.button !== 0) return false
    const hit = linkAt(text, at)
    if (!hit || hit.kind === 'image') return false
    e.preventDefault()
    e.stopPropagation()
    open(hit, e, this.pos())
    return true
  }

  /**
   * 点表格左右两边的空白，高度在第几行：进这一行离得近的那一格（点右边进最后一格、点左边进第一格），光标在字末尾，不滚。
   * 同正文：点一行字左右的留白光标落到这一行的开头、末尾（block-flow.ts MarginClicks）。提示块里的表格只看不改：不管
   */
  enterBeside(x: number, y: number): boolean {
    if (!this.editable) return false
    const rows = this.cells.map((r) => r[0]!.parentElement!.getBoundingClientRect())
    if (!rows.length || y < rows[0]!.top || y > rows[rows.length - 1]!.bottom) return false
    let k = rows.findIndex((r) => y < r.bottom)
    if (k < 0) k = rows.length - 1
    const col = x < this.table.getBoundingClientRect().left ? 0 : this.cols - 1
    this.go({ row: k - 1, col })
    return true
  }

  /** 选中一格时按的键（grid-focus 翻成要做什么） */
  private selKey(e: KeyboardEvent, row: number, col: number) {
    if (!this.cur?.sel || this.cur.row !== row || this.cur.col !== col || e.target !== this.cell(row, col)) return
    const mod = e.metaKey || e.ctrlKey
    if (mod && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault()
      e.stopPropagation()
      ;(e.shiftKey ? redo : undo)(this.view)
      return
    }
    const act = gridKey(e, { row: row + 1, col }, { rows: this.rows() + 1, cols: this.cols })
    if (!act) return
    e.stopPropagation()
    const from = this.pos()
    // 选中整行 / 整列：退格清空这几格（一次撤回），Esc 收成第一格；别的键（方向键、回车、打字）从第一格算，照一格的走
    const span = this.cur.span
    if (span && (act.kind === 'clear' || act.kind === 'escape')) {
      e.preventDefault()
      const cells = this.spanCells(this.cur)
      if (act.kind === 'escape') return this.view.dispatch({ effects: editCell.of({ table: from, row, col, sel: true }) })
      return this.edit((doc, b) => clearCells(doc, b, cells), { ...this.cur }, 'delete.table')
    }
    if (act.kind === 'edit' && act.typed) {
      // 直接打字：同一下就把输入框放进这一格、拿到焦点，这个键的字落进去换掉原来的字（输入法也是）
      const el = this.cell(row, col)!
      this.closeCell()
      const c: Cell = { row, col }
      this.cur = c
      this.openInput(el, c, true, '')
      this.view.dispatch({ effects: editCell.of({ table: from, ...c }) })
      return
    }
    e.preventDefault()
    if (act.kind === 'move') this.view.dispatch({ effects: editCell.of({ table: from, row: act.to.row - 1, col: act.to.col, sel: true }) })
    else if (act.kind === 'edit') this.view.dispatch({ effects: editCell.of({ table: from, row, col }) })
    else if (act.kind === 'clear') this.edit((doc, b) => setTableCell(doc, b, row, col, ''), { row, col, sel: true }, 'delete.table')
    else if (act.kind === 'leave' || act.kind === 'escape') {
      const b = tableAt(this.view.state.doc.toString(), from)
      this.view.dispatch({ effects: editCell.of(null) })
      if (b) leaveTable(this.view, b, act.kind === 'leave' ? act.dir : 'down')
    }
  }

  /** 改这张表：fn 算出整篇新文字，按最小改动写进去（一次 ⌘Z 撤回），然后停在 next 那一格 */
  edit(fn: (doc: string, b: MdBlock) => string, next: Cell | null, userEvent = 'input.table') {
    const view = this.view
    const run = () => {
      const doc = view.state.doc.toString()
      const from = this.pos()
      const b = tableAt(doc, from)
      if (!b) return
      const out = fn(doc, b)
      view.dispatch({ changes: out === doc ? [] : minimalChange(doc, out), effects: editCell.of(next ? { table: from, ...next } : null), userEvent, annotations: hiddenOk.of(true) })
    }
    // 正在改字的那一格先写回去（这一步和它分开撤）
    if (this.commit && this.cur && !this.cur.sel) this.commit(this.cur, { keepSel: true })
    run()
  }

  // ---------- 复制、剪切、粘贴 ----------

  clip(e: ClipboardEvent) {
    const c = this.cur
    if (!c || !this.editable || !e.clipboardData) return
    if (e.type === 'paste') {
      const text = e.clipboardData.getData('text/plain')
      const grid = parseGridText(text)
      // 改字时贴一段普通的字：输入框自己收
      if (!c.sel && grid.length === 1 && grid[0]!.length === 1) return
      if (!text) return
      e.preventDefault()
      e.stopPropagation()
      const val = !c.sel && this.input ? this.input.value : null
      const orig = this.text(c.row, c.col)
      const next = { row: c.row, col: c.col, sel: true }
      // 贴进来的几行几格从这一格往右下铺，不够加行加列；改字时这一格先写回去（同一步）
      this.closeCell()
      this.edit((doc, b) => {
        const d = val !== null && val !== orig ? setTableCell(doc, b, c.row, c.col, val) : doc
        const b2 = tableAt(d, b.from) ?? b
        return pasteTableCells(d, b2, c.row, c.col, grid)
      }, next, 'input.paste')
      return
    }
    if (!c.sel) return
    e.preventDefault()
    e.stopPropagation()
    // 整行复制成一行（格子之间制表符），整列一格一行：贴进别的表格软件还是一行 / 一列
    const cells = this.spanCells(c)
    const grid = c.span === 'row' ? [cells.map(([r, k]) => this.text(r, k))] : cells.map(([r, k]) => [this.text(r, k)])
    e.clipboardData.setData('text/plain', gridText(grid))
    if (e.type === 'cut') this.edit((doc, b) => clearCells(doc, b, cells), { ...c }, 'delete.cut')
  }

  // ---------- 行把手、列把手、拖列宽 ----------

  private handles() {
    const layer = this.view.dom
    const grip = (cls: string, label: string) => {
      const b = document.createElement('button')
      b.className = 'tbl-grip ' + cls
      b.type = 'button'
      b.tabIndex = -1
      b.setAttribute('aria-label', label)
      b.innerHTML = codiconSvg('gripper', { size: 14 })
      b.hidden = true
      layer.appendChild(b)
      // 从表格挪到把手上：不收起
      b.addEventListener('mouseenter', () => {
        clearTimeout(this.hideTimer)
        tip.show(b, label)
      })
      b.addEventListener('mouseleave', () => {
        tip.hide()
        this.hideSoon()
      })
      // 按下就收提示（拖着、开菜单时不挂着）
      b.addEventListener('mousedown', () => tip.hide(), true)
      return b
    }
    this.rowGrip = grip('tbl-rgrip', tNow('拖动以移动此行 · 点击打开菜单'))
    this.colGrip = grip('tbl-cgrip', tNow('拖动以移动此列 · 点击打开菜单'))
    this.rowGrip.addEventListener('mousedown', (e) => this.gripDown(e, 'row'))
    this.colGrip.addEventListener('mousedown', (e) => this.gripDown(e, 'col'))
    this.wrap.addEventListener('mousemove', (e) => {
      if (this.dragging) return
      const td = (e.target as HTMLElement).closest('td,th') as HTMLElement | null
      if (td && this.table.contains(td)) {
        clearTimeout(this.hideTimer)
        // 只露一张表的把手：上一张悬停过的马上收起
        if (gripsOn && gripsOn !== this) gripsOn.hideNow()
        gripsOn = this
        this.hover = { row: Number(td.dataset.row), col: Number(td.dataset.col) }
        this.placeGrips()
      }
    })
    this.wrap.addEventListener('mouseleave', () => this.hideSoon())
    this.wrap.addEventListener('scroll', () => this.placeGrips(), { passive: true })
    this.view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true })
    // 挂在横滑那一层上（表格本身加删行列后会整张重画，挂在它上面的会丢）
    for (const t of ['copy', 'cut', 'paste'] as const) this.wrap.addEventListener(t, (e) => this.clip(e))
    this.resizers()
    this.addBars()
    // 格子里连点三下：选中整张表（照 Obsidian 1.5.2）。和表格旁边按退格、Delete 选中整块是同一种选中：⌘C 复制整张表、退格删掉、点一格回到格子
    this.wrap.addEventListener(
      'mousedown',
      (e) => {
        if (e.button !== 0 || e.detail < 3 || e.metaKey || e.ctrlKey || !this.table.contains((e.target as HTMLElement).closest('td,th'))) return
        e.preventDefault()
        e.stopPropagation()
        this.selectTable()
      },
      true,
    )
    // 右键一格：还没选中、没在改的这一格先选中（菜单里的剪切、复制、粘贴对着它），菜单是文档的右键菜单加上表格那几项（table-ctx.ts）
    this.wrap.addEventListener('contextmenu', (e) => {
      const td = (e.target as HTMLElement).closest('td,th') as HTMLElement | null
      if (!td || !this.table.contains(td)) return
      const row = Number(td.dataset.row)
      const col = Number(td.dataset.col)
      const c = this.cur
      if (c && !c.sel && c.row === row && c.col === col) return
      if (!this.inSel(row, col)) this.go({ row, col, sel: true })
    })
  }

  /** 右键菜单里表格那几项（文档的右键菜单从 table-ctx.ts 来要） */
  ctxMenu(td: HTMLElement, e: MouseEvent) {
    const at = { row: Number(td.dataset.row), col: Number(td.dataset.col) }
    const text = this.text(at.row, at.col)
    const i = caretAt(td, e)
    const hit = i === undefined ? null : linkAt(text, i)
    return { items: this.menuItems(at, ['row', 'col']), pick: (id: string) => this.pick(id, at), hit: hit?.kind === 'image' ? null : hit }
  }

  /** 选中整张表：正在改的那一格先写回去，文档的选区盖住整张表（atomic-blocks.ts 画那一层选中色） */
  private selectTable() {
    const pick = (v: EditorView) => {
      const b = tableAt(v.state.doc.toString(), this.pos())
      if (!b) return
      v.focus()
      v.dispatch({ selection: EditorSelection.range(b.from, b.to), userEvent: 'select.pointer' })
    }
    if (this.commit && this.cur && !this.cur.sel) return this.commit(null, { keepSel: true, then: pick })
    this.view.dispatch({ effects: editCell.of(null) })
    pick(this.view)
  }

  /**
   * 表格右边、下边的细条「+」（照 Obsidian 1.5.3「点表格的边加行加列」）：鼠标挨着表格右边框、下边框时露出来，点了在最后加一列 / 一行，
   * 进新的那一格打字。只挨着边框那一窄条：再往外点还是正文的空白（点右边空白进这一行最后一格，task-xickf）
   */
  private addBars() {
    const bar = (cls: string, label: string, add: () => void) => {
      const b = document.createElement('button')
      b.className = 'tbl-add ' + cls
      b.type = 'button'
      b.tabIndex = -1
      b.setAttribute('aria-label', label)
      b.innerHTML = codiconSvg('add', { size: 12 })
      b.hidden = true
      this.view.dom.appendChild(b)
      b.addEventListener('mouseenter', () => tip.show(b, label, cls === 'tbl-add-row'))
      b.addEventListener('mouseleave', () => tip.hide())
      // 按下不抢焦点、不落到正文的点空白上；松手算点
      b.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        tip.hide()
      })
      b.addEventListener('click', () => {
        b.hidden = true
        add()
      })
      return b
    }
    this.addCol = bar('tbl-add-col', tNow('在右侧插入列'), () => this.edit((doc, b) => insertTableCol(doc, b, this.cols - 1, 'right'), { row: -1, col: this.cols }))
    this.addRow = bar('tbl-add-row', tNow('在下方插入行'), () => this.edit((doc, b) => addTableRow(doc, b), { row: this.rows(), col: 0 }))
    this.nearHost = this.view.dom.closest('.body') ?? this.view.dom.parentElement ?? this.view.dom
    this.nearHost.addEventListener('mousemove', this.onNear, { passive: true })
    this.nearHost.addEventListener('mouseleave', this.offNear)
  }

  private nearHost: Element | null = null

  /** 鼠标挨着表格右边框（里外各几像素）出右边的「+」，挨着下边框出下边的；条贴着边框外面 3 像素 */
  private onNear = (e: Event) => {
    const m = e as MouseEvent
    if (!this.addCol || !this.addRow || !this.wrap.isConnected) return
    if (this.dragging || m.buttons !== 0) return this.offNear()
    const dom = this.view.dom
    const tb = this.table.getBoundingClientRect()
    const vis = this.wrap.getBoundingClientRect()
    const right = Math.min(tb.right, vis.right)
    const nearR = m.clientY >= tb.top && m.clientY <= tb.bottom && m.clientX >= right - NEAR_IN && m.clientX <= right + NEAR_OUT
    const nearB = m.clientX >= vis.left && m.clientX <= right && m.clientY >= tb.bottom - NEAR_IN && m.clientY <= tb.bottom + NEAR_OUT
    this.addCol.hidden = !nearR
    this.addRow.hidden = !nearB
    if (nearR) {
      // 比窗口还高的表：条只画看得见的那一段，「+」在看得见的中间
      const host = this.nearHost!.getBoundingClientRect()
      const top = Math.max(tb.top, host.top)
      const bottom = Math.min(tb.bottom, host.bottom)
      // 屏幕上量的换成 .cm-editor 里的（中间栏放大时不被放大两次，doc-zoom.ts）
      const r = rectIn(dom, { left: right, top, right, bottom: Math.max(top, bottom) })
      Object.assign(this.addCol.style, { left: r.left + 3 + 'px', top: r.top + 'px', height: r.height + 'px' })
    }
    if (nearB) {
      const r = rectIn(dom, { left: vis.left, top: tb.bottom, right, bottom: tb.bottom })
      Object.assign(this.addRow.style, { left: r.left + 'px', top: r.top + 2 + 'px', width: r.width + 'px' })
    }
  }

  private offNear = () => {
    if (this.addCol) this.addCol.hidden = true
    if (this.addRow) this.addRow.hidden = true
  }

  private onScroll = () => this.placeGrips()

  hideNow() {
    clearTimeout(this.hideTimer)
    this.hover = null
    this.placeGrips()
  }

  /** 鼠标离开表格和把手 300 毫秒后收起把手（拖着、菜单开着不收） */
  private hideSoon() {
    clearTimeout(this.hideTimer)
    this.hideTimer = setTimeout(() => {
      if (this.dragging || tableMenuOpen()) return
      this.hover = null
      this.placeGrips()
    }, 300)
  }

  /** 把手放到悬停的那一行左边框、那一列上边框的正中；那一格横着滚出去了就收起列把手 */
  private placeGrips() {
    const h = this.hover
    if (!this.rowGrip || !this.colGrip) return
    if (!h || this.cols === 0) {
      this.rowGrip.hidden = this.colGrip.hidden = true
      return
    }
    if (!this.wrap.isConnected) return
    const dom = this.view.dom
    const tr = this.cell(h.row, 0)?.parentElement?.getBoundingClientRect()
    const cell = this.cell(-1, h.col)?.getBoundingClientRect()
    const vis = this.wrap.getBoundingClientRect()
    // 表头那一行不出行把手：它挪不了，而且会和左边留白里的块把手「⋮⋮」挤在一起（设计复审）
    this.rowGrip.hidden = !tr || h.row < 0
    this.colGrip.hidden = !cell
    if (tr) {
      // 屏幕上量的换成 .cm-editor 里的（中间栏放大时不被放大两次，doc-zoom.ts）
      const p = pointIn(dom, vis.left, tr.top + tr.height / 2)
      this.rowGrip.style.top = p.y + 'px'
      this.rowGrip.style.left = p.x + 'px'
      this.rowGrip.dataset.row = String(h.row)
    }
    if (cell) {
      const mid = cell.left + cell.width / 2
      this.colGrip.hidden = mid < vis.left || mid > vis.right
      const p = pointIn(dom, mid, cell.top)
      this.colGrip.style.left = p.x + 'px'
      this.colGrip.style.top = p.y + 'px'
      this.colGrip.dataset.col = String(h.col)
    }
  }

  /** 按住把手：拖开 4 像素算挪，没拖开是点（开菜单） */
  private gripDown(e: MouseEvent, kind: 'row' | 'col') {
    if (e.button !== 0 || !this.hover) return
    e.preventDefault()
    e.stopPropagation()
    const at = kind === 'row' ? this.hover.row : this.hover.col
    const grip = kind === 'row' ? this.rowGrip! : this.colGrip!
    const x0 = e.clientX
    const y0 = e.clientY
    let moving = false
    let target = -1
    // 表头那一行不能挪（Markdown 的第一行就是表头）
    const canMove = kind === 'col' ? this.cols > 1 : at >= 0 && this.rows() > 1
    dragEsc(e, {
      move: (m) => {
        if (!canMove) return
        if (!moving && Math.hypot(m.clientX - x0, m.clientY - y0) < 4) return
        if (!moving) {
          moving = this.dragging = true
          this.view.dom.classList.add('tbl-dragging')
          this.mark(kind, at, true)
        }
        target = this.dropAt(kind, m)
      },
      end: (how) => {
        this.dragging = false
        this.view.dom.classList.remove('tbl-dragging')
        this.mark(kind, at, false)
        this.drop?.remove()
        this.drop = null
        if (!moving) return how === 'up' ? this.menu(kind, at, grip) : undefined
        if (how !== 'up' || target < 0) return
        // target：落在第几条缝前面（0 是最上 / 最左）→ 挪完以后在第几个
        const to = target > at ? target - 1 : target
        if (to === at) return
        if (kind === 'row') this.edit((doc, b) => moveTableRow(doc, b, at, to), { row: to, col: Math.max(0, this.hover?.col ?? 0), sel: true }, 'move.table')
        else this.edit((doc, b) => moveTableCol(doc, b, at, to), { row: -1, col: to, sel: true }, 'move.table')
      },
    })
  }

  private markHot(kind: 'row' | 'col', at: number, on: boolean) {
    if (kind === 'row') for (let k = 0; k < this.cols; k++) this.cell(at, k)?.classList.toggle('tbl-hot', on)
    else for (let r = -1; r < this.rows(); r++) this.cell(r, at)?.classList.toggle('tbl-hot', on)
  }

  /** 拖着的那一行 / 列变淡 */
  private mark(kind: 'row' | 'col', at: number, on: boolean) {
    if (kind === 'row') this.cell(at, 0)?.parentElement?.classList.toggle('tbl-ghost', on)
    else for (let r = -1; r < this.rows(); r++) this.cell(r, at)?.classList.toggle('tbl-ghost', on)
  }

  /** 拖到哪条缝：画一道落点线，返回缝的序号（行：表头下面的行之间；列：每列之间） */
  private dropAt(kind: 'row' | 'col', m: MouseEvent): number {
    const dom = this.view.dom
    const vis = this.wrap.getBoundingClientRect()
    if (!this.drop) {
      this.drop = document.createElement('div')
      this.drop.className = 'tbl-drop'
      this.view.dom.appendChild(this.drop)
    }
    const d = this.drop
    const tb = this.table.getBoundingClientRect()
    if (kind === 'row') {
      const rs = Array.from({ length: this.rows() }, (_, i) => this.cell(i, 0)!.parentElement!.getBoundingClientRect())
      let k = rs.findIndex((r) => m.clientY < r.top + r.height / 2)
      if (k < 0) k = rs.length
      const y = k < rs.length ? rs[k]!.top : rs[rs.length - 1]!.bottom
      // 屏幕上量的换成 .cm-editor 里的（中间栏放大时不被放大两次，doc-zoom.ts）
      const r = rectIn(dom, { left: vis.left, top: y, right: vis.left + Math.min(vis.width, tb.width), bottom: y })
      Object.assign(d.style, { left: r.left + 'px', width: r.width + 'px', top: r.top - 1 + 'px', height: '2px' })
      return k
    }
    const cs = Array.from({ length: this.cols }, (_, k) => this.cell(-1, k)!.getBoundingClientRect())
    let k = cs.findIndex((c) => m.clientX < c.left + c.width / 2)
    if (k < 0) k = cs.length
    const x = Math.max(vis.left, Math.min(vis.right, k < cs.length ? cs[k]!.left : cs[cs.length - 1]!.right))
    const r = rectIn(dom, { left: x, top: tb.top, right: x, bottom: tb.bottom })
    Object.assign(d.style, { left: r.left - 1 + 'px', width: '2px', top: r.top + 'px', height: r.height + 'px' })
    return k
  }

  /**
   * 点把手：选中这一行 / 这一列（照 Obsidian 1.5.2「点拖动把手就选中整行、整列」），菜单贴着把手弹出来；
   * 菜单开着时这一行 / 列再盖一层强调色，删之前看得清删的是哪一处。菜单关了选中留着：⌘C 复制、退格清空、菜单里删掉
   */
  private menu(kind: 'row' | 'col', at: number, grip: HTMLElement) {
    grip.classList.add('on')
    this.markHot(kind, at, true)
    const cell: Cell = kind === 'row' ? { row: at, col: 0, sel: true, span: 'row' } : { row: -1, col: at, sel: true, span: 'col' }
    this.go(cell)
    openTableMenu(grip, kind === 'row' ? tNow('行菜单') : tNow('列菜单'), this.menuItems(cell, [kind]), (id) => this.pick(id, cell, true), () => {
      grip.classList.remove('on')
      this.markHot(kind, at, false)
      if (!this.wrap.matches(':hover')) {
        this.hover = null
        this.placeGrips()
      }
      // Esc、点空白关的菜单：焦点还回选中的那一行 / 列（键盘接着能复制、清空）
      const a = document.activeElement
      if (this.cur?.span && (!a || a === document.body || a.closest('.blk-pop'))) this.cell(this.cur.row, this.cur.col)?.focus()
    })
  }

  /**
   * 表格菜单的几项，把手菜单和右键菜单同一份（task-84e7a）：kinds 有哪几样（行、列）列哪几样；
   * 加、挪、排序、对齐、删各成一组，同一组里行在前、列在后，组和组之间一道分隔线
   */
  menuItems(at: { row: number; col: number }, kinds: ('row' | 'col')[]): TableMenuItem[] {
    const rows = this.rows()
    const { row: r, col: k } = at
    const align = this.t.align[k] ?? null
    const g: Record<'add' | 'move' | 'sort' | 'align' | 'del', TableMenuItem[]> = { add: [], move: [], sort: [], align: [], del: [] }
    if (kinds.includes('row')) {
      // 表头上面加不了一行（Markdown 的第一行就是表头），也挪不了
      g.add.push({ id: 'row:above', label: tNow('在上方插入行'), icon: 'arrow-up', off: r < 0 }, { id: 'row:below', label: tNow('在下方插入行'), icon: 'arrow-down' })
      g.move.push({ id: 'row:up', label: tNow('上移行'), icon: 'chevron-up', off: r <= 0 }, { id: 'row:down', label: tNow('下移行'), icon: 'chevron-down', off: r < 0 || r >= rows - 1 })
      g.del.push({ id: 'row:del', label: tNow('删除行'), icon: 'trash', off: r < 0 && rows === 0 })
    }
    if (kinds.includes('col')) {
      g.add.push({ id: 'col:left', label: tNow('在左侧插入列'), icon: 'arrow-left' }, { id: 'col:right', label: tNow('在右侧插入列'), icon: 'arrow-right' })
      g.move.push({ id: 'col:mleft', label: tNow('左移列'), icon: 'chevron-left', off: k <= 0 }, { id: 'col:mright', label: tNow('右移列'), icon: 'chevron-right', off: k >= this.cols - 1 })
      // 和数据库表格列菜单的排序同一个叫法（升序 / 降序）
      g.sort.push({ id: 'col:asc', label: tNow('升序'), icon: 'triangle-up', off: rows < 2 }, { id: 'col:desc', label: tNow('降序'), icon: 'triangle-down', off: rows < 2 })
      g.align.push(
        { id: 'col:a-left', label: tNow('靠左'), icon: 'blank', on: align === null || align === 'left' },
        { id: 'col:a-center', label: tNow('居中'), icon: 'blank', on: align === 'center' },
        { id: 'col:a-right', label: tNow('靠右'), icon: 'blank', on: align === 'right' },
      )
      g.del.push({ id: 'col:del', label: tNow('删除列'), icon: 'trash', off: this.cols <= 1 })
    }
    const out: TableMenuItem[] = []
    for (const items of Object.values(g)) items.forEach((it, i) => out.push(i === 0 && out.length ? { ...it, sep: true } : it))
    return out
  }

  /**
   * 做菜单里的一项（id 见 menuItems）。at：菜单是哪一格的（把手菜单是选中的那一行第一格 / 那一列表头）；
   * grip：从把手菜单来的，挪、排序、对齐以后接着选中挪到的那一行 / 列；右键来的选中同一处的一格
   */
  pick(id: string, at: { row: number; col: number }, grip = false) {
    const { row, col } = at
    const rowSel = (r: number): Cell => (grip ? { row: r, col: 0, sel: true, span: 'row' } : { row: r, col, sel: true })
    const colSel = (k: number): Cell => (grip ? { row: -1, col: k, sel: true, span: 'col' } : { row, col: k, sel: true })
    switch (id) {
      // 新的一行、一列：进它第一格打字
      case 'row:above':
      case 'row:below': {
        const where = id === 'row:above' ? 'above' : 'below'
        return this.edit((doc, b) => insertTableRow(doc, b, row, where), { row: Math.max(0, where === 'above' ? row : row + 1), col: 0 })
      }
      case 'row:up':
      case 'row:down': {
        const to = id === 'row:up' ? row - 1 : row + 1
        return this.edit((doc, b) => moveTableRow(doc, b, row, to), rowSel(to), 'move.table')
      }
      // 删了以后选中同一处的一格（键盘接着能用，⌘Z 撤得回）
      case 'row:del':
        return this.edit((doc, b) => deleteTableRow(doc, b, row), { row: Math.max(-1, Math.min(row, this.rows() - 2)), col: 0, sel: true }, 'delete.table')
      case 'col:left':
      case 'col:right':
        return this.edit((doc, b) => insertTableCol(doc, b, col, id === 'col:left' ? 'left' : 'right'), { row: -1, col: id === 'col:left' ? col : col + 1 })
      case 'col:mleft':
      case 'col:mright': {
        const to = id === 'col:mleft' ? col - 1 : col + 1
        return this.edit((doc, b) => moveTableCol(doc, b, col, to), colSel(to), 'move.table')
      }
      case 'col:asc':
      case 'col:desc':
        return this.edit((doc, b) => sortTableRows(doc, b, col, id === 'col:asc' ? 'asc' : 'desc'), colSel(col), 'move.table')
      case 'col:del':
        return this.edit((doc, b) => deleteTableCol(doc, b, col), { row: -1, col: Math.max(0, Math.min(col, this.cols - 2)), sel: true }, 'delete.table')
    }
    if (!id.startsWith('col:a-')) return
    const align: TableAlign = id === 'col:a-center' ? 'center' : id === 'col:a-right' ? 'right' : null
    const now = this.t.align[col] ?? null
    // 「靠左」：本来写着 :--- 的留着，没写的不加（默认就是靠左）
    if (id === 'col:a-left' && (now === null || now === 'left')) return this.go(grip ? colSel(col) : { row, col, sel: true })
    this.edit((doc, b) => setTableAlign(doc, b, col, align), colSel(col))
  }

  /** 两列之间的缝：按住左右拖改宽窄（左右两列此消彼长，整张表还是那么宽），松手写进第二行 */
  private resizers() {
    this.wrap.addEventListener('mousemove', (e) => {
      if (this.dragging || (e.buttons & 1) !== 0) return
      const k = this.borderAt(e.clientX, e.clientY)
      this.wrap.classList.toggle('tbl-rz-hot', k >= 0)
      // 屏幕上量的换成表格那一层里的（中间栏放大时不被放大两次，doc-zoom.ts）
      this.wrap.style.setProperty('--rz-x', k >= 0 ? pointIn(this.wrap, this.cell(-1, k)!.getBoundingClientRect().right, 0).x + this.wrap.scrollLeft + 'px' : '0px')
    })
    this.wrap.addEventListener('mouseleave', () => !this.dragging && this.wrap.classList.remove('tbl-rz-hot'))
    this.wrap.addEventListener(
      'mousedown',
      (e) => {
        if (e.button !== 0) return
        const k = this.borderAt(e.clientX, e.clientY)
        if (k < 0) return
        e.preventDefault()
        e.stopPropagation()
        const px = Array.from({ length: this.cols }, (_, i) => toLocal(this.wrap, this.cell(-1, i)!.getBoundingClientRect().width))
        const pair = px[k]! + px[k + 1]!
        const x0 = e.clientX
        this.dragging = true
        this.wrap.classList.add('tbl-rz-on')
        // 拖列宽时把手收起来（列把手会停在旧位置上）
        this.hideNow()
        let cur = px.slice()
        dragEsc(e, {
          move: (m) => {
            const a = Math.max(MIN_COL, Math.min(pair - MIN_COL, px[k]! + toLocal(this.wrap, m.clientX - x0)))
            cur = px.slice()
            cur[k] = a
            cur[k + 1] = pair - a
            this.setColPx(cur)
            this.wrap.style.setProperty('--rz-x', cur.slice(0, k + 1).reduce((s, x) => s + x, 0) + 'px')
          },
          end: (how) => {
            this.dragging = false
            this.wrap.classList.remove('tbl-rz-on', 'tbl-rz-hot')
            const sum = cur.reduce((s, x) => s + x, 0)
            if (how !== 'up' || cur.every((x, i) => Math.abs(x - px[i]!) < 1)) {
              // 没拖开、拖丢了：照原来的宽
              if (this.widths) this.layout()
              else {
                this.table.querySelector('colgroup')?.remove()
                this.table.classList.remove('sized')
                this.table.style.width = ''
              }
              return
            }
            this.edit((doc, b) => setTableWidths(doc, b, cur.map((x) => x / sum)), this.cur, 'input.table')
          },
        })
      },
      true,
    )
  }

  /** 指着哪两列之间的缝（左边那一列的序号；最后一列右边、表外面给 -1） */
  private borderAt(x: number, y: number): number {
    const tb = this.table.getBoundingClientRect()
    if (y < tb.top || y > tb.bottom) return -1
    for (let k = 0; k < this.cols - 1; k++) {
      const r = this.cell(-1, k)!.getBoundingClientRect().right
      if (Math.abs(x - r) <= 4) return k
    }
    return -1
  }

  destroy() {
    clearTimeout(this.hideTimer)
    if (gripsOn === this) gripsOn = null
    this.rowGrip?.remove()
    this.colGrip?.remove()
    this.drop?.remove()
    this.addCol?.remove()
    this.addRow?.remove()
    this.nearHost?.removeEventListener('mousemove', this.onNear)
    this.nearHost?.removeEventListener('mouseleave', this.offNear)
    this.view.scrollDOM.removeEventListener('scroll', this.onScroll)
    if (this.input) {
      pendingCommit.delete(this.view)
      this.input.destroy()
    }
    this.unfade()
    this.ro.disconnect()
  }
}

/** 按住拖，Esc 取消（像按了 Esc 的拖块：当没拖过，end 收到 lost） */
function dragEsc(down: MouseEvent, h: { move(m: MouseEvent): void; end(how: 'up' | 'lost', e: MouseEvent | null): void }) {
  const esc = (k: KeyboardEvent) => {
    if (k.key !== 'Escape') return
    k.preventDefault()
    k.stopPropagation()
    window.removeEventListener('keydown', esc, true)
    stop()
    h.end('lost', null)
  }
  window.addEventListener('keydown', esc, true)
  const stop = trackDrag(down, {
    move: h.move,
    end: (how, e) => {
      window.removeEventListener('keydown', esc, true)
      h.end(how, e)
    },
  })
}

/** 点在格子里哪个字后面：换回原文第几个字（粗体、链接里的字照点的地方，公式、带别名的双链整颗算）；认不出来放末尾 */
function caretAt(el: HTMLElement, e: MouseEvent): number | undefined {
  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY)
  if (!r || !el.contains(r.startContainer)) return undefined
  // 点在格子空白处（字下面）：caretRangeFromPoint 给的是格子和第几个孩子
  let n: Node | null = r.startContainer.nodeType === Node.TEXT_NODE ? r.startContainer : (r.startContainer.childNodes[r.startOffset] ?? null)
  if (!n) return undefined
  for (; n && n !== el; n = n.parentNode) {
    const at = rawAt.get(n)
    if (!at) continue
    if (at.exact && n === r.startContainer) return at.from + Math.min(r.startOffset, at.to - at.from)
    if (at.exact) return at.from
    const b = (n as Element).getBoundingClientRect()
    return e.clientX < b.left + b.width / 2 ? at.from : at.to
  }
  return undefined
}

/** 出表：第一行往上回到上面的正文，最后一行往下回到下面的（和数据库表格同一个走法，task-cle3x） */
function leaveTable(view: EditorView, b: { from: number; to: number }, dir: 'up' | 'down') {
  view.focus()
  view.dispatch({ selection: EditorSelection.single(b.from, b.to) })
  // 选中整块再收到头 / 尾：block-flow 的 gapFilter 照「选中的卡片按方向键收起」走到上一块末尾 / 下一块开头
  view.dispatch({ selection: EditorSelection.cursor(dir === 'up' ? b.from : b.to), userEvent: 'select', scrollIntoView: true })
}

/** 清空这几格（[行, 列]，行 -1 是表头）：一格一格写空，只动这几格 */
function clearCells(doc: string, b: MdBlock, cells: [number, number][]): string {
  let out = doc
  for (const [r, k] of cells) {
    const bb = tableAt(out, b.from) ?? b
    const t = parseTable(out, bb)
    // 本来就空的格子不碰（「||」不改写成「|  |」）
    if ((r < 0 ? t.head[k] : t.rows[r]?.[k])?.text) out = setTableCell(out, bb, r, k, '')
  }
  return out
}

/** 整篇换成 next 时只改有差别的那一段（一次 ⌘Z 撤回，光标、外部合并都按最小改动走） */
function minimalChange(a: string, b: string): { from: number; to: number; insert: string }[] {
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let ea = a.length
  let eb = b.length
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) ea--, eb--
  return [{ from: s, to: ea, insert: b.slice(s, eb) }]
}

// ---------- 从正文进表 ----------

/** 选区正好是一整张表（从正文按 ↑↓ 走到表上，整块选中） */
function selectedTable(state: EditorState): MdBlock | null {
  const s = state.selection.main
  if (s.empty || state.selection.ranges.length > 1) return null
  return findBlocks(state.doc.toString()).find((b) => b.kind === 'table' && b.from === s.from && b.to === s.to) ?? null
}

/** 整表选中是从哪边过来的：上面按 ↓ 过来再按 ↓ 进表头第一格；下面按 ↑ 过来再按 ↑ 进最后一行第一格 */
const arrive = StateEffect.define<'above' | 'below' | null>()
const arrived = StateField.define<'above' | 'below' | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(arrive)) return e.value
    if (!tr.selection) return tr.docChanged ? null : v
    const b = selectedTable(tr.state)
    if (!b) return null
    const was = tr.startState.selection.main
    if (was.from === b.from && was.to === b.to) return v
    if (tr.isUserEvent('select.pointer')) return null
    return was.head <= b.from ? 'above' : was.head >= b.to ? 'below' : null
  },
})

function enterTable(view: EditorView, last: boolean): boolean {
  const b = selectedTable(view.state)
  if (!b || view.state.readOnly) return false
  const rows = parseTable(view.state.doc.toString(), b).rows.length
  view.dispatch({ selection: EditorSelection.cursor(b.from), effects: [arrive.of(null), editCell.of({ table: b.from, row: last ? rows - 1 : -1, col: 0, sel: true })] })
  return true
}

const enterKeys = Prec.highest(
  keymap.of([
    { key: 'Enter', run: (v) => enterTable(v, false) },
    { key: 'ArrowDown', run: (v) => v.state.field(arrived) === 'above' && enterTable(v, false) },
    { key: 'ArrowUp', run: (v) => v.state.field(arrived) === 'below' && enterTable(v, true) },
  ]),
)

export const tableNav = [arrived, enterKeys]

// ---------- 粘贴：制表符隔开的几行几格（Numbers、Excel、Google 表格复制的）贴进正文成一张表 ----------

/** 像表格软件复制来的：至少两行、每行都有制表符 */
export function looksLikeGrid(text: string): boolean {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  return lines.length >= 2 && lines.every((l) => l.includes('\t'))
}

export const pasteGrid = EditorView.domEventHandlers({
  paste(e, view) {
    const dt = e.clipboardData
    if (!dt || view.state.readOnly || dt.files.length) return false
    // 带 HTML 表格的（网页、Excel）归 paste-html 转
    if (/<table[\s>]/i.test(dt.getData('text/html'))) return false
    const text = dt.getData('text/plain')
    if (!looksLikeGrid(text)) return false
    const sel = view.state.selection.main
    const line = view.state.doc.lineAt(sel.from)
    const end = view.state.doc.lineAt(sel.to)
    const pre = view.state.sliceDoc(line.from, sel.from).trim() ? '\n\n' : line.from > 0 && view.state.doc.lineAt(line.from - 1).text.trim() ? '\n' : ''
    // 后面紧跟着一行字：空一行隔开，不然那一行被认成表格的一行
    const post = view.state.sliceDoc(sel.to, end.to).trim() ? '\n\n' : end.to < view.state.doc.length && view.state.doc.lineAt(end.to + 1).text.trim() ? '\n' : ''
    const md = gridToTable(parseGridText(text))
    e.preventDefault()
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: pre + md + post }, selection: { anchor: sel.from + pre.length + md.length }, userEvent: 'input.paste', scrollIntoView: true })
    return true
  },
})
