// 用技能和越用越好（task-1n6dq 第二期）：使用记录的读法、设置那一行的字、改进技能的提示词和读法、文件夹默认技能写在 .AI 指令.md 开头
// （打开再保存文件不变）、梦游「技能可以这样改」在真 git 库上跑一遍（假 AI）
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanUse, dayOf, fakeImprove, fakeSkillDream, folderSkillOf, improvePrompt, MACHINE_SUBJECT, parseImprove, parseSkillDream, skillDreamPrompt, type SkillUse, useLine, withFolderSkill, withFolderText } from '../src/shared/skill-use'
import { parseSkillMd, type Skill, skillMd, skillPath } from '../src/shared/skills'
import { handCommits, handEdits, skillDream } from '../src/main/dream-skill'

const base: Skill = {
  slug: 'lab-courseware',
  name: '实验课件',
  description: '把课程笔记做成实验课件。',
  version: 2,
  enabled: true,
  steps: ['拆成 3 到 6 步', '每步左边放代码、右边用大白话讲这几行在干什么', '最后一步给三层提示'],
  checks: ['每格代码都运行过'],
  rest: [],
  files: [],
  meta: { id: 'own-abc', where: ['doc', 'pdf'], write: 'beside', run: 'chat' },
  extra: [],
}

const DAY = 86400_000
const NOW = new Date(2026, 11, 15, 21, 30).getTime()
const use = (over: Partial<SkillUse> = {}): SkillUse => ({ id: 'u1', at: NOW - DAY, slug: base.slug, name: base.name, version: 2, where: '课程/线性回归.md', by: 'Claude Code · Opus 5.5', how: 'slash', out: [], ...over })

describe('使用记录', () => {
  it('界面交来的先查一遍：没名字抛错、怎么用上的只认三种、产出只留字符串', () => {
    expect(() => cleanUse({ slug: 'x' }, 'i', 1)).toThrow()
    const u = cleanUse({ slug: 'a', name: '甲', version: 3.7, how: 'weird', out: ['a.html', 3, ''], chat: { key: 'k', msg: 5 }, commit: 'abc', extra: 1 }, 'i', 9)
    expect(u).toEqual({ id: 'i', at: 9, slug: 'a', name: '甲', version: 3, where: null, by: '', how: 'slash', out: ['a.html'], commit: 'abc', chat: { key: 'k', msg: 5 } })
  })

  it('设置那一行：「使用 3 次 · 上次：昨天 · 改进过 1 次」；没用过不写', () => {
    expect(useLine([], NOW)).toBeNull()
    const list = [use({ at: NOW - 3 * DAY }), use({ at: NOW - DAY, feedback: { text: '太长', at: NOW, version: 3 } }), use({ at: NOW - 5 * DAY, feedback: { text: '丢掉了', at: NOW } })]
    expect(useLine(list, NOW)).toBe('使用 3 次 · 上次：昨天 · 改进过 1 次')
    expect(dayOf(NOW - 60_000, NOW, true)).toBe('今天 21:29')
    expect(dayOf(new Date(2026, 11, 10).getTime(), NOW)).toBe('12月10日')
  })

  it('软件自己的提交不算用户手改', () => {
    for (const s of ['AI：修改「x」', '梦游：归类', '技能：改进「实验课件」（v3）', 'Skill: edit', '样本']) expect(MACHINE_SUBJECT.test(s)).toBe(true)
    for (const s of ['更新 线性回归.html', '改了提示']) expect(MACHINE_SUBJECT.test(s)).toBe(false)
  })
})

