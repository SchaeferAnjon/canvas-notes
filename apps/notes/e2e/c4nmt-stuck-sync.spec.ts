/**
 * 同步中途打断不再停在半路（task-c4nmt）。2026-11-27 那台 Mac：同步的 rebase 被 60 秒的上限杀在第 2 步，库停在半路，
 * 35 个文件不见了、一个动图写了一半，之后自动提交、画布今日往分离的 HEAD 上又记了 16 次，底栏一直「git symbolic-ref 失败」。
 * 库是造的（packages/git/test/stuck-lib.ts：本机一串带大文件的提交没推，另一台推了新的），远程是本机临时目录里的裸仓库。
 * 1. 照现场造一个停在半路的库打开：底栏说「上次同步停在半路，已恢复」，同步前的每个文件都回来、写了一半的换回完整的，
 *    卡住期间改的都在，接着同步一次推上去，另一台拉下来一样。
 * 2. 点「现在同步」，rebase 走到第 2 步时退出软件：退出时停下同步、不往半路上提交；再打开时修回同步前、同步做完。
 */
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { diffSums, halfWrite, killedRebase, makeRepos, put, REMOTE_FILES, type Repos, sh, sums, waitStep, wantAfterSync } from '../../../packages/git/test/stuck-lib'
import { rmRoot } from './app'

const DAILY = '日记/2026-11-27.md'
const SHOTS = join(__dirname, '..', 'test-results', 'c4nmt')

async function open(root: string, vault: string) {
  const userData = join(root, 'user-data')
  mkdirSync(join(root, 'trash'), { recursive: true })
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [join(__dirname, '../out/main/index.js')],
    env: { ...process.env, CN_VAULT: vault, CN_USER_DATA: userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: join(root, 'trash'), CN_ICLOUD_CONTAINER: join(root, 'icloud') },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  return { app, page, userData }
}
const toast = (page: Page) => page.getByTestId('toast')
const branchOf = (dir: string) => {
  try {
    return sh(dir, 'symbolic-ref', '--short', 'HEAD').trim()
  } catch {
    return 'HEAD 分离'
  }
}
/** 同步前的文件少了、截短了几个（还没同步：远程那两处还没进来） */
function same(r: Repos) {
  const want = new Map(r.before)
  want.delete(DAILY)
  return diffSums(want, sums(r.a))
}
/**
 * 修回同步前、又同步做完以后，a 里每个文件都该是这样：同步前的每个文件、另一台推的两处（旅行.md 是另一台改的那一版：
 * 本机没改过它）、extra 里本机写的；日记另外查（同步前最新的那版 + 卡住期间勾掉的那条）
 */
function synced(r: Repos, extra: Record<string, string>) {
  expect(readFileSync(join(r.a, '笔记/旅行.md'), 'utf8')).toBe(REMOTE_FILES['笔记/旅行.md'])
  return diffSums(wantAfterSync(r, extra, [DAILY]), sums(r.a))
}
function slow(root: string, r: Repos, s: number) {
  put(join(root, 'hooks'), 'post-commit', `#!/bin/sh\nsleep ${s}\n`)
  chmodSync(join(root, 'hooks', 'post-commit'), 0o755)
  sh(r.a, 'config', 'core.hooksPath', join(root, 'hooks'))
}

