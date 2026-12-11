// 大 GIF 转成视频（task-va5o6）：读 GIF 的帧数和时长（照浏览器的认法）；转好的 MP4 换下 GIF：链接都改、GIF 进废纸篓、提交一次；
// 中途不成时笔记、GIF 都不动；库里大于 20 MB 的文件列得出来；推送前的大文件提醒把是哪几个文件交出去（有 GIF 的那句带「转换」）
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bigGif } from '../e2e/fixtures/gif'
import { gifDelay, gifDuration, gifInfo } from '../src/shared/gif-info'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, shell: {}, app: { getPath: () => tmpdir() } }))

const { largeFiles, swapGif } = await import('../src/main/big-gif')
const { testTrash } = await import('../src/main/folder-ops')
const { warnLargeFiles } = await import('../src/main/large-files')
const { Vault } = await import('../src/main/vault')

const git = (root: string, args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@e', ...args], { encoding: 'utf8' }).trim()

describe('读 GIF', () => {
  it('帧数、宽高、每帧时长、透明：和画的一样', () => {
    const g = gifInfo(bigGif({ width: 32, height: 20, frames: 7, delayCs: 4, transparent: true }))
    expect([g.width, g.height, g.delays.length, gifDuration(g), g.transparent]).toEqual([32, 20, 7, 280, true])
  })
  it('写着 0、1（≤ 10 毫秒）的帧照浏览器按 100 毫秒放', () => {
    expect([gifDelay(0), gifDelay(1), gifDelay(2), gifDelay(10)]).toEqual([100, 100, 20, 100])
    expect(gifInfo(bigGif({ width: 8, height: 8, frames: 3, delayCs: 0 })).delays).toEqual([100, 100, 100])
  })
  it('少了结尾 0x3B 照样读；不是 GIF、半截的报错', () => {
    const b = bigGif({ width: 8, height: 8, frames: 2 })
    expect(gifInfo(b.subarray(0, b.length - 1)).delays.length).toBe(2)
    expect(() => gifInfo(Buffer.from('\x89PNG\r\n'))).toThrow('不是 GIF')
    expect(() => gifInfo(b.subarray(0, 900))).toThrow('GIF 不完整')
  })
})

let base: string
let root: string
let trash: string
const put = (f: string, data: string | Buffer) => {
  mkdirSync(dirname(join(root, f)), { recursive: true })
  writeFileSync(join(root, f), data)
}
/** 像 MP4 的几个字节（swapGif 只看 ftyp） */
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(40, 7)])
const NOTE = '# 课\n\n![演示|300](附件/课/演示.gif)\n\n别的字。\n'
const BOARD = '---\ntype: board\n---\n# 白板\n\n<!-- card id=a1 x=10 y=20 -->\n![[演示.gif]]\n'

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'cn-gif-'))
  root = join(base, '库')
  trash = join(base, 'trash')
  mkdirSync(trash, { recursive: true })
  mkdirSync(root, { recursive: true })
  git(root, ['init', '-q', '-b', 'main'])
  put('课.md', NOTE)
  put('白板.md', BOARD)
  put('附件/课/演示.gif', bigGif({ width: 16, height: 16, frames: 3 }))
  put('无关.md', '# 无关\n\n![](附件/别的.png)\n')
  git(root, ['add', '-A'])
  git(root, ['commit', '-q', '-m', '样本'])
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('转好的 MP4 换下 GIF', () => {
  it('MP4 存在 GIF 旁边，两篇的链接都换（宽度留着），GIF 进废纸篓，只提交一次，库是干净的', async () => {
    const v = new Vault(root)
    const before = Number(git(root, ['rev-list', '--count', 'HEAD']))
    const r = await swapGif(v, '附件/课/演示.gif', MP4, testTrash(trash))
    expect(r.mp4).toBe('附件/课/演示.mp4')
    expect(r.notes.sort()).toEqual(['白板.md', '课.md'])
    expect(readFileSync(join(root, '附件/课/演示.mp4'))).toEqual(MP4)
    expect(existsSync(join(root, '附件/课/演示.gif'))).toBe(false)
    expect(readdirSync(trash).some((f) => f.endsWith('演示.gif'))).toBe(true)
    expect(readFileSync(join(root, '课.md'), 'utf8')).toBe(NOTE.replace('演示.gif', '演示.mp4'))
    expect(readFileSync(join(root, '白板.md'), 'utf8')).toBe(BOARD.replace('演示.gif', '演示.mp4'))
    expect(readFileSync(join(root, '无关.md'), 'utf8')).toBe('# 无关\n\n![](附件/别的.png)\n')
    expect(Number(git(root, ['rev-list', '--count', 'HEAD']))).toBe(before + 1)
    expect(git(root, ['log', '-1', '--format=%s'])).toBe('转换为视频：附件/课/演示.gif → 附件/课/演示.mp4')
    expect(git(root, ['status', '--porcelain'])).toBe('')
  })

  it('旁边已有同名的 MP4：新的叫「演示 2.mp4」，原来那个不动', async () => {
    put('附件/课/演示.mp4', 'old')
    git(root, ['add', '-A'])
    git(root, ['commit', '-q', '-m', '旧视频'])
    const r = await swapGif(new Vault(root), '附件/课/演示.gif', MP4, testTrash(trash))
    expect(r.mp4).toBe('附件/课/演示 2.mp4')
    expect(readFileSync(join(root, '附件/课/演示.mp4'), 'utf8')).toBe('old')
    expect(readFileSync(join(root, '课.md'), 'utf8')).toContain('(附件/课/演示%202.mp4)')
    expect(readFileSync(join(root, '白板.md'), 'utf8')).toContain('![[演示 2.mp4]]')
  })

  it('移到废纸篓那一步不成：两篇写回原样、新 MP4 拿掉、GIF 还在、没有新提交', async () => {
    const before = git(root, ['rev-parse', 'HEAD'])
    await expect(swapGif(new Vault(root), '附件/课/演示.gif', MP4, () => Promise.reject(new Error('废纸篓满了')))).rejects.toThrow('废纸篓满了')
    expect(readFileSync(join(root, '课.md'), 'utf8')).toBe(NOTE)
    expect(readFileSync(join(root, '白板.md'), 'utf8')).toBe(BOARD)
    expect(existsSync(join(root, '附件/课/演示.mp4'))).toBe(false)
    expect(existsSync(join(root, '附件/课/演示.gif'))).toBe(true)
    expect(git(root, ['rev-parse', 'HEAD'])).toBe(before)
    expect(git(root, ['status', '--porcelain'])).toBe('')
  })

  it('交来的不是 MP4、GIF 不在了：报错，什么都不动', async () => {
    const v = new Vault(root)
    await expect(swapGif(v, '附件/课/演示.gif', Buffer.from('not a video'), testTrash(trash))).rejects.toThrow('转出来的不是 MP4')
    await expect(swapGif(v, '附件/课/没有.gif', MP4, testTrash(trash))).rejects.toThrow('不在了')
    await expect(swapGif(v, '课.md', MP4, testTrash(trash))).rejects.toThrow('不是库里的 GIF')
    expect(readFileSync(join(root, '课.md'), 'utf8')).toBe(NOTE)
  })
})

