/**
 * 画布今日给 AI Agent 用的 12 个动作（规格 task-4wcw1 第 4、5、8、9 节）：命令 canvas-today、MCP 工具、画布今日的 today.sock
 * 都走这一份 runTool，同一个请求返回同一个 JSON。
 * 读写一律经 TaskVault（排队、改前重读、带 expect 原子写、撞上了重做）；撤销记录 undo-log.ts；先问用户、同步到提醒事项和日历、
 * 系统日历的日程交给宿主（画布今日开着时是它，没开着时是命令自己，见 AgentHost）。
 */
import { addDays, addSubtask, byWhenThenNone, moveBlock, occurrences, setEventId, appendTask, checkIn, completeTask, detachOccurrence, diffDays, editLine, habitDue, type ISODate, isISODate, keyOf, lineAt, makeId, minutesOf, newEventLine, newTaskLine, parseEventLine, parseRemind, parseRepeat, parseTaskLine, type Prio, restoreUntil, setCancelled, setDate, setDone, setDuration, setEventLocation, setEventRemind, setEventRepeat, setEventTitle, setEventWhen, setId, setPrio, setRemind, setRepeat, setTime, setTitle, splitLines, streakOf, uncheck } from '@cn/tasks'
import { prop } from '@cn/format'
import { type Busy, freeSpans } from '../free'
import { withHabitAttr } from '../habits'
import { INBOX_NOTE } from '../notes'
import { trashItems } from '../trash'
import type { TaskView } from '../types'
import { type Change, ReadOnlyError, type TaskVault } from '../vault'
import { AgentError, declined, type Lang, needsApp, accessError, say } from './errors'
import type { UndoItem, UndoLog } from './undo-log'

export type ToolName = 'status' | 'list' | 'agenda' | 'add' | 'event_add' | 'update' | 'done' | 'snooze' | 'habits' | 'habit' | 'delete' | 'undo'
export const TOOL_NAMES: readonly ToolName[] = ['status', 'list', 'agenda', 'add', 'event_add', 'update', 'done', 'snooze', 'habits', 'habit', 'delete', 'undo']
/** 只读的几个：只读权限也能用 */
export const READ_TOOLS: ReadonlySet<ToolName> = new Set(['status', 'list', 'agenda', 'habits'])

export type SyncValue = 'done' | 'pending' | 'waiting_app' | 'not_needed' | 'no_access' | 'off' | 'other_device'
export interface SyncState {
  reminders: SyncValue
  calendar: SyncValue
}

/** 系统日历里的一个日程（只读；画布今日从小助手读，命令没开应用时没有） */
export interface CalItem {
  id: string
  title: string
  /** 全天是 YYYY-MM-DD；定时是 YYYY-MM-DDTHH:MM */
  start: string
  end: string
  allDay: boolean
  calendar: string
  /** 用户在左栏藏起的日历：不显示，但算占用 */
  hidden?: boolean
}

export interface AskRequest {
  /** 显示的名字：Claude Code */
  who: string
  action: 'delete' | 'change'
  /** 每一条和它在哪（删父待办时子任务也列上） */
  items: { title: string; note: string; date?: string | null; sub?: boolean }[]
}

/** 跑一个动作要的东西：画布今日开着时由它给，没开着时命令自己拼（cli/offline） */
export interface AgentHost {
  vault: TaskVault
  lang: Lang
  now(): Date
  version: string
  device: string
  /** 谁在调：id 记进撤销记录，name 写进提交说明和询问框 */
  client: { id: string; name: string }
  access: 'read' | 'read_write'
  app: { running: boolean; window: boolean }
  undo: UndoLog
  /** 改完以后：同步到提醒事项、日历（要不要由这次改的行决定），交回同步状态 */
  sync(need: { reminders: boolean; calendar: boolean }): Promise<SyncState>
  /** 先问用户；没有窗口也没有通知可发（应用没开）是 null，返回 NEEDS_APP */
  ask: ((q: AskRequest) => Promise<boolean>) | null
  /** 提交：每次 Agent 调用单独一个提交（写之前、之后各交一次）；库正在同步时是 pending */
  flush(): Promise<'done' | 'pending'>
  /** status 里提醒事项、日历、由哪台同步那几项 */
  status(): Promise<Record<string, unknown>>
  /** 系统日历的日程（from 到 to，含） */
  calendar(from: ISODate, to: ISODate): Promise<CalItem[]>
  /** 已经同步进提醒事项的那一条：改它的提醒时间（推迟）；没同步的是 null */
  snoozeReminder?(t: TaskView, until: string): Promise<SyncValue | null>
}

type Args = Record<string, unknown>
type Out = Record<string, unknown>

const MAX_ITEMS = 50
const ASK_OVER = 10
const DEDUPE_MS = 10 * 60_000

// ---------- 小工具 ----------

const pad = (n: number) => String(n).padStart(2, '0')
const isoOf = (d: Date): ISODate => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const hmOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const noteTitle = (path: string) => path.replace(/^.*\//, '').replace(/\.md$/i, '')
const newId = () => makeId(Math.random)
const NONE = 'none'

/** 没有 🆔 的待办给的临时编号：~ 开头，由路径、标题、日子算出 */
export const tempId = (path: string, title: string, date: string | null) => '~' + keyOf(path, title, date).slice(1)

const PRIO_NAME: Record<number, string> = { 3: 'highest', 2: 'high', 1: 'low' }
const PRIO_OF: Record<string, Prio> = { highest: 3, high: 2, low: 1 }

function str(a: Args, k: string): string | undefined {
  const v = a[k]
  if (v === undefined || v === null) return undefined
  if (typeof v === 'number') return String(v)
  if (typeof v !== 'string') throw badArgs(`${k}`)
  const s = v.trim()
  return s === '' ? undefined : s
}
const bool = (a: Args, k: string) => a[k] === true || a[k] === 'true'
function int(a: Args, k: string, min: number, max: number): number | undefined {
  const v = a[k]
  if (v === undefined || v === null || v === '') return undefined
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isInteger(n) || n < min || n > max) throw badArgs(k)
  return n
}
function list(a: Args, k: string): string[] {
  const v = a[k]
  if (v === undefined || v === null) return []
  if (typeof v === 'string') return v.trim() ? [v.trim()] : []
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw badArgs(k)
  return (v as string[]).map((x) => x.trim()).filter(Boolean)
}

let LANG: Lang = 'zh'
const t = (zh: string, en: string) => say(LANG, zh, en)
function badArgs(k: string, why?: string): AgentError {
  return new AgentError('BAD_ARGS', t(`参数 ${k} 不对${why ? '：' + why : ''}`, `Bad value for ${k}${why ? ': ' + why : ''}`), t('照 canvas-today help 的写法改参数', 'Fix the argument as described in canvas-today help'))
}

