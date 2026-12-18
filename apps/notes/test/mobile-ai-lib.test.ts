// 手机交给 Mac 跑的整个库的命令（mobile-ai/lib.ts，iPad 补齐清单 41，task-y4jsc）：认哪几条、要改文件的先点头、点了才写、提交号给手机
import { describe, expect, test } from 'vitest'
import { isLibCmd, LIB_CMDS, type LibDeps, runLib } from '../src/main/mobile-ai/lib'
import { checkAsk, type MobileAsk } from '../src/main/mobile-ai/prompt'
import type { AskIO } from '../src/main/mobile-ai/server'
import type { AiChange, DreamReport } from '../src/shared/api'

function deps(over: Partial<LibDeps> = {}): LibDeps & { applied: AiChange[]; prompts: string[] } {
  const applied: AiChange[] = []
  const prompts: string[] = []
  return {
    applied,
    prompts,
    notes: async () => ['收件箱/冰岛签证.md', '收件箱/线代作业.md', '课程/线代/第3讲.md', '生活/冰岛旅游.md'],
    read: async (p) => `# ${p}\n\n正文\n`,
    ask: async (prompt) => {
      prompts.push(prompt)
      if (prompt.startsWith('命令：归类和改名'))
        return '```json\n' + JSON.stringify([
          { path: '收件箱/冰岛签证.md', folder: '生活', name: null, why: '旅行', say: '和《冰岛旅游》同类' },
          { path: '收件箱/线代作业.md', folder: null, name: null, why: '看不出是哪门课' },
        ]) + '\n```'
      if (prompt.startsWith('命令：写这周的周记')) return '## 做了什么\n\n- 读完第 3 讲'
      if (prompt.startsWith('命令：写成文章')) return '# 冰岛行程\n\n先办签证。'
      return ''
    },
    roles: async () => [],
    apply: async (c) => (applied.push(c), { hash: 'abc1234', date: '', subject: c.message, files: (c.writes ?? []).map((w) => ({ path: w.path, kind: '新' })) }) as never,
    dream: async () => ({ branch: 'dream/12-18', base: 'main', baseCommit: '', started: 0, finished: 0, trigger: 'manual', items: [], notes: [], closed: false }) as unknown as DreamReport,
    duplicates: async () => [{ a: '生活/冰岛旅游.md', b: '写作/去冰岛之前.md', score: 0.82, why: '都讲几月去' }] as never,
    week: async () => ({ week: '2026-W51', from: '2026-12-14', to: '2026-12-20', notes: [{ path: 'a.md', title: 'a', excerpt: 'x' }], books: [], had: null }),
    ...over,
  }
}

function io(answer: boolean) {
  const steps: { id: string; label: string; status: string; detail?: string }[] = []
  const asked: { id: string; label: string; yes: string }[] = []
  const changed: { commit: string | null; files: { path: string; kind: string }[]; failed?: string }[] = []
  const o: AskIO = {
    device: { id: 'd', name: 'iPad', kind: 'iPad' } as never,
    mode: 'read',
    inbox: null,
    step: (s) => void steps.push(s as never),
    agents: () => {},
    changed: (c) => void changed.push(c),
    confirm: async (s) => (asked.push(s), answer),
  }
  return { o, steps, asked, changed }
}

const run = async (name: string, d: LibDeps, ok = true, extra: Partial<MobileAsk> = {}) => {
  const x = io(ok)
  let text = ''
  const r = await runLib({ kind: 'lib', text: name, ...extra }, (s) => void (text += s), new AbortController().signal, x.o, d)
  return { ...x, text, r }
}

