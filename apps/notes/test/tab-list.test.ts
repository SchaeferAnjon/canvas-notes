import { describe, expect, it } from 'vitest'
import { groupTabs, matchTab, splitHit, tabOrder, type TabRow } from '../src/renderer/tab-list'
import { byRecent, DAY, staleTabs, touchSeen } from '../src/renderer/tab-seen'

// 「N 个标签」列表（2026-11-27 用户选「标签开多了」方案一）：能搜、按文件夹 / 按最近看、关闭 3 天没看的
const row = (id: string, name: string, folder: string | null): TabRow => ({ id, name, folder, folderName: folder === null ? '' : folder || '测试库' })
const ROWS = [
  row('h', '首页', null),
  row('a', '第3讲 线性映射', '课程/线性代数'),
  row('b', '冰岛自驾行程', '收件箱'),
  row('c', '梯度下降', '课程/机器学习'),
  row('d', '第2讲 线性无关', '课程/线性代数'),
  row('e', '根上的一篇', ''),
]

describe('标签列表：筛', () => {
  it('名字或文件夹名里有就留下，不分大小写；空的全留', () => {
    expect(matchTab(ROWS[1]!, '线性')).toBe(true)
    expect(matchTab(ROWS[2]!, '线性')).toBe(false)
    // 文件夹名里有「线性」：同一个文件夹的都留
    expect(matchTab(row('x', '期中复习', '课程/线性代数'), '线性')).toBe(true)
    expect(matchTab(row('y', 'README', null), 'read')).toBe(true)
    expect(matchTab(ROWS[0]!, '  ')).toBe(true)
    // 不在文件夹里的（首页、网页）只看名字
    expect(matchTab(row('w', '网页', null), '测试库')).toBe(false)
  })

  it('按文件夹：不在文件夹里的排最前不带组头，组照第一次出现的先后，组里照开着的先后；最外层写库名', () => {
    const g = groupTabs(ROWS, '', 'folder', {})
    expect(g.loose.map((r) => r.id)).toEqual(['h'])
    expect(g.groups.map((x) => [x.name, x.rows.map((r) => r.id)])).toEqual([
      ['课程/线性代数', ['a', 'd']],
      ['收件箱', ['b']],
      ['课程/机器学习', ['c']],
      ['测试库', ['e']],
    ])
    expect(g.hits).toBe(6)
    expect(tabOrder(g).map((r) => r.id)).toEqual(['h', 'a', 'd', 'b', 'c', 'e'])
  })

  it('打了「线性」：只剩两篇，命中数 2', () => {
    const g = groupTabs(ROWS, '线性', 'folder', {})
    expect(g.hits).toBe(2)
    expect(g.groups).toHaveLength(1)
    expect(g.groups[0]!.rows.map((r) => r.name)).toEqual(['第3讲 线性映射', '第2讲 线性无关'])
  })

  it('按最近看：一列、最近看的在前，没记过的照开着的先后排后面', () => {
    const g = groupTabs(ROWS, '', 'recent', { c: 300, a: 200, b: 100 })
    expect(g.groups).toEqual([])
    expect(g.loose.map((r) => r.id)).toEqual(['c', 'a', 'b', 'h', 'd', 'e'])
  })

  it('标出命中的那一段', () => {
    expect(splitHit('第3讲 线性映射', '线性')).toEqual(['第3讲 ', '线性', '映射'])
    expect(splitHit('README', 'read')).toEqual(['', 'READ', 'ME'])
    expect(splitHit('冰岛', '线性')).toBeNull()
    expect(splitHit('冰岛', '')).toBeNull()
  })
})

describe('标签上次在前面的时间', () => {
  const tabs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  it('换标签时换到的和刚才在前面的记成现在；关掉的去掉；没记过的当作现在', () => {
    const s = touchSeen({ a: 1, b: 2, gone: 3 }, tabs, ['b', 'a'], 100)
    expect(s).toEqual({ a: 100, b: 100, c: 100 })
    expect(touchSeen({ a: 1, b: 2, c: 3 }, tabs, ['c', null], 100)).toEqual({ a: 1, b: 2, c: 100 })
  })

  it('3 天没看的：正在看的不算，没记过的不算，刚好 3 天算', () => {
    const now = 10 * DAY
    const seen = { a: now - 3 * DAY, b: now - 3 * DAY + 1, c: now - 5 * DAY }
    expect(staleTabs([...tabs, { id: 'd' }], seen, 'c', now).map((t) => t.id)).toEqual(['a'])
    expect(staleTabs(tabs, seen, null, now).map((t) => t.id)).toEqual(['a', 'c'])
  })

  it('按最近看排', () => {
    expect(byRecent(tabs, { a: 1, b: 3, c: 2 }).map((t) => t.id)).toEqual(['b', 'c', 'a'])
  })
})
