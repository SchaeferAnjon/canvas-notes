/**
 * AI 对话按地方存（D 组 CN-132）的界面这一半：每个地方一份消息，读进来、改了 300 毫秒后存回去（主进程存在 userData/ai/chats/）。
 * 放在模块里不放在组件里：换了页面，正在答的那一轮照样往它自己那个地方的对话里写字，不会写进新的地方。
 * 不同地方的对话能同时答（AI 对话同时跑，偏好「AI对话能同时跑」），同一段一次一问；同时答的段数到了上限（设置 › AI，默认 3）就排队，
 * 前面答完一段自动开始下一段。「正在答」「排着队」「答完了还没看」都记在这里，按地方的 key。
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { ChatSide, StoredMsg, ToolStep } from '../shared/agent'
import type { AiPick } from '@cn/ai-engines/shared'
import type { Place } from './ai-place'
import type { NoteTarget } from '../shared/ai-note'
import type { OlderSummary } from '../shared/ai-chats'
import { type EngineId, PARALLEL_DEFAULT } from '../shared/agent'
import { t } from '../shared/i18n'
import { ipcOn } from './crash/ipc'
import { midSeen } from '@cn/ai-chat/mid'
import { frameNotify } from './frame-notify'

/** 存下来的部分 + 只在这次打开时有的（还在生成、按钮） */
export type Msg = StoredMsg & {
  pending?: boolean
  /** 流式的字往这条里写 */
  live?: boolean
  /** 回答下面的按钮；kind 是收不收那一套（看改动 ……… 不要 · 收下，task-eavzx 画成 ChangeBar），别的照原样一颗颗 */
  actions?: { label: string; primary?: boolean; kind?: 'view' | 'reject' | 'accept'; run(): Promise<void> | void }[]
  /** 找重复正在算：已比几篇、共几篇（total 是 0 时还在读全库、切字） */
  dupProgress?: { done: number; total: number }
}

/** 一条旁支（task-4edsc，方向 A「就地展开」）：问答和主对话一样的消息，答着的那条带 live */
export type Side = Omit<ChatSide, 'msgs'> & { msgs: Msg[] }

interface Chat {
  label: string
  msgs: Msg[]
  loaded: boolean
  /** 这个对话自己选的模型、effort（输入框底行，CN-91 方向 C：只管这个对话，主进程记在这个地方的对话文件里）；没选过没有 */
  pick?: AiPick | null
  /** 这段对话里开的旁支（和对话一起存，不往主对话里加东西） */
  sides: Side[]
  /** 这段对话记进哪篇（AI 对话记笔记开关，主进程记在这个地方的对话文件里，新对话清掉）；没选过没有 */
  noteTo?: NoteTarget | null
  /** 点「+」收起来的几段（新的在前；AI 对话绑页面：照读 PDF「之前的对话」，不再清掉） */
  older?: OlderSummary[]
}

const chats = new Map<string, Chat>()
const subs = new Set<() => void>()
let version = 0
/** 出字时（patch 带 emitSoon）一帧只通知一次，别的改动马上通知（frame-notify.ts，task-b1xpz） */
const { now: emit, soon: emitSoon } = frameNotify(() => {
  version++
  for (const s of subs) s()
})

const EMPTY: Chat = { label: '', msgs: [], loaded: false, sides: [] }
export const chatOf = (key: string): Chat => chats.get(key) ?? EMPTY

/** 存盘时去掉只在这次打开时有的东西；没做完的那条记成停下了 */
export function stored(m: Msg): StoredMsg {
  const { pending, live, actions, dupProgress, ...rest } = m
  void live
  void actions
  void dupProgress
  return pending && !rest.text && !rest.error ? { ...rest, error: t('未完成（应用已退出）') } : rest
}

const storedSide = (s: Side): ChatSide => ({ ...s, msgs: s.msgs.map(stored) })
const write = (key: string, c: Chat) => window.cn.aiChatSave(key, c.label, c.msgs.map(stored), c.sides.map(storedSide))