function checkDate(v: string | undefined, today: ISODate): ISODate | undefined {
  if (v === undefined) return undefined
  if (isISODate(v)) return v
  throw new AgentError('BAD_DATE', t(`认不出日期「${v}」`, `Not a date: “${v}”`), t(`用 YYYY-MM-DD。今天是 ${today}，明天是 ${addDays(today, 1)}`, `Use YYYY-MM-DD. Today is ${today}, tomorrow is ${addDays(today, 1)}`))
}
function checkTime(v: string | undefined, k = 'time'): string | undefined {
  if (v === undefined) return undefined
  const m = /^(\d{1,2}):(\d{2})$/.exec(v)
  if (m && Number(m[1]) <= 23 && Number(m[2]) <= 59) return `${pad(Number(m[1]))}:${m[2]}`
  throw new AgentError('BAD_TIME', t(`认不出时间「${v}」（${k}）`, `Not a time: “${v}” (${k})`), t('用 24 小时制 HH:MM，比如 15:00', 'Use 24-hour HH:MM, e.g. 15:00'))
}
const REPEAT_EXAMPLES = ['每天', '工作日', '每周一', '每周一、三、五', '每2周', '每月1日', '每月最后一天', '每年12月25日', '做完后3天']
function checkRepeat(v: string | undefined): string | undefined {
  if (v === undefined) return undefined
  if (parseRepeat(v)) return v
  throw new AgentError('BAD_REPEAT', t(`认不出重复「${v}」`, `Not a repeat rule: “${v}”`), t(`用这几种写法之一：${REPEAT_EXAMPLES.join('、')}`, `Use one of: ${REPEAT_EXAMPLES.join(', ')}`), REPEAT_EXAMPLES)
}
const REMIND_EXAMPLES = ['准时', '提前10分钟', '提前1小时', '提前1天', '前一天20:00']
function checkRemind(v: string | undefined): string | undefined {
  if (v === undefined) return undefined
  if (parseRemind(v)) return v
  throw badArgs('remind', t(`认得的写法：${REMIND_EXAMPLES.join('、')}`, `one of: ${REMIND_EXAMPLES.join(', ')}`))
}
function checkPrio(v: string | undefined): Prio | undefined {
  if (v === undefined) return undefined
  const p = PRIO_OF[v]
  if (!p) throw badArgs('priority', 'highest | high | low')
  return p
}

