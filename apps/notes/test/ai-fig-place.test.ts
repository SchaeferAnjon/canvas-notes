// AI 的图存到哪（task-009pm）：一条规则 figHome（图属于的那篇旁边，没有笔记或那篇在收件箱的进「AI 图」）；
// 嵌在普通笔记里的图在目录树里挂到那篇下面（listEntries 的 vizOf → buildTree）；挪那篇时图跟着走（moveMany），别的笔记里的链接跟着改
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { figEmbeds, figHome, FIG_FOLDER } from '../src/shared/ai-fig'
import { buildTree, type TreeNode } from '../src/shared/files'
import { listEntries } from '../src/main/files'
import { moveMany } from '../src/main/folder-ops'
import { Vault } from '../src/main/vault'

const roots: string[] = []
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true })
})
const g = (root: string, ...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' })
function vaultWith(files: Record<string, string>) {
  const base = mkdtempSync(join(tmpdir(), 'cn-009pm-'))
  roots.push(base)
  const root = join(base, '库')
  execFileSync('git', ['init', '-q', '-b', 'main', root])
  g(root, 'config', 'user.name', 'T')
  g(root, 'config', 'user.email', 't@example.com')
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), t)
  }
  g(root, 'add', '-A')
  g(root, 'commit', '-q', '-m', '样本')
  return { root, v: new Vault(root) }
}

describe('figHome：图存到哪', () => {
  it('挂着笔记：存在那篇旁边；库最外层的笔记存在最外层', () => {
    expect(figHome('情绪识别 Emo/Emo-14 笔记.md')).toBe('情绪识别 Emo')
    expect(figHome('课程/ml/第3讲 笔记.md')).toBe('课程/ml')
    expect(figHome('随手.md')).toBe('')
  })
  it('没挂笔记、或那篇在收件箱（含收件箱里的子文件夹）：进「AI 图」，不进收件箱', () => {
    expect(FIG_FOLDER).toBe('AI 图')
    expect(figHome(null)).toBe('AI 图')
    expect(figHome('收件箱/和 AI 聊：SVM.md')).toBe('AI 图')
    expect(figHome('收件箱/草稿/a.md')).toBe('AI 图')
    // 名字只是以「收件箱」开头的文件夹不算
    expect(figHome('收件箱2/a.md')).toBe('收件箱2')
  })
})

describe('figEmbeds：笔记里嵌着的同一个文件夹里的图', () => {
  it('认 ![…](x.html)（含 %20、<尖括号>）；不认普通链接、别的文件夹里的、图片', () => {
    const note = 'Emo/Emo-14 笔记.md'
    const text = [
      '![可视化 · 跳三下](跳三下留下的加速度.html)',
      '> ![可视化 · 减去开头](减去开头之后再比较.html)',
      '![可视化 · 皮肤电](<皮肤电 全程.html>)',
      '![可视化 · 编码](SVM%20的马路.html)',
      '[只是链接](链接的.html)',
      '![别处](../实验/别处.html)',
      '![图](附件/a.png)',
      '![可视化 · 跳三下](跳三下留下的加速度.html)',
    ].join('\n\n')
    expect(figEmbeds(text, note)).toEqual(['Emo/跳三下留下的加速度.html', 'Emo/减去开头之后再比较.html', 'Emo/皮肤电 全程.html', 'Emo/SVM 的马路.html'])
    expect(figEmbeds('没有链接', note)).toEqual([])
  })
})

const find = (nodes: TreeNode[], path: string): TreeNode | null => {
  for (const n of nodes) {
    if (n.path === path) return n
    const hit = find(n.children, path)
    if (hit) return hit
  }
  return null
}

