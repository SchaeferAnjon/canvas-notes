/**
 * AI 动手时在哪亮（DESIGN.v3 2.3，流光方向 A2）：主进程 ai:act 说的开始、只亮一处、去拿、做完 / 停下，记在这里；
 * 白板、文档、网页上的那层（ai-act.tsx）、文档里那一段（ai-spot.ts）、AI 输入框边上那一圈（composer.tsx）都读它。
 * 做完、停下以后还留一会儿：光收成一圈再淡掉，提示条换成「整理好了 · 挪了N张卡 · 撤回」1.8 秒后收起。
 * AI 没在动手时这里是空的，什么都不画、不跑。
 */
import * as C from './ai-chats'
import type { AiAct, AiActArea } from '../shared/agent'
import type { ActLines, ActTally } from '../shared/ai-act'
import { ipcOn } from './crash/ipc'

export interface ActEnd {
  stopped: boolean
  commit: string | null
  tally: ActTally
  /**
   * 收尾走到哪一步。整块做完：0 光加速跑 0.6 秒 → 1 整圈亮成一圈 0.4 秒 → 2 光淡掉、提示条「整理好了…撤回」1.8 秒 → 3 提示条退场；
   * 整块停下：2 光淡掉、「停下了 · 做完的N步留着」1.6 秒 → 3；只亮一处：1 那一圈停住 → 2 淡掉（停下的：那一处说「停下了」1.6 秒 → 3）
   */
  step: 0 | 1 | 2 | 3
  /** 点了提示条上的「撤回」 */
  undone?: boolean
  /** 文档栏：这一篇在这次提交里加减了几行（「改好了 · +20 −0」） */
  lines?: ActLines
}

export interface ActEntry {
  turn: number
  area: AiActArea
  path: string | null
  /** 整块亮（四边一道光、顶上提示条）；false 是只亮一处 */
  whole: boolean
  /** 文档整篇亮、但只是白板工具改的：只亮文档看法那一格（白板那一格自己画整块或那张卡） */
  docOnly?: boolean
  /** 按了停下，等这一步做完 */
  stopping: boolean
  /** 只亮一处时是哪几样（白板卡片的 id）；文档那一段由编辑器自己记 */
  spot: { ids: string[]; seq: number } | null
  end: ActEnd | null
}

export type Grab = Extract<AiAct, { kind: 'grab' }> & { seq: number }

let list: ActEntry[] = []
let grab: Grab | null = null
let version = 0
let seq = 0
const subs = new Set<() => void>()

/**
 * AI 写了哪一篇（主进程的 wrote：全能模式下 AI 自己用命令、Edit 写的，我们的笔记工具写的，AI 命令改的）：
 * 开着这一篇的编辑器接下来合进来的外部改动是 AI 写的，新的字一点点长出来；白板上新的卡字长出来（task-6kun1）。
 * 记几秒（监听要 50 毫秒、编辑器在存盘时要等存完），被编辑器认走就没了
 */
let wrote: { path: string; turn: number; until: number }[] = []
/** 写过字、还没收到 end 的那几轮（那一段下面「AI 在写这一段 · 停下 esc」跟到这一轮做完） */
const writingTurns = new Set<number>()
const wroteSubs = new Set<(path: string, turn: number) => void>()
/** 文档里 / 菜单的「AI 写一段」「AI 总结这页」：不经过 AI 对话那一轮，「停下」交给它自己 */
const localStops = new Map<number, () => void>()
const emit = () => {
  version++
  for (const f of subs) f()
}

export const actEntries = (): readonly ActEntry[] => list
export const actVersion = () => version
export const lastGrab = () => grab
export function onActs(f: () => void): () => void {
  wireActs()
  subs.add(f)
  return () => subs.delete(f)
}
/**
 * 正开着这篇的那一格（AiActLayer 挂着的文档看法、白板看法，分屏两格各算一次）：AI 改的那篇没开着时界面上什么都不画，esc 也不当「停下」接走
 */
