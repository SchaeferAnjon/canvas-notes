/**
 * 梦游界面重新设计给用户审（task-k0v8u，12-13 合上开发版后）：同一个样本库（e2e/fixtures/dream205.ts、growth205.ts，编的笔记）、
 * 同一个窗口大小（1440×900）、界面风格 A，浅色「薄荷」、深色「松林」，假 AI 梦游一次，截「现在的开发版」和「新设计」同样几屏。
 * CN_SHOTS=<目录> 才跑；CN_SHOT_SIDE=old 时配 CN_E2E_MAIN=<开发版工作副本>/apps/notes/out/main/index.js 起开发版，图名前缀 old-，否则 new-。
 * 每一屏都是真点出来的：立即梦游、查看报告、点条目、⌘↵ 收下、冲突里编辑保存、展开已处理、图标栏「生长」、时间线。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView, type Running } from './app'
import { DREAM205_LAST, dream205Settings, prepareDream205 } from './fixtures/dream205'
import { NOW205, prepareGrowth205 } from './fixtures/growth205'

const OUT = process.env.CN_SHOTS ?? ''
const SIDE = process.env.CN_SHOT_SIDE === 'old' ? 'old' : 'new'
const W = 1440
const H = 900
test.skip(!OUT, '只在 CN_SHOTS=<目录> 时截')

const panelOf = (page: Page) => page.getByRole('complementary', { name: '梦游报告' })

async function size(run: Running) {
  await run.app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]!.setContentSize(s.W, s.H), { W, H })
  await expect.poll(() => run.page.evaluate(() => innerHeight)).toBe(H)
}

function shooter(run: Running, theme: string) {
  const log: string[] = []
  const shot = async (name: string) => {
    await run.page.mouse.move(1, 1)
    await run.page.waitForTimeout(500)
    await run.page.screenshot({ path: join(OUT, `${SIDE}-${name}-${theme}.png`) })
    log.push(`${name}：已截`)
  }
  return { shot, log }
}

for (const theme of ['light', 'dark'] as const) {
  const appearance = { followSystem: false, skin: theme === 'light' ? 'mint' : 'pine', frame: 'a' }

  test(`报告、已处理、冲突 · ${SIDE} · ${theme}`, async () => {
    test.setTimeout(300_000)
    mkdirSync(OUT, { recursive: true })
    const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => (dream205Settings(v, { appearance }), prepareDream205(v)))
    const { page } = run
    const { shot, log } = shooter(run, theme)
    try {
      await size(run)
      await page.getByRole('button', { name: '首页', exact: true }).first().click()
      const card = page.getByTestId('dream-card')
      await card.getByRole('button', { name: '立即梦游' }).click()
      await expect(card.getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 90_000 })
      await shot('home')
      await card.getByRole('button', { name: '查看报告' }).click()
      const panel = panelOf(page)
      await expect(panel.getByTestId('dream-item').first()).toBeVisible()
      if (SIDE === 'new') {
        // 收件箱排法：左栏一行一条，中间一次看一条（先看一条补双链）
        await panel.locator('[data-testid="dream-item"][data-group="link"]').first().click()
        await expect(page.getByTestId('dream-head')).toBeVisible()
        await shot('report')
        // 冲突：中间几句原话带时间，没跟着改的那句标「未更新」；点「编辑」原地改
        await panel.locator('[data-testid="dream-item"][data-group="clash"]').first().click()
        await expect(page.getByTestId('dream-clash')).toBeVisible()
        await shot('clash')
        await page.getByTestId('dream-edit').click()
        const input = page.getByTestId('dream-edit-input')
        await expect(input).toBeFocused()
        await input.fill('先用地面气象站的数据跑基线，站点数据已下好。')
        await shot('clash-edit')
        await input.press('Enter')
        await expect(page.getByTestId('toast')).toContainText('已保存')
        await shot('clash-saved')
        // 再收下一条补双链（⌘↵），展开「已处理」
        await panel.locator('[data-testid="dream-item"][data-group="link"]').first().click()
        await expect(page.getByTestId('dream-head')).toBeVisible()
        await page.keyboard.press('Meta+Enter')
        await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 2', { timeout: 10_000 })
        await page.waitForTimeout(1200)
        await panel.getByTestId('dream-done-head').click()
        await expect(panel.getByTestId('dream-done').first()).toBeVisible()
        await shot('done')
        // 时间线：另一件冲突点「时间线」，中间开这件事每一处说法的先后
        await panel.locator('[data-testid="dream-item"][data-group="clash"]').first().click()
        await page.getByTestId('dream-timeline').click()
        await expect(page.getByTestId('timeline-canvas')).toBeVisible({ timeout: 20_000 })
        await expect(page.getByTestId('timeline-canvas')).toHaveAttribute('data-playing', '', { timeout: 20_000 })
        await page.waitForTimeout(800)
        await shot('clash-timeline')
      } else {
        // 现在的开发版：点第一条，中间开它
        await panel.getByTestId('dream-item').first().click()
        await page.waitForTimeout(800)
        await shot('report')
        // 收下两条：点中间条目头的「收下」
        for (let k = 0; k < 2; k++) {
          const item = panel.getByTestId('dream-item').filter({ hasNot: page.locator('.st:text-matches(".+")') }).first()
          await item.click()
          await page.waitForTimeout(600)
          const take = page.getByTestId('dream-head').getByRole('button', { name: '收下', exact: true })
          if (await take.count()) await take.click()
          else log.push('没找到「收下」按钮')
          await page.waitForTimeout(1500)
        }
        await shot('done')
        // 报告拉到底，看有哪些分组
        await panel.locator('.dream-body, [data-testid="dream-list"]').first().evaluate((e) => (e.scrollTop = e.scrollHeight)).catch(() => log.push('报告列表滚不到底'))
        await panel.evaluate((e) => e.querySelectorAll<HTMLElement>('*').forEach((x) => x.scrollHeight > x.clientHeight + 4 && (x.scrollTop = x.scrollHeight)))
        await shot('report-bottom')
      }
    } finally {
      writeFileSync(join(OUT, `${SIDE}-a-${theme}.log`), log.join('\n') + '\n')
      await run.close()
    }
  })

  test(`生长、时间线 · ${SIDE} · ${theme}`, async () => {
    test.setTimeout(240_000)
    mkdirSync(OUT, { recursive: true })
    const run = await launch(DREAM205_LAST, { CN_DREAM_NOW: NOW205 }, prepareGrowth205(appearance, true, false))
    const { page } = run
    const { shot, log } = shooter(run, theme)
    try {
      await size(run)
      if (SIDE === 'new') {
        // 生长挪到左栏图标栏「梦游报告」下面单独一格
        await leftView(page, '生长')
        const canvas = page.getByTestId('growth-canvas')
        await expect(canvas).toHaveAttribute('data-playing', '1', { timeout: 30_000 })
        await expect(canvas).toHaveAttribute('data-playing', '', { timeout: 30_000 })
        await page.waitForTimeout(1500)
        await shot('growth')
        // 时间线每晚预排：左栏「时间线」分段，点一件事
        await page.getByTestId('growth-seg-thing').click()
        await page.locator('[data-testid="growth-thing"][data-id="t1"]').click()
        await expect(page.getByTestId('timeline-canvas')).toHaveAttribute('data-shown', '6', { timeout: 20_000 })
        await expect(page.getByTestId('timeline-canvas')).toHaveAttribute('data-playing', '', { timeout: 20_000 })
        await page.waitForTimeout(800)
        await shot('timeline')
      } else {
        // 现在的开发版：生长在梦游报告里「报告 / 生长」分段
        await leftView(page, '梦游报告')
        const seg = page.getByTestId('dream-seg-growth')
        if (await seg.count()) {
          await seg.click()
          await page.waitForTimeout(6000)
          await shot('growth')
        } else log.push('没有「生长」分段')
      }
    } finally {
      writeFileSync(join(OUT, `${SIDE}-b-${theme}.log`), log.join('\n') + '\n')
      await run.close()
    }
  })
}
