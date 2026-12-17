/**
 * 文档里 AI 写的那一块（`> [!ai]` 提示块：视频框一块问的讲解、AI 回答插进文档的、AI 命令写的）上开旁支
 * （task-4edsc，用户选的方向 A「就地展开」，原型 proto.html#dir=a 的「文档里的 AI 讲解」）：
 * - 讲解里拖选一句：离选中高亮的下沿 8 同一个小框（AskBoxView）「引用 ⌘↵ · 问这句 ↵」；自己写的字不出（照旧右键、⌘J 问 AI）；
 * - 「问这句」：那句所在的那一段下面长出旁支（块部件，createRoot 画 SideInline），右栏 AI 的输入框不缩（旁支在中间）；
 * - 问答写进这篇：挂在这块讲解下面 `> [!side] 问题` + `> > 那一句` + 回答（@cn/format 的 doc-side.ts，和读 PDF 笔记一个写法），
 *   答好了一次写进去（不进撤销，软件写的）；文档里那几行藏起来，只在那句后面露小标（一句一个，数字是这一句几条），点小标开 / 收；
 * - 讲解块没有会话可分叉：第一问开新会话、那段讲解放在前面（ai:side 带 fresh），接着问接着旁支自己的会话（主进程记在这篇的对话文件里）。
 * 只加装饰、藏起来的行原样留着，打开再保存文件不变。
 *
 * 笔记里记下的 AI 回答（task-63npl，存法 1「原文加链接」）：块头带「回到 AI 对话」链接、那段对话在这台 Mac 上的，
 * 这块回答上的旁支就是右栏那段对话里的旁支（ai-chats.ts）：文件里写着的（回答末尾那一行链接认出是哪一条）和对话里有、
 * 没写进文件的（「旁支不记」开着时问的）一起画小标、就地展开；接着问、新开一条都问进那段对话的同一条旁支（side/chat-side.ts，
 * 和右栏同一套），右栏跟着变；「旁支」开着时答完记进这篇，挂在这块下面。画的时候文件里有的那几轮照文件画，没有的从对话补。
 */
import type { Mention } from '@cn/ai-chat/mentions'
import { aiBodyAt, type DocAiBlock, docAiBlocks, isSummaryHead, locateQuote, mdPlain, parseChatLink, quoteOfRange, rawQuoteOf, sideInsert, sideRemove } from '@cn/format'
import { EditorState, Prec, type Range, StateEffect, StateField, Transaction } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, type PluginValue, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { type ReactNode, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Root } from 'react-dom/client'
import { guardedRoot } from '../crash/root'
import type { AiPick, EngineInfo } from '@cn/ai-engines/shared'
import { convPick, ENGINE_LABEL, hasEffort } from '@cn/ai-engines/shared'
import { chatSideSteer, chatSideWays, steerCan } from '../ai-steer'
import { sideMids, sideNext, sideSteer, sideTurnEnd, sideTurnStart, sideWays, useSideSteer } from './side-steer'
import { titleOf } from '../../shared/layout'
import type { Material } from '../../shared/materials'
import { useConvPick } from '@cn/ai-chat/composer'
import { app } from '../ctx/actions'
import { editorHost } from '../editor-host'
import { calloutFolded } from '../fold-block'
import { type Hidden, hiddenOk, hiddenSyntax } from '../hidden-syntax'
import { badgeEl, closeRun, flashMark, groupMark } from '@cn/ai-chat/side/marks'
import { AskBoxView, highlightBottom, highlightTop } from '@cn/ai-chat/side/AskBox'
import { ASK_THIS, sideAsks, sideName } from './name'
import { askSide, blockAgain, nameOf, setName, type SideTarget, sideIndex, writeOnDisk } from './side-core'
import { SideInline, type SideMsgView } from '@cn/ai-chat/side/SideInline'
import { SideCard } from '@cn/ai-chat/side/SideCard'
import { useT } from '../i18n'
import { t as tNow } from '../../shared/i18n'
import { ipcOn } from '../crash/ipc'
import * as C from '../ai-chats'
import { placeOfKey } from '../ai-place'
import { askChatSide } from './chat-side'
import { noteName, type NoteKind } from '../../shared/ai-note'
import { noteSwitchNow, useNoteSwitch } from '../ai-note-switch'

/**
 * 开着的那一条：哪一块讲解（头一行行首，跟着改动挪）、第几条（等于已有的条数是刚开、还没写进去的那条）、那一句；
 * chat：对话里的哪条旁支（笔记里记下的 AI 回答，按它认第几条：写进文件、别的旁支写进来时位置会变）
 */
interface Open {
  head: number
  side: number
  quote: string
  chat?: string
}

/** 链回的那段对话在这台 Mac 上的样子（只留要画的：旁支、有哪几条回答、读进来没有） */
interface ChatSnap {
  sides: C.Side[]
  msgs: number[]
  loaded: boolean
}

/** 一块回答上的一条旁支：文件里第几条（file）、对话里哪一条（chat），两样都有是同一条 */
interface Item {
  quote: string
  file?: number
  chat?: C.Side
}

/** 块头「回到 AI 对话」链到的那段对话、那条回答（只认按地方存的那几种，placeOfKey） */
function linkOf(state: EditorState, b: DocAiBlock): { key: string; msg: number } | null {
  const head = state.doc.line(b.head + 1).text
  for (const m of head.matchAll(/\]\((canvas-notes:\/\/chat\?[^)\s]+)\)/g)) {
    const c = parseChatLink(m[1]!)
    if (c && placeOfKey(c.key)) return { key: c.key, msg: c.msg }
  }
  return null
}

/** 这块回答上的旁支：文件里的按文件的先后（链接对得上的连着对话里那条），再接对话里有、文件里没有的 */
function itemsOf(state: EditorState, b: DocAiBlock, chat: Record<string, ChatSnap>): Item[] {
  const link = linkOf(state, b)
  const sides = link ? (chat[link.key]?.sides ?? []).filter((s) => s.msg === link.msg && s.msgs.length) : []
  const used = new Set<string>()
  const out: Item[] = b.sides.map((s, i) => {
    const c = sides.find((x) => !used.has(x.id) && s.turns.some((t) => t.ref && t.ref.key === link!.key && x.msgs.some((m) => m.id === t.ref!.msg)))
    if (c) used.add(c.id)
    return { quote: s.quote, file: i, ...(c ? { chat: c } : {}) }
  })
  if (!sides.length) return out
  const text = state.doc.toString()
  for (const c of sides) if (!used.has(c.id)) out.push({ quote: rawQuoteOf(text, b, c.quote) ?? c.quote, chat: c })
  return out
}

