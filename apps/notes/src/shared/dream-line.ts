/**
 * 梦游报告里的「一句原话」怎么从笔记里取（task-k0v8u）：报告左栏一行、右边原句、冲突、时间线、出处号码都用这一份。
 * 一行变成看得见的字：去掉开头的列表、任务框、引用记号，链接只留看得见的字，去掉加粗这类记号和行尾的块编号。
 * 纯函数，不依赖 Electron 和 Node（wiki-find 的 clausePlain 也是这一份）。
 */
import type { DreamLine } from './api'

/** 行首的引用、列表、编号、任务框 */
export const LINE_LEAD = /^\s*(?:>\s*)*(?:[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+)?/

/** 链接只留看得见的字，去掉加粗、高亮、删除线、行内代码的记号 */
export const plainText = (s: string) =>
  s
    .replace(/!?\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_m, a: string, b?: string) => b || a)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|==|~~|`/g, '')
    .trim()

/** 一行（不是标题）看得见的字：「- [ ] 用站点数据跑基线」→「用站点数据跑基线」 */
export const plainLine = (raw: string) => plainText(raw.replace(LINE_LEAD, '').replace(/\s+\^[A-Za-z0-9-]+\s*$/, ''))

/** 比对用：去掉空白和标点，英文转小写 */
export const squash = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase()

const FM = /^﻿?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/

/** 正文从第几行开始（0 起，跳过开头的属性块） */
export function bodyStart(text: string): number {
  const fm = FM.exec(text)
  return fm ? fm[0].split('\n').length - 1 : 0
}

const isHeading = (l: string) => /^#{1,6}\s/.test(l)
const isFence = (l: string) => /^\s*(```|~~~)/.test(l)

/**
 * 哪一行（0 起）有这句话（不管空白、标点和记号；至少 4 个字）；near 给了先认离它最近的那一行。
 * 标题行不算（除非 headings 是 true）。找不到 -1
 */
export function findLine(lines: readonly string[], quote: string, near = -1, headings = false): number {
  const q = squash(plainText(quote))
  if (q.length < 4) return -1
  let best = -1
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    if (!headings && isHeading(l)) continue
    if (!squash(plainLine(l)).includes(q)) continue
    if (best < 0 || (near >= 0 && Math.abs(i - near) < Math.abs(best - near))) best = i
    if (near < 0) break
  }
  return best
}

/** 第 i 行（0 起）所在的那一节的标题（不算开头当题目的一级标题）；不在哪一节里是 '' */
export function headingAbove(lines: readonly string[], i: number): string {
  let fence = false
  let found = ''
  let first = true
  for (let k = 0; k < lines.length && k < i; k++) {
    const l = lines[k]!
    if (isFence(l)) fence = !fence
    if (fence) continue
    const h = /^(#{1,6})\s+(.*)$/.exec(l)
    if (!h) {
      if (l.trim()) first = false
      continue
    }
    // 开头的一级标题是整篇的题目
    found = first && h[1] === '#' ? '' : h[2]!.trim()
    first = false
  }
  return found
}

/** 正文第一行字（不是标题、属性、空行、代码块；看得见的字至少 min 个）；没有是 -1 */
export function firstBodyLine(lines: readonly string[], from = 0, min = 1): number {
  let fence = false
  for (let i = from; i < lines.length; i++) {
    const l = lines[i]!
    if (isFence(l)) {
      fence = !fence
      continue
    }
    if (fence || !l.trim() || isHeading(l) || /^\s*相关[：:]/.test(l) || squash(plainLine(l)).length < min) continue
    return i
  }
  return -1
}

/** 这一行做成 DreamLine（line 1 起，text 是看得见的字） */
export const lineAt = (path: string, lines: readonly string[], i: number): DreamLine => ({ path, line: i + 1, text: plainLine(lines[i] ?? '') })

/**
 * 链到的那一句（DreamItem.target）：B 里有 quote 的那一行；quote 是标题、找不到时取 heading 那一节（没给就是整篇）正文的第一行。
 * 返回的 quote 是那一行看得见的字（软件从 B 里取的，逐字）；B 里什么正文都没有给 null
 */
export function targetLine(path: string, text: string, quote: string, heading?: string): NonNullable<import('./api').DreamItem['target']> | null {
  const lines = text.split('\n')
  const start = bodyStart(text)
  let i = findLine(lines, quote)
  if (i < start) i = -1
  if (i < 0 && heading) {
    const h = lines.findIndex((l, k) => k >= start && isHeading(l) && squash(l.replace(/^#+\s*/, '')) === squash(heading))
    if (h >= 0) i = firstBodyLine(lines, h + 1)
  }
  if (i < 0) i = firstBodyLine(lines, start)
  if (i < 0) return null
  const sec = headingAbove(lines, i)
  return { path, line: i + 1, quote: plainLine(lines[i]!), ...(sec ? { heading: sec } : {}) }
}

/** 正文按句切开（看得见的字；标题、属性、代码块、「相关：」行不算；句末标点留在句子里） */
export function sentencesOf(text: string): string[] {
  const lines = text.split('\n')
  const out: string[] = []
  let fence = false
  for (let i = bodyStart(text); i < lines.length; i++) {
    const l = lines[i]!
    if (isFence(l)) {
      fence = !fence
      continue
    }
    if (fence || isHeading(l) || /^\s*相关[：:]/.test(l)) continue
    // 几乎只有链接的行（「另见 [[a]]、[[b]]。」）不算句子
    if (/\[\[/.test(l) && squash(l.replace(/!?\[\[[^\]]*\]\]/g, '')).length < 6) continue
    for (const s of plainLine(l).split(/(?<=[。！？!?；;])/)) if (squash(s).length >= 2) out.push(s.trim())
  }
  return out
}

/** 可能重复的两篇（task-k0v8u）：本机逐句比，一样的几句（照 A 的顺序）、各自多出来的句子；不问 AI */
export function sameSentences(a: string, b: string): { same: string[]; onlyA: string[]; onlyB: string[] } {
  const sa = sentencesOf(a)
  const sb = sentencesOf(b)
  const kb = new Set(sb.map(squash))
  const ka = new Set(sa.map(squash))
  const uniq = (xs: string[]) => xs.filter((x, i) => xs.findIndex((y) => squash(y) === squash(x)) === i)
  return { same: uniq(sa.filter((s) => kb.has(squash(s)))), onlyA: uniq(sa.filter((s) => !kb.has(squash(s)))), onlyB: uniq(sb.filter((s) => !ka.has(squash(s)))) }
}

/** 本机比出来的重复那条的一句（不问 AI）：「2 句相同 · 1 句不同」 */
export function dupSay(d: { same: string[]; onlyA: string[]; onlyB: string[] }): string {
  const diff = d.onlyA.length + d.onlyB.length
  return `${d.same.length} 句相同${diff ? ` · ${diff} 句不同` : ''}`
}