test('打开停在半路的库（照现场造：rebase 被杀在第 2 步、动图写了一半、之后往分离的 HEAD 上提交了 3 次）：修回同步前、文件一个不少，接着同步推上去', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cn-c4nmt-'))
  const r = makeRepos(root, { bigCount: 8, bigBytes: 3 << 20, aName: '测试库' })
  sh(r.a, 'fetch', '-q')
  expect(await killedRebase(r.a, 'origin/main', 2, 'SIGTERM')).toBe('SIGTERM')
  const half = halfWrite(r)!
  // 旧版本卡住之后：自动提交（连半截的动图）、画布今日在旧版的日记上勾掉一条、又新写一篇
  sh(r.a, 'add', '-A')
  sh(r.a, 'commit', '-q', '-m', '更新 1 个文件：附件/动图/片段 02')
  writeFileSync(join(r.a, DAILY), readFileSync(join(r.a, DAILY), 'utf8').replace('- [ ] 买菜', '- [x] 买菜'))
  sh(r.a, 'commit', '-q', '-am', '画布今日：勾掉「买菜」')
  put(r.a, '笔记/卡住时写的.md', '卡住期间新写的一篇\n')
  sh(r.a, 'add', '-A')
  sh(r.a, 'commit', '-q', '-m', '新增 1 个文件：笔记/卡住时写的')
  const before = same(r)
  expect(before.missing.length).toBeGreaterThan(4)
  expect(before.truncated).toContain(half)
  expect(branchOf(r.a)).toBe('HEAD 分离')
  // 0.5.15 留下的没有记号：rebase-merge 放了一阵子才认作被打断的
  const t = new Date(Date.now() - 10 * 60_000)
  utimesSync(join(r.a, '.git', 'rebase-merge'), t, t)

  const { app, page, userData } = await open(root, r.a)
  try {
    await expect(toast(page)).toContainText(/上次同步中断，已恢复到同步前 · 补回 \d+ 个文件/, { timeout: 30_000 })
    mkdirSync(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, '1-opened-recovered.png') })
    console.log('[底栏]', await toast(page).innerText())
    // 修好后照常同步一次：本机这一串和卡住期间的都推上去（等它做完再比文件：同步途中旅行.md 还是同步前那版）
    await expect.poll(() => sh(r.bare, 'log', '--format=%s', 'main').split('\n'), { timeout: 30_000 }).toContain('本机新写一篇')
    expect(synced(r, { '笔记/卡住时写的.md': '卡住期间新写的一篇\n' })).toEqual({ missing: [], truncated: [], different: [] })
    const daily = readFileSync(join(r.a, DAILY), 'utf8')
    expect(daily).toContain('- [x] 买菜')
    expect(daily).toContain('第 8 件事')
    expect(branchOf(r.a)).toBe('main')
    expect(existsSync(join(r.a, '.git', 'rebase-merge'))).toBe(false)
    sh(r.b, 'pull', '-q')
    expect(diffSums(sums(r.a), sums(r.b))).toEqual({ missing: [], truncated: [], different: [] })
    expect(sh(r.a, 'for-each-ref', '--format=%(refname)', 'refs/canvas-notes/')).toMatch(/stuck-\d{8}-\d{6}\/worktree/)
    expect(existsSync(join(userData, 'logs', 'main.log')) ? readFileSync(join(userData, 'logs', 'main.log'), 'utf8') : '').not.toContain('symbolic-ref')
  } finally {
    await app.close()
    rmRoot(root)
  }
})

test('点「现在同步」、rebase 走到第 2 步时退出软件：退出时停下同步、不提交；再打开修回同步前，同步做完', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cn-c4nmt-'))
  const r = makeRepos(root, { bigCount: 8, bigBytes: 3 << 20, aName: '测试库' })
  // 每一步 rebase 提交后等 0.5 秒（像装了 Git LFS 钩子的 Mac），好在半路退出
  slow(root, r, 0.5)
  let first = await open(root, r.a)
  let closed = false
  try {
    await first.page.evaluate(() => window.cn.setSettings({ appearance: { frame: 'a' } }))
    await first.page.reload()
    await expect(first.page.locator('.vault b')).toHaveText('测试库')
    await first.page.getByTestId('sync-btn').click()
    await first.page.getByText('现在同步', { exact: true }).click()
    expect(await waitStep(r.a, 2, 60_000)).toBe(true)
    // 正在 rebase：底栏写「正在同步」
    await expect(first.page.getByTestId('sync-btn')).toContainText('正在同步')
    await first.page.screenshot({ path: join(SHOTS, '2-syncing.png') })
    // 用户这时在库里写了一篇（还没提交）
    put(r.a, '笔记/同步时写的.md', '同步的时候写的\n')
    await first.app.close()
    closed = true
    const quitLog = readFileSync(join(first.userData, 'quit.log'), 'utf8')
    console.log('[quit.log]', quitLog.trim().replace(/\n/g, ' → '))
    expect(quitLog).toContain('停下正在跑的同步')
    expect(quitLog).toContain('没提交：库停在变基的半路上')
    // 退出后：库停在半路（留给下次修），分离的 HEAD 上没有多出提交
    expect(existsSync(join(r.a, '.git', 'rebase-merge'))).toBe(true)
    expect(sh(r.a, 'log', '-1', '--format=%s', 'HEAD')).not.toMatch(/同步时写的/)

    first = await open(root, r.a)
    closed = false
    await expect(toast(first.page)).toContainText(/上次同步中断，已恢复到同步前 · 补回 \d+ 个文件/, { timeout: 30_000 })
    await first.page.screenshot({ path: join(SHOTS, '3-reopened-recovered.png') })
    await expect.poll(() => sh(r.bare, 'log', '--format=%s', 'main').split('\n'), { timeout: 60_000 }).toContain('本机新写一篇')
    expect(synced(r, { '笔记/同步时写的.md': '同步的时候写的\n' })).toEqual({ missing: [], truncated: [], different: [] })
    // 日记：同步前最新的那版（本机没在同步时改它）
    expect(readFileSync(join(r.a, DAILY), 'utf8')).toBe(sh(r.a, 'show', `HEAD:${DAILY}`))
    expect(sums(r.a).get(DAILY)).toEqual(r.before.get(DAILY))
    expect(branchOf(r.a)).toBe('main')
    sh(r.b, 'pull', '-q')
    expect(diffSums(sums(r.a), sums(r.b))).toEqual({ missing: [], truncated: [], different: [] })
  } finally {
    if (!closed) await first.app.close()
    rmRoot(root)
  }
})
