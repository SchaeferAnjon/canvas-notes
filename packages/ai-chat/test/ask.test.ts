// 回答停在哪一步等用户（task-hamet）：画布笔记、画布今日右栏照它画选项和「拒绝 · 允许」
import { describe, expect, it } from 'vitest'
import { askOf, type AskStep } from '../src/ask'

const step = (s: Partial<AskStep>): AskStep => ({ status: 'ok', ...s })

describe('askOf', () => {
  it('没有步骤、没有要问的：null', () => {
    expect(askOf(undefined)).toBeNull()
    expect(askOf([])).toBeNull()
    expect(askOf([step({}), step({ status: 'err' })])).toBeNull()
  })
  it('问了几次取最后一次；后面又做了别的步骤也算', () => {
    const q = step({ status: 'ask', risk: 'question', choices: [{ question: '课件做几格？', options: ['6 格', '9 格'] }] })
    expect(askOf([step({ status: 'ask', risk: 'tool' }), q, step({})])).toBe(q)
  })
  it('旧对话里没记 risk 的那一步：不画按钮', () => {
    expect(askOf([step({ status: 'ask' })])).toBeNull()
  })
})
