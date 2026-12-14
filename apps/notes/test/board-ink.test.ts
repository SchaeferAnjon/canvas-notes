// AI 读白板看得到手写、删和整篇覆盖有手写或图片的笔记先问（task-7e7ls，12-13 AI 把三块只有手写的白板当成空的删了）。
// board_list：手写几笔、在哪几块挨着哪几张卡、最后改的时间、缩略图（PNG）；
// content-gate：画布笔记自己的 note_delete / note_write，和全能模式下命令行自己的 rm、mv、> 重定向、Write、Edit 都判；
// 没有手写和图片的照旧放行。手机全能模式（stepGate）上当场点头，Mac（contentStepGate）这一轮先问、下一轮放行
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodePoints } from '@cn/format'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, shell: {}, app: { getPath: () => tmpdir(), getVersion: () => '0' } }))

const { runTool } = await import('../src/main/agent/tools')
const { contentWithInk, contentOf, noteBlank } = await import('../src/main/note-content')
const gate = await import('../src/main/agent/content-gate')
const { stepGate, contentStepGate } = await import('../src/main/agent/step-gate')
const { Vault } = await import('../src/main/vault')

const bases: string[] = []
afterEach(() => {
  for (const b of bases.splice(0)) rmSync(b, { recursive: true, force: true })
})

const pt = (x: number, y: number) => ({ x, y, w: 3, f: 0.5, t: 0, az: 0, al: Math.PI / 2, h: 3, o: 1 })
const stroke = (id: string, g: string, x: number, y: number) => `{"id":"${id}","g":"${g}","pen":"pen","c":"#1e4aa4","p":"${encodePoints([pt(x, y), pt(x + 40, y + 10), pt(x + 80, y)])}"}`
/** 两块手写：一块 3 笔在左上（挨着「甲」卡），一块 1 笔挂在「乙」卡上 */
const INK = ['{"ink":1}', '{"g":"g1","x":100,"y":100}', stroke('a1', 'g1', 0, 0), stroke('a2', 'g1', 0, 20), stroke('a3', 'g1', 0, 40), '{"g":"g2","on":"d2","x":10,"y":10}', stroke('b1', 'g2', 0, 0), ''].join('\n')
const BOARD_MD = ['---', 'type: board', '---', '', '<!-- card id=d1 x=60 y=60 -->', '甲', '', '<!-- card id=d2 x=900 y=600 ink=1 -->', '乙', ''].join('\n')

function vaultWith(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'cn-board-ink-'))
  bases.push(root)
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), t)
  }
  execFileSync('git', ['init', '-q', '-b', 'main', root])
  return new Vault(root)
}

const SAMPLE = {
  '项目/手写白板.md': '---\ntype: board\ncolor: #5A8F8A\n---\n',
  '附件/项目/手写白板/笔迹.ink': INK,
  '项目/两张卡.md': BOARD_MD,
  '附件/项目/两张卡/笔迹.ink': INK,
  '项目/空白板.md': '---\ntype: board\n---\n',
  '项目/只有标题.md': '# 只有标题\n',
  '项目/带图.md': '# 带图\n\n![](../附件/项目/带图/a.png)\n\n一段字\n',
  '附件/项目/带图/a.png': 'png',
  '项目/普通.md': '# 普通\n\n一段字\n',
  '收件箱/svm.md': '# svm\n',
  '附件/收件箱/svm/笔迹.ink': INK,
}

function host(v: InstanceType<typeof Vault>) {
  return {
    readNote: async (p: string) => (await v.read(p)).text,
    content: (p: string) => contentWithInk(v, p),
    context: async () => ({ tab: { type: 'none', title: '' }, web: { open: false } }),
  } as never
}

