/**
 * 日程行（规格 task-4wcw1 第 10 节）：笔记里不用打勾、有起止时间的一行，同步进系统日历的「画布今日」日历。
 *   - 📅 2026-12-18 14:00–15:00 组会 [地点:: 3 号楼 201] 🔔 提前10分钟 🔁 每周五 🆔 b0g23f
 *   - 📅 2026-12-20 全天 搬家 🆔 c1d2e3
 *   - 📅 2026-12-18 22:00 – 2026-12-19 06:00 夜班 🆔 f4g5h6
 *   - 📅 2026-12-20 – 2026-12-22 全天 旅行
 * 认的条件：列表项开头就是 📅，没有方框；日子后面必须有起止时间或「全天」。只有日子、只有开始钟点的行不认，原样留着。
 * 连接号写「–」，读的时候也认「-」和「到」。结束钟点不晚于开始钟点（「22:00–06:00」）算第二天结束。
 * 重复日程只改一天：原行加 [除了:: 2026-12-25]（几天用「, 」隔开），那一天另写一行记 [原为:: b0g23f 2026-12-25]。
 * 时间后面那一段（标题和行尾的 🔔 🔁 🆔、Dataview 的 [键:: 值]）和待办行同一套认法、同一套改法：
 * 拼成一行假的「- [ ] …」交给 line.ts / edit.ts，再把位置挪回来，不另写一份。
 * 不是待办：parseTaskLine、scanTasks 不认它，画布今日原样跳过（test/event.test.ts 守着）。
 */
import { addDays, isISODate, normTime, toDays, type ISODate } from './dates'
import { hashId, setId, setRemind, setRepeat, setTitle } from './edit'
import { EMOJI, type Field, parseTaskLine, type TaskLine } from './line'
import { parseRepeat, nextDate } from './recur'

export interface EventLine {
  /** 引用块的「> 」 */
  quote: string
  indent: string
  bullet: string
  allDay: boolean
  /** 开始那天 */
  date: ISODate
  /** 结束那天（全天的是最后一天，含这一天；跨夜的是第二天） */
  endDate: ISODate
  /** 开始、结束钟点（全天的是 null） */
  start: string | null
  end: string | null
  title: string
  location: string | null
  remind: string | null
  repeat: string | null
  id: string | null
  /** 重复日程跳过的那几天 */
  except: ISODate[]
  /** 重复日程里单改的一天：原来是哪一条的哪一天 */
  origin: { id: string; date: ISODate } | null
  /** 「📅」后面时间那一段在这一行里的位置（改时间只换这一段） */
  whenStart: number
  whenEnd: number
  titleStart: number
  titleEnd: number
  /** 行尾的记号，位置是在这一行里的 */
  fields: Field[]
}

/** 「全天」：写进日程行的字（ui-text-keep：文件格式，iPhone、iPad 照着认） */
export const ALL_DAY = '全天'
/** Dataview 键：地点、除了、原为（文件格式，不跟界面语言） */
export const EV_KEYS = { location: '地点', except: '除了', origin: '原为' } as const

const DATE = '(\\d{4}-\\d{2}-\\d{2})'
const TIME = '(\\d{1,2}[:：]\\d{2})'
const DASH = '[ \\t]*(?:–|—|-|到)[ \\t]*'
const HEAD = /^((?:[ \t]*>[ \t]?)*)([ \t]*)([-*+])[ \t]+📅️?[ \t]*/u
/** 时间那一段的几种写法，后面要么是空白要么是行尾 */
const WHENS: { re: RegExp; kind: 'day' | 'days' | 'time' | 'span' }[] = [
  { kind: 'span', re: new RegExp(`^${DATE}[ \\t]+${TIME}${DASH}${DATE}[ \\t]+${TIME}(?=[ \\t]|$)`, 'u') },
  { kind: 'time', re: new RegExp(`^${DATE}[ \\t]+${TIME}${DASH}${TIME}(?=[ \\t]|$)`, 'u') },
  { kind: 'days', re: new RegExp(`^${DATE}${DASH}${DATE}[ \\t]+${ALL_DAY}(?=[ \\t]|$)`, 'u') },
  { kind: 'day', re: new RegExp(`^${DATE}[ \\t]+${ALL_DAY}(?=[ \\t]|$)`, 'u') },
]