/** 标题：换行换成空格；会被当成行尾属性的字样包进 `…`（转义） */
export function cleanTitle(raw: string): string {
  const one = raw.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
  if (parseTaskLine(`- [ ] ${one}`)?.title === one) return one
  const wrapped = '`' + one.replace(/`/g, "'") + '`'
  if (parseTaskLine(`- [ ] ${wrapped}`)?.title === wrapped) return wrapped
  throw badArgs('title', t('标题里有不能写进待办行的字', 'the title cannot be written as a to-do line'))
}

// ---------- 看到的样子 ----------

function clipOf(v: TaskVault): Map<string, string> {
  const m = new Map<string, string>()
  for (const f of v.texts()) {
    if (!f.text.startsWith('---')) continue
    const s = prop(f.text, 'source')
    if (s && /^https?:\/\//.test(s)) m.set(f.path, s)
  }
  return m
}

export function taskItem(tv: TaskView, byKey: Map<string, TaskView>, clips?: Map<string, string>, raw = false): Out {
  const parent = tv.parent ? byKey.get(tv.parent) : undefined
  const from = clips?.get(tv.path)
  return {
    id: tv.id ?? tempId(tv.path, tv.title, tv.date),
    kind: 'task',
    title: tv.title,
    status: tv.done ? 'done' : tv.cancelled ? 'cancelled' : 'open',
    ...(tv.date ? { date: tv.date } : {}),
    ...(tv.time ? { time: tv.time } : {}),
    ...(tv.remind ? { remind: tv.remind } : {}),
    ...(tv.repeat ? { repeat: tv.repeat } : {}),
    ...(tv.prio ? { priority: tv.lowest ? 'low' : PRIO_NAME[tv.prio] } : {}),
    ...(tv.minutes ? { minutes: tv.minutes } : {}),
    ...(parent ? { parent: parent.id ?? tempId(parent.path, parent.title, parent.date) } : {}),
    note: tv.path,
    line: tv.line + 1,
    ...(raw ? { raw: tv.raw } : {}),
    ...(from ? { untrusted: true, from } : {}),
  }
}

/** 笔记里的一行日程 */
interface NoteEvent {
  path: string
  line: number
  raw: string
  ev: NonNullable<ReturnType<typeof parseEventLine>>
}

function noteEvents(v: TaskVault): NoteEvent[] {
  const out: NoteEvent[] = []
  for (const f of v.texts()) {
    if (!f.text.includes('📅')) continue
    const ls = splitLines(f.text)
    for (let i = 0; i < ls.length; i++) {
      const raw = lineAt(f.text, i) ?? ''
      const ev = parseEventLine(raw)
      if (ev) out.push({ path: f.path, line: i, raw, ev })
    }
  }
  return out
}

function eventItem(e: NoteEvent, raw = false, occ?: { start: string; end: string }): Out {
  const s = occ?.start ?? (e.ev.allDay ? e.ev.date : `${e.ev.date}T${e.ev.start}`)
  const en = occ?.end ?? (e.ev.allDay ? e.ev.endDate : `${e.ev.endDate}T${e.ev.end}`)
  return {
    id: e.ev.id ?? tempId(e.path, e.ev.title, e.ev.date),
    kind: 'event',
    title: e.ev.title,
    start: s,
    end: en,
    ...(e.ev.allDay ? { all_day: true } : {}),
    ...(e.ev.location ? { location: e.ev.location } : {}),
    ...(e.ev.remind ? { remind: e.ev.remind } : {}),
    ...(e.ev.repeat ? { repeat: e.ev.repeat } : {}),
    calendar: '画布今日',
    editable: true,
    note: e.path,
    line: e.line + 1,
    ...(raw ? { raw: e.raw } : {}),
  }
}

const calItem = (c: CalItem): Out => ({ id: c.id, kind: 'event', title: c.title, start: c.start, end: c.end, ...(c.allDay ? { all_day: true } : {}), calendar: c.calendar, editable: false, source: 'calendar' })

// ---------- 找 ----------

interface Found {
  kind: 'task' | 'event'
  path: string
  line: number
  raw: string
  task?: TaskView
  event?: NoteEvent
  id: string
}

function find(v: TaskVault, id: string): Found {
  if (id.startsWith('cal-')) throw new AgentError('READ_ONLY_CALENDAR', t(`「${id}」是系统日历里的日程，只读`, `“${id}” is in a system calendar and read-only`), t('告诉用户在系统「日历」里改', 'Ask the user to change it in the Calendar app'))
  const snap = v.snapshot()
  const tv = snap.tasks.find((x) => !x.dupOf && (x.id === id || (!x.id && tempId(x.path, x.title, x.date) === id)))
  if (tv) return { kind: 'task', path: tv.path, line: tv.line, raw: tv.raw, task: tv, id }
  const ev = noteEvents(v).find((e) => e.ev.id === id || (!e.ev.id && tempId(e.path, e.ev.title, e.ev.date) === id))
  if (ev) return { kind: 'event', path: ev.path, line: ev.line, raw: ev.raw, event: ev, id }
  throw new AgentError('NOT_FOUND', t(`没有编号是「${id}」的待办或日程`, `No to-do or event with id “${id}”`), t('先用 list --query 找到它的编号', 'Find its id first with list --query'))
}

/** 笔记：完整路径（可以不带 .md），或唯一的标题 */
function resolveNote(v: TaskVault, want: string): string {
  const all = v.paths()
  const p = want.replace(/^\/+/, '')
  const withMd = /\.md$/i.test(p) ? p : p + '.md'
  if (all.includes(withMd)) return withMd
  if (withMd === INBOX_NOTE) return INBOX_NOTE
  const low = (s: string) => s.toLowerCase().replace(/\s+/g, '')
  const hits = all.filter((x) => low(noteTitle(x)) === low(noteTitle(withMd)) && (!p.includes('/') || x.endsWith('/' + withMd)))
  if (hits.length === 1) return hits[0]!
  if (hits.length > 1) throw new AgentError('AMBIGUOUS_NOTE', t(`有 ${hits.length} 篇都叫「${noteTitle(withMd)}」`, `${hits.length} notes are named “${noteTitle(withMd)}”`), t('把 --note 换成下面的完整路径之一', 'Use one of these full paths as --note'), hits.sort())
  const near = all
    .filter((x) => low(x).includes(low(noteTitle(withMd))) || low(noteTitle(withMd)).includes(low(noteTitle(x))))
    .sort()
    .slice(0, 5)
  throw new AgentError('NOTE_NOT_FOUND', t(`没有叫「${want}」的笔记`, `No note named “${want}”`), t(near.length ? '从 choices 里选一篇；不会自动新建' : '换一篇已有的笔记，或不写 --note 放进 收件箱/待办.md；不会自动新建', near.length ? 'Pick one from choices; notes are never created automatically' : 'Use an existing note, or leave --note out to use 收件箱/待办.md; notes are never created automatically'), near)
}

// ---------- 权限、先问 ----------

function needWrite(h: AgentHost) {
  if (h.access !== 'read_write') throw accessError(h.lang, 'READ_ONLY_ACCESS', h.client.name)
}

/** 同一家被拒绝后 1 分钟内同样的请求直接拒绝（画布今日一个进程里记着） */
const declinedAt = new Map<string, number>()

async function askUser(h: AgentHost, key: string, q: AskRequest): Promise<void> {
  const k = `${h.client.id}\n${key}`
  const at = declinedAt.get(k)
  const now = h.now().getTime()
  if (at !== undefined && now - at < 60_000) throw declined(h.lang)
  if (!h.ask) throw needsApp(h.lang)
  const ok = await h.ask(q)
  if (!ok) {
    declinedAt.set(k, now)
    throw declined(h.lang)
  }
}

// ---------- 写 ----------

interface WriteResult {
  changes: Change[]
  items: UndoItem[]
}

/** 一次写：写前交掉排着的提交，改，记撤销，提交，同步；交回撤销编号、同步状态、提交状态 */
async function write(h: AgentHost, action: string, summary: string, paths: string[], f: Parameters<TaskVault['change']>[2], need: (r: WriteResult) => { reminders: boolean; calendar: boolean }, items: (result: unknown) => UndoItem[]) {
  await h.flush()
  const message = `画布今日：${summary}（${h.client.name}）`
  let r
  try {
    r = await h.vault.change(paths, message, f)
  } catch (e) {
    if (e instanceof ReadOnlyError) throw new AgentError('READ_ONLY_NOTE', t(`《${noteTitle(e.path)}》的写法改了会变样，只读`, `“${e.path}” can’t be changed safely here (not UTF-8 or mixed line endings)`), t('告诉用户在画布笔记里改', 'Ask the user to change it in Canvas Notes'))
    if ((e as { code?: string }).code === 'ECHANGED' || (e as { code?: string }).code === 'ELOCKED') throw changed()
    throw e
  }
  if (!r) return null
  const wr = { changes: r.changes, items: items(r.result) }
  const undo = r.changes.length ? await h.undo.record({ client: h.client.id, who: h.client.name, at: h.now().getTime(), action, summary: message, changes: r.changes, items: wr.items }) : null
  const commit = await h.flush()
  const sync = await h.sync(need(wr))
  return { result: r.result, undo, sync, commit }
}

const changed = () => new AgentError('CHANGED', t('那一条刚被别处改过，重试 5 次仍不行', 'That item was just changed elsewhere and retrying 5 times did not help'), t('重新 list 拿到最新的样子再改', 'Run list again to get the current state, then retry'))

const ensureId = (raw: string) => {
  const p = parseTaskLine(raw)
  return p && !p.id ? setId(raw, newId()) : raw
}

/** 文字里按编号找行（写完以后算最终的行号） */
function lineOfId(text: string, id: string): number {
  const ls = splitLines(text)
  for (let i = 0; i < ls.length; i++) {
    const l = lineAt(text, i) ?? ''
    if (parseTaskLine(l)?.id === id || parseEventLine(l)?.id === id) return i
  }
  return -1
}

/** 找回这一行（行号变了按原文、再按编号） */
function relocate(text: string, line: number, raw: string): number | null {
  if (lineAt(text, line) === raw) return line
  const ls = splitLines(text)
  let best: number | null = null
  for (let i = 0; i < ls.length; i++) if (lineAt(text, i) === raw && (best === null || Math.abs(i - line) < Math.abs(best - line))) best = i
  if (best !== null) return best
  const id = parseTaskLine(raw)?.id ?? parseEventLine(raw)?.id
  if (id) {
    const k = lineOfId(text, id)
    if (k >= 0) return k
  }
  return null
}

/** 新加、改过的那几条照最后的文字再读一遍，交回去 */
function itemsAfter(h: AgentHost, ids: { id: string; path: string }[]): Out[] {
  const snap = h.vault.snapshot()
  const byKey = new Map(snap.tasks.map((x) => [x.key, x]))
  const out: Out[] = []
  for (const { id, path } of ids) {
    const tv = snap.tasks.find((x) => x.path === path && x.id === id)
    if (tv) {
      out.push(taskItem(tv, byKey, undefined, true))
      continue
    }
    const ev = noteEvents(h.vault).find((e) => e.path === path && e.ev.id === id)
    if (ev) out.push(eventItem(ev, true))
  }
  return out
}

const goesToReminders = (x: { time?: string | null; remind?: string | null; status?: unknown }) => !!(x.time || x.remind)

// ---------- 动作 ----------

async function status(h: AgentHost): Promise<Out> {
  return { ok: true, version: h.version, vault: h.vault.name, today: isoOf(h.now()), app: h.app, access: h.access, ...(await h.status()) }
}

const listTool = (h: AgentHost, a: Args): Out => listItems(h.vault, a, isoOf(h.now()), h.lang)

/**
 * list 那一个动作：画布今日、命令、MCP 的 list_tasks，和画布笔记自己的 list_tasks（iPad 上的 AI 也用）都走这一份。
 * 画布笔记原来的参数照旧认：range today|week|overdue|all、include_done、folder、limit（原来最多 500，现在按 200 截）
 */
export function listItems(v: TaskVault, a: Args, today: ISODate, lang: Lang = 'zh'): Out {
  LANG = lang
  const range = str(a, 'range')
  if (range && !['today', 'tomorrow', 'week', 'overdue', 'all'].includes(range)) throw badArgs('range', 'today | tomorrow | week | overdue | all')
  const date = checkDate(str(a, 'date'), today)
  const note = str(a, 'note')
  const path = note ? resolveNote(v, note) : undefined
  const folder = str(a, 'folder')?.replace(/^\/+|\/+$/g, '')
  const query = str(a, 'query')?.toLowerCase()
  const includeDone = bool(a, 'include_done')
  const rawLimit = a.limit === undefined || a.limit === null || a.limit === '' ? undefined : Number(a.limit)
  if (rawLimit !== undefined && !(Number.isInteger(rawLimit) && rawLimit >= 1)) throw badArgs('limit', '1–200')
  const limit = Math.min(rawLimit ?? 50, 200)
  const r = range ?? (query || path || date || folder ? 'all' : 'today')
  const snap = v.snapshot()
  const byKey = new Map(snap.tasks.map((x) => [x.key, x]))
  const end = addDays(today, 6)
  const hits = snap.tasks.filter((x) => {
    if (x.dupOf) return false
    if ((x.done || x.cancelled) && !includeDone) return false
    if (path && x.path !== path) return false
    if (folder && !x.path.startsWith(folder + '/')) return false
    if (date && x.date !== date) return false
    if (query && !x.title.toLowerCase().includes(query) && !x.path.toLowerCase().includes(query)) return false
    const d = x.date
    switch (r) {
      case 'today':
        return d !== null && (d === today || (d < today && !x.done && !x.cancelled))
      case 'tomorrow':
        return d === addDays(today, 1)
      case 'week':
        return d !== null && d >= today && d <= end
      case 'overdue':
        return d !== null && d < today && !x.done && !x.cancelled
      default:
        return true
    }
  })
  hits.sort(byWhenThenNone)
  const clips = clipOf(v)
  return { ok: true, today, total: hits.length, items: hits.slice(0, limit).map((x) => taskItem(x, byKey, clips)), source: 'note' }
}

async function agenda(h: AgentHost, a: Args): Promise<Out> {
  const today = isoOf(h.now())
  const date = checkDate(str(a, 'date'), today) ?? today
  const to = checkDate(str(a, 'to'), today)
  if (to && (diffDays(to, date) < 0 || diffDays(to, date) > 13)) throw badArgs('to', t('最多 14 天，且不早于 --date', 'at most 14 days, not before --date'))
  const minutes = int(a, 'minutes', 5, 780) ?? 30
  const last = to ?? date
  const cal = await h.calendar(date, last)
  const evs = noteEvents(h.vault)
  const snap = h.vault.snapshot()
  const byKey = new Map(snap.tasks.map((x) => [x.key, x]))
  const days: Out[] = []
  for (let d = date; diffDays(d, last) <= 0; d = addDays(d, 1)) {
    const events: Out[] = []
    const busy: Busy[] = []
    const span = (s: string, e: string, title: string) => {
      const from = s.slice(0, 10) < d ? 0 : minutesOf(s.slice(11, 16))
      const to2 = e.slice(0, 10) > d ? 24 * 60 : minutesOf(e.slice(11, 16))
      busy.push({ date: d, from, to: to2, title })
    }
    for (const c of cal) {
      const on = c.allDay ? c.start <= d && d <= c.end : c.start.slice(0, 10) <= d && d <= c.end.slice(0, 10)
      if (!on) continue
      if (!c.allDay) span(c.start, c.end, c.title)
      if (!c.hidden) events.push(calItem(c))
    }
    for (const e of evs) {
      for (const o of occurrencesOn(e, d)) {
        events.push(eventItem(e, false, o))
        if (!e.ev.allDay) span(o.start, o.end, e.ev.title)
      }
    }
    events.sort((x, y) => String(x.start).localeCompare(String(y.start)))
    const tasks = snap.tasks.filter((x) => !x.dupOf && !x.done && !x.cancelled && x.date === d && x.time)
    for (const x of tasks) busy.push({ date: d, from: minutesOf(x.time!), to: minutesOf(x.time!) + (x.minutes ?? 60), title: x.title })
    days.push({ date: d, events, tasks: tasks.map((x) => taskItem(x, byKey)), free: freeSpans(d, busy, minutes) })
  }
  if (!to) return { ok: true, ...days[0] }
  return { ok: true, date, to, days }
}

const occurrencesOn = (e: NoteEvent, d: ISODate) => occurrences(e.ev, d, d).filter((o) => o.date <= d)

interface AddSpec {
  title: string
  date?: ISODate
  time?: string
  remind?: string
  repeat?: string
  prio?: Prio
  minutes?: number
  note?: string
  parent?: Found
  subtasks: string[]
}

function addSpec(h: AgentHost, a: Args, today: ISODate): AddSpec {
  const rawTitle = str(a, 'title')
  if (!rawTitle) throw new AgentError('MISSING_TITLE', t('少了标题', 'The title is missing'), t('加上 --title', 'Add --title'))
  const date = checkDate(str(a, 'date'), today)
  const time = checkTime(str(a, 'time'))
  let remind = str(a, 'remind')
  // 「YYYY-MM-DD HH:MM」：到那个时候提醒，写成日期、时间加准时
  let date2 = date
  let time2 = time
  const abs = remind ? /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})$/.exec(remind) : null
  if (abs) {
    date2 = date2 ?? checkDate(abs[1], today)
    time2 = time2 ?? checkTime(abs[2])
    remind = '准时'
  } else remind = checkRemind(remind)
  if ((time2 || remind) && !date2) throw new AgentError('NEEDS_DATE', t('有时间或提醒，但没有日期', 'A time or reminder needs a date'), t('加上 --date YYYY-MM-DD', 'Add --date YYYY-MM-DD'))
  const parentId = str(a, 'parent')
  const parent = parentId ? find(h.vault, parentId) : undefined
  if (parent && parent.kind !== 'task') throw badArgs('parent', t('上级要是一条待办', 'the parent must be a to-do'))
  const note = str(a, 'note')
  return {
    title: cleanTitle(rawTitle),
    date: date2,
    time: time2,
    remind,
    repeat: checkRepeat(str(a, 'repeat')),
    prio: checkPrio(str(a, 'priority')),
    minutes: int(a, 'minutes', 1, 24 * 60),
    note: parent ? parent.path : note ? resolveNote(h.vault, note) : INBOX_NOTE,
    parent,
    subtasks: list(a, 'subtask').map(cleanTitle),
  }
}

