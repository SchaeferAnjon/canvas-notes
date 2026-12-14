import { describe, expect, it } from 'vitest'
import { pillWidth, placeMarks, type TextRow } from '../src/renderer/reading/PdfMarks'
import type { ReadingThread } from '../src/shared/reading'

const th = (id: string, y: number, h = 0.05): ReadingThread => ({ id, page: 1, rect: [0.1, y, 0.5, h], createdAt: 0 })
const whole = (id: string): ReadingThread => ({ id, page: 1, createdAt: 0 })
const one = () => '1'
/** 一页 612 × 792，正文到右边 rightPt 为止，每行 12 高 */
const body = (rightPt: number, W = 612, H = 792): TextRow[] => Array.from({ length: 60 }, (_, i) => ({ t: (40 + i * 12) / H, b: (50 + i * 12) / H, r: rightPt / W }))

describe('读 PDF 问过的小框放哪（task-xcm5z）', () => {
  it('和框的上沿齐（往上提 2），问整页的在页顶；靠纸右边 4、在纸里', () => {
    const ms = placeMarks([th('a', 0.5), whole('w')], 612, 792, body(558), one)
    expect(ms.map((m) => [m.key, Math.round(m.top), m.dot, m.out])).toEqual([
      ['w', 4, false, false],
      ['a', 394, false, false],
    ])
    expect(ms[1]!.left + ms[1]!.w).toBe(612 - 4)
    expect(ms[1]!.w).toBe(pillWidth('1', true))
  })

  it('超过 3 处：前 2 个照常，第 3 个位置是「+N」，收着其余的', () => {
    const ms = placeMarks([th('d', 0.7), th('a', 0.1), th('c', 0.5), th('b', 0.3), th('e', 0.9)], 612, 792, body(558), one)
    expect(ms.map((m) => [m.more, m.ts.map((t) => t.id).join('')])).toEqual([
      [false, 'a'],
      [false, 'b'],
      [true, 'cde'],
    ])
    expect(Math.round(ms[2]!.top)).toBe(Math.round(0.5 * 792 - 2))
    // 正好 3 处不合
    expect(placeMarks([th('a', 0.1), th('b', 0.3), th('c', 0.5)], 612, 792, body(558), one).some((m) => m.more)).toBe(false)
  })

  it('留白放不下整个小框就缩成小圆点，圆点也放不下挂到纸外右边', () => {
    // 右边距 54 点、100%：整个小框
    expect(placeMarks([th('a', 0.3)], 612, 792, body(558), one)[0]).toMatchObject({ dot: false, out: false })
    // 右边距 24 点、85%（纸 520 宽，留白 20.4）：小圆点
    expect(placeMarks([th('a', 0.3)], 520, 673, body(588 * 0.85, 520, 673), one)[0]).toMatchObject({ dot: true, out: false })
    // 右边距 24 点、50%（留白 12）：纸外
    const out = placeMarks([th('a', 0.3)], 306, 396, body(588 * 0.5, 306, 396), one)[0]!
    expect(out).toMatchObject({ dot: true, out: true })
    expect(out.left).toBeGreaterThanOrEqual(306)
  })

  it('只看小框那一段高度上的字：旁边那几行短，就放得下整个小框', () => {
    const W = 612
    const H = 792
    const rows = [...body(588), { t: 400 / 792, b: 410 / 792, r: 0.6 }].filter((r) => !(r.t * H > 370 && r.t * H < 430 && r.r > 0.9))
    expect(placeMarks([th('a', 0.5)], W, H, rows, one)[0]).toMatchObject({ dot: false, out: false })
  })

  it('挨着的往下让开，不叠在一起', () => {
    const ms = placeMarks([th('a', 0.3), th('b', 0.301), th('c', 0.302)], 612, 792, body(558), one)
    for (let i = 1; i < ms.length; i++) expect(ms[i]!.top).toBeGreaterThanOrEqual(ms[i - 1]!.top + ms[i - 1]!.h + 4)
  })

  it('纸里的小框和正文任何一段字都不相交（随机的页、边距、比例、问过的地方）', () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    for (let run = 0; run < 400; run++) {
      const scale = [0.5, 0.85, 1, 1.5, 2][run % 5]!
      const W = 612 * scale
      const H = 792 * scale
      const rows: TextRow[] = Array.from({ length: 50 }, () => {
        const t = rnd()
        return { t, b: Math.min(1, t + 0.015), r: 0.8 + rnd() * 0.2 }
      })
      const ts = Array.from({ length: 1 + Math.floor(rnd() * 6) }, (_, i) => (rnd() < 0.2 ? whole(`w${i}`) : th(`t${i}`, rnd() * 0.95, rnd() * 0.1)))
      for (const m of placeMarks(ts, W, H, rows, () => String(1 + Math.floor(rnd() * 12)))) {
        if (m.out) {
          expect(m.left).toBeGreaterThanOrEqual(W)
          continue
        }
        expect(m.left + m.w).toBeLessThanOrEqual(W)
        for (const r of rows) {
          const meets = r.b * H > m.top && r.t * H < m.top + m.h && r.r * W > m.left
          expect(meets).toBe(false)
        }
      }
    }
  })
})
