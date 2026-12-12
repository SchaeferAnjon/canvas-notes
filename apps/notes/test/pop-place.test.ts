// @vitest-environment jsdom
// 弹层放在哪（pop-place 的 popPlace）：右栏网页里框是网页那一格（竖排标签条右边），放不下退到整个右栏，再放不下用窗口（task-0cdg7）
import { describe, expect, it } from 'vitest'
import { popPlace } from '../src/renderer/pop-place'

// 窗口 1440 × 900，右栏 1060 到 1440，竖排标签条收起 40 宽（网页那一格从 1100 起）
const panel = { left: 1060, top: 60, right: 1440, bottom: 900 }
const cell = { ...panel, left: 1100 }
const at = (left: number, right: number) => ({ left, right, top: 80, bottom: 104, box: cell, wide: { left: panel.left, right: panel.right } })
const o = { vw: 1440, vh: 900 }

describe('右栏网页里的弹层', () => {
  it('网页那一格放得下：左边对齐触发点，但不压到标签条上（至少在格子左边 8 以外）', () => {
    expect(popPlace(300, 400, at(1068, 1180), o).left).toBe(1108)
    expect(popPlace(300, 400, at(1110, 1200), o).left).toBe(1110)
  })
  it('右对齐的放得下：右边对齐触发点', () => {
    expect(popPlace(300, 400, at(1300, 1420), { ...o, align: 'end' }).left).toBe(1120)
  })
  it('格子放不下（标签条固定展开、格子只剩 200）：退到整个右栏，不跑出右栏', () => {
    const narrow = { ...at(1068, 1180), box: { ...panel, left: 1240 } }
    const p = popPlace(330, 400, narrow, o)
    expect(p.left).toBeGreaterThanOrEqual(1068)
    expect(p.left + 330).toBeLessThanOrEqual(1432)
  })
  it('没有 wide（不在网页里）照旧：那一栏放不下用窗口', () => {
    const p = popPlace(330, 400, { left: 1068, right: 1180, top: 80, bottom: 104, box: { ...panel, left: 1240 } }, o)
    expect(p.left).toBe(1068)
  })
})
