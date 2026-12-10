/**
 * chrome.history（developer.chrome.com/docs/extensions/reference/api/history）：映射到「⋯ › 书签和历史」的历史（main/web/library.ts 的 History，
 * 存在 <userData>/web/history.json，最多 5000 条），和右栏网页记的是同一份。
 * 做到的：search（text、startTime 默认 24 小时前、endTime、maxResults 默认 100）、getVisits、addUrl、deleteUrl、deleteRange、deleteAll，
 * 事件 onVisited、onVisitRemoved。
 * 没做到的：历史里每个网址只记最后一次访问（次数照记），所以 getVisits 只给一条；typedCount 一律 0；transition 一律 link。
 */
import { createHash } from 'node:crypto'
import type { HistoryEntry } from '../../../shared/web-api'
import type { History } from '../library'
import type { Emit, Register } from './index'

export interface HistoryItem {
  id: string
  url: string
  title: string
  lastVisitTime: number
  visitCount: number
  typedCount: number
}

/** Chrome 的 id 是字符串；按网址算，同一个网址每次一样 */
export const historyId = (url: string) => String(parseInt(createHash('sha1').update(url).digest('hex').slice(0, 12), 16))

export const toItem = (h: HistoryEntry): HistoryItem => ({ id: historyId(h.url), url: h.url, title: h.title, lastVisitTime: h.lastVisit, visitCount: h.visits, typedCount: 0 })

/** 照 Chrome 的 history.search 筛；纯函数，单元测试直接用 */
export function searchHistory(list: readonly HistoryEntry[], q: { text?: unknown; startTime?: unknown; endTime?: unknown; maxResults?: unknown }, now = Date.now()): HistoryItem[] {
  const words = typeof q.text === 'string' ? q.text.toLowerCase().split(/\s+/).filter(Boolean) : []
  const start = typeof q.startTime === 'number' ? q.startTime : now - 24 * 3600_000
  const end = typeof q.endTime === 'number' ? q.endTime : Infinity
  const max = typeof q.maxResults === 'number' ? q.maxResults : 100
  const hits = list.filter((h) => h.lastVisit >= start && h.lastVisit < end && words.every((w) => (h.title + ' ' + h.url).toLowerCase().includes(w)))
  return (max === 0 ? hits : hits.slice(0, max)).map(toItem)
}

export class HistoryApi {
  constructor(
    private history: () => History,
    private emit: Emit,
  ) {}

  register(handle: Register) {
    // 网页记下一次访问：告诉要了 history 权限的插件
    this.history().onVisit((h) => this.emit('history', 'history.onVisited', toItem(h)))
    handle('history.search', (_c, q) => searchHistory(this.history().all(), (q ?? {}) as Record<string, unknown>))
    handle('history.getVisits', (_c, d) => {
      const url = (d as { url?: unknown } | undefined)?.url
      if (typeof url !== 'string') throw new Error('Invalid url')
      const h = this.history().all().find((x) => x.url === url)
      if (!h) return []
      const id = historyId(h.url)
      return [{ id, visitId: id, visitTime: h.lastVisit, referringVisitId: '0', transition: 'link', isLocal: true }]
    })
    handle('history.addUrl', (_c, d) => {
      const url = (d as { url?: unknown } | undefined)?.url
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw new Error('Invalid url')
      this.history().visit(url, (d as { title?: unknown }).title === undefined ? '' : String((d as { title?: unknown }).title))
    })
    handle('history.deleteUrl', (_c, d) => {
      const url = (d as { url?: unknown } | undefined)?.url
      if (typeof url !== 'string') throw new Error('Invalid url')
      const gone = this.history().removeWhere((h) => h.url === url)
      if (gone.length) this.emit('history', 'history.onVisitRemoved', { allHistory: false, urls: gone })
    })
    handle('history.deleteRange', (_c, r) => {
      const { startTime, endTime } = (r ?? {}) as { startTime?: unknown; endTime?: unknown }
      if (typeof startTime !== 'number' || typeof endTime !== 'number') throw new Error('Invalid range')
      const gone = this.history().removeWhere((h) => h.lastVisit >= startTime && h.lastVisit < endTime)
      if (gone.length) this.emit('history', 'history.onVisitRemoved', { allHistory: false, urls: gone })
    })
    handle('history.deleteAll', () => {
      this.history().removeWhere(() => true)
      this.emit('history', 'history.onVisitRemoved', { allHistory: true, urls: [] })
    })
  }
}
