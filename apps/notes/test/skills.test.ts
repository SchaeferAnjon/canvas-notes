// 技能（task-1n6dq）：SKILL.md 读写和官方规范、和「我的命令」互换、说一句就存、起草的读法；
// 全局技能文件夹里的链接（假的用户目录，绝不碰真的 ~/.claude）：建链接、重名不覆盖、关开关、删除、改名、坏链接清理、别人的东西不碰
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync, writeFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type DraftInput, draftPrompt, fakeDraft, parseDraft, parseSkillMd, sayToSkill, skillAiCmd, skillMd, skillOfCmd, slugOf, slugProblem, type Skill } from '../src/shared/skills'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, shell: {} }))
const { syncLinks, LinkPrefs } = await import('../src/main/skills')

const base: Skill = {
  slug: 'lab-courseware',
  name: '实验课件',
  description: '把课程笔记做成实验课件。用户说「做成实验课件」时用：含冒号、"引号"和 #。',
  version: 3,
  enabled: true,
  steps: ['拆成 3 到 6 步', '代码和大白话对照'],
  checks: ['每格代码都运行过'],
  rest: ['## 例子\n\n照《线性回归》那一份。'],
  files: [{ path: 'templates/course.html' }],
  meta: { id: 'own-abc', where: ['doc', 'pdf'], write: 'beside', run: 'chat', evidence: { '拆成 3 到 6 步': '子 Agent 分了 3 节' }, off: ['术语悬停解释'], order: ['拆成 3 到 6 步', '术语悬停解释', '代码和大白话对照'] },
  extra: ['allowed-tools: Bash(python3 *)'],
}

describe('SKILL.md', () => {
  it('写成官方格式：name 是文件夹名、description 一行、中文名和画布笔记自己的东西在 metadata', () => {
    const md = skillMd(base)
    expect(md.startsWith('---\nname: lab-courseware\ndescription: "')).toBe(true)
    expect(md).toContain('  display-name: "实验课件"')
    expect(md).toContain('  version: "3"')
    expect(md).toContain('allowed-tools: Bash(python3 *)')
    expect(md).toContain('## 步骤\n\n1. 拆成 3 到 6 步\n2. 代码和大白话对照')
    expect(md).toContain('## 检查标准\n\n- 每格代码都运行过')
    expect(md).toContain('- `templates/course.html`')
    expect(md).toContain('## 例子')
    expect(md).not.toMatch(/disable-model-invocation/)
  })
  it('读回来和写进去的一样（说明里的冒号、引号不坏；依据、勾掉的、在哪能用都在）', () => {
    const back = parseSkillMd('lab-courseware', skillMd(base), base.files)!
    expect(back).toEqual(base)
  })
  it('关掉：两项官方字段都写上，读回来是关着的', () => {
    const md = skillMd({ ...base, enabled: false })
    expect(md).toContain('disable-model-invocation: true\nuser-invocable: false')
    expect(parseSkillMd('lab-courseware', md)!.enabled).toBe(false)
  })
  it('外来的技能（只有 name、description，正文没有小节）：能读，名字用 slug，正文原样留着', () => {
    const s = parseSkillMd('pdf-to-anki', '---\nname: pdf-to-anki\ndescription: Turn a PDF into Anki cards\n---\n\nRead the PDF, then write cards.\n')!
    expect(s.name).toBe('pdf-to-anki')
    expect(s.steps).toEqual([])
    expect(s.rest).toEqual(['Read the PDF, then write cards.'])
    expect(s.meta.run).toBe('chat')
    expect(skillMd(s)).toContain('Read the PDF, then write cards.')
  })
  it('不是技能（没有开头那几行）是 null', () => expect(parseSkillMd('x', '# 只是一篇笔记\n')).toBeNull())
})

describe('正式名字（文件夹名）', () => {
  it('照官方规范：小写英文数字连字符、最多 64、不含 claude / anthropic', () => {
    expect(slugProblem('lab-courseware')).toBeNull()
    expect(slugProblem('')).not.toBeNull()
    expect(slugProblem('Lab')).not.toBeNull()
    expect(slugProblem('实验课件')).not.toBeNull()
    expect(slugProblem('my-claude-skill')).not.toBeNull()
    expect(slugProblem('a'.repeat(65))).not.toBeNull()
    expect(slugProblem('synced')).not.toBeNull()
  })
  it('随便一句变成能用的；一个英文都没有时 skill-xxxx', () => {
    expect(slugOf('Lab Courseware!')).toBe('lab-courseware')
    expect(slugProblem(slugOf('', '实验课件'))).toBeNull()
    expect(slugOf('', '实验课件')).toMatch(/^skill-/)
  })
})