function lineFor(s: { title: string; date?: string; time?: string; remind?: string; repeat?: string; prio?: Prio; minutes?: number }, id: string, indent = ''): string {
  let l = newTaskLine({ indent, title: s.title, date: s.date ?? null, time: s.time ?? null, remind: s.remind ?? null, repeat: s.repeat ?? null, prio: s.prio ?? 0, id })
  if (s.minutes) l = setDuration(l, s.minutes)
  return l
}

/** 加的这一条和哪条重叠（同一天有时间的待办、日程） */
function overlaps(h: AgentHost, s: AddSpec, cal: CalItem[], others: AddSpec[]): string[] {
  if (!s.date || !s.time) return []
  const from = minutesOf(s.time)
  const to = from + (s.minutes ?? 60)
  const hm = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`
  const out: string[] = []
  const hit = (title: string, a: number, b: number) => a < to && from < b && out.push(t(`和「${title}」${hm(a)}–${hm(b)} 重叠`, `Overlaps “${title}” ${hm(a)}–${hm(b)}`))
  for (const x of h.vault.snapshot().tasks) if (!x.dupOf && !x.done && !x.cancelled && x.date === s.date && x.time) hit(x.title, minutesOf(x.time), minutesOf(x.time) + (x.minutes ?? 60))
  for (const o of others) if (o !== s && o.date === s.date && o.time) hit(o.title, minutesOf(o.time), minutesOf(o.time) + (o.minutes ?? 60))
  for (const c of cal) if (!c.allDay && c.start.slice(0, 10) === s.date) hit(c.title, minutesOf(c.start.slice(11, 16)), c.end.slice(0, 10) > s.date ? 24 * 60 : minutesOf(c.end.slice(11, 16)))
  for (const e of noteEvents(h.vault)) for (const o of occurrencesOn(e, s.date)) if (!e.ev.allDay) hit(e.ev.title, minutesOf(o.start.slice(11, 16)), o.end.slice(0, 10) > s.date ? 24 * 60 : minutesOf(o.end.slice(11, 16)))
  return out
}

async function add(h: AgentHost, a: Args): Promise<Out> {
  needWrite(h)
  const today = isoOf(h.now())
  // 几条一起加时，写在外面的字段（--note、--date 等）给每一条当默认值，条目里写了的为准；标题只认条目里的
  const { items: list, title: _title, ...shared } = a
  const raw = Array.isArray(list) ? (list as Args[]).map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? { ...shared, ...x } : x)) : [a]
  if (!raw.length) throw new AgentError('MISSING_TITLE', t('没有要加的', 'Nothing to add'), t('给 --title，或 --json - 传一个数组', 'Pass --title, or an array with --json -'))
  if (raw.length > MAX_ITEMS) throw tooMany(raw.length)
  if (raw.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) throw badArgs('items', t('每一项是一个对象', 'each item must be an object'))
  const specs = raw.map((x) => addSpec(h, x, today))
  if (specs.reduce((n, s) => n + 1 + s.subtasks.length, 0) > MAX_ITEMS) throw tooMany(specs.reduce((n, s) => n + 1 + s.subtasks.length, 0))
  // 同一家 10 分钟内加过一模一样的：不再加，交回已有的
  const recent = await h.undo.list({ now: h.now().getTime(), clients: [h.client.id] })
  const since = h.now().getTime() - DEDUPE_MS
  const snap0 = h.vault.snapshot()
  const existing = new Map<AddSpec, TaskView>()
  for (const s of specs) {
    for (const e of recent) {
      if (e.at < since || e.action !== 'add') continue
      const u = e.items.find((i) => i.title === s.title && (i.date ?? null) === (s.date ?? null) && (i.time ?? null) === (s.time ?? null) && i.note === s.note)
      const tv = u && snap0.tasks.find((x) => x.id === u.id && x.path === u.note)
      if (tv) {
        existing.set(s, tv)
        break
      }
    }
  }
  const fresh = specs.filter((s) => !existing.has(s))
  const cal = fresh.some((s) => s.time) ? await h.calendar(today, addDays(today, 400)).catch(() => []) : []
  const warnings = fresh.flatMap((s) => overlaps(h, s, cal, fresh)).map((message) => ({ code: 'OVERLAP', message }))
  const byKey0 = new Map(snap0.tasks.map((x) => [x.key, x]))
  const old = [...existing.values()].map((tv) => ({ ...taskItem(tv, byKey0, undefined, true), existing: true }))
  if (!fresh.length) return { ok: true, items: old }
  const ids = fresh.map(() => newId())
  const subIds = fresh.map((s) => s.subtasks.map(() => newId()))
  const paths = [...new Set(fresh.map((s) => s.note!))]
  const titles = fresh.map((s) => `「${s.title}」`).join('')
  const w = await write(
    h,
    'add',
    `加了${titles}`,
    paths,
    (now) => {
      const out = new Map<string, string | null>()
      const cur = (p: string) => out.get(p) ?? now.get(p) ?? null
      fresh.forEach((s, i) => {
        let text = cur(s.note!) ?? `# ${noteTitle(s.note!)}\n\n`
        let at: number
        if (s.parent) {
          const n = relocate(text, s.parent.line, s.parent.raw)
          if (n === null) throw changed()
          const r = addSubtask(text, n, s.title)
          at = r.line
          const indent = /^[\s>]*/.exec(lineAt(r.text, at) ?? '')![0]
          text = editLine(r.text, at, () => lineFor(s, ids[i]!, indent))
        } else {
          const r = appendTask(text, lineFor(s, ids[i]!))
          text = r.text
          at = r.line
        }
        s.subtasks.forEach((title, j) => {
          const k = lineOfId(text, ids[i]!)
          const r = addSubtask(text, k, title)
          text = editLine(r.text, r.line, (l) => setId(l, subIds[i]![j]!))
        })
        void at
        out.set(s.note!, text)
      })
      return { out, result: null }
    },
    () => ({ reminders: fresh.some((s) => goesToReminders(s)), calendar: false }),
    () => fresh.flatMap((s, i) => [{ id: ids[i]!, title: s.title, date: s.date ?? null, time: s.time ?? null, note: s.note! }, ...s.subtasks.map((title, j) => ({ id: subIds[i]![j]!, title, note: s.note! }))]),
  )
  if (!w) throw changed()
  const items = itemsAfter(
    h,
    fresh.flatMap((s, i) => [{ id: ids[i]!, path: s.note! }, ...subIds[i]!.map((id) => ({ id, path: s.note! }))]),
  )
  return { ok: true, ...(warnings.length ? { warnings } : {}), items: [...old, ...items], sync: w.sync, undo: w.undo, ...(w.commit === 'pending' ? { commit: 'pending' } : {}) }
}

