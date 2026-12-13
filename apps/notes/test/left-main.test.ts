// 主进程改 .canvas-notes/左栏.json、置顶.json 的几处（界面交来的操作、文件夹改名挪走时跟着换、历史里放回）同时来：
// 每一处都在前一处写完的上面改，一处的改动不被另一处读到的旧文件盖掉（task-98vlt）。
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeLeft, doLeft, readLeft, relookAll } from '../src/main/left'
import { pinNote, readPins, repin, repinAll } from '../src/main/pins'
import { Vault } from '../src/main/vault'
import { defaultLeft, LEFT_FILE, leftJson, putLeft } from '../src/shared/left'
import { PINS_FILE } from '../src/shared/sidebar'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, shell: {} }))

let root: string
let v: Vault
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cn-left-main-'))
  mkdirSync(join(root, '.canvas-notes'))
  v = new Vault(root)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const onDisk = () => JSON.parse(readFileSync(join(root, LEFT_FILE), 'utf8')) as { 左边: string[]; 图标: Record<string, unknown> }

describe('左栏.json：几处同时改', () => {
  it('两个文件夹同时挪走（AI 一次挪两个）：两处的新路径都留下', async () => {
    let c = putLeft(putLeft(defaultLeft(), '写作/游记'), '生活/旅行')
    c = { ...c, looks: { '写作/游记': { icon: 'edit' }, '生活/旅行': { color: 'green' } } }
    writeFileSync(join(root, LEFT_FILE), leftJson(c))
    await Promise.all([
      relookAll(v, (p) => (p === '写作/游记' ? '写作/旅途' : undefined)),
      relookAll(v, (p) => (p === '生活/旅行' ? '生活/出门' : undefined)),
    ])
    const d = onDisk()
    expect(d.左边).toEqual(expect.arrayContaining(['写作/旅途', '生活/出门']))
    expect(d.左边).not.toContain('写作/游记')
    expect(d.左边).not.toContain('生活/旅行')
    expect(Object.keys(d.图标).sort()).toEqual(['生活/出门', '写作/旅途'].sort())
  })

  it('界面连发几个操作（点得快）：一个个照做，都在', async () => {
    await Promise.all([doLeft(v, { op: 'put', folder: '写作/游记', before: null }), doLeft(v, { op: 'put', folder: '生活/旅行', before: null }), doLeft(v, { op: 'look', folder: '写作/游记', look: { icon: 'edit' } }), doLeft(v, { op: 'look', folder: '写作/游记', look: { color: 'orange' } })])
    expect(onDisk().左边.slice(-2)).toEqual(['写作/游记', '生活/旅行'])
    expect(onDisk().图标).toEqual({ '写作/游记': { icon: 'edit', color: 'orange' } })
  })

  it('AI 改名文件夹和用户的操作同时到，先后两种顺序：改名换的路径和用户的操作都留下', async () => {
    for (const aiFirst of [true, false]) {
      const c = { ...putLeft(defaultLeft(), '写作/游记'), looks: { '写作/游记': { icon: 'edit' as const } } }
      writeFileSync(join(root, LEFT_FILE), leftJson(c))
      const ai = () => relookAll(v, (p) => (p === '写作/游记' ? '写作/旅途' : undefined))
      const user = () => Promise.all([doLeft(v, { op: 'put', folder: '生活/旅行', before: null }), doLeft(v, { op: 'move', folder: '写作', by: -1 })])
      await Promise.all(aiFirst ? [ai(), user()] : [user(), ai()])
      const d = onDisk()
      expect(d.左边).toContain('写作/旅途')
      expect(d.左边).toContain('生活/旅行')
      expect(d.左边).not.toContain('写作/游记')
      expect(d.左边.indexOf('写作')).toBeLessThan(d.左边.indexOf('周记'))
      expect(d.图标).toEqual({ '写作/旅途': { icon: 'edit' } })
    }
  })

  it('用户操作的那个文件夹已经被 AI 改名了：这一下不做（不把旧路径加回来），改名留下', async () => {
    writeFileSync(join(root, LEFT_FILE), leftJson(putLeft(defaultLeft(), '写作/游记')))
    await relookAll(v, (p) => (p === '写作/游记' ? '写作/旅途' : undefined))
    await doLeft(v, { op: 'take', folder: '写作/游记' })
    await doLeft(v, { op: 'move', folder: '写作/游记', by: 1 })
    expect(onDisk().左边).toContain('写作/旅途')
    expect(onDisk().左边).not.toContain('写作/游记')
  })

  it('不认识的操作不做，报错', async () => {
    await expect(doLeft(v, { op: 'put', folder: '../外面' })).rejects.toThrow()
    await expect(doLeft(v, { op: 'move', folder: '写作', by: 3 })).rejects.toThrow()
    await expect(doLeft(v, { op: 'look', folder: '写作', look: { color: '红色' } })).rejects.toThrow()
  })

  it('改了等于没改不写；还是默认的样子也不建文件', async () => {
    expect(await relookAll(v, () => undefined)).toBe(false)
    await doLeft(v, { op: 'put', folder: '写作', before: null })
    expect(() => readFileSync(join(root, LEFT_FILE))).toThrow()
    expect((await changeLeft(v, () => null)).wrote).toBe(false)
    expect(await readLeft(v)).toEqual(defaultLeft())
  })
})

describe('置顶.json：几处同时改', () => {
  it('连着置顶两篇：两篇都在', async () => {
    mkdirSync(join(root, '写作'))
    await Promise.all([pinNote(v, '写作/a.md', true), pinNote(v, '写作/b.md', true)])
    expect((await readPins(v)).sort()).toEqual(['写作/a.md', '写作/b.md'])
  })

  it('AI 改名文件夹和用户置顶另一篇同时到：改名换的路径和新置顶的都在', async () => {
    writeFileSync(join(root, PINS_FILE), JSON.stringify(['写作/游记/', '写作/a.md']))
    mkdirSync(join(root, '生活'))
    await Promise.all([repinAll(v, (p) => (p === '写作/游记/' ? '写作/旅途/' : undefined)), pinNote(v, '生活/b.md', true), repin(v, '写作/a.md', '写作/c.md')])
    expect((await readPins(v)).sort()).toEqual(['生活/b.md', '写作/旅途/', '写作/c.md'].sort())
  })

  it('两个文件夹同时改名：两处的置顶都换了路径', async () => {
    writeFileSync(join(root, PINS_FILE), JSON.stringify(['写作/游记/', '生活/旅行/']))
    await Promise.all([
      repinAll(v, (p) => (p === '写作/游记/' ? '写作/旅途/' : undefined)),
      repinAll(v, (p) => (p === '生活/旅行/' ? '生活/出门/' : undefined)),
    ])
    expect((await readPins(v)).sort()).toEqual(['生活/出门/', '写作/旅途/'].sort())
  })
})