describe('改进技能', () => {
  it('提示词带上用户说的那句、现在的 SKILL.md、模板，要 AI 只改技能', () => {
    const p = improvePrompt({ skill: base, feedback: '代码格子太长了', files: [{ path: 'templates/a.html', content: '<html>' }], answer: '做好了' })
    expect(p.startsWith('命令：改进技能')).toBe(true)
    expect(p).toContain('<feedback>\n代码格子太长了\n</feedback>')
    expect(p).toContain(skillMd(base))
    expect(p).toContain('<file path="templates/a.html">')
    expect(p).toContain('不动这次已经做好的东西')
  })

  it('假 AI 改第 2 步；读出来比原来多一版，依据对不上的去掉；没改、读不出来时说清楚', () => {
    const got = parseImprove(fakeImprove(improvePrompt({ skill: base, feedback: 'x', files: [] })), base)
    expect(got.next.version).toBe(3)
    expect(got.next.steps[1]).toBe('每步左边放代码、右边用大白话讲这几行在干什么；一格代码最多 8 行，多了拆成两格')
    expect(got.next.steps[0]).toBe(base.steps[0])
    expect(got.say).toContain('一格代码最多 8 行')
    expect(got.files).toEqual([])
    expect(() => parseImprove('不是 JSON', base)).toThrow('AI 没有给出改好的技能')
    expect(() => parseImprove('{坏的', base)).toThrow()
    expect(() => parseImprove(JSON.stringify({ steps: base.steps }), base)).toThrow('AI 没有改动这个技能')
    expect(() => parseImprove(JSON.stringify({ steps: [] }), base)).toThrow('没有步骤')
  })

  it('模板只收已有的、真改了的', () => {
    const files = [{ path: 'templates/a.html', content: 'old' }]
    const got = parseImprove(JSON.stringify({ steps: base.steps, files: [{ path: 'templates/a.html', content: 'new' }, { path: '../evil', content: 'x' }, { path: 'templates/b.html', content: 'y' }] }), base, files)
    expect(got.files).toEqual([{ path: 'templates/a.html', content: 'new' }])
  })
})

describe('文件夹默认技能（.AI 指令.md 开头）', () => {
  const body = '这门课用吴恩达的记号。\n\n- 公式用 LaTeX\n'
  it('读：开头的「技能:」，正文是开头下面那段；没有开头原样是正文', () => {
    expect(folderSkillOf(body)).toEqual({ skill: null, text: body })
    expect(folderSkillOf(`---\n技能: lab-courseware\n---\n${body}`)).toEqual({ skill: 'lab-courseware', text: body })
    expect(folderSkillOf(`---\nskill: "paper-cards"\n别的: 1\n---\n${body}`).skill).toBe('paper-cards')
  })

  it('打开再保存文件不变：只改正文时开头一字不动；只换技能时正文一字不动、别的键留着', () => {
    const raw = `---\n别的: 1\n技能: lab-courseware\n---\n${body}`
    expect(withFolderText(raw, folderSkillOf(raw).text)).toBe(raw)
    expect(withFolderSkill(raw, 'lab-courseware')).toBe(raw)
    expect(withFolderText(body, body)).toBe(body)
    const crlf = `---\r\n技能: lab-courseware\r\n---\r\n第一行\r\n第二行\r\n`
    expect(withFolderText(crlf, folderSkillOf(crlf).text)).toBe(crlf)
    expect(withFolderSkill(crlf, 'lab-courseware')).toBe(crlf)
  })

  it('设、换、拿掉：只剩开头那一行时整个开头去掉', () => {
    const set = withFolderSkill(body, 'lab-courseware')
    expect(set).toBe(`---\n技能: lab-courseware\n---\n${body}`)
    expect(withFolderSkill(set, 'paper-cards')).toBe(`---\n技能: paper-cards\n---\n${body}`)
    expect(withFolderSkill(set, null)).toBe(body)
    const other = `---\n别的: 1\n技能: lab-courseware\n---\n${body}`
    expect(withFolderSkill(other, null)).toBe(`---\n别的: 1\n---\n${body}`)
    expect(withFolderSkill('', 'lab-courseware')).toBe('---\n技能: lab-courseware\n---\n')
    expect(withFolderSkill('---\n技能: lab-courseware\n---\n', null)).toBe('')
    expect(withFolderText(set, '新的正文\n')).toBe('---\n技能: lab-courseware\n---\n新的正文\n')
  })
})