/** 开着的那条是第几条：对话里那条按编号认，不然按第几条 */
function idxOf(items: Item[], open: Open): number {
  if (open.chat) {
    const i = items.findIndex((x) => x.chat?.id === open.chat)
    if (i >= 0) return i
  }
  return open.side
}

/** 这块回答能不能问进对话：块头链回的那段对话在这台 Mac 上、有那条回答 */
function chatOk(state: EditorState, b: DocAiBlock, chat: Record<string, ChatSnap>): { key: string; msg: number } | null {
  const link = linkOf(state, b)
  return link && chat[link.key]?.msgs.includes(link.msg) ? link : null
}

/** 那段对话「旁支」那颗开关按「在看什么」记：文档的对话是看文档，别的是什么都没开（同 AiPanel 的 noteKind） */
const kindOf = (key: string): NoteKind => (key.startsWith('file:') ? 'doc' : 'none')

/** 问出去、还没写进文档的那一问：答着、或者没答出来（出错的留着，再问一次换掉它） */
interface Pend {
  id: number
  head: number
  side: number
  quote: string
  q: string
  mats?: Material[]
  a: string
  running: boolean
  error?: string
  /** 接着问的是哪一条（那一句 + 它的第一问，写的时候按它找，不按第几条）；新开的一条是 null */
  target: SideTarget
}

interface State {
  blocks: DocAiBlock[]
  open: Open | null
  pend: Pend[]
  /** 刚收起的那一句（那句闪一下） */
  flash: { key: string; seq: number } | null
  /** 块头链回的那几段对话（key → 这台 Mac 上的样子），ChatWatch 跟着对话变 */
  chat: Record<string, ChatSnap>
  /** 变一次加一：块部件按它重画 */
  ver: number
}

const setOpen = StateEffect.define<Open | null>()
const pendAdd = StateEffect.define<Pend>()
const pendText = StateEffect.define<{ id: number; delta: string }>()
/** 答完了：drop 是已经写进文档了；没写进去的（出错）留着、写上原因 */
const pendEnd = StateEffect.define<{ id: number; drop: boolean; error?: string }>()
/**
 * 新开的一条写进去了：它原来排在第 slot 条（还没写进去的几条排在已有的后面），写进去成了第 at 条（已有的最后面）；
 * 排在它前面、还没写进去的那几条往后挪一个，开着的那条跟着
 */
const pendWrote = StateEffect.define<{ head: number; slot: number; at: number }>()
/** 链回的那几段对话变了（读进来了、问了一句、出字了） */
const chatSet = StateEffect.define<Record<string, ChatSnap>>()

let flashSeq = 0

const lineFrom = (state: EditorState, n: number) => state.doc.line(n + 1).from
const lineTo = (state: EditorState, n: number) => state.doc.line(n + 1).to

/** 这一句的编号（这块讲解头一行的位置 + 这一句里最早开的那条）：小标、虚线上的 data-side */
const keyOf = (head: number, first: number) => `d${head}-${first}`

/** 一块讲解里同一句开的几条并成一组（按开的先后）；开着的那条刚开、还没写进去时也算进它那一句 */
function groupsOf(state: EditorState, b: DocAiBlock, open: Open | null, items: Item[]): { key: string; quote: string; idx: number[] }[] {
  const head = lineFrom(state, b.head)
  const out: { key: string; quote: string; idx: number[] }[] = []
  const add = (quote: string, i: number) => {
    const g = out.find((x) => x.quote === quote)
    if (g) g.idx.push(i)
    else out.push({ key: keyOf(head, i), quote, idx: [i] })
  }
  items.forEach((s, i) => add(s.quote, i))
  if (open && open.head === head) {
    const i = idxOf(items, open)
    if (i >= items.length) add(open.quote, i)
  }
  return out
}

const field = StateField.define<State>({
  create: (s) => ({ blocks: docAiBlocks(s.doc.toString()), open: null, pend: [], flash: null, chat: {}, ver: 0 }),
  update(v, tr) {
    let next = v
    if (tr.docChanged) {
      const map = (p: number) => tr.changes.mapPos(p, -1)
      next = {
        ...next,
        blocks: docAiBlocks(tr.state.doc.toString()),
        open: next.open ? { ...next.open, head: map(next.open.head) } : null,
        pend: next.pend.map((p) => ({ ...p, head: map(p.head) })),
      }
      // 开着的那块讲解被删了：收起
      if (next.open && !next.blocks.some((b) => lineFrom(tr.state, b.head) === next.open!.head)) next = { ...next, open: null }
    }
    for (const e of tr.effects) {
      if (e.is(setOpen)) {
        const was = next.open
        let flash = next.flash
        if (!e.value && was) {
          const b = next.blocks.find((x) => lineFrom(tr.state, x.head) === was.head)
          const g = b && groupsOf(tr.state, b, null, itemsOf(tr.state, b, next.chat)).find((x) => x.quote === was.quote)
          if (g) flash = { key: g.key, seq: ++flashSeq }
        }
        next = { ...next, open: e.value, flash }
      } else if (e.is(chatSet)) next = { ...next, chat: e.value }
      else if (e.is(pendAdd)) next = { ...next, pend: [...next.pend.filter((p) => !(p.head === e.value.head && p.side === e.value.side && !p.running)), e.value] }
      else if (e.is(pendText)) next = { ...next, pend: next.pend.map((p) => (p.id === e.value.id ? { ...p, a: p.a + e.value.delta } : p)) }
      else if (e.is(pendEnd)) next = { ...next, pend: e.value.drop ? next.pend.filter((p) => p.id !== e.value.id) : next.pend.map((p) => (p.id === e.value.id ? { ...p, running: false, error: e.value.error ?? tNow('无回答') } : p)) }
      else if (e.is(pendWrote)) {
        const { head, slot, at } = e.value
        const move = (i: number) => (i === slot ? at : i >= at && i < slot ? i + 1 : i)
        next = {
          ...next,
          pend: next.pend.map((p) => (p.head === head ? { ...p, side: move(p.side) } : p)),
          open: next.open && next.open.head === head ? { ...next.open, side: move(next.open.side) } : next.open,
        }
      }
    }
    return next === v ? v : { ...next, ver: v.ver + 1 }
  },
})

