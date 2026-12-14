/**
 * 梦游「检查冲突」（task-k0v8u 梦游界面重新设计）问 AI 的话和读回答：同一件事先后写了不一样的说法，旧说法有一处没跟着改。
 * 一篇最近改过的笔记问一次：它改过的那几句（S）和库里讲同一件事的几句（候选），一起编成 L1、L2…，带哪篇、第几行、哪天写的。
 * AI 回：这件事叫什么（topic）、怎么变的（change「卫星 → 地面站」）、按先后排的几句（引编号，每句再抄一遍原话）、哪句没跟着改（stale）、一句话（say）。
 * 原话由软件逐字核对（main/dream-clash.ts），对不上的整件作废。纯函数，不依赖 Electron 和 Node。
 */
import { SAY_RULE } from './dream-say'

// ui-text-keep-start：给 AI 的提示词
export const CLASH_SYSTEM = '你替一个人整理笔记库，找出同一件事前后说法不一样、旧说法没跟着改的地方。只根据给你的原文判断，不编造。只输出 JSON。'
// ui-text-keep-end

/** 一句（L 几）：哪篇、第几行、哪天写的（给 AI 看的「11-24 13:05」，查不到是空串）、原话；mine 是这篇最近改过的那几句 */
export interface ClashLine {
  title: string
  line: number
  when: string
  text: string
  mine: boolean
}

export function clashPrompt(note: string, lines: ClashLine[]): string {
  const list = lines.map((l, i) => `L${i + 1}${l.mine ? '＊' : ''}《${l.title}》第 ${l.line} 行${l.when ? `（${l.when}）` : ''}：${l.text}`).join('\n')
  // ui-text-keep-start：给 AI 的提示词
  return `命令：检查冲突
  // ui-text-keep-end

下面是笔记《${note}》最近改过的几句（带 ＊ 的）和库里讲到同一件事的几句。找出这样的情况：同一件具体的事（用哪个方案、一个量是多少、定下的日子、谁负责……）先后写了不一样的说法，后来的说法已经变了，但前面某一处旧说法没跟着改，读的人会被旧的那句带错。
下面这些不算：只是两句讲的角度不同、互相补充；一句是问题、一句是答案；明显是在记录过去的想法（「当时想……」）；说法其实没变。
每件事：
- topic：这件事叫什么，10 个字以内（「组会改到哪天」「房租多少」）。
- change：怎么变的，「旧 → 新」，两边各几个字（「周三 → 周五」「3200 → 3500」）。
- lines：讲这件事的那几句，按写的先后排；每句写编号 l 和原话 quote（从那一句里一字不差抄，可以只抄能说明问题的那一截，至少 6 个字）。
- stale：没跟着改的那一句的编号（一定在 lines 里）；没有没跟着改的就不要列这件事。
- ${SAY_RULE.replace('（如「就是这篇」「这一节专讲它」）', '（如「已改到周五，会议纪要第 2 行未更新」）')}
没有这样的事就输出 []。只输出一个 JSON 代码块：
\`\`\`json
[{"topic": "…", "change": "… → …", "lines": [{"l": 1, "quote": "…"}, {"l": 3, "quote": "…"}], "stale": 3, "say": "…"}]
\`\`\`

=== 句子 ===
${list}`
}

/** 这段话是不是「检查冲突」（假 AI、日志认它） */
export const isClashPrompt = (prompt: string) => prompt.startsWith('命令：检查冲突')

export interface ClashAnswer {
  topic: string
  change: string
  /** 第几句（0 起）和 AI 抄的原话 */
  lines: { l: number; quote: string }[]
  stale: number
  say: string
}

function jsonArray(reply: string): unknown[] | null {
  const tries = [...reply.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]!).reverse()
  const a = reply.indexOf('[')
  const b = reply.lastIndexOf(']')
  if (a >= 0 && b > a) tries.push(reply.slice(a, b + 1))
  for (const t of tries) {
    try {
      const x: unknown = JSON.parse(t.trim())
      if (Array.isArray(x)) return x
    } catch {
      // 下一种
    }
  }
  return null
}

const idx = (x: unknown, n: number): number => {
  const k = typeof x === 'number' ? x : typeof x === 'string' && /^L?\d+$/i.test(x.trim()) ? Number(x.trim().replace(/^L/i, '')) : NaN
  return Number.isInteger(k) && k >= 1 && k <= n ? k - 1 : -1
}

/** 读回答：编号不对、少于两句、stale 不在里面的那件不给；一点都读不出来是 null */
export function parseClash(reply: string, n: number): ClashAnswer[] | null {
  const arr = jsonArray(reply)
  if (!arr) return null
  const out: ClashAnswer[] = []
  for (const x of arr) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    const lines: ClashAnswer['lines'] = []
    for (const y of Array.isArray(o.lines) ? o.lines : []) {
      const r = (y && typeof y === 'object' ? y : { l: y }) as Record<string, unknown>
      const l = idx(r.l, n)
      if (l >= 0 && !lines.some((z) => z.l === l)) lines.push({ l, quote: typeof r.quote === 'string' ? r.quote.trim() : '' })
    }
    const stale = idx(o.stale, n)
    const topic = typeof o.topic === 'string' ? o.topic.trim() : ''
    if (lines.length < 2 || stale < 0 || !lines.some((z) => z.l === stale) || !topic) continue
    out.push({ topic: [...topic].slice(0, 10).join(''), change: typeof o.change === 'string' ? o.change.trim().slice(0, 40) : '', lines, stale, say: typeof o.say === 'string' ? o.say.trim().slice(0, 80) : '' })
  }
  return out
}
