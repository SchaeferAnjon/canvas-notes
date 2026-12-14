/**
 * 梦游排时间线（task-k0v8u 梦游界面重新设计，用户定「每晚梦游时排好存起来，点开马上有，不问 AI」）问 AI 的话和读回答：
 * 一件事（这晚的冲突、这晚建议的词条、句子被改过的旧时间线）在全库的几句说法编成 L1、L2…（哪篇、第几行、哪天写的），
 * AI 挑出真讲这件事的那几句，标每句是首次 / 更改（改掉了哪一句）/ 未变 / 待定、谁说的、压成 8 个字，再写一句「当前：」。
 * 软件按写的先后排（main/dream-timeline.ts），存在库里 .canvas-notes/梦游/时间线.json。纯函数，不依赖 Electron 和 Node。
 */
import type { TimelineNode } from './api'
import { cutAt } from './dream-say'

export const TIMELINE_SYSTEM = '你替一个人整理笔记库，把同一件事在不同笔记里的几种说法按先后排成一条时间线。只根据给你的原文判断，不编造。只输出 JSON。'

/** says 最多几个字、now 最多几个字 */
export const SAYS_MAX = 8
export const NOW_MAX = 20

const STEP_OF: Record<string, TimelineNode['step']> = { 首次: 'raise', 更改: 'change', 未变: 'keep', 待定: 'open' }

export interface TimelineLine {
  title: string
  line: number
  when: string
  text: string
}

export function timelinePrompt(name: string, lines: TimelineLine[]): string {
  const list = lines.map((l, i) => `L${i + 1}《${l.title}》第 ${l.line} 行${l.when ? `（${l.when}）` : ''}：${l.text}`).join('\n')
  return `命令：排时间线

下面是库里可能讲到「${name}」这件事的几句（L1、L2…，带哪篇、第几行、哪天写的）。挑出真讲这件事的那几句，按写的先后排成一条时间线，看这件事是怎么变的。
- 只列真讲这件事的句子；只是顺带提到一个词、讲的是别的事的不要列。
- step：这一句是「首次」（第一次提出）、「更改」（改了前面某一句的说法，replaces 写被它改掉的那一句的编号）、「未变」（重复、补充，说法没变）还是「待定」（还没定、在等别的）。
- who：谁说的。原文写着「王老师说」「王老师：」这类时写那个人；就是记笔记的人自己的话写 ""。
- says：把这一句压成一个 ${SAYS_MAX} 个字以内的完整短语（「改到周五」「涨到 3500」），数字、字母各算一个字，宁可短，不要写半句。
- now：这件事现在是什么说法，${NOW_MAX} 字以内的短语，出处写在括号里、写短（「周五（11-24 邮件）」），不要写成一句话。
只输出一个 JSON 代码块：
\`\`\`json
{"now": "…", "nodes": [{"l": 1, "step": "首次", "replaces": null, "who": "", "says": "…"}, {"l": 3, "step": "更改", "replaces": 1, "who": "王老师", "says": "…"}]}
\`\`\`

=== 句子 ===
${list}`
}

/** 这段话是不是排时间线（假 AI、日志认它） */
export const isTimelinePrompt = (prompt: string) => prompt.startsWith('命令：排时间线')

export interface TimelineAnswer {
  now: string
  /** l、replaces 是第几句（0 起）；replaces 不在 nodes 里的去掉 */
  nodes: { l: number; step: TimelineNode['step']; replaces?: number; who: string; says: string }[]
}

/** 截短照 AI 一句的截法（dream-say 的 cutAt：停在标点、词边界，括号成对） */
const cut = (s: unknown, n: number) => (typeof s === 'string' ? cutAt(s.replace(/\s+/g, ' ').trim().replace(/[。.]+$/u, ''), n) : '')
const idx = (x: unknown, n: number): number => {
  const k = typeof x === 'number' ? x : typeof x === 'string' && /^L?\d+$/i.test(x.trim()) ? Number(x.trim().replace(/^L/i, '')) : NaN
  return Number.isInteger(k) && k >= 1 && k <= n ? k - 1 : -1
}

function jsonValue(reply: string): unknown {
  const tries = [...reply.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]!).reverse()
  const a = reply.search(/[{[]/)
  const b = Math.max(reply.lastIndexOf('}'), reply.lastIndexOf(']'))
  if (a >= 0 && b > a) tries.push(reply.slice(a, b + 1))
  for (const t of tries) {
    try {
      return JSON.parse(t.trim())
    } catch {
      // 下一种
    }
  }
  return undefined
}

/** 读回答：编号不对、step 不认识的那句去掉；一句都没有（或回的是 []）给空的 nodes；读不出来是 null */
export function parseTimeline(reply: string, n: number): TimelineAnswer | null {
  const x = jsonValue(reply)
  if (x === undefined) return null
  if (Array.isArray(x)) return { now: '', nodes: [] }
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const nodes: TimelineAnswer['nodes'] = []
  for (const y of Array.isArray(o.nodes) ? o.nodes : []) {
    if (!y || typeof y !== 'object') continue
    const r = y as Record<string, unknown>
    const l = idx(r.l, n)
    const step = STEP_OF[String(r.step ?? '')]
    if (l < 0 || !step || nodes.some((z) => z.l === l)) continue
    const rep = idx(r.replaces, n)
    nodes.push({ l, step, ...(rep >= 0 && rep !== l ? { replaces: rep } : {}), who: cut(r.who, 12), says: cut(r.says, SAYS_MAX) })
  }
  for (const z of nodes) if (z.replaces !== undefined && !nodes.some((w) => w.l === z.replaces)) delete z.replaces
  // 「当前：」界面上长了换行不截：多给几个字的余地，超了才在标点处截
  return { now: cut(o.now, NOW_MAX + 8), nodes }
}
