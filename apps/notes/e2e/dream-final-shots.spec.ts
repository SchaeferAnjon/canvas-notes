/**
 * 梦游界面定稿施工（task-1wlgb）修前修后并排图：编的样本库、假 AI，窗口 1440×900、界面风格 A，浅色「薄荷」、深色「松林」。
 * 每一屏都是真点出来的：
 * - 提示让开：首页「立即梦游」→「查看报告」→ 点一条补双链 ⌘↵ 收下、展开「已处理」、再收下一条，截提示弹出来的那一刻；
 * - 待定排队：十篇收件箱笔记都提到「冰岛总览」，假 AI 对其中 8 篇拿不准 → 第 1 晚列 5 条、统计里「3 条 待定排到下一晚」→
 *   「全部收下」→ 把梦游的「现在」拨到第二天再梦游一次 → 第 2 晚列的是排队的那 3 条；
 * - 生长图：图标栏「生长」（开发版是梦游报告里「生长」那一段），四类有颜色。
 * CN_SHOTS=<目录> 才跑；CN_SHOT_SIDE=old 配 CN_E2E_MAIN=<开发版工作副本>/apps/notes/out/main/index.js 截开发版，图名前缀 old-，否则 new-。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, leftView, type Running } from './app'
import { DREAM205_LAST, dream205Settings, prepareDream205 } from './fixtures/dream205'
import { NOW205, prepareGrowth205 } from './fixtures/growth205'

const OUT = process.env.CN_SHOTS ?? ''
const SIDE = process.env.CN_SHOT_SIDE === 'old' ? 'old' : 'new'
test.skip(!OUT, '只在 CN_SHOTS=<目录> 时截')

const panelOf = (page: Page) => page.getByRole('complementary', { name: '梦游报告' })

async function size(run: Running) {
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await expect.poll(() => run.page.evaluate(() => innerHeight)).toBe(900)
}

const shooter = (run: Running, theme: string) => async (name: string) => {
  await run.page.mouse.move(1, 1)
  await run.page.waitForTimeout(400)
  await run.page.screenshot({ path: join(OUT, `${SIDE}-${name}-${theme}.png`) })
}

/** 十篇收件箱笔记都提到「冰岛总览」；第 1 到 8 篇让假 AI 拿不准（把握 0.62 往下），第 9、10 篇判无关 */
function iceland(): Record<string, string> {
  const towns = ['雷克雅未克', '维克', '赫本', '阿克雷里', '塞济斯菲厄泽', '斯奈山', '黄金圈', '杰古沙龙', '米湖', '胡萨维克']
  const v: Record<string, string> = { '冰岛总览.md': '# 冰岛总览\n\n冰岛位于大西洋中脊上，火山、冰川、地热温泉和极光是这里最出名的四样东西。\n' }
  for (let i = 1; i <= 10; i++) {
    const mark = i <= 8 ? `（测试判断：冰岛总览=unsure:${(0.64 - i * 0.02).toFixed(2)}）\n` : ''
    v[`收件箱/冰岛笔记 ${i}.md`] = `冰岛笔记第 ${i} 篇：第 ${i} 天住在${towns[i - 1]}，看了火山和冰川，晚上泡地热温泉等极光，详见冰岛总览。\n${mark}`
  }
  return v
}
/** 只开补双链（别的几样关着，好数） */
const onlyLinks = (appearance: Record<string, unknown>) => (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance, editor: { semantic: false }, dream: { steps: { file: false, rename: false, week: false, viz: false, attach: false, dup: false, video: false } } }))
}

