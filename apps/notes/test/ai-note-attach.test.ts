// 记笔记、插进文档拷问题里的图放哪（task-009pm）：照库的附件规矩放进这篇的附件文件夹「附件/<笔记路径>/」（attachmentDir），
// 两个文件夹里的同名笔记各放各的、不互相覆盖；挪笔记时附件跟着走。以前写成「附件/<笔记名>/」的老链接照旧打得开、老文件不挪
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, f: (...a: unknown[]) => unknown) => handlers.set(ch, f) },
  BrowserWindow: { fromWebContents: () => null },
  dialog: {},
  nativeImage: {},
  shell: {},
}))

const { setupAiNote } = await import('../src/main/reading/ai-note')
const { setupPasted } = await import('../src/main/pasted')
const { moveMany } = await import('../src/main/folder-ops')
const { Vault } = await import('../src/main/vault')
const { resolveLink } = await import('@cn/format')

const roots: string[] = []
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true })
})
const g = (root: string, ...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' })

function setup(files: Record<string, string>) {
  const base = mkdtempSync(join(tmpdir(), 'cn-009pm-att-'))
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
  const appDir = join(base, 'app')
  mkdirSync(join(appDir, 'pasted'), { recursive: true })
  setupPasted(appDir)
  const v = new Vault(root)
  setupAiNote({
    vault: () => v,
    readText: async (rel) => (existsSync(v.abs(rel)) ? readFileSync(v.abs(rel), 'utf8') : null),
    send: () => undefined,
    queued: (_n, f) => f(),
  })
  /** 输入框里贴了一张图：放进 pasted/，返回它的名字 */
  const paste = (id: string, bytes: string) => {
    const name = `${id.padEnd(8, '0')}-0000-0000-0000-000000000000.png`
    writeFileSync(join(appDir, 'pasted', name), bytes)
    return name
  }
  return { root, v, paste }
}

const append = (note: string, img: string, msg: number) =>
  handlers.get('ainote:append')!(null, { note, ask: { key: 'file:x.md', msg, q: '这张图讲什么', a: '讲的是皮肤电。', mats: [{ kind: 'image', path: img, src: '贴的图' }] }, place: { heading: '' } }) as Promise<{ note: string; files?: string[] }>

describe('问题里带的图放进这篇的附件文件夹', () => {
  it('两个文件夹里的同名笔记各存一张：各在自己的 附件/<笔记路径>/，互不覆盖，链接各指各的', async () => {
    const { root, paste } = setup({ '甲/学习笔记.md': '# 学习笔记\n', '乙/学习笔记.md': '# 学习笔记\n' })
    const a = paste('aaaaaaaa', 'PNG-甲')
    const b = paste('aaaaaaaa'.replace(/a/g, 'b'), 'PNG-乙')
    await append('甲/学习笔记.md', a, 1)
    await append('乙/学习笔记.md', b, 2)
    const fa = join(root, '附件/甲/学习笔记/aaaaaaaa.png')
    const fb = join(root, '附件/乙/学习笔记/bbbbbbbb.png')
    expect(readFileSync(fa, 'utf8')).toBe('PNG-甲')
    expect(readFileSync(fb, 'utf8')).toBe('PNG-乙')
    // 不再写进只带名字的 附件/学习笔记/
    expect(existsSync(join(root, '附件/学习笔记'))).toBe(false)
    for (const [note, want] of [
      ['甲/学习笔记.md', '附件/甲/学习笔记/aaaaaaaa.png'],
      ['乙/学习笔记.md', '附件/乙/学习笔记/bbbbbbbb.png'],
    ] as const) {
      const text = readFileSync(join(root, note), 'utf8')
      const link = /!\[[^\]]*\]\(([^)]+)\)/.exec(text)?.[1]
      expect(resolveLink(note, decodeURI(link!.replace(/^<|>$/g, '')))).toBe(want)
    }
  })

  it('挪笔记：它的附件跟着走、链接还通；老写法「附件/<笔记名>/」的图照旧打得开、不挪', async () => {
    const { root, v, paste } = setup({
      '甲/学习笔记.md': '# 学习笔记\n\n老图：![老](../附件/学习笔记/old.png)\n',
      '附件/学习笔记/old.png': 'PNG-老',
    })
    await append('甲/学习笔记.md', paste('cccccccc', 'PNG-新'), 3)
    await moveMany(v, ['甲/学习笔记.md'], '丙')
    expect(readFileSync(join(root, '附件/丙/学习笔记/cccccccc.png'), 'utf8')).toBe('PNG-新')
    expect(existsSync(join(root, '附件/甲/学习笔记'))).toBe(false)
    // 老文件不挪，链接照旧指着它
    expect(readFileSync(join(root, '附件/学习笔记/old.png'), 'utf8')).toBe('PNG-老')
    const text = readFileSync(join(root, '丙/学习笔记.md'), 'utf8')
    const links = [...text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => resolveLink('丙/学习笔记.md', decodeURI(m[1]!.replace(/^<|>$/g, ''))))
    expect(links).toEqual(['附件/学习笔记/old.png', '附件/丙/学习笔记/cccccccc.png'])
  })
})
