/**
 * 冲突里「编辑」没跟着改的那句（task-k0v8u 梦游界面重新设计，用户定的第 5 件：保存就是一次提交，时间线多一个点）：
 * 在当前分支（main）上改那一行（行号变了按原句找，原句找不到就报错、一个字不写）；和收下走同一条路：调用方在写笔记的队里做
 * （dream-main.ts 的 act + exclusive），开着的那篇由 Vault 的监听当外部改动报给编辑器，合并、不丢正在打的字；时间线那件事多一个 fresh 点；笔记和时间线一次提交
 * 「梦游：更新 <笔记> 第 N 行」。这条冲突变成已收下（taken 是那次提交），撤回走 dream.ts 的 undo（git revert 那次提交）。
 * 不碰 Electron。
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicWrite } from '@cn/atomic'
import { decodeNote, encodeNote } from '@cn/format'
import * as git from '@cn/git'
import type { DreamReport } from '../shared/api'
import { LINE_LEAD, plainLine, plainText } from '../shared/dream-line'
import { titleOf } from '../shared/layout'
import { addFresh } from './dream-timeline'
import { loadTimelines, saveTimelines, TIMELINE_FILE } from './dream-timeline-store'

const BLOCK_ID = /\s+\^[A-Za-z0-9-]+\s*$/

/**
 * 一行里那句换成新字：没有链接、加粗这些记号的整行换（行首的列表、任务框和行尾的块编号留着）；
 * 有记号的只换原句逐字出现的那一截；都不行给 null
 */
export function replaceInLine(raw: string, old: string, text: string): string | null {
  const lead = LINE_LEAD.exec(raw)![0]
  const tail = BLOCK_ID.exec(raw.slice(lead.length))?.[0] ?? ''
  const body = raw.slice(lead.length, raw.length - tail.length)
  if (plainText(body) === body.trim() && body.trim() === old) return lead + text + tail
  const at = body.indexOf(old)
  if (at < 0) return null
  return lead + body.slice(0, at) + text + body.slice(at + old.length) + tail
}

export async function fixLine(root: string, r: DreamReport, id: string, input: string): Promise<string> {
  const it = r.items.find((i) => i.id === id)
  if (!it?.clash) throw new Error('报告里没有这一条冲突')
  if (it.state !== 'pending') throw new Error('此条已处理；请先撤销')
  const stale = it.clash.quotes.find((q) => q.stale)
  if (!stale) throw new Error('这一条没有要改的那句')
  const text = input.replace(/\s+/g, ' ').trim()
  if (!text) throw new Error('改后的句子不能是空的')
  if (text.length > 2000) throw new Error('一句太长了')
  if (text === stale.text) throw new Error('没有改动')
  const file = join(root, stale.path)
  let bytes: Buffer
  try {
    bytes = await readFile(file)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`「${titleOf(stale.path)}」不在了，没改`)
    throw e
  }
  const { text: cur, meta } = decodeNote(bytes)
  if (meta.readOnly) throw new Error(`「${titleOf(stale.path)}」只能只读打开，没改`)
  const lines = cur.split('\n')
  // 行号变了按原句找（离原来那一行最近的）
  let i = plainLine(lines[stale.line - 1] ?? '') === stale.text ? stale.line - 1 : -1
  if (i < 0)
    for (let k = 0; k < lines.length; k++)
      if (plainLine(lines[k]!) === stale.text && (i < 0 || Math.abs(k - (stale.line - 1)) < Math.abs(i - (stale.line - 1)))) i = k
  if (i < 0) throw new Error(`「${titleOf(stale.path)}」里找不到那一句了（后来改过），没改`)
  const next = replaceInLine(lines[i]!, stale.text, text)
  if (next === null) throw new Error(`「${titleOf(stale.path)}」第 ${i + 1} 行带链接或格式，在笔记里改`)
  lines[i] = next
  const after = lines.join('\n')
  // 正在打的字自动存了、还没提交：先提交，这次提交只有改的这一行和时间线（找不到那句时什么都不动）
  await git.commitPending(root)
  await atomicWrite(file, encodeNote(after, meta))
  // 时间线多一个点（这件事排过的话）
  const paths = [stale.path]
  if (it.clash.timeline) {
    const list = await loadTimelines(root)
    const at = list.findIndex((t) => t.id === it.clash!.timeline)
    if (at >= 0) {
      list[at] = addFresh(list[at]!, stale, i + 1, text, Date.now())
      await saveTimelines(root, list)
      paths.push(TIMELINE_FILE)
    }
  }
  const commit = await git.commitPaths(root, paths, `梦游：更新 ${titleOf(stale.path)} 第 ${i + 1} 行`)
  if (!commit) throw new Error('没有改动')
  it.state = 'taken'
  it.taken = commit
  it.clash.fixed = text
  return commit
}
