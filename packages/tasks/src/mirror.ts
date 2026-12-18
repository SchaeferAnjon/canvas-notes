/**
 * 镜像进系统「提醒事项」（2026-11-22 用户选 A：「那就选a」）：带 🔔 的待办在 iCloud 提醒事项的「画布今日」列表里放一份，
 * 苹果同步、到点由提醒事项在每台设备上响；镜像了的，我们所有的 App 都不再给它排本机通知（索引里 ringBy: 'reminders'）。
 * 这里只有纯函数：一条待办在提醒事项里长什么样（mirrorFields），一次同步两边各要改什么（planMirror）。
 * 读写提醒事项的是画布今日里的 Swift 小助手；写回库里那一行（只改那几个字）由调用的人做。
 *
 * 同步的规矩（规格 05-任务软件 7-flow，12-18 task-4wcw1 第 12 节改）：
 * - 我们这边新建、改标题、改时间、改提醒、勾掉、删掉都同步过去；提醒事项里勾掉、改时间、改标题写回库里那一行。
 * - 提醒事项里删掉那条：隔一分钟两次同步都不在，才删库里那一行（连子任务），进「最近删除」（trash.ts，调用的人写），提示一次；
 *   一下子少了 5 条以上又超过一半不当成删除（重新放进去）；做完的那条在提醒事项里清掉了，库里的记录不动。
 * - 冲突：勾掉优先；别的以后改的为准（库里看那篇笔记的修改时间，提醒事项看那一条的修改时间）；差不到一分钟分不清，以库为准、提示一次。
 * - 重复（用户 12-18 选「交给系统重复」）：每天、每周…、每月…、每年 写成系统的重复规则（ruleOf），Mac 关着也天天响；
 *   「做完后…」系统没有，只放下一次那一条。勾掉一次：库里那一行勾掉、下面写出下一次（completeTask），提醒事项那一条换成指着下一次，
 *   不新建；在提醒事项里勾掉的几种结果都认（remTicked）。收进来时读重复规则（claimLines 写 🔁）。
 * - 子任务自己有钟点或 🔔 的也镜像，备注第一行写「属于：<父任务>」。
 * - 没 🆔 的补编号照路径、标题、日子算（fixedId），几台设备补出同一个。
 * - 两台设备各镜像出一份时靠 🆔 认出、留先建的。
 * - 「上次同步时两边是什么样」（base）每台设备各记一份，丢了也不要紧：没记过的那条按「认领」处理（库为准、勾掉优先）。
 * - 在提醒事项那个列表里直接新建的（没有我们的链接，2026-11-24 用户「我在提醒事项里加一个任务，两边都能看到」）：写进库里快速添加的那一篇、
 *   给 🆔，提醒事项那一条补上链接认领成镜像（不删不重建）；之后照上面的规矩两边同步，没有 🔔 的也一直镜像着（链接带 ?from=reminders 认）。
 *   🆔 照那一条的 calendarItemExternalIdentifier 算，取不到用建的时候（claimId，不看标题：Siri 加完马上改名也是同一个）。
 * - 设置「提醒所有带钟点的待办」开着（remindAll，2026-11-24 用户定，默认开）：有日子有钟点、没写 🔔 的照「准时」镜像（remindOf），文件里不补 🔔。
 *   新镜像的只要今天和以后的（库里多年前没勾的带钟点的不一股脑塞进提醒事项）。
 */
import { isISODate, normTime } from './dates'
import { hashId, setDate, setDone, setId, setRemind, setTime, setTitle } from './edit'
import { editLine, lineAt, splitLines } from './file'
import { parseTaskLine, type Prio } from './line'
import { completeTask, nextDate, nextId, parseRepeat } from './recur'
import { type RecurRule, ruleKey, ruleOf } from './rem-import'
import { fireAt, parseRemind, remindOf } from './remind'

/** 默认镜像进去的列表 */
export const MIRROR_LIST = '画布今日'

/** 提醒事项里认出是哪一条：链接 canvas-today://task/<🆔>（点开回画布今日的这一条）；inbound：在提醒事项里新建、认领过来的，带 ?from=reminders */
export const mirrorUrl = (id: string, inbound = false): string => `canvas-today://task/${id}${inbound ? FROM_REM : ''}`

const FROM_REM = '?from=reminders'
const INBOUND_RE = /canvas-today:\/\/task\/[A-Za-z0-9_-]+\?from=reminders/

/** 是不是在提醒事项里新建、我们认领过来的（链接或备注里的链接带 ?from=reminders）：没有 🔔 也一直镜像着 */
export const isInbound = (r: { url: string | null; notes: string | null }): boolean => [r.url, r.notes].some((s) => !!s && INBOUND_RE.test(s))

const ID_RE = /canvas-today:\/\/task\/([A-Za-z0-9_-]+)/g

/**
 * 这一条是不是我们镜像的、是哪一条。EventKit 的 url 在提醒事项 App 里看不到、App 里填的网址也读不到（苹果开发者论坛 thread/128140），
 * 所以备注最后一行也写一份链接：链接读不到时看备注
 */
export function idFromMirror(url: string | null | undefined, notes: string | null | undefined): string | null {
  for (const s of [url, notes]) {
    if (!s) continue
    const all = [...s.matchAll(ID_RE)]
    if (all.length) return all[all.length - 1]![1]!
  }
  return null
}

