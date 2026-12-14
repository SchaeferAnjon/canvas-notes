// 生长图分几类、颜色怎么配（task-k0v8u，用户 11-27 晚问「就只有这三种颜色么？」）：dream205 样本库（8 个顶层文件夹：
// 日记、项目、阅读、生活、收件箱、学习、剪藏、周记），没有开着的报告（不亮哪一晚，每一类都照常的颜色），1440×900、界面风格 A，
// 浅色薄荷、深色松林各截一张。平时跳过：CN_COLORS=<目录> CN_COLORS_TAG=<文件名前缀> npx playwright test e2e/k0v8u-growth-colors.spec.ts
import { expect, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView } from './app'
import { DREAM205_LAST } from './fixtures/dream205'
import { NOW205, prepareGrowth205 } from './fixtures/growth205'

const DIR = process.env.CN_COLORS
test.skip(!DIR, '截配色对照才跑：CN_COLORS=<目录>')
test.setTimeout(5 * 60_000)

for (const theme of ['light', 'dark'] as const)
  test(`生长图配色（${theme === 'light' ? '浅色薄荷' : '深色松林'}）`, async () => {
    mkdirSync(DIR!, { recursive: true })
    const run = await launch(DREAM205_LAST, { CN_DREAM_NOW: NOW205 }, prepareGrowth205({ followSystem: false, skin: theme === 'light' ? 'mint' : 'pine', frame: 'a' }, false))
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
      await page.waitForTimeout(300)
      await leftView(page, '生长')
      const canvas = page.getByTestId('growth-canvas')
      await expect(canvas).toHaveAttribute('data-playing', '1', { timeout: 30_000 })
      await expect(canvas).toHaveAttribute('data-playing', '', { timeout: 30_000 })
      await page.waitForTimeout(1500)
      const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
      writeFileSync(join(DIR!, `${process.env.CN_COLORS_TAG ?? 'now'}-${theme}.png`), Buffer.from(b64, 'base64'))
      // 每一类几篇、什么颜色（写进 notes.md 用）
      const st = await page.evaluate(() => window.cn.growthData())
      writeFileSync(join(DIR!, `${process.env.CN_COLORS_TAG ?? 'now'}-areas.json`), JSON.stringify(st.data!.areas, null, 1))
    } finally {
      await run.close()
    }
  })