const docsShown = new Map<string, number>()
const boardsShown = new Map<string, number>()
export function showDoc(path: string, board: boolean): () => void {
  const m = board ? boardsShown : docsShown
  m.set(path, (m.get(path) ?? 0) + 1)
  emit()
  return () => {
    const n = (m.get(path) ?? 1) - 1
    if (n > 0) m.set(path, n)
    else m.delete(path)
    emit()
  }
}
/** 整篇亮的这一篇白板那一格也画（以白板看法开着、被命令行写盘、文档工具改了；只是白板工具改的白板那一格自己画） */
export const boardShowsDoc = (e: ActEntry) => e.area === 'doc' && e.whole && !e.docOnly
/** 界面上画着的那几处（整篇亮的文档只算开着的那篇）：AI 输入框边上那圈光这时让给它们 */
export const shownActs = () =>
  list.filter((e) => e.area !== 'doc' || !e.whole || (!!e.path && (docsShown.has(e.path) || (boardShowsDoc(e) && boardsShown.has(e.path)))))
/** 有没有正在动手的（还没做完、看得见的）：esc 这时是「停下」 */
const acting = () => shownActs().some((e) => !e.end)
/** 减少动态：光不走、不绕，只有不动的一圈 */
export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const same = (a: ActEntry, b: { turn: number; area: AiActArea; path: string | null }) => a.turn === b.turn && a.area === b.area && a.path === b.path

function patch(e: ActEntry, p: Partial<ActEntry>) {
  list = list.map((x) => (x === e ? { ...x, ...p } : x))
  return list.find((x) => same(x, e))!
}

type Key = { turn: number; area: AiActArea; path: string | null }
const keyStr = (k: Key) => `${k.turn}|${k.area}|${k.path ?? ''}`
/** 文档做完的那条（「AI 改了 3 处 · 查看改动 · 撤销」）什么时候收起：鼠标、焦点在它上面时不收，离开后再留一会儿 */
const lingers = new Map<string, ReturnType<typeof setTimeout>[]>()
/** 文档做完那条留多久（要能点「查看改动」、点着跳几处；以前 1.8 秒就收了） */
const DOC_DONE_MS = 8000
/** 鼠标、焦点离开那条以后再留多久 */
const DOC_LEAVE_MS = 3000

/** 过 ms 毫秒提示条退场，再过 0.3 秒拿掉 */
function lingerFor(key: Key, ms: number) {
  const k = keyStr(key)
  for (const t of lingers.get(k) ?? []) clearTimeout(t)
  lingers.set(k, [
    setTimeout(() => {
      const cur = list.find((x) => same(x, key))
      if (!cur?.end) return
      patch(cur, { end: { ...cur.end, step: 3 } })
      emit()
    }, ms),
    setTimeout(() => {
      lingers.delete(k)
      const before = list.length
      list = list.filter((x) => !(same(x, key) && x.end))
      if (list.length !== before) emit()
    }, ms + 300),
  ])
}

/** 鼠标移到文档做完的那条上（或焦点在它上面）：先不收；移开了再留 3 秒 */
export function holdActing(e: ActEntry, hold: boolean) {
  const k = keyStr(e)
  if (!lingers.has(k)) return
  const cur = list.find((x) => same(x, e))
  if (!cur?.end || cur.end.step >= 3) return
  if (hold) {
    for (const t of lingers.get(k)!) clearTimeout(t)
    lingers.set(k, [])
  } else lingerFor(e, DOC_LEAVE_MS)
}

