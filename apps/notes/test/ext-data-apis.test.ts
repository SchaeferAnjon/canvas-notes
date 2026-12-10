/**
 * Chrome 插件浏览器数据那组接口里不靠 Electron 的部分（main/web/ext-api/）：按 Chrome 文档的规矩筛、排、比。
 * 真装插件、真走一遍的在 e2e/ext-data-apis.spec.ts。
 */
import { describe, expect, it } from 'vitest'
import { bookmarkEvents, flatten } from '../src/main/web/ext-api/bookmarks'
import { type DownloadItem, downloadDelta, searchDownloads } from '../src/main/web/ext-api/downloads'
import { historyId, searchHistory } from '../src/main/web/ext-api/history'
import { MAX_CLOSED, toSession } from '../src/main/web/ext-api/sessions'
import { topSites } from '../src/main/web/ext-api/top-sites'
import type { BookmarkNode } from '../src/main/web/bookmarkkeeper/bookmark-tree'

const dl = (id: number, o: Partial<DownloadItem> = {}): DownloadItem => ({
  id,
  url: `https://example.com/f${id}.pdf`,
  finalUrl: `https://example.com/f${id}.pdf`,
  referrer: '',
  filename: `/tmp/f${id}.pdf`,
  incognito: false,
  danger: 'safe',
  mime: 'application/pdf',
  startTime: `2026-12-0${id}T10:00:00.000Z`,
  state: 'complete',
  paused: false,
  canResume: false,
  bytesReceived: 10,
  totalBytes: 10,
  fileSize: 10,
  exists: true,
  ...o,
})

describe('chrome.downloads', () => {
  const items = [dl(1), dl(2, { state: 'in_progress', mime: 'text/plain', filename: '/tmp/notes.txt' }), dl(3, { exists: false })]
  it('search 按字段筛、orderBy 排、limit 截（0 是不限）', () => {
    expect(searchDownloads(items, { state: 'complete' }).map((d) => d.id)).toEqual([1, 3])
    expect(searchDownloads(items, { query: ['pdf', '-f3'] }).map((d) => d.id)).toEqual([1, 2])
    expect(searchDownloads(items, { filenameRegex: 'notes' }).map((d) => d.id)).toEqual([2])
    expect(searchDownloads(items, { orderBy: ['-startTime'] }).map((d) => d.id)).toEqual([3, 2, 1])
    expect(searchDownloads(items, { orderBy: ['-startTime'], limit: 1 }).map((d) => d.id)).toEqual([3])
    expect(searchDownloads(items, { startedAfter: '2026-12-01T12:00:00.000Z', limit: 0 }).map((d) => d.id)).toEqual([2, 3])
    expect(searchDownloads(items, { id: 2, exists: true }).map((d) => d.id)).toEqual([2])
  })
  it('onChanged 只带变了的字段，写成 { previous, current }', () => {
    const a = dl(1, { state: 'in_progress', exists: false, bytesReceived: 1 })
    const b = { ...a, state: 'complete' as const, exists: true, endTime: '2026-12-01T10:01:00.000Z', bytesReceived: 10 }
    expect(downloadDelta(a, b)).toEqual({ id: 1, state: { previous: 'in_progress', current: 'complete' }, exists: { previous: false, current: true }, endTime: { current: '2026-12-01T10:01:00.000Z' } })
    expect(downloadDelta(a, { ...a, bytesReceived: 5 })).toBeNull()
  })
})

describe('chrome.history', () => {
  const now = Date.parse('2026-12-09T12:00:00Z')
  const list = [
    { url: 'https://a.example/x', title: '黑沙滩', visits: 3, lastVisit: now - 3600_000 },
    { url: 'https://b.example/', title: 'Glacier', visits: 1, lastVisit: now - 3 * 86400_000 },
  ]
  it('search 默认只看 24 小时内，text 每个词都要有，maxResults 0 是不限', () => {
    expect(searchHistory(list, {}, now).map((h) => h.url)).toEqual(['https://a.example/x'])
    expect(searchHistory(list, { startTime: 0, text: 'glacier' }, now).map((h) => h.url)).toEqual(['https://b.example/'])
    expect(searchHistory(list, { startTime: 0, maxResults: 1 }, now)).toHaveLength(1)
    expect(searchHistory(list, { startTime: 0, maxResults: 0 }, now)).toHaveLength(2)
    expect(searchHistory(list, { startTime: 0, endTime: now - 86400_000 }, now).map((h) => h.url)).toEqual(['https://b.example/'])
  })
  it('HistoryItem 的样子；id 按网址算，同一个网址每次一样', () => {
    expect(searchHistory(list, {}, now)[0]).toEqual({ id: historyId('https://a.example/x'), url: 'https://a.example/x', title: '黑沙滩', lastVisitTime: now - 3600_000, visitCount: 3, typedCount: 0 })
    expect(historyId('https://a.example/x')).toBe(historyId('https://a.example/x'))
    expect(historyId('https://a.example/x')).not.toBe(historyId('https://b.example/'))
  })
})

