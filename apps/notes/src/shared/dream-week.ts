/**
 * 梦游的本周小结（周记，task-k0v8u 梦游界面重新设计）：不再是 AI 写的一段话，而是 AI 一句（20 字以内）加这周每天写的几句原话。
 * AI 从这周改过的行里挑、按编号引，软件逐字核对（对不上作废）；每句挂出处号码（全篇按出现顺序 1 起），后面小字是哪篇。
 * 问 AI 的话、读回答、拼 md 在这里（不依赖 Electron 和 Node）；这周改过哪几行（git blame）、写文件在 main/dream.ts。
 *
 * md 的写法（出处号码、<small> 和词条页同一套，shared/wiki-entry.ts）：
 *
 *   ---
 *   by: 梦游
 *   created: 2026-11-26
 *   ---
 *   # 2026-W48 小结
 *
 *   > [!ai] 热岛论文 → 地面站；酸面包 → 72% · Claude Code · Sonnet
 *
 *   ## 11-23 周一
 *
 *   > 读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。[1](../日记/2026-11-23.md#L3) <small>2026-11-23</small>
 */
import type { DreamLine } from './api'
import { titleOf } from './layout'
import { citeMd, leadOf, quoteOk } from './wiki-entry'

/** 这周改过的一行：编号、哪天（本地日期 YYYY-MM-DD）、哪篇、第几行（1 起）、看得见的字、什么时候写的（毫秒） */
export interface WeekLine {
  n: number
  day: string
  path: string
  line: number
  text: string
  when: number
}

const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
/** 「11-23 周一」（写进文件的字，不翻） */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')} ${WEEKDAY[new Date(y, m - 1, d).getDay()]}`
}

export function weekPrompt(week: string, lines: WeekLine[]): string {
  return `命令：本周小结
周：${week}

下面是这一周改过的行，每行前面是编号、哪天、哪篇。挑出这周每天最要紧的几句原话（一天 1 到 3 句，一共不超过 8 句；没要紧的那天不挑），再写一句话说这周定下了什么（20 字以内，像「热岛论文 → 地面站；酸面包 → 72%」）。
quotes 里 n 写编号，text 一字不差从那一行里抄（可以只抄一截，不改字、不加字、不改标点）。

只输出一个 JSON 代码块：
\`\`\`json
{"say": "…", "quotes": [{"n": 3, "text": "…"}]}
\`\`\`

${lines.map((l) => `L${l.n} ${dayLabel(l.day)}《${titleOf(l.path)}》${l.text}`).join('\n')}`
}

export const isWeekPrompt = (prompt: string) => /^命令：本周小结/.test(prompt)

export interface WeekDraft {
  say: string
  cut: boolean
  /** 按天分好、按时间排好的几天（day 是「11-23 周一」） */
  days: { day: string; quotes: DreamLine[] }[]
  voided: number
}

/** 读回答：编号不对、抄的字在那一行里找不到的作废；同一行只引一次；一句也没有时 null */
export function parseWeek(reply: string, lines: WeekLine[]): WeekDraft | null {
  const blocks = [...reply.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]!).reverse()
  const a = reply.indexOf('{')
  const b = reply.lastIndexOf('}')
  if (a >= 0 && b > a) blocks.push(reply.slice(a, b + 1))
  const byN = new Map(lines.map((l) => [l.n, l]))
  for (const t of blocks) {
    let x: unknown
    try {
      x = JSON.parse(t.trim())
    } catch {
      continue
    }
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    let voided = 0
    const used = new Set<number>()
    const picked: { l: WeekLine; text: string }[] = []
    for (const q of Array.isArray(o.quotes) ? o.quotes : []) {
      const qq = (q ?? {}) as Record<string, unknown>
      const n = typeof qq.n === 'number' ? qq.n : typeof qq.n === 'string' ? Number(qq.n.replace(/^L/i, '')) : NaN
      const l = byN.get(n)
      const text = String(qq.text ?? '').trim()
      if (!l || used.has(n) || !quoteOk(l.text, text)) {
        voided++
        continue
      }
      used.add(n)
      picked.push({ l, text })
    }
    if (!picked.length) continue
    picked.sort((p, q) => p.l.when - q.l.when || p.l.n - q.l.n)
    const days: WeekDraft['days'] = []
    for (const p of picked.slice(0, 12)) {
      const label = dayLabel(p.l.day)
      let d = days.find((x) => x.day === label)
      if (!d) days.push((d = { day: label, quotes: [] }))
      d.quotes.push({ path: p.l.path, line: p.l.line, text: p.text, when: p.l.when })
    }
    const { lead, cut } = leadOf(typeof o.say === 'string' ? o.say : '')
    return { say: lead, cut, days, voided }
  }
  return null
}

/** 周记文件的 md（page：周记自己的路径，出处号码按它写相对路径） */
export function weekMarkdown(page: string, o: { week: string; created: string; say: string; by: string; days: WeekDraft['days'] }): string {
  // 不翻：写进文件的格式
  const out = ['---', 'by: 梦游', `created: ${o.created}`, '---', `# ${o.week} 小结`, '', `> [!ai] ${o.say}${o.by ? ` · ${o.by}` : ''}`]
  let n = 0
  for (const d of o.days) {
    out.push('', `## ${d.day}`)
    for (const q of d.quotes) out.push('', `> ${q.text}${citeMd(page, q.path, q.line, ++n)} <small>${titleOf(q.path).replace(/[<>]/g, '')}</small>`)
  }
  return out.join('\n') + '\n'
}

/**
 * 测试用：样本库（demo 那份，task-k0v8u）照 demo 挑四句、写「热岛论文 → 地面站；酸面包 → 72%」；
 * 别的库每天挑第一行，说「这周 N 天有记录」
 */
export function fakeWeek(prompt: string): string {
  const lines = [...prompt.matchAll(/^L(\d+) (\S+ \S+)《(.+?)》(.*)$/gm)].map((m) => ({ n: Number(m[1]), day: m[2]!, title: m[3]!, text: m[4]! }))
  // ui-text-keep-start：样本库笔记的原话
  const demo: [string, string][] = [
    ['读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。', '读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。'],
    ['周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。', '先用地面气象站的数据跑基线。'],
    ['下午烤了一炉，照着酸面包配方把水量降到 72%。', '照着酸面包配方把水量降到 72%。'],
    ['站点数据下好了，37 个站，缺 3 个站的夏天。', '站点数据下好了，37 个站，缺 3 个站的夏天。'],
  ]
  // ui-text-keep-end
  const hits = demo.map(([line, text]) => ({ l: lines.find((x) => x.text === line), text })).filter((h) => h.l)
  if (hits.length === demo.length) return '```json\n' + JSON.stringify({ say: '热岛论文 → 地面站；酸面包 → 72%', quotes: hits.map((h) => ({ n: h.l!.n, text: h.text })) }) + '\n```'
  const days = [...new Set(lines.map((l) => l.day))]
  const quotes = days.map((d) => lines.find((l) => l.day === d)!).map((l) => ({ n: l.n, text: l.text }))
  return '```json\n' + JSON.stringify({ say: `这周 ${days.length} 天有记录`, quotes }) + '\n```'
}
