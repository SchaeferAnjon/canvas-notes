/**
 * 大推送不被当成卡住杀掉（task-9qvqk）。远程是本机的慢远程（packages/git/test/slow-remote.ts：git http-backend + 限速，
 * 和 GitHub 的 https 一样走 smart HTTP；端口系统挑，不连外网）。卡住的上限按比例缩短：3 分钟 → 4 秒（CN_NET_IDLE_MS），
 * 等远程收下 10 分钟 → 20 秒（CN_NET_WAIT_MS，本机慢远程收完包要写盘）。库是编的，几个随机字节的「动图」。
 * 1. 慢远程上推 12 MB（1 MB/s，要 12 秒，stderr 一直没字）：底栏写「正在推送 · N%」，推完，远程和本机一样。
 * 2. 推到一半断网（远程不再收字节，连接还开着）：过了上限停下，底栏「推送失败 · 下次 HH:MM」，弹层、设置 › Git和同步写清原因；
 *    git 和它起的 git-remote-http 都不留在后台。接上网再点「现在同步」：推完，底栏回到「同步」。
 * 3. 界面风格 B：底栏平时没有「同步」，推送时、失败后单独出一项。
 * CN_9QVQK_SHOTS=<文件夹> 时浅色、深色各截一套（交付页用）。
 */
import { expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { bareRemote, type SlowRemote, startSlowRemote } from '../../../packages/git/test/slow-remote'
import { launch, rmRoot, type Running } from './app'

const MiB = 1024 * 1024
const SHOTS = process.env.CN_9QVQK_SHOTS
const LOOKS = SHOTS
  ? ([
      ['浅色', 'sky', 'mint'],
      ['深色', 'petrol', 'graphite'],
    ] as const)
  : ([['浅色', 'sky', 'mint']] as const)

/**
 * 断网那两条：包 12 MB，远程收到 1 MB 就断。剩下的 11 MB 要比系统收发缓冲加起来（macOS 本机连接各最多 4 MB：
 * net.inet.tcp.autosndbufmax、autorcvbufmax）还多得多：缓冲吞得下剩下的字节时，在推送这边看来包已经全发出去了，
 * 是远程收下以后不回话，软件照设计报「远程仓库未回应」（net-watch.ts 的两段）。
 * 以前是 6 MB 的包断在 2 MB，剩下 4 MB 正好卡在接收缓冲的上限上：缓冲涨满的那几次报的是远程不回（测试机三次挂过一次）
 */
const CUT = { mb: [3, 3, 3, 3], after: 1 * MiB }

const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
/** 这个慢远程还有没有 git 进程连着（推完、停下以后不该留） */
const leftover = (r: SlowRemote) => execFileSync('ps', ['-axww', '-o', 'command=']).toString().split('\n').filter((l) => l.includes(r.url('vault')))

async function start(frame: 'a' | 'b', skin: string, mb: number[]): Promise<{ run: Running; remote: SlowRemote; bare: string; srv: string }> {
  const srv = mkdtempSync(join(tmpdir(), 'cn-9qvqk-srv-'))
  const remote = await startSlowRemote(srv, { rate: MiB })
  const bare = bareRemote(srv, 'vault')
  const run = await launch({ '旅行.md': '# 旅行\n\n第一段。\n' }, { CN_NET_IDLE_MS: '4000', CN_NET_WAIT_MS: '20000' }, (vault) => {
    mkdirSync(join(vault, '附件'), { recursive: true })
    mb.forEach((m, i) => writeFileSync(join(vault, '附件', `动图${i + 1}.gif`), randomBytes(m * MiB)))
    execFileSync('git', ['-C', vault, 'remote', 'add', 'origin', remote.url('vault')])
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    // 自动同步每 30 分钟（底栏写下次几点）；测试里不会等到它
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame }, sync: { autoMinutes: 30 } }))
  })
  return { run, remote, bare, srv }
}

async function stop(s: { run: Running; remote: SlowRemote; srv: string }) {
  await s.run.close()
  await s.remote.close()
  rmRoot(s.srv)
}

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** 底栏「同步」那一项（A）点开，点「现在同步」 */
async function syncNow(page: Page) {
  await page.getByTestId('sync-btn').click()
  await page.getByRole('menuitem', { name: '立即同步' }).click()
}