/** EventKit 的优先级：1 高、5 中、9 低、0 没设（提醒事项 App 里的三档） */
export const EK_PRIO: Record<Prio, number> = { 0: 0, 1: 9, 2: 5, 3: 1 }

/** 读回来：1–4 算高，5 中，6–9 低 */
export function prioFromEK(p: number): Prio {
  if (p >= 1 && p <= 4) return 3
  if (p === 5) return 2
  if (p >= 6 && p <= 9) return 1
  return 0
}

/** 闹钟：at 是本地钟点「2026-11-23T14:00」；offset 是相对到期多少秒（负的是提前）；place 是到某地提醒（我们不做，只读） */
export type RemAlarm = { at: string } | { offset: number } | { place: string }

/** 到期：「2026-11-23 15:00」，没钟点「2026-11-23」 */
export const dueOf = (date: string | null, time: string | null): string | null => (date ? (time ? `${date} ${time}` : date) : null)

export function parseDue(due: string): { date: string; time: string | null } | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?$/.exec(due.trim())
  if (!m || !isISODate(m[1]!)) return null
  const time = m[2] ? normTime(m[2]) : null
  if (m[2] && !time) return null
  return { date: m[1]!, time }
}

/**
 * 闹钟按 🔔 算：有钟点的「提前 N」「准时」写成相对到期（在提醒事项里改了到期时间，闹钟跟着挪，不用等我们同步）；
 * 没钟点（照 09:00 算）、「前一天 20:00」写成绝对的本地钟点。没日子、说法认不出：没有闹钟
 */
export function alarmOf(date: string | null, time: string | null, remind: string | null): RemAlarm | null {
  if (!date || !remind) return null
  const r = parseRemind(remind)
  if (!r) return null
  if (time && r.kind === 'before') return { offset: r.minutes ? -r.minutes * 60 : 0 }
  const at = fireAt(date, time, remind)
  return at ? { at } : null
}

const MARKS = /[📅⏰⏳🛫🔔🔁🆔⛔➕✅❌🏁⏫🔺🔼🔽⏬]️?/gu

/** 从提醒事项来的标题：去掉我们的记号（不然写进行里读出来变成日子、提醒）、收成一行 */
export const cleanTitle = (s: string): string => s.replace(MARKS, ' ').replace(/\s+/g, ' ').trim()

/** 没写标题的待办在提醒事项里叫什么 */
export const UNTITLED = '（没写名字）'

/** 镜像要知道的一条待办（从索引里取，mirrorSource） */
export interface MirrorSource {
  id: string | null
  title: string
  date: string | null
  time: string | null
  remind: string | null
  prio: Prio
  /** 勾掉了或取消了 */
  done: boolean
  path: string
  /** 第几行，从 0 数 */
  line: number
  /** 是子任务（自己有钟点或 🔔 的也镜像，备注写「属于：<父任务>」） */
  isSub: boolean
  /** 子任务的父任务标题 */
  parent?: string | null
  /** 🔁 后面的字：能写成系统重复规则的交给提醒事项重复 */
  repeat?: string | null
  subsDone: number
  subsTotal: number
  /** 那篇笔记最后改的时候（毫秒）：两边都改了时比先后 */
  modified: number
}

/** 索引里的一条 → MirrorSource；isDone：子任务做没做完（按 key 查） */
export function mirrorSource(
  t: { id: string | null; title: string; date: string | null; time: string | null; remind: string | null; repeat?: string | null; prio: Prio; done: boolean; cancelled: boolean; path: string; line: number; parent: string | null; subs: string[] },
  isDone: (key: string) => boolean,
  modified: number,
  parentTitle?: (key: string) => string | null,
): MirrorSource {
  return {
    ...(t.repeat ? { repeat: t.repeat } : {}),
    ...(t.parent !== null && parentTitle ? { parent: parentTitle(t.parent) } : {}),
    id: t.id,
    title: t.title,
    date: t.date,
    time: t.time,
    remind: t.remind,
    prio: t.prio,
    done: t.done || t.cancelled,
    path: t.path,
    line: t.line,
    isSub: t.parent !== null,
    subsDone: t.subs.filter(isDone).length,
    subsTotal: t.subs.length,
    modified,
  }
}

/** 提醒事项里那一条我们管的几样 */
export interface RemFields {
  title: string
  due: string | null
  completed: boolean
  priority: number
  alarms: RemAlarm[]
  notes: string
  url: string
  /** 系统的重复规则（🔁 写得出的；没有、「做完后」的是空的） */
  rules: RecurRule[]
}

/** 「来自《小论文计划》· 写作」：几层文件夹用 › 连（和画布今日界面上一样） */
export function sourceLine(path: string): string {
  const parts = path.split('/').filter(Boolean)
  const name = (parts.pop() ?? path).replace(/\.md$/i, '')
  // ui-text-keep：写进提醒事项备注、读回来认这一行的格式（Mac 和 iPhone 一字不差，mirror-cases.json），改了已镜像的每条都要重写
  return parts.length ? `来自《${name}》· ${parts.join(' › ')}` : `来自《${name}》`
}