const timers = new Map<string, ReturnType<typeof setTimeout>>()
function save(key: string) {
  clearTimeout(timers.get(key))
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key)
      const c = chats.get(key)
      if (c?.loaded) void write(key, c)
    }, 300),
  )
}

/** 还没存的现在就存（对话菜单列之前） */
export async function flush() {
  const pending = [...timers.keys()]
  for (const key of pending) clearTimeout(timers.get(key))
  timers.clear()
  await Promise.all(
    pending.map((key) => {
      const c = chats.get(key)
      return c?.loaded ? write(key, c) : undefined
    }),
  )
}

const loading = new Set<string>()
async function load(place: Place) {
  if (chats.get(place.key)?.loaded || loading.has(place.key)) return
  loading.add(place.key)
  try {
    const [msgs, pick, sides, noteTo, older] = await Promise.all([window.cn.aiChatLoad(place.key), window.cn.aiChatPick(place.key), window.cn.aiChatSides(place.key), window.cn.aiChatNote(place.key), window.cn.aiChatOlder(place.key)])
    // 读的时候已经往里加了（读得慢、刚打开就发了一句）：加的排在后面；读的时候已经换了模型、effort：留着刚换的
    const cur = chats.get(place.key)
    const now = cur?.msgs ?? []
    chats.set(place.key, { label: place.label, msgs: [...msgs, ...now], loaded: true, pick: cur?.pick !== undefined ? cur.pick : pick, sides: [...sides, ...(cur?.sides ?? [])], noteTo: cur?.noteTo !== undefined ? cur.noteTo : noteTo, older })
    emit()
    if (now.length) save(place.key)
  } finally {
    loading.delete(place.key)
  }
}

/** 改这个地方的消息（改完 300 毫秒后存回去）；tell：怎么通知界面（出字时一帧一次） */
export function update(key: string, f: (msgs: Msg[]) => Msg[], label?: string, tell: () => void = emit) {
  const c = chats.get(key) ?? { label: label ?? key, msgs: [], loaded: false, sides: [] }
  chats.set(key, { ...c, ...(label ? { label } : {}), msgs: f(c.msgs) })
  tell()
  save(key)
}

/** 改一条消息：不管它在哪个地方的对话里、在主对话还是旁支里（消息编号全软件不重）；tell 同 update */
export function patch(id: number, p: Partial<Msg> | ((m: Msg) => Msg), tell: () => void = emit) {
  const put = (m: Msg) => (m.id === id && m.role === 'ai' ? (typeof p === 'function' ? p(m) : { ...m, ...p }) : m)
  for (const [key, c] of chats) {
    if (c.msgs.some((m) => m.id === id && m.role === 'ai')) {
      update(key, (msgs) => msgs.map(put), undefined, tell)
      return
    }
    const side = c.sides.find((s) => s.msgs.some((m) => m.id === id && m.role === 'ai'))
    if (side) {
      updateSides(key, (all) => all.map((s) => (s === side ? { ...s, msgs: s.msgs.map(put) } : s)), tell)
      return
    }
  }
}