/** 假待办行的开头：时间后面那一段接在它后面交给 parseTaskLine */
const FAKE = '- [ ] '

interface Split {
  /** 这一行到标题之前（含时间那一段和后面的空白） */
  head: string
  /** 拼成的假待办行 */
  fake: string
}

function splitEvent(line: string): (Split & { ev: EventLine }) | null {
  const h = HEAD.exec(line)
  if (!h) return null
  const whenStart = h[0].length
  const rest = line.slice(whenStart)
  let m: RegExpExecArray | null = null
  let kind: (typeof WHENS)[number]['kind'] | null = null
  for (const w of WHENS) {
    m = w.re.exec(rest)
    if (m) {
      kind = w.kind
      break
    }
  }
  if (!m || !kind) return null
  let date: string
  let endDate: string
  let start: string | null = null
  let end: string | null = null
  if (kind === 'day') {
    date = endDate = m[1]!
  } else if (kind === 'days') {
    date = m[1]!
    endDate = m[2]!
  } else if (kind === 'time') {
    date = m[1]!
    start = normTime(m[2]!)
    end = normTime(m[3]!)
    if (!start || !end) return null
    endDate = end <= start ? addDays(date, 1) : date
  } else {
    date = m[1]!
    start = normTime(m[2]!)
    endDate = m[3]!
    end = normTime(m[4]!)
    if (!start || !end) return null
  }
  if (!isISODate(date) || !isISODate(endDate) || toDays(endDate) < toDays(date)) return null
  if (start && end && endDate === date && end <= start && kind === 'span') return null
  const whenEnd = whenStart + m[0].length
  let titleStart = whenEnd
  while (titleStart < line.length && (line[titleStart] === ' ' || line[titleStart] === '\t')) titleStart++
  const head = line.slice(0, titleStart)
  const fake = FAKE + line.slice(titleStart)
  const t = parseTaskLine(fake)!
  const shift = titleStart - FAKE.length
  const fields = t.fields.map((f) => moveField(f, shift))
  const ev: EventLine = {
    quote: h[1]!,
    indent: h[2]!,
    bullet: h[3]!,
    allDay: start === null,
    date,
    endDate,
    start,
    end,
    title: t.title,
    location: dv(t, EV_KEYS.location),
    remind: t.remind,
    repeat: t.repeat,
    id: t.id,
    except: parseExcept(dv(t, EV_KEYS.except)),
    origin: parseOrigin(dv(t, EV_KEYS.origin)),
    whenStart,
    whenEnd,
    titleStart: t.titleStart + shift,
    titleEnd: t.titleEnd + shift,
    fields,
  }
  return { head, fake, ev }
}

function moveField(f: Field, d: number): Field {
  const g: Field = { ...f, start: f.start + d, end: f.end + d, valueStart: f.valueStart + d, valueEnd: f.valueEnd + d }
  if (f.timeStart !== undefined) g.timeStart = f.timeStart + d
  if (f.timeEnd !== undefined) g.timeEnd = f.timeEnd + d
  return g
}

const dvField = (t: TaskLine, key: string): Field | undefined => t.fields.findLast((f) => f.kind === 'dv' && f.key === key.toLowerCase())
const dv = (t: TaskLine, key: string): string | null => dvField(t, key)?.value.trim() || null

function parseExcept(v: string | null): ISODate[] {
  if (!v) return []
  return [...new Set(v.split(/[,，、\s]+/).filter(isISODate))].sort()
}

function parseOrigin(v: string | null): { id: string; date: ISODate } | null {
  const m = v ? /^([A-Za-z0-9_-]+)[ \t]+(\d{4}-\d{2}-\d{2})$/.exec(v.trim()) : null
  return m && isISODate(m[2]!) ? { id: m[1]!, date: m[2]! } : null
}

/** 认一行日程；不是日程（待办、只有日子、没有起止时间）返回 null */
export const parseEventLine = (line: string): EventLine | null => splitEvent(line)?.ev ?? null