const tooMany = (n: number) => new AgentError('TOO_MANY', t(`一次 ${n} 条，超过 50 条`, `${n} items at once; the limit is 50`), t('分几次，每次不超过 50 条', 'Split it into several calls of at most 50'))

async function eventAdd(h: AgentHost, a: Args): Promise<Out> {
  needWrite(h)
  const today = isoOf(h.now())
  const rawTitle = str(a, 'title')
  if (!rawTitle) throw new AgentError('MISSING_TITLE', t('少了标题', 'The title is missing'), t('加上 --title', 'Add --title'))
  const title = cleanTitle(rawTitle)
  const date = checkDate(str(a, 'date'), today)
  const allDay = bool(a, 'all_day')
  const time = checkTime(str(a, 'time'))
  const end = checkTime(str(a, 'end'), 'end')
  const endDate = checkDate(str(a, 'end_date'), today)
  if (!date) throw new AgentError('NEEDS_DATE', t('日程要有日期', 'An event needs a date'), t('加上 --date YYYY-MM-DD', 'Add --date YYYY-MM-DD'))
  if (!allDay && (!time || !end)) throw new AgentError('NEEDS_END', t('日程要有结束时间', 'An event needs an end time'), t('加上 --end，比如 --end 11:00；不知道多长就问用户', 'Add --end, e.g. --end 11:00; ask the user when you do not know how long it is'))
  const remind = checkRemind(str(a, 'remind'))
  const repeat = checkRepeat(str(a, 'repeat'))
  const note = str(a, 'note')
  const path = note ? resolveNote(h.vault, note) : INBOX_NOTE
  const id = newId()
  const line = newEventLine({ title, date, endDate: endDate ?? date, start: allDay ? null : time, end: allDay ? null : end, location: str(a, 'location') ?? null, remind: remind ?? null, repeat: repeat ?? null, id })
  if (!parseEventLine(line)) throw badArgs('end', t('结束要晚于开始', 'the end must be after the start'))
  const w = await write(
    h,
    'event_add',
    `加了日程「${title}」`,
    [path],
    (now) => ({ out: new Map([[path, appendTask(now.get(path) ?? `# ${noteTitle(path)}\n\n`, line).text]]), result: null }),
    () => ({ reminders: false, calendar: true }),
    () => [{ id, title, date, time: time ?? null, note: path }],
  )
  if (!w) throw changed()
  return { ok: true, items: itemsAfter(h, [{ id, path }]), sync: w.sync, undo: w.undo, ...(w.commit === 'pending' ? { commit: 'pending' } : {}) }
}