describe('AI 读白板：board_list 带手写', () => {
  it('只有手写的白板：卡片是空的，ink 写着几笔、范围、最后改的时间，后面一段说手写在哪，附一张 PNG 缩略图', async () => {
    const v = vaultWith(SAMPLE)
    const r = await runTool('board_list', { path: '项目/手写白板.md' }, host(v))
    const j = JSON.parse(r.text) as { cards: unknown[]; ink: { strokes: number; box: unknown; regions: { strokes: number }[]; updated: string } }
    expect(j.cards).toEqual([])
    expect(j.ink.strokes).toBe(4)
    // 挂在 d2 上的那一组：卡找不到（这块白板上没有 d2）不算
    expect(j.ink.regions.map((x) => x.strokes)).toEqual([3])
    expect(j.ink.updated).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
    expect(r.more).toMatch(/有手写 4 笔/)
    expect(r.more).toMatch(/笔迹\.ink/)
    expect(r.images).toHaveLength(1)
    const png = Buffer.from(r.images![0]!.data, 'base64')
    expect(r.images![0]!.mimeType).toBe('image/png')
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBeGreaterThan(50)
  })

  it('有卡的白板：手写分两块，左上那块挨着「甲」（d1），挂在「乙」（d2）上的那块跟着卡、挨着 d2', async () => {
    const v = vaultWith(SAMPLE)
    const r = await runTool('board_list', { path: '项目/两张卡.md' }, host(v))
    const j = JSON.parse(r.text) as { ink: { strokes: number; regions: { x: number; y: number; strokes: number; near: string[] }[] } }
    expect(j.ink.strokes).toBe(4)
    expect(j.ink.regions).toEqual([expect.objectContaining({ strokes: 3, near: ['d1'] }), expect.objectContaining({ strokes: 1, near: ['d2'], x: 910, y: 610 })])
  })

  it('没有手写的白板：和以前一样只有卡片，不带 ink、不附图', async () => {
    const v = vaultWith({ '白板.md': BOARD_MD })
    const r = await runTool('board_list', { path: '白板.md' }, host(v))
    expect(r.text).not.toMatch(/"ink"/)
    expect(r.images).toBeUndefined()
  })

  it('note_read：md 原样，后面另一段软件附注说这篇还有手写（md 只有「# svm」）', async () => {
    const v = vaultWith(SAMPLE)
    const r = await runTool('note_read', { path: '收件箱/svm.md' }, host(v))
    expect(r.text).toBe('# svm\n')
    expect(r.more).toMatch(/手写 4 笔/)
    expect((await runTool('note_read', { path: '项目/普通.md' }, host(v))).more).toBeUndefined()
  })
})

describe('「是不是空的」只用 noteContent', () => {
  it('只有手写的白板、md 空但有手写的文档、只有图片的笔记：都不空；空白板、只有标题的：空', async () => {
    const v = vaultWith(SAMPLE)
    expect(await noteBlank(v, '项目/手写白板.md')).toBe(false)
    expect(await noteBlank(v, '收件箱/svm.md')).toBe(false)
    expect(await noteBlank(v, '项目/带图.md')).toBe(false)
    expect(await noteBlank(v, '项目/空白板.md')).toBe(true)
    expect(await noteBlank(v, '项目/只有标题.md')).toBe(true)
    expect((await contentOf(v, '项目/带图.md'))?.images).toBe(1)
  })
})

