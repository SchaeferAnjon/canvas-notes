/**
 * 历史跟着 iPad 历史设计稿改（task-uqgdc，设计合集一第 11 条第 3 件「Mac 跟着改，两边一模一样」）：
 * - 按天分组（「今天 · 12月15日」「昨天 · …」，右边几次）；
 * - 第二行写谁在哪台改的（「AI · 本机」「你 · iPad」），说明去掉「AI：」「iPad：」前缀，只改一个文件的写成「更新《…》」；
 * - 对比标签文件条「恢复此版本」：系统确认框写清恢复成哪个时候、之后几次修改会被替换；恢复后文件回到那一版、历史最上面多一次「恢复《…》到 … 那一版」
 *   （左边强调色竖线），底栏「撤销」点了又回来。
 * 真点，系统确认框在测试模式里换成记下来、点第一个按钮（main/test-mode.ts），窗口不上屏。
 */
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, rail, type Running } from './app'
import { CLOCK, NOW } from './clock'

const NOTE = '课程/ecp/Lecture05 笔记.md'
const L1 = '# Lecture05 笔记\n\n- 专用电路只做一件事，见 [[加速器为何又快又省]]\n- 数据搬运比计算更费电（[[存内计算]]）\n'
const L2 = L1 + '\n老师说期末会考第 31 页的图。\n'

const screen = (run: Running) => run.app.evaluate(() => (globalThis as unknown as { cnScreen: string[] }).cnScreen.join('|'))
const iso = (ms: number) => new Date(ms).toISOString()

