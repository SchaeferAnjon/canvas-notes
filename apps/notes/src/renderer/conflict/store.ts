/**
 * 同步冲突在界面这边的一份（task-urq7b）：App 每次刷新底栏 git 状态时放进来（GitState.conflicts），
 * 那篇顶上的提示条、底栏「N 个冲突」都读这一份；点「解决冲突」记下要解决哪一个，开着那篇的标签认领了就换成解决页
 */
import { useSyncExternalStore } from 'react'
import type { ConflictItem } from '../../shared/api'

let items: ConflictItem[] = []
/** 等着打开解决页的：笔记 / 白板的路径（挂在那一篇上的），或没挂在笔记上的文件冲突的编号 */
let want: { note: string } | { id: string } | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function setConflicts(next: ConflictItem[]) {
  if (JSON.stringify(next) === JSON.stringify(items)) return
  items = next
  emit()
}

const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))
export const useConflicts = () => useSyncExternalStore(subscribe, () => items)
export const useWant = () => useSyncExternalStore(subscribe, () => want)

/** 挂在这一篇上的冲突（笔记本身、它的笔迹） */
export const conflictsOf = (all: readonly ConflictItem[], note: string) => all.filter((c) => c.note === note)

/** 点了「解决冲突」：笔记、笔迹记下那一篇（打开它的标签认领）；别的文件记下编号（App 里的解决窗认领） */
export function askResolve(c: ConflictItem) {
  want = c.note ? { note: c.note } : { id: c.id }
  emit()
}
/** 认领了（或不要了） */
export function clearWant() {
  want = null
  emit()
}

/**
 * 解决页、提示条、底栏列表的左右两边（规则第四、五节）：左边是这台的那一版（主进程 mineSide 认的 mine），右边另一台的；
 * 两边都不是这台时左边副本、右边原处。只有这台那一边写「这台 Mac」。三处都用这一份（以前各写一份「设备名是 Mac 就是这台」，
 * 两台都是 Mac 时会认反：审查第 8 条）
 */
export function sidesOf(c: Pick<ConflictItem, 'mine' | 'copyFrom' | 'keptFrom'>) {
  const leftIsCopy = c.mine !== 'kept'
  return { left: leftIsCopy ? c.copyFrom : c.keptFrom, right: leftIsCopy ? c.keptFrom : c.copyFrom, leftIsCopy, leftIsMine: c.mine !== null }
}
