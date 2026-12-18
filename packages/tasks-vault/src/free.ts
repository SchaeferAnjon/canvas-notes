/**
 * 一天里哪些时间空着（从画布今日 shared/ai-plan.ts 挪来，task-4wcw1）：AI 排进空着的时间、命令 canvas-today 的 agenda 都用这一份。
 * 纯函数，界面也用。
 */
import { type ISODate, minutesOf } from '@cn/tasks'

/** 一天里能排的钟点（照原型 08:00 到 21:00） */
export const DAY_FROM = 8 * 60
export const DAY_TO = 21 * 60
/** 没写多长的待办按多长算（分钟） */
export const DEFAULT_LEN = 60

export interface SchedCandidate {
  key: string
  title: string
  date: ISODate
  /** 3 高 2 中 1 低 0 没设 */
  prio: number
}

/** 占着的一段（日程、有钟点的待办）：哪天、从几点到几点（分钟） */
export interface Busy {
  date: ISODate
  from: number
  to: number
  title: string
}

export interface Slot {
  key: string
  date: ISODate
  time: string
  minutes: number
}

export const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

export const overlap = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from < b.to && b.from < a.to

/** 照原型 freeSlots 的排法（测试用的假 AI 照它答）：今天从现在往后取整到半点再加半小时、明天从 9 点，一件 60 分钟，避开占着的 */
export function freeSlots(cands: SchedCandidate[], busy: Busy[], now: { date: ISODate; time: string }): Slot[] {
  const out: Slot[] = []
  const taken: Busy[] = [...busy]
  for (const c of [...cands].sort((a, b) => b.prio - a.prio).slice(0, 4)) {
    let s = c.date === now.date ? Math.ceil(minutesOf(now.time) / 30) * 30 + 30 : 9 * 60
    s = Math.max(s, DAY_FROM)
    while (taken.some((b) => b.date === c.date && overlap(b, { from: s, to: s + DEFAULT_LEN }))) s += 30
    if (s + DEFAULT_LEN > DAY_TO) continue
    taken.push({ date: c.date, from: s, to: s + DEFAULT_LEN, title: c.title })
    out.push({ key: c.key, date: c.date, time: hm(s), minutes: DEFAULT_LEN })
  }
  return out
}

/** 一段空着的时间 */
export interface FreeSpan {
  from: string
  to: string
  minutes: number
}

/** 这一天 08:00 到 21:00 减去占着的，剩下不短于 min 分钟的几段（规格第 5.3 节 agenda 的 free） */
export function freeSpans(date: ISODate, busy: readonly Busy[], min = 0): FreeSpan[] {
  const spans = busy
    .filter((b) => b.date === date && b.to > DAY_FROM && b.from < DAY_TO)
    .map((b) => ({ from: Math.max(b.from, DAY_FROM), to: Math.min(b.to, DAY_TO) }))
    .sort((a, b) => a.from - b.from)
  const out: FreeSpan[] = []
  let at = DAY_FROM
  for (const s of spans) {
    if (s.from > at && s.from - at >= min) out.push({ from: hm(at), to: hm(s.from), minutes: s.from - at })
    at = Math.max(at, s.to)
  }
  if (DAY_TO > at && DAY_TO - at >= min) out.push({ from: hm(at), to: hm(DAY_TO), minutes: DAY_TO - at })
  return out
}