/**
 * 一条待办在提醒事项里的样子（7-item）：标题不带记号；到期是 📅；闹钟按 🔔；优先级三档；链接 canvas-today://task/🆔；
 * 备注三行：「来自《笔记》· 文件夹 · 子任务 0/4」、回到笔记那一行的链接（noteUrl，行号从 1 数）、canvas-today 链接。
 * 提醒事项是系统界面，不会自动在中文和数字之间加间距，「子任务 0/4」照 macOS 习惯留空格
 */
export function mirrorFields(s: MirrorSource, noteUrl: (path: string, line: number) => string, inbound = false): RemFields {
  const id = s.id ?? ''
  const head = sourceLine(s.path) + (s.subsTotal ? ` · 子任务 ${s.subsDone}/${s.subsTotal}` : '')
  const alarm = alarmOf(s.date, s.time, s.remind)
  const rule = s.date ? ruleOf(s.repeat) : null
  return {
    title: s.title.trim() || UNTITLED,
    due: dueOf(s.date, s.time),
    completed: s.done,
    priority: EK_PRIO[s.prio],
    alarms: alarm ? [alarm] : [],
    notes: [...(s.isSub && s.parent ? [parentLine(s.parent)] : []), head, noteUrl(s.path, s.line + 1), mirrorUrl(id, inbound)].join('\n'),
    url: mirrorUrl(id, inbound),
    rules: rule ? [rule] : [],
  }
}

// ui-text-keep：写进提醒事项备注、读回来认这一行的格式（Mac 和 iPhone 一字不差）
export const parentLine = (title: string): string => `属于：${title.replace(/[\r\n]+/g, ' ').trim()}`

const OUR_NOTE = /^(来自《|属于：|canvas-notes:\/\/|canvas-today:\/\/task\/)/

/**
 * 提醒事项那一条的备注要改成我们那几行时：人在提醒事项里自己写的（我们那几行上面的）留着，我们那几行换成新的。
 * 我们镜像出去的备注只有我们那几行，和原来一样整个换掉
 */
export function withUserNotes(notes: string | null, ours: string): string {
  const ls = (notes ?? '').replace(/\r\n?/g, '\n').split('\n')
  while (ls.length && (OUR_NOTE.test(ls[ls.length - 1]!.trim()) || !ls[ls.length - 1]!.trim())) ls.pop()
  const own = ls.join('\n').trimEnd()
  return own ? `${own}\n${ours}` : ours
}

/**
 * 在提醒事项里新建的那一条给什么 🆔：照建立时间、标题、到期、备注算，两台 Mac 算出来一样（rid 每台设备不一样，不拿它算；
 * 没有建立时间才拿 rid）。写法和 makeId 一样：六个小写字母或数字
 */
export function claimId(r: RemItem): string {
  if (r.external) return hashId(`ext\n${r.external}`)
  return hashId(r.created ? `created\n${r.created}` : `rid\n${r.rid}`)
}

/**
 * 没有 🆔、要镜像的那一行补什么编号（12-18 起不用随机的）：照路径、标题、日子算，这一篇里同样的第 k 行加上 k。
 * 两台设备（Mac、iPhone、iPad）看到的是同一篇，算出同一个，不会各编一个、短暂出两份
 */
export const fixedId = (path: string, title: string, date: string | null, k = 0): string => hashId(`fixed\n${path}\n${title}\n${date ?? ''}${k ? `\n${k}` : ''}`)

/** 提醒事项列表里要认领的：没有我们的链接、没勾掉（勾掉了的旧条目不往库里搬） */
export const toClaim = (items: RemItem[]): RemItem[] => items.filter((r) => !r.completed && !idFromMirror(r.url, r.notes))

/**
 * 认领提醒事项里新建的那一条（库里那一行刚写好，s 是那一行）：提醒事项那条补上链接、备注加上我们那几行（人写的留着），
 * 别的不一样才改：标题（带了我们的记号、空的）、到期（从闹钟算出日子钟点的）、闹钟（原来没有、照「提醒所有带钟点的待办」要响的）；
 * 优先级、和库里同一刻的闹钟不改（不让它在提醒事项里闪一下）。返回要改的和记下的 base
 */
export function claimPatch(r: RemItem, s: MirrorSource, noteUrl: (path: string, line: number) => string, now: number, remindAll = false): { patch: Partial<RemFields>; base: MirrorBase } {
  const want = mirrorFields({ ...s, remind: remindOf(s, remindAll) }, noteUrl, true)
  const patch: Partial<RemFields> = { url: want.url, notes: withUserNotes(r.notes, want.notes) }
  if (r.title !== want.title) patch.title = want.title
  if (r.due !== want.due) patch.due = want.due
  if (want.alarms.length && !r.alarms.some((a) => !('place' in a))) patch.alarms = want.alarms
  if (want.rules.length && ruleKey(r.rules) !== ruleKey(want.rules)) patch.rules = want.rules
  return {
    patch,
    base: { rid: r.rid, title: want.title, due: want.due, done: false, priority: want.priority, alarms: JSON.stringify(want.alarms), notes: want.notes, at: now, inbound: true, ...rulesBase(want.rules) },
  }
}

