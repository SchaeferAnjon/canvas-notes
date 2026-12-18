/**
 * 日程行和系统日历「画布今日」双向同步的规矩（规格 task-4wcw1 第 12 节「日历」，照 mirror.ts 提醒事项那一套）。纯函数：
 * 读写日历的是画布今日的 Swift 小助手，写回笔记那一行（只改那几个字）由调用的人做（applyEventWriteBacks 改一篇的字）。
 *
 * - 只写 iCloud 下名为「画布今日」或「Canvas Today」的日历；别的日历只读显示，不收、不改。
 * - 日程网址写 canvas-today://event/<编号>；另记 calendarItemExternalIdentifier（几台设备一样）和 eventIdentifier（换日历会变）。
 * - 三方比（笔记现在、日历现在、上次同步完）：后改的为准；相差不到一分钟以笔记为准并提示。
 * - 笔记删：日历跟着删（重复的整个系列）。日历删：隔一分钟两次都不在才删笔记那一行，进「最近删除」；
 *   查不到时调用的人先按记着的 eventIdentifier 查一次（不受日期范围限制），找到就是改期。
 * - 一次少 5 条以上且超过一半：不当删除，放回去并提示。日历整个没了：调用的人重建日历、清掉记录，全部放回。第一次同步只添加不删。
 * - 日历里新建的（没有我们的网址）：收进 收件箱/待办.md，编号照外部编号算。有参与者的（邀请）不收不改，只显示带小锁；
 *   写不出的重复规则（每月第二个周二这种）不收，只显示。
 * - 重复日程只改一天：日历里单改的那一次（detached）→ 笔记原行加 [除了:: 那天]、另写一行 [原为:: 编号 那天]；
 *   笔记里另写的那一行 → 日历里只改那一次（thisEvent）。改整个系列用 futureEvents。
 */
import { addDays, toDays } from './dates'
import { hashId } from './edit'
import { detachOccurrence, type EventLine, newEventLine, occurrenceId, parseEventLine, setEventId, setEventLocation, setEventTitle, setEventWhen } from './event'
import { appendLines, editLine, lineAt, splitLines } from './file'
import { sourceLine } from './mirror'
import { type RecurRule, repeatFromRule, ruleKey, ruleOf } from './rem-import'

/** 我们写的那个日历叫什么（两种名字都认） */
export const CAL_NAMES = ['画布今日', 'Canvas Today'] as const

export const eventUrl = (id: string): string => `canvas-today://event/${id}`
const EV_RE = /canvas-today:\/\/event\/([A-Za-z0-9_-]+)/

/** 这个日程是不是我们写的、是哪一条（网址读不到时看备注最后一行） */
export function idFromEvent(url: string | null | undefined, notes: string | null | undefined): string | null {
  for (const s of [url, notes]) {
    const m = s ? EV_RE.exec(s) : null
    if (m) return m[1]!
  }
  return null
}

/** 日历里的一个日程（小助手读出来的；重复的整个系列一条，单改过的那一次另一条带 occurrence） */
export interface CalItem {
  /** eventIdentifier（系列的；换了日历会变） */
  eid: string
  /** calendarItemExternalIdentifier（几台设备一样） */
  external: string | null
  url: string | null
  title: string
  allDay: boolean
  /** 全天：「2026-12-20」；定时：「2026-12-18T14:00」（重复的是第一次） */
  start: string
  /** 全天：最后一天（含）；定时：结束钟点 */
  end: string
  location: string | null
  notes: string | null
  rules: RecurRule[]
  /** 有参与者（别人发来的邀请、自己发出的会议）：只显示，不收不改 */
  attendees: boolean
  created: number
  modified: number
  /** 单改过的那一次：原来是哪一天 */
  occurrence?: string | null
  /** 在哪个日历（calendarIdentifier；按编号补查到的要看是不是还在「画布今日」里） */
  calendar?: string
}

/** 写进日历的那几样 */
export interface CalFields {
  title: string
  allDay: boolean
  start: string
  end: string
  location: string | null
  notes: string
  url: string
  rules: RecurRule[]
}

