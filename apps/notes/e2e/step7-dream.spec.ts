import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitStatus, launch, pane, tabOn } from './app'
import { CLOCK, day } from './clock'
import { DREAM_VAULT, worksHash } from './fixtures/dream'

const git = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8' })
const lastSubject = (vault: string) => git(vault, 'log', '-1', '--format=%s').trim()
const commits = (vault: string) => Number(git(vault, 'rev-list', '--count', 'HEAD').trim())

test('找重复：window.cn.findDuplicates 给出讲同一件事的一对和相似度，不改任何文件', async () => {
  const run = await launch(DREAM_VAULT)
  const { page, vault } = run
  try {
    const pairs = await page.evaluate(() => window.cn.findDuplicates())
    expect(pairs).toHaveLength(1)
    expect(pairs[0]).toMatchObject({ a: '剪藏/巴黎/巴黎深度漫游指南.md', b: '收件箱/巴黎自由行全景指南.md' })
    expect(pairs[0]!.score).toBeGreaterThan(0.4)
    expect(pairs[0]!.why).toMatch(/^两篇约 \d+% 的字句相同，都有「.+」$/)
    expect(gitStatus(vault)).toBe('')
  } finally {
    await run.close()
  }
})

test('梦游一整次：立即梦游 → 报告分组 → 收下一条（main 上文件变了、一次提交）→ 丢掉一条 → 全部收下；作品一个字节不变', async () => {
  // 分支名「dream/月-日」是软件的今天：钟定在今天中午（e2e/clock.ts）
  const run = await launch(DREAM_VAULT, { ...CLOCK, CN_AI_FAKE: '1' })
  const { page, vault } = run
  const branch = `dream/${day(0).slice(5)}`
  try {
    const works = worksHash(vault)
    const card = page.getByTestId('dream-card')
    await expect(card.getByTestId('dream-card-when')).toHaveText('暂无报告')
    await card.getByRole('button', { name: '立即梦游' }).click()
    // 首页卡（task-k0v8u）：「时间 · ✓ 完成」、四步都打勾、「6 条待处理」+ 查看报告；各组几条在左栏组头上
    await expect(card.getByTestId('dream-card-left')).toHaveText('6 条待处理', { timeout: 30_000 })
    await expect(card.locator('[data-testid="dream-step"][data-state="done"]')).toHaveCount(4)
    await expect(card.getByTestId('dream-step')).toContainText(['读取', '查找链接', '检查冲突 · 0 处', '写入梦游分支'])
    await expect(card.getByTestId('dream-card-when')).toContainText('完成')
    await expect(page.getByTestId('dream-dot')).toBeVisible()
    // 梦游只在分支上改：main 的工作目录没变，多了分支
    expect(gitStatus(vault)).toBe('')
    expect(git(vault, 'branch', '--list', '--format=%(refname:short)', 'dream/*').trim()).toBe(branch)
    expect(existsSync(join(vault, '周记'))).toBe(false)
    await page.screenshot({ path: test.info().outputPath('home-dream-card.png') })

    await card.getByRole('button', { name: '查看报告' }).click()
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    // 摘要大段文字（分支名、动了哪些正文）不再画（task-k0v8u）：报告里记着分支，左栏只写「修改 5 · 提醒 1」「新链接 1 · 在生长图中查看」
    expect((await page.evaluate(() => window.cn.dreamReport()))!.branch).toBe(branch)
    await expect(panel.getByTestId('dream-summary')).toHaveText('修改 5 · 提醒 1新链接 1 · 在生长图中查看')
    await expect(panel.getByTestId('dream-group')).toHaveText(['双链· 1', '→归类· 3在文件树中显示', '≈重复· 1', '＋周记· 1'])
    await expect(panel.getByTestId('dream-count')).toHaveText(/^6 未处理\s*0\s*0$/)
    await page.screenshot({ path: test.info().outputPath('dream-panel.png') })

    // 1. 收下「补上的双链」：看为什么、改了什么，收下后 main 上多一次提交，文件末尾多一行
    const before = commits(vault)
    // 左栏一行「极光 → 极光预报」；点了中间一次看一条：改了什么（+ 末尾加的那一行）、AI 一句（task-k0v8u）
    const link = panel.locator('[data-testid="dream-item"][data-group="link"]').filter({ hasText: '极光预报' })
    await expect(link.locator('.r1 .to')).toHaveText('极光预报')
    await link.click()
    const dt = page.locator('[data-testid="dream-tab"]:not([hidden])')
    const head = dt.getByTestId('dream-head')
    // AI 一句是底层压的那一句（say，20 字以内）
    const say = (await page.evaluate(() => window.cn.dreamReport()))!.items.find((i) => i.group === 'link')!.say!
    await expect(dt.getByTestId('dream-ai')).toContainText(say)
    await expect(dt.getByTestId('dream-own').locator('.new')).toHaveText('相关：极光预报')
    await page.screenshot({ path: test.info().outputPath('dream-detail.png') })
    await head.getByRole('button', { name: '收下' }).click()
    // 收下的从列表收走，进底部「已处理 · 1」
    await expect(link).toHaveCount(0)
    await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
    expect(readFileSync(join(vault, '收件箱/极光.md'), 'utf8')).toBe(DREAM_VAULT['收件箱/极光.md'] + '\n相关：[[极光预报]]\n')
    expect(commits(vault)).toBe(before + 1)
    expect(lastSubject(vault)).toBe('梦游：「极光」补上 [[极光预报]]')
    expect(gitStatus(vault)).toBe('')

    // 2. 丢掉「冰洞」那条挪动：文件留在收件箱，不多提交
    const ice = panel.locator('[data-testid="dream-item"][data-group="file"]').filter({ has: page.locator('.r1 .t', { hasText: /^冰洞$/ }) })
    await ice.click()
    await expect(dt.getByTestId('dream-move')).toContainText('收件箱/→剪藏/旅行/冰洞')
    await head.getByRole('button', { name: '丢掉', exact: true }).click()
    await expect(ice).toHaveCount(0)
    await expect(head.getByTestId('dream-state')).toContainText('已丢掉')
    expect(commits(vault)).toBe(before + 1)
    expect(existsSync(join(vault, '收件箱/冰洞.md'))).toBe(true)
    await expect(panel.getByTestId('dream-count')).toHaveText(/^4 未处理\s*1\s*1$/)

    // 可能重复：只提醒，能打开两篇
    // 可能重复：只提醒（只有「确认」，没有丢掉），两栏并排看哪几句一样，「并排打开」开两篇的对比
    await panel.locator('[data-testid="dream-item"][data-group="dup"]').click()
    await expect(dt.getByTestId('dream-dup')).toContainText('巴黎深度漫游指南')
    await expect(head.getByRole('button', { name: '丢掉', exact: true })).toHaveCount(0)
    await expect(head.getByRole('button', { name: '确认', exact: true })).toBeVisible()
    await dt.getByTestId('dream-side-by-side').click()
    await expect(tabOn(page)).toContainText('巴黎深度漫游指南')

    // 3. 全部收下：剩下的挪动、小结合成一次提交；删掉分支和临时检出
    await panel.getByRole('button', { name: '全部收下' }).click()
    await expect(page.locator('.toast-cn')).toContainText('已全部收下')
    // 都处理完：列表空了，写「✓ 全部已处理」；已处理里 5 条收下（重复那条是确认）、1 条丢掉
    await expect(panel.getByTestId('dream-all-done')).toHaveText('全部已处理')
    await expect(panel.getByTestId('dream-item')).toHaveCount(0)
    await expect(panel.getByTestId('dream-count')).toHaveText(/^0 未处理\s*5\s*1$/)
    await panel.getByTestId('dream-done-head').click()
    await expect(panel.getByTestId('dream-done')).toHaveCount(6)
    expect(commits(vault)).toBe(before + 2)
    expect(lastSubject(vault)).toBe('收下梦游的整理：3 处')
    expect(readFileSync(join(vault, '剪藏/旅行/极光.md'), 'utf8')).toContain('相关：[[极光预报]]')
    expect(existsSync(join(vault, '剪藏/旅行/巴黎自由行全景指南.md'))).toBe(true)
    expect(existsSync(join(vault, '收件箱/冰洞.md'))).toBe(true)
    const week = readdirSync(join(vault, '周记'))
    expect(week).toHaveLength(1)
    // 本周小结（task-k0v8u）：AI 一句加每天的原话，每句带出处号码
    expect(readFileSync(join(vault, '周记', week[0]!), 'utf8')).toMatch(/> \[!ai\] 这周 \d 天有记录[\s\S]*\n> .+\[1\]\(.+#L\d+\) <small>/)
    expect(git(vault, 'branch', '--list', 'dream/*').trim()).toBe('')
    expect(git(vault, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
    expect(readdirSync(join(run.userData, 'dream', 'checkouts'))).toEqual([])
    expect(gitStatus(vault)).toBe('')
    await expect(page.getByTestId('dream-dot')).toHaveCount(0)
    // 用户自己写的作品一个字节没变
    expect(worksHash(vault)).toEqual(works)
    await page.screenshot({ path: test.info().outputPath('dream-done.png') })
  } finally {
    await run.close()
  }
})

test('闲时梦游：Mac 没人动、距上次够久，就自己跑一次，左栏出现条数', async () => {
  const run = await launch(DREAM_VAULT, { CN_AI_FAKE: '1', CN_DREAM_IDLE_SEC: '0', CN_DREAM_GAP_MS: '0', CN_DREAM_CHECK_MS: '500' })
  const { page, vault } = run
  try {
    await expect(page.getByTestId('dream-dot')).toBeVisible({ timeout: 30_000 })
    const report = await page.evaluate(() => window.cn.dreamReport())
    expect(report?.trigger).toBe('idle')
    // 上一份还没看完，不会再跑第二次
    await page.waitForTimeout(1500)
    expect(git(vault, 'branch', '--list', 'dream/*').trim().split('\n')).toHaveLength(1)
  } finally {
    await run.close()
  }
})
