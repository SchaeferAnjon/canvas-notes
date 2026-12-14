/**
 * 跳到 AI 改的那一处（task-qxcub，用户：「能不能做到点圈住的这个地方，就能看到他具体在改这篇文章的哪」）：
 * 文档顶上「AI 正在编辑此笔记」、改别的篇时的「AI 正在改《…》」、改完的「AI 改了 N 处」、右栏步骤行「修改《…》」都走这一个函数。
 * 没开着的先打开；中间栏滚到那一处（停在可视区上方三分之一，同点链接跳到一块），左边亮 AI 写进文档那道竖线（ai-spot.ts）。
 * 改了几处时记着现在在第几处：「第 1/3 处」，再点、↓ 跳下一处，↑ 上一处。
 * 哪几处：编辑器开着时自己记（ai-edits.ts）；改的时候没开着的，打开后按这一轮的对比补上（答完了用这次提交，还在答用还没提交的改动）。
 */
import { useSyncExternalStore } from 'react'
import { trimSpan } from '../shared/ai-grow'
import { actEntries } from './ai-act-store'
import { aiEdits, bumpEdits, editsOf, editsVersion, onEdits, seedEdits } from './ai-edits'
import { app } from './ctx/actions'
import { lineDiff } from './diff/line-diff'
import { goToLines } from './goto-line'
import { NoteDoc } from './note-doc'

/** 每一篇现在在第几处（哪一轮的） */
const at = new Map<string, { turn: number; i: number }>()

export type JumpHow = 'start' | 'next' | 'prev'

/** 开着这一篇的编辑器（分屏两格都开着时要看得见的那一个） */
function docOf(path: string): NoteDoc | undefined {
  const all = [...NoteDoc.open].filter((d) => d.path === path)
  return all.find((d) => d.view.dom.offsetParent) ?? all[0]
}

/** 顶上那条要画的：一共几处、现在第几处（还没跳过是 AI 最近写的那一处） */
export interface EditsSaid {
  turn: number
  n: number
  /** 0 起 */
  i: number
  /** 跳过没有 */
  moved: boolean
}

export function editsSaid(path: string): EditsSaid | null {
  const d = docOf(path)
  const e = d ? editsOf(d.view) : null
  if (!e || !e.spans.length) return null
  const cur = at.get(path)
  const moved = !!cur && cur.turn === e.turn
  return { turn: e.turn, n: e.spans.length, i: moved ? Math.min(cur.i, e.spans.length - 1) : latest(e.spans), moved }
}

/** AI 最近写的那一处（同一次写的好几处取最前面的） */
function latest(spans: { batch: number }[]): number {
  const top = Math.max(...spans.map((s) => s.batch))
  return spans.findIndex((s) => s.batch === top)
}

export function useEditsSaid(path: string | null): EditsSaid | null {
  useSyncExternalStore(onEdits, editsVersion)
  return path ? editsSaid(path) : null
}

/**
 * 改的时候这篇没开着：按对比补上哪几处。commit：答完了的那次提交；没有就看还没提交的改动（AI 还在答，改动还没提交）。
 * 对比出的位置是磁盘上那一版的；编辑器里的字和它不一样（用户刚又打了字）时照样用，超出的截到文末
 */
async function seed(d: NoteDoc, path: string, turn: number, commit: string | null) {
  const r = await window.cn.diffFiles(commit ? { kind: 'commit', hash: commit } : { kind: 'working', focus: path })
  const f = r.files.find((x) => x.path === path)
  if (!f || f.after === null) return
  const len = d.view.state.doc.length
  const after = f.after
  const spans = lineDiff(f.before ?? '', after).map((c) => {
    const s = trimSpan(after.slice(c.fromB, c.toB), c.fromB) ?? { from: c.fromB, to: c.fromB }
    return { from: Math.min(s.from, len), to: Math.min(s.to, len) }
  })
  if (spans.length) d.view.dispatch({ effects: seedEdits.of({ turn, spans }) })
}

/**
 * 跳到这一篇里 AI 改的一处。start：AI 最近写的那一处（第一次点、点步骤行）；next / prev：下一处、上一处（到头绕回来）。
 * turn、commit：哪一轮、哪次提交（步骤行、改完的那条知道；不给就看这篇正在改、刚改完的那一轮）
 */
export async function jumpToAiEdit(path: string, how: JumpHow, o: { turn?: number; commit?: string | null } = {}): Promise<boolean> {
  if (!docOf(path)?.view.dom.offsetParent) app().openFile(path)
  const r = await goToLines(
    path,
    async () => {
      const d = docOf(path)
      if (!d) return null
      const act = actEntries().find((e) => e.area === 'doc' && e.path === path)
      const turn = o.turn ?? act?.turn ?? editsOf(d.view)?.turn ?? 0
      const have = editsOf(d.view)
      if (!have?.spans.length || (o.turn !== undefined && have.turn !== o.turn)) await seed(d, path, turn, o.commit ?? act?.end?.commit ?? null)
      const e = d.view.state.field(aiEdits, false)
      if (!e?.spans.length) return null
      const cur = at.get(path)
      const n = e.spans.length
      const i = how === 'start' || !cur || cur.turn !== e.turn ? latest(e.spans) : (cur.i + (how === 'next' ? 1 : n - 1)) % n
      at.set(path, { turn: e.turn, i })
      bumpEdits()
      const s = e.spans[i]!
      const doc = d.view.state.doc
      return { from: doc.lineAt(s.from).number, to: doc.lineAt(Math.max(s.from, s.to)).number }
    },
    { ai: true },
  )
  return r !== null
}