/** 提醒事项里的一条（Swift 小助手读出来的） */
export interface RemItem {
  /** EventKit 的 calendarItemIdentifier */
  rid: string
  title: string
  notes: string | null
  url: string | null
  due: string | null
  completed: boolean
  /** 勾掉的那一刻（本地钟点「2026-11-23T15:02」） */
  completedAt: string | null
  priority: number
  alarms: RemAlarm[]
  /** 建的、最后改的时候（毫秒） */
  created: number
  modified: number
  /** 重复规则（小助手 12-18 起 fetch 就带上） */
  rules?: RecurRule[]
  /** EventKit 的 calendarItemExternalIdentifier：几台设备读到的一样（认 Siri 加的那一条用它，取不到用建的时候） */
  external?: string | null
}

/** 上次同步完两边是什么样（每台设备各记一份） */
export interface MirrorBase {
  rid: string
  title: string
  due: string | null
  done: boolean
  priority: number
  /** 写过去的闹钟（JSON） */
  alarms: string
  notes: string
  /** 同步的时候（毫秒） */
  at: number
  /** 没写 🔔、照「提醒所有带钟点的待办」镜像的，在提醒事项里被删了：不再建、本机也不响（rid 是空的） */
  off?: true
  /** 在提醒事项里新建、认领过来的：没有 🔔 也一直镜像着 */
  inbound?: true
  /** 写过去的重复规则（ruleKey）；没有是不重复 */
  rules?: string
  /** 提醒事项里头一次发现不见了的时候（毫秒）：隔一分钟再看一次还不在，才删笔记那一行 */
  missing?: number
}

const rulesBase = (rules: RecurRule[]) => (rules.length ? { rules: ruleKey(rules) } : {})

/** 要写回库里那一行的（调用的人按 🆔 找到那一行，只改那几个字） */
export type WriteBack =
  | { op: 'tick'; id: string; path: string; line: number; title: string; date: string | null }
  | { op: 'untick'; id: string; path: string; line: number; title: string }
  | { op: 'title'; id: string; path: string; line: number; title: string; was: string }
  | { op: 'due'; id: string; path: string; line: number; title: string; date: string | null; time: string | null }
  | { op: 'unremind'; id: string; path: string; line: number; title: string }
  /** 带提醒、要镜像但没有 🆔 的：先给它一个（下一次同步再建）；id 是照路径、标题、日子算的固定编号 */
  | { op: 'assignId'; path: string; line: number; title: string; id?: string }
  /** 提醒事项里删掉了（隔一分钟两次都不在）：笔记那一行（连子任务）删掉，进「最近删除」（调用的人做，applyWriteBacks 不做） */
  | { op: 'trash'; id: string; path: string; line: number; title: string }

export type MirrorNotice =
  | { kind: 'deleted'; id: string; title: string }
  | { kind: 'conflict'; id: string; title: string; field: 'title' | 'due' }
  | { kind: 'massGone'; n: number }

export interface MirrorPlan {
  create: { id: string; fields: RemFields }[]
  update: { id: string; rid: string; patch: Partial<RemFields> }[]
  remove: { id: string; rid: string }[]
  writeBack: WriteBack[]
  /** base 要改成的（null 是不再记）；新建的那几条建好拿到 rid 后由调用的人记 */
  base: Map<string, MirrorBase | null>
  notices: MirrorNotice[]
  /** 同步完还镜像着的（索引里标 ringBy: 'reminders'，本机不再排通知）；新建的建好了调用的人再加上 */
  mirrored: string[]
  /** 库里一下子少了好多条时，先等一等的那几条：🆔 → 头一次发现不见的时候 */
  pendingGone: Record<string, number>
}

export interface MirrorInput {
  /** 库里的待办（有 🆔 的，和带提醒、没 🆔 的） */
  tasks: MirrorSource[]
  /** 那个列表里现在的（包括已完成的） */
  items: RemItem[]
  base: Record<string, MirrorBase>
  /** 现在（毫秒，和文件修改时间、提醒事项的修改时间同一个钟） */
  now: number
  pendingGone?: Record<string, number>
  /** 回到笔记那一行的链接（画布笔记的 canvas-notes://open） */
  noteUrl: (path: string, line: number) => string
  /** 设置「提醒所有带钟点的待办」：有钟点、没写 🔔 的也照「准时」镜像 */
  remindAll?: boolean
  /** 今天「2026-11-24」：remindAll 新镜像的只要这天和以后的（不给就不限） */
  today?: string
  /** 提醒事项里不见了隔多久再看一次还不在才算删了（毫秒，默认 60 秒；端到端测试调短） */
  goneAfter?: number
}

/** 一下子少了这么多条（而且超过一半）当成「不是用户一条条删的」 */
const MASS = 5
/** 库里一下子少了很多条：等这么久还不在再删（切分支、Git 拉的半路） */
const WAIT_GONE = 30_000
/** 两边修改时间差不到这么多算分不清先后 */
const CLOSE = 60_000
/** 提醒事项里不见了：隔这么久再看一次还不在，才算删了 */
const GONE_AFTER = 60_000

/** 库里的一条，remind 换成按 remindOf 算的；implicit：没写 🔔、照「准时」算的 */
type Src = MirrorSource & { implicit: boolean }

/** 镜像过的还接着镜像：还在、还带着 🔔（去掉 📅 的留着，只是没有到期和闹钟）；子任务自己有 🔔 或钟点的也镜像 */
const keeps = (t: MirrorSource) => !!t.remind

