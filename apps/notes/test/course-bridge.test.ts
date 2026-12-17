// 课件桥（task-1n6dq 第二期 A 路）：页面发来的消息怎么认、哪样要哪项能力、读文件的名字、技能标记和来源、记在那一步对应的地方、
// 技能里「课件桥」那一节和开关（SKILL.md 读写来回不丢）；主进程那一半（能用哪几样、允许 / 拒绝记进库、读所在文件夹）用临时库
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { BRIDGE_HEAD, capOf, pageMsg, placeUnder, safeName, skillTag, sourceName, stepSrc, withBridgeSection } from '../src/shared/course-bridge'
import { parseSkillMd, skillAiCmd, skillMd, skillOfCmd, type Skill } from '../src/shared/skills'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, f: (...a: unknown[]) => unknown) => handlers.set(ch, f) }, shell: {} }))
const { registerCourseBridge, bridgeStatus } = await import('../src/main/course-bridge')
const { Vault } = await import('../src/main/vault')

describe('页面发来的消息', () => {
  it('三种认得出，字段不对、不认识的是 bad（回 error），不是课件桥的是 null', () => {
    expect(pageMsg({ cn: 'hi' })).toEqual({ cn: 'hi' })
    expect(pageMsg({ cn: 'ask', q: ' k 为什么是 6.4？ ', n: 2, title: '先猜再跑', card: 's2', text: '第 2 步……' })).toEqual({ cn: 'ask', q: 'k 为什么是 6.4？', n: 2, title: '先猜再跑', card: 's2', text: '第 2 步……' })
    expect(pageMsg({ cn: 'read', id: 3, name: '数据.csv' })).toEqual({ cn: 'read', id: 3, name: '数据.csv' })
    expect(pageMsg({ cn: 'read', id: 4 })).toEqual({ cn: 'read', id: 4 })
    // 不是课件桥的（换主题、到那一段的回话）
    expect(pageMsg({ cnNavReply: 1 })).toBeNull()
    expect(pageMsg('hi')).toBeNull()
    expect(pageMsg(null)).toBeNull()
    // 没写进能力的接口、字段不对：bad，带着 id 好回 error
    expect(pageMsg({ cn: 'write', id: 5, path: 'a.md' })).toEqual({ cn: 'bad', id: 5, what: 'write' })
    expect(pageMsg({ cn: 'ask', q: '', n: 2, title: 't', card: 's2', text: '' })).toMatchObject({ cn: 'bad' })
    expect(pageMsg({ cn: 'ask', q: 'x', n: 1.5, title: 't', card: 's2', text: '' })).toMatchObject({ cn: 'bad' })
    expect(pageMsg({ cn: 'ask', q: 'x', n: 2, title: 't', card: 's2"><img', text: '' })).toMatchObject({ cn: 'bad' })
    expect(pageMsg({ cn: 'ask', q: 'x'.repeat(4001), n: 2, title: 't', card: 's2', text: '' })).toMatchObject({ cn: 'bad' })
    expect(pageMsg({ cn: 'read', id: 6, name: '../外面.md' })).toEqual({ cn: 'bad', id: 6, what: 'read' })
    expect(pageMsg({ cn: 'read', name: 'a.csv' })).toMatchObject({ cn: 'bad' })
  })

  it('问 AI 要 ask，读文件要 folder，hi 什么都不要', () => {
    expect(capOf({ cn: 'hi' })).toBeNull()
    expect(capOf({ cn: 'ask', q: 'x', n: 1, title: '', card: 's1', text: '' })).toBe('ask')
    expect(capOf({ cn: 'read', id: 1 })).toBe('folder')
  })

  it('读文件只认所在文件夹里的：不许 ..、. 开头、绝对路径、反斜杠', () => {
    expect(safeName('数据.csv')).toBe(true)
    expect(safeName('data/第 2 步.csv')).toBe(true)
    for (const bad of ['', '../a.md', 'a/../../b', '/etc/hosts', '.git/config', '.canvas-notes/课件桥.json', 'a\\b', 'a//b']) expect(safeName(bad), bad).toBe(false)
  })
})

describe('技能标记、来源、问的那句下面挂的来源', () => {
  it('canvas-notes-skill 写的是「正式名字@版本」', () => {
    expect(skillTag('lab-courseware@3')).toEqual({ slug: 'lab-courseware', version: 3 })
    expect(skillTag(' lab-courseware ')).toEqual({ slug: 'lab-courseware', version: 0 })
    expect(skillTag('Lab Course@3')).toBeNull()
    expect(skillTag(undefined)).toBeNull()
  })
  it('来源：[[名字]]（AI 图的写法）或库里的路径', () => {
    expect(sourceName('[[线性回归 笔记]] AI 对话')).toEqual({ name: '线性回归 笔记' })
    expect(sourceName('[[课程/机器学习/线性回归 笔记.md|笔记]]')).toEqual({ name: '课程/机器学习/线性回归 笔记' })
    expect(sourceName('课程/机器学习/线性回归 笔记.md')).toEqual({ path: '课程/机器学习/线性回归 笔记.md' })
    expect(sourceName('../外面.md')).toBeNull()
    expect(sourceName('AI 对话')).toBeNull()
  })
  it('「课件 · 第 N 步「标题」」，没有标题只写第几步', () => {
    expect(stepSrc('线性回归实验课件', 2, '先猜再跑')).toBe('线性回归实验课件 · 第 2 步「先猜再跑」')
    expect(stepSrc('线性回归实验课件', 3, '')).toBe('线性回归实验课件 · 第 3 步')
  })
})

