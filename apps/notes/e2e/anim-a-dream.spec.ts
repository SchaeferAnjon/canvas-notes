/**
 * 梦游报告顶上的前后对比小动画（设计页 154 版本 A）：用户 11-27 定拿掉了（梦游界面重新设计 task-k0v8u「要你定的事」第 4 件），生长图里也不再用；
 * 报告顶上只留一行「新链接 N · 在生长图中查看」。这里测：报告顶上没有小动画、没有出错，那一行在；再开报告、「减少动态效果」开着也一样。
 * 都是真点，窗口不上屏（CN_E2E=1），样本库 dream2（编的）。
 */
import { expect, test, type Page } from '@playwright/test'
import { launch } from './app'
import { DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'

async function dreamAndOpen(page: Page) {
  const card = page.getByTestId('dream-card')
  await card.getByRole('button', { name: '立即梦游' }).click()
  await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
  await card.getByRole('button', { name: '查看报告' }).click()
  const panel = page.getByRole('complementary', { name: '梦游报告' })
  await expect(panel.getByTestId('dream-item').first()).toBeVisible({ timeout: 20_000 })
  return panel
}

test('报告顶上不再放前后对比小动画：只留「新链接 N · 在生长图中查看」一行；再打开也一样；不出错', async () => {
  test.setTimeout(180_000)
  const run = await launch(DREAM2_VAULT, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page } = run
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => /Content Security Policy|unsafe-eval/i.test(m.text()) && errors.push(m.text()))
  try {
    const panel = await dreamAndOpen(page)
    await expect(panel.getByTestId('dream-replay')).toHaveCount(0)
    await expect(panel.getByTestId('dream-replay-range')).toHaveCount(0)
    expect(await page.evaluate(() => 'cnDreamReplay' in window)).toBe(false)
    await expect(panel.getByTestId('dream-growth-link')).toHaveText(/^新链接 \d+ · 在生长图中查看$/)
    // 关上再开报告：还是一样，进度和第一条在最上面
    await panel.getByRole('button', { name: '关闭梦游报告' }).click()
    await expect(panel).toHaveCount(0)
    await page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: '梦游报告', exact: true }).click()
    await expect(panel.getByTestId('dream-progress')).toBeVisible()
    await expect(panel.getByTestId('dream-replay')).toHaveCount(0)
    await expect(panel.getByTestId('dream-growth-link')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})

test('系统「减少动态效果」开着：报告照样没有小动画，直接是列表', async () => {
  test.setTimeout(150_000)
  const run = await launch(DREAM2_VAULT, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page } = run
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const panel = await dreamAndOpen(page)
    await expect(panel.getByTestId('dream-replay')).toHaveCount(0)
    await expect(panel.getByTestId('dream-progress')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('reduced.png') })
  } finally {
    await run.close()
  }
})