/** 笔记里的一行日程（调用的人从扫出来的行取） */
export interface EventSource {
  id: string | null
  ev: EventLine
  path: string
  /** 第几行，从 0 数 */
  line: number
  /** 那篇笔记最后改的时候（毫秒） */
  modified: number
}

export interface CalBase {
  eid: string
  external: string | null
  title: string
  /** whenKey */
  when: string
  location: string | null
  rules: string
  notes: string
  at: number
  /** 单改的那一次：原来是哪天（同步时按 eid + 这天找） */
  occurrence?: string
  /** 头一次发现不见的时候 */
  missing?: number
}

export type EventWriteBack =
  | { op: 'evAssignId'; path: string; line: number; title: string; id: string }
  | { op: 'evSet'; id: string; path: string; line: number; title: string; set: { title?: string; when?: { start: string; end: string; allDay: boolean }; location?: string | null } }
  | { op: 'trash'; id: string; path: string; line: number; title: string }
  /** 日历里只改了重复日程的一天：原行加 [除了::]，下面写一行那一天 */
  | { op: 'evDetach'; id: string; path: string; line: number; title: string; date: string; set: { title: string; when: { start: string; end: string; allDay: boolean }; location: string | null } }
  /** 日历里新建的：加进 收件箱/待办.md */
  | { op: 'evClaim'; id: string; path: string; title: string; text: string }

export type CalNotice = { kind: 'deleted'; id: string; title: string } | { kind: 'conflict'; id: string; title: string } | { kind: 'massGone'; n: number }

export interface CalPlan {
  create: { id: string; fields: CalFields }[]
  /** span：this 只改那一次（occurrence 那天），future 改整个系列 */
  update: { id: string; eid: string; occurrence?: string; span: 'this' | 'future'; patch: Partial<CalFields> }[]
  remove: { id: string; eid: string; occurrence?: string; span: 'this' | 'future' }[]
  /** 笔记里另写的单改那一天：日历里那个系列的那一次改成这样 */
  detach: { id: string; eid: string; date: string; fields: CalFields }[]
  writeBack: EventWriteBack[]
  base: Map<string, CalBase | null>
  notices: CalNotice[]
}

export interface CalInput {
  events: EventSource[]
  /** 「画布今日」日历里现在的（含调用的人按 eid 补查到的） */
  items: CalItem[]
  base: Record<string, CalBase>
  now: number
  /** 回到笔记那一行的链接 */
  noteUrl: (path: string, line: number) => string
  /** 日历里新建的收进哪一篇 */
  inbox: string
  /** 日历里不见了隔多久再看一次还不在才算删了（毫秒，默认 60 秒；端到端测试调短） */
  goneAfter?: number
}

const MASS = 5
const CLOSE = 60_000
const GONE_AFTER = 60_000

const when = (ev: EventLine) => (ev.allDay ? { start: ev.date, end: ev.endDate, allDay: true } : { start: `${ev.date}T${ev.start}`, end: `${ev.endDate}T${ev.end}`, allDay: false })
export const whenKey = (w: { start: string; end: string; allDay: boolean }): string => `${w.allDay ? 'all' : 'time'}|${w.start}|${w.end}`
const itemWhen = (r: CalItem) => ({ start: r.start, end: r.end, allDay: r.allDay })

/** 一行日程在日历里的样子：标题、起止、地点、重复规则；备注写来自哪篇、回笔记的链接、网址 */
export function calFields(s: EventSource, noteUrl: (path: string, line: number) => string): CalFields {
  const id = s.ev.origin ? s.id! : (s.id ?? '')
  const rule = s.ev.origin ? null : ruleOf(s.ev.repeat)
  return {
    title: s.ev.title.trim() || '（没写名字）',
    ...when(s.ev),
    location: s.ev.location,
    notes: [sourceLine(s.path), noteUrl(s.path, s.line + 1), eventUrl(id)].join('\n'),
    url: eventUrl(id),
    rules: rule ? [rule] : [],
  }
}