describe('记在那一步对应的地方', () => {
  const note = '# 线性回归 笔记\n\n开头。\n\n## 读数据\n\n读了 8 行。\n\n## 先猜再跑\n\n猜斜率。\n\n### 小结\n\n小一级的标题算在这一节里。\n\n## 自己算斜率\n\n还没做。\n'
  const md = '> [!ai] k 为什么是 6.4？\n> 因为……'
  it('插在标题写着这一步标题的那一节末尾（下一个同级标题前面），小一级的算在里面', () => {
    const out = placeUnder(note, '先猜再跑', md)!
    expect(out).toBe('# 线性回归 笔记\n\n开头。\n\n## 读数据\n\n读了 8 行。\n\n## 先猜再跑\n\n猜斜率。\n\n### 小结\n\n小一级的标题算在这一节里。\n\n' + md + '\n\n## 自己算斜率\n\n还没做。\n')
  })
  it('那一节在最后：接在末尾；标题里带「第 2 步」、标点也认', () => {
    expect(placeUnder(note, '自己算斜率', md)).toBe(note.trimEnd() + '\n\n' + md + '\n')
    expect(placeUnder('# 笔记\n\n## 第 2 步：先猜再跑\n\n猜。\n\n## 后面\n', '先猜再跑', md)).toBe('# 笔记\n\n## 第 2 步：先猜再跑\n\n猜。\n\n' + md + '\n\n## 后面\n')
  })
  it('没有这一节、代码块里的 # 不算：null（接在末尾）', () => {
    expect(placeUnder(note, '画残差', md)).toBeNull()
    expect(placeUnder('# 笔记\n\n```\n## 先猜再跑\n```\n', '先猜再跑', md)).toBeNull()
    expect(placeUnder(note, '', md)).toBeNull()
  })
})

describe('技能里的「课件桥」', () => {
  const cmdOf = (s: Skill) => skillAiCmd(s)
  const base: Skill = {
    slug: 'lab-courseware',
    name: '实验课件',
    description: '把课程笔记做成实验课件。',
    version: 2,
    enabled: true,
    steps: ['拆成 3 到 6 步'],
    checks: [],
    rest: ['## 例子\n\n照《线性回归》那一份。'],
    files: [{ path: 'templates/course.html' }],
    meta: { id: 'own-lab', where: ['doc'], write: 'beside', run: 'chat' },
    extra: [],
  }
  it('开着：metadata 里 bridge、正文末尾一节（名字、版本跟着变），读回来一样；原来的几节不丢', () => {
    const s = skillOfCmd(cmdOf(base), { slug: base.slug, description: base.description, base, bridge: true })
    expect(s.meta.bridge).toBe(true)
    expect(s.version).toBe(3)
    expect(s.rest[0]).toBe('## 例子\n\n照《线性回归》那一份。')
    const sec = s.rest.find((r) => r.startsWith(BRIDGE_HEAD))!
    expect(sec).toContain('<meta name="canvas-notes-skill" content="lab-courseware@3">')
    expect(sec).toContain('<meta name="类型" content="实验课件">')
    expect(sec).toContain('templates/bridge.js')
    const back = parseSkillMd(base.slug, skillMd(s), s.files)!
    expect(back.meta.bridge).toBe(true)
    expect(back.rest.filter((r) => r.startsWith(BRIDGE_HEAD))).toHaveLength(1)
    // 再存一版（没说开关）：照原来那份开着，那一节换成新版本，不叠两节
    const again = skillOfCmd(cmdOf(back), { slug: base.slug, description: base.description, base: back })
    expect(again.meta.bridge).toBe(true)
    expect(again.rest.filter((r) => r.startsWith(BRIDGE_HEAD))).toEqual([expect.stringContaining('lab-courseware@4')])
    // 关掉：metadata 和那一节都拿掉
    const off = skillOfCmd(cmdOf(again), { slug: base.slug, description: base.description, base: again, bridge: false })
    expect(off.meta.bridge).toBeUndefined()
    expect(off.rest).toEqual(['## 例子\n\n照《线性回归》那一份。'])
    expect(skillMd(off)).not.toContain('"bridge"')
  })
  it('withBridgeSection 关着时原样', () => {
    expect(withBridgeSection(['## 例子'], false, { slug: 'a', name: 'A', version: 1 })).toEqual(['## 例子'])
  })
})