describe('chrome.topSites', () => {
  it('按去过的次数排，一样多时近的在前；同一个网站只留一个网址；最多 10 个', () => {
    const list = [
      { url: 'https://a.example/1', title: 'A1', visits: 2, lastVisit: 5 },
      { url: 'https://a.example/2', title: 'A2', visits: 7, lastVisit: 1 },
      { url: 'https://b.example/', title: '', visits: 2, lastVisit: 9 },
      { url: 'https://c.example/', title: 'C', visits: 9, lastVisit: 1 },
    ]
    expect(topSites(list)).toEqual([
      { url: 'https://c.example/', title: 'C' },
      { url: 'https://a.example/2', title: 'A2' },
      { url: 'https://b.example/', title: 'https://b.example/' },
    ])
    const many = Array.from({ length: 20 }, (_, i) => ({ url: `https://s${i}.example/`, title: `${i}`, visits: i, lastVisit: 0 }))
    expect(topSites(many)).toHaveLength(10)
  })
})

describe('chrome.sessions', () => {
  it('关掉的标签写成 Chrome 的 Session；最多记 25 个（和 Chrome 一样）', () => {
    expect(MAX_CLOSED).toBe(25)
    expect(toSession({ sessionId: '3', url: 'https://a.example/', title: 'A', closedAt: 1_700_000_000_500 }, 0)).toMatchObject({
      lastModified: 1_700_000_000,
      tab: { sessionId: '3', url: 'https://a.example/', title: 'A', windowId: 1, index: 0, incognito: false },
    })
  })
})

describe('chrome.bookmarks 事件', () => {
  const node = (id: string, parentId: string, index: number, title: string, url?: string, children?: BookmarkNode[]): BookmarkNode => ({
    id,
    parentId,
    index,
    title,
    syncing: false,
    ...(url ? { url } : {}),
    ...(children ? { children } : {}),
  })
  const root = (bar: BookmarkNode[], other: BookmarkNode[] = []): BookmarkNode[] => [
    { id: '0', title: '', syncing: false, children: [node('1', '0', 0, '书签栏', undefined, bar), node('2', '0', 1, '其他书签', undefined, other)] },
  ]
  const ev = (a: BookmarkNode[], b: BookmarkNode[]) => bookmarkEvents(flatten(a), flatten(b)).map(([n, id]) => [n, id])

  it('新建、删、改名改网址', () => {
    const a = root([node('x', '1', 0, 'X', 'https://x.example/')])
    expect(ev(a, root([node('x', '1', 0, 'X', 'https://x.example/'), node('y', '1', 1, 'Y', 'https://y.example/')]))).toEqual([['bookmarks.onCreated', 'y']])
    expect(ev(a, root([]))).toEqual([['bookmarks.onRemoved', 'x']])
    expect(ev(a, root([node('x', '1', 0, 'X2', 'https://x.example/')]))).toEqual([['bookmarks.onChanged', 'x']])
  })
  it('删文件夹连里面一起删：只报文件夹', () => {
    const a = root([node('f', '1', 0, '旅行', undefined, [node('x', 'f', 0, 'X', 'https://x.example/')])])
    expect(ev(a, root([]))).toEqual([['bookmarks.onRemoved', 'f']])
  })
  it('挪：换文件夹的报；同一个文件夹里只报真被挪的那个，别的跟着变的序号不报', () => {
    const three = (order: string[]) => root(order.map((id, i) => node(id, '1', i, id.toUpperCase(), `https://${id}.example/`)))
    expect(ev(three(['a', 'b', 'c']), three(['c', 'a', 'b']))).toEqual([['bookmarks.onMoved', 'c']])
    expect(ev(three(['a', 'b']), root([node('a', '1', 0, 'A', 'https://a.example/')], [node('b', '2', 0, 'B', 'https://b.example/')]))).toEqual([['bookmarks.onMoved', 'b']])
    // 前面插了一个新的：后面的序号变了，但不算挪
    expect(ev(three(['a', 'b']), three(['n', 'a', 'b']))).toEqual([['bookmarks.onCreated', 'n']])
  })
  it('事件带 Chrome 那样的参数', () => {
    const a = root([node('x', '1', 0, 'X', 'https://x.example/')])
    const b = root([], [node('x', '2', 0, 'X', 'https://x.example/')])
    expect(bookmarkEvents(flatten(a), flatten(b))).toEqual([['bookmarks.onMoved', 'x', { parentId: '2', index: 0, oldParentId: '1', oldIndex: 0 }]])
    expect(bookmarkEvents(flatten(a), flatten(root([])))[0]![2]).toEqual({ parentId: '1', index: 0, node: { id: 'x', parentId: '1', index: 0, title: 'X', url: 'https://x.example/', syncing: false } })
  })
})