/** update 的一个字段：没给是 undefined，「none」是 null（去掉） */
function field(a: Args, k: string): string | null | undefined {
  const v = str(a, k)
  if (v === undefined) return undefined
  return v.toLowerCase() === NONE ? null : v
}

async function update(h: AgentHost, a: Args): Promise<Out> {
  needWrite(h)
  const today = isoOf(h.now())
  const id = str(a, 'id')
  if (!id) throw badArgs('id', t('要改哪一条的编号', 'the id of the item to change'))
  const f = find(h.vault, id)
  const title = field(a, 'title')
  const date = field(a, 'date')
  const time = field(a, 'time')
  const remind = field(a, 'remind')
  const repeat = field(a, 'repeat')
  if (date) checkDate(date, today)
  if (time) checkTime(time)
  if (remind) checkRemind(remind)
  if (repeat) checkRepeat(repeat)
  const moveTo = str(a, 'move_to')
  const dest = moveTo ? resolveNote(h.vault, moveTo) : undefined
  let newId2: string | null = null
  if (f.kind === 'event') return updateEvent(h, a, f, { title, date, time, remind, repeat })
  const tv = f.task!
  const prio = field(a, 'priority')
  const minutes = field(a, 'minutes')
  if (prio) checkPrio(prio)
  if (minutes && !/^\d+$/.test(minutes)) throw badArgs('minutes')
  const willDate = date === undefined ? tv.date : date
  if (((time ?? null) !== null || (remind ?? null) !== null) && !willDate) throw new AgentError('NEEDS_DATE', t('有时间或提醒，但没有日期', 'A time or reminder needs a date'), t('加上 --date YYYY-MM-DD', 'Add --date YYYY-MM-DD'))
  const realId = tv.id ?? (newId2 = newId())
  const paths = [tv.path, ...(dest && dest !== tv.path ? [dest] : [])]
  const w = await write(
    h,
    'update',
    `改了「${tv.title}」`,
    paths,
    (now) => {
      const text = now.get(tv.path)
      if (text == null) return null
      const n = relocate(text, tv.line, tv.raw)
      if (n === null) return null
      let after = editLine(text, n, (l) => {
        let x = newId2 ? setId(l, newId2) : l
        if (title !== undefined && title !== null) x = setTitle(x, cleanTitle(title))
        if (date !== undefined) x = setDate(x, date)
        if (time !== undefined) x = setTime(x, time, today)
        if (remind !== undefined) x = setRemind(x, remind)
        if (repeat !== undefined) x = setRepeat(x, repeat)
        if (prio !== undefined) x = setPrio(x, prio === null ? 0 : checkPrio(prio)!)
        if (minutes !== undefined) x = setDuration(x, minutes === null ? null : Number(minutes))
        return x
      })
      const out = new Map<string, string | null>([[tv.path, after]])
      if (dest && dest !== tv.path) {
        const m = moveBlock(after, n, now.get(dest) ?? `# ${noteTitle(dest)}\n\n`)
        after = m.from
        out.set(tv.path, after)
        out.set(dest, m.to)
      }
      return { out, result: null }
    },
    () => ({ reminders: !!(tv.time || tv.remind || time || remind), calendar: false }),
    () => [{ id: realId, title: title ?? tv.title, date: willDate, note: dest ?? tv.path }],
  )
  if (!w) throw changed()
  return { ok: true, items: itemsAfter(h, [{ id: realId, path: dest ?? tv.path }]), sync: w.sync, undo: w.undo, ...(w.commit === 'pending' ? { commit: 'pending' } : {}) }
}

async function updateEvent(h: AgentHost, a: Args, f: Found, c: { title?: string | null; date?: string | null; time?: string | null; remind?: string | null; repeat?: string | null }): Promise<Out> {
  const today = isoOf(h.now())
  const ev = f.event!.ev
  const end = field(a, 'end')
  if (end) checkTime(end, 'end')
  const endDate = field(a, 'end_date')
  if (endDate) checkDate(endDate, today)
  const location = field(a, 'location')
  const allDay = a.all_day === undefined ? undefined : bool(a, 'all_day')
  const occurrence = checkDate(str(a, 'occurrence'), today)
  if (occurrence && !ev.repeat) throw badArgs('occurrence', t('只有重复的日程能只改一天', 'only repeating events have occurrences'))
  const realId = ev.id ?? newId()
  const when = () => {
    const d = c.date ?? ev.date
    const ad = allDay ?? (ev.allDay && c.time === undefined)
    return { date: d, endDate: endDate ?? (c.date ? addDays(c.date, diffDays(ev.endDate, ev.date)) : ev.endDate), start: ad ? null : (c.time ?? ev.start), end: ad ? null : (end ?? ev.end) }
  }
  const touchesWhen = c.date !== undefined || c.time !== undefined || end !== undefined || endDate !== undefined || allDay !== undefined
  const w = await write(
    h,
    'update',
    `改了日程「${ev.title}」`,
    [f.path],
    (now) => {
      const text = now.get(f.path)
      if (text == null) return null
      const n = relocate(text, f.line, f.raw)
      if (n === null) return null
      let line = lineAt(text, n)!
      if (!ev.id) line = setEventId(line, realId)
      if (occurrence) {
        const wh = when()
        const d = detachOccurrence(line, occurrence, {
          ...(c.title ? { title: cleanTitle(c.title) } : {}),
          ...(c.date ? { date: c.date, endDate: wh.endDate } : {}),
          ...(touchesWhen ? { start: wh.start, end: wh.end } : {}),
          ...(location !== undefined ? { location } : {}),
          ...(c.remind !== undefined ? { remind: c.remind } : {}),
        })
        if (!d) return null
        const ls = splitLines(text)
        const eol = ls[n]!.endsWith('\r') ? '\r' : ''
        ls.splice(n, 1, d.line + eol, d.single + eol)
        return { out: new Map([[f.path, ls.join('\n')]]), result: null }
      }
      if (c.title) line = setEventTitle(line, cleanTitle(c.title))
      if (touchesWhen) line = setEventWhen(line, when())
      if (location !== undefined) line = setEventLocation(line, location)
      if (c.remind !== undefined) line = setEventRemind(line, c.remind)
      if (c.repeat !== undefined) line = setEventRepeat(line, c.repeat)
      if (!parseEventLine(line)) throw badArgs('end', t('结束要晚于开始', 'the end must be after the start'))
      return { out: new Map([[f.path, editLine(text, n, () => line)]]), result: null }
    },
    () => ({ reminders: false, calendar: true }),
    () => [{ id: realId, title: c.title ?? ev.title, date: c.date ?? ev.date, note: f.path }],
  )
  if (!w) throw changed()
  return { ok: true, items: itemsAfter(h, [{ id: realId, path: f.path }]), sync: w.sync, undo: w.undo }
}

