import { afterEach, describe, expect, it } from 'vitest'
import { skewClock } from '../src/shared/test-clock'

// 测试模式的钟（CN_E2E_NOW，task-d5lwr）：换了以后取「现在」的写法都跟着走，带参数的照原样；测完换回真钟
const Real = Date
afterEach(() => {
  globalThis.Date = Real
  Object.defineProperty(Real.prototype, 'constructor', { value: Real, writable: true, configurable: true })
})

describe('skewClock', () => {
  it('Date.now()、new Date()、Date() 都从给定的那一刻起走', () => {
    const at = new Real(2026, 11, 11, 12, 0, 0).getTime()
    skewClock(at - Real.now())
    expect(Math.abs(Date.now() - at)).toBeLessThan(1000)
    expect(Math.abs(new Date().getTime() - at)).toBeLessThan(1000)
    expect(new Date().getDate()).toBe(11)
    expect(Date()).toMatch(/Dec 11 2026 12:00/)
  })

  it('带参数的 new Date、Date.parse、Date.UTC 照原样；instanceof 和 constructor 照样认', () => {
    skewClock(-30 * 86400_000)
    expect(new Date(2024, 0, 2).getFullYear()).toBe(2024)
    expect(new Date('2024-01-02T03:04:05Z').toISOString()).toBe('2024-01-02T03:04:05.000Z')
    expect(Date.parse('2024-01-02T00:00:00Z')).toBe(Real.parse('2024-01-02T00:00:00Z'))
    expect(Date.UTC(2024, 0, 2)).toBe(Real.UTC(2024, 0, 2))
    const d = new Date()
    expect(d instanceof Date).toBe(true)
    expect(d instanceof Real).toBe(true)
    expect(d.constructor).toBe(Date)
    expect(Object.prototype.toString.call(d)).toBe('[object Date]')
    expect(Date.name).toBe('Date')
  })

  it('照常往前走，不是停住的钟', async () => {
    skewClock(86400_000)
    const a = Date.now()
    await new Promise((r) => setTimeout(r, 20))
    expect(Date.now() - a).toBeGreaterThanOrEqual(15)
  })
})