describe('和「我的命令」合成一套', () => {
  it('技能当成命令：步骤是规矩，勾掉的接在后面，依据带着；再写回技能还是原样', () => {
    const c = skillAiCmd(base)
    expect(c.id).toBe('own-abc')
    expect(c.rules).toEqual([{ t: '拆成 3 到 6 步', e: '子 Agent 分了 3 节' }, { t: '术语悬停解释', off: true }, { t: '代码和大白话对照' }])
    expect(c.skill).toMatchObject({ slug: 'lab-courseware', run: 'chat', version: 3 })
    const again = skillOfCmd(c, { slug: base.slug, description: base.description, base })
    expect(again.version).toBe(4)
    expect({ ...again, version: 3 }).toEqual(base)
  })
})

describe('说一句就存', () => {
  it.each([
    ['把这个存成技能', ''],
    ['存成技能叫实验课件', '实验课件'],
    ['做成技能，名字叫论文精读卡', '论文精读卡'],
    ['帮我把这次的做法保存成一个技能', ''],
    ['保存这个做法', ''],
    ['save this as a skill called lab', 'lab'],
    ['把这个 Jupyter notebook 创建成 skill', ''],
    ['把这个给我创建成 skill？', ''],
    ['可以把这个创建为技能吗？', ''],
    ['把它建成一个新的技能', ''],
    ['帮我把这篇新建成 Claude 技能', ''],
    ['帮我创建一个 skill，用来整理论文', ''],
    ['存成一个叫论文三问的技能', '论文三问'],
    ['turn this notebook into a skill', ''],
  ])('「%s」认得出（叫「%s」）', (said, name) => expect(sayToSkill(said)).toEqual({ name }))
  it.each(['技能是什么？', '怎么存成技能？', '/存成技能', '这一段讲的是技能迁移', '把这篇存进收件箱', '把这篇做成技能树', '帮我写一个技能清单', '怎么把这个创建成 skill？', '这个 skill 是什么？'])('「%s」不算', (said) => expect(sayToSkill(said)).toBeNull())
})

describe('起草', () => {
  const input: DraftInput = { source: { kind: 'rounds', rounds: [{ ask: '派个子 Agent 把这篇做成实验课件', answer: '做好了' }] }, agent: { name: '实验课件 · 线性回归', files: ['课程/线性回归实验课件.html'] } }
  const none: DraftInput = { source: { kind: 'say' }, say: '创建一个 skill' }
  it('提示里有对话、子 Agent 和要的 JSON', () => {
    const p = draftPrompt(input)
    expect(p.startsWith('命令：起草技能')).toBe(true)
    expect(p).toContain('子 Agent「实验课件 · 线性回归」')
    expect(p).toContain('课程/线性回归实验课件.html')
  })
  it('读假 AI 的回答：名字、正式名字、步骤带依据、模板文件', () => {
    const d = parseDraft(fakeDraft(draftPrompt(input)), input)
    expect(d.name).toBe('实验课件')
    expect(d.slug).toBe('lab-courseware')
    expect(d.steps.length).toBeGreaterThan(2)
    expect(d.steps[0]!.e).toContain('子 Agent')
    expect(d.files.map((f) => f.path)).toEqual(['templates/course.html'])
  })
  it('用户说了叫什么就用它；正式名字不合规范的换掉；危险路径的文件拿掉', () => {
    const d = parseDraft(JSON.stringify({ name: 'x', slug: 'Bad Slug', description: 'd', steps: ['a'], files: [{ path: '../x', content: 'y' }, { path: 'SKILL.md', content: 'z' }] }), { ...none, name: '我的课件' })
    expect(d.name).toBe('我的课件')
    expect(d.slug).toBe('bad-slug')
    expect(d.files).toEqual([])
  })
  it('没有步骤、不是 JSON：抛错（界面写起草失败、能再试一次）', () => {
    expect(() => parseDraft('{"name":"a","steps":[]}', none)).toThrow()
    expect(() => parseDraft('不行', none)).toThrow()
  })
})

// ---------------------------------------------------------------- 全局技能文件夹里的链接（假的用户目录）

const roots: string[] = []
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true })
})

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'cn-skills-'))
  roots.push(root)
  const vaultRoot = join(root, '库')
  const global = join(root, 'home/.claude/skills')
  mkdirSync(global, { recursive: true })
  const vault = { root: vaultRoot, abs: (p: string) => join(vaultRoot, p) } as unknown as Parameters<typeof syncLinks>[0]['vault']
  const prefs = new LinkPrefs(join(root, 'userData/skills/links.json'))
  const add = (slug: string) => {
    mkdirSync(join(vaultRoot, '.claude/skills', slug), { recursive: true })
    writeFileSync(join(vaultRoot, '.claude/skills', slug, 'SKILL.md'), skillMd({ ...base, slug, files: [] }))
  }
  const sync = () => syncLinks({ vault, global, prefs })
  const target = (slug: string) => readlinkSync(join(global, slug))
  return { root, vaultRoot, global, prefs, add, sync, target, skills: join(vaultRoot, '.claude/skills') }
}