/** 两边都改了，谁晚：差不到一分钟分不清 */
function later(vault: number, rem: number): 'vault' | 'rem' | null {
  if (rem - vault > CLOSE) return 'rem'
  if (vault - rem > CLOSE) return 'vault'
  return null
}

const alarmsOf = (due: string | null, remind: string | null): RemAlarm[] => {
  const d = due ? parseDue(due) : null
  const a = alarmOf(d?.date ?? null, d?.time ?? null, remind)
  return a ? [a] : []
}

export function planMirror(inp: MirrorInput): MirrorPlan {
  const out: MirrorPlan = { create: [], update: [], remove: [], writeBack: [], base: new Map(), notices: [], mirrored: [], pendingGone: {} }
  const base = inp.base
  /** 要镜像的新的一条：没做完、有 📅、🔔 认得出（子任务自己有的也算）；没写 🔔 的只要今天和以后的 */
  const wantsNew = (t: Src) => !t.done && !!t.date && !!t.remind && !!parseRemind(t.remind) && (!t.implicit || !inp.today || t.date >= inp.today)
  const tasks: Src[] = inp.tasks.map((t) => {
    const remind = remindOf(t, !!inp.remindAll)
    return { ...t, remind, implicit: !!remind && !t.remind }
  })
  // 库里有 🆔 的按 🆔 找（同一个 🆔 抄了两行的用第一行）；带提醒、没 🆔 的先给它一个固定的（照路径、标题、日子算）
  const byId = new Map<string, Src>()
  const same = new Map<string, number>()
  for (const t of [...tasks].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line))) {
    if (t.id) {
      if (!byId.has(t.id)) byId.set(t.id, t)
      continue
    }
    const k = `${t.path}\n${t.title}\n${t.date ?? ''}`
    const n = same.get(k) ?? 0
    same.set(k, n + 1)
    if (wantsNew(t)) out.writeBack.push({ op: 'assignId', path: t.path, line: t.line, title: t.title, id: fixedId(t.path, t.title, t.date, n) })
  }
  // 提醒事项里认得出的，按 🆔 分组
  const groups = new Map<string, RemItem[]>()
  for (const r of inp.items) {
    const id = idFromMirror(r.url, r.notes)
    if (!id) continue
    const g = groups.get(id)
    if (g) g.push(r)
    else groups.set(id, [r])
  }
  // 同一个 🆔 好几条：两台设备各建了一份（留先建的，删别的没做完的），或者重复的那一条勾掉后系统留下的已完成那几条（不删，是记录）
  const rem = new Map<string, RemItem>()
  for (const [id, rs] of groups) {
    if (!byId.has(id) && !base[id]) continue
    rs.sort((a, b) => a.created - b.created || (a.rid < b.rid ? -1 : a.rid > b.rid ? 1 : 0))
    // 几台设备都留先建的、没勾的那条（算出来一样才收敛）；已完成的几条（重复的勾掉后系统留下的记录）不删
    const keep = rs.find((r) => !r.completed) ?? rs.find((r) => r.rid === base[id]?.rid) ?? rs[0]!
    rem.set(id, keep)
    for (const r of rs) if (r !== keep && !r.completed) out.remove.push({ id, rid: r.rid })
  }

  // 记着 off 的不在提醒事项里，不算进「一下子少了好多条」
  const baseIds = Object.keys(base).filter((id) => !base[id]!.off)
  // 提醒事项里一下子少了好多条（别的设备关了镜像、列表被清空、换了账户）：不当成一条条删的，重新放进去
  const vanished = baseIds.filter((id) => !rem.has(id))
  const massVanish = vanished.length >= MASS && vanished.length * 2 > baseIds.length
  if (massVanish) out.notices.push({ kind: 'massGone', n: vanished.length })
  // 库里一下子少了好多条（切分支、Git 拉的半路）：先等 30 秒
  const goneFromVault = baseIds.filter((id) => !byId.has(id) && rem.has(id))
  const massGoneVault = goneFromVault.length >= MASS && goneFromVault.length * 2 > baseIds.length

  // 在提醒事项里新建的那一条，两台设备同时认领、看到的标题不一样（Siri 加完马上改了名）：🆔 一样（claimId 不看标题），
  // Git 合起来是同一篇里两行同一个 🆔。留标题和提醒事项里现在一样的那行（没有就留前面那行），别的进「最近删除」，两台删的是同一行
  const lines = new Map<string, Src[]>()
  for (const t of tasks) if (t.id && !t.done) lines.set(t.id, [...(lines.get(t.id) ?? []), t])
  for (const [id, ls] of lines) {
    if (ls.length < 2 || ls.some((l) => l.path !== ls[0]!.path)) continue
    const r = groups.get(id)?.find((x) => !x.completed)
    if (!base[id]?.inbound && !(r && isInbound(r))) continue
    const sorted = [...ls].sort((a, b) => a.line - b.line)
    const keep = sorted.find((l) => r && l.title === cleanTitle(r.title)) ?? sorted[0]!
    for (const l of sorted) if (l !== keep) out.writeBack.push({ op: 'trash', id, path: l.path, line: l.line, title: l.title })
    byId.set(id, keep)
  }

  const create = (v: MirrorSource, inbound = false) => out.create.push({ id: v.id!, fields: mirrorFields(v, inp.noteUrl, inbound) })
  /** 这次已经处理过的（重复的勾掉了、换成了下一次那一行） */
  const handled = new Set<string>()

  const ids = new Set<string>([...Object.keys(base), ...rem.keys()])
  for (const [id, v] of byId) if (wantsNew(v)) ids.add(id)

  // 重复的（交给系统重复的那几条）先看：勾掉了一次的，两边都换成下一次
  for (const id of ids) {
    const b = base[id]
    const v = byId.get(id)
    const g = groups.get(id)
    if (!b?.rules || !v || !g || b.off) continue
    if (v.done ? noteTicked(id, v, b, g) : remTicked(id, v, b, g)) handled.add(id)
  }

  for (const id of ids) {
    if (handled.has(id)) continue
    const v = byId.get(id) ?? null
    const r = rem.get(id) ?? null
    let b = base[id] ?? null
    if (b?.off) {
      // 照「准时」镜像的在提醒事项里删掉了（12-18 前的记录）：还是没写 🔔 的就一直不建；写上了 🔔、没了、不再算提醒的，忘掉这一笔
      if (v && v.implicit && keeps(v)) continue
      out.base.set(id, null)
      b = null
    }
    if (!b) {
      if (v && !r) {
        if (wantsNew(v)) create(v)
      } else if (v && r && (keeps(v) || isInbound(r))) adopt(v, r)
      // 提醒事项里有、库里没有这个 🆔，又没记过：别的库、别的设备的，不碰
      continue
    }
    if (!v) {
      // 库里那一行删掉了：提醒事项里跟着删
      if (!r) out.base.set(id, null)
      else if (massGoneVault) {
        const first = inp.pendingGone?.[id] ?? inp.now
        if (inp.now - first >= WAIT_GONE) {
          out.remove.push({ id, rid: r.rid })
          out.base.set(id, null)
        } else out.pendingGone[id] = first
      } else {
        out.remove.push({ id, rid: r.rid })
        out.base.set(id, null)
      }
      continue
    }
    if (!keeps(v) && !b.inbound) {
      // 去掉了 🔔（在提醒事项里新建的没有 🔔 也接着镜像）：那边删掉，以后本机自己管（没提醒就不响）
      if (r) out.remove.push({ id, rid: r.rid })
      out.base.set(id, null)
      continue
    }
    if (!r) {
      if (massVanish) {
        out.base.set(id, null)
        if (!v.done) create(v, !!b.inbound)
      } else if (v.done) {
        // 在提醒事项里清掉了做完的那条：笔记里做完的记录留着
        out.base.set(id, null)
      } else if (b.missing !== undefined && inp.now - b.missing >= (inp.goneAfter ?? GONE_AFTER)) {
        // 在提醒事项里删掉了，隔一分钟两次都不在：笔记那一行删掉、进「最近删除」，提示一次
        out.base.set(id, null)
        out.writeBack.push({ op: 'trash', id, path: v.path, line: v.line, title: v.title })
        out.notices.push({ kind: 'deleted', id, title: v.title })
      } else {
        // 头一次不见（可能 iCloud 还没传完）：记下时候，下一次再看
        out.base.set(id, { ...b, missing: b.missing ?? inp.now })
      }
      continue
    }
    merge(id, v, r, b)
  }

  /** 下一次那一行（勾掉时 completeTask 照原 🆔 和日子算出编号，在库里找它） */
  function nextLine(id: string, v: Src): Src | null {
    for (const t of tasks) if (t.id && !t.done && t.title === v.title && t.date && t.id === nextId(id, t.date)) return t
    return null
  }

  /** 镜像着下一次那一行：提醒事项里那一条改成指着它（链接、备注、到期），不新建也不勾掉（系统那一条接着重复） */
  function rebind(r: RemItem, y: Src, inbound: boolean) {
    const want = mirrorFields(y, inp.noteUrl, inbound)
    const patch: Partial<RemFields> = { url: want.url, notes: withUserNotes(r.notes, want.notes) }
    if (r.title !== want.title) patch.title = want.title
    if (r.due !== want.due) patch.due = want.due
    if (JSON.stringify(r.alarms) !== JSON.stringify(want.alarms)) patch.alarms = want.alarms
    if (r.priority !== want.priority) patch.priority = want.priority
    if (ruleKey(r.rules) !== ruleKey(want.rules)) patch.rules = want.rules
    out.update.push({ id: y.id!, rid: r.rid, patch })
    out.base.set(y.id!, { rid: r.rid, title: want.title, due: want.due, done: false, priority: want.priority, alarms: JSON.stringify(want.alarms), notes: want.notes, at: inp.now, ...(inbound ? { inbound: true as const } : {}), ...rulesBase(want.rules) })
    handled.add(y.id!)
  }

  /** 库里勾掉了重复的那一条（下面已经有下一次那一行）：提醒事项那一条换成指着下一次，不去勾它 */
  function noteTicked(id: string, v: Src, b: MirrorBase, g: RemItem[]): boolean {
    const r = g.find((x) => x.rid === b.rid && !x.completed)
    const y = nextLine(id, v)
    if (!r || !y || base[y.id!]) return false
    out.base.set(id, null)
    rebind(r, y, !!b.inbound)
    return true
  }

  /**
   * 在提醒事项里勾掉了重复的那一条。苹果没写清楚勾掉后数据怎么变，几种都认（test/mirror-repeat.test.ts 一种一条）：
   * A 原来那条到期挪到下一次、另有一条已完成的；B 原来那条勾上了、另有一条没勾的是下一次；C 原来那条勾上了、没有下一次；
   * D 原来那条到期正好挪到规则的下一次、没有已完成的那条。
   * 都是：库里勾掉那一行（completeTask 在下面写出下一次），还有没勾的那一条就换成指着下一次；已完成的那几条留在提醒事项里当记录
   */
  function remTicked(id: string, v: Src, b: MirrorBase, g: RemItem[]): boolean {
    const prim = g.find((x) => x.rid === b.rid)
    if (!prim) return false
    const copies = g.filter((x) => x.rid !== b.rid && x.completed && x.created >= b.at - CLOSE)
    const live = g.find((x) => !x.completed) ?? null
    const rule = v.repeat ? parseRepeat(v.repeat) : null
    if (!rule || rule.afterDone) return false
    let at: string | null
    if (!prim.completed && copies.length) at = copies.map((c) => c.completedAt ?? '').sort().pop() || null
    else if (prim.completed) at = prim.completedAt
    else if (advanced(b.due, prim.due, v.repeat!)) at = null
    else return false
    const day = at?.slice(0, 10) ?? inp.today ?? v.date ?? null
    if (!day) return false
    out.writeBack.push({ op: 'tick', id, path: v.path, line: v.line, title: v.title, date: day })
    out.base.set(id, null)
    const next = nextDate(rule, v.date, day)
    if (live) {
      // 下一次那一行这次还没写出来（写回之后才有）：照它将来的样子先记下，下一次同步两边一比就对上了
      const y: Src = { ...v, id: nextId(id, next), date: next, done: false }
      rebind(live, y, !!b.inbound)
    }
    return true
  }

  /** 到期正好按规则往后挪了一次（D 那种：没有已完成的那条，只是到期变了） */
  function advanced(was: string | null, now: string | null, repeat: string): boolean {
    const a = was ? parseDue(was) : null
    const c = now ? parseDue(now) : null
    const rule = parseRepeat(repeat)
    return !!a && !!c && !!rule && a.time === c.time && c.date === nextDate(rule, a.date, a.date)
  }

  /** 认领一条没记过的（另一台设备建的、本机记录丢了）：库里的为准，勾掉优先 */
  function adopt(v: Src, r: RemItem) {
    const id = v.id!
    const inbound = isInbound(r)
    const want = mirrorFields(v, inp.noteUrl, inbound)
    const patch: Partial<RemFields> = {}
    if (r.title !== want.title) patch.title = want.title
    if (r.due !== want.due) patch.due = want.due
    const done = v.done || r.completed
    if (done !== r.completed) patch.completed = done
    if (r.completed && !v.done) out.writeBack.push({ op: 'tick', id, path: v.path, line: v.line, title: v.title, date: r.completedAt ? r.completedAt.slice(0, 10) : null })
    if (r.priority !== want.priority) patch.priority = want.priority
    if (JSON.stringify(r.alarms) !== JSON.stringify(want.alarms)) patch.alarms = want.alarms
    const notes = withUserNotes(r.notes, want.notes)
    if (r.notes !== notes) patch.notes = notes
    if (r.url !== want.url) patch.url = want.url
    if (!done && ruleKey(r.rules) !== ruleKey(want.rules)) patch.rules = want.rules
    if (Object.keys(patch).length) out.update.push({ id, rid: r.rid, patch })
    out.base.set(id, { rid: r.rid, title: want.title, due: want.due, done, priority: want.priority, alarms: JSON.stringify(want.alarms), notes: want.notes, at: inp.now, ...(inbound ? { inbound: true as const } : {}), ...rulesBase(want.rules) })
  }

  /** 三方比：库里现在、提醒事项里现在、上次同步完 */
  function merge(id: string, v: Src, r: RemItem, b: MirrorBase) {
    const want = mirrorFields(v, inp.noteUrl, !!b.inbound)
    const patch: Partial<RemFields> = {}
    const wb: WriteBack[] = []
    const at = { id, path: v.path, line: v.line }
    const who = later(v.modified, r.modified)

    // 标题
    const rTitle = cleanTitle(r.title)
    let title: string
    const vT = want.title !== b.title
    const rT = rTitle !== b.title
    if (vT && rT && want.title !== rTitle) {
      if (who === 'rem') {
        title = rTitle
        wb.push({ op: 'title', ...at, title: rTitle, was: v.title })
      } else {
        title = want.title
        if (!who) out.notices.push({ kind: 'conflict', id, title: want.title, field: 'title' })
      }
    } else if (rT) {
      title = rTitle
      if (rTitle !== want.title) wb.push({ op: 'title', ...at, title: rTitle, was: v.title })
    } else title = want.title
    if (r.title !== title) patch.title = title

    // 到期（📅 日子和钟点）
    let due: string | null
    const vD = want.due !== b.due
    const rD = r.due !== b.due
    const backDue = (d: string | null) => {
      const p = d ? parseDue(d) : null
      wb.push({ op: 'due', ...at, title: title, date: p?.date ?? null, time: p?.time ?? null })
    }
    if (vD && rD && want.due !== r.due) {
      if (who === 'rem') {
        due = r.due
        backDue(r.due)
      } else {
        due = want.due
        if (!who) out.notices.push({ kind: 'conflict', id, title, field: 'due' })
      }
    } else if (rD) {
      due = r.due
      if (r.due !== want.due) backDue(r.due)
    } else due = want.due
    if (r.due !== due) patch.due = due

    // 勾没勾：两边都改了就勾掉优先
    const vX = v.done !== b.done
    const rX = r.completed !== b.done
    const done = vX && rX ? v.done || r.completed : vX ? v.done : rX ? r.completed : b.done
    if (done !== r.completed) patch.completed = done
    if (done !== v.done)
      wb.push(done ? { op: 'tick', ...at, title, date: r.completedAt ? r.completedAt.slice(0, 10) : null } : { op: 'untick', ...at, title })

    // 优先级、闹钟、备注、链接、重复规则：库为准，只在库里变了时写过去（提醒事项里手改的这几样不跟它抢）
    if (want.priority !== b.priority) patch.priority = want.priority
    const alarms = alarmsOf(due, v.remind)
    const alarmsJ = JSON.stringify(alarms)
    if (alarmsJ !== b.alarms) patch.alarms = alarms
    if (want.notes !== b.notes) patch.notes = withUserNotes(r.notes, want.notes)
    if (r.url !== want.url) patch.url = want.url
    if (!done && ruleKey(want.rules) !== (b.rules ?? ruleKey([]))) patch.rules = want.rules

    out.writeBack.push(...wb)
    if (Object.keys(patch).length) out.update.push({ id, rid: r.rid, patch })
    out.base.set(id, { rid: r.rid, title, due, done, priority: want.priority, alarms: alarmsJ, notes: want.notes, at: inp.now, ...(b.inbound ? { inbound: true as const } : {}), ...(done ? (b.rules ? { rules: b.rules } : {}) : rulesBase(want.rules)) })
  }

  // 同步完还镜像着的：原来记着的（没被拿掉）加上这次认领、改过的
  const final = new Map<string, MirrorBase | null>(Object.entries(base))
  for (const [id, b] of out.base) final.set(id, b)
  out.mirrored = [...final].filter(([, b]) => b !== null).map(([id]) => id)
  return out
}

