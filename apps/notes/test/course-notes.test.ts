// 课程笔记（task-29yit）两边共用的那一份：估计怎么算、一行的状态、停了以后还剩几项、时长和用量怎么写
import { describe, expect, it } from 'vitest'
import { type CourseItem, type CourseJob, emptyNote, estimate, fmtMin, fmtTokens, leftOf, modelCost, rowState, stepName } from '../plugins/course-notes/shared'

const v = (id: string, min: number): CourseItem => ({ id, kind: 'video', title: id, min, url: `https://x/${id}` })
const lab = (id: string): CourseItem => ({ id, kind: 'lab', title: id, min: 60, url: `https://x/${id}` })

describe('估计', () => {
  it('照上一版设计的换算：每项 10 万 token、视频每分钟 1300，核对加三成；同时做 2 项', () => {
    const e = estimate([v('a', 10), v('b', 6), lab('c')], { slow: 1, cost: 1 })
    expect(e.items).toBe(3)
    expect(e.videoMin).toBe(16)
    // (3 × 100000 + (10 + 6 + 8) × 1300) × 1.3
    expect(e.tokens).toBeCloseTo((300_000 + 24 * 1300) * 1.3)
    // ((3 × 1.1 + 24 × 0.05) / 2) × 1.3 = 2.925 → 3
    expect(e.minutes).toBe(3)
  })
  it('Opus 慢一倍、用量约 4.7 倍；不核对不加三成；同时 1 项时间翻倍', () => {
    const items = [v('a', 10)]
    const sonnet = estimate(items, modelCost('claude', 'sonnet'))
    const opus = estimate(items, modelCost('claude', 'opus'))
    expect(opus.tokens / sonnet.tokens).toBeCloseTo(4.7)
    expect(estimate(items, { slow: 1, cost: 1 }, 2, false).tokens).toBeCloseTo(sonnet.tokens / 1.3)
    // (1.1 + 60 × 0.05) × 1.3 = 5.33 → 5；同时 2 项是一半 2.67 → 3
    expect(estimate([v('a', 60)], { slow: 1, cost: 1 }, 1).minutes).toBe(5)
    expect(estimate([v('a', 60)], { slow: 1, cost: 1 }, 2).minutes).toBe(3)
  })
  it('时长、用量的写法', () => {
    expect(fmtMin(46)).toBe('46 分钟')
    expect(fmtMin(102)).toBe('1 小时 42 分')
    expect(fmtMin(120)).toBe('2 小时')
    expect(fmtTokens(10_970_000)).toBe('约 1097 万 token')
    expect(fmtTokens(8000)).toBe('约 8000 token')
    expect(stepName('video', 1)).toBe('截画面')
    expect(stepName('lab', 0)).toBe('读 Notebook')
  })
})

describe('一行的状态、停了以后', () => {
  const job: CourseJob = {
    course: 'c',
    title: 'C',
    status: 'stopped',
    queue: ['a', 'b', 'c', 'd'],
    items: {},
    running: [],
    done: ['a'],
    failed: { b: '这一集没有字幕' },
    pausing: false,
  }
  it('库里有的是已生成 / 待核对；没做成的、排队的、在做的', () => {
    expect(rowState(job, { a: { path: 'x.md', review: 0 } }, 'a')).toBe('made')
    expect(rowState(job, { a: { path: 'x.md', review: 2 } }, 'a')).toBe('review')
    expect(rowState(job, {}, 'b')).toBe('failed')
    expect(rowState(job, {}, 'c')).toBe('none')
    expect(rowState({ ...job, status: 'running', running: [{ id: 'c', step: 1 }] }, {}, 'c')).toBe('running')
    expect(rowState({ ...job, status: 'paused' }, {}, 'd')).toBe('queued')
  })
  it('停了：做好的、没做成的不算，剩下的是「继续生成 N 项」', () => {
    expect(leftOf(job)).toEqual(['c', 'd'])
  })
})

describe('一项都没勾时按钮那里', () => {
  it('还有没生成的（做完一轮、这一周还剩 20 项）写「未选择任何项」；勾着的几类全生成过了才写「全部已生成」', () => {
    expect(emptyNote(20)).toBe('未选择任何项')
    expect(emptyNote(1)).toBe('未选择任何项')
    expect(emptyNote(0)).toBe('全部已生成')
  })
})
