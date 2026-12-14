/**
 * AI 读白板（board_list 的 summarize）给的列位置和白板上画的一样（task-w9cyx）：一排的列让开钉在白板上的手写（@cn/format flowPastInk），
 * 配对笔记一排排到底、普通文档一排 6 列（boardRows）。白板上画出来的样子由 e2e/w9cyx-pdf-board.spec.ts 量：
 * 第一列在白板坐标 (0, 64)、列宽 400、列间距 22，被手写挡住的那一列画在手写右边再空 22。
 */
import { BOARD_COL_GAP, BOARD_COL_W, encodePoints, freeInkBoxes, type InkPoint } from '@cn/format'
import { describe, expect, it } from 'vitest'
import { summarize } from '../src/main/agent/board-ops'

const ask = (n: number) => `### 给我讲解一下

![我框的|300](../../附件/第3讲%20线性映射/p1-${n}.png)

—— [第 1 页](第3讲%20线性映射.pdf#page=1&rect=0.1,0.${n}2,0.6,0.08)

> [!ai] AI 回答 · Claude Code · Opus 5.5 · [回到 AI 对话](canvas-notes://chat?key=read%3Ax&msg=${n}&th=x-p1-${n})
> 第 ${n} 问的讲解：列就是基向量去哪。
`
const NOTE = (n: number) => `---
类型: 笔记
来源: "[[第3讲 线性映射.pdf]]"
---
# 第3讲 线性映射 笔记

## 第 1 页 · Lecture 3 Linear Maps

${Array.from({ length: n }, (_, i) => ask(i + 1)).join('\n')}`
const PATH = '课程/线代/第3讲 线性映射 笔记.md'

/** 一组手写：组原点 (x, y)，一笔从 (0,0) 横着写到 (w, h) */
const inkAt = (x: number, y: number, w: number, h: number) => {
  const pts: InkPoint[] = Array.from({ length: 5 }, (_, i) => ({ x: (w * i) / 4, y: (h * i) / 4, w: 4, f: 0.5, t: i / 100, az: 0, al: Math.PI / 2, h: 4, o: 1 }))
  return `{"ink":1}\n{"g":"hand0001","x":${x},"y":${y}}\n{"id":"hw000001","g":"hand0001","pen":"pen","c":"#1d2421","p":"${encodePoints(pts)}"}\n`
}

const STEP = BOARD_COL_W + BOARD_COL_GAP

describe('board_list 给 AI 的列位置和白板上画的一样', () => {
  it('配对笔记一问一列，一排排到底：第一列 (0, 64)，往右一列 422', () => {
    const s = summarize(NOTE(3), { path: PATH })
    expect(s.columns.map((c) => [c.x, c.y])).toEqual([
      [0, 64],
      [STEP, 64],
      [2 * STEP, 64],
    ])
  })

  it('有手写挡着第三列本该在的地方：AI 拿到的第三列在手写右边再空 22，前两列不动（和白板上画的一样）', () => {
    const ink = inkAt(2 * STEP + 40, 120, 300, 160)
    const hand = freeInkBoxes(ink)[0]!
    const s = summarize(NOTE(3), { path: PATH, ink })
    expect(s.columns.slice(0, 2).map((c) => c.x)).toEqual([0, STEP])
    expect(s.columns[2]!.x).toBe(hand.x + hand.w + BOARD_COL_GAP)
    expect(s.columns[2]!.y).toBe(64)
    // 不给笔迹（旧的调用）照旧
    expect(summarize(NOTE(3), { path: PATH }).columns[2]!.x).toBe(2 * STEP)
  })

  it('手写在最后一列右边、远处：列都不动', () => {
    const s = summarize(NOTE(2), { path: PATH, ink: inkAt(3 * STEP + 200, 100, 200, 100) })
    expect(s.columns.map((c) => c.x)).toEqual([0, STEP])
  })

  it('挂在卡上的手写跟着卡走，不挡列', () => {
    const ink = `{"ink":1}\n{"g":"card0001","on":"a1","x":10,"y":10}\n{"id":"hw000001","g":"card0001","pen":"pen","c":"#1d2421","p":"${encodePoints([{ x: 0, y: 0, w: 4, f: 0.5, t: 0, az: 0, al: Math.PI / 2, h: 4, o: 1 }, { x: 2 * STEP + 100, y: 100, w: 4, f: 0.5, t: 0.1, az: 0, al: Math.PI / 2, h: 4, o: 1 }])}"}\n`
    expect(summarize(NOTE(3), { path: PATH, ink }).columns.map((c) => c.x)).toEqual([0, STEP, 2 * STEP])
  })

  it('普通文档一排 6 列，第 7 列起在下一排（只留列头），和白板上画的一样从左边起', () => {
    const doc = '# 计划\n\n' + Array.from({ length: 8 }, (_, i) => `## 第${i + 1}节\n\n一段字 ${i + 1}\n`).join('\n')
    const s = summarize(doc, { path: '写作/计划.md' })
    expect(s.columns.slice(0, 6).map((c) => [c.x, c.y])).toEqual(Array.from({ length: 6 }, (_, i) => [i * STEP, 64]))
    expect(s.columns[6]!.x).toBe(0)
    expect(s.columns[7]!.x).toBe(STEP)
    expect(s.columns[6]!.y).toBeGreaterThan(64)
    expect(s.columns[7]!.y).toBe(s.columns[6]!.y)
  })
})
