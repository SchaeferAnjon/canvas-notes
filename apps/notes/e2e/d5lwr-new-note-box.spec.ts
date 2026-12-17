// ⌘N 新建笔记还没开好就按 ⌘O / ⌘K：新笔记建好时不抢打开框的光标（task-d5lwr）。
// 修之前：新笔记一开好就切过去、编辑器抢走光标，打开框还开着，后面打的字和回车进了新笔记，
// 标题「未命名」被换掉、文件跟着改名（settings-a-items 偶发「开成『手记』」就是这个）。
// 现在照「建的时候换了标签」那条路：打开框开着时新笔记在后台开标签；框里选了一篇就切到那篇，esc 回到新笔记、光标进编辑器（照 VS Code）。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, pane, slowDisk, tabOn, type Running } from './app'

const NOTE = '# 随手记\n\n一段字。\n'
const NEW = '# 未命名\n\n'
const BOX = {
  o: { dialog: '快速打开', input: '快速打开文件' },
  k: { dialog: '搜索和命令', input: '搜索笔记、输入网址或命令' },
} as const

/** 后台开着的新笔记那个标签（没在前面） */
const newTab = (page: Page) => page.locator('.tabs .tab[data-path="收件箱/未命名.md"]')
const inbox = (run: Running) => (existsSync(join(run.vault, '收件箱')) ? readdirSync(join(run.vault, '收件箱')).sort() : [])

for (const key of ['o', 'k'] as const) {
  const box = BOX[key]

  test(`⌘N 后马上 ⌘${key.toUpperCase()} 打字回车：字全进打开框，开的是选的那篇；新笔记在后台，没改名、一个字节没改`, async () => {
    const run = await launch({ '随手记.md': NOTE })
    const { page, vault } = run
    try {
      // 盘慢：新笔记在打完字以后才建好，「打开框开着时新笔记好了」每次都撞得上
      await slowDisk(run, { write: 1200, read: 400 })
      await page.keyboard.press('Meta+n')
      await page.keyboard.press(`Meta+${key}`)
      await page.keyboard.type('随手记')
      const input = page.getByRole('textbox', { name: box.input })
      // 新笔记建好了：标签在后台，打开框还接着光标、字一个不少
      await expect(newTab(page)).toHaveCount(1, { timeout: 10_000 })
      await expect(newTab(page)).not.toHaveClass(/\bon\b/)
      await page.waitForTimeout(300)
      await expect(input).toBeFocused()
      await expect(input).toHaveValue('随手记')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog', { name: box.dialog })).toHaveCount(0)
      await expect(tabOn(page)).toHaveAttribute('data-path', '随手记.md')
      await page.waitForTimeout(1500)
      expect(inbox(run)).toEqual(['未命名.md'])
      expect(readFileSync(join(vault, '收件箱/未命名.md'), 'utf8')).toBe(NEW)
      expect(readFileSync(join(vault, '随手记.md'), 'utf8')).toBe(NOTE)
      await expect(newTab(page)).toHaveText('未命名')
    } finally {
      await run.close()
    }
  })

  test(`⌘N 后马上 ⌘${key.toUpperCase()}（盘不慢）打字回车：字全进打开框，新笔记文件不变`, async () => {
    const run = await launch({ '随手记.md': NOTE })
    const { page, vault } = run
    try {
      await page.keyboard.press('Meta+n')
      await page.keyboard.press(`Meta+${key}`)
      await page.keyboard.type('随手记')
      await expect(page.getByRole('textbox', { name: box.input })).toHaveValue('随手记')
      await page.keyboard.press('Enter')
      await expect(tabOn(page)).toHaveAttribute('data-path', '随手记.md')
      await expect.poll(() => inbox(run)).toEqual(['未命名.md'])
      await page.waitForTimeout(1500)
      expect(inbox(run)).toEqual(['未命名.md'])
      expect(readFileSync(join(vault, '收件箱/未命名.md'), 'utf8')).toBe(NEW)
      expect(readFileSync(join(vault, '随手记.md'), 'utf8')).toBe(NOTE)
    } finally {
      await run.close()
    }
  })

  test(`⌘N 后马上 ⌘${key.toUpperCase()}，新笔记好了以后按 esc：回到新笔记、光标在它的编辑器里，文件没被改`, async () => {
    const run = await launch({ '随手记.md': NOTE })
    const { page, vault } = run
    try {
      await slowDisk(run, { write: 1200, read: 400 })
      await page.keyboard.press('Meta+n')
      await page.keyboard.press(`Meta+${key}`)
      await page.keyboard.type('随')
      await expect(newTab(page)).toHaveCount(1, { timeout: 10_000 })
      await expect(page.getByRole('textbox', { name: box.input })).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog', { name: box.dialog })).toHaveCount(0)
      await expect(tabOn(page)).toHaveAttribute('data-path', '收件箱/未命名.md')
      await expect(pane(page).locator('.cm-content')).toBeFocused()
      await page.waitForTimeout(1500)
      expect(inbox(run)).toEqual(['未命名.md'])
      expect(readFileSync(join(vault, '收件箱/未命名.md'), 'utf8')).toBe(NEW)
    } finally {
      await run.close()
    }
  })
}

// 盘快时 ⌘K 晚到一点（机器忙），新笔记已经开好、标题「未命名」被软件全选着：这不算用户选了字，⌘K 照旧是搜索，不把「未命名」变成链接（task-25a0w）。
// 用户自己选了字按 ⌘K 是加链接（keys.spec.ts）
test('新笔记开好了、「未命名」全选着按 ⌘K：是搜索，不加链接；自己选一下标题再按才加链接', async () => {
  const run = await launch({ '随手记.md': NOTE })
  const { page, vault } = run
  try {
    await page.keyboard.press('Meta+n')
    await expect(tabOn(page)).toHaveAttribute('data-path', '收件箱/未命名.md')
    const cm = pane(page).locator('.cm-content')
    await expect(cm).toBeFocused()
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('未命名')
    await page.keyboard.press('Meta+k')
    const input = page.getByRole('textbox', { name: BOX.k.input })
    await expect(input).toBeFocused()
    await page.keyboard.type('随手记')
    await expect(input).toHaveValue('随手记')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: BOX.k.dialog })).toHaveCount(0)
    await expect(cm).not.toContainText('[')
    // 自己选：点进标题，再全选回标题，⌘K 加链接
    await cm.locator('.cm-line', { hasText: '未命名' }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Shift+Home')
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('未命名')
    // 加链接会用剪贴板里的网址（这时写成整条链接，方括号收起来）；先放一句普通的字，不看这台机器上原来拷了什么
    await run.app.evaluate(({ clipboard }) => clipboard.writeText('普通的字'))
    await page.keyboard.press('Meta+k')
    await expect(cm).toContainText('[未命名](')
    await expect(page.getByRole('dialog', { name: BOX.k.dialog })).toHaveCount(0)
    await page.keyboard.press('Meta+z')
    await page.waitForTimeout(1500)
    expect(readFileSync(join(vault, '收件箱/未命名.md'), 'utf8')).toBe(NEW)
  } finally {
    await run.close()
  }
})
