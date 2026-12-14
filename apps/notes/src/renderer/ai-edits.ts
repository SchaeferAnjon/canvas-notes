/**
 * AI 这一轮在这篇里改了哪几处（点「AI 正在编辑此笔记」跳到改处，task-qxcub）：
 * 编辑器合进 AI 写的外部改动时（note-doc 先问过 ai-act-store，带 aiWroteNote）记下每一块新字的位置，之后用户、AI 再改都跟着挪；
 * 同一段里的几块（中间没有空行）算一处。只记最近一轮；没开着时 AI 改的，打开后由 ai-jump.ts 按这次的对比补上（seedEdits）。
 * 只是记位置，不改文字、不画东西；跳过去、竖线亮由 ai-jump.ts 做。
 */
import { StateEffect, StateField, type Text } from '@codemirror/state'
import { type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { trimSpan } from '../shared/ai-grow'
import { aiWroteNote } from './ai-spot'

export interface EditSpan {
  from: number
  to: number
  /** 第几次写进来的（最近那次写的是 AI「正在改」的那一处） */
  batch: number
}

export interface AiEdits {
  turn: number
  spans: EditSpan[]
  batch: number
}

/** 打开时补上（AI 改的时候这篇没开着）：按对比算出的几块，换掉这一篇记着的 */
export const seedEdits = StateEffect.define<{ turn: number; spans: { from: number; to: number }[] }>()
/** AI 用软件的文档工具写进来的一段（doc_insert、换掉选中的：不是外部改动，note-doc 插完告诉这里） */
const addEdit = StateEffect.define<{ turn: number; from: number; to: number }>()

/** 同一段里的几块算一处：按位置排好，中间没有空行的并成一块 */
function merge(doc: Text, spans: EditSpan[]): EditSpan[] {
  const out: EditSpan[] = []
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1)
    if (last && (s.from <= last.to || !/\n[ \t]*\n/.test(doc.sliceString(last.to, s.from)))) {
      out[out.length - 1] = { from: last.from, to: Math.max(last.to, s.to), batch: Math.max(last.batch, s.batch) }
    } else out.push(s)
  }
  return out
}

export const aiEdits = StateField.define<AiEdits | null>({
  create: () => null,
  update(v, tr) {
    if (v && tr.docChanged) v = { ...v, spans: v.spans.map((s) => ({ ...s, from: tr.changes.mapPos(s.from, 1), to: Math.max(tr.changes.mapPos(s.from, 1), tr.changes.mapPos(s.to, -1)) })) }
    for (const e of tr.effects) if (e.is(seedEdits)) v = { turn: e.value.turn, batch: 1, spans: merge(tr.state.doc, e.value.spans.map((s) => ({ ...s, batch: 1 }))) }
    const put = (mark: number, add: { from: number; to: number }[]) => {
      // 0：这一轮刚答完监听才报到（没有还在答的一轮），算在记着的那一轮上
      const turn = mark || v?.turn || 0
      const cur: AiEdits = v && v.turn === turn ? v : { turn, spans: [], batch: 0 }
      const batch = cur.batch + 1
      v = { turn, batch, spans: merge(tr.state.doc, [...cur.spans, ...add.map((s) => ({ ...s, batch }))]) }
    }
    for (const e of tr.effects) if (e.is(addEdit)) put(e.value.turn, [e.value])
    const mark = tr.docChanged ? tr.annotation(aiWroteNote) : undefined
    if (mark === undefined) return v
    const add: { from: number; to: number }[] = []
    // 只删了字的一块：记那个位置（删掉也是改了一处）
    tr.changes.iterChanges((_fa, _ta, fb, _tb, ins) => add.push(trimSpan(ins.toString(), fb) ?? { from: fb, to: fb }))
    put(mark, add)
    return v
  },
})

/** AI 用文档工具往这篇写了这一段（turn：哪一轮） */
export function noteEdit(view: EditorView, range: { from: number; to: number }, turn: number) {
  if (view.state.field(aiEdits, false) !== undefined) view.dispatch({ effects: addEdit.of({ turn, ...range }) })
}

const subs = new Set<() => void>()
let version = 0
export const editsVersion = () => version
export function onEdits(f: () => void): () => void {
  subs.add(f)
  return () => subs.delete(f)
}
export function bumpEdits() {
  version++
  for (const f of subs) f()
}

/** 记着的变了：顶上那条的「第 1/3 处」「AI 改了 3 处」跟着重画 */
const notify = ViewPlugin.fromClass(
  class {
    update(u: ViewUpdate) {
      if (u.startState.field(aiEdits, false) !== u.state.field(aiEdits, false)) queueMicrotask(bumpEdits)
    }
  },
)

export const aiEditsExt = [aiEdits, notify]

/** 这个编辑器记着的（没装这个扩展是 null） */
export const editsOf = (view: EditorView): AiEdits | null => view.state.field(aiEdits, false) ?? null
