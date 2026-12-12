/**
 * AI 写的库内链接当场改成 [[双链]]、找不到的报出来（task-r79us）。认法和点链接时同一份（@cn/format 的 canonLinks → citeOf → findLinked）：
 * - 我们的写笔记工具（note_create、note_write、doc_insert、doc_replace_selection）落盘前改，找不到的写进工具回给 AI 的话，让它当场改；
 * - 这一轮结束（agent/index.ts 的 linkTurn）：AI 自己写文件改的笔记，这一轮新出现的链接照样改，找不到的标在回答下面；
 * - 回答本身答完也改一遍（记进笔记的就是改好的那份）。
 * 这一轮以前就在的链接（用户自己写的）一个字不动。
 */
import { canonLinks, type CiteCtx } from '@cn/format'
import { homedir } from 'node:os'
import { listEntries } from '../files'

export type MissingLink = { label: string; href: string }

/** 库里的文件（认链接用）：每次现列（AI 刚建的那篇也在） */
export async function linkCtx(root: string, base: string): Promise<CiteCtx> {
  const files = (await listEntries(root)).filter((f) => f.kind !== 'dir').map((f) => f.path)
  return { base, root, files, home: homedir() }
}

/** 一段 AI 写的 md 里的库内链接改成双链；keep(原文那一截) 为真的不动 */
export async function fixLinks(root: string, base: string, text: string, keep?: (raw: string) => boolean): Promise<{ text: string; missing: MissingLink[] }> {
  if (!text.includes('](')) return { text, missing: [] }
  const r = canonLinks(text, await linkCtx(root, base), keep)
  return { text: r.text, missing: r.missing }
}

/** 工具回给 AI 的那一句：哪几个链接库里找不到（给 AI 看的，不翻） */
export function missingSay(missing: readonly MissingLink[]): string {
  if (!missing.length) return ''
  // 不翻：给 AI 的话
  return `\n注意：${missing.length} 个链接在库里找不到：${missing.map((m) => `「${m.label}」(${m.href})`).join('、')}。先用 notes_list 找到那一篇，改成 [[笔记名]]；库里没有就别写成链接。`
}
