// 库规则（task-yt3kj）：库里 .claude/rules/canvas-notes.md；没被改过的旧版升级时换新，改过的不动
import { describe, expect, it } from 'vitest'
import { VAULT_RULES_PATH, VAULT_RULES_VERSION, vaultRulesFile, vaultRulesStale, vaultRulesState, vaultRulesText } from '../src/shared/vault-rules'
import { AI_BLOCK_RULE, TODO_REMIND_RULE } from '../src/shared/prompts'
import { CITE_RULE } from '../src/shared/cite-rule'

describe('库规则', () => {
  it('在 .claude/rules 里，写法和系统提示用同一份原文', () => {
    expect(VAULT_RULES_PATH).toBe('.claude/rules/canvas-notes.md')
    const f = vaultRulesFile()
    expect(f).toContain(AI_BLOCK_RULE)
    expect(f).toContain(TODO_REMIND_RULE)
    expect(f).toContain(CITE_RULE.split('\n')[0])
    expect(f).toContain('库里的提交由画布笔记做')
    expect(f).toContain('删除、整篇替换有手写或图片的笔记之前先问用户')
    // 开头一句说清先后：格式和安全照这份，说话方式和工作流照用户自己的
    expect(vaultRulesText(f).split('\n')[1]).toContain('怎么说话、怎么安排工作，照用户自己的说明')
  })
  it('状态：没有、就是这一版、没改过的旧版、用户改过', () => {
    const f = vaultRulesFile()
    expect(vaultRulesState(null)).toBe('missing')
    expect(vaultRulesState(f)).toBe('current')
    expect(vaultRulesState(f + '我加的一行\n')).toBe('modified')
    // 没改过的旧版：头一行版本小、指纹对得上正文
    const body = vaultRulesText(f)
    const old = f.replace(`v${VAULT_RULES_VERSION} ·`, `v${VAULT_RULES_VERSION - 1} ·`)
    expect(vaultRulesState(old)).toBe(VAULT_RULES_VERSION > 1 ? 'old' : 'old')
    expect(vaultRulesStale(old)).toBe(true)
    expect(vaultRulesStale(f)).toBe(false)
    expect(body.startsWith('# 画布笔记 · 库规则')).toBe(true)
  })
})
