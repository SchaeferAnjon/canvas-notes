/**
 * 读到哪.json 的两个写的地方共用一个队、读到半截不写（main/read-at-file.ts，复查第 7 条），以前写进 .git/info/exclude 的那一行去掉
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { parseReadFile, putReadAt, READ_AT_FILE, withPdfReadAt, withWebReadAt } from '@cn/format'
import { unexcludeReadAt } from '@cn/git'
import { inReadAtTurn, ReadAtUnreadable, readReadAtFile } from '../src/main/read-at-file'

let root: string
let file: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cn-readat-'))
  file = join(root, READ_AT_FILE)
  mkdirSync(join(root, '.canvas-notes'), { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const web = (text: string) => ({ url: 'https://zh.d2l.ai/a.html', text, before: '', after: '', ratio: 0.3, at: '2026-12-10T01:00:00.000Z' })

it('网页那边和 PDF 那边同时写：排同一个队，谁都不把对方刚写的盖掉（以前各排各的，后写的带着旧的另一半）', async () => {
  writeFileSync(file, withPdfReadAt(null, {}))
  const slow = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const pdf = inReadAtTurn(async () => {
    const { text, file: f } = await readReadAtFile(file)
    await slow(80)
    writeFileSync(file, withPdfReadAt(text, putReadAt(f.files, '论文/a.pdf', 'canvas-notes', { page: 5, now: 1000 })))
  })
  const webWrite = inReadAtTurn(async () => {
    const { text, file: f } = await readReadAtFile(file)
    writeFileSync(file, withWebReadAt(text, { ...f.web, 'https://zh.d2l.ai/': web('索引和切片') }))
  })
  await Promise.all([pdf, webWrite])
  const now = parseReadFile(readFileSync(file, 'utf8'))
  expect(now.files['论文/a.pdf']?.page).toBe(5)
  expect(now.web['https://zh.d2l.ai/']?.text).toBe('索引和切片')
})

it('读到写了一半的 JSON：重读几次还是半截就报 ReadAtUnreadable（这次不写），不当成空文件', async () => {
  const full = withWebReadAt(withPdfReadAt(null, { '论文/a.pdf': { page: 3, at: 1, by: 'canvas-notes' } }), { 'https://zh.d2l.ai/': web('x') })
  writeFileSync(file, full.slice(0, 40))
  await expect(readReadAtFile(file)).rejects.toBeInstanceOf(ReadAtUnreadable)
  // 别的程序一会儿写完了：重读拿到完整的
  setTimeout(() => writeFileSync(file, full), 60)
  writeFileSync(file, full.slice(0, 40))
  expect((await readReadAtFile(file)).file.files['论文/a.pdf']?.page).toBe(3)
  // 没有文件、空文件：当空的
  rmSync(file)
  expect((await readReadAtFile(file)).file).toEqual({ files: {}, web: {} })
})

it('以前写进 .git/info/exclude 的读到哪.json 那一行去掉，别的行原样', () => {
  mkdirSync(join(root, '.git', 'info'), { recursive: true })
  writeFileSync(join(root, '.git', 'info', 'exclude'), `# 注释\n*.tmp\n/${READ_AT_FILE}\n/.canvas-notes/回收/\n`)
  unexcludeReadAt(root)
  expect(readFileSync(join(root, '.git', 'info', 'exclude'), 'utf8')).toBe('# 注释\n*.tmp\n/.canvas-notes/回收/\n')
  unexcludeReadAt(root)
  expect(readFileSync(join(root, '.git', 'info', 'exclude'), 'utf8')).toBe('# 注释\n*.tmp\n/.canvas-notes/回收/\n')
})