test('历史按天分组、写谁在哪台改的；对比标签「恢复此版本」先确认、恢复成一次新的提交、能撤销', async () => {
  // 软件的钟是今天中午（e2e/clock.ts），提交的时间从它往前算：半夜跑也不跨天
  const run = await launch({ [NOTE]: '# Lecture05 笔记\n\n- 专用电路只做一件事\n- 数据搬运比计算更费电\n', '收件箱/冰岛行程.md': '# 冰岛行程\n' }, CLOCK)
  const { page, vault } = run
  const commit = (msg: string, author: string, at: number) =>
    execFileSync('git', ['-C', vault, '-c', `user.name=${author}`, '-c', 'user.email=test@example.com', 'commit', '-qam', msg], { env: { ...process.env, GIT_AUTHOR_DATE: iso(at), GIT_COMMITTER_DATE: iso(at) } })
  const now = NOW
  try {
    // 建库那次挪到三天前（按天分组要看得出几天）
    execFileSync('git', ['-C', vault, 'commit', '-q', '--amend', '--no-edit', `--date=${iso(now - 3 * 86_400_000)}`], { env: { ...process.env, GIT_AUTHOR_DATE: iso(now - 3 * 86_400_000), GIT_COMMITTER_DATE: iso(now - 3 * 86_400_000) } })
    // 昨天 iPad 上改了冰岛行程；刚才 AI 补了双链，之后又在 Mac 上加了一句
    writeFileSync(join(vault, '收件箱/冰岛行程.md'), '# 冰岛行程\n\n- 第一天 雷克雅未克\n')
    commit('iPad：更新 1 个文件：收件箱/冰岛行程', '小明（iPad）', now - 86_400_000)
    writeFileSync(join(vault, NOTE), L1)
    commit('AI：给《Lecture05 笔记》补了 2 处双链', 'Test', now - 120_000)
    writeFileSync(join(vault, NOTE), L2)
    commit('更新 1 个文件：课程/ecp/Lecture05 笔记', 'Test', now - 60_000)

    await rail(page).getByRole('button', { name: '历史' }).click()
    const hist = page.getByRole('complementary', { name: '历史' })
    const commits = hist.getByTestId('history-commit')
    await expect(commits).toHaveCount(4)
    // 按天分组：今天、昨天；组名右边几次
    const days = hist.getByTestId('history-day')
    await expect(days.first()).toContainText(/^今天 · \d+月\d+日2 次$/)
    await expect(days.nth(1)).toContainText(/^昨天 · \d+月\d+日1 次$/)
    await expect(days.nth(2)).toContainText(/^周. · \d+月\d+日1 次$/)
    // 说明去掉前缀、第二行写谁在哪台
    await expect(commits.locator('.subj')).toHaveText(['更新《Lecture05 笔记》', '给《Lecture05 笔记》补了 2 处双链', '更新《冰岛行程》', '样本'])
    await expect(commits.nth(0).locator('.when')).toContainText(/^你 · 本机 · \d\d:\d\d · [0-9a-f]{7} · 1 个文件$/)
    await expect(commits.nth(1).locator('.when')).toContainText('AI · 本机')
    await expect(commits.nth(1).locator('.when')).toHaveClass(/\bby\b/)
    await expect(commits.nth(2).locator('.when')).toContainText('你 · iPad')
    await expect(commits.nth(1).locator('.subj')).toHaveAttribute('title', 'AI：给《Lecture05 笔记》补了 2 处双链')

    // 点 AI 那次的文件：中间开对比；文件条「恢复此版本」
    await commits.nth(1).locator('.ch').click()
    await commits.nth(1).getByRole('listitem').filter({ hasText: NOTE }).click()
    const tab = page.locator('[data-testid="diff-tab"]:not([hidden])')
    await expect(tab.locator('.dv-fh')).toContainText('+2 −2')
    await tab.getByTestId('diff-restore').click()
    // 先确认：写清恢复成哪个时候、谁改后的样子，之后 1 次修改会被替换
    await expect.poll(() => screen(run)).toContain('提示框：将「Lecture05 笔记」恢复到此版本？')
    expect(await screen(run)).toMatch(/提示框说明：恢复为 今天 \d\d:\d\d（AI · 本机）提交后的样子。之后对这个文件的 1 次修改会被替换。恢复会记为一次新的提交，可以撤销；其他文件不受影响。/)
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8')).toBe(L1)
    const toast = page.getByTestId('toast')
    await expect(toast).toContainText('已恢复「Lecture05 笔记」')
    await expect(toast).toHaveAttribute('data-tone', 'ok')
    // 历史最上面多一次恢复，左边一道强调色竖线；只提交了这一个文件
    await expect(commits.first().locator('.subj')).toHaveText(/^恢复《Lecture05 笔记》到 [0-9a-f]{7} 那一版$/)
    await expect(commits.first()).toHaveClass(/\bnew\b/)
    expect(execFileSync('git', ['-C', vault, 'log', '-1', '--format=%s', '--name-only'], { encoding: 'utf8' }).trim()).toMatch(/^恢复：课程\/ecp\/Lecture05 笔记\.md（[0-9a-f]{7} 那一版）\n\n课程\/ecp\/Lecture05 笔记\.md$/)
    // 撤销：又回来，是又一次提交
    await toast.getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8')).toBe(L2)
    await expect(toast).toHaveText('已撤销恢复')
    await expect(commits.first().locator('.subj')).toHaveText(/^撤销恢复《Lecture05 笔记》到 [0-9a-f]{7} 那一版$/)
    // 已经是那一版：说一句，不再提交
    const n = execFileSync('git', ['-C', vault, 'rev-list', '--count', 'HEAD'], { encoding: 'utf8' }).trim()
    // 最新的那次读进来就自己展开着
    await expect(commits.first()).toHaveClass(/\bopen\b/)
    await commits.first().getByRole('listitem').first().click()
    await tab.getByTestId('diff-restore').click()
    await expect(toast).toHaveText('「Lecture05 笔记」已是此版本')
    expect(execFileSync('git', ['-C', vault, 'rev-list', '--count', 'HEAD'], { encoding: 'utf8' }).trim()).toBe(n)
  } finally {
    await run.close()
  }
})
