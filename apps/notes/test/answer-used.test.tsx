// @vitest-environment jsdom
// 回答头只显示用户自己的指令和记忆（task-5qtcl，2026-12-13 用户同意）：主进程拼一问时出的单子（personalHead）交给 @cn/ai-chat 的 AnswerHead 真画一遍、真点开。
// 三种情况：只用了内置（没有按钮）；1 条自定义指令 + 1 条记忆（「指令 1 · 记忆 1」，点开只有这两行）；改过的内置提示词（列出来，带「已修改」）。
// 另守着以前存下的回答：0.5.25 以前的单子里有没改过的「讲解的写法」「出图」，界面过一遍 ownUsed 以后同样不出按钮。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AnswerUsed } from '@cn/ai-chat/host'
import { AnswerHead } from '@cn/ai-chat/used'
import { bindPersonal, personalHead } from '../src/main/personal'
import { CUSTOM_PATH, MEMORY_PATH, ownUsed } from '../src/shared/personal'
import { promptDef, promptPath } from '../src/shared/prompts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root = ''
let host: HTMLDivElement
let r: Root
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}

beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'cn-answer-used-'))
  root = join(base, 'vault')
  mkdirSync(root)
  mkdirSync(join(base, 'user'))
  bindPersonal({ root: () => root, win: () => null, oldCustom: () => '', userData: join(base, 'user') })
  host = document.createElement('div')
  document.body.append(host)
  r = createRoot(host)
})
afterEach(() => {
  act(() => r.unmount())
  host.remove()
  rmSync(dirname(root), { recursive: true, force: true })
})

const draw = (used: AnswerUsed) => act(() => r.render(<AnswerHead by="Claude Code · Opus 5.5 · High" used={used} />))
const chip = () => host.querySelector<HTMLButtonElement>('[data-testid="ai-used"]')
const openPop = () => {
  act(() => chip()!.click())
  return host.querySelector('[data-testid="ai-used-pop"]')!
}
const rowTitles = () => [...host.querySelectorAll('[data-testid="ai-used-row"] b')].map((b) => b.textContent)

describe('回答头只显示用户自己的', () => {
  it('只用了内置（讲解的写法、出图、格式规则默认每次都带）：单子是空的，回答头只有谁答的，没有按钮', () => {
    for (const f of ['chat', 'pdf'] as const) expect(personalHead(f, null).used).toEqual({ rules: 0, memories: 0, rows: [] })
    draw(personalHead('chat', null).used)
    expect(host.textContent).toBe('Claude Code · Opus 5.5 · High')
    expect(chip()).toBeNull()
  })

  it('1 条自定义指令 + 1 条记忆：「指令 1 · 记忆 1」，点开只有这两行，底下只有「在设置中打开」', () => {
    put(CUSTOM_PATH, '用中文回答，先说结论。\n')
    put(MEMORY_PATH, '- 考试是 1月15日 <!-- 2026-12-01 · 对话《首页》 -->\n')
    const used = personalHead('chat', null).used
    expect(used.rules).toBe(1)
    expect(used.memories).toBe(1)
    draw(used)
    expect(chip()!.textContent).toBe('指令 1 · 记忆 1')
    const pop = openPop()
    expect(rowTitles()).toEqual(['自定义指令', '记忆 · 1 条'])
    expect(pop.textContent).toContain('用中文回答，先说结论。')
    expect(pop.textContent).toContain('考试是 1月15日')
    expect(pop.textContent).not.toContain('讲解的写法')
    expect(pop.textContent).not.toContain('出图')
    expect(pop.textContent).not.toContain('格式规则')
    expect(pop.querySelector('.used-foot')!.textContent).toBe('在设置中打开')
  })

  it('改过的内置提示词（个性化页「已修改」的那种）：算用户自己的，列出来带「已修改」；没改过的出图不列', () => {
    put(promptPath(promptDef('explain')!), '【讲解的写法】\n- 比方用打篮球。')
    const used = personalHead('chat', null).used
    draw(used)
    expect(chip()!.textContent).toBe('指令 1')
    openPop()
    expect(rowTitles()).toEqual(['讲解的写法已修改'])
    expect(host.querySelector('.used-tag')!.textContent).toBe('已修改')
  })

  it('改了又改回和默认一字不差：不算改过，不列', () => {
    put(promptPath(promptDef('explain')!), promptDef('explain')!.text)
    expect(personalHead('chat', null).used.rules).toBe(0)
  })

  it('0.5.25 以前存下的单子（没改过的讲解的写法、出图都在里面，还有 formats）：过一遍 ownUsed 只剩自己的', () => {
    const old = {
      rules: 2,
      memories: 0,
      formats: 6,
      rows: [
        { kind: 'prompt' as const, key: 'prompt:explain', name: '讲解的写法', mod: false, lines: ['讲一个概念'] },
        { kind: 'prompt' as const, key: 'prompt:fig', name: '出图', mod: false, lines: ['讲几何关系'] },
      ],
    }
    expect(ownUsed(old.rows)).toEqual({ rules: 0, memories: 0, rows: [] })
    draw(ownUsed(old.rows))
    expect(chip()).toBeNull()
    const mixed = [...old.rows, { kind: 'custom' as const, key: 'custom', lines: ['先说结论'] }, { kind: 'memory' as const, key: 'memory', count: 12, lines: ['a', 'b', 'c'] }]
    expect(ownUsed(mixed)).toMatchObject({ rules: 1, memories: 12 })
  })
})