// ---------------------------------------------------------------- 画：虚线、小标、藏起来的旁支、开着的那一块

class BadgeWidget extends WidgetType {
  constructor(
    readonly key: string,
    readonly n: number,
    readonly cur: boolean,
  ) {
    super()
  }
  eq(o: BadgeWidget) {
    return o.key === this.key && o.n === this.n && o.cur === this.cur
  }
  toDOM(view: EditorView) {
    const b = badgeEl(groupMark({ key: this.key, quote: '', sides: Array.from({ length: this.n }, (_, i) => ({ id: String(i) })) }, null))
    if (this.cur) b.classList.add('cur')
    b.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      toggle(view, this.key)
    })
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      toggle(view, this.key)
    })
    return b
  }
  ignoreEvent() {
    return true
  }
}

/**
 * 点小标：这一句开着的那条收起；没开着就就地打开这一句最后开的那条（照右栏那样，能接着问，那一条的卡片这时不再另画一遍）；
 * 写进笔记、折起来了的那条一起展开（task-f4tbd）
 */
function toggle(view: EditorView, key: string) {
  const st = view.state.field(field)
  for (const b of st.blocks) {
    const items = itemsOf(view.state, b, st.chat)
    const g = groupsOf(view.state, b, st.open, items).find((x) => x.key === key)
    if (!g) continue
    const head = lineFrom(view.state, b.head)
    // 写进笔记、折起来了的那条先展开（关上能接着问的那一块以后照样是展开的）
    for (const i of g.idx) {
      const f = items[i]?.file
      if (f !== undefined && b.sides[f]) setFold(view, cardId(head, b.sides[f]!), false)
    }
    if (st.open && st.open.head === head && g.idx.includes(idxOf(items, st.open))) return close(view)
    wantFocus = true
    view.dispatch({ effects: setOpen.of(openAt(items, head, g.idx[g.idx.length - 1]!, g.quote)) })
    return
  }
}

/** 打开第 i 条：对话里的那条带上它的编号（之后按编号认） */
function openAt(items: Item[], head: number, i: number, quote: string): Open {
  const c = items[i]?.chat
  return { head, side: i, quote: items[i]?.quote ?? quote, ...(c ? { chat: c.id } : {}) }
}

/** 收起：那句闪一下；焦点在旁支里的回到正文 */
function close(view: EditorView) {
  const inSide = !!(document.activeElement as HTMLElement | null)?.closest?.('.cm-side-host')
  view.dispatch({ effects: setOpen.of(null) })
  if (inSide) view.focus()
}

/** 写进笔记的一条旁支的身份（同一篇里认它；那一句 + 第一问，不按行号，前面加了字照样认得） */
const cardId = (head: number, s: DocAiBlock['sides'][number]) => `${head}\u0000${s.quote}\u0000${s.turns[0]?.q ?? ''}`
/** 哪几条折起来了：这台 Mac 上按「那篇 + 那一句 + 第一问」记，不写进文件 */
const FOLD_KEY = 'cn.sideFold'
function foldsNow(): Record<string, true> {
  try {
    const v = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '{}') as unknown
    return v && typeof v === 'object' ? (v as Record<string, true>) : {}
  } catch {
    return {}
  }
}
const foldKeyOf = (path: string, id: string) => `${path}\u0000${id.slice(id.indexOf('\u0000') + 1)}`
const foldKey = (view: EditorView, id: string) => foldKeyOf(view.state.facet(editorHost).path() ?? '', id)
const isFolded = (view: EditorView, id: string) => !!foldsNow()[foldKey(view, id)]
const refold = StateEffect.define<null>()
function setFold(view: EditorView, id: string, folded: boolean) {
  const all = foldsNow()
  const k = foldKey(view, id)
  if (!!all[k] === folded) return
  if (folded) all[k] = true
  else delete all[k]
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify(all))
  } catch {
    // 记不住：这次照样折，下次打开是展开的
  }
  view.dispatch({ effects: refold.of(null) })
}

/**
 * 回答下面写进笔记的那几条旁支：照右栏的样子画（SideCard，和 SideInline 同一套样式），默认展开、⌄ 折成一行；
 * 文件里那几行照旧藏着（hiddenSyntax 看守，光标、打的字进不去），只是不再画成空的（task-f4tbd，用户定「笔记里旁支照右栏样子」）
 */
class CardsWidget extends WidgetType {
  constructor(
    readonly head: number,
    readonly sides: DocAiBlock['sides'],
    /** 右栏那样就地开着、能接着问的那一条（第几条）：这里不再画一遍 */
    readonly skip: number,
    readonly sig: string,
  ) {
    super()
  }
  eq(o: CardsWidget) {
    return o.sig === this.sig
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div')
    el.className = 'cm-side-cards'
    this.mount(el, view)
    return el
  }
  updateDOM(dom: HTMLElement, view: EditorView) {
    this.mount(dom, view)
    return true
  }
  private mount(el: HTMLElement, view: EditorView) {
    const root = ((el as HTMLElement & { _root?: Root })._root ??= guardedRoot(el, 'doc-side-cards'))
    const path = view.state.facet(editorHost).path() ?? ''
    flushSync(() =>
      root.render(
        <>
          {this.sides.map((s, k) => {
            if (k === this.skip) return null
            const id = cardId(this.head, s)
            return (
              <SideCard
                key={id}
                id={id}
                name={s.turns[0]?.q ?? ''}
                turns={s.turns.map((t) => ({ q: t.q, a: t.a }))}
                folded={isFolded(view, id)}
                onFold={(f) => setFold(view, id, f)}
                onAsk={() => openCard(view, this.head, k)}
                conv={`note:${path}`}
              />
            )
          })}
        </>,
      ),
    )
  }
  destroy(dom: HTMLElement) {
    const root = (dom as HTMLElement & { _root?: Root })._root
    if (root) queueMicrotask(() => root.unmount())
  }
  ignoreEvent() {
    return true
  }
  get estimatedHeight() {
    return 160 * this.sides.length
  }
}