describe('整个库的命令交给 Mac 跑', () => {
  test('只认这五条；旧的 kind 照旧，lib 的名字不对回 400', () => {
    expect([...LIB_CMDS]).toEqual(['整理收件箱', '写这周的周记', '写成文章', '找重复', '现在梦游'])
    expect(isLibCmd('整理收件箱')).toBe(true)
    expect(checkAsk({ kind: 'lib', text: '整理收件箱' })).toEqual({ kind: 'lib', text: '整理收件箱' })
    expect(() => checkAsk({ kind: 'lib', text: 'rm -rf' })).toThrow()
    expect(() => checkAsk({ kind: 'lib', text: '' })).toThrow()
  })

  test('整理收件箱：先列去处、等手机点「同意，移过去」，点了才移、一次提交，提交号给手机', async () => {
    const d = deps()
    const r = await run('整理收件箱', d)
    expect(r.text).toContain('将 1 条移到以下位置，1 条拿不准留在收件箱：')
    expect(r.text).toContain('《冰岛签证》→ 生活')
    expect(r.asked).toEqual([{ id: 'move', label: '等你点头：移动 1 条', yes: '同意，移过去' }])
    expect(d.applied).toEqual([{ message: '/整理收件箱 · 1 条', moves: [{ from: '收件箱/冰岛签证.md', toFolder: '生活' }] }])
    expect(r.changed).toEqual([{ commit: 'abc1234', files: [{ path: '生活/冰岛签证.md', kind: '移动' }] }])
    expect(r.r.commit).toBe('abc1234')
    expect(r.text).toContain('已移动 1 条')
  })

  test('整理收件箱：手机点「不要」就不动库', async () => {
    const d = deps()
    const r = await run('整理收件箱', d, false)
    expect(d.applied).toEqual([])
    expect(r.changed).toEqual([])
    expect(r.steps.at(-1)).toMatchObject({ id: 'move', status: 'err', detail: '没点头' })
    expect(r.r).toEqual({})
  })

  test('整理收件箱：收件箱空的不问 AI', async () => {
    const d = deps({ notes: async () => ['生活/a.md'] })
    const r = await run('整理收件箱', d)
    expect(r.text).toBe('收件箱是空的，没有要整理的。')
    expect(d.prompts).toEqual([])
  })

  test('写这周的周记：先给看，点「收下」才新建', async () => {
    const d = deps()
    const r = await run('写这周的周记', d)
    expect(r.asked[0]).toMatchObject({ yes: '收下' })
    expect(d.applied[0]).toMatchObject({ message: '/写这周的周记 · 2026-W51', writes: [{ create: true }] })
    expect(d.applied[0].writes![0].text).toContain('读完第 3 讲')
    const no = deps()
    await run('写这周的周记', no, false)
    expect(no.applied).toEqual([])
  })

  test('写成文章：照 Mac 直接新建草稿；没写成标题的不建；没开笔记的说清楚', async () => {
    const d = deps()
    const r = await run('写成文章', d, true, { source: { kind: 'note', title: '冰岛', path: '白板/冰岛.md' } })
    expect(r.asked).toEqual([])
    expect(d.applied[0]).toMatchObject({ message: '/写成文章 · 冰岛', writes: [{ create: true }] })
    expect(r.changed[0].commit).toBe('abc1234')
    const bad = deps({ ask: async () => '没有标题的一段' })
    await expect(run('写成文章', bad, true, { source: { kind: 'note', title: '冰岛', path: '白板/冰岛.md' } })).rejects.toThrow('AI 本次未写成文章，未新建任何文件。')
    expect(bad.applied).toEqual([])
    await expect(run('写成文章', deps())).rejects.toThrow('先打开一块白板或一篇笔记')
  })

  test('找重复只列出来；现在梦游照 Mac 的梦游摘要；都不写文件', async () => {
    const d = deps()
    const dup = await run('找重复', d)
    expect(dup.text).toContain('找到 1 对可能重复的内容，相似度高的在前：')
    expect(dup.text).toContain('[[冰岛旅游]] · [[去冰岛之前]] · 82%')
    const dream = await run('现在梦游', d)
    expect(dream.text.length).toBeGreaterThan(0)
    expect(d.applied).toEqual([])
  })
})
