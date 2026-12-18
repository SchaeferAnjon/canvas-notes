import { describe, expect, it } from 'vitest'
import { freeSpans } from '../src/free'

describe('一天里空着的时间（agenda 的 free）', () => {
  it('规格 5.3 的例子：10:00–11:30 和 14:00–15:00 占着，剩三段', () => {
    const busy = [
      { date: '2026-12-18', from: 600, to: 690, title: 'ecp 课' },
      { date: '2026-12-18', from: 840, to: 900, title: '组会' },
    ]
    expect(freeSpans('2026-12-18', busy, 45)).toEqual([
      { from: '08:00', to: '10:00', minutes: 120 },
      { from: '11:30', to: '14:00', minutes: 150 },
      { from: '15:00', to: '21:00', minutes: 360 },
    ])
  })

  it('重叠的、跨出 08:00–21:00 的、别的日子的都照算；短于 minutes 的不列', () => {
    const busy = [
      { date: '2026-12-18', from: 420, to: 510, title: '早' },
      { date: '2026-12-18', from: 500, to: 540, title: '叠' },
      { date: '2026-12-18', from: 570, to: 600, title: '短空' },
      { date: '2026-12-18', from: 1230, to: 1320, title: '晚' },
      { date: '2026-12-19', from: 480, to: 1260, title: '别天' },
    ]
    expect(freeSpans('2026-12-18', busy, 31)).toEqual([{ from: '10:00', to: '20:30', minutes: 630 }])
    expect(freeSpans('2026-12-18', busy)).toEqual([
      { from: '09:00', to: '09:30', minutes: 30 },
      { from: '10:00', to: '20:30', minutes: 630 },
    ])
  })
})