/** 「继续提问」：这条旁支照右栏那样就地开出能接着问的那一块 */
function openCard(view: EditorView, head: number, k: number) {
  const st = view.state.field(field)
  const b = st.blocks.find((x) => lineFrom(view.state, x.head) === head)
  if (!b) return
  const items = itemsOf(view.state, b, st.chat)
  const i = items.findIndex((x) => x.file === k)
  if (i < 0) return
  wantFocus = true
  view.dispatch({ effects: setOpen.of(openAt(items, head, i, b.sides[k]!.quote)) })
}

/** 打开、切过来的那一下光标进旁支的输入框 */
let wantFocus = false

class HostWidget extends WidgetType {
  constructor(
    readonly ver: number,
    /** 在讲解的最后一段后面：这一块接着画提示块的底和下圆角 */
    readonly last: boolean,
  ) {
    super()
  }
  eq(o: HostWidget) {
    return o.ver === this.ver && o.last === this.last
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div')
    el.className = 'cm-side-host' + (this.last ? ' last' : '')
    this.mount(el, view)
    return el
  }
  updateDOM(dom: HTMLElement, view: EditorView) {
    dom.className = 'cm-side-host' + (this.last ? ' last' : '')
    this.mount(dom, view)
    return true
  }
  private mount(el: HTMLElement, view: EditorView) {
    const root = ((el as HTMLElement & { _root?: Root })._root ??= guardedRoot(el, 'doc-side'))
    flushSync(() => root.render(<DocSide view={view} />))
  }
  destroy(dom: HTMLElement) {
    const root = (dom as HTMLElement & { _root?: Root })._root
    if (root) queueMicrotask(() => root.unmount())
  }
  ignoreEvent() {
    return true
  }
  get estimatedHeight() {
    return 260
  }
}

function build(state: EditorState): { deco: DecorationSet; hidden: Hidden[] } {
  const st = state.field(field)
  const out: Range<Decoration>[] = []
  const hidden: Hidden[] = []
  const text = state.doc.toString()
  const len = state.doc.length
  for (const b of st.blocks) {
    const head = lineFrom(state, b.head)
    const open = st.open && st.open.head === head ? st.open : null
    const folded = calloutFolded(state, head)
    const items = itemsOf(state, b, st.chat)
    const oi = open ? idxOf(items, open) : -1
    for (const g of groupsOf(state, b, open, items)) {
      const at = locateQuote(text, b, g.quote)
      if (!at || folded) continue
      const cur = !!open && g.idx.includes(oi)
      // 紧跟着的收尾标点算进那一句（小标跟在「。」后面，同回答里）
      const ln = state.doc.lineAt(at.to)
      const to = ln.from + closeRun(ln.text, at.to - ln.from)
      out.push(Decoration.mark({ class: 'asked' + (cur ? ' on' : ''), attributes: { 'data-side': g.key } }).range(at.from, to))
      out.push(Decoration.widget({ widget: new BadgeWidget(g.key, g.idx.length, cur), side: 1 }).range(to))
    }
    // 挂着的旁支那几行（从讲解后面那个空行到最后一块）藏起来；光标、打的字进不去，整块讲解连着选中删才跟着删
    if (b.tail) {
      const from = lineFrom(state, b.tail.from)
      const to = lineTo(state, b.tail.to)
      const skip = open ? (items[oi]?.file ?? -1) : -1
      const fz = foldsNow()
      const path = state.facet(editorHost).path() ?? ''
      const sig = `${head}|${skip}|${JSON.stringify(b.sides.map((x) => [x.quote, x.turns, !!fz[foldKeyOf(path, cardId(head, x))]]))}`
      out.push((folded ? Decoration.replace({ block: true }) : Decoration.replace({ block: true, widget: new CardsWidget(head, b.sides, skip, sig) })).range(from, to))
      const z = to < len ? to + 1 : to
      hidden.push({ from: from - 1, to: z, fromOk: true, toOk: true, side: 'near', unit: { from: head, to }, ...(z < len ? {} : { pad: '\n\n' }) })
    }
    // 开着的那一条：那句所在的那一段的最后一行后面（讲解收着时不画，收起来）
    if (open && !folded) {
      const at = locateQuote(text, b, open.quote)
      const line = at ? state.doc.lineAt(at.to).number - 1 : b.end
      const para = b.paras.find((p) => line >= p.from && line <= p.to) ?? b.paras[b.paras.length - 1]
      const end = para ? para.to : b.end
      out.push(Decoration.widget({ widget: new HostWidget(st.ver, end === b.end), block: true, side: 1 }).range(lineTo(state, end)))
    }
  }
  return { deco: Decoration.set(out, true), hidden }
}

const decoField = StateField.define<{ deco: DecorationSet; hidden: Hidden[] }>({
  create: build,
  update: (v, tr) => (tr.docChanged || tr.effects.length ? build(tr.state) : v),
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.deco),
    EditorView.atomicRanges.of((view) => {
      const set = view.state.field(f).deco
      const blocks: Range<Decoration>[] = []
      set.between(0, view.state.doc.length, (from, to, d) => {
        if (d.spec.block && !d.spec.widget) blocks.push(d.range(from, to))
      })
      return Decoration.set(blocks)
    }),
    hiddenSyntax.of((state) => state.field(f).hidden),
  ],
})

// ---------------------------------------------------------------- 开着的那一块（React）