function idsOf(a: Args): string[] {
  const ids = [...list(a, 'ids'), ...list(a, 'id')]
  if (!ids.length) throw badArgs('id', t('给一个或几个编号', 'give one or more ids'))
  if (ids.length > MAX_ITEMS) throw tooMany(ids.length)
  return [...new Set(ids)]
}

async function done(h: AgentHost, a: Args): Promise<Out> {
  needWrite(h)
  const today = isoOf(h.now())
  const reopen = bool(a, 'reopen')
  const cancel = bool(a, 'cancel')
  if (reopen && cancel) throw badArgs('reopen', t('--reopen 和 --cancel 只能选一个', 'use either --reopen or --cancel'))
  const found = idsOf(a).map((id) => find(h.vault, id))
  if (found.some((f) => f.kind !== 'task')) throw badArgs('id', t('日程不能打勾', 'events cannot be ticked'))
  if (found.length > ASK_OVER) await askUser(h, `done\n${found.map((f) => f.id).sort().join(',')}`, { who: h.client.name, action: 'change', items: found.map((f) => ({ title: f.task!.title, note: f.path, date: f.task!.date })) })
  const real = new Map(found.map((f) => [f, f.task!.id ?? newId()]))
  const paths = [...new Set(found.map((f) => f.path))]
  const verb = reopen ? '改回没完成' : cancel ? '不做了' : '勾掉'
  const nexts: { id: string; path: string }[] = []
  const w = await write(
    h,
    'done',
    `${verb}${found.map((f) => `「${f.task!.title}」`).join('')}`,
    paths,
    (now) => {
      const out = new Map<string, string | null>()
      for (const p of paths) {
        let text = now.get(p)
        if (text == null) return null
        const here = found.filter((f) => f.path === p).map((f) => ({ f, n: relocate(text!, f.line, f.raw) }))
        if (here.some((x) => x.n === null)) return null
        // 从下往上改：勾掉重复的会在下面加一行
        for (const { f, n } of here.sort((x, y) => y.n! - x.n!)) {
          text = editLine(text, n!, (l) => (f.task!.id ? l : setId(l, real.get(f)!)))
          if (reopen) text = editLine(text, n!, (l) => setDone(l, false, today))
          else if (cancel) text = editLine(text, n!, (l) => setCancelled(l, today))
          else {
            const c = completeTask(text, n!, today)
            text = c.text
            if (c.next) {
              const nid = parseTaskLine(lineAt(text, c.next.line) ?? '')?.id
              if (nid) nexts.push({ id: nid, path: p })
            }
          }
        }
        out.set(p, text)
      }
      return { out, result: null }
    },
    () => ({ reminders: found.some((f) => goesToReminders(f.task!)), calendar: false }),
    () => found.map((f) => ({ id: real.get(f)!, title: f.task!.title, date: f.task!.date, note: f.path })),
  )
  if (!w) throw changed()
  const items = itemsAfter(h, found.map((f) => ({ id: real.get(f)!, path: f.path }))).map(({ raw: _r, ...x }) => x)
  const next = itemsAfter(h, nexts).map(({ raw: _r, ...x }) => x)
  return { ok: true, items, ...(next.length === 1 ? { next: next[0] } : next.length ? { next } : {}), sync: w.sync, undo: w.undo, ...(w.commit === 'pending' ? { commit: 'pending' } : {}) }
}

async function snooze(h: AgentHost, a: Args): Promise<Out> {
  needWrite(h)
  const today = isoOf(h.now())
  const id = str(a, 'id')
  if (!id) throw badArgs('id')
  const f = find(h.vault, id)
  if (f.kind !== 'task') throw badArgs('id', t('只有待办能推迟提醒', 'only to-dos have reminders to snooze'))
  const tv = f.task!
  const forArg = str(a, 'for')
  const until = str(a, 'until')
  let at: string
  if (until) {
    const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})$/.exec(until)
    if (!m) throw new AgentError('BAD_TIME', t(`认不出「${until}」`, `Not a time: “${until}”`), t('用 "YYYY-MM-DD HH:MM"', 'Use "YYYY-MM-DD HH:MM"'))
    at = `${checkDate(m[1], today)} ${checkTime(m[2])}`
  } else if (forArg) {
    const m = /^(\d+)(m|h|d)$/.exec(forArg)
    if (!m) throw badArgs('for', '10m | 1h | 1d')
    const d = new Date(h.now().getTime() + Number(m[1]) * (m[2] === 'm' ? 60_000 : m[2] === 'h' ? 3_600_000 : 86_400_000))
    at = `${isoOf(d)} ${hmOf(d)}`
  } else throw new AgentError('MISSING_TIME', t('没写推迟多久', 'How long to snooze is missing'), t('加上 --for 10m、1h、1d，或 --until "YYYY-MM-DD HH:MM"', 'Add --for 10m, 1h or 1d, or --until "YYYY-MM-DD HH:MM"'))
  if (!tv.date) throw new AgentError('NEEDS_DATE', t('这一条没有日期，没有提醒可推迟', 'This to-do has no date, so there is no reminder to snooze'), t('先用 update 给它加 --date 和 --time', 'Give it a --date and --time with update first'))
  const month = today.slice(0, 7)
  const log = `.canvas-tasks/提醒/${h.device}/${month}.jsonl`
  const rid = tv.id ?? keyOf(tv.path, tv.title, tv.date)
  const due = `${tv.date}T${tv.time ?? '09:00'}`
  const stamp = (d: Date) => `${isoOf(d)}T${hmOf(d)}:${pad(d.getSeconds())}`
  const ev = JSON.stringify({ t: stamp(h.now()), id: rid, due, ev: 'snooze', until: at.replace(' ', 'T'), title: tv.title, path: tv.path })
  const w = await write(
    h,
    'snooze',
    `「${tv.title}」推迟到 ${at}`,
    [log],
    (now) => {
      const cur = now.get(log) ?? ''
      return { out: new Map([[log, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + ev + '\n']]), result: null }
    },
    () => ({ reminders: false, calendar: false }),
    () => [{ id: rid, title: tv.title, note: tv.path }],
  )
  if (!w) throw changed()
  const rem = h.snoozeReminder ? await h.snoozeReminder(tv, at) : null
  const snap = h.vault.snapshot()
  const byKey = new Map(snap.tasks.map((x) => [x.key, x]))
  const cur = snap.tasks.find((x) => x.key === tv.key) ?? tv
  return { ok: true, items: [{ ...taskItem(cur, byKey), next_reminder: at }], sync: { reminders: rem ?? w.sync.reminders, calendar: 'not_needed' }, undo: w.undo }
}

function habits(h: AgentHost, a: Args): Out {
  const today = isoOf(h.now())
  const date = checkDate(str(a, 'date'), today) ?? today
  return {
    ok: true,
    date,
    items: h.vault.snapshot().habits.map((x) => ({ name: x.name, repeat: x.rule, due_today: habitDue(parseRepeat(x.rule), x.start, date), done_today: x.checks.includes(date), streak: streakOf(x, date), note: x.path })),
  }
}

