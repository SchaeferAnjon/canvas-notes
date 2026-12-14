/**
 * 生长图的状态（task-h7oy8）：中间的「生长」标签、左栏「生长」那一格（task-k0v8u 起在图标栏「梦游报告」正下方单独一格）、
 * 中间的「时间线」标签共用一份：数据（主进程后台算好的）、停在哪一天、亮着哪一晚、选中哪篇、只看周围、只看哪个文件夹、估的画不画空心、
 * 左栏看「梦游记录」还是「时间线」、时间线列表和开着的是哪一件事。
 * 别处要开生长、开一件事的时间线：调 openGrowth / openTimeline（App 挂上怎么开左栏和标签）。
 */
import { useSyncExternalStore } from 'react'
import type { GrowthState, TimelineInfo } from '../../shared/api'
import { makeModel, type Model } from './model'
import { ipcOn } from '../crash/ipc'

export interface GrowthUi {
  /** 数据、在不在算、上次没算成的原因 */
  state: GrowthState
  model: Model | null
  /** 停在哪一天（null 是今天） */
  t: number | null
  /** 亮着哪一晚（那晚连的线加粗、动过的笔记加圈；时间轴走到那晚以后才亮） */
  night: number | null
  /** 选中的那篇（按路径记，数据重算了还认得） */
  sel: string | null
  local: boolean
  folder: string
  hollow: boolean
  playing: boolean
  /** 左栏「生长」看哪一段：梦游记录（每一晚）/ 时间线（每件事） */
  mode: 'night' | 'thing'
  /** 时间线列表（.canvas-notes/梦游/时间线.json，每晚梦游排好的；还没读是 null） */
  things: TimelineInfo[] | null
  /** 开着的是哪一件事的时间线 */
  thing: string | null
  /** 每开一次时间线加一（标签开着也重读一遍文件：报告里刚编辑过、多了一处） */
  thingSeq: number
}

const HOLLOW_KEY = 'cn.growth.hollow'
const readHollow = () => {
  try {
    return localStorage.getItem(HOLLOW_KEY) !== '0'
  } catch {
    return true
  }
}

let ui: GrowthUi = { state: { data: null, building: false, error: null }, model: null, t: null, night: null, sel: null, local: false, folder: '', hollow: readHollow(), playing: false, mode: 'night', things: null, thing: null, thingSeq: 0 }
/** 第一次拿到数据时亮开着的那份报告那一晚（只一次：之后点掉了就不亮） */
let nightPicked = false
const subs = new Set<() => void>()

export function setGrowth(p: Partial<GrowthUi>) {
  ui = { ...ui, ...p }
  if ('hollow' in p)
    try {
      localStorage.setItem(HOLLOW_KEY, p.hollow ? '1' : '0')
    } catch {
      // 存不下就只这一次
    }
  for (const f of subs) f()
}

export const growthNow = () => ui

export function useGrowth(): GrowthUi {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => ui,
  )
}

function take(s: GrowthState) {
  const model = s.data && s.data !== ui.state.data ? makeModel(s.data) : s.data ? ui.model : null
  // 数据换了：停着的那天还在范围里就不动
  const t = ui.t !== null && model && (ui.t < model.start || ui.t > model.end) ? null : ui.t
  let night = ui.night
  if (model && !nightPicked) {
    nightPicked = true
    if (night === null) night = model.d.nights.find((n) => n.report)?.day ?? null
  }
  setGrowth({ state: s, model, t, night })
}

let wired = false
/** 要用时调一次：拿数据（库变了主进程会在后台重算，算完推过来） */
export function loadGrowth() {
  if (!wired) {
    wired = true
    ipcOn(window.cn.onGrowth, 'cn.onGrowth')(take)
  }
  void window.cn.growthData().then(take, (e: Error) => setGrowth({ state: { ...ui.state, error: e.message } }))
  loadThings()
}

/** 时间线列表（每晚梦游排好存着，读文件，不问 AI） */
export function loadThings() {
  void window.cn.dreamTimelines().then(
    (things) => setGrowth({ things }),
    (e: Error) => console.error('读时间线列表没读成', e),
  )
}

/** 停到某一晚：时间轴跳到那天、那晚连的线加粗 */
export function focusNight(day: number) {
  setGrowth({ t: day, night: day, playing: false })
}

/** App 挂上：左栏换到「生长」、中间开「生长」标签、开一件事的「时间线」标签 */
export interface GrowthHost {
  left(): void
  growthTab(): void
  timelineTab(id: string, name: string): void
}
let host: GrowthHost | null = null
export const setGrowthHost = (h: GrowthHost | null) => void (host = h)

/**
 * 开生长（报告里「新链接 N · 在生长图中查看」、图标栏「生长」、命令）：左栏换到生长 › 梦游记录，中间开「生长」标签；
 * 给了 night（第几天，shared/growth 的 nightOf 算的）就停到那一晚
 */
export function openGrowth(night?: number) {
  setGrowth({ mode: 'night' })
  if (night !== undefined) focusNight(night)
  host?.left()
  host?.growthTab()
}

/** 开一件事的时间线（报告里冲突的「时间线」、词条页、底栏提示、生长图里词条的卡片）：左栏换到生长 › 时间线，中间开这件事的「时间线」标签 */
export function openTimeline(id: string) {
  setGrowth({ mode: 'thing', thing: id, thingSeq: ui.thingSeq + 1 })
  host?.left()
  const name = ui.things?.find((x) => x.id === id)?.name
  if (name) host?.timelineTab(id, name)
  else
    void window.cn.dreamTimeline(id).then(
      (tl) => tl && host?.timelineTab(id, tl.name),
      (e: Error) => console.error('读时间线没读成', id, e),
    )
  loadThings()
}