/** 这块讲解的那几行问答（问的原话、回答原文），没写进去的那一问接在后面 */
function msgsOf(b: DocAiBlock | undefined, side: number, pend: Pend[], head: number): SideMsgView[] {
  const out: SideMsgView[] = []
  let id = 1
  for (const t of b?.sides[side]?.turns ?? []) {
    out.push({ id: id++, role: 'user', text: t.q })
    out.push({ id: id++, role: 'ai', text: t.a })
  }
  for (const p of pend.filter((x) => x.head === head && x.side === side)) {
    out.push({ id: id++, role: 'user', text: p.q, ...(p.mats?.length ? { mats: p.mats } : {}) })
    out.push({ id: id++, role: 'ai', text: p.a, ...(p.error ? { error: p.error } : {}), ...(sideMids(p.id) ? { mids: sideMids(p.id)! } : {}) })
  }
  return out
}

/**
 * 对话里那条旁支的问答（和右栏画的同一份，答着的边答边出字）；文件里写着的那几轮照文件画（在笔记里改过的字照样看得到），
 * 链接认出是哪一轮
 */
function chatMsgsOf(b: DocAiBlock, item: Item): SideMsgView[] {
  const turns = item.file !== undefined ? (b.sides[item.file]?.turns ?? []) : []
  const byRef = new Map(turns.flatMap((t) => (t.ref ? [[t.ref.msg, t] as const] : [])))
  const msgs = item.chat?.msgs ?? []
  return msgs.map((m, i) => {
    const own = m.role === 'ai' ? byRef.get(m.id) : msgs[i + 1]?.role === 'ai' ? byRef.get(msgs[i + 1]!.id) : undefined
    const text = own ? (m.role === 'ai' ? own.a : own.q) : (m.text ?? '')
    return { id: m.id, role: m.role, text, ...(m.error ? { error: m.error } : {}), ...(m.mats ? { mats: m.mats } : {}), ...(m.engine ? { engine: m.engine } : {}), ...(m.steps ? { steps: m.steps } : {}), ...(m.mids ? { mids: m.mids } : {}) }
  })
}

/** 一条的名字：对话里的照对话（右栏改的名字），文件里的照这台 Mac 上记的 */
function itemName(path: string, b: DocAiBlock, item: Item | undefined, quote: string, pend: Pend[], head: number, side: number): string {
  if (item?.chat) return sideName({ name: item.chat.name, quote: item.chat.quote, msgs: item.chat.msgs.map((m) => ({ role: m.role, text: m.text ?? '' })) })
  const first = b.sides[side]?.turns[0]?.q ?? pend.find((p) => p.head === head && p.side === side)?.q
  return sideName({ name: nameOf(path, quote, first), quote, msgs: msgsOf(b, side, pend, head) })
}