for (const theme of ['light', 'dark'] as const) {
  const appearance = { followSystem: false, skin: theme === 'light' ? 'mint' : 'pine', frame: 'a' }

  test(`收下后的提示 · ${SIDE} · ${theme}`, async () => {
    test.setTimeout(300_000)
    mkdirSync(OUT, { recursive: true })
    const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => (dream205Settings(v, { appearance }), prepareDream205(v)))
    const { page } = run
    const shot = shooter(run, theme)
    try {
      await size(run)
      await page.getByRole('button', { name: '首页', exact: true }).first().click()
      const card = page.getByTestId('dream-card')
      await card.getByRole('button', { name: '立即梦游' }).click()
      await expect(card.getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 90_000 })
      await card.getByRole('button', { name: '查看报告' }).click()
      const panel = panelOf(page)
      await expect(panel.getByTestId('dream-item').first()).toBeVisible()
      const links = panel.locator('[data-testid="dream-item"][data-group="link"]')
      if (SIDE === 'new') {
        await links.first().click()
        await page.keyboard.press('Meta+Enter')
        await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1', { timeout: 10_000 })
        await page.waitForTimeout(1200)
        await panel.getByTestId('dream-done-head').click()
        await links.first().click()
        await page.keyboard.press('Meta+Enter')
        await expect(page.getByTestId('toast')).toContainText('已收下')
        await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 2', { timeout: 10_000 })
        // 提示在「已处理」上面：提示的下沿不低于「已处理」组头的上沿
        const toast = (await page.getByTestId('toast').boundingBox())!
        const head = (await panel.getByTestId('dream-done-head').boundingBox())!
        expect(toast.y + toast.height).toBeLessThanOrEqual(head.y + 1)
      } else {
        for (let k = 0; k < 2; k++) {
          await panel.getByTestId('dream-item').filter({ hasNotText: '已收下' }).first().click()
          await page.getByTestId('dream-head').getByRole('button', { name: '收下', exact: true }).click()
          await page.waitForTimeout(1200)
        }
        await expect(page.getByTestId('toast')).toContainText('已收下')
      }
      await shot('toast')
    } finally {
      await run.close()
    }
  })

  test(`待定排到下一晚 · ${SIDE} · ${theme}`, async () => {
    test.setTimeout(300_000)
    mkdirSync(OUT, { recursive: true })
    const run = await launch(iceland(), { CN_AI_FAKE: '1', CN_DREAM_NOW: '2026-11-25T01:30:00+01:00' }, onlyLinks(appearance))
    const { page } = run
    const shot = shooter(run, theme)
    try {
      await size(run)
      await page.getByRole('button', { name: '首页', exact: true }).first().click()
      const card = page.getByTestId('dream-card')
      await card.getByRole('button', { name: '立即梦游' }).click()
      await expect(card.getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 90_000 })
      await card.getByRole('button', { name: '查看报告' }).click()
      const panel = panelOf(page)
      const unsure = panel.locator('[data-testid="dream-item"][data-group="unsure"]')
      if (SIDE === 'new') {
        // 第 1 晚：8 条拿不准只列 5 条，统计里写 3 条排到下一晚
        await expect(unsure).toHaveCount(5, { timeout: 30_000 })
        await unsure.first().click()
        await panel.getByTestId('dream-stats').click()
        await expect(page.getByTestId('dream-stats-pop')).toContainText('3 条待定排到下一晚')
        await shot('queue-night1')
        await page.keyboard.press('Escape')
        const night1 = await unsure.locator('.r1 .t').allTextContents()
        // 全部收下，把梦游的「现在」拨到第二天，首页再点「立即梦游」
        await panel.getByRole('button', { name: '全部收下' }).click()
        await expect(panel.getByTestId('dream-all-done')).toBeVisible({ timeout: 30_000 })
        await run.app.evaluate(() => (process.env.CN_DREAM_NOW = '2026-11-26T01:30:00+01:00'))
        await page.getByRole('button', { name: '首页', exact: true }).first().click()
        await card.getByRole('button', { name: '立即梦游' }).click()
        await expect(card.getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 90_000 })
        await card.getByRole('button', { name: '查看报告' }).click()
        // 第 2 晚：排队的 3 条接着列（第 1 晚列过的一条都不再出现）
        await expect(unsure).toHaveCount(3, { timeout: 30_000 })
        const night2 = await unsure.locator('.r1 .t').allTextContents()
        for (const t of night2) expect(night1).not.toContain(t)
        await unsure.first().click()
        await shot('queue-night2')
        writeFileSync(join(OUT, `${SIDE}-queue-${theme}.txt`), `第 1 晚列：${night1.join('、')}\n第 2 晚列：${night2.join('、')}\n`)
      } else {
        // 开发版：8 条拿不准全列出来
        await expect(panel.getByTestId('dream-item').filter({ hasText: '冰岛笔记' }).first()).toBeVisible({ timeout: 30_000 })
        await panel.getByTestId('dream-item').filter({ hasText: '冰岛笔记' }).first().click()
        await shot('queue-night1')
        await panel.getByRole('button', { name: '全部收下' }).click()
        await page.waitForTimeout(3000)
        await run.app.evaluate(() => (process.env.CN_DREAM_NOW = '2026-11-26T01:30:00+01:00'))
        const again = panel.getByRole('button', { name: /再梦游一次|现在梦游|立即梦游/ })
        await again.first().click()
        await page.waitForTimeout(8000)
        await shot('queue-night2')
      }
    } finally {
      await run.close()
    }
  })

  test(`生长图 · ${SIDE} · ${theme}`, async () => {
    test.setTimeout(240_000)
    mkdirSync(OUT, { recursive: true })
    const run = await launch(DREAM205_LAST, { CN_DREAM_NOW: NOW205 }, prepareGrowth205(appearance, true, false))
    const { page } = run
    const shot = shooter(run, theme)
    try {
      await size(run)
      if (SIDE === 'new') {
        await leftView(page, '生长')
      } else {
        await leftView(page, '梦游报告')
        await page.getByTestId('dream-seg-growth').click()
      }
      const canvas = page.getByTestId('growth-canvas')
      if (SIDE === 'new') {
        await expect(canvas).toHaveAttribute('data-playing', '1', { timeout: 30_000 })
        await expect(canvas).toHaveAttribute('data-playing', '', { timeout: 30_000 })
        await page.waitForTimeout(1500)
        // 图例：四类有颜色，再加「别的」
        await expect(page.getByTestId('growth-legend').locator('i:not(.ln):not(.other)')).toHaveCount(4)
      } else await page.waitForTimeout(6000)
      await shot('growth')
    } finally {
      await run.close()
    }
  })
}
