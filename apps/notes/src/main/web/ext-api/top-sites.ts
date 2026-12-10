/**
 * chrome.topSites（developer.chrome.com/docs/extensions/reference/api/topSites）：常去的网站，从「⋯ › 书签和历史」的历史里按去过的次数排。
 * electron-chrome-extensions 里它只是占位、永远给空；这里换成真的。
 * 和 Chrome 不一样的：Chrome 按「去得多、去得近」综合排；这里按次数排（一样多时近的在前），同一个网站只留次数最多的那个网址，最多 10 个。
 */
import type { HistoryEntry } from '../../../shared/web-api'
import type { History } from '../library'
import type { Register } from './index'

export const MAX_TOP_SITES = 10

/** 纯函数，单元测试直接用 */
export function topSites(list: readonly HistoryEntry[], max = MAX_TOP_SITES): { url: string; title: string }[] {
  const best = new Map<string, HistoryEntry>()
  for (const h of list) {
    let host: string
    try {
      host = new URL(h.url).host
    } catch {
      continue
    }
    const cur = best.get(host)
    if (!cur || h.visits > cur.visits || (h.visits === cur.visits && h.lastVisit > cur.lastVisit)) best.set(host, h)
  }
  return [...best.values()]
    .sort((a, b) => b.visits - a.visits || b.lastVisit - a.lastVisit)
    .slice(0, max)
    .map((h) => ({ url: h.url, title: h.title || h.url }))
}

export class TopSitesApi {
  constructor(private history: () => History) {}

  register(handle: Register) {
    handle('topSites.get', () => topSites(this.history().all()))
  }
}
