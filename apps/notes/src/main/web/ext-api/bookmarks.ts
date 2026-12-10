/**
 * chrome.bookmarks（developer.chrome.com/docs/extensions/reference/api/bookmarks）：映射到「⋯ › 书签和历史」的书签，
 * 用的是书签管家（BookmarkKeeper 新标签页）同一套：bookmark-tree.ts 把平的书签表摆成 Chrome 那样的树，增删改挪落回同一张表（同一功能一套代码）。
 * 事件 onCreated、onRemoved、onChanged、onMoved：书签每变一次（不管是插件改的、星星改的还是导入的）拿前后两棵树比出来。
 * 没做到的：文件夹没有自己的记录，id 按路径算，文件夹改名、挪动后 id 会变（比出来是「删了旧的、建了新的」）；
 * onChildrenReordered、onImportBegan / onImportEnded 不发；书签不能是 http(s) 以外的网址。
 */
import type { Session } from 'electron'
import type { BookmarkNode, BookmarkTree } from '../bookmarkkeeper/bookmark-tree'
import type { Emit, Register } from './index'

interface Flat {
  parentId: string
  index: number
  title: string
  url?: string
  node: BookmarkNode
}

/** 一棵树摊平：id → 在哪、第几个、名字、网址 */
export function flatten(roots: BookmarkNode[]): Map<string, Flat> {
  const out = new Map<string, Flat>()
  const walk = (n: BookmarkNode) => {
    if (n.parentId !== undefined) {
      const { children: _c, ...node } = n
      out.set(n.id, { parentId: n.parentId, index: n.index ?? 0, title: n.title, ...(n.url ? { url: n.url } : {}), node })
    }
    for (const c of n.children ?? []) walk(c)
  }
  roots.forEach(walk)
  return out
}

export type BookmarkEvent = [string, ...unknown[]]

/** 两串 id 的最长公共子序列（留在原来先后里的那些）；不在里面的就是被挪的 */
function keptInOrder(a: string[], b: string[]): Set<string> {
  const n = a.length
  const m = b.length
  // 一个文件夹里几千个书签又整个重排：不细算，当都没挪（只少发 onMoved）
  if (n * m > 4_000_000) return new Set(b)
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
  const keep = new Set<string>()
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) {
      keep.add(a[i]!)
      i++
      j++
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++
    else j++
  }
  return keep
}

/**
 * 前后两棵树比出 Chrome 的书签事件：删了的（文件夹连里面一起删只报文件夹）、新建的、改了名字或网址的、挪了的。
 * 挪：换了父文件夹的；同一个文件夹里换了先后的，只报真被挪的那几个（别的书签跟着变的序号不算，和 Chrome 一样）
 */
export function bookmarkEvents(before: Map<string, Flat>, after: Map<string, Flat>): BookmarkEvent[] {
  const ev: BookmarkEvent[] = []
  for (const [id, b] of before) {
    if (after.has(id)) continue
    if (before.has(b.parentId) && !after.has(b.parentId)) continue
    ev.push(['bookmarks.onRemoved', id, { parentId: b.parentId, index: b.index, node: b.node }])
  }
  for (const [id, a] of after) if (!before.has(id)) ev.push(['bookmarks.onCreated', id, a.node])
  const order = (m: Map<string, Flat>, parent: string, also: Map<string, Flat>) =>
    [...m].filter(([id, f]) => f.parentId === parent && also.has(id) && also.get(id)!.parentId === parent).sort((x, y) => x[1].index - y[1].index).map(([id]) => id)
  const kept = new Map<string, Set<string>>()
  for (const [id, a] of after) {
    const b = before.get(id)
    if (!b) continue
    if (b.title !== a.title || b.url !== a.url) ev.push(['bookmarks.onChanged', id, { title: a.title, ...(a.url ? { url: a.url } : {}) }])
    let moved = b.parentId !== a.parentId
    if (!moved && b.index !== a.index) {
      let k = kept.get(a.parentId)
      if (!k) kept.set(a.parentId, (k = keptInOrder(order(before, a.parentId, after), order(after, a.parentId, before))))
      moved = !k.has(id)
    }
    if (moved) ev.push(['bookmarks.onMoved', id, { parentId: a.parentId, index: a.index, oldParentId: b.parentId, oldIndex: b.index }])
  }
  return ev
}

export class BookmarksApi {
  private last: Map<string, Flat> | null = null

  constructor(
    private tree: () => BookmarkTree,
    onChanged: (fn: () => void) => void,
    private emit: Emit,
    ses: Session,
  ) {
    // 底版：第一个插件加载时拍（那之前没人要事件；书签表这时已经建好了）
    ses.extensions.on('extension-loaded', () => {
      this.last ??= flatten(this.tree().getTree())
    })
    onChanged(() => {
      if (!this.last) return
      const now = flatten(this.tree().getTree())
      const events = bookmarkEvents(this.last, now)
      this.last = now
      for (const [name, ...args] of events) this.emit('bookmarks', name, ...args)
    })
  }

  register(handle: Register) {
    const t = () => this.tree()
    for (const m of ['getTree', 'getSubTree', 'getChildren', 'get', 'getRecent', 'search', 'create', 'update', 'move', 'remove', 'removeTree'])
      handle(`bookmarks.${m}`, (_c, ...args) => t().call(m, args))
  }
}
