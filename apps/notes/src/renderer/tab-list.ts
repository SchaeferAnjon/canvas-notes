/**
 * 「N 个标签」列表里筛、分组（2026-11-27 用户选「标签开多了」方案一：能搜的列表，照 VS Code「显示所有打开的编辑器」、Chrome「搜索标签页」）。
 * 纯函数，界面在 shell/TabsList.tsx。
 */
import { byRecent, type Seen } from './tab-seen'

export interface TabRow {
  id: string
  name: string
  /** 所在的文件夹（库里的路径，'' 是最外层）；首页、最近、网页、设置这些不是库里文件的是 null */
  folder: string | null
  /** 文件夹在组头上写的名字（最外层写库名） */
  folderName: string
}

export type TabsBy = 'folder' | 'recent'

export interface TabGroups<T extends TabRow = TabRow> {
  /** 不在文件夹里的（首页、最近、网页、设置…），排最前、不带组头；按最近看时全部都在这里 */
  loose: T[]
  groups: { folder: string; name: string; rows: T[] }[]
  /** 筛完还剩几个 */
  hits: number
}

/** 名字或文件夹名里有 q（不分大小写）就留下 */
export function matchTab(r: TabRow, q: string): boolean {
  const s = q.trim().toLowerCase()
  if (!s) return true
  return r.name.toLowerCase().includes(s) || (r.folder !== null && r.folderName.toLowerCase().includes(s))
}

/** 按文件夹：组照第一次出现的先后，组里照开着的先后；按最近看：一列，最近看的在前 */
export function groupTabs<T extends TabRow>(rows: readonly T[], q: string, by: TabsBy, seen: Seen): TabGroups<T> {
  const hit = rows.filter((r) => matchTab(r, q))
  if (by === 'recent') return { loose: byRecent(hit, seen), groups: [], hits: hit.length }
  const loose: T[] = []
  const groups = new Map<string, { folder: string; name: string; rows: T[] }>()
  for (const r of hit) {
    if (r.folder === null) {
      loose.push(r)
      continue
    }
    const g = groups.get(r.folder) ?? { folder: r.folder, name: r.folderName, rows: [] }
    g.rows.push(r)
    groups.set(r.folder, g)
  }
  return { loose, groups: [...groups.values()], hits: hit.length }
}

/** 列表里能用 ↑↓ 走的先后（和画出来的一样） */
export const tabOrder = <T extends TabRow>(g: TabGroups<T>): T[] => [...g.loose, ...g.groups.flatMap((x) => x.rows)]

/** 把 q 在字里标出来：[前, 中, 后]，没有就 null */
export function splitHit(text: string, q: string): [string, string, string] | null {
  const s = q.trim()
  if (!s) return null
  const i = text.toLowerCase().indexOf(s.toLowerCase())
  return i < 0 ? null : [text.slice(0, i), text.slice(i, i + s.length), text.slice(i + s.length)]
}
