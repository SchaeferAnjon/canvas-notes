/**
 * 往哪篇写、怎么插行（从画布今日 shared/quick.ts、shared/brand.ts、main/quick-attach.ts 挪来，task-4wcw1）。纯函数，界面也用。
 */
import { comparePath } from '@cn/tasks'
import type { NoteView } from './types'

/** 没说写进哪篇的待办写进这里（画布笔记、画布今日、命令 canvas-today 同一处） */
export const INBOX_NOTE = '收件箱/待办.md'

const low = (s: string) => s.toLowerCase().replace(/\s+/g, '')

/**
 * #清单 对上哪几篇（最像的在前，最多 6 篇）：笔记名一样 → 文件夹名一样（那个文件夹里和它同名的、叫「待办」的、最近改的）→
 * 两个字起模糊找笔记名、文件夹名。不列收件箱那篇
 */
export function notesFor(notes: readonly NoteView[], list: string): NoteView[] {
  const n = low(list.trim())
  if (!n) return []
  const recent = (a: NoteView, b: NoteView) => b.mtimeMs - a.mtimeMs || comparePath(a.path, b.path)
  const last = (x: NoteView) => low(x.folder.split(' › ').pop() ?? '')
  const pool = notes.filter((x) => x.path !== INBOX_NOTE)
  const out: NoteView[] = []
  const put = (xs: NoteView[]) => xs.forEach((x) => !out.includes(x) && out.push(x))
  put(pool.filter((x) => low(x.title) === n).sort(recent))
  const inFolder = pool.filter((x) => last(x) === n)
  put(inFolder.filter((x) => low(x.title) === n || x.title === '待办'))
  put(inFolder.sort(recent))
  // 一个字的「#a」模糊找会对上一大片：两个字起才模糊找
  if ([...n].length >= 2) {
    put(pool.filter((x) => low(x.title).includes(n)).sort(recent))
    put(pool.filter((x) => low(x.folder).includes(n)).sort(recent))
  }
  return out.slice(0, 6)
}

/** 第 line 行（从 0 数）下面插几行：换行照那一行（\r\n 的照写 \r\n） */
export function insertBelow(text: string, line: number, add: readonly string[]): string {
  if (!add.length) return text
  const ls = text.split('\n')
  const cr = ls[line]?.endsWith('\r') ? '\r' : ''
  ls.splice(line + 1, 0, ...add.map((l) => l + cr))
  return ls.join('\n')
}
