/**
 * 课程笔记插件（task-29yit，设计页「学习流程」课程笔记插件一节）两边共用的：课程目录长什么样、后台生成到哪了、估计怎么算、
 * 小窗问宿主要东西的接口（CourseNotesApi）。不依赖 Electron、React、DOM：画布笔记的内置插件和「画布笔记」Chrome 插件
 * 用同一个小窗组件（renderer/plugins/course-notes/panel.tsx），各自实现这个接口（内置的走主进程插件，Chrome 的走本机端口）。
 */

/** 生成笔记的三类；测验不生成，只数 */
export type CourseKind = 'video' | 'reading' | 'lab'
export const KINDS: readonly CourseKind[] = ['video', 'reading', 'lab']

/** 界面文字：画布笔记传 useT()，Chrome 插件传自己的；不给照中文原句 */
export type Translate = (key: string, p?: Record<string, string | number>) => string
export const ZH: Translate = (k, p) => k.replace(/\{(\w+)\}/g, (_, n: string) => String(p?.[n] ?? ''))

export function kindName(k: CourseKind, t: Translate = ZH): string {
  return k === 'video' ? t('视频') : k === 'reading' ? t('阅读') : 'Jupyter Notebook'
}

export interface CourseItem {
  /** 网站上这一项的编号（同一门课里唯一） */
  id: string
  kind: CourseKind
  title: string
  /** 多长（分钟）：视频是片长，阅读、Notebook 是网站写的大约要多久 */
  min: number
  /** 这一项在网站上的地址（生成时打开它读字幕、正文、Notebook；笔记里点时间回到这里） */
  url: string
  /** 计分的编程作业：只放题目说明和自己写的代码，不放参考答案 */
  graded?: boolean
}

export interface CourseWeek {
  n: number
  title: string
  items: CourseItem[]
  /** 测验几个（不生成笔记） */
  quizzes: number
}

/** 认出来的一门课 */
export interface CourseOutline {
  /** 哪个网站（「coursera」） */
  site: string
  /** 这门课的身份（「coursera:advanced-learning-algorithms」）：后台活、已生成按它对 */
  key: string
  title: string
  /** 标题下面那一行（「Machine Learning Specialization · Course 2」）；没认出来不写 */
  series?: string
  /** 网站的域名（标题下那一行最后写它） */
  host: string
  url: string
  weeks: CourseWeek[]
  /** 这一页是第几周（打开时展开这一周、勾上这一周没生成的） */
  week?: number
}

/** 写笔记能选的一项：跟随 AI 对话，或者某一家的某个模型 */
export interface NoteModel {
  /** 「follow」或「claude:sonnet」 */
  id: string
  /** 「Claude Code · Sonnet 5.5」；跟随时是 AI 对话那一家现在的 */
  label: string
  /** ok 能用；login 没登录（点不了，写「未登录」）；missing 没装（不列） */
  state: 'ok' | 'login'
  /** 比 Sonnet 慢几倍、用量几倍（估计用） */
  slow: number
  cost: number
}
export const FOLLOW = 'follow'

export type JobStatus = 'running' | 'paused' | 'stopped' | 'done'

/** 一项有几步：视频读字幕、截画面、写笔记、核对字幕；阅读、Notebook 读、写、核对 */
export const STEP_COUNT: Record<CourseKind, number> = { video: 4, reading: 3, lab: 3 }

/** 做到的那一步怎么写（底栏、小窗：「读字幕」「截画面」……） */
export function stepName(kind: CourseKind, step: number, t: Translate = ZH): string {
  if (kind === 'video') return [t('读字幕'), t('截画面'), t('写笔记'), t('核对字幕')][step] ?? ''
  if (kind === 'reading') return [t('读正文'), t('写笔记'), t('核对')][step] ?? ''
  return [t('读 Notebook'), t('写笔记'), t('核对')][step] ?? ''
}

/** 后台生成这一轮（一次只有一门课在生成） */
export interface CourseJob {
  /** 哪门课（CourseOutline.key） */
  course: string
  title: string
  status: JobStatus
  /** 这一轮要做的，按课程顺序 */
  queue: string[]
  /** 每一项的名字和类型（底栏点开列每一项用；不用再问目录） */
  items: Record<string, { title: string; kind: CourseKind }>
  /** 正在做的（同时做几项）和做到第几步 */
  running: { id: string; step: number }[]
  /** 这一轮做好的（含待核对的） */
  done: string[]
  /** 没做成的：一句原因 */
  failed: Record<string, string>
  /** 点了暂停、在做的还没做完：做完就停 */
  pausing: boolean
  /** 做好的写在库里哪一篇（底栏点开那一项打开它） */
  paths?: Record<string, string>
  /** 做好的里核对没过的：几处（「待核对」） */
  review?: Record<string, number>
}

/** 这门课在库里已经有的笔记：项 → 那一篇（库里的路径）和待核对几处 */
export type CourseMade = Record<string, { path: string; review: number }>

/** 小窗打开一门课时要的：库里已有的、这一轮、存到哪、默认勾哪几类、写笔记用哪个 */
export interface CourseView {
  made: CourseMade
  /** 这门课的后台活（别的课在生成时也给，小窗写那一门在生成） */
  job: CourseJob | null
  /** 存到哪（库里的路径，「课程/Advanced Learning Algorithms」） */
  folder: string
  kinds: Record<CourseKind, boolean>
  model: string
  /** 同时生成几项、写完核不核对（估计照这两样算；不给是 2 项、核对） */
  parallel?: number
  check?: boolean
}