describe('删、整篇覆盖前先问：画布笔记自己的工具', () => {
  it('note_delete：有手写的白板、带图的笔记、装着它们的文件夹要问；空的、普通的不问', async () => {
    const v = vaultWith(SAMPLE)
    expect(await gate.toolHit(v, 'note_delete', {}, '项目/手写白板.md')).toEqual({ kind: 'delete', notes: [{ path: '项目/手写白板.md', said: '手写 4 笔' }] })
    expect((await gate.toolHit(v, 'note_delete', {}, '项目/带图.md'))?.notes[0]?.said).toBe('图片 1 张')
    expect((await gate.toolHit(v, 'note_delete', {}, '项目'))?.notes.map((n) => n.path).sort()).toEqual(['项目/两张卡.md', '项目/带图.md', '项目/手写白板.md'])
    expect(await gate.toolHit(v, 'note_delete', {}, '项目/空白板.md')).toBeNull()
    expect(await gate.toolHit(v, 'note_delete', {}, '项目/普通.md')).toBeNull()
  })

  it('note_write：整篇换有手写的要问；带图的只在新的里面图没了时问；加在末尾不问', async () => {
    const v = vaultWith(SAMPLE)
    expect((await gate.toolHit(v, 'note_write', { text: '# svm\n\n新的' }, '收件箱/svm.md'))?.kind).toBe('replace')
    expect(await gate.toolHit(v, 'note_write', { text: '加一句', mode: 'append' }, '收件箱/svm.md')).toBeNull()
    expect((await gate.toolHit(v, 'note_write', { text: '# 带图\n\n全换了' }, '项目/带图.md'))?.notes[0]?.said).toBe('图片 1 张')
    expect(await gate.toolHit(v, 'note_write', { text: '# 带图\n\n![](../附件/项目/带图/a.png)\n\n改了字' }, '项目/带图.md')).toBeNull()
    expect(await gate.toolHit(v, 'note_write', { text: '# 普通\n\n全换了' }, '项目/普通.md')).toBeNull()
  })

  it('问过的：同一轮自己带 confirmed 不算；下一轮带 confirmed 才放行，放行一次就忘；点「拒绝」全忘', async () => {
    const v = vaultWith(SAMPLE)
    const hit = (await gate.toolHit(v, 'note_delete', {}, '项目/手写白板.md'))!
    expect(gate.passAsked(1, hit, false)).toBe(false)
    expect(gate.passAsked(1, hit, true)).toBe(false)
    expect(gate.passAsked(2, hit, false)).toBe(false)
    expect(gate.passAsked(3, hit, true)).toBe(true)
    expect(gate.passAsked(4, hit, true)).toBe(false)
    gate.forgetAsked()
    expect(gate.passAsked(5, hit, true)).toBe(false)
    expect(gate.hitAsk(hit, true)).toMatch(/问用户一句「要我删除《手写白板》吗？上面有手写 4 笔」，然后停下.*confirmed: true/)
    expect(gate.hitLabel(hit)).toBe('删除《手写白板》（手写 4 笔）')
    gate.forgetAsked()
  })
})