describe('目录树：记进笔记的图挂在那篇下面', () => {
  it('嵌在普通笔记里、同一个文件夹的 .html 挂到那篇下面；没人嵌的、别的文件夹里的照旧', async () => {
    const { root } = vaultWith({
      'Emo/Emo-01 实验设计.md': '# Emo-01\n',
      'Emo/Emo-14 笔记.md': '# Emo-14\n\n> ![可视化 · 跳三下](跳三下留下的加速度.html)\n\n![可视化 · 减去开头](减去开头之后再比较.html)\n',
      'Emo/跳三下留下的加速度.html': '<!doctype html><title>跳三下</title>',
      'Emo/减去开头之后再比较.html': '<!doctype html><title>减去开头</title>',
      'Emo/没人嵌的.html': '<!doctype html><title>x</title>',
      'AI 图/老图.html': '<!doctype html><title>老图</title>',
      '收件箱/旧的.html': '<!doctype html><title>旧</title>',
    })
    const files = await listEntries(root)
    expect(files.find((f) => f.path === 'Emo/跳三下留下的加速度.html')?.vizOf).toBe('Emo/Emo-14 笔记.md')
    expect(files.find((f) => f.path === 'Emo/减去开头之后再比较.html')?.vizOf).toBe('Emo/Emo-14 笔记.md')
    expect(files.find((f) => f.path === 'Emo/没人嵌的.html')?.vizOf).toBeUndefined()
    const tree = buildTree(files, { hang: true })
    const note = find(tree, 'Emo/Emo-14 笔记.md')!
    expect(note.children.map((c) => [c.path, c.hung])).toEqual([
      ['Emo/减去开头之后再比较.html', 'viz'],
      ['Emo/跳三下留下的加速度.html', 'viz'],
    ])
    // 文件夹最上面不再散着这两张
    const dir = find(tree, 'Emo')!
    expect(dir.children.map((c) => c.path).sort()).toEqual(['Emo/Emo-01 实验设计.md', 'Emo/Emo-14 笔记.md', 'Emo/没人嵌的.html'])
    // 以前存在「AI 图」、收件箱里的老图照旧列着、不挪
    expect(find(tree, 'AI 图/老图.html')).not.toBeNull()
    expect(find(tree, '收件箱/旧的.html')).not.toBeNull()

    // 笔记改了（拿掉一张图）：按修改时间重读，那张不再挂着
    writeFileSync(join(root, 'Emo/Emo-14 笔记.md'), '# Emo-14\n\n![可视化 · 减去开头](减去开头之后再比较.html)\n')
    const { utimesSync } = await import('node:fs')
    utimesSync(join(root, 'Emo/Emo-14 笔记.md'), new Date(), new Date(Date.now() + 5000))
    const again = await listEntries(root)
    expect(again.find((f) => f.path === 'Emo/跳三下留下的加速度.html')?.vizOf).toBeUndefined()
    expect(again.find((f) => f.path === 'Emo/减去开头之后再比较.html')?.vizOf).toBe('Emo/Emo-14 笔记.md')
  })

  it('两篇都嵌着同一张：挂在名字排前面的那篇下面', async () => {
    const { root } = vaultWith({
      'Emo/a 笔记.md': '![可视化 · 图](图.html)\n',
      'Emo/b 笔记.md': '![可视化 · 图](图.html)\n',
      'Emo/图.html': '<!doctype html>',
    })
    expect((await listEntries(root)).find((f) => f.path === 'Emo/图.html')?.vizOf).toBe('Emo/a 笔记.md')
  })
})