/** 收尾的几步；时间照原型 A（做完 0.65 → 1.05 → 2.85 → 3.15 秒；停下 1.6 → 1.9 秒；一处 0.25 → 1.5 秒）；文档做完那条留 8 秒（task-qxcub） */
function finish(turn: number, all: Omit<ActEnd, 'step' | 'lines'>, lines?: Record<string, ActLines>) {
  const rm = still()
  for (const e of list.filter((x) => x.turn === turn && !x.end)) {
    const l = e.area === 'doc' && e.path ? lines?.[e.path] : undefined
    const end = l ? { ...all, lines: l } : all
    const key = { turn: e.turn, area: e.area, path: e.path }
    const at = (ms: number, step: ActEnd['step']) =>
      setTimeout(() => {
        const cur = list.find((x) => same(x, key))
        if (!cur?.end) return
        patch(cur, { end: { ...cur.end, step } })
        emit()
      }, ms)
    const drop = (ms: number) =>
      setTimeout(() => {
        const before = list.length
        list = list.filter((x) => !(same(x, key) && x.end))
        if (list.length !== before) emit()
      }, ms)
    if (e.whole && !end.stopped) {
      patch(e, { end: { ...end, step: rm ? 1 : 0 } })
      if (!rm) at(650, 1)
      at(rm ? 300 : 1050, 2)
      // 文档看法开着这篇时才留（白板看法那一格照旧 1.8 秒收：那里不跳、没有「查看改动」）
      if (e.area === 'doc' && e.path && docsShown.has(e.path)) lingerFor(key, DOC_DONE_MS)
      else {
        at(rm ? 2100 : 2850, 3)
        drop(rm ? 2400 : 3150)
      }
    } else if (e.whole) {
      patch(e, { end: { ...end, step: 2 } })
      at(1600, 3)
      drop(1900)
    } else if (!end.stopped) {
      patch(e, { end: { ...end, step: 1 } })
      at(250, 2)
      drop(1500)
    } else {
      patch(e, { end: { ...end, step: 1 } })
      at(1600, 3)
      drop(1900)
    }
  }
}

function on(e: AiAct) {
  if (e.kind === 'start' || e.kind === 'spot') {
    // 同一块上一轮还在收尾：让给这一轮
    list = list.filter((x) => !(x.end && x.area === e.area && x.path === e.path))
    const cur = list.find((x) => same(x, e))
    const spot = e.kind === 'spot' && e.ids ? { ids: e.ids, seq: ++seq } : null
    const docOnly = e.kind === 'start' && !!e.docOnly
    if (!cur) list = [...list, { turn: e.turn, area: e.area, path: e.path, whole: e.kind === 'start', ...(docOnly ? { docOnly } : {}), stopping: false, spot, end: null }]
    // 先是白板工具改的、后来又被命令行改了：白板那一格也亮起来
    else if (e.kind === 'start') patch(cur, { whole: true, spot: null, docOnly: (!cur.whole || !!cur.docOnly) && docOnly })
    else if (!cur.whole && spot) patch(cur, { spot })
  } else if (e.kind === 'grab') grab = { ...e, seq: ++seq }
  else if (e.kind === 'wrote') {
    const now = Date.now()
    wrote = [...wrote.filter((w) => w.until > now), { path: e.path, turn: e.turn, until: now + 8000 }]
    if (e.turn > 0) writingTurns.add(e.turn)
    for (const f of wroteSubs) f(e.path, e.turn)
    return
  } else {
    if (grab?.turn === e.turn) grab = null
    writingTurns.delete(e.turn)
    finish(e.turn, { stopped: e.stopped, commit: e.commit, tally: e.tally }, e.lines)
  }
  emit()
}

/** 编辑器合外部改动之前问一句：这是不是 AI 刚写的（是哪一轮；0 是 AI 命令那种没有一轮的）。认走了就没了 */
export function takeWrote(path: string): number | null {
  const now = Date.now()
  const mine = wrote.filter((w) => w.path === path && w.until > now)
  if (!mine.length) return null
  wrote = wrote.filter((w) => w.path !== path && w.until > now)
  return mine.at(-1)!.turn
}

/** AI 写了这一篇（白板上等它重画出来，看哪几张卡的字是新的） */
export function onWrote(f: (path: string, turn: number) => void): () => void {
  wireActs()
  wroteSubs.add(f)
  return () => wroteSubs.delete(f)
}

/** 这一轮写过字、还在答 */
export const writing = (turn: number) => writingTurns.has(turn) || localStops.has(turn)