/** 日历里新建的那个日程给什么编号：照外部编号算（几台设备一样），取不到用建的时候 */
export const claimEventId = (r: CalItem): string => hashId(r.external ? `ext\n${r.external}` : `created\n${r.created}\n${r.eid}`)

/** 日历里的这个日程能不能收进笔记：没有参与者、不是单改的那一次、重复规则写得出 */
export function claimable(r: CalItem): boolean {
  if (r.attendees || r.occurrence) return false
  if (r.rules.length > 1) return false
  return !r.rules.length || repeatFromRule(r.rules[0]!) !== null
}

/** 日历里新建的写成哪一行 */
export function claimEventLine(r: CalItem, id: string): string {
  const repeat = r.rules[0] ? repeatFromRule(r.rules[0]) : null
  const s = r.allDay ? { date: r.start, endDate: r.end } : { date: r.start.slice(0, 10), endDate: r.end.slice(0, 10), start: r.start.slice(11, 16), end: r.end.slice(11, 16) }
  return newEventLine({ title: r.title.replace(/[\r\n]+/g, ' ').trim() || '（没写名字）', ...s, location: r.location, repeat, id })
}

const later = (note: number, cal: number): 'note' | 'cal' | null => (cal - note > CLOSE ? 'cal' : note - cal > CLOSE ? 'note' : null)

/** 写进日历以后记下的样子（新建的、单改那一次的，调用的人拿到 eid 后记） */
export const calBase = (f: CalFields, eid: string, external: string | null, at: number, occurrence?: string): CalBase => ({
  eid,
  external,
  title: f.title,
  when: whenKey(f),
  location: f.location,
  rules: ruleKey(f.rules),
  notes: f.notes,
  at,
  ...(occurrence ? { occurrence } : {}),
})

