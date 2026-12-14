/**
 * 插件公开接口在主进程这边的实现（main/plugin-api，task-ubzwo）：接口表里每个都接上了；写库每次一个提交、署名插件；
 * 改写要的那段只能出现一次；白板加卡；底栏、后台的事、设置项交给界面；右栏没开网页时 activePage 是 null；AI 边出字边发给插件。
 * 能力怎么查在 plugin-gate.test.ts。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { METHODS } from '@cn/plugin-api/methods'
import { encodePoints } from '@cn/format'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, shell: {} }))

const { PluginApi } = await import('../src/main/plugin-api')
const { Vault } = await import('../src/main/vault')
type Deps = ConstructorParameters<typeof PluginApi>[0]

const bases: string[] = []
afterEach(() => {
  for (const b of bases.splice(0)) rmSync(b, { recursive: true, force: true })
})
const g = (root: string, ...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' })

function setup(files: Record<string, string>, over: Partial<Deps> = {}) {
  const base = mkdtempSync(join(tmpdir(), 'cn-plugapi-'))
  bases.push(base)
  const root = join(base, '库')
  execFileSync('git', ['init', '-q', '-b', 'main', root])
  g(root, 'config', 'user.name', 'T')
  g(root, 'config', 'user.email', 't@example.com')
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), t)
  }
  g(root, 'add', '-A')
  g(root, 'commit', '-q', '--allow-empty', '-m', '样本')
  const v = new Vault(root)
  const ui: unknown[] = []
  const told: [string, string][] = []
  const delivered: [string | null, string, unknown][] = []
  const values: Record<string, Record<string, string | number | boolean>> = {}
  const deps: Deps = {
    vault: () => v,
    bridge: (async (op: string) => (op === 'context' ? { tab: { type: 'note', title: '冰岛自驾计划', path: '冰岛自驾计划.md', mode: 'doc' }, web: { open: false, url: null } } : op === 'docRead' ? { path: '冰岛自驾计划.md', text: files['冰岛自驾计划.md'] ?? '', selection: '雷克雅未克', line: 3 } : null)) as Deps['bridge'],
    tell: (p, t) => void told.push([p, t]),
    filesChanged: () => undefined,
    ui: (m) => void ui.push(m),
    ask: async (_s, prompt, _sig, onText) => (onText('好'), onText('的'), `答：${prompt}`),
    aiLabel: () => 'Claude Haiku',
    activePage: () => null,
    page: () => null,
    extract: async () => ({ url: '', title: '', markdown: '' }),
    openAt: () => undefined,
    cues: () => null,
    videoTitle: () => null,
    translate: () => null,
    lang: () => 'zh',
    lastSync: () => null,
    opsDeps: () => ({ put: async () => undefined, stage: join(base, 'stage') }),
    settings: { get: (id) => values[id] ?? {}, set: (id, patch) => (values[id] = { ...values[id], ...(patch as Record<string, string>) }) },
    ...over,
  }
  const api = new PluginApi(deps, (to, ev, p) => void delivered.push([to, ev, p]))
  return { root, api, ui, told, delivered }
}

const who = { id: 'highlight', name: '网页高亮' }
const lastMsg = (root: string) => g(root, 'log', '-1', '--format=%s').trim()
const commits = (root: string) => Number(g(root, 'rev-list', '--count', 'HEAD').trim())

describe('插件公开接口（主进程）', () => {
  it('接口表里不是事件的每一个都有实现', () => {
    const { api } = setup({})
    const want = Object.entries(METHODS).filter(([, r]) => !r.event).map(([k]) => k).sort()
    expect(api.methods().sort()).toEqual(want)
  })

  it('读：正在看的这一篇（带选中的字）、读一篇、列文件夹、按字搜；.git 读不到', async () => {
    const { api } = setup({ '冰岛自驾计划.md': '# 冰岛自驾计划\n\n第一天从雷克雅未克出发。\n', '读书/摘录.md': '# 摘录\n\n冰洞\n' })
    expect(await api.call(who, 'notes.getActive', [])).toMatchObject({ kind: 'doc', path: '冰岛自驾计划.md', title: '冰岛自驾计划', selection: '雷克雅未克' })
    expect(await api.call(who, 'notes.read', ['读书/摘录.md'])).toEqual({ path: '读书/摘录.md', title: '摘录', text: '# 摘录\n\n冰洞\n' })
    expect(await api.call(who, 'notes.list', ['读书'])).toEqual([{ path: '读书/摘录.md', title: '摘录' }])
    expect(((await api.call(who, 'notes.search', ['冰洞'])) as { path: string }[]).map((h) => h.path)).toEqual(['读书/摘录.md'])
    await expect(api.call(who, 'notes.read', ['.git/config'])).rejects.toThrow()
  })

  it('新建、往末尾添加：每次单独一个提交，说明写插件名；开着的编辑器收到新字', async () => {
    const { root, api, told } = setup({ '收件箱/读书.md': '# 读书\n\n第一段\n' })
    const c = (await api.call(who, 'notes.create', [{ folder: '收件箱', title: '今天的高亮', text: '一段' }])) as { path: string; hash: string }
    expect(c.path).toBe('收件箱/今天的高亮.md')
    expect(lastMsg(root)).toBe('插件「网页高亮」：新建《今天的高亮》')
    await api.call(who, 'notes.append', ['收件箱/读书.md', '> 新划的一句'])
    expect(readFileSync(join(root, '收件箱/读书.md'), 'utf8')).toBe('# 读书\n\n第一段\n\n> 新划的一句\n')
    expect(lastMsg(root)).toBe('插件「网页高亮」：往《读书》末尾添加')
    expect(commits(root)).toBe(3)
    expect(told).toEqual([['收件箱/读书.md', '# 读书\n\n第一段\n\n> 新划的一句\n']])
  })

  it('写之前用户没提交的字先单独提交，插件那次只有插件的改动', async () => {
    const { root, api } = setup({ 'a.md': '# a\n\n原来\n' })
    writeFileSync(join(root, 'a.md'), '# a\n\n原来\n用户刚打的\n')
    await api.call(who, 'notes.append', ['a.md', '插件加的'])
    expect(commits(root)).toBe(3)
    expect(g(root, 'show', '--format=', 'HEAD', '--', 'a.md')).toContain('+插件加的')
    expect(g(root, 'show', '--format=', 'HEAD', '--', 'a.md')).not.toContain('+用户刚打的')
  })

  it('改写：要换的那段只能正好出现一次；改写、改名、删除都署名', async () => {
    const { root, api } = setup({ '第3讲.md': '# 第3讲\n\n线性映射\n线性映射\n' })
    await expect(api.call(who, 'notes.replace', ['第3讲.md', { from: '线性映射', text: 'x' }])).rejects.toThrow('不止一次')
    await expect(api.call(who, 'notes.replace', ['第3讲.md', { from: '没有', text: 'x' }])).rejects.toThrow('没有要换的这段')
    await api.call(who, 'notes.replace', ['第3讲.md', { from: '线性映射\n线性', text: '线性映射\n矩阵' }])
    expect(readFileSync(join(root, '第3讲.md'), 'utf8')).toBe('# 第3讲\n\n线性映射\n矩阵映射\n')
    expect(lastMsg(root)).toBe('插件「网页高亮」：改写《第3讲》')
    const r = (await api.call(who, 'notes.rename', ['第3讲.md', '第三讲'])) as { path: string }
    expect(r.path).toBe('第三讲.md')
    expect(lastMsg(root)).toBe('插件「网页高亮」：把《第3讲》重命名为《第三讲》')
  })

  it('白板：读列和卡、加一张卡（一个提交）', async () => {
    const { root, api } = setup({ '计划.md': '---\ntype: board\n---\n\n## 要做\n\n订冰洞团\n' })
    const b = (await api.call(who, 'board.get', ['计划.md'])) as { columns: { id: string; title: string }[]; cards: { text: string }[] }
    expect(b.columns.map((c) => c.title)).toEqual(['要做'])
    const col = b.columns[0]!.id
    const r = (await api.call(who, 'board.addCard', ['计划.md', { text: '租四驱车', column: col }])) as { id: string }
    expect(r.id).toBeTruthy()
    const after = (await api.call(who, 'board.get', ['计划.md'])) as { cards: { text: string; column: string | null }[] }
    expect(after.cards.map((c) => c.text)).toContain('租四驱车')
    expect(lastMsg(root)).toBe('插件「网页高亮」：往白板《计划》加一张卡')
  })

  it('白板上全是散着的卡、插件不给列：新卡放在空白处，让开手写和别的卡（和 AI 加卡同一个 takenOnBoard → clearSpot，task-03bb7）', async () => {
    // 最下面那张卡在 (420, 300)，本来放在它下面 200 那一行 (420, 500)；那一行 400–900 写着一行手写
    const line = encodePoints(Array.from({ length: 5 }, (_, i) => ({ x: i * 125, y: 0, w: 4, f: 0.5, t: i * 0.01, az: 0, al: Math.PI / 2, h: 4, o: 1 })))
    const ink = ['{"ink":1}', '{"g":"g1","x":400,"y":510}', JSON.stringify({ id: 's1', g: 'g1', pen: 'pen', c: '#1d2421', p: line })].join('\n') + '\n'
    const board = '---\ntype: board\n---\n# 旅行\n\n<!-- card id=a x=420 y=300 -->\n出发前先定住处\n\n<!-- card id=b x=60 y=80 -->\n冰岛环岛十天\n'
    const { root, api } = setup({ '旅行.md': board, '附件/旅行/笔迹.ink': ink })
    await api.call(who, 'board.addCard', ['旅行.md', { text: '订机票' }])
    const m = /<!-- card id=d1 x=(\d+) y=(\d+) free=1 -->\n订机票\n$/.exec(readFileSync(join(root, '旅行.md'), 'utf8'))!
    // 那一行手写 400–900（takenOnBoard 按笔画点算），跳到它右边再空 22
    expect([Number(m[1]), Number(m[2])]).toEqual([900 + 22, 500])
  })

  it('白板上没有手写：插件加卡照旧放在最下面那张下面 200', async () => {
    const board = '---\ntype: board\n---\n# 旅行\n\n<!-- card id=a x=420 y=300 -->\n出发前先定住处\n'
    const { root, api } = setup({ '旅行.md': board })
    await api.call(who, 'board.addCard', ['旅行.md', { text: '订机票' }])
    expect(readFileSync(join(root, '旅行.md'), 'utf8')).toMatch(/<!-- card id=d1 x=420 y=500 free=1 -->\n订机票\n$/)
  })

  it('底栏一项、后台的事、说一句、中间开一篇：交给界面画；停用以后它的后台事拿掉', async () => {
    const { api, ui } = setup({ 'a.md': '# a\n' })
    await api.call(who, 'statusBar.set', [{ id: 'count', text: '312 字' }])
    const t = (await api.call(who, 'tasks.start', [{ title: '导出到 Anki', total: 10 }])) as { id: string }
    await api.call(who, 'tasks.update', [t.id, { done: 4 }])
    await api.call(who, 'workspace.notice', ['已导出 3 张卡'])
    await api.call(who, 'workspace.openNote', ['a.md'])
    expect(ui).toEqual([
      { kind: 'status', plugin: 'highlight', name: '网页高亮', id: 'count', text: '312 字' },
      { kind: 'task', plugin: 'highlight', name: '网页高亮', id: t.id, title: '导出到 Anki', done: 0, total: 10 },
      { kind: 'task', plugin: 'highlight', name: '网页高亮', id: t.id, title: '导出到 Anki', done: 4, total: 10 },
      { kind: 'notice', text: '已导出 3 张卡' },
      { kind: 'open-note', path: 'a.md' },
    ])
    api.forget('highlight')
    await expect(api.call(who, 'tasks.update', [t.id, { done: 5 }])).rejects.toThrow('没有这件事')
  })

  it('右栏没开网页：activePage 是 null（小窗写「先打开一个网页」）；翻译插件关着：available 是 false、blocks 说翻译已停用', async () => {
    const { api } = setup({})
    expect(await api.call(who, 'web.activePage', [])).toBeNull()
    expect(await api.call(who, 'translate.available', [])).toBe(false)
    await expect(api.call(who, 'translate.blocks', [[{ id: '1', text: 'hi' }]])).rejects.toThrow('翻译已停用')
  })

  it('AI：插件交来的字当资料，边出字边按请求号发给插件', async () => {
    const { api, delivered } = setup({})
    expect(await api.call(who, 'ai.ask', [{ prompt: '总结' }, 'r1'])).toBe('答：总结')
    expect(delivered).toEqual([
      ['highlight', 'ai.onText', { req: 'r1', delta: '好' }],
      ['highlight', 'ai.onText', { req: 'r1', delta: '的' }],
    ])
  })

  it('设置项改了：插件收到 settings.onChanged；库里的变化发给挂了的插件', async () => {
    const { api, delivered } = setup({})
    await api.call(who, 'settings.set', [{ shelf: 'all' }])
    api.emit('note.saved', { path: 'a.md' })
    expect(delivered).toEqual([
      ['highlight', 'settings.onChanged', { shelf: 'all' }],
      [null, 'events.note.saved', { path: 'a.md' }],
    ])
  })

  it('受信任插件拿到的接口：同一份实现，permissions.contains 一直是 true', async () => {
    const { api } = setup({ 'a.md': '# a\n' })
    const t = api.trusted(who, () => () => undefined)
    expect(await t.notes.read('a.md')).toMatchObject({ text: '# a\n' })
    expect(await t.permissions.contains('notes.edit')).toBe(true)
  })
})
