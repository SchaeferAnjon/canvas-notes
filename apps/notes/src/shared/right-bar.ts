/**
 * 右侧图标栏显示哪几格、什么顺序（2026-11-27 用户选「右图标栏」方案二「右键就地改」，设置 › 外观里同一张表）：
 * 右键图标栏出勾选菜单、按住一格上下拖换位置；设置里一张表（开关 + 把手）。两边改的是同一份，存在这台电脑的设置里
 * （appearance.rightBar），不进库。藏起来的格子没有删：⌘K 和快捷键照样能打开它。
 * order 只记用户排过的先后（没排过的、新装的插件那一格按默认的位置接在后面）；hidden 是藏起来的。默认都不藏（设计页推荐）。
 * 纯函数，主进程和界面都用。
 */

export interface RightBar {
  /** 排过的先后（格子的 id）；没出现在这里的照默认的先后接在后面 */
  order: string[]
  /** 藏起来的格子 */
  hidden: string[]
}

export const DEFAULT_RIGHT_BAR: RightBar = { order: [], hidden: [] }

const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 200))] : [])

export function normalizeRightBar(raw: unknown): RightBar {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return { order: ids(r.order), hidden: ids(r.hidden) }
}

/** 按用户排的先后摆：排过的在前（照排的先后），没排过的照默认的先后插回它默认的邻居后面 */
export function arrangeRight<T extends { id: string }>(items: readonly T[], cfg: RightBar): T[] {
  const known = cfg.order.filter((id) => items.some((it) => it.id === id))
  if (!known.length) return [...items]
  const out = items.filter((it) => known.includes(it.id)).sort((a, b) => known.indexOf(a.id) - known.indexOf(b.id))
  // 没排过的（新装的插件、以后新加的格子）：放在默认先后里它前面那一格的后面，前面没有就放最前
  items.forEach((it, i) => {
    if (known.includes(it.id)) return
    const prev = items.slice(0, i).reverse().find((x) => out.includes(x))
    out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, it)
  })
  return out
}

/** 显示出来的几格（藏起来的去掉） */
export const shownRight = <T extends { id: string }>(items: readonly T[], cfg: RightBar): T[] => arrangeRight(items, cfg).filter((it) => !cfg.hidden.includes(it.id))

/** 显示 / 藏起一格 */
export const toggleRight = (cfg: RightBar, id: string, show: boolean): RightBar => ({ ...cfg, hidden: show ? cfg.hidden.filter((x) => x !== id) : [...new Set([...cfg.hidden, id])] })

/** 拖着换位置：from 放到 before 前面（null 是最后）；all 是现在的先后（含藏起来的） */
export function moveRight(cfg: RightBar, all: readonly string[], from: string, before: string | null): RightBar {
  if (from === before) return cfg
  const rest = all.filter((id) => id !== from)
  const at = before === null ? rest.length : rest.indexOf(before)
  if (at < 0) return cfg
  return { ...cfg, order: [...rest.slice(0, at), from, ...rest.slice(at)] }
}

/** 和默认一样（没排过、没藏）：设置里「恢复默认」灰着 */
export const isDefaultRight = (cfg: RightBar) => !cfg.order.length && !cfg.hidden.length