export function planCal(inp: CalInput): CalPlan {
  const out: CalPlan = { create: [], update: [], remove: [], detach: [], writeBack: [], base: new Map(), notices: [] }
  const base = inp.base
  // 笔记这边：有编号的按编号；没编号的补一个固定的（路径、标题、日子算）
  const byId = new Map<string, EventSource>()
  const same = new Map<string, number>()
  for (const s of inp.events) {
    if (s.id) {
      if (!byId.has(s.id)) byId.set(s.id, s)
      continue
    }
    const k = `${s.path}\n${s.ev.title}\n${s.ev.date}`
    const n = same.get(k) ?? 0
    same.set(k, n + 1)
    out.writeBack.push({ op: 'evAssignId', path: s.path, line: s.line, title: s.ev.title, id: hashId(`event\n${k}${n ? `\n${n}` : ''}`) })
  }
  // 日历这边：我们写的按网址里的编号；同一编号几个（两台设备各建了一个）：留先建的
  const cal = new Map<string, CalItem>()
  const dupes: CalItem[] = []
  for (const r of [...inp.items].sort((a, b) => a.created - b.created || (a.eid < b.eid ? -1 : 1))) {
    const id = idFromEvent(r.url, r.notes)
    if (!id) continue
    if (r.attendees) continue
    const had = cal.get(id)
    // 系列和单改的那一次网址一样（日历里刚单改、还没改过网址）：单改的那一次另算
    if (had && !r.occurrence && !had.occurrence) dupes.push(r)
    else if (had && r.occurrence && !had.occurrence) cal.set(`${id}@${r.occurrence}`, r)
    else if (!had) cal.set(id, r)
  }
  for (const r of dupes) out.remove.push({ id: idFromEvent(r.url, r.notes)!, eid: r.eid, span: 'future' })

  const baseIds = Object.keys(base)
  const vanished = baseIds.filter((id) => !cal.has(id))
  const massVanish = vanished.length >= MASS && vanished.length * 2 > baseIds.length
  if (massVanish) out.notices.push({ kind: 'massGone', n: vanished.length })

  // 日历里新建的、没有我们网址的：收进笔记
  const claimed = new Set<string>()
  for (const r of inp.items) {
    if (idFromEvent(r.url, r.notes) || !claimable(r)) continue
    const id = claimEventId(r)
    if (byId.has(id) || claimed.has(id)) {
      // 笔记里已经有了（另一台收进来的、Git 已经同步过来）：只补网址
      out.update.push({ id, eid: r.eid, span: 'future', patch: { url: eventUrl(id) } })
      continue
    }
    claimed.add(id)
    const text = claimEventLine(r, id)
    out.writeBack.push({ op: 'evClaim', id, path: inp.inbox, title: r.title, text })
    const ev = parseEventLine(text)!
    const f = calFields({ id, ev, path: inp.inbox, line: 0, modified: inp.now }, inp.noteUrl)
    out.update.push({ id, eid: r.eid, span: 'future', patch: { url: f.url, notes: f.notes } })
    out.base.set(id, calBase(f, r.eid, r.external, inp.now))
  }

  const ids = new Set<string>([...baseIds, ...byId.keys(), ...[...cal.keys()].filter((k) => !k.includes('@'))])
  for (const id of ids) {
    if (claimed.has(id)) continue
    const v = byId.get(id) ?? null
    const r = cal.get(id) ?? null
    const b = base[id] ?? null
    if (!b) {
      if (v && !r) {
        if (v.ev.origin) single(id, v)
        else out.create.push({ id, fields: calFields(v, inp.noteUrl) })
      } else if (v && r) adopt(id, v, r)
      continue
    }
    if (!v) {
      if (r) out.remove.push({ id, eid: r.eid, ...(r.occurrence ? { occurrence: r.occurrence, span: 'this' as const } : { span: 'future' as const }) })
      out.base.set(id, null)
      continue
    }
    if (!r) {
      if (massVanish) {
        out.base.set(id, null)
        if (v.ev.origin) single(id, v)
        else out.create.push({ id, fields: calFields(v, inp.noteUrl) })
      } else if (b.missing !== undefined && inp.now - b.missing >= (inp.goneAfter ?? GONE_AFTER)) {
        out.base.set(id, null)
        out.writeBack.push({ op: 'trash', id, path: v.path, line: v.line, title: v.ev.title })
        out.notices.push({ kind: 'deleted', id, title: v.ev.title })
      } else out.base.set(id, { ...b, missing: b.missing ?? inp.now })
      continue
    }
    merge(id, v, r, b)
  }

  // 日历里单改了重复日程的一天（网址还是系列的）：笔记里拆出那一天
  for (const [k, r] of cal) {
    if (!k.includes('@')) continue
    const sid = k.slice(0, k.indexOf('@'))
    const v = byId.get(sid)
    const date = r.occurrence!
    const one = occurrenceId(sid, date)
    if (!v || !v.ev.repeat || byId.has(one)) continue
    const w = itemWhen(r)
    out.writeBack.push({ op: 'evDetach', id: sid, path: v.path, line: v.line, title: v.ev.title, date, set: { title: r.title, when: w, location: r.location } })
    const ev: EventLine = { ...v.ev, ...toWhenEv(w), title: r.title, location: r.location, repeat: null, except: [], origin: { id: sid, date }, id: one }
    const f = calFields({ id: one, ev, path: v.path, line: v.line + 1, modified: inp.now }, inp.noteUrl)
    out.update.push({ id: one, eid: r.eid, occurrence: date, span: 'this', patch: { url: eventUrl(one), notes: f.notes } })
    out.base.set(one, calBase(f, r.eid, r.external, inp.now, date))
  }

  /** 笔记里单改的那一天（[原为:: 编号 那天]）：日历里那个系列的那一次改成这样 */
  function single(id: string, v: EventSource) {
    const o = v.ev.origin!
    const series = base[o.id] ?? null
    const sr = cal.get(o.id)
    const eid = sr?.eid ?? series?.eid
    if (!eid) return
    const f = calFields(v, inp.noteUrl)
    out.detach.push({ id, eid, date: o.date, fields: f })
  }

  /** 认领一个没记过的（另一台设备写的、本机记录丢了）：笔记为准 */
  function adopt(id: string, v: EventSource, r: CalItem) {
    const want = calFields(v, inp.noteUrl)
    const patch = diff(r, want)
    if (Object.keys(patch).length) out.update.push({ id, eid: r.eid, ...(r.occurrence ? { occurrence: r.occurrence, span: 'this' as const } : { span: 'future' as const }), patch })
    out.base.set(id, calBase(want, r.eid, r.external, inp.now, r.occurrence ?? undefined))
  }

  function diff(r: CalItem, want: CalFields): Partial<CalFields> {
    const p: Partial<CalFields> = {}
    if (r.title !== want.title) p.title = want.title
    if (whenKey(itemWhen(r)) !== whenKey(want)) Object.assign(p, { start: want.start, end: want.end, allDay: want.allDay })
    if ((r.location ?? null) !== want.location) p.location = want.location
    if (r.url !== want.url) p.url = want.url
    if (!r.occurrence && ruleKey(r.rules) !== ruleKey(want.rules)) p.rules = want.rules
    if (r.notes !== want.notes) p.notes = want.notes
    return p
  }

  /** 三方比 */
  function merge(id: string, v: EventSource, r: CalItem, b: CalBase) {
    const want = calFields(v, inp.noteUrl)
    const who = later(v.modified, r.modified)
    const patch: Partial<CalFields> = {}
    const set: Extract<EventWriteBack, { op: 'evSet' }>['set'] = {}
    let conflict = false
    // 标题
    let title = want.title
    const nT = want.title !== b.title
    const cT = r.title !== b.title
    if (cT && (!nT || who === 'cal') && r.title !== want.title) {
      title = r.title
      set.title = r.title
    } else if (nT && cT && r.title !== want.title && !who) conflict = true
    if (r.title !== title) patch.title = title
    // 时间
    const rw = itemWhen(r)
    let wk = whenKey(want)
    const nW = wk !== b.when
    const cW = whenKey(rw) !== b.when
    if (cW && (!nW || who === 'cal') && whenKey(rw) !== wk) {
      wk = whenKey(rw)
      set.when = rw
    } else if (nW && cW && whenKey(rw) !== wk && !who) conflict = true
    if (whenKey(rw) !== wk) Object.assign(patch, { start: want.start, end: want.end, allDay: want.allDay })
    // 地点
    let loc = want.location
    const nL = want.location !== b.location
    const cL = (r.location ?? null) !== b.location
    if (cL && (!nL || who === 'cal') && (r.location ?? null) !== want.location) {
      loc = r.location ?? null
      set.location = loc
    }
    if ((r.location ?? null) !== loc) patch.location = loc
    // 重复规则、备注、网址：笔记为准
    if (!r.occurrence && ruleKey(want.rules) !== b.rules) patch.rules = want.rules
    if (want.notes !== b.notes) patch.notes = want.notes
    if (r.url !== want.url) patch.url = want.url
    if (conflict) out.notices.push({ kind: 'conflict', id, title })
    if (Object.keys(set).length) out.writeBack.push({ op: 'evSet', id, path: v.path, line: v.line, title: v.ev.title, set })
    if (Object.keys(patch).length) out.update.push({ id, eid: r.eid, ...(r.occurrence ? { occurrence: r.occurrence, span: 'this' as const } : { span: 'future' as const }), patch })
    out.base.set(id, { eid: r.eid, external: r.external, title, when: wk, location: loc, rules: r.occurrence ? b.rules : ruleKey(want.rules), notes: want.notes, at: inp.now, ...(r.occurrence ? { occurrence: r.occurrence } : {}) })
  }

  return out
}