describe('在其他项目中也能用（全局技能文件夹里的链接）', () => {
  it('新存的技能默认建一个指向库里那份的链接', async () => {
    const x = setup()
    x.add('lab-courseware')
    const st = await x.sync()
    expect(st.get('lab-courseware')).toBe('linked')
    expect(lstatSync(join(x.global, 'lab-courseware')).isSymbolicLink()).toBe(true)
    expect(x.target('lab-courseware')).toBe(join(x.skills, 'lab-courseware'))
    // 再查一遍不重建、不报错
    expect((await x.sync()).get('lab-courseware')).toBe('linked')
  })
  it('全局文件夹里已经有同名的（用户自己的文件夹、指向别处的链接）：不覆盖、不建链接，记成「未挂出」', async () => {
    const x = setup()
    x.add('lab-courseware')
    x.add('paper-cards')
    mkdirSync(join(x.global, 'lab-courseware'))
    writeFileSync(join(x.global, 'lab-courseware/SKILL.md'), '用户自己的')
    const elsewhere = join(x.root, 'dotfiles/paper-cards')
    mkdirSync(elsewhere, { recursive: true })
    symlinkSync(elsewhere, join(x.global, 'paper-cards'))
    const st = await x.sync()
    expect(st.get('lab-courseware')).toBe('taken')
    expect(st.get('paper-cards')).toBe('taken')
    expect(lstatSync(join(x.global, 'lab-courseware')).isDirectory()).toBe(true)
    expect(x.target('paper-cards')).toBe(elsewhere)
  })
  it('关掉开关：链接拿掉，只留在库里；再打开建回来', async () => {
    const x = setup()
    x.add('lab-courseware')
    await x.sync()
    await x.prefs.set(x.vaultRoot, 'lab-courseware', false)
    expect((await x.sync()).get('lab-courseware')).toBe('off')
    expect(existsSync(join(x.global, 'lab-courseware'))).toBe(false)
    expect(existsSync(join(x.skills, 'lab-courseware/SKILL.md'))).toBe(true)
    await x.prefs.set(x.vaultRoot, 'lab-courseware', true)
    expect((await x.sync()).get('lab-courseware')).toBe('linked')
  })
  it('删除技能：链接跟着删，不留坏链接', async () => {
    const x = setup()
    x.add('lab-courseware')
    await x.sync()
    rmSync(join(x.skills, 'lab-courseware'), { recursive: true })
    await x.sync()
    expect(existsSync(join(x.global, 'lab-courseware'))).toBe(false)
    expect(() => lstatSync(join(x.global, 'lab-courseware'))).toThrow()
  })
  it('改名：旧名字的链接拿掉，新名字的建上', async () => {
    const x = setup()
    x.add('lab-courseware')
    await x.sync()
    renameSync(join(x.skills, 'lab-courseware'), join(x.skills, 'lab-course'))
    const st = await x.sync()
    expect(() => lstatSync(join(x.global, 'lab-courseware'))).toThrow()
    expect(st.get('lab-course')).toBe('linked')
    expect(x.target('lab-course')).toBe(join(x.skills, 'lab-course'))
  })
  it('打开库时清坏链接：只清指向这个库技能文件夹、库里却没有了的；用户自己放的文件和链接一律不碰', async () => {
    const x = setup()
    mkdirSync(x.skills, { recursive: true })
    // 上次留下的：指向库里一个已经没有了的技能
    symlinkSync(join(x.skills, 'gone-skill'), join(x.global, 'gone-skill'))
    // 用户自己的：指向 dotfiles 的链接、一个坏了的指向别处的链接、一个文件夹、一个文件
    const mine = join(x.root, 'dotfiles/anki')
    mkdirSync(mine, { recursive: true })
    symlinkSync(mine, join(x.global, 'anki'))
    symlinkSync(join(x.root, 'nowhere/x'), join(x.global, 'broken-but-not-ours'))
    mkdirSync(join(x.global, 'designer'))
    writeFileSync(join(x.global, 'notes.txt'), 'x')
    await x.sync()
    expect(() => lstatSync(join(x.global, 'gone-skill'))).toThrow()
    expect(x.target('anki')).toBe(mine)
    expect(lstatSync(join(x.global, 'broken-but-not-ours')).isSymbolicLink()).toBe(true)
    expect(existsSync(join(x.global, 'designer'))).toBe(true)
    expect(existsSync(join(x.global, 'notes.txt'))).toBe(true)
  })
})