/** 列表项开头是 📅、日子后面有起止时间或「全天」 */
export const isEventLine = (line: string): boolean => splitEvent(line) !== null

/** 日程什么时候：全天的 start、end 是 null（endDate 是最后一天） */
export interface EventWhen {
  date: ISODate
  endDate?: ISODate
  start?: string | null
  end?: string | null
}

/** 时间那一段怎么写（同一天「14:00–15:00」不空格，跨天「22:00 – 2026-12-19 06:00」两边空格） */
export function formatWhen(w: EventWhen): string {
  const endDate = w.endDate ?? w.date
  if (!w.start || !w.end) return endDate === w.date ? `${w.date} ${ALL_DAY}` : `${w.date} – ${endDate} ${ALL_DAY}`
  return endDate === w.date ? `${w.date} ${w.start}–${w.end}` : `${w.date} ${w.start} – ${endDate} ${w.end}`
}

export interface NewEvent extends EventWhen {
  title: string
  indent?: string
  /** 列表记号，默认「-」 */
  bullet?: string
  location?: string | null
  remind?: string | null
  repeat?: string | null
  id?: string | null
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
/** Dataview 值里不能有方括号（会把字段截断） */
const dvValue = (s: string) => oneLine(s).replace(/[[\]]/g, '')

/** 新写一行日程（照定稿的顺序：时间、标题、地点、🔔、🔁、🆔） */
export function newEventLine(o: NewEvent): string {
  let s = `${o.indent ?? ''}${o.bullet ?? '-'} ${EMOJI.date} ${formatWhen(o)} ${oneLine(o.title)}`
  if (o.location && dvValue(o.location)) s += ` [${EV_KEYS.location}:: ${dvValue(o.location)}]`
  if (o.remind) s += ` ${EMOJI.remind} ${oneLine(o.remind)}`
  if (o.repeat) s += ` ${EMOJI.repeat} ${oneLine(o.repeat)}`
  if (o.id) s += ` ${EMOJI.id} ${o.id}`
  return s
}

/** 改时间后面那一段：拼成假待办行交给 edit.ts 改，再接回去 */
function editRest(line: string, f: (fake: string) => string): string {
  const s = splitEvent(line)
  if (!s) return line
  const next = f(s.fake)
  if (next === s.fake) return line
  if (!next.startsWith(FAKE)) throw new Error('改日程行时开头变了')
  return s.head + next.slice(FAKE.length)
}

/** 改时间：只换「📅」后面时间那一段 */
export function setEventWhen(line: string, w: EventWhen): string {
  const s = splitEvent(line)
  if (!s) return line
  const v = formatWhen(w)
  const { whenStart, whenEnd } = s.ev
  return line.slice(whenStart, whenEnd) === v ? line : line.slice(0, whenStart) + v + line.slice(whenEnd)
}

export const setEventTitle = (line: string, title: string): string => editRest(line, (l) => setTitle(l, title))
export const setEventRemind = (line: string, v: string | null): string => editRest(line, (l) => setRemind(l, v))
export const setEventRepeat = (line: string, v: string | null): string => editRest(line, (l) => setRepeat(l, v))
export const setEventId = (line: string, id: string | null): string => editRest(line, (l) => setId(l, id))

/** 设一个 Dataview 字段（[地点:: …]）：有就只换值，没有就加在别的字段后面、🔔 前面；null 拿掉 */
function setDv(fake: string, key: string, value: string | null): string {
  const t = parseTaskLine(fake)!
  const fs = t.fields.filter((f) => f.kind === 'dv' && f.key === key.toLowerCase())
  if (value === null || !value.trim()) {
    let out = fake
    for (const f of [...fs].reverse()) out = out.slice(0, f.start) + out.slice(f.end)
    return out
  }
  const v = dvValue(value)
  const f = fs[fs.length - 1]
  if (f) {
    // [键:: 值] 的值：从「::」后面到「]」前面
    const open = fake.indexOf('::', f.start) + 2
    const close = f.emoji === '[' ? fake.lastIndexOf(']', f.end) : fake.lastIndexOf(')', f.end)
    const cur = fake.slice(open, close)
    return cur.trim() === v ? fake : fake.slice(0, open) + ' ' + v + fake.slice(close)
  }
  const later = t.fields.find((x) => x.kind !== 'dv')
  const at = later ? later.start : (t.fields[t.fields.length - 1]?.end ?? t.titleEnd)
  const gap = at < fake.length && !/\s/.test(fake[at]!) ? ' ' : ''
  return fake.slice(0, at) + ` [${key}:: ${v}]` + gap + fake.slice(at)
}

export const setEventLocation = (line: string, v: string | null): string => editRest(line, (l) => setDv(l, EV_KEYS.location, v))

/** 重复日程跳过（或不再跳过）某一天 */
export function setException(line: string, date: ISODate, skip = true): string {
  const ev = parseEventLine(line)
  if (!ev) return line
  const set = new Set(ev.except)
  if (skip) set.add(date)
  else set.delete(date)
  const list = [...set].sort()
  return editRest(line, (l) => setDv(l, EV_KEYS.except, list.length ? list.join(', ') : null))
}

/** 单改的那一天的编号：照原编号和那一天算，两台设备写出同一行 */
export const occurrenceId = (id: string, date: ISODate): string => hashId(`once\n${id}\n${date}`)

/**
 * 重复日程只改一天（日历里「仅此日程」）：原行加 [除了:: 那天]，那一天另写一行（改后的样子，不带 🔁），记 [原为:: 编号 那天]。
 * 返回原行改成的样子和新的那一行（调用的人把新行插在原行下面）
 */
export function detachOccurrence(line: string, date: ISODate, change: Partial<NewEvent> = {}): { line: string; single: string } | null {
  const ev = parseEventLine(line)
  if (!ev || !ev.repeat || !ev.id) return null
  const days = toDays(ev.endDate) - toDays(ev.date)
  const single0 = newEventLine({
    indent: ev.quote + ev.indent,
    bullet: ev.bullet,
    title: change.title ?? ev.title,
    date: change.date ?? date,
    endDate: change.endDate ?? addDays(change.date ?? date, days),
    start: change.start !== undefined ? change.start : ev.start,
    end: change.end !== undefined ? change.end : ev.end,
    location: change.location !== undefined ? change.location : ev.location,
    remind: change.remind !== undefined ? change.remind : ev.remind,
    id: change.id ?? occurrenceId(ev.id, date),
  })
  const single = editRest(single0, (l) => setDv(l, EV_KEYS.origin, `${ev.id} ${date}`))
  return { line: setException(line, date), single }
}

/** 一次日程：开始、结束（全天是日子，定时是「YYYY-MM-DDTHH:MM」） */
export interface Occurrence {
  date: ISODate
  start: string
  end: string
  allDay: boolean
}

function occ(ev: EventLine, day: ISODate): Occurrence {
  const endDay = addDays(day, toDays(ev.endDate) - toDays(ev.date))
  return ev.allDay ? { date: day, start: day, end: endDay, allDay: true } : { date: day, start: `${day}T${ev.start}`, end: `${endDay}T${ev.end}`, allDay: false }
}

/**
 * from 到 to（含）之间开始的每一次（重复的按 🔁 展开，跳过 [除了:: …] 的那几天；🔁 认不出、「做完后」的只算第一次）。
 * 跨天的从 from 之前开始、延到 from 以后的也算
 */
export function occurrences(ev: EventLine, from: ISODate, to: ISODate, max = 1000): Occurrence[] {
  const span = toDays(ev.endDate) - toDays(ev.date)
  const inRange = (d: ISODate) => toDays(d) + span >= toDays(from) && toDays(d) <= toDays(to)
  const rule = ev.repeat ? parseRepeat(ev.repeat) : null
  if (!rule || rule.afterDone) return inRange(ev.date) ? [occ(ev, ev.date)] : []
  const out: Occurrence[] = []
  const skip = new Set(ev.except)
  let d = ev.date
  for (let i = 0; i < 100_000 && out.length < max && toDays(d) <= toDays(to); i++) {
    if (inRange(d) && !skip.has(d)) out.push(occ(ev, d))
    d = nextDate(rule, d, d)
  }
  return out
}