/** 按编号找那一行（先看原来的行号） */
function findEvent(text: string, id: string, line: number, title?: string): number | null {
  const ok = (n: number) => {
    const ev = parseEventLine(lineAt(text, n) ?? '')
    return !!ev && ev.id === id && (title === undefined || ev.title === title)
  }
  if (ok(line)) return line
  const n = splitLines(text).length
  for (let i = 0; i < n; i++) if (ok(i)) return i
  return null
}

/** 日历的起止 → 日程行里那几样（allDay、日子、钟点） */
function toWhenEv(w: { start: string; end: string; allDay: boolean }): Pick<EventLine, 'allDay' | 'date' | 'endDate' | 'start' | 'end'> {
  return w.allDay ? { allDay: true, date: w.start, endDate: w.end, start: null, end: null } : { allDay: false, date: w.start.slice(0, 10), endDate: w.end.slice(0, 10), start: w.start.slice(11, 16), end: w.end.slice(11, 16) }
}

const toWhen = (w: { start: string; end: string; allDay: boolean }) =>
  w.allDay ? { date: w.start, endDate: w.end } : { date: w.start.slice(0, 10), endDate: w.end.slice(0, 10), start: w.start.slice(11, 16), end: w.end.slice(11, 16) }

/**
 * 同步要写回笔记的几样改进这一篇（trash 由调用的人连「最近删除」一起写，这里跳过）。找不到那一行的放进 missing
 */