/**
 * 小窗问宿主要的。内置插件：主进程的课程笔记插件（renderer/plugins/course-notes/index.tsx 的 builtinApi）；
 * Chrome 插件：本机端口（Chrome 那条线写）。打开笔记、设置这两样宿主没有就不给（小窗里点不了）
 */
export interface CourseNotesApi {
  /** 这一页是哪门课；不是课程页是 null */
  outline(): Promise<CourseOutline | null>
  view(course: CourseOutline): Promise<CourseView>
  /** 后台活、库里的笔记变了（再问一次 view） */
  onChange(cb: () => void): () => void
  models(): Promise<NoteModel[]>
  setModel(id: string): Promise<void>
  /** 生成勾着的这几项（照课程顺序做）；kinds 是这次勾着的三类（下次打开照这次） */
  start(course: CourseOutline, items: string[], kinds: Record<CourseKind, boolean>): Promise<void>
  /** 在做的这一项做完就停 */
  pause(): Promise<void>
  resume(): Promise<void>
  /** 在做的丢掉、做好的留着 */
  stop(): Promise<void>
  /** 点「已生成」的那一项：打开那一篇 */
  openNote?(path: string): void
}

/** 「1 小时 42 分」「46 分钟」 */
export function fmtMin(min: number, t: Translate = ZH): string {
  const m = Math.round(min)
  if (m < 60) return t('{n} 分钟', { n: m })
  return m % 60 ? t('{h} 小时 {m} 分', { h: Math.floor(m / 60), m: m % 60 }) : t('{h} 小时', { h: Math.floor(m / 60) })
}

/** 「约 1097 万 token」 */
export const fmtTokens = (n: number, t: Translate = ZH) => (n >= 10_000 ? t('约 {n} 万 token', { n: Math.round(n / 10_000) }) : t('约 {n} token', { n: Math.round(n) }))

/** 估计的几个数（设置 › 估计 里照写） */
export const EST = {
  /** 每项固定（读提示词、规范、写一篇） */
  perItem: 100_000,
  /** 视频每多 1 分钟多读的字幕 */
  perMin: 1300,
  /** 写一项（Sonnet）大约几分钟，视频每分钟再加多少 */
  itemMin: 1.1,
  minPerMin: 0.05,
  /** Notebook、阅读按多长的视频算（说明文字和代码的长短） */
  labAs: 8,
  readingAs: 3,
  /** 写完核对一次：时间和用量各加三成 */
  check: 1.3,
}

/**
 * 开始前的估计：多久、大概用多少。换算沿用「看视频自动做笔记」那份设计真跑两集的数（EST），写完核对一次加三成；
 * 同时做几项按 parallel 分
 */
export function estimate(items: CourseItem[], model: Pick<NoteModel, 'slow' | 'cost'>, parallel = 2, check = true): { items: number; videoMin: number; minutes: number; tokens: number } {
  const k = check ? EST.check : 1
  const videoMin = items.filter((x) => x.kind === 'video').reduce((n, x) => n + x.min, 0)
  const eff = items.reduce((n, x) => n + (x.kind === 'video' ? x.min : x.kind === 'lab' ? EST.labAs : EST.readingAs), 0)
  const tokens = (items.length * EST.perItem + eff * EST.perMin) * model.cost * k
  const minutes = ((items.length * EST.itemMin + eff * EST.minPerMin) / Math.max(1, parallel)) * model.slow * k
  return { items: items.length, videoMin, minutes: Math.max(1, Math.round(minutes)), tokens }
}

/** 一家一个模型写一项比 Sonnet 慢几倍、用量几倍（上一版设计真跑：Opus 慢一倍、用量约 4.7 倍；别家按跑过的 DeepSeek 估） */
export function modelCost(engine: string, model?: string): { slow: number; cost: number } {
  const m = `${engine}:${model ?? ''}`.toLowerCase()
  if (/haiku/.test(m)) return { slow: 0.6, cost: 0.35 }
  if (/sonnet/.test(m)) return { slow: 1, cost: 1 }
  if (engine === 'claude') return { slow: 2, cost: 4.7 }
  if (engine === 'opencode') return { slow: 0.8, cost: 0.4 }
  return { slow: 1.2, cost: 1.4 }
}

/**
 * 一项都没勾时大按钮那里写什么（按钮不出，写一句）：勾着的这几类每一项都生成过了写「全部已生成」，还有没生成的写「未选择任何项」。
 * left 是还能勾的（没生成的）有几项。做完一轮、这一周还有没生成的时候不能说都生成了
 */
export const emptyNote = (left: number, t: Translate = ZH) => (left ? t('未选择任何项') : t('全部已生成'))

/** 这一轮进度：共几项、做好几项 */
export const progressOf = (j: CourseJob) => ({ total: j.queue.length, done: j.done.length })

/** 一行的状态 */
export type RowState = 'made' | 'review' | 'running' | 'queued' | 'failed' | 'none'
export function rowState(j: CourseJob | null, made: CourseMade, id: string): RowState {
  if (made[id]) return made[id]!.review ? 'review' : 'made'
  if (!j) return 'none'
  if (j.failed[id]) return 'failed'
  if (j.running.some((r) => r.id === id)) return 'running'
  if ((j.status === 'running' || j.status === 'paused') && j.queue.includes(id) && !j.done.includes(id)) return 'queued'
  return 'none'
}

/** 停了以后还没做的（「继续生成 N 项」） */
export const leftOf = (j: CourseJob) => j.queue.filter((id) => !j.done.includes(id) && !j.failed[id])
