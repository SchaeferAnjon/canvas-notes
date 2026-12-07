/**
 * 每个标签上次在前面是什么时候（「顶栏新建菜单、标签列表…」施工，2026-11-27 用户选「标签开多了」方案一）：
 * 「N 个标签」列表「按最近看」排、「关闭 3 天没看的」都按它。存在本机（localStorage，按库分开），跟着标签 id 走；
 * 关掉的标签记录一起去掉。以前开着、还没记过的标签当作刚看过（升级上来不会一开就算成「很久没看」）。
 */
import type { Tab } from './tabs'

export type Seen = Readonly<Record<string, number>>

const key = (vault: string) => `cn.tabSeen:${vault}`
export const DAY = 24 * 60 * 60 * 1000

export function loadSeen(vault: string): Seen {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key(vault)) ?? '{}')
    if (!v || typeof v !== 'object') return {}
    return Object.fromEntries(Object.entries(v).filter(([, t]) => typeof t === 'number' && Number.isFinite(t)))
  } catch {
    // 本机存储打不开或坏了：当作都刚看过
    return {}
  }
}

export function saveSeen(vault: string, seen: Seen) {
  try {
    localStorage.setItem(key(vault), JSON.stringify(seen))
  } catch {
    // 记不住不影响用：下次打开当作都刚看过
  }
}

/** 换标签这一刻：looked 里的（换到的那个、刚才在前面的那个）记成 now；只留还开着的标签；还没记过的当作 now */
export function touchSeen(seen: Seen, tabs: readonly Pick<Tab, 'id'>[], looked: readonly (string | null)[], now: number): Seen {
  const out: Record<string, number> = {}
  for (const t of tabs) out[t.id] = looked.includes(t.id) ? now : (seen[t.id] ?? now)
  return out
}

/** 多久没看（毫秒）以上的标签，正在看的那个不算；按开着的先后 */
export function staleTabs<T extends Pick<Tab, 'id'>>(tabs: readonly T[], seen: Seen, current: string | null, now: number, age = 3 * DAY): T[] {
  return tabs.filter((t) => t.id !== current && seen[t.id] !== undefined && now - seen[t.id]! >= age)
}

/** 按最近看排：最近看的在前，一样的照开着的先后 */
export function byRecent<T extends Pick<Tab, 'id'>>(tabs: readonly T[], seen: Seen): T[] {
  return tabs
    .map((t, i) => [t, i] as const)
    .sort(([a, i], [b, j]) => (seen[b.id] ?? 0) - (seen[a.id] ?? 0) || i - j)
    .map(([t]) => t)
}