export function applyEventWriteBacks(text: string, wbs: EventWriteBack[]): { text: string; applied: EventWriteBack[]; missing: EventWriteBack[] } {
  let out = text
  const applied: EventWriteBack[] = []
  const missing: EventWriteBack[] = []
  for (const w of wbs) {
    if (w.op === 'trash') continue
    if (w.op === 'evClaim') {
      if (!out.includes(`🆔 ${w.id}`)) out = appendLines(out, [w.text]).text
      applied.push(w)
      continue
    }
    if (w.op === 'evAssignId') {
      const ok = (n: number) => {
        const ev = parseEventLine(lineAt(out, n) ?? '')
        return !!ev && !ev.id && ev.title === w.title
      }
      let n: number | null = ok(w.line) ? w.line : null
      if (n === null) for (let i = 0; i < splitLines(out).length && n === null; i++) if (ok(i)) n = i
      if (n === null) {
        missing.push(w)
        continue
      }
      out = editLine(out, n, (l) => setEventId(l, w.id))
      applied.push(w)
      continue
    }
    const n = findEvent(out, w.id, w.line)
    if (n === null) {
      missing.push(w)
      continue
    }
    if (w.op === 'evSet') {
      out = editLine(out, n, (l) => {
        let x = l
        if (w.set.title !== undefined) x = setEventTitle(x, w.set.title)
        if (w.set.when) x = setEventWhen(x, toWhen(w.set.when))
        if (w.set.location !== undefined) x = setEventLocation(x, w.set.location)
        return x
      })
    } else if (w.op === 'evDetach') {
      const cur = lineAt(out, n)!
      const ev = parseEventLine(cur)!
      const span = toDays(ev.endDate) - toDays(ev.date)
      const t = toWhen(w.set.when)
      const d = detachOccurrence(cur, w.date, { title: w.set.title, ...t, endDate: t.endDate ?? addDays(t.date, span), location: w.set.location })
      if (!d) {
        missing.push(w)
        continue
      }
      out = editLine(out, n, () => d.line)
      const lines = splitLines(out)
      const eol = lines[n]!.endsWith('\r') ? '\r\n' : '\n'
      const at = lines.slice(0, n + 1).reduce((a, l) => a + l.length + 1, 0)
      out = out.slice(0, at) + d.single + eol + out.slice(at)
    }
    applied.push(w)
  }
  return { text: out, applied, missing }
}

/** 日历里的这一条能不能在画布今日里拖动改（我们写的、没有参与者） */
export const calEditable = (r: { url: string | null; notes: string | null; attendees: boolean }): boolean => !r.attendees && idFromEvent(r.url, r.notes) !== null

/** 系统读日历时跳过的：「画布今日」日历里带我们编号的（笔记里已经有那一行，画布今日直接画笔记里的） */
export const ownEvent = (r: { url: string | null; notes: string | null; attendees: boolean }): boolean => calEditable(r)

