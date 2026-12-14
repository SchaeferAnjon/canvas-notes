/**
 * 「新的」图（打开过就不新了）：梦游做好的可视化，和 AI 对话出的图（task-009pm），看过记在同一套本机记录里（idsIn / addId），
 * 文件树里同一个小圆点。
 *
 * 梦游做好的可视化「新的」那几张（task-o45xb，用户：「其实我根本不知道它做出来了，也没提示」）：
 * 报告里的可视化（还没处理的，和「改完直接收下」收进来的）在本机还没打开过就算新的。
 * 报告顶上的卡片、回到那份 PDF / 笔记时顶上的提示条、图标栏「梦游报告」和文件树的小圆点、底栏「可视化 · N」都从这里取，
 * 打开过（整页开那份 HTML、中间开报告里这一条、提示条点了关闭）就记成看过，几处一起消失。看过哪几张按报告的分支记在本机。
 */
import { useSyncExternalStore } from 'react'
import type { DreamItem, DreamReport } from '../../shared/api'
import { app } from '../ctx/actions'
import { useDreamNav } from './nav'

export interface Viz {
  item: DreamItem
  /** 那份 HTML */
  html: string
  /** 嵌着它的读 PDF 笔记 */
  note: string | null
  /** 还在梦游分支上（没收下）：整页开、缩略图都读分支上那份 */
  pending: boolean
}

/** 报告里的可视化：没处理的和收下的（丢掉的不算） */
export function vizOf(r: DreamReport | null): Viz[] {
  if (!r) return []
  return r.items.flatMap((item) => {
    if (item.group !== 'viz' || item.state === 'dropped') return []
    const html = item.files.find((f) => /\.html?$/i.test(f))
    if (!html || (item.state === 'pending' && r.closed)) return []
    return [{ item, html, note: item.files.find((f) => /\.md$/i.test(f)) ?? null, pending: item.state === 'pending' }]
  })
}

const key = (r: DreamReport) => `cn.dreamVizSeen.${r.branch}.${r.started}`
/** 本机记的一组编号（看过的、新做的），按 localStorage 的键分；读过的留在内存里 */
const sets = new Map<string, ReadonlySet<string>>()
let version = 0
const subs = new Set<() => void>()
/** 一组最多记这么多（老的先丢）：AI 的图一直在出，记录不无限长 */
const MAX_IDS = 500

function idsIn(k: string): ReadonlySet<string> {
  let ids = sets.get(k)
  if (!ids) {
    let list: string[] = []
    try {
      const v = JSON.parse(localStorage.getItem(k) ?? '[]') as unknown
      if (Array.isArray(v)) list = v.filter((x): x is string => typeof x === 'string')
    } catch {
      // 本机记的坏了：当都没有
    }
    ids = new Set(list)
    sets.set(k, ids)
  }
  return ids
}

function addId(k: string, id: string) {
  const ids = idsIn(k)
  if (ids.has(id)) return
  const next = new Set([...ids, id])
  sets.set(k, next.size > MAX_IDS ? new Set([...next].slice(-MAX_IDS)) : next)
  try {
    localStorage.setItem(k, JSON.stringify([...sets.get(k)!]))
  } catch {
    // 记不住只是下次还提示一次
  }
  version++
  for (const f of subs) f()
}

const useIds = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => version,
  )

/** 这一张看过了（打开过、提示条关了） */
export function markVizSeen(r: DreamReport | null, id: string) {
  if (r) addId(key(r), id)
}

/** 报告里的可视化，和其中新的（还没处理、没看过的；「改完直接收下」收进来、没看过的） */
export function useViz(): { all: Viz[]; fresh: Viz[]; report: DreamReport | null } {
  const { report } = useDreamNav()
  useIds()
  const all = vizOf(report)
  const ids = report ? idsIn(key(report)) : new Set<string>()
  // 自己点收下、丢掉的就算处理了；「改完直接收下」收进来的没人看过，照样算新的
  const fresh = all.filter((v) => !ids.has(v.item.id) && (v.pending || (!!report?.autoTaken && v.item.taken === report.autoTaken)))
  return { all, fresh, report }
}

/** 整页打开这一张（还没收下的开梦游分支上那份），记成看过 */
export function openViz(r: DreamReport | null, v: Viz) {
  markVizSeen(r, v.item.id)
  window.dispatchEvent(new CustomEvent('cn:dream-open-viz', { detail: { path: v.html, pending: v.pending } }))
}

// ---------- AI 对话出的图（task-009pm）：AI 存进库的图、全能模式自己写进库的 .html，打开过以前文件树里带同一个小圆点 ----------
// 认法：主进程发 fig:new（「保存到库」「在中间打开」、拖进、插进、记进笔记存的那张；AI 一轮里新建的 .html，就是这一轮提交里种类是「新」的 .html），
// 这里记进「新做的」；整页打开过就记进「看过」。两组都按库记（库的路径），换库不串

const made = () => `cn.aiFigMade.${app().absPath('')}`
const seenFig = () => `cn.aiFigSeen.${app().absPath('')}`

/** 这几张是 AI 新出的图 */
export function markFigsNew(paths: readonly string[]) {
  for (const p of paths) addId(made(), p)
}

/** 这张图打开过了 */
export function markFigSeen(path: string) {
  if (idsIn(made()).has(path)) addId(seenFig(), path)
}

/** AI 出的、还没打开过的图（库里的路径） */
export function useFreshFigs(): ReadonlySet<string> {
  useIds()
  const seen = idsIn(seenFig())
  return new Set([...idsIn(made())].filter((p) => !seen.has(p)))
}

window.cnFig?.onNew((paths) => markFigsNew(paths))