describe('主进程：能用哪几样、允许 / 拒绝、读所在文件夹', { timeout: 60_000 }, () => {
  function vault() {
    const root = mkdtempSync(join(tmpdir(), 'cn-bridge-'))
    const put = (rel: string, text: string) => (mkdirSync(join(root, rel, '..'), { recursive: true }), writeFileSync(join(root, rel), text))
    put('课程/机器学习/线性回归 笔记.md', '# 线性回归 笔记\n')
    put('课程/机器学习/数据.csv', 'x,y\n1,2\n')
    put('课程/机器学习/.秘密', 'no')
    put('别处/线性回归 笔记.md', '# 别处同名\n')
    put('课程/外面.md', '# 外面\n')
    const course = (skill: string) => `<!doctype html><html><head><title>课件</title><meta name="类型" content="实验课件"><meta name="来源" content="[[线性回归 笔记]]">${skill ? `<meta name="canvas-notes-skill" content="${skill}">` : ''}</head><body></body></html>`
    put('课程/机器学习/技能课件.html', course('lab-courseware@3'))
    put('课程/机器学习/外来.html', course(''))
    put('课程/机器学习/冒充.html', course('no-such-skill@1'))
    const sk = (bridge: boolean): Skill => ({ slug: 'lab-courseware', name: '实验课件', description: 'd', version: 3, enabled: true, steps: ['a'], checks: [], rest: [], files: [], meta: { id: 'own-lab', where: ['doc'], write: 'beside', run: 'chat', ...(bridge ? { bridge: true as const } : {}) }, extra: [] })
    put('.claude/skills/lab-courseware/SKILL.md', skillMd(sk(true)))
    execFileSync('git', ['init', '-q'], { cwd: root })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'], { cwd: root })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], { cwd: root })
    return { root, v: new Vault(root), put, sk }
  }

  it('技能做的（库里有、开着课件桥）三样都给；技能关了课件桥、冒充的、外来的要问；来源认出同一个文件夹里的那篇', async () => {
    const { v, put, sk } = vault()
    expect(await bridgeStatus(v, '课程/机器学习/技能课件.html')).toEqual({ caps: ['ask', 'note', 'folder'], why: 'skill', note: '课程/机器学习/线性回归 笔记.md', folder: '课程/机器学习', skill: { slug: 'lab-courseware', name: '实验课件', version: 3 } })
    expect(await bridgeStatus(v, '课程/机器学习/外来.html')).toEqual({ caps: [], why: 'ask', note: '课程/机器学习/线性回归 笔记.md', folder: '课程/机器学习' })
    expect((await bridgeStatus(v, '课程/机器学习/冒充.html')).why).toBe('ask')
    put('.claude/skills/lab-courseware/SKILL.md', skillMd(sk(false)))
    expect((await bridgeStatus(v, '课程/机器学习/技能课件.html')).why).toBe('ask')
  })

  it('允许 / 拒绝记进库里一个文件、各一次提交；读文件只在所在文件夹、没给能力的报错', async () => {
    const { root, v } = vault()
    handlers.clear()
    registerCourseBridge({ vault: () => v, send: () => undefined })
    const call = async (ch: string, ...a: unknown[]) => handlers.get(ch)!({}, ...a)
    await expect(call('bridge:read', '课程/机器学习/外来.html', '数据.csv')).rejects.toThrow('读所在的文件夹')
    expect(await call('bridge:decide', '课程/机器学习/外来.html', false)).toMatchObject({ caps: [], why: 'deny' })
    expect(await call('bridge:decide', '课程/机器学习/冒充.html', true)).toMatchObject({ caps: ['ask', 'note', 'folder'], why: 'allow' })
    expect(JSON.parse(readFileSync(join(root, '.canvas-notes/课件桥.json'), 'utf8'))).toEqual({ '课程/机器学习/外来.html': 'deny', '课程/机器学习/冒充.html': 'allow' })
    const log = execFileSync('git', ['log', '--format=%s'], { cwd: root, encoding: 'utf8' }).trim().split('\n')
    expect(log.slice(0, 2)).toEqual(['课件桥：允许「冒充.html」', '课件桥：拒绝「外来.html」'])
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' })).toBe('')
    // 允许了：读同一个文件夹里的；列出文件（不列 . 开头的）；别处、. 开头的、没有的报错
    expect(await call('bridge:read', '课程/机器学习/冒充.html', '数据.csv')).toBe('x,y\n1,2\n')
    expect(await call('bridge:read', '课程/机器学习/冒充.html')).toEqual(['冒充.html', '外来.html', '技能课件.html', '数据.csv', '线性回归 笔记.md'])
    await expect(call('bridge:read', '课程/机器学习/冒充.html', '../外面.md')).rejects.toThrow()
    await expect(call('bridge:read', '课程/机器学习/冒充.html', '.秘密')).rejects.toThrow()
    await expect(call('bridge:read', '课程/机器学习/冒充.html', '没有.csv')).rejects.toThrow('没有这个文件')
    await expect(call('bridge:status', '../外面.html')).rejects.toThrow()
    await expect(call('bridge:decide', '课程/机器学习/外来.html', 'yes')).rejects.toThrow()
  })
})
