/**
 * task-nxz77 用的库：一篇带视频卡、时刻截图、普通图片（深一层目录的相对路径）、公式、表格、双链、提示块的笔记，
 * 照用户那篇《SVM 问答》的位置和写法（图片是 ../../../../附件/… 相对路径），再加三个弹预览的地方：
 * 另一篇笔记里的双链（⌘ 悬停）、白板卡里的双链、AI 回答里的链接（CN_FAKE_SCRIPT 让假 AI 回一句带链接的话）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const SVM_PATH = '项目/study project 2/学习笔记/SVM/SVM 问答.md'
const BV = 'BV16T4y1y7qj'
const TITLE = '【数之道】支持向量机SVM是什么，八分钟直觉理解其本质'
const ATT = `../../../../附件/视频/bilibili-${BV}`

export const SVM_MD = [
  '# SVM 问答',
  '',
  `<!-- video video=bilibili:${BV} -->`,
  `![${TITLE}](${ATT}/cover.jpg)`,
  `[${TITLE}](https://www.bilibili.com/video/${BV})`,
  '数之道 · 08:12',
  '',
  '## 间隔是什么',
  '',
  `<!-- moment video=bilibili:${BV} t=159 -->`,
  `![02:38](${ATT}/02-38.jpg)`,
  `[▶ 02:39 · ${TITLE}](https://www.bilibili.com/video/${BV}?t=159)`,
  '> 02:35 分界线可以有很多条',
  '> **02:39 离分界线最近的那几个点叫支持向量**',
  '> 02:44 间隔就是它们到分界线的距离',
  '',
  '> [!tip] 先记住',
  '> SVM 找的是间隔最大的那条分界线，只看支持向量，别的点挪一挪不影响结果。',
  '',
  '**下一步：**读核技巧。',
  '',
  '分界线写成 $w^\\top x + b = 0$，间隔是 $\\frac{2}{\\|w\\|}$，所以：',
  '',
  '$$\\min_{w,b} \\frac{1}{2}\\|w\\|^2 \\quad \\text{s.t.}\\ y_i(w^\\top x_i + b) \\ge 1$$',
  '',
  '## 核函数',
  '',
  '| 核 | 写法 | 什么时候用 |',
  '| --- | --- | --- |',
  '| 线性 | $x^\\top y$ | 特征多、样本少 |',
  '| RBF | $\\exp(-\\gamma\\|x-y\\|^2)$ | 不知道用什么时先试它 |',
  '',
  '![间隔示意](图/间隔示意.jpg)',
  '',
  '相关：[[核技巧]]，和 [逻辑回归](../逻辑回归.md) 比一比。',
  '',
  '[[SVM 白板]]',
  '',
].join('\n')

/** 独占一行的 [[SVM 白板]]：打开时画成白板卡（board-link.ts），预览里一样 */
export const SVM_BOARD_MD = ['---', 'type: board', 'color: #4A7FA7', '---', '', '<!-- card id=b1 x=120 y=110 w=240 -->', '间隔最大化', '', '<!-- card id=b2 x=420 y=110 w=240 -->', '核技巧', ''].join('\n')

export const KERNEL_MD = '# 核技巧\n\n把数据映射到高维再找分界线，不用真的算出高维坐标，只算内积。\n'
export const LOGREG_MD = '# 逻辑回归\n\n输出的是概率，用交叉熵训练。和 SVM 比：逻辑回归每个点都算数，SVM 只看支持向量。\n'
export const INDEX_MD = ['# 机器学习目录', '', '这周要复习的：[[SVM 问答]]', '', '下周：[[核技巧]]', ''].join('\n')
export const BOARD_MD = ['# 复习白板', '', '## 这周', '', '<!-- card id=s1 -->', '**SVM**', '先看 [[SVM 问答]] 里的时刻截图。', '', '## 下周', '', '<!-- card id=s2 -->', '核技巧', ''].join('\n')

/** AI 回答里带这篇的链接（假 AI 照 CN_FAKE_SCRIPT 说） */
export const ASK = '复习 SVM 看哪篇'
export const SCRIPT = [{ say: ASK, steps: [{ say: '看《[[SVM 问答]]》，视频卡和时刻截图都在里面。' }] }]

export function svmFiles(): Record<string, string | Uint8Array> {
  const fx = (f: string) => readFileSync(join(__dirname, f))
  return {
    [SVM_PATH]: SVM_MD,
    '项目/study project 2/学习笔记/SVM/SVM 白板.md': SVM_BOARD_MD,
    '项目/study project 2/学习笔记/SVM/图/间隔示意.jpg': fx('handwritten-map.jpg'),
    '项目/study project 2/学习笔记/核技巧.md': KERNEL_MD,
    '项目/study project 2/学习笔记/逻辑回归.md': LOGREG_MD,
    [`附件/视频/bilibili-${BV}/cover.jpg`]: fx('mc-frame.jpg'),
    [`附件/视频/bilibili-${BV}/02-38.jpg`]: fx('mc-frame.jpg'),
    '收件箱/机器学习目录.md': INDEX_MD,
    '收件箱/复习白板.md': BOARD_MD,
    '收件箱/随手.md': '# 随手\n\n问问 AI。\n',
  }
}
