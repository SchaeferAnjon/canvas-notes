/**
 * 别处写的字合进开着的编辑器（外部改动、另一格编辑器、同步来的划线）：全软件只走这一个入口（task-5pgcm）。
 * 以前几处各自 dispatch(textChanges(...))，两件事没管：
 * - 拿屏上的字去合，文末只在屏上的空行（tail-line.ts）也算进去了：新的一段插进那几行中间，空行跟着存进文件；
 * - 新的一行正好插在光标处时，光标留在原位，也就是新那一行的行首，再被「不进藏着的写法」挪到「> 」后面，接着打的字写进了引文里。
 * 现在按要存盘的字合，文末那几行空行原样留在最后、照旧不存盘；光标跟着它自己那一行走（@cn/format 的 selectionAfter）
 */
import { selectionAfter, type TextChange, textChanges } from '@cn/format'
import { EditorSelection, type EditorState, type SelectionRange, type TransactionSpec } from '@codemirror/state'
import { moveTail, tailSpan } from './tail-line'

const place = (r: SelectionRange, to: { from: number; to: number }) => (r.empty ? EditorSelection.cursor(to.from) : r.anchor <= r.head ? EditorSelection.range(to.from, to.to) : EditorSelection.range(to.to, to.from))

/** 这组改动以后的选区；和 CodeMirror 自己挪的一样就不写（写了算动了选区，光标在标题里时会当成离开标题去改文件名） */
export function selectionFor(state: EditorState, changes: TextChange[], move: (r: SelectionRange) => { from: number; to: number } = (r) => selectionAfter(state.doc.toString(), changes, r.from, r.to)): Pick<TransactionSpec, 'selection'> {
  const next = EditorSelection.create(state.selection.ranges.map((r) => place(r, move(r))), state.selection.mainIndex)
  return next.eq(state.selection.map(state.changes(changes))) ? {} : { selection: next }
}

/** 编辑器换成 next（整篇要存盘的字）要做的改动；一样就是 null */
export function mergeIn(state: EditorState, next: string): TransactionSpec | null {
  const all = state.doc.toString()
  const tail = tailSpan(state)
  const disk = tail ? all.slice(0, tail.from) : all
  if (disk === next) return null
  const changes = textChanges(disk, next)
  if (!tail) return { changes, ...selectionFor(state, changes) }
  // 文末那一行和上一块之间照旧隔一个空行：合进来的字结尾换行少了就补上，也只在屏上
  const ends = /\n*$/.exec(next)![0].length
  const lead = next === '' ? 0 : Math.max(0, 2 - ends - (tail.at - tail.from))
  if (lead) changes.push({ from: tail.from, to: tail.from, insert: '\n'.repeat(lead) })
  const by = next.length + lead - tail.from
  return {
    changes,
    ...selectionFor(state, changes, (r) => (r.from >= tail.at ? { from: r.from + by, to: r.to + by } : selectionAfter(disk, changes, r.from, Math.min(r.to, tail.from)))),
    effects: moveTail({ at: tail.at + by, from: next.length }),
  }
}
