/**
 * 每句话是哪天写的（task-k0v8u 梦游界面重新设计「每句话是哪天写的」，时间线、冲突详情、词条页靠它）：
 * 正文里自己写的时间优先，日子和钟点各自找，先找到的算：
 * ① 这一行自己带的（「2026-11-20 下午开会」「14:30 打完电话」）；
 * ② 这一行所在的标题（「## 13:05」「## 2026-11-24」，往上一层层找，比如钟点在二级标题、日子在一级标题）；
 * ③ 文件名（日记「2026-11-24」，或「组会 11.24」这种只有月日的，年份照 git 历史那一刻）。
 * 只找到钟点没有日子：日子照 git 历史；只有日子没有钟点：git 历史就是那一天用它，不是那天用那天 0 点；
 * 都没有就照 git 历史（at，那一行所在提交的作者时间，毫秒；没提交过是 0）。都查不到给 undefined。
 * 纯函数，不依赖 Electron 和 Node（iPad 版照着移植）；git 历史由主进程逐篇查好交进来（main/dream-when.ts）。
 */

interface Day {
  y?: number
  m: number
  d: number
}
interface Clock {
  h: number
  mi: number
}

const FULL_DAY = /(?<!\d)(20\d\d)\s*[-./年]\s*(\d{1,2})\s*[-./月]\s*(\d{1,2})(?!\d)\s*日?/
/** 只有月日：「11月24日」哪里都认；「11.24」「11-24」要日是两位、前后不挨着数字（「§3.2」「第 3.2 讲」不算） */
const ZH_DAY = /(?<!\d)(\d{1,2})月(\d{1,2})[日号]/
const SHORT_DAY = /(?<![\d.\-/§])(\d{1,2})[.\-/](\d{2})(?![\d.\-/:：])/
const CLOCK = /(?<![\d:：])([01]?\d|2[0-3])[:：]([0-5]\d)(?![\d:：])/

function dayIn(s: string, short: boolean): Day | null {
  const f = FULL_DAY.exec(s)
  if (f) return ok({ y: Number(f[1]), m: Number(f[2]), d: Number(f[3]) })
  const z = ZH_DAY.exec(s)
  if (z) return ok({ m: Number(z[1]), d: Number(z[2]) })
  if (!short) return null
  const m = SHORT_DAY.exec(s)
  return m ? ok({ m: Number(m[1]), d: Number(m[2]) }) : null
}
const ok = (x: Day): Day | null => (x.m >= 1 && x.m <= 12 && x.d >= 1 && x.d <= 31 ? x : null)

function clockIn(s: string): Clock | null {
  const m = CLOCK.exec(s)
  return m ? { h: Number(m[1]), mi: Number(m[2]) } : null
}

/** 文件名（不带文件夹、扩展名） */
const nameOf = (path: string) => (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '')

/** 第 i 行（0 起）往上一层层的标题：最近的先 */
function headingsAbove(lines: readonly string[], i: number): string[] {
  const out: string[] = []
  let level = 7
  let fence = false
  const fenceAt: boolean[] = []
  for (let k = 0; k < lines.length && k <= i; k++) {
    if (/^\s*(```|~~~)/.test(lines[k]!)) fence = !fence
    fenceAt[k] = fence
  }
  for (let k = i; k >= 0 && level > 1; k--) {
    if (fenceAt[k]) continue
    const h = /^(#{1,6})\s+(.*)$/.exec(lines[k]!)
    if (!h || h[1]!.length >= level) continue
    level = h[1]!.length
    out.push(h[2]!)
  }
  return out
}

/** 正文里自己写的日子、钟点（各自先找到的算）；line 是 0 起 */
export function textWhen(path: string, lines: readonly string[], line: number): { day: Day | null; clock: Clock | null } {
  let day: Day | null = null
  let clock: Clock | null = null
  const look = (s: string, short: boolean) => {
    day ??= dayIn(s, short)
    clock ??= clockIn(s)
  }
  const own = lines[line] ?? ''
  // 这一行自己是标题时它就在下面那串里，不重复看
  if (!/^#{1,6}\s/.test(own)) look(own, false)
  // 标题里「11.24」只在整个标题就是日子时认（「## 3.12 小结」是节号）
  for (const h of headingsAbove(lines, line)) look(h, /^\s*\d{1,2}[.\-/]\d{2}\s*(周.|星期.)?\s*$/.test(h))
  const name = nameOf(path)
  day ??= dayIn(name, true)
  return { day, clock }
}

const sameDay = (t: number, d: Day) => {
  const x = new Date(t)
  return x.getMonth() + 1 === d.m && x.getDate() === d.d && (d.y === undefined || x.getFullYear() === d.y)
}

/**
 * 第 line 行（0 起）是什么时候写的（毫秒，本地时间）；at 是 git 历史里那一行的作者时间（没有、没提交过给 0 或不给）。
 * 查不到给 undefined
 */
export function lineWhen(path: string, lines: readonly string[], line: number, at?: number): number | undefined {
  const blame = at && at > 0 ? at : undefined
  const { day, clock } = textWhen(path, lines, line)
  const year = (d: Day) => d.y ?? (blame ? new Date(blame).getFullYear() : undefined)
  if (day) {
    const y = year(day)
    if (y === undefined) return blame
    if (clock) return new Date(y, day.m - 1, day.d, clock.h, clock.mi).getTime()
    if (blame && sameDay(blame, { ...day, y })) return blame
    return new Date(y, day.m - 1, day.d).getTime()
  }
  if (clock && blame) {
    const b = new Date(blame)
    return new Date(b.getFullYear(), b.getMonth(), b.getDate(), clock.h, clock.mi).getTime()
  }
  return blame
}
