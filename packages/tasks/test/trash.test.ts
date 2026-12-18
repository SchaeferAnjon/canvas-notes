import { describe, expect, it } from 'vitest'
import { activeTrash, parseTrash, pruneTrash, restoreEntry, restoreUntil, trashBlock, trashLine, trashPath, type TrashRecord } from '../src/trash'

const DOC = ['# 待办', '', '- [ ] 交作业 📅 2026-12-18 15:00 🆔 6zawme', '- [ ] 准备组会 📅 2026-12-18', '    - [ ] 整理三张实验图 🆔 n26eg2', '    - [ ] 写汇报提纲', '- 📅 2026-12-18 14:00–15:00 组会 🆔 7g7p9a', '- [ ] 买菜', ''].join('\n')
const META = { path: '收件箱/待办.md', at: '2026-12-18T10:00:00', by: 'agent' as const, who: 'Claude Code', device: 'MacBook' }

describe('删进「最近删除」', () => {
  it('记下原文（连子任务）、路径、上一行、时间、谁删的', () => {
    const r = trashBlock(DOC, 3, META)
    expect(r.text).toBe(DOC.replace('- [ ] 准备组会 📅 2026-12-18\n    - [ ] 整理三张实验图 🆔 n26eg2\n    - [ ] 写汇报提纲\n', ''))
    expect(r.entry).toMatchObject({
      op: 'del',
      at: META.at,
      by: 'agent',
      who: 'Claude Code',
      device: 'MacBook',
      path: META.path,
      line: 3,
      prev: '- [ ] 交作业 📅 2026-12-18 15:00 🆔 6zawme',
      lines: ['- [ ] 准备组会 📅 2026-12-18', '    - [ ] 整理三张实验图 🆔 n26eg2', '    - [ ] 写汇报提纲'],
      title: '准备组会',
      id: null,
      kind: 'task',
    })
    expect(trashPath('MacBook')).toBe('.canvas-tasks/最近删除/MacBook.jsonl')
  })

  it('日程行也能删', () => {
    const r = trashBlock(DOC, 6, META)
    expect(r.entry).toMatchObject({ kind: 'event', title: '组会', id: '7g7p9a' })
  })

  it('不是待办也不是日程的行不删', () => {
    expect(() => trashBlock(DOC, 0, META)).toThrow()
  })

  it('CRLF 的篇：记下的原文不带 \\r，放回去照这篇的换行', () => {
    const crlf = DOC.replace(/\n/g, '\r\n')
    const r = trashBlock(crlf, 2, META)
    expect(r.entry.lines).toEqual(['- [ ] 交作业 📅 2026-12-18 15:00 🆔 6zawme'])
    expect(restoreEntry(r.text, r.entry).text).toBe(crlf)
  })
})

describe('放回原处', () => {
  it('删了再放回，整篇和原来一字不差', () => {
    for (const n of [2, 3, 6, 7]) {
      const r = trashBlock(DOC, n, META)
      const back = restoreEntry(r.text, r.entry)
      expect(back.text, `第 ${n + 1} 行`).toBe(DOC)
      expect(back.where).toBe('after-prev')
      expect(back.line).toBe(n)
    }
  })

  it('上面加了几行：照上一行找，还是放在它下面', () => {
    const r = trashBlock(DOC, 7, META)
    const moved = r.text.replace('# 待办\n', '# 待办\n\n- [ ] 新加的\n')
    const back = restoreEntry(moved, r.entry)
    expect(back.text.split('\n')[back.line]).toBe('- [ ] 买菜')
    expect(back.text.split('\n')[back.line - 1]).toBe(r.entry.prev)
  })

  it('原来在第一行：放回第一行', () => {
    const r = trashBlock('- [ ] 第一条\n- [ ] 第二条\n', 0, META)
    expect(restoreEntry(r.text, r.entry)).toEqual({ text: '- [ ] 第一条\n- [ ] 第二条\n', line: 0, where: 'top' })
  })

  it('上一行也没了：加在最后一条待办后面', () => {
    const r = trashBlock(DOC, 7, META)
    const changed = r.text.replace('- 📅 2026-12-18 14:00–15:00 组会 🆔 7g7p9a\n', '')
    const back = restoreEntry(changed, r.entry)
    expect(back.where).toBe('end')
    expect(back.text).toContain('- [ ] 买菜')
  })

  it('已经在了（按 🆔）：不动', () => {
    const r = trashBlock(DOC, 6, META)
    expect(restoreEntry(DOC, r.entry)).toEqual({ text: DOC, line: 6, where: 'already' })
  })

  it('那篇没了：新建', () => {
    const r = trashBlock(DOC, 2, META)
    expect(restoreEntry(null, r.entry)).toEqual({ text: '- [ ] 交作业 📅 2026-12-18 15:00 🆔 6zawme\n', line: 0, where: 'new-file' })
  })
})

describe('jsonl：几台设备合在一起、放回过的、30 天', () => {
  const a = trashBlock(DOC, 2, { ...META, at: '2026-11-10T09:00:00', device: 'MacBook' }).entry
  const b = trashBlock(DOC, 7, { ...META, at: '2026-12-17T09:00:00', device: 'iPhone', by: 'reminders' }).entry
  const c = trashBlock(DOC, 6, { ...META, at: '2026-12-18T09:00:00', device: 'MacBook', by: 'calendar' }).entry

  it('读写来回一样；认不出的行跳过', () => {
    const recs: TrashRecord[] = [a, b, { op: 'restore', key: c.key, at: '2026-12-18T09:30:00', device: 'iPhone' }]
    const text = recs.map((r) => trashLine(r) + '\n').join('') + '{坏的\n{"op":"del"}\n'
    expect(parseTrash(text)).toEqual(recs)
  })

  it('列出来：没放回、没过 30 天的，新的在前', () => {
    const recs: TrashRecord[] = [a, b, c, { op: 'restore', key: c.key, at: '2026-12-18T09:30:00', device: 'iPhone' }]
    expect(activeTrash(recs, '2026-12-18').map((e) => e.key)).toEqual([b.key])
    expect(activeTrash(recs, '2026-12-09').map((e) => e.key)).toEqual([b.key, a.key])
    expect(restoreUntil(b)).toBe('2027-01-16')
  })

  it('整理本机那份：过了 30 天的拿掉，没过的不动', () => {
    const mine = [a, c].map((r) => trashLine(r) + '\n').join('')
    expect(pruneTrash(mine, '2026-12-01')).toBeNull()
    expect(pruneTrash(mine, '2026-12-18')).toBe(trashLine(c) + '\n')
  })
})