describe('库里的大文件', () => {
  it('大于 20 MB 的列出来，大的在前；. 开头的文件夹里的不算', async () => {
    put('附件/大.gif', '')
    truncateSync(join(root, '附件/大.gif'), 25 * 1024 * 1024)
    put('附件/更大.mov', '')
    truncateSync(join(root, '附件/更大.mov'), 40 * 1024 * 1024)
    put('.canvas-notes/录音/x.webm', '')
    truncateSync(join(root, '.canvas-notes/录音/x.webm'), 30 * 1024 * 1024)
    expect(await largeFiles(root)).toEqual([
      { path: '附件/更大.mov', bytes: 40 * 1024 * 1024 },
      { path: '附件/大.gif', bytes: 25 * 1024 * 1024 },
    ])
  })

  it('推送前的大文件提醒：说那一句时把是哪几个文件一起交出去（有 GIF 时那句带「转换」）', async () => {
    put('附件/大.gif', '')
    truncateSync(join(root, '附件/大.gif'), 25 * 1024 * 1024)
    const said: [string, { path: string; bytes: number }[]][] = []
    await warnLargeFiles(root, [{ path: '附件/大.gif', code: '??' }] as never, false, (text, files) => void said.push([text, files]))
    expect(said).toEqual([['「大.gif」25 MB，大于 20 MB：同步会变慢', [{ path: '附件/大.gif', bytes: 25 * 1024 * 1024 }]]])
  })
})