function DocSide({ view }: { view: EditorView }): ReactNode {
  const t = useT()
  const st = view.state.field(field)
  const open = st.open
  const path = view.state.facet(editorHost).path()
  const b0 = open ? st.blocks.find((x) => lineFrom(view.state, x.head) === open.head) : undefined
  // 笔记里记下的 AI 回答：问进块头链回的那段对话（模型、effort、「旁支」开关都跟那段对话）
  const link = b0 ? chatOk(view.state, b0, st.chat) : null
  const place = link ? link.key : `file:${path}`
  const sw = useNoteSwitch(kindOf(link?.key ?? ''))
  // 改了名字重画一次（名字不在编辑器的状态里）
  const [, setNamed] = useState(0)
  // 模型、effort 跟这篇的 AI 对话（谁来答不放，跟「AI 对话」那一行）
  const [own, setOwn] = useState<AiPick | null>(null)
  useEffect(() => {
    let live = true
    void window.cn.aiChatPick(place).then((p) => live && setOwn(p))
    return () => {
      live = false
    }
  }, [place])
  const cp = useConvPick<AiPick, EngineInfo>(own, (p) => {
    setOwn(p)
    if (link) C.setPick(link.key, p)
    else void window.cn.aiChatSetPick(place, p)
  }, (t) => app().notice(t))
  // 写在文件里的那种旁支插进去的、排着的变了：重画（task-irkps 第二轮）
  useSideSteer()
  if (!open || !b0) return null
  const b = b0
  const items = itemsOf(view.state, b, st.chat)
  const oi = idxOf(items, open)
  const item = items[oi]
  // 问进对话：对话里那条，或块头链回的对话在这台 Mac 上、新开的这一条；文件里有、对话里没有的（别处记的、对话删了）照文档讲解块那套
  const toChat = !!item?.chat || (!item && !!link)
  const groups = groupsOf(view.state, b, open, items)
  const g = groups.find((x) => x.idx.includes(oi))
  const nameAt = (i: number) => itemName(path, b, items[i], items[i]?.quote ?? open.quote, st.pend, open.head, i)
  const msgs = item?.chat ? chatMsgsOf(b, item) : msgsOf(b, oi, st.pend, open.head)
  const chatRun = item?.chat ? C.sideRunning(item.chat.id) : undefined
  /** 写在文件里的那种：在答的那一问的编号（立即发送交给它） */
  const docRun = item?.chat ? undefined : st.pend.find((p) => p.head === open.head && p.side === oi && p.running)?.id
  const running = item?.chat ? chatRun !== undefined : docRun !== undefined
  // 在答时的两种发法（task-irkps 第二轮，和右栏 AI 对话的旁支同一套）：问进那段对话的走 ai-chats，写在文件里的记在 side-steer
  const can = steerCan(cp.pick.engine, ENGINE_LABEL[cp.pick.engine])
  const dkey = docKey(path, open.head, oi)
  const all = st.blocks.flatMap((x) => {
    const h = lineFrom(view.state, x.head)
    return itemsOf(view.state, x, st.chat).map((s, i) => {
      const asks = s.chat ? s.chat.msgs.filter((m) => m.role === 'user').length : sideAsks({ msgs: (x.sides[s.file!]?.turns ?? []).map(() => ({ role: 'user' })) })
      return { id: `${h}:${i}`, name: itemName(path, x, s, s.quote, st.pend, h, i), right: t('{n} 问', { n: asks }) }
    })
  })
  const current = `${open.head}:${oi}`
  const record = toChat
    ? sw.side
      ? { icon: 'note', text: t('回答后记录到《{name}》', { name: noteName(titleOf(path), 18) }) }
      : { icon: 'comment-discussion', text: t('不记入笔记，随此对话保存') }
    : { icon: 'file', text: isSummaryHead(view.state.doc.line(b.head + 1).text) ? t('写在这篇文档里，挂在这段总结下面') : t('写在这篇文档里，挂在这段讲解下面') }
  return (
    <SideInline
      side={{ id: current, quote: open.quote, name: nameAt(oi), msgs }}
      group={(g?.idx ?? [oi]).map((i) => ({ id: `${open.head}:${i}`, name: nameAt(i) }))}
      running={running}
      record={record}
      {...(link ? { conv: link.key, link: { key: link.key, msg: link.msg } } : {})}
      picks={cp.picks}
      onSend={(text, mats, mentions) => {
        const how = { engine: cp.pick.engine, req: cp.req, label: cp.label }
        if (item?.chat && chatSideSteer(item.chat.id, text, mats, can)) return
        if (docRun !== undefined) return sideSteer(dkey, docRun, text, mats, can)
        if (toChat && link) void sendChat(view, open, item, link, text, mats, how, mentions)
        else void send(view, { ...open, side: oi }, text, mats, how, mentions)
      }}
      ways={item?.chat ? chatSideWays(item.chat.id, can) : sideWays(dkey, docRun, can)}
      onStop={() => {
        if (chatRun !== undefined) return void window.cn.aiTurnStop(chatRun)
        const p = st.pend.find((x) => x.head === open.head && x.side === oi && x.running)
        if (p) void window.cn.aiTurnStop(p.id)
      }}
      onClose={() => close(view)}
      onNew={() => {
        wantFocus = true
        view.dispatch({ effects: setOpen.of({ head: open.head, side: Math.max(items.length, ...st.pend.filter((p) => p.head === open.head).map((p) => p.side + 1)), quote: open.quote }) })
      }}
      onSwitch={(id) => {
        const [h, i] = id.split(':').map(Number) as [number, number]
        const to = st.blocks.find((x) => lineFrom(view.state, x.head) === h)
        wantFocus = true
        view.dispatch({ effects: setOpen.of(openAt(to ? itemsOf(view.state, to, st.chat) : [], h, i, open.quote)) })
      }}
      onPut={(text) => {
        app().askAi(text, t('旁支 · {name}', { name: nameAt(oi) }))
        app().notice(t('已插入主对话输入框，未发送'))
      }}
      menu={{
        title: t('这篇文档的旁支'),
        all: all.length && all.some((x) => x.id === current) ? all : [...all, { id: current, name: nameAt(oi), right: t('{n} 问', { n: 0 }) }],
        onRename: (name) => {
          if (item?.chat && link) {
            C.renameSide(link.key, item.chat.id, name)
            return
          }
          const first = b.sides[oi]?.turns[0]?.q ?? st.pend.find((p) => p.head === open.head && p.side === oi)?.q
          if (!first) return app().notice(t('提问后才能重命名此旁支'))
          setName(path, open.quote, first, name)
          setNamed((n) => n + 1)
        },
        onDelete: () => {
          // 在笔记里删：对话里那条和写进这篇的一起删（右栏里删只删对话里的，写进笔记的留着）
          view.dispatch({ effects: setOpen.of(null) })
          if (item?.chat && link) C.deleteSide(link.key, item.chat.id)
          const s = item?.file !== undefined ? b.sides[item.file] : undefined
          if (!s) return
          if (s.turns[0]) setName(path, s.quote, s.turns[0].q, '')
          const r = sideRemove(view.state.doc.toString(), s)
          view.dispatch({ changes: { from: r.from, to: r.to }, annotations: [hiddenOk.of(true), Transaction.addToHistory.of(false)], userEvent: 'delete.side' })
        },
      }}
      onNotice={(t) => app().notice(t)}
      takeFocus={() => {
        const w = wantFocus
        wantFocus = false
        return w
      }}
    />
  )
}

// ---------------------------------------------------------------- 笔记里记下的 AI 回答：问进那段对话的同一条旁支

/** 对话里的消息编号（全软件不重：和右栏 AiPanel 的 Date.now() 起的那一串隔开） */
let msgSeq = Date.now() * 10 + 5_000_000_000

/**
 * 问进块头链回的那段对话：这条已经在对话里就接着问；新开的一条先在那段对话里开（右栏那条回答上同一句跟着出小标）。
 * 「旁支」开着（发问那一刻）答完记进这篇，挂在这块下面（side/chat-side.ts → noteOne）
 */
async function sendChat(view: EditorView, open: Open, item: Item | undefined, link: { key: string; msg: number }, text: string, mats: Material[], how: { engine: AiPick['engine']; req: { model?: string; effort?: string }; label: string }, mentions: Mention[] = []) {
  const p = placeOfKey(link.key)
  if (!p) return
  const path = view.state.facet(editorHost).path()
  const title = titleOf(path)
  const place = { key: link.key, label: C.chatOf(link.key).label || p.label }
  let id = item?.chat?.id
  if (!id) {
    // 对话里存排好的字（右栏按它找那一句）；文件里存原文
    id = C.addSide(link.key, place.label, { msg: link.msg, quote: mdPlain(open.quote) })
    view.dispatch({ effects: setOpen.of({ ...open, chat: id }) })
  }
  const sw = noteSwitchNow(kindOf(link.key))
  await askChatSide({
    place,
    id,
    text,
    mats,
    mentions,
    engine: how.engine,
    by: how.label,
    req: how.req,
    context: { tab: { type: 'note', title, path, mode: 'doc' }, web: { open: false, url: null } },
    noteAt: sw.side ? { path } : null,
    figNote: path,
    newId: () => ++msgSeq,
  })
  // 在答时排着的（task-irkps 第二轮）：答完接着在这条旁支里问
  const nx = C.takeAsk(`side:${id}`)
  if (nx) await sendChat(view, { ...open, chat: id }, item, link, nx.text, nx.mats, how)
}

// ---------------------------------------------------------------- 问：交给 ai:side，答好了写进文档

/** 答着的那几问是哪个编辑器的（边答边出字往它里面送） */
const asking = new Map<number, EditorView>()
let listening = false
let askSeq = Date.now() * 10