let listening = false
/** 边生成边显示：主进程按编号发字和工具步骤，写进那条消息（在哪个地方的对话里都一样） */
function listen() {
  if (listening) return
  listening = true
  // 同时答几段：设置里改了跟着（多放出来的排着的马上开始）
  const limitNow = () => void window.cn.aiParallel().then(setLimit)
  limitNow()
  ipcOn(window.cn.onAiPrefsChanged, 'cn.onAiPrefsChanged')(limitNow)
  // 后台子 Agent 做完以后主 Agent 自己接着说的那一轮（task-wejy8）：那段对话里加一条 AI 消息，答着的时候这段算在答（发的话排队、能停下）
  ipcOn(window.cn.onAiLater, 'cn.onAiLater')((e) => {
    if (e.kind === 'start') {
      void load({ key: e.key, label: e.label })
      update(e.key, (msgs) => [...msgs, { id: e.id, role: 'ai', engine: e.engine, pending: true, live: true }], e.label)
      start({ id: e.id, key: e.key, label: e.label, engine: e.engine })
      emit()
      return
    }
    // 子 Agent 改的文件提交成的那一次：这条下面画「已修改 · 撤销」（和一问答完一样）
    patch(e.id, (m) => ({ ...m, pending: false, live: false, text: e.text || m.text, ...(e.error && !(e.text || m.text) ? { error: e.error } : {}), ...(e.commit ? { change: { commit: e.commit, kinds: e.kinds ?? {} } } : {}) }))
    if (runs.get(e.key)?.id === e.id) end(e.key)
  })
  ipcOn(window.cn.onAiEvent, 'cn.onAiEvent')((id, e) => {
    // 立即发送的那句没来得及交给 AI（这一问刚好结束）：从回答里拿掉，排到这段对话（旁支）排队的最前面，答完的那一下就发
    if (e.type === 'mid-back') return midBack(id, e.ids)
    patch(id, (m) => {
      if (e.type === 'mid-seen') return { ...m, mids: midSeen(m.mids, e.id, m.steps?.length ?? 0) }
      if (!m.live) return m
      if (e.type === 'text') return { ...m, text: (m.text ?? '') + e.delta }
      const steps = [...(m.steps ?? [])]
      const i = steps.findIndex((s) => s.id === e.id)
      // 读过的文件（task-3e53q）：开始和做完各报一次，有一次报了就留着
      const paths = e.paths ?? steps[i]?.paths
      const step: ToolStep = { id: e.id, label: e.label, ...(e.code ? { code: e.code } : {}), status: e.status, ...(e.risk ? { risk: e.risk } : {}), ...(e.choices?.length ? { choices: e.choices } : {}), ...(e.detail ? { detail: e.detail } : {}), ...(paths?.length ? { paths } : {}), ...(e.edit || steps[i]?.edit ? { edit: true as const } : {}) }
      if (i === -1) steps.push(step)
      else steps[i] = step
      return { ...m, steps }
    }, emitSoon)
  })
}

/** 回答编号 id 那一问没来得及交给 AI 的几句：拿掉，退回它那段对话（旁支是 side:<编号>）的排队最前面 */
function midBack(id: number, ids: string[]) {
  for (const [key, c] of chats) {
    const side = c.sides.find((s) => s.msgs.some((m) => m.id === id && m.role === 'ai'))
    const m = (side?.msgs ?? c.msgs).find((x) => x.id === id && x.role === 'ai')
    if (!m) continue
    const back = (m.mids ?? []).filter((x) => ids.includes(x.id))
    if (!back.length) return
    patch(id, (x) => ({ ...x, mids: x.mids?.filter((y) => !ids.includes(y.id)) }))
    const q = side ? `side:${side.id}` : key
    asks.set(q, [...back.map((b) => ({ text: b.text, mats: b.mats ?? [] })), ...asksAt(q)])
    emit()
    return
  }
}

/**
 * 不在 React 里的（笔记里展开的旁支，side/doc-side.tsx）：读进这个地方的对话、跟着变。
 * 返回取消跟着的函数；f 在任何一段对话变了时都叫
 */
export function watchChat(place: Place, f: () => void): () => void {
  listen()
  void load(place)
  subs.add(f)
  return () => subs.delete(f)
}

/** 这个地方的对话：第一次用到时读进来，跟着变 */
export function useChat(place: Place): Chat {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => version,
  )
  useEffect(() => {
    listen()
    void load(place)
  }, [place.key])
  return chatOf(place.key)
}

/** 输入框底行换了模型、effort（CN-91）：只管这个地方的对话，马上记下 */
export function setPick(key: string, pick: AiPick) {
  const c = chats.get(key) ?? { label: key, msgs: [], loaded: false, sides: [] }
  chats.set(key, { ...c, pick })
  emit()
  void window.cn.aiChatSetPick(key, pick)
}