describe('挪笔记：挂着的图跟着走', () => {
  it('挪进别的文件夹：图一起挪、链接还通，别的笔记里指向图的链接跟着改，一次提交', async () => {
    const { root, v } = vaultWith({
      'Emo/Emo-14 笔记.md': '# Emo-14\n\n![可视化 · 跳三下](跳三下留下的加速度.html)\n\n[[Emo-01]]，[实验设计](Emo-01.md)\n',
      'Emo/Emo-01.md': '# Emo-01\n',
      'Emo/跳三下留下的加速度.html': '<!doctype html><title>跳三下</title>',
      '汇总.md': '看 [跳三下](Emo/跳三下留下的加速度.html)\n',
    })
    const n = Number(g(root, 'rev-list', '--count', 'HEAD').trim())
    const r = await moveMany(v, ['Emo/Emo-14 笔记.md'], '实验')
    expect(r.moves.map((m) => [m.from, m.to])).toEqual([
      ['Emo/Emo-14 笔记.md', '实验/Emo-14 笔记.md'],
      ['Emo/跳三下留下的加速度.html', '实验/跳三下留下的加速度.html'],
    ])
    expect(existsSync(join(root, '实验/跳三下留下的加速度.html'))).toBe(true)
    expect(existsSync(join(root, 'Emo/跳三下留下的加速度.html'))).toBe(false)
    expect(readFileSync(join(root, '实验/Emo-14 笔记.md'), 'utf8')).toContain('![可视化 · 跳三下](跳三下留下的加速度.html)')
    expect(readFileSync(join(root, '汇总.md'), 'utf8')).toContain('(实验/跳三下留下的加速度.html)')
    // 它自己指向旧文件夹里别的笔记的相对链接改到新位置
    expect(readFileSync(join(root, '实验/Emo-14 笔记.md'), 'utf8')).toContain('[实验设计](../Emo/Emo-01.md)')
    expect(Number(g(root, 'rev-list', '--count', 'HEAD').trim())).toBe(n + 1)
    expect(g(root, 'status', '--porcelain').trim()).toBe('')
    // 挪过去以后在新文件夹里照样挂在那篇下面
    const files = await listEntries(root)
    expect(files.find((f) => f.path === '实验/跳三下留下的加速度.html')?.vizOf).toBe('实验/Emo-14 笔记.md')
  })

  it('同一个文件夹里名字排前面的那篇也嵌着这张：挪后面这篇时图留下（树里它挂在前面那篇下面）', async () => {
    const { root, v } = vaultWith({
      'Emo/a 笔记.md': '![可视化 · 图](图.html)\n',
      'Emo/b 笔记.md': '![可视化 · 图](图.html)\n',
      'Emo/图.html': '<!doctype html>',
    })
    await moveMany(v, ['Emo/b 笔记.md'], '实验')
    expect(existsSync(join(root, 'Emo/图.html'))).toBe(true)
    expect(readFileSync(join(root, '实验/b 笔记.md'), 'utf8')).toContain('(../Emo/图.html)')
  })

  it('去处已经有同名的笔记和图：和单篇笔记一样存成「X 2」，挂着的图也换成空名字，链接跟着改，照样挂在下面', async () => {
    const { root, v } = vaultWith({
      'Emo/Emo-14 笔记.md': '# Emo-14\n\n![可视化 · 图](图.html)\n',
      'Emo/图.html': '<!doctype html><title>新</title>',
      '实验/Emo-14 笔记.md': '# 实验里那篇\n',
      '实验/图.html': '<!doctype html><title>旧</title>',
      '汇总.md': '看 [图](Emo/图.html)\n',
    })
    const r = await moveMany(v, ['Emo/Emo-14 笔记.md'], '实验')
    expect(r.moves.map((m) => [m.from, m.to])).toEqual([
      ['Emo/Emo-14 笔记.md', '实验/Emo-14 笔记 2.md'],
      ['Emo/图.html', '实验/图 2.html'],
    ])
    // 原来那两份没被盖掉
    expect(readFileSync(join(root, '实验/Emo-14 笔记.md'), 'utf8')).toBe('# 实验里那篇\n')
    expect(readFileSync(join(root, '实验/图.html'), 'utf8')).toContain('旧')
    expect(readFileSync(join(root, '实验/图 2.html'), 'utf8')).toContain('新')
    const moved = readFileSync(join(root, '实验/Emo-14 笔记 2.md'), 'utf8')
    expect(figEmbeds(moved, '实验/Emo-14 笔记 2.md')).toEqual(['实验/图 2.html'])
    expect(figEmbeds(readFileSync(join(root, '汇总.md'), 'utf8').replace('[图]', '![图]'), '汇总.md')).toEqual([])
    expect(readFileSync(join(root, '汇总.md'), 'utf8')).toMatch(/\(实验\/图(%20| )2\.html\)|\(<实验\/图 2\.html>\)/)
    expect(g(root, 'status', '--porcelain').trim()).toBe('')
    const files = await listEntries(root)
    expect(files.find((f) => f.path === '实验/图 2.html')?.vizOf).toBe('实验/Emo-14 笔记 2.md')
  })
})
