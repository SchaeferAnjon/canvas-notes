// 旧「#### 旁支：…」改成新写法（task-f4tbd）的样本：0.5.21 以前读 PDF 时记下的样子
import { renderAsk } from '@cn/format'

export const NOTE = '线代笔记.md'
const KEY = 'read:课程/线代/第3讲.pdf'
const TH = '第3讲-p2-1'
const BY = 'Claude Code · Opus 5.5'
const ask = (msg: number, q: string, a: string, side?: { quote: string; parent?: string }) => renderAsk({ key: KEY, msg, th: TH, q, a, by: BY, ...(side ? { side } : {}) }, NOTE).trimEnd()

/** 0.5.21 以前读 PDF 时记下的样子：第一问后面跟着 3 节「#### 旁支」（第二节是接着问的） */
export const OLD = [
  '# 线代笔记',
  '',
  '## 第 2 页 · 3.2 Definition',
  '',
  ask(10, '给我讲解一下', '点积的几何意义是长度乘长度乘夹角余弦，所以两者垂直时为 0。\n\n第二段：矩阵的列就是基向量变换后去的地方。'),
  '',
  ask(11, '为什么垂直时是 0', '因为夹角是 90 度，余弦为 0。', { quote: '所以两者垂直时为 0', parent: '给我讲解一下' }),
  '',
  ask(13, '那平行呢', '平行时余弦是 1 或 -1。', { quote: '' }),
  '',
  ask(15, '基向量是什么', '就是坐标轴方向上长度为 1 的那两个向量。', { quote: '矩阵的列就是基向量变换后去的地方', parent: '给我讲解一下' }),
  '',
  ask(20, '为什么两条规则就够了', '因为线性组合由它俩决定。'),
  '',
  '我自己补的一句。',
  '',
].join('\n')