for (const [look, skinA] of LOOKS) {
  test(`慢远程上推 12 MB：底栏写「正在推送 · N%」，推完（${look}）`, async () => {
    const s = await start('a', skinA, [3, 3, 3, 3])
    const { page } = s.run
    try {
      const btn = page.getByTestId('sync-btn')
      await expect(btn).toContainText(/下次 \d\d:\d\d/)
      const t0 = Date.now()
      await syncNow(page)
      // 本机几秒就写完包，之后十几秒 stderr 一个字都没有：旧版在这里 4 秒（照比例的 3 分钟）就杀了
      await expect(btn).toContainText(/正在推送 · \d+%/, { timeout: 20_000 })
      await page.waitForTimeout(2_000)
      await shot(page, `A-${look}-正在推送`)
      await expect(page.getByTestId('toast-bar')).toContainText('已推送', { timeout: 60_000 })
      expect(Date.now() - t0).toBeGreaterThan(8_000)
      expect(git(s.bare, 'rev-parse', 'main')).toBe(git(s.run.vault, 'rev-parse', 'main'))
      await expect(btn).toHaveText(/^同步/)
      await expect(btn).not.toContainText('失败')
      expect(leftover(s.remote)).toEqual([])
    } finally {
      await stop(s)
    }
  })

  test(`推到一半断网：过了上限停下，底栏「推送失败 · 下次」，弹层和设置写清原因；接上网再同步推完（${look}）`, async () => {
    const s = await start('a', skinA, CUT.mb)
    const { page } = s.run
    try {
      s.remote.stallAfter = CUT.after
      const btn = page.getByTestId('sync-btn')
      await syncNow(page)
      await expect(btn).toContainText('推送失败', { timeout: 40_000 })
      await expect(btn).toContainText(/下次 \d\d:\d\d/)
      await expect(page.getByTestId('toast-bar')).toContainText('推送失败：网络中断或太慢')
      // git push 和它起的 git-remote-http 都杀掉了，不留在后台卡在不再收的连接上
      await expect.poll(() => leftover(s.remote), { timeout: 10_000 }).toEqual([])
      expect(git(s.bare, 'log', '--format=%s', '--all')).toBe('')
      await btn.click()
      await expect(page.getByTestId('sync-error')).toContainText(/推送失败：网络中断或太慢，1 分钟未传出数据 · .*\d\d:\d\d/)
      await shot(page, `A-${look}-推送失败-弹层`)
      await page.keyboard.press('Escape')
      await page.mouse.move(5, 5)
      await shot(page, `A-${look}-推送失败`)
      // 弹层最下面「同步设置…」到设置 › Git和同步：原因、下次几点
      await btn.click()
      await page.getByRole('menuitem', { name: '同步设置…' }).click()
      // 界面风格 A 里设置是中间的一个标签
      await expect(page.getByTestId('settings-head').locator('h2')).toHaveText('Git 和同步')
      const state = page.locator('[data-row="remote"]').getByTestId('git-remote-state')
      await expect(state).toContainText(/^推送失败：网络中断或太慢，1 分钟未传出数据 · .*\d\d:\d\d · 下次 \d\d:\d\d$/)
      await shot(page, `A-${look}-设置`)
      await page.keyboard.press('Escape')
      // 接上网：再同步一次推完，底栏回到「同步」（网也快了，不用再等 12 秒）
      s.remote.stalled = false
      s.remote.stallAfter = 0
      s.remote.rate = 32 * MiB
      await syncNow(page)
      await expect(page.getByTestId('toast-bar')).toContainText('已推送', { timeout: 60_000 })
      await expect(btn).not.toContainText('失败')
      expect(git(s.bare, 'rev-parse', 'main')).toBe(git(s.run.vault, 'rev-parse', 'main'))
    } finally {
      await stop(s)
    }
  })
}

for (const [look, , skinB] of LOOKS)
  test(`界面风格 B：推送时、失败后底栏单独出一项，点开是同一个同步弹层（${look}）`, async () => {
    const s = await start('b', skinB, CUT.mb)
    const { page } = s.run
    try {
      const item = page.getByTestId('sync-state')
      await expect(item).toHaveCount(0)
      s.remote.stallAfter = CUT.after
      // B 的「现在同步」在「没提交」那一项的弹层里
      await page.getByTestId('git-changed').click()
      await page.getByRole('button', { name: '同步', exact: true }).click()
      await expect(item).toContainText(/正在推送|正在同步/)
      await expect(item).toContainText('推送失败', { timeout: 40_000 })
      await expect(item).toContainText(/下次 \d\d:\d\d/)
      await page.mouse.move(5, 5)
      await shot(page, `B-${look}-推送失败`)
      await item.click()
      await expect(page.getByTestId('sync-error')).toContainText('推送失败：网络中断或太慢')
      await shot(page, `B-${look}-推送失败-弹层`)
    } finally {
      await stop(s)
    }
  })