/** 那一行在第几行：先看原来的行号，不对就按 🆔 找（外面在上面加了几行）；加编号的按行号和标题认 */
function locate(text: string, w: WriteBack): number | null {
  const at = (n: number) => {
    const l = lineAt(text, n)
    return l === undefined ? null : parseTaskLine(l)
  }
  if (w.op === 'assignId') {
    const ok = (n: number) => {
      const t = at(n)
      // 没写 🔔、照「提醒所有带钟点的待办」镜像的也要编号：有钟点就算
      return !!t && !t.id && (!!t.remind || (!!t.date && !!t.time)) && t.title === w.title
    }
    if (ok(w.line)) return w.line
    const n = splitLines(text).length
    let best: number | null = null
    for (let i = 0; i < n; i++) if (ok(i) && (best === null || Math.abs(i - w.line) < Math.abs(best - w.line))) best = i
    return best
  }
  if (at(w.line)?.id === w.id) return w.line
  const n = splitLines(text).length
  for (let i = 0; i < n; i++) if (at(i)?.id === w.id) return i
  return null
}

/**
 * 把同步要写回的几样改进这一篇（同一篇的几样按顺序一样样改）：按 🆔 找那一行，只改那几个字；
 * 勾掉重复的照 completeTask 在下面加下一次那一条（编号照原编号和日子算）；newId 给要补 🆔 的那一行发编号。找不到那一行的放进 missing，不改
 */
