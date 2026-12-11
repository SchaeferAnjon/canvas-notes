/**
 * 测试模式的「现在」（CN_E2E_NOW，task-d5lwr，src/shared/test-clock.ts）：
 * - 给了：主进程和界面的钟都从那一刻起走（两边差不到 2 秒），待办按它分「过期 / 今天 / 明天」，勾掉写进文件的 ✅ 也是那一天
 * - 没给：Date 是原来那个，钟就是真钟
 * 一律真点；无头（CN_E2E=1）、临时库。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView } from './app'

const TODO = '# 待办\n\n- [ ] 昨天的 📅 2027-03-14\n- [ ] 今天的 📅 2027-03-15\n- [ ] 明天的 📅 2027-03-16\n'
const cell = (page: Page) => page.locator('aside.side[aria-label="待办"]')
const subs = (scope: Locator) => scope.locator('.td-sub').evaluateAll((els) => els.map((e) => [...e.childNodes].map((n) => (n.textContent ?? '').trim()).filter(Boolean).join(' ')))
const ymd = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()]

test('给了 CN_E2E_NOW：主进程和界面都是那一天，待办按它分过期 / 今天 / 明天，勾掉写的 ✅ 也是那一天', async () => {
  const run = await launch({ '收件箱/待办.md': TODO }, { CN_E2E_NOW: '2027-03-15T12:00:00' })
  const { page } = run
  try {
    const main = await run.app.evaluate(() => ({ now: Date.now(), d: new Date().toString() }))
    const ui = await page.evaluate(() => ({ now: Date.now(), d: new Date().toString() }))
    expect(main.d).toMatch(/Mar 15 2027 12:0/)
    expect(ui.d).toMatch(/Mar 15 2027 12:0/)
    expect(Math.abs(ui.now - main.now)).toBeLessThan(2000)
    expect(ymd(new Date(main.now))).toEqual([2027, 3, 15])

    await leftView(page, '待办')
    await cell(page).getByRole('tab', { name: '未来 7 天' }).click()
    await expect.poll(() => subs(cell(page))).toEqual(['过期 1', '今天 1', '明天 1', '以后'])
    const row = cell(page).locator('.td-r').filter({ has: page.locator('.td-t', { hasText: /^今天的$/ }) })
    await row.getByRole('checkbox').click()
    await expect.poll(() => readFileSync(join(run.vault, '收件箱/待办.md'), 'utf8')).toContain('- [x] 今天的 📅 2027-03-15 ✅ 2027-03-15')
  } finally {
    await run.close()
  }
})

test('没给 CN_E2E_NOW：主进程和界面的 Date 是原来那个，钟就是真钟', async () => {
  const run = await launch({ 'a.md': '# a\n' })
  const { page } = run
  try {
    const now = Date.now()
    for (const got of [await run.app.evaluate(() => ({ now: Date.now(), native: Date.toString() })), await page.evaluate(() => ({ now: Date.now(), native: Date.toString() }))]) {
      expect(got.native).toContain('[native code]')
      expect(Math.abs(got.now - now)).toBeLessThan(10_000)
    }
  } finally {
    await run.close()
  }
})