/** 写在文件里的那种旁支在 side-steer 里的 key */
const docKey = (path: string, head: number, side: number) => `doc:${path}:${head}:${side}`

async function send(view: EditorView, open: Open, text: string, mats: Material[], how: { engine: AiPick['engine']; req: { model?: string; effort?: string } }, mentions: Mention[] = []) {
  await sendOnce(view, open, text, mats, how, mentions)
  // 在答时排着的（task-irkps 第二轮）：答完接着问
  const nx = sideNext(docKey(view.state.facet(editorHost).path(), open.head, open.side))
  if (nx && view.dom.isConnected) await send(view, open, nx.text, nx.mats, how)
}

async function sendOnce(view: EditorView, open: Open, text: string, mats: Material[], how: { engine: AiPick['engine']; req: { model?: string; effort?: string } }, mentions: Mention[] = []) {
  const st = view.state.field(field)
  const b = st.blocks.find((x) => lineFrom(view.state, x.head) === open.head)
  if (!b || st.pend.some((p) => p.head === open.head && p.side === open.side && p.running)) return
  const done = b.sides[open.side]?.turns ?? []
  const q = text.trim() || (done.length ? '' : tNow(ASK_THIS))
  if (!q) return
  if (!listening) {
    listening = true
    ipcOn(window.cn.onAiEvent, 'cn.onAiEvent')((id, e) => {
      const v = asking.get(id)
      if (v && e.type === 'text') v.dispatch({ effects: pendText.of({ id, delta: e.delta }) })
    })
  }
  const path = view.state.facet(editorHost).path()
  const title = titleOf(path)
  const id = ++askSeq
  asking.set(id, view)
  sideTurnStart(id, docKey(path, open.head, open.side))
  const target = done.length ? { quote: open.quote, first: done[0]!.q } : null
  view.dispatch({ effects: pendAdd.of({ id, head: open.head, side: open.side, quote: open.quote, q, ...(mats.length ? { mats } : {}), a: '', running: true, target }) })
  // 讲解块没有会话：新会话，那段讲解（和这条旁支已经问过的）放在第一问前面；上面那一问（视频框一块问的疑惑）也带上
  const text0 = view.state.doc.toString()
  const lines = text0.split('\n')
  const above = lines.slice(Math.max(0, b.head - 6), b.head).find((l) => /\*\*我的疑惑\*\*：/.test(l))
  const res = await askSide({
    id,
    path,
    title,
    text: text0,
    block: b,
    quote: open.quote,
    q,
    done,
    // 不翻：给 AI 的话（他当时问的、那段讲解在哪）
    ...(above ? { lead: `他当时问的：${above.replace(/^\s*>\s*\*\*我的疑惑\*\*：/, '')}` } : {}),
    where: `文档《${title}》里 AI 写的${isSummaryHead(lines[b.head] ?? '') ? '总结' : '讲解'}`, // 不翻
    mats,
    mentions,
    how,
  })
  asking.delete(id)
  sideTurnEnd(id)
  const pend = view.state.field(field, false)?.pend.find((p) => p.id === id)
  const answer = (res.text || pend?.a || '').trim()
  // 标签关了（编辑器没了）：直接写进文件（这一问不丢）
  if (!view.dom.isConnected) {
    if (!res.error && answer) await writeOnDisk(path, view.state.doc.toString(), (t) => blockAgain(t, b.head, open.quote), { q, a: answer }, open.quote, target)
    return
  }
  if (res.error || !answer) {
    view.dispatch({ effects: pendEnd.of({ id, drop: false, error: res.error ?? tNow('无回答') }) })
    return
  }
  // 写进文档：这块讲解（跟着改动挪过的位置）下面，新开的写在最后、接着问的写在那条最后一块后面
  const now = view.state
  const head = pend?.head ?? open.head
  const blk = now.field(field).blocks.find((x) => lineFrom(now, x.head) === head)
  if (!blk) {
    view.dispatch({ effects: pendEnd.of({ id, drop: false, error: tNow('原讲解已不存在，此回答未写入文档') }) })
    return
  }
  const at = sideIndex(blk, target)
  const ins = sideInsert(now.doc.toString(), blk, at, { q, a: answer }, open.quote)
  view.dispatch({
    changes: { from: ins.at, insert: ins.insert },
    effects: [pendEnd.of({ id, drop: true }), ...(at >= blk.sides.length ? [pendWrote.of({ head, slot: pend?.side ?? open.side, at })] : [])],
    annotations: [hiddenOk.of(true), Transaction.addToHistory.of(false)],
    userEvent: 'input.side',
  })
}

// ---------------------------------------------------------------- 选一句：小框

class AskPlugin implements PluginValue {
  private el: HTMLDivElement
  private root: Root
  private box: { cx: number; top: number; bottom: number; quote: string; head: number } | null = null
  private flashSeen = 0

  constructor(readonly view: EditorView) {
    this.el = document.createElement('div')
    this.el.className = 'cm-side-askbox'
    document.body.appendChild(this.el)
    this.root = guardedRoot(this.el, 'doc-side-ask')
    view.contentDOM.addEventListener('mouseup', this.onUp)
  }