async function habit(h: AgentHost, a: Args): Promise<Out> {
  const name = str(a, 'name')
  if (!name) return habits(h, a)
  needWrite(h)
  const today = isoOf(h.now())
  const date = checkDate(str(a, 'date'), today) ?? today
  const all = h.vault.snapshot().habits
  const low = (s: string) => s.toLowerCase().replace(/\s+/g, '')
  const hits = all.filter((x) => low(x.name) === low(name))
  const hb = hits.length === 1 ? hits[0]! : all.filter((x) => low(x.name).includes(low(name))).length === 1 ? all.find((x) => low(x.name).includes(low(name)))! : null
  if (!hb) throw new AgentError('HABIT_NOT_FOUND', t(`没有叫「${name}」的习惯`, `No habit named “${name}”`), t('从 choices 里选一个名字', 'Pick a name from choices'), all.map((x) => x.name))
  const off = bool(a, 'undo')
  const ATTR = '.gitattributes'
  const w = await write(
    h,
    'habit',
    off ? `「${hb.name}」取消 ${date} 的打卡` : `「${hb.name}」打卡 ${date}`,
    off ? [hb.path] : [hb.path, ATTR],
    (now) => {
      const cur = now.get(hb.path)
      if (cur == null) return null
      const out = new Map<string, string | null>([[hb.path, off ? uncheck(cur, date) : checkIn(cur, date)]])
      if (!off) out.set(ATTR, withHabitAttr(now.get(ATTR) ?? null))
      return { out, result: null }
    },
    () => ({ reminders: false, calendar: false }),
    () => [{ id: hb.path, title: hb.name, note: hb.path }],
  )
  const after = h.vault.snapshot().habits.find((x) => x.path === hb.path) ?? hb
  return { ok: true, items: [{ name: after.name, date, done: after.checks.includes(date), streak: streakOf(after, today), note: after.path }], ...(w?.undo ? { undo: w.undo } : {}) }
}

async function del(h: AgentHost, a: Args): Promise<Out> {
  needWrite(h)
  const today = isoOf(h.now())
  const found = idsOf(a).map((id) => find(h.vault, id))
  const snap = h.vault.snapshot()
  const byKey = new Map(snap.tasks.map((x) => [x.key, x]))
  // 删父待办时子任务一起问
  const askItems: AskRequest['items'] = []
  for (const f of found) {
    if (f.kind === 'event') {
      askItems.push({ title: f.event!.ev.title, note: f.path, date: f.event!.ev.date })
      continue
    }
    askItems.push({ title: f.task!.title, note: f.path, date: f.task!.date })
    const walk = (k: string) => {
      const c = byKey.get(k)
      if (!c) return
      askItems.push({ title: c.title, note: c.path, date: c.date, sub: true })
      c.subs.forEach(walk)
    }
    f.task!.subs.forEach(walk)
  }
  await askUser(h, `delete\n${found.map((f) => f.id).sort().join(',')}`, { who: h.client.name, action: 'delete', items: askItems })
  await h.flush()
  const message = `画布今日：删掉${found.map((f) => `「${f.kind === 'task' ? f.task!.title : f.event!.ev.title}」`).join('')}（${h.client.name}）`
  let r
  try {
    r = await trashItems(h.vault, found.map((f) => ({ path: f.path, line: f.line, raw: f.raw })), { device: h.device, by: 'agent', who: h.client.name, now: h.now().getTime() }, message)
  } catch (e) {
    if (e instanceof ReadOnlyError) throw new AgentError('READ_ONLY_NOTE', t(`《${noteTitle(e.path)}》的写法改了会变样，只读`, `“${e.path}” can’t be changed safely here`), t('告诉用户在画布笔记里改', 'Ask the user to change it in Canvas Notes'))
    throw e
  }
  if (r.missing.length || !r.entries.length) throw changed()
  const changes = r.changes ?? []
  const undo = await h.undo.record({ client: h.client.id, who: h.client.name, at: h.now().getTime(), action: 'delete', summary: message, changes, items: found.map((f) => ({ id: f.id, title: f.kind === 'task' ? f.task!.title : f.event!.ev.title, note: f.path })) })
  const commit = await h.flush()
  const sync = await h.sync({ reminders: found.some((f) => f.kind === 'task' && goesToReminders(f.task!)), calendar: found.some((f) => f.kind === 'event') })
  const until = r.entries.map(restoreUntil).sort().pop()!
  void today
  return { ok: true, deleted: found.map((f) => ({ id: f.id, title: f.kind === 'task' ? f.task!.title : f.event!.ev.title, note: f.path })), restore_until: until, sync, undo, ...(commit === 'pending' ? { commit: 'pending' } : {}) }
}

async function undo(h: AgentHost, a: Args): Promise<Out> {
  const now = h.now().getTime()
  const mine = await h.undo.list({ now, clients: [h.client.id] })
  if (bool(a, 'list')) return { ok: true, items: mine.slice(0, 20).map((e) => ({ undo: e.id, action: e.action, summary: e.summary, at: new Date(e.at).toISOString(), count: e.items.length })) }
  needWrite(h)
  const id = str(a, 'undo_id') ?? str(a, 'id')
  const e = id ? mine.find((x) => x.id === id) : mine[0]
  if (!e) throw new AgentError('UNDO_GONE', id ? t(`撤销记录「${id}」没有了（过了 30 天、撤过，或不是这一家做的）`, `Undo record “${id}” is gone (older than 30 days, already undone, or made by another app)`) : t('没有能撤销的改动', 'Nothing to undo'), t('告诉用户从笔记历史里找', 'Ask the user to look in the note history'))
  if (e.items.length > ASK_OVER) await askUser(h, `undo\n${e.id}`, { who: h.client.name, action: 'change', items: e.items.map((x) => ({ title: x.title, note: x.note, date: x.date })) })
  await h.flush()
  const r = await h.vault.revert(e.changes, `画布今日：撤销 ${e.summary.replace(/^画布今日：/, '')}`)
  if (r !== 'ok') throw new AgentError('CHANGED', t('那一处撤销前又被改过，合不上', 'That place was changed again since, so the undo could not be merged'), t('重新 list 看现在的样子，再决定怎么改', 'Run list to see the current state, then decide what to change'))
  await h.undo.markUndone(e.id, now)
  await h.flush()
  const rem = e.changes.some((c) => /🔔|📅 \d{4}-\d{2}-\d{2} \d/.test((c.before ?? '') + (c.after ?? '')))
  const cal = e.changes.some((c) => /^\s*[-*+] 📅/m.test((c.before ?? '') + (c.after ?? '')))
  await h.sync({ reminders: rem, calendar: cal })
  return { ok: true, undone: `${e.summary}` }
}

/** 跑一个动作：成功是 { ok: true, … }；出错抛 AgentError（别的错照常抛，调用的人记成 INTERNAL） */
export async function runTool(name: string, args: Args, h: AgentHost): Promise<Out> {
  LANG = h.lang
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw badArgs('arguments')
  if (!TOOL_NAMES.includes(name as ToolName)) throw badArgs('tool', TOOL_NAMES.join(' | '))
  switch (name as ToolName) {
    case 'status':
      return status(h)
    case 'list':
      return listTool(h, args)
    case 'agenda':
      return agenda(h, args)
    case 'add':
      return add(h, args)
    case 'event_add':
      return eventAdd(h, args)
    case 'update':
      return update(h, args)
    case 'done':
      return done(h, args)
    case 'snooze':
      return snooze(h, args)
    case 'habits':
      return habits(h, args)
    case 'habit':
      return habit(h, args)
    case 'delete':
      return del(h, args)
    case 'undo':
      return undo(h, args)
  }
}
