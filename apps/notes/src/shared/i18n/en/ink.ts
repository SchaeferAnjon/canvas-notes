/** 英文表：白板笔迹（iPad 写的，Mac 上看、选、挪、改色、删；renderer/doc-board/ink-layer.tsx） */
import { count, type Table } from '../core'

const strokes = (n: unknown) => count(n, 'stroke')

export const INK: Table = {
  '已选 {n} 笔': (p) => `${strokes(p.n)} selected`,
  选中的笔迹: 'Selected ink',
  改这几笔的颜色: 'Change the color of these strokes',
  '删除所选笔迹': 'Delete these strokes',
  笔迹颜色: 'Ink color',
  墨水: 'Ink',
  荧光笔: 'Highlighter',
  '已更改 {n} 笔的颜色': (p) => `Changed the color of ${strokes(p.n)}`,
  '已删除 {n} 笔': (p) => `Deleted ${strokes(p.n)}`,
  笔迹没写进去: 'Ink not saved',
  '已选 {n} 笔 · {m} 张卡': (p) => `${strokes(p.n)} · ${count(p.m, 'card')} selected`,
  '删除所选笔迹和卡片': 'Delete these strokes and cards',
  黑: 'Black',
  蓝: 'Blue',
  黄: 'Yellow',
  浅绿: 'Light green',
  // 手写转成文字（task-276m4）
  转成文字: 'Convert to Text',
  所选笔迹转成一张文字卡片: 'Convert the selected ink to a text card',
  手写转成文字: 'Convert Handwriting to Text',
  显示笔迹: 'Show Handwriting',
  '来自手写 · 显示笔迹': 'From handwriting · Show Handwriting',
  未识别到文字: 'No text recognized',
  白板上还没转过的手写各转成一张文字卡片: 'Convert each unconverted block of handwriting on the board to a text card',
  '白板上的手写识别成文字卡片；可选本机的看图模型，均不可用时使用 macOS 自带的文字识别': 'Recognize handwriting on boards as text cards; a local vision model can be chosen, and macOS text recognition is used when none is available',
}
