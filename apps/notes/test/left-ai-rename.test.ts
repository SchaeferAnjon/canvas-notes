// AI 改名文件夹和用户在左栏上的操作同时到（task-98vlt）：界面那份（renderer/files/left-store.ts）接真的主进程（main/left.ts）、真的临时库。
// AI 把摘在图标栏的「写作/游记」改名成「写作/旅途」，主进程跟着换了左栏.json；界面还没重读到，用户紧接着点「添加到图标栏」放上「生活/旅行」。
// 两边都要留下：盘上和界面上都是「写作/旅途」+「生活/旅行」，「写作/游记」不再回来。
// 以前界面交的是整份设置（setLeft），这一下把界面手里还写着「写作/游记」的那份整个写回去，改名被盖掉。
// 用户的这一下写成「既是改法、也是操作」：同一条测试在以前的代码上（updateLeft 收改法、setLeft 收整份）和现在的代码上（收操作）都跑得起来。
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as main from '../src/main/left'
import { Vault } from '../src/main/vault'
import { defaultLeft, type LeftConfig, leftJson, LEFT_FILE, putLeft } from '../src/shared/left'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, shell: {} }))

let root: string
let v: Vault
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cn-left-ai-'))
  mkdirSync(join(root, '.canvas-notes'))
  v = new Vault(root)
  const m = main as unknown as Record<string, (v: Vault, x: unknown) => Promise<LeftConfig>>
  vi.stubGlobal('window', {
    cnFolder: {
      left: () => main.readLeft(v),
      // 现在：一个操作（过一遍结构化拷贝，和 IPC 一样只剩数据）
      doLeft: (op: object) => m.doLeft!(v, { ...op }),
      // 以前：整份
      setLeft: (c: LeftConfig) => m.writeLeft!(v, c),
    },
  })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const onDisk = () => JSON.parse(readFileSync(join(root, LEFT_FILE), 'utf8')) as { 左边: string[] }

it('AI 改名文件夹以后、界面重读到以前，用户点「添加到图标栏」：改名换的路径和用户放上去的都留下', async () => {
  writeFileSync(join(root, LEFT_FILE), leftJson(putLeft(defaultLeft(), '写作/游记')))
  vi.resetModules()
  const s = await import('../src/renderer/files/left-store')
  await s.loadLeft()
  expect(s.leftConfig().left).toContain('写作/游记')
  // AI 改名（vault-ops 的 note_rename 走 relookAll），界面还没收到「文件变了」
  await main.relookAll(v, (p) => (p === '写作/游记' ? '写作/旅途' : undefined))
  // 用户这一下
  const put = Object.assign((c: LeftConfig) => putLeft(c, '生活/旅行'), { op: 'put', folder: '生活/旅行', before: null })
  await s.updateLeft(put as never)
  expect(onDisk().左边).toEqual(expect.arrayContaining(['写作/旅途', '生活/旅行']))
  expect(onDisk().左边).not.toContain('写作/游记')
  expect(s.leftConfig().left).toEqual(expect.arrayContaining(['写作/旅途', '生活/旅行']))
  expect(s.leftConfig().left).not.toContain('写作/游记')
})