describe('梦游「技能可以这样改」', { timeout: 60_000 }, () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })
  const g = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim()
  const put = (root: string, rel: string, text: string) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), text)
  }
  const commit = (root: string, msg: string) => (g(root, 'add', '-A'), g(root, 'commit', '-q', '-m', msg), g(root, 'rev-parse', 'HEAD'))

  /** 一个库：技能 v2；用它做了 3 份课件（AI 的提交），其中 n 份之后用户自己把三层提示删成两层 */
  function vault(n: number) {
    const root = mkdtempSync(join(tmpdir(), 'cn-skill-dream-'))
    dirs.push(root)
    g(root, 'init', '-q', '-b', 'main')
    put(root, skillPath(base.slug), skillMd(base))
    commit(root, '技能：新建「实验课件」')
    const uses: SkillUse[] = []
    for (let i = 0; i < 3; i++) {
      const f = `课程/第${i + 1}周 课件.html`
      put(root, f, `<h1>第 ${i + 1} 周</h1>\n<p>提示一</p>\n<p>提示二</p>\n<p>提示三</p>\n`)
      const hash = commit(root, `AI：/实验课件 · 第${i + 1}周`)
      uses.push(use({ id: `u${i}`, at: NOW - (5 - i) * DAY, out: [f], commit: hash }))
    }
    for (let i = 0; i < n; i++) {
      const f = `课程/第${i + 1}周 课件.html`
      put(root, f, readFileSync(join(root, f), 'utf8').replace('<p>提示三</p>\n', ''))
      commit(root, `去掉第三层提示 ${i}`)
    }
    // 软件自己的提交不算
    put(root, '课程/第3周 课件.html', readFileSync(join(root, '课程/第3周 课件.html'), 'utf8') + '<!-- ai -->\n')
    commit(root, 'AI：补一句')
    return { root, uses }
  }

  it('认出用户事后手改过哪几份（软件自己的提交不算），带上 diff', async () => {
    const { root, uses } = vault(2)
    expect(await handCommits(root, uses[0]!)).toHaveLength(1)
    expect(await handCommits(root, uses[2]!)).toEqual([])
    const edits = await handEdits(root, uses, new Set())
    expect(edits.map((e) => e.use.id)).toEqual(['u0', 'u1'])
    expect(edits[0]!.diff).toContain('-<p>提示三</p>')
    // 用过的依据（收下、丢掉过）不再算
    expect((await handEdits(root, uses, new Set(['u0']))).map((e) => e.use.id)).toEqual(['u1'])
  })

  it('两份以上才问 AI；起草的一版提交在梦游分支上、只动 SKILL.md，报告里一条带版本', async () => {
    const { root, uses } = vault(2)
    const before = g(root, 'rev-parse', 'HEAD')
    const asked: string[] = []
    const notes: string[] = []
    const ok: string[][] = []
    const items = await skillDream({
      wt: root,
      uses,
      spent: [],
      system: 's',
      ask: async (_s, p) => (asked.push(p), fakeSkillDream(p)),
      commit: async (m, set) => (ok.push([...set]), g(root, 'commit', '-q', '-m', m), g(root, 'rev-parse', 'HEAD')),
      notes,
    })
    expect(notes).toEqual([])
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain('命令：技能可以这样改')
    expect(items).toHaveLength(1)
    const it0 = items[0]!
    expect(it0.title).toBe('实验课件 · 提示从三层改成两层')
    expect(it0.why).toContain('最近 2 份课件')
    expect(it0.skill).toEqual({ slug: base.slug, name: base.name, from: 2, to: 3, uses: ['u1', 'u0'] })
    expect(it0.files).toEqual([skillPath(base.slug)])
    expect(ok).toEqual([[skillPath(base.slug)]])
    expect(g(root, 'diff', '--name-only', before, 'HEAD')).toBe(skillPath(base.slug))
    const now = parseSkillMd(base.slug, readFileSync(join(root, skillPath(base.slug)), 'utf8'))!
    expect(now.version).toBe(3)
    expect(now.steps[2]).toBe('最后一步给两层提示')
    // 用过的依据（丢掉过那两次）：剩下的不够两份，不再提
    const again = await skillDream({ wt: root, uses, spent: ['u0', 'u1'], system: 's', ask: async () => 'x', commit: async () => 'c', notes })
    expect(again).toEqual([])
  })

  it('只有一份手改过：不问 AI', async () => {
    const { root, uses } = vault(1)
    let asked = 0
    const items = await skillDream({ wt: root, uses, spent: [], system: 's', ask: async () => (asked++, ''), commit: async () => 'c', notes: [] })
    expect(items).toEqual([])
    expect(asked).toBe(0)
  })

  it('读 AI 的建议：skip 和没改的不算', () => {
    expect(parseSkillDream('{"skip":true}', base)).toBeNull()
    expect(parseSkillDream(JSON.stringify({ title: 't', why: 'w', steps: base.steps }), base)).toBeNull()
    expect(skillDreamPrompt({ skill: base, edits: [] })).toContain('命令：技能可以这样改')
  })
})