export function applyWriteBacks(text: string, wbs: WriteBack[], today: string, newId: () => string): { text: string; applied: WriteBack[]; missing: WriteBack[] } {
  let out = text
  const applied: WriteBack[] = []
  const missing: WriteBack[] = []
  for (const w of wbs) {
    // 删掉进「最近删除」要连那份记录一起写：调用的人做
    if (w.op === 'trash') continue
    const n = locate(out, w)
    if (n === null) {
      missing.push(w)
      continue
    }
    switch (w.op) {
      case 'tick':
        if (!parseTaskLine(lineAt(out, n)!)!.done) out = completeTask(out, n, w.date ?? today).text
        break
      case 'untick':
        out = editLine(out, n, (l) => setDone(l, false, today))
        break
      case 'title':
        if (w.title.trim()) out = editLine(out, n, (l) => setTitle(l, w.title))
        break
      case 'due':
        out = editLine(out, n, (l) => (w.date ? setTime(setDate(l, w.date), w.time, today) : setDate(l, null)))
        break
      case 'unremind':
        out = editLine(out, n, (l) => setRemind(l, null))
        break
      case 'assignId':
        out = editLine(out, n, (l) => setId(l, w.id ?? newId()))
        break
    }
    applied.push(w)
  }
  return { text: out, applied, missing }
}
