/**
 * 读写核心交出来的样子（索引、改动请求、结果）。从画布今日 shared/api.ts 挪来（task-4wcw1）：画布今日的界面、主进程、
 * 命令 canvas-today、MCP 工具都认这一份。只有类型，界面引用不会带进 Node 的东西。
 */
import type { Habit, ISODate, Prio, RingBy, WhenFields } from '@cn/tasks'
import type { FeedsSrc } from './feeds-link'
import type { McSrc } from './mc-link'

/** 索引里的一条待办（库里某篇笔记的某一行） */
export interface TaskView {
  /** 这一份索引里认它的名字：笔记路径#行号（行号变了名字就变，界面按 findAgain 找回来） */
  key: string
  /** 🆔：有编号的才有 */
  id: string | null
  /** 提醒记录里认它的名字：有 🆔 用 🆔，没有用路径 + 标题 + 日子算的 */
  rkey: string
  path: string
  /** 第几行，从 0 数 */
  line: number
  /** 这一行原文（不带换行） */
  raw: string
  title: string
  done: boolean
  cancelled: boolean
  /** [/] 做了一半：还算没做完，显示成「进行中」 */
  doing: boolean
  date: string | null
  time: string | null
  remind: string | null
  repeat: string | null
  prio: Prio
  /** 优先级记号是 ⏬（最低）：prio 是 1，四象限放第 4 格（不重要不紧急）；🔽 放第 3 格 */
  lowest?: boolean
  doneDate: string | null
  /** 估时（分钟）：那一行的「[估时:: 30分钟]」（排一天的时间块多长）；没写是 null */
  minutes: number | null
  /**
   * 抄了好几遍的同一条（滴答同步抄进每天的日记，@cn/tasks dupes.ts）：只显示一份，文件不动。
   * 不显示的那几份这里是显示的那份的 key；显示的那份是 null，它的 dups 是另外几份的 key
   */
  dupOf: string | null
  dups: string[]
  /** 上一层待办的 key（子任务才有） */
  parent: string | null
  subs: string[]
  depth: number
  /** 上面最近的标题（「这周」）和它的级别 */
  heading: string | null
  headingLevel: number
  /** 那个标题在第几行（同名的两节分得开） */
  headingLine: number | null
  /** 谁来响：镜像进系统提醒事项了的由提醒事项响（画布今日 main/mirror.ts），本机不排通知；别的是 app */
  ringBy: RingBy
  /** MeetCaption 写进上课记录的（这一行带 ▶ 时间）：来自哪节课、哪一刻（mc-link.ts）；别的是 null */
  mc: McSrc | null
  /** 画布订阅写进来的稍后读（这一行带 canvas-feeds://item/ 链接，feeds-link.ts）；别的没有 */
  feeds?: FeedsSrc | null
}

export interface NoteView {
  path: string
  /** 文件名（画布笔记里标题就是文件名） */
  title: string
  /** 所在文件夹，用「 › 」连起来（课程 › ecp） */
  folder: string
  mtimeMs: number
}

/** 一个习惯（习惯/<名字>.md，@cn/tasks habit.ts） */
export interface HabitView extends Habit {
  /** 不是 UTF-8、换行不规整：只读，不打卡 */
  readOnly: boolean
}

export interface Snapshot {
  /** 每改一次加一 */
  version: number
  tasks: TaskView[]
  notes: NoteView[]
  habits: HabitView[]
}

export type EditOp =
  | { op: 'done'; done: boolean }
  /** 不做了：[-] 加 ❌ 今天（排一天「不做了」） */
  | { op: 'cancel' }
  /** 估时（分钟）；null 拿掉 */
  | { op: 'minutes'; minutes: number | null }
  | { op: 'date'; date: string | null; time?: string | null }
  | { op: 'time'; time: string | null }
  | { op: 'remind'; remind: string | null }
  | { op: 'repeat'; repeat: string | null }
  /** 日子、钟点、提醒、重复一起照这样写（定日子和时间的选择器，task-pd289；null 是拿掉那一项） */
  | { op: 'when'; when: WhenFields }
  | { op: 'prio'; prio: Prio; lowest?: boolean }
  | { op: 'title'; title: string }
  | { op: 'addSub'; title: string }
  | { op: 'delete' }
  | { op: 'move'; to: string }

export interface EditReq {
  path: string
  line: number
  /** 界面看到的那一行原文：文件里这一行不是它了，就按原文去找（外面改过），找不到就不改 */
  raw: string
  edit: EditOp
}

export type EditResult =
  | {
      ok: true
      /** 撤销用 */
      undo: string
      path: string
      /** 改完这一条在第几行（从 0 数） */
      line: number
      /** 改完这一行的原文 */
      raw: string
      /** 重复的那条勾掉后，新加的下一条 */
      next?: { line: number; date: string }
      /** 挪进了哪篇 */
      movedTo?: string
      /** 抄了好几遍的同一条：另外几份一起改了几份 */
      copies?: number
    }
  | { ok: false; reason: 'gone' | 'readonly' | 'failed'; message?: string }

export type AddCtx = 'today' | 'tomorrow' | 'week' | 'inbox' | { note: string }

export type AddResult =
  | { ok: true; undo: string; path: string; line: number; raw: string; title: string; date: string | null; time: string | null; created: boolean }
  | { ok: false; reason: 'empty' | 'failed'; message?: string }

export type HabitOp =
  | { op: 'check'; path: string; date: string; on: boolean }
  | { op: 'new'; name: string; rule: string }
  | { op: 'rule'; path: string; rule: string }
  | { op: 'delete'; path: string }

export type HabitResult = { ok: true; undo: string; path: string } | { ok: false; reason: 'exists' | 'empty' | 'gone' | 'readonly' | 'failed'; message?: string }

/** AI 改动单里的一条：哪一条（收下时认行用的 key、path、line、raw），原来什么样，改成什么样（只写要改的） */
export interface PlanChange {
  key: string
  title: string
  path: string
  line: number
  raw: string
  from: { date: ISODate | null; time: string | null; prio: Prio }
  date?: ISODate
  /** null：拿掉钟点 */
  time?: string | null
  prio?: Prio
  steps?: string[]
}
