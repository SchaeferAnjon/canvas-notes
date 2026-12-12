/** 书签管家的数据：和书签栏同一份，主进程说书签变了就重读一遍 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { BookmarkRow } from '../../../shared/plugins/bookmarks'
import { pluginInfo } from '../host'
import { ipcOn } from '../../crash/ipc'

export const ID = 'bookmarks'

let rows: BookmarkRow[] = []
let started = false
const subs = new Set<() => void>()

export function reload() {
  // 书签管家关着时不读（主进程会拒）
  if (!pluginInfo(ID)?.enabled) return
  void window.cnPlugins.call<BookmarkRow[]>(ID, 'list').then(set, (e: Error) => console.error('书签读不出来', e))
}

export function set(r: BookmarkRow[]) {
  rows = r
  subs.forEach((f) => f())
}

function start() {
  if (started) return
  started = true
  ipcOn(window.cnWeb.onBookmarksChanged, 'cnWeb.onBookmarksChanged')(reload)
}

/** 现在读到的书签（快捷键这种不在组件里的用） */
export const rowsNow = () => rows

export function useBookmarkRows(): BookmarkRow[] {
  // 每个用到的地方挂上时读一遍（插件刚被打开时书签可能已经变过）
  useEffect(() => {
    start()
    reload()
  }, [])
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => rows,
  )
}

/** 收藏或改一个书签（有 id 改那一个，没有按网址收藏） */
export async function saveBookmark(b: { id?: string; url: string; title: string; folder?: string; tags?: string[]; note?: string }) {
  set(await window.cnPlugins.call<BookmarkRow[]>(ID, 'save', b))
}

export async function removeBookmark(id: string) {
  set(await window.cnPlugins.call<BookmarkRow[]>(ID, 'remove', id))
}

/** 只有网页能加书签、稍后再看（新标签页、插件页面不算） */
export const webPageOf = <P extends { url: string }>(page: P | null): P | null => (page?.url && /^https?:/.test(page.url) ? page : null)

/** 这一页在不在「稍后再看」里（BookmarkKeeper 新标签页的 Saved for later）；「⋯」那一项和小窗那一行同一份 */
export function useLater(page: { url: string; title: string } | null): { has: boolean; toggle(): Promise<boolean> } {
  const p = webPageOf(page)
  const [has, setHas] = useState(false)
  useEffect(() => {
    if (p) void window.cnPlugins.call<boolean>(ID, 'laterHas', { url: p.url }).then(setHas, () => setHas(false))
    else setHas(false)
  }, [p?.url])
  return {
    has,
    async toggle() {
      if (!p) return false
      const added = await window.cnPlugins.call<boolean>(ID, 'laterToggle', { url: p.url, title: p.title })
      setHas(added)
      return added
    },
  }
}