/** 这段对话记进哪篇（AI 对话记笔记开关）：马上记下；null 回到没选过 */
export function setNoteTo(key: string, to: NoteTarget | null) {
  const c = chats.get(key) ?? { label: key, msgs: [], loaded: false, sides: [] }
  chats.set(key, { ...c, noteTo: to })
  emit()
  void window.cn.aiChatSetNote(key, to)
}

/**
 * 新对话（头上「+」）：问过的现在这段原样收起来（主进程记进这个地方的 older，对话菜单这里下面一行，能切回），开一段空的
 * （AI 对话绑页面第二步；以前是清掉，首页点几次「+」旧对话就没了）。没存的先存掉再收
 */
export async function shelve(key: string) {
  await flush()
  await window.cn.aiChatShelve(key)
  await reload(key)
}

/** 切回收起来的一段：现在这段问过就收起来，那段原样回来（会话号也回来） */
export async function switchOlder(key: string, id: number) {
  if (busyAt(key)) return
  await flush()
  await window.cn.aiChatSwitch(key, id)
  await reload(key)
}

/** 主进程改了这个地方的对话（收起、切回、搬走）：整段重新读 */
export async function reload(key: string) {
  const c = chats.get(key)
  if (!c) return
  const [msgs, pick, sides, noteTo, older] = await Promise.all([window.cn.aiChatLoad(key), window.cn.aiChatPick(key), window.cn.aiChatSides(key), window.cn.aiChatNote(key), window.cn.aiChatOlder(key)])
  chats.set(key, { ...c, msgs, pick, sides, noteTo, older, loaded: true })
  ui.delete(key)
  emit()
}

/** 清掉这个地方的对话（会话号、选的模型和 effort、记进哪篇主进程一起清）：只给文件树多选「问AI」那段（每次重选从头开始） */
export function clear(key: string) {
  const c = chats.get(key)
  if (c) chats.set(key, { ...c, msgs: [], pick: null, sides: [], noteTo: null })
  ui.delete(key)
  clearTimeout(timers.get(key))
  emit()
  void window.cn.aiChatClear(key)
}

// ---------- 正在答的几段、排着队的、答完了还没看的（AI 对话同时跑） ----------

/** 一段对话正在答的那一问：id 是那条回答的编号（停下认它），engine 是谁来答 */
export interface Running {
  id: number
  key: string
  label: string
  engine?: EngineId
}
/** 地方的 key → 正在答的那一问 */
const runs = new Map<string, Running>()
/** 排着队的（先来的在前）：轮到了 go，排着时停下了 cancel */
const queue: (Running & { go(): void; cancel(): void })[] = []
let limit = PARALLEL_DEFAULT
/** 答完了、答完时没在看的那几段（菜单里一个点，看了就去掉） */
const unseen = new Set<string>()
/** 右栏 AI 这一格正看着的那段（AiPanel 报；藏起来时 null） */
let looking: string | null = null

export const runningAt = (key: string): Running | null => runs.get(key) ?? null
/** 排在第几个（1 起）；没排着是 null */
export function queuedAt(key: string): { n: number; id: number } | null {
  const i = queue.findIndex((q) => q.key === key)
  return i < 0 ? null : { n: i + 1, id: queue[i]!.id }
}
/** 这段对话在答或排着队（同一段一次一问） */
export const busyAt = (key: string) => runs.has(key) || queue.some((q) => q.key === key)
/** 最早开始答的那一段（「排在第 N 个 · 去看看」去的地方） */
export const firstRunning = (): Running | null => runs.values().next().value ?? null
export const unseenAt = (key: string) => unseen.has(key)
/** 右栏 AI 这一格正看着的那段（没在看是 null） */
export const lookingAt = () => looking
/** 排着队是因为同时在答的满了（不满就是在等同一家答完）：满了的上限 */
export const fullAt = (): number | null => (runs.size >= limit ? limit : null)
/** 除了 key 这段，还有答完了没看的 */
export const unseenElsewhere = (key: string) => [...unseen].some((k) => k !== key)
/** 跟着正在答、排队、没看的变（对话菜单） */
export function useRuns(): number {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => version,
  )
}

