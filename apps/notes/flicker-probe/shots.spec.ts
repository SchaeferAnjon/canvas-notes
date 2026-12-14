/**
 * 交付页截图（task-b1xpz）：设置 › 一般 整页（修前没有「辅助功能」一组，修后有），点「关闭」以后底下那句提示。
 * FLK_OUT=<目录> FLK_TAG=before|after；修前用 CN_PKG 指着 0.5.25 的包。无头。
 */
import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { launch } from '../e2e/app'

const OUT = process.env.FLK_OUT ?? join(__dirname, 'out-shots')
const TAG = process.env.FLK_TAG ?? 'after'

test('设置 › 一般', async () => {
  mkdirSync(OUT, { recursive: true })
  const run = await launch({ '随手记.md': '# 随手记\n\n一段字。\n' })
  const { app, page } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 820))
    await page.keyboard.press('Meta+,')
    const dlg = page.getByRole('dialog', { name: '设置' })
    await dlg.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '一般', exact: true }).click()
    await expect(dlg.getByTestId('settings-head').locator('h2')).toHaveText('一般')
    const seg = dlg.getByRole('radiogroup', { name: '辅助功能支持' })
    if (await seg.count()) await seg.scrollIntoViewIfNeeded()
    else await dlg.getByText('更新', { exact: true }).first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(OUT, `settings-general-${TAG}.png`) })
    if (await seg.count()) {
      await seg.getByRole('radio', { name: '关闭' }).click()
      await expect(page.getByTestId('settings-toast')).toBeVisible()
      await page.waitForTimeout(300)
      await page.screenshot({ path: join(OUT, `settings-general-${TAG}-off.png`) })
    }
  } finally {
    await run.close()
  }
})