  private onUp = (e: MouseEvent) => {
    // 旁支那一块里、小标上松开的不算（那里面的字不是讲解）
    if ((e.target as Element | null)?.closest?.('.cm-side-host, .badge')) return
    setTimeout(() => {
      const v = this.view
      const sel = v.state.selection.main
      if (sel.empty || v.state.readOnly) return
      const text = v.state.doc.toString()
      const st = v.state.field(field)
      const a = aiBodyAt(text, st.blocks, sel.from)
      const z = aiBodyAt(text, st.blocks, Math.max(sel.from, sel.to - 1))
      if (!a || !z || a.block !== z.block) return
      const quote = quoteOfRange(text, sel.from, sel.to)
      if (quote.length < 2) return
      const b = st.blocks[a.block]!
      const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0) : null
      const r = range?.getBoundingClientRect() ?? null
      const end = v.coordsAtPos(sel.to)
      const start = v.coordsAtPos(sel.from)
      // 小条量到选中高亮的上沿、下沿（r129 放在上方，放不下放下方）：文档里的高亮铺满整行行高，比字高出、低出半个行距
      const rect = range && r && r.width ? { left: r.left, width: r.width, top: highlightTop(range), bottom: highlightBottom(range) } : start && end ? { left: Math.min(start.left, end.left), width: Math.abs(end.right - start.left), top: start.top, bottom: end.bottom } : null
      if (!rect) return
      this.box = { cx: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom, quote, head: lineFrom(v.state, b.head) }
      this.draw()
    }, 0)
  }

  /** 小框开着：编辑器里按回车是「问这句」（不把选中的字换成换行） */
  enter(): boolean {
    if (!this.box) return false
    this.ask('')
    return true
  }

  private ask(question: string) {
    const b = this.box
    if (!b) return
    this.box = null
    this.draw()
    const v = this.view
    const st = v.state.field(field)
    const blk = st.blocks.find((x) => lineFrom(v.state, x.head) === b.head)
    if (!blk) return
    const side = Math.max(itemsOf(v.state, blk, st.chat).length, ...st.pend.filter((p) => p.head === b.head).map((p) => p.side + 1))
    const open: Open = { head: b.head, side, quote: b.quote }
    wantFocus = true
    v.dispatch({ effects: setOpen.of(open), selection: { anchor: v.state.selection.main.to } })
    if (question.trim()) {
      const link = chatOk(v.state, blk, st.chat)
      const ai = window.cn.aiEngines()
      void Promise.all([ai, window.cn.aiChatPick(link ? link.key : `file:${v.state.facet(editorHost).path()}`)]).then(([e, own]) => {
        const pick = convPick(e.engines, e.chat, own, e.follow)
        const how = { engine: pick.engine, req: hasEffort(pick.engine) ? { model: pick.model ?? '', ...(pick.effort ? { effort: pick.effort } : {}) } : {}, label: e.engines.find((x) => x.id === pick.engine)?.label ?? '' }
        if (link) void sendChat(v, open, undefined, link, question, [], how)
        else void send(v, open, question, [], how)
      })
    }
  }

  private draw() {
    const b = this.box
    flushSync(() =>
      this.root.render(
        b ? (
          <AskBoxView
            key={`${b.cx},${b.bottom}`}
            at={b}
            sel={b.quote}
            within={this.view.scrollDOM.getBoundingClientRect()}
            onClose={(why) => {
              this.box = null
              this.draw()
              if (why === 'esc') this.view.dispatch({ selection: { anchor: this.view.state.selection.main.to } })
            }}
            onQuote={() => {
              const q = b.quote
              this.box = null
              this.draw()
              app().askAi(q)
            }}
            onAsk={(question) => this.ask(question)}
          />
        ) : null,
      ),
    )
  }

  update(u: ViewUpdate) {
    if (this.box && (u.docChanged || u.selectionSet) && u.state.selection.main.empty) {
      this.box = null
      this.draw()
    }
    // 刚收起的那一句闪一下
    const f = u.state.field(field).flash
    if (f && f.seq !== this.flashSeen) {
      this.flashSeen = f.seq
      requestAnimationFrame(() => flashMark(this.view.contentDOM, f.key))
    }
  }

  destroy() {
    this.view.contentDOM.removeEventListener('mouseup', this.onUp)
    const root = this.root
    queueMicrotask(() => root.unmount())
    this.el.remove()
  }
}

const askPlugin = ViewPlugin.fromClass(AskPlugin)

// ---------------------------------------------------------------- 块头链回的那几段对话：读进来、跟着变

/** 这篇里 AI 回答块头链回的那几段对话（这台 Mac 上按地方存的那几种） */
function keysOf(state: EditorState): Set<string> {
  const out = new Set<string>()
  for (const b of state.field(field).blocks) {
    const l = linkOf(state, b)
    if (l) out.add(l.key)
  }
  return out
}

/**
 * 跟着那几段对话（右栏问了一句、出字、开了一条、改名、删掉）：照对话的样子交给编辑器状态（chatSet），小标、开着的那一块跟着重画。
 * 一段对话还没读进来的先读（读的是这台 Mac 上的对话记录，不在库里）
 */
class ChatWatch implements PluginValue {
  private offs = new Map<string, () => void>()
  private queued = false

  constructor(readonly view: EditorView) {
    this.sync(view.state)
  }

  update(u: ViewUpdate) {
    if (u.docChanged) this.sync(u.state)
  }

  private sync(state: EditorState) {
    const want = keysOf(state)
    for (const k of want) if (!this.offs.has(k)) this.offs.set(k, C.watchChat(placeOfKey(k)!, () => this.push()))
    for (const [k, off] of this.offs)
      if (!want.has(k)) {
        off()
        this.offs.delete(k)
      }
    this.push()
  }

  /** 和编辑器状态里的比，变了才交（对话一变 ai-chats 通知一次，出字时很密：等这一轮做完再交） */
  private push() {
    if (this.queued) return
    this.queued = true
    queueMicrotask(() => {
      this.queued = false
      if (!this.view.dom.isConnected && !this.offs.size) return
      const cur = this.view.state.field(field).chat
      const next: Record<string, ChatSnap> = {}
      let changed = Object.keys(cur).length !== this.offs.size
      for (const k of this.offs.keys()) {
        const c = C.chatOf(k)
        const was = cur[k]
        const snap = was && was.sides === c.sides && was.loaded === c.loaded && was.msgs.length === c.msgs.length ? was : { sides: c.sides, msgs: c.msgs.map((m) => m.id), loaded: c.loaded }
        if (snap !== was) changed = true
        next[k] = snap
      }
      if (changed) this.view.dispatch({ effects: chatSet.of(next) })
    })
  }

  destroy() {
    for (const off of this.offs.values()) off()
    this.offs.clear()
  }
}

const chatWatch = ViewPlugin.fromClass(ChatWatch)

/** 文档里 AI 讲解块的旁支：放进文档模式的扩展里（note-doc.ts） */
export const docSides = [
  field,
  decoField,
  askPlugin,
  chatWatch,
  Prec.highest(
    keymap.of([
      {
        key: 'Enter',
        run: (view) => view.plugin(askPlugin)?.enter() ?? false,
      },
    ]),
  ),
]
