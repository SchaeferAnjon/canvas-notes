// 文档里的图按原比例显示，不随栏宽变形（2026-11-26，用户：「当 3 个都开着的时候它的比例是正常的，但是左右都没开的时候它的比例就不对」）。
// 同一张 16:10 的图，三栏都开、只关左栏、左右都关三种宽度下量显示出来的宽高比，和 1.6 差不到 1%。
import { expect, test, type Page } from '@playwright/test'
import { launch, openAi, openNote, pane } from './app'
import { solidPng } from './fixtures/png'

const VAULT = {
  '比例.md': '# 比例\n\n一张 16:10 的图：\n\n![白板](附件/比例/wide.png)\n\n结尾。\n',
  '附件/比例/wide.png': solidPng(1600, 1000, [200, 120, 40]),
}

const ratio = (page: Page) =>
  pane(page)
    .locator('.cm-content .cm-image img')
    .evaluate((e) => {
      const r = e.getBoundingClientRect()
      return { w: r.width, h: r.height, col: e.closest('.cm-content')!.getBoundingClientRect().width }
    })

test('同一张 16:10 的图：三栏都开、只关左栏、左右都关，显示出来都是 1.6 的宽高比（差不到 1%），不宽过这一栏', async () => {
  const run = await launch(VAULT)
  const { page } = run
  try {
    await openNote(page, '比例')
    await expect(pane(page).locator('.cm-content .cm-image img')).toBeVisible()
    await expect.poll(() => pane(page).locator('.cm-content .cm-image img').evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(1600)
    const check = async () => {
      await page.waitForTimeout(400)
      const r = await ratio(page)
      expect(Math.abs(r.w / r.h / 1.6 - 1)).toBeLessThan(0.01)
      expect(r.w).toBeLessThanOrEqual(r.col + 0.5)
      return r
    }
    // 三栏都开
    await openAi(page)
    await expect(page.locator('.win')).toHaveClass(/with-right/)
    const a = await check()
    // 只关左栏
    await pane(page).locator('.cm-content .cm-line').first().click()
    await page.keyboard.press('Meta+Backslash')
    await expect(page.locator('.win')).toHaveClass(/side-hidden/)
    const b = await check()
    // 左右都关
    await page.getByRole('button', { name: /^(收起 AI|Hide AI chat)$/ }).first().click()
    await expect(page.locator('.win')).not.toHaveClass(/with-right/)
    const c = await check()
    // 栏真的变宽了（量的是三种不同的宽度）
    expect(c.col).toBeGreaterThan(a.col)
    expect(b.col).toBeGreaterThanOrEqual(a.col)
  } finally {
    await run.close()
  }
})
