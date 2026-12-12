/**
 * 测试用的假 AI（CN_AI_FAKE=1）：照字幕写一篇合规范的笔记（三段：开头、中间、最后，一段一句、术语照字幕里出现的英文原词），
 * 名字是 Softmax 的那一集故意写一句 AI 腔，重写也不改，核对两次都不过，留成「待核对」（设计页演示里也是这一集）。
 * 第二层核对（另一个模型）一律说对。Notebook、阅读同样照小节写。不联网、不碰真 AI。
 */
import type { Cue } from '../../../shared/video'
import { fmtTime } from '../../../shared/video'

// ui-text-keep-start：假 AI 写的笔记（库语言，测试里比）
const ZH: Record<string, string> = {
  'activation function': '激活函数',
  'linear regression': '线性回归',
  'logistic regression': '逻辑回归',
  'hidden layer': '隐藏层',
  'neural network': '神经网络',
  softmax: 'softmax',
  relu: '修正线性单元',
  sigmoid: 'sigmoid',
  loss: '损失',
  matrix: '矩阵',
  vector: '向量',
}

const termsIn = (text: string) => {
  const low = text.toLowerCase()
  return Object.keys(ZH)
    .filter((k) => low.includes(k))
    .map((k) => `${k === 'relu' ? 'ReLU' : k}（${ZH[k]}）`)
}

/** 一篇视频笔记（规范第 3 节的格式） */
export function fakeVideoNote(title: string, cues: Cue[]): string {
  const n = Math.min(3, cues.length)
  const at = [0, Math.floor(cues.length / 2), cues.length - 1].slice(0, n)
  const bad = title === 'Softmax'
  const segs = [...new Set(at)].map((i, k) => {
    const c = cues[i]!
    const words = cues
      .slice(i, at[k + 1] ?? cues.length)
      .map((x) => x.text)
      .join(' ')
    const terms = termsIn(words)
    const math = /\b(equals|times|plus)\b/i.test(words) ? ['$a = g(z)$'] : []
    const say = `${bad && k === 0 ? '值得注意的是，' : ''}老师讲：${c.text.slice(0, 48)}`
    return `  - [${fmtTime(c.start)}] ${c.text.split(/[.,;]/)[0]!.slice(0, 30)}\n    ${say}\n${[...terms, ...math].map((x) => `    - ${x}`).join('\n')}`
  })
  return `这一集讲：${title} 这一集的内容。\n\n- ${title}\n${segs.join('\n')}\n`
}

/** 第二层核对：一律说对 */
export const fakeJudge = (segs: number) => JSON.stringify(Array.from({ length: segs }, (_, i) => ({ n: i + 1, ok: true })))

/** 阅读、Notebook：每节一句、代码留前两行 */
export function fakeDocNote(title: string, sections: { title: string; text: string; code?: string }[]): string {
  return JSON.stringify({
    summary: `${title} 的内容。`,
    sections: sections.map((s, i) => ({ n: i + 1, say: `这一节讲 ${s.title}。`, terms: termsIn(`${s.title} ${s.text}`), lines: s.code ? [1, Math.min(2, s.code.split('\n').length)] : null })),
  })
}
// ui-text-keep-end