/**
 * AI 自己写进开着的这篇的那一段（编辑器认出来以后）：这一轮还在答，就和「只写一段」一样记一处，
 * 「AI 在写这一段 · 停下 esc」跟到这一轮做完，esc 和「停下」停的是这一轮
 */
export function spotWrote(turn: number, path: string) {
  if (!writingTurns.has(turn) || list.some((x) => x.turn === turn && x.area === 'doc' && x.path === path)) return
  list = [...list, { turn, area: 'doc', path, whole: false, stopping: false, spot: null, end: null }]
  emit()
}

/** / 菜单的「AI 写一段」「AI 总结这页」开始写进编辑器：照「只写一段」记一处；stop 是按了停下（esc、那一颗的「停下」）以后做的 */
export function startLocal(turn: number, path: string, stop: () => void) {
  wireActs()
  localStops.set(turn, stop)
  list = [...list.filter((x) => !(x.end && x.area === 'doc' && x.path === path)), { turn, area: 'doc', path, whole: false, stopping: false, spot: null, end: null }]
  emit()
}

/** / 菜单写完（字也显完了）或停下了：照「只写一段」收尾（竖线实线 1.6 秒淡出；停下的说一句再收） */
export function endLocal(turn: number, stopped: boolean) {
  localStops.delete(turn)
  finish(turn, { stopped, commit: null, tally: { moved: 0, added: stopped ? 0 : 1, changed: 0, clipped: 0 } })
  emit()
}

let wired = false
export function wireActs() {
  if (wired) return
  wired = true
  ipcOn(window.cn.onAiAct, 'cn.onAiAct')(on)
  // esc：AI 在动手时就是「停下」，比别处的 esc（关浮窗、关弹层）先接住
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || e.isComposing || !acting()) return
      // AI 剪之前弹出来问剪进哪篇（剪藏去处的选择框、小菜单）：esc 是关这一问（= 取消，AI 那边收到「用户没选」），不停下整轮；
      // AI 输入框里的 @ 候选开着：esc 是收起候选（输入框自己接），不停下在答的那一轮
      if (document.querySelector('.cpick, .cask, .aiin-at')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      stopActing(escTurn())
    },
    true,
  )
}

/**
 * esc 停哪一轮（AI 对话同时跑：只停当前这段）：右栏正看着的那段对话在动手就停它，不然停最近开始动手的那一轮
 */
function escTurn(): number | undefined {
  const live = list.filter((e) => !e.end).map((e) => e.turn)
  const mine = C.runningAt(C.lookingAt() ?? '')?.id
  return mine !== undefined && live.includes(mine) ? mine : live[live.length - 1]
}

/** 按了停下（esc、提示条或那一处的「停下」）：这一轮（不给是正在动手的每一轮）当前这一步做完就停 */
export function stopActing(turn?: number) {
  const live = [...new Set(list.filter((e) => !e.end).map((e) => e.turn))]
  const turns = turn === undefined ? live : live.filter((x) => x === turn)
  if (!turns.length) return
  list = list.map((e) => (e.end || !turns.includes(e.turn) ? e : { ...e, stopping: true }))
  emit()
  for (const t of turns) {
    const local = localStops.get(t)
    if (local) local()
    else void window.cn.aiTurnStop(t)
  }
}

/**
 * 提示条上的「撤回」：交给 AI 对话里这一轮的那条消息去撤（它的改动预览跟着变「已撤回」，不会撤两次）；
 * 那条消息不在（AI 标签关了）时直接撤这次提交
 */
export function undoActing(e: ActEntry) {
  if (!e.end?.commit || e.end.undone) return
  const ev = new CustomEvent('cn:ai-undo', { detail: { turn: e.turn, commit: e.end.commit }, cancelable: true })
  if (window.dispatchEvent(ev)) void window.cn.aiRevert(e.end.commit)
  const cur = list.find((x) => same(x, e))
  if (cur?.end) patch(cur, { end: { ...cur.end, undone: true } })
  emit()
}
