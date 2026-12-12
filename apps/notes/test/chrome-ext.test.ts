// 官方 Chrome 扩展程序（task-katl3）：交来的东西怎么查、「这一页对应哪篇」、扩展程序文件夹是不是最新打包的、清单里的编号和权限
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { CHROME_EXT_ID, CHROME_EXT_PORT, checkItem, lineMd } from '../src/shared/chrome-ext'
import { pageNotes, pairedFor } from '../src/shared/page-notes'
import { execFileSync } from 'node:child_process'

// 打一份到临时文件夹（单独起一个 node 跑：vitest 里的环境变量会让打包结果和命令行打的不一样）
const OUT = mkdtempSync(join(tmpdir(), 'cn-chrome-ext-test-'))
afterAll(() => rmSync(OUT, { recursive: true, force: true }))

const png = Buffer.from('fake png').toString('base64')

describe('扩展程序交来的一条', () => {
  test('五种都认，多余的字段丢掉', () => {
    expect(checkItem({ kind: 'page', url: 'https://a.example/x', title: ' 标题 ', markdown: '正文', dest: null, extra: 1 })).toEqual({ kind: 'page', url: 'https://a.example/x', title: '标题', markdown: '正文', dest: null })
    expect(checkItem({ kind: 'sel', url: 'https://a.example/x', title: 't', sel: { text: '一段', md: '一段', head: '小标题' }, dest: { dir: '收件箱' } })).toMatchObject({ sel: { text: '一段', md: '一段', head: '小标题' }, dest: { dir: '收件箱' } })
    expect(checkItem({ kind: 'line', url: 'https://a.example/x', title: 't', sel: { text: '一段' }, note: '  想法 ', dest: { note: '阅读/书.md' } })).toMatchObject({ note: '想法', dest: { note: '阅读/书.md' } })
    expect(checkItem({ kind: 'shot', url: 'https://a.example/x', title: 't', png, dest: null }).kind).toBe('shot')
    expect(checkItem({ kind: 'moment', url: 'https://www.youtube.com/watch?v=abc', title: 't', t: 42.5, jpeg: png, duration: 600, dest: null })).toMatchObject({ t: 42.5, duration: 600 })
  })
  test('不对的一律拒绝：不是网页、路径跳出库、空的选区、坏的图', () => {
    expect(() => checkItem({ kind: 'page', url: 'file:///etc/passwd', title: '', markdown: '', dest: null })).toThrow()
    expect(() => checkItem({ kind: 'page', url: 'javascript:alert(1)', title: '', markdown: '', dest: null })).toThrow()
    expect(() => checkItem({ kind: 'sel', url: 'https://a.example', title: '', sel: { text: '  ' }, dest: null })).toThrow()
    expect(() => checkItem({ kind: 'sel', url: 'https://a.example', title: '', sel: { text: 'x' }, dest: { note: '../外面.md' } })).toThrow()
    expect(() => checkItem({ kind: 'sel', url: 'https://a.example', title: '', sel: { text: 'x' }, dest: { dir: '/Users' } })).toThrow()
    expect(() => checkItem({ kind: 'shot', url: 'https://a.example', title: '', png: 'not base64!', dest: null })).toThrow()
    expect(() => checkItem({ kind: 'moment', url: 'https://a.example', title: '', t: -1, jpeg: png, dest: null })).toThrow()
    expect(() => checkItem({ kind: 'nope', url: 'https://a.example' })).toThrow()
  })
  test('划线：剪下的一段下面空一行写想法，没写想法就只有那一段', () => {
    expect(lineMd('> 一段\n—— [来源](https://a)', '想法')).toBe('> 一段\n—— [来源](https://a)\n\n想法')
    expect(lineMd('> 一段\n—— [来源](https://a)', '  ')).toBe('> 一段\n—— [来源](https://a)')
  })
})

describe('这一页对应哪篇（地址框小牌、剪藏小窗、Chrome 扩展程序共用）', () => {
  const pairs: [string, string][] = [
    ['阅读/d2l.md', 'https://zh.d2l.ai/'],
    ['阅读/只这一页.md', 'https://b.example/a/page.html'],
    ['视频/某视频.md', 'https://www.youtube.com/watch?v=abc'],
  ]
  test('网站配对认整个网站；只这一页的只认那一页；视频只认那个视频（带时间也认）', () => {
    expect(pairedFor('https://zh.d2l.ai/chapter/x.html#s1', pairs)).toEqual(['阅读/d2l.md'])
    expect(pairedFor('https://b.example/a/page.html#x', pairs)).toEqual(['阅读/只这一页.md'])
    expect(pairedFor('https://b.example/a/other.html', pairs)).toEqual([])
    expect(pairedFor('https://www.youtube.com/watch?v=abc&t=42', pairs)).toEqual(['视频/某视频.md'])
    expect(pairedFor('https://www.youtube.com/watch?v=zzz', pairs)).toEqual([])
  })
  test('配对的在前，剪藏来的在后，不重复', () => {
    expect(pageNotes('https://zh.d2l.ai/x', pairs, ['收件箱/剪的.md', '阅读/d2l.md'])).toEqual(['阅读/d2l.md', '收件箱/剪的.md'])
  })
})

describe('扩展程序文件夹', () => {
  test('打得出来：清单、后台、网页脚本、小窗、图标都在；网页脚本里没有 electron', () => {
    execFileSync(process.execPath, [join(__dirname, '../scripts/build-chrome-ext.mjs'), '--out', OUT], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' } })
    for (const f of ['manifest.json', 'sw.js', 'content.js', 'popup.js', 'popup.css', 'popup.html', 'icons/16.png', 'icons/128.png']) expect(existsSync(join(OUT, f)), f).toBe(true)
    expect(readFileSync(join(OUT, 'content.js'), 'utf8')).not.toMatch(/require\(["']electron["']\)/)
  }, 120_000)
  test('清单：公钥算出来就是软件认的编号；权限只有这几样；版本跟软件一样', () => {
    const m = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'))
    const hex = createHash('sha256').update(Buffer.from(m.key, 'base64')).digest('hex').slice(0, 32)
    expect([...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')).toBe(CHROME_EXT_ID)
    expect(m.manifest_version).toBe(3)
    expect(m.permissions.sort()).toEqual(['activeTab', 'alarms', 'scripting', 'storage', 'unlimitedStorage'])
    expect(m.host_permissions).toEqual(['<all_urls>'])
    expect(m.version).toBe(JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf8')).version)
    expect(CHROME_EXT_PORT).not.toBe(8765)
    expect(CHROME_EXT_PORT).not.toBe(27485)
  })
})
