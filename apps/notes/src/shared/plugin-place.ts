/**
 * 插件放在哪（2026-12-12 用户定，设计页「插件放哪和插件规范」分工 A + 补充「用户能改每一个插件放哪」）：
 * - 每个插件的默认位置由它的清单说「作用在哪」决定（canvas_notes.acts_on，@cn/plugin-api/manifest 的 defaultPlacement）：作用在网页上的放网页栏，
 *   作用在笔记和整个软件上的放顶栏，两样都有的两处都放；书签管家两处都不放（靠地址框星标和新标签页）。
 * - 用户能改每一个插件：放在网页栏、放在顶栏、两处都放、收进拼图、隐藏。右键插件图标、拼图里的图钉、设置 › 插件、插件页卡片四处改的是同一份，
 *   存在这台电脑的设置里（appearance.pluginBar），不进库；只记用户改过的，插件更新后默认值变了也不盖掉改过的，「恢复默认位置」才清掉。
 * - 顶栏那一排放在哪（设置里三选一）：顶栏左边、顶栏右边（默认）、窗口最右一列。
 * 纯函数，主进程和界面都用。
 */

/** 一个插件放在哪 */
export type PluginPlace = 'web' | 'top' | 'both' | 'puzzle' | 'hidden'
export const PLUGIN_PLACES: readonly PluginPlace[] = ['web', 'top', 'both', 'puzzle', 'hidden']

/** 顶栏那一排插件放在哪：顶栏左边（从左往右）、顶栏右边（从右往左，默认）、窗口最右一列 */
export type TopWhere = 'top-left' | 'top-right' | 'rail'
export const TOP_WHERES: readonly TopWhere[] = ['top-left', 'top-right', 'rail']

export interface PluginBar {
  where: TopWhere
  /** 用户改过的（插件 id → 放在哪）；没改过的照插件的默认 */
  place: Record<string, PluginPlace>
}

export const DEFAULT_PLUGIN_BAR: PluginBar = { where: 'top-right', place: {} }

export function normalizePluginBar(raw: unknown): PluginBar {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const where = TOP_WHERES.includes(r.where as TopWhere) ? (r.where as TopWhere) : DEFAULT_PLUGIN_BAR.where
  const place: Record<string, PluginPlace> = {}
  if (r.place && typeof r.place === 'object')
    for (const [k, v] of Object.entries(r.place as Record<string, unknown>)) if (k && k.length < 200 && PLUGIN_PLACES.includes(v as PluginPlace)) place[k] = v as PluginPlace
  return { where, place }
}

/** 现在放在哪 */
export const placeOf = (cfg: PluginBar, id: string, def: PluginPlace): PluginPlace => cfg.place[id] ?? def

/** 网页栏那一排有没有它 */
export const inWeb = (p: PluginPlace) => p === 'web' || p === 'both'
/** 顶栏那一排有没有它 */
export const inTop = (p: PluginPlace) => p === 'top' || p === 'both'

/** 改一个插件放在哪；改回和默认一样就不记（插件以后换了默认，跟着新的走） */
export function setPlace(cfg: PluginBar, id: string, to: PluginPlace, def: PluginPlace): PluginBar {
  const place = { ...cfg.place }
  if (to === def) delete place[id]
  else place[id] = to
  return { ...cfg, place }
}

/**
 * 拼图里点图钉：bar 是哪一处的拼图（web 网页栏、top 顶栏），pin 是固定还是取消固定。
 * 另一处原来放着的不动：只放顶栏的在网页栏拼图里固定，就成了两处都放；两处都放的在顶栏拼图里取消固定，就只剩网页栏
 */
export function pinPlace(now: PluginPlace, bar: 'web' | 'top', pin: boolean): PluginPlace {
  const web = bar === 'web' ? pin : inWeb(now)
  const top = bar === 'top' ? pin : inTop(now)
  return web && top ? 'both' : web ? 'web' : top ? 'top' : 'puzzle'
}

/** 和默认一样（一个都没改过）：设置里「恢复默认位置」灰着 */
export const isDefaultPlaces = (cfg: PluginBar) => Object.keys(cfg.place).length === 0

/** 恢复默认位置：改过的都清掉，顶栏那一排放哪不动（那是另一行设置） */
export const resetPlaces = (cfg: PluginBar): PluginBar => ({ ...cfg, place: {} })

/** 一颗图标占的宽（28 加间隔 2）、拼图那颗；顶栏插件那一段和搜索框之间至少空的（和标签条「标签后面至少留 28 的空处」同一个数） */
export const TOP_STEP = 30
export const TOP_ICON = 28
export const TOP_GAP = 28

/**
 * 顶栏那一段放得下几颗（照设计页量过的排法）：
 * - 顶栏右边：拼图贴着「隐藏右栏」左边 8，固定的从拼图往左排，最左一颗离搜索框右边至少 28；
 * - 顶栏左边：从「+ 新建」右边 8 往右排，拼图跟在后面，拼图右边离搜索框左边至少 28。
 * room 是这一段两头之间的宽（右边：搜索框右边到「隐藏右栏」左边；左边：「+ 新建」右边到搜索框左边）。拼图一直在，放不下的留在拼图里
 */
export function topFit(where: 'top-left' | 'top-right', room: number, pinned: number): number {
  const free = room - 8 - TOP_ICON - TOP_GAP
  return Math.max(0, Math.min(pinned, Math.floor(free / TOP_STEP)))
}

/** 左边那一段连拼图都放不下（窗口窄到「+ 新建」右边到搜索框不够 8 + 28 + 28）：「+ 新建」收成「+」 */
export const topLeftFolds = (room: number) => room < 8 + TOP_ICON + TOP_GAP

/** 窗口最右一列：一格 38（34 高加间隔 4），拼图那一格 34 也算；h 是短横线下面第一格的上沿到 AI 圆钮上面 12 之间的高 */
export const RAIL_STEP = 38
export function railFit(h: number, pinned: number): number {
  return Math.max(0, Math.min(pinned, Math.floor((h - 34) / RAIL_STEP)))
}