/** 能不能马上开始：没到上限；Codex、Gemini、OpenCode 一家一个进程（工具认不出是哪一段的），同一家一次一段 */
function free(r: Running): boolean {
  if (runs.size >= limit) return false
  return !r.engine || r.engine === 'claude' || ![...runs.values()].some((x) => x.engine === r.engine)
}

function start(r: Running) {
  runs.set(r.key, r)
  unseen.delete(r.key)
}

/** 这段对话开始答一问：没到上限马上开始；到了就排队，轮到了才返回 true，排着时停下了返回 false */
export function begin(r: Running): Promise<boolean> {
  if (busyAt(r.key)) return Promise.resolve(false)
  if (!queue.length && free(r)) {
    start(r)
    emit()
    return Promise.resolve(true)
  }
  return new Promise((done) => {
    queue.push({ ...r, go: () => done(true), cancel: () => done(false) })
    emit()
  })
}

/** 排着的按先后看：能开始的开始（前面那段要等同一家时，后面别家的先开始） */
function pump() {
  for (let i = 0; i < queue.length; ) {
    const w = queue[i]!
    if (!free(w)) {
      i++
      continue
    }
    queue.splice(i, 1)
    start(w)
    w.go()
  }
  emit()
}

/** 这段答完了（出错、停下也算）：答完时没在看它就记一个点；排着的下一段开始 */
export function end(key: string) {
  if (!runs.delete(key)) return
  if (looking !== key) unseen.add(key)
  pump()
}

// ---------- 答着的时候又发的（task-wejy8，照 Claude Code：先排在输入框里，这一问答完依次发） ----------

export interface Ask {
  text: string
  mats: import('@cn/ai-chat/materials').Material[]
}
const asks = new Map<string, Ask[]>()
const NO_ASKS: Ask[] = []
/** 这段对话排着的几句（先发的在前） */
export const asksAt = (key: string): Ask[] => asks.get(key) ?? NO_ASKS
export function queueAsk(key: string, a: Ask) {
  asks.set(key, [...asksAt(key), a])
  emit()
}
/** 拿走排在最前的那句（这段答完了，发它） */
export function takeAsk(key: string): Ask | null {
  const [a, ...rest] = asksAt(key)
  if (!a) return null
  if (rest.length) asks.set(key, rest)
  else asks.delete(key)
  emit()
  return a
}
/** 撤销排着的一句：返回它（字退回输入框） */
export function dropAsk(key: string, i: number): Ask | null {
  const all = asksAt(key)
  const a = all[i]
  if (!a) return null
  const rest = all.filter((_, j) => j !== i)
  if (rest.length) asks.set(key, rest)
  else asks.delete(key)
  emit()
  return a
}

/** 停下时：排着的几句全拿走（字和材料退回输入框，task-irkps） */
export function takeAllAsks(key: string): Ask[] {
  const all = asksAt(key)
  if (!all.length) return all
  asks.delete(key)
  emit()
  return all
}

/** 排着队时按了停下：不排了 */
export function cancelQueued(key: string): boolean {
  const i = queue.findIndex((q) => q.key === key)
  if (i < 0) return false
  const [w] = queue.splice(i, 1)
  w!.cancel()
  pump()
  return true
}

export function setLimit(n: number) {
  limit = n
  pump()
}

/** 右栏 AI 这一格正看着这段（null 是没在看）：看了就去掉它的点 */
export function setLooking(key: string | null) {
  looking = key
  if (key && unseen.delete(key)) emit()
}

// ---------- 旁支（task-4edsc，方向 A「就地展开」）：跟着这个地方的对话存；开着哪一条、刚收起哪一条只在这次打开时有 ----------