describe('删、整篇覆盖前先问：全能模式下命令行自己的那一步', () => {
  const kinds = async (v: InstanceType<typeof Vault>, tool: string, input: Record<string, unknown>) => (await gate.stepHit(v, tool, input))?.kind ?? null

  it('Bash：rm 有手写的白板、rm -rf 装着它的文件夹、rm 它的笔迹文件、git rm、find -delete 判删除；rm 普通笔记、库外的放行', async () => {
    const v = vaultWith(SAMPLE)
    expect(await kinds(v, 'Bash', { command: "rm '项目/手写白板.md'" })).toBe('delete')
    expect(await kinds(v, 'Bash', { command: 'cd 项目 && rm -f 手写白板.md' })).toBe('delete')
    expect(await kinds(v, 'Bash', { command: 'rm -rf 项目' })).toBe('delete')
    expect(await kinds(v, 'Bash', { command: 'rm "附件/项目/手写白板/笔迹.ink"' })).toBe('delete')
    expect(await kinds(v, 'Bash', { command: 'git rm -q 收件箱/svm.md' })).toBe('delete')
    expect(await kinds(v, 'Bash', { command: 'find 收件箱 -name "*.md" -delete' })).toBe('delete')
    expect(await kinds(v, 'Bash', { command: 'rm 项目/普通.md 项目/空白板.md' })).toBeNull()
    expect(await kinds(v, 'Bash', { command: 'rm /tmp/x.md' })).toBeNull()
    expect(await kinds(v, 'Bash', { command: 'ls 项目 && cat 项目/手写白板.md' })).toBeNull()
  })

  it('Bash：> 重定向、mv / cp 盖到有手写的白板上判替换；>> 接在后面、挪进文件夹没撞名的放行', async () => {
    const v = vaultWith(SAMPLE)
    expect(await kinds(v, 'Bash', { command: "echo '# svm' > 收件箱/svm.md" })).toBe('replace')
    expect(await kinds(v, 'Bash', { command: 'mv 项目/普通.md 项目/手写白板.md' })).toBe('replace')
    expect(await kinds(v, 'Bash', { command: 'cp 项目/普通.md 收件箱/svm.md' })).toBe('replace')
    expect(await kinds(v, 'Bash', { command: 'echo x >> 收件箱/svm.md' })).toBeNull()
    expect(await kinds(v, 'Bash', { command: 'mv 项目/普通.md 收件箱' })).toBeNull()
  })

  it('Write 盖掉有手写的白板判替换；Write 普通笔记、新文件放行；Edit 删掉图片、删掉挂着手写的卡判替换，别的改字放行；diff 也认', async () => {
    const v = vaultWith(SAMPLE)
    const abs = (p: string) => join(v.root, p)
    expect(await kinds(v, 'Write', { file_path: abs('项目/手写白板.md'), content: '# 整理好了\n' })).toBe('replace')
    expect(await kinds(v, 'Write', { file_path: abs('项目/普通.md'), content: '# 普通\n' })).toBeNull()
    expect(await kinds(v, 'Write', { file_path: abs('项目/新的.md'), content: '# 新的\n' })).toBeNull()
    expect(await kinds(v, 'Edit', { file_path: abs('项目/带图.md'), old_string: '![](../附件/项目/带图/a.png)\n\n一段字', new_string: '一段字' })).toBe('replace')
    expect(await kinds(v, 'Edit', { file_path: abs('项目/带图.md'), old_string: '一段字', new_string: '两段字' })).toBeNull()
    expect(await kinds(v, 'Edit', { file_path: abs('项目/两张卡.md'), old_string: '<!-- card id=d2 x=900 y=600 ink=1 -->\n乙', new_string: '乙' })).toBe('replace')
    expect(await kinds(v, 'Edit', { file_path: abs('项目/两张卡.md'), old_string: '甲', new_string: '甲甲' })).toBeNull()
    expect(await kinds(v, 'Edit', { file_path: abs('项目/带图.md'), diff: '--- a\n+++ b\n@@ -1,3 +1,1 @@\n-![](../附件/项目/带图/a.png)\n+没图了\n' })).toBe('replace')
  })

  it('Mac 桌面（contentStepGate）：这一轮不放行、回「先问」那句并记下这一步；下一轮同一步放行；没有手写的照旧放行', async () => {
    const v = vaultWith(SAMPLE)
    const asked: string[] = []
    const first = contentStepGate(v.root, 11, (id, hit) => asked.push(`${id} ${hit.kind} ${gate.hitLabel(hit)}`))
    const rm = { command: 'rm 收件箱/svm.md' }
    expect(await first('Bash', rm, 'c1')).toMatch(/问用户一句「要我删除《svm》吗？上面有手写 4 笔」，然后停下/)
    expect(await first('Bash', rm, 'c2')).not.toBeNull()
    expect(await first('Bash', { command: 'rm 项目/普通.md' }, 'c3')).toBeNull()
    expect(asked).toEqual(['11-c1 delete 删除《svm》（手写 4 笔）', '11-c2 delete 删除《svm》（手写 4 笔）'])
    expect(await contentStepGate(v.root, 12, () => undefined)('Bash', rm, 'c1')).toBeNull()
    gate.forgetAsked()
  })

  it('手机全能模式（stepGate）：Write 盖掉有手写的白板当场问（替换），rm 普通文件照旧问删除；Write 普通笔记不问', async () => {
    const v = vaultWith(SAMPLE)
    const asks: string[] = []
    const g = stepGate(v.root, 7, async (s) => (asks.push(`${s.kind} ${s.label}`), false), () => '用户没同意')
    expect(await g('Write', { file_path: join(v.root, '项目/手写白板.md'), content: '' }, 'w1')).toBe('用户没同意')
    expect(await g('Bash', { command: 'rm 项目/普通.md' }, 'r1')).toBe('用户没同意')
    expect(await g('Bash', { command: 'rm 收件箱/svm.md' }, 'r2')).toBe('用户没同意')
    expect(await g('Write', { file_path: join(v.root, '项目/普通.md'), content: '' }, 'w2')).toBeNull()
    expect(asks).toEqual(['replace 等你点头：替换《手写白板》（手写 4 笔）', 'delete 等你点头：删除 rm 项目/普通.md', 'delete 等你点头：删除《svm》（手写 4 笔）'])
  })
})
