import { describe, expect, it } from 'vitest'
import { outOf, placeTrCard, sanitizeTrTheme, trAskText, trCardWidth } from '../src/shared/tr-card'

// 译文小卡放哪（task-7g4l8）：选区正下方 6，下面放不下放上面，左右收在这一栏里
describe('译文小卡放在选区下面', () => {
  const view = { left: 0, top: 0, right: 800, bottom: 600 }
  const card = { w: 360, h: 120 }
  it('下面放得下：贴在选区下面 6，左边和选区对齐', () => {
    expect(placeTrCard({ left: 100, top: 100, right: 400, bottom: 140 }, card, view)).toEqual({ left: 100, top: 146, above: false })
  })
  it('下面放不下：放到选区上面 6', () => {
    expect(placeTrCard({ left: 100, top: 400, right: 400, bottom: 520 }, card, view)).toEqual({ left: 100, top: 400 - 6 - 120, above: true })
  })
  it('上下都放不下：放空得多的那边，收在这一栏里', () => {
    const r = placeTrCard({ left: 100, top: 60, right: 400, bottom: 560 }, card, view)
    expect(r.top).toBeGreaterThanOrEqual(8)
    expect(r.top + card.h).toBeLessThanOrEqual(600 - 8)
  })
  it('右边放不下：往左挪，离边 8', () => {
    expect(placeTrCard({ left: 700, top: 100, right: 780, bottom: 120 }, card, view).left).toBe(800 - 8 - 360)
  })
  it('窄的一栏：卡收到两边各留 8', () => {
    expect(trCardWidth({ left: 0, top: 0, right: 300, bottom: 600 })).toBe(284)
    expect(trCardWidth(view)).toBe(360)
  })
  it('选区滚出这一栏：先藏着', () => {
    expect(outOf({ left: 10, top: -80, right: 100, bottom: -40 }, view)).toBe(true)
    expect(outOf({ left: 10, top: 10, right: 100, bottom: 40 }, view)).toBe(false)
  })
})

describe('问 AI 的那句', () => {
  it('头一行是问的话（记进笔记时是小标题），下面带上译文；原文是引用那一块', () => expect(trAskText('特征值是…')).toBe('讲一讲这段\n\n译文：\n特征值是…'))
  it('没翻成（框的是图）：照旧让 AI 先翻再讲', () => expect(trAskText(null)).toBe('先把这块翻译成中文，再讲一讲'))
})

describe('网页里那张卡的主题', () => {
  it('只认那几个变量，跳出声明的字不要', () => {
    expect(sanitizeTrTheme({ tone: 'dark', vars: { pop: '#222', t1: 'red;}body{x', evil: '#000' } })).toEqual({ tone: 'dark', vars: { pop: '#222' } })
    expect(sanitizeTrTheme({ tone: 'x' })).toBeNull()
  })
})