/** 改这个地方的旁支（300 毫秒后和对话一起存回去） */
export function updateSides(key: string, f: (sides: Side[]) => Side[], tell: () => void = emit) {
  const c = chats.get(key) ?? { label: key, msgs: [], loaded: false, sides: [] }
  chats.set(key, { ...c, sides: f(c.sides) })
  tell()
  save(key)
}

/** 开着哪一条；flash：刚收起的那一条（那句闪一下） */
const ui = new Map<string, { open: string | null; flash: { side: string; seq: number } | null }>()
const NONE = { open: null, flash: null }
export const sideUi = (key: string) => ui.get(key) ?? NONE

/** 正在答的旁支：旁支编号 → 那条回答的编号 */
const sideRun = new Map<string, number>()
export const sideRunning = (id: string) => sideRun.get(id)
export function setSideRunning(id: string, ai: number | null) {
  if (ai === null) sideRun.delete(id)
  else sideRun.set(id, ai)
  emit()
}

let seq = 0
/** 打开以后光标进旁支的输入框（问这句、小标、小签、⋯ 里切过去） */
let wantFocus = false
export function takeSideFocus(): boolean {
  const w = wantFocus
  wantFocus = false
  return w
}

/** 没问过的空旁支不留（keep 那条除外：刚开、光标在它的输入框里） */
const dropEmpty = (all: Side[], keep: string | null) => all.filter((s) => s.msgs.length || s.id === keep)

/** 在 msg 那条回答里选中的 quote 开一条旁支（一次只开一条：别的收起） */
export function openSide(key: string, label: string, at: { msg: number; quote: string }): string {
  const side: Side = { id: `cs-${Date.now().toString(36)}-${(++seq).toString(36)}`, msg: at.msg, quote: at.quote.replace(/\s+/g, ' ').trim(), msgs: [], createdAt: Date.now() }
  if (!chats.has(key)) chats.set(key, { label, msgs: [], loaded: false, sides: [] })
  updateSides(key, (all) => [...dropEmpty(all, null), side])
  ui.set(key, { open: side.id, flash: null })
  wantFocus = true
  emit()
  return side.id
}

/**
 * 在别处（笔记里记下的这条回答，side/doc-side.tsx）开一条：进这段对话的旁支，右栏这条回答上同一句跟着出小标；
 * 右栏开着哪一条、光标都不动。问之前就建，第一问发出去以前是空的（右栏不画空的）
 */
export function addSide(key: string, label: string, at: { msg: number; quote: string }): string {
  const side: Side = { id: `cs-${Date.now().toString(36)}-${(++seq).toString(36)}`, msg: at.msg, quote: at.quote.replace(/\s+/g, ' ').trim(), msgs: [], createdAt: Date.now() }
  if (!chats.has(key)) chats.set(key, { label, msgs: [], loaded: false, sides: [] })
  updateSides(key, (all) => [...all, side])
  return side.id
}

/** 切到一条（小标、小签、⋯）；null 是收起（那句闪一下）。切走时没问过的空旁支不留 */
export function showSide(key: string, id: string | null) {
  const was = sideUi(key).open
  updateSides(key, (all) => dropEmpty(all, id))
  ui.set(key, { open: id, flash: !id && was ? { side: was, seq: ++seq } : null })
  if (id) wantFocus = true
  emit()
}

/** 头上「+」：同一句再开一条 */
export function newSideOn(key: string, label: string, id: string): string | undefined {
  const s = chatOf(key).sides.find((x) => x.id === id)
  return s ? openSide(key, label, { msg: s.msg, quote: s.quote }) : undefined
}

export function renameSide(key: string, id: string, name: string) {
  updateSides(key, (all) => all.map((s) => (s.id === id ? { ...s, name: name.trim() || undefined } : s)))
}

/** 删掉一条：正在答就停下 */
export function deleteSide(key: string, id: string) {
  const ai = sideRun.get(id)
  if (ai !== undefined) void window.cn.aiTurnStop(ai)
  updateSides(key, (all) => all.filter((s) => s.id !== id))
  if (sideUi(key).open === id) ui.set(key, { open: null, flash: null })
  emit()
}
