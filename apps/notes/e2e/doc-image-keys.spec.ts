// 看大图开着时键盘只认 ← → 和 Esc（2026-11-27 用户定）：以前焦点留在下面的文档里，打字打进文档、选中图按退格把图删掉。
// 真按：大图开着时按字母、退格、回车、Tab、⌘Z、⌘V，文档和文件都不变；← → 换图、Esc 关；关掉后光标还在原处，打字照常进文档；⌘W 关标签时大图跟着关。
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openNote, pane, restoreClipboard, saveClipboard, tabOn, waitSaved } from './app'
import { solidPng } from './fixtures/png'

const DOC = '# 两图\n\n上一段。\n\n![](附件/两图/a.png)\n\n中间一段。\n\n![](附件/两图/b.png)\n\n下一段。\n'
const VAULT = {
  '两图.md': DOC,
  '附件/两图/a.png': solidPng(160, 100, [40, 120, 200]),
  '附件/两图/b.png': solidPng(120, 90, [200, 120, 40]),
}
const ed = (page: Page) =>
  pane(page)
    .locator('.cm-editor')
    .evaluate((el) => {
      const e = el as HTMLElement & { cnSel: { anchor: number; head: number }; cnText: string }
      return { sel: e.cnSel, text: e.cnText }
    })

test('大图开着：字母、退格、回车、Tab、⌘Z、⌘V 都不进文档；← → 换图、Esc 关；关了光标还在原处、打字照常；⌘W 关标签时大图跟着关', async () => {
  const run = await launch(VAULT)
  const { page, vault, app } = run
  const clip = await saveClipboard(app)
  try {
    await openNote(page, '两图')
    // 先打一个字：⌘Z 有东西可撤
    await pane(page).locator('.cm-line', { hasText: '上一段。' }).click()
    await page.keyboard.press('End')
    await page.keyboard.type('改')
    await waitSaved(page)
    const edited = DOC.replace('上一段。', '上一段。改')
    expect(readFileSync(join(vault, '两图.md'), 'utf8')).toBe(edited)
    await app.evaluate(({ clipboard }) => clipboard.writeText('贴进来的字'))

    const imgs = pane(page).locator('.cm-content .cm-image img')
    await imgs.nth(0).click()
    const big = page.getByRole('dialog', { name: '查看大图' })
    await expect(big.locator('p')).toContainText('a.png')
    const before = await ed(page)
    expect(before.text).toBe(edited)

    for (const k of ['x', 'Backspace', 'Enter', 'Tab', 'Delete', 'Meta+z', 'Meta+v']) {
      await page.keyboard.press(k)
      await expect(big).toBeVisible()
    }
    await page.keyboard.type('一串字')
    await page.waitForTimeout(800)
    expect(await ed(page)).toEqual(before)
    expect(readFileSync(join(vault, '两图.md'), 'utf8')).toBe(edited)

    // ← → 换图，Esc 关
    await page.keyboard.press('ArrowRight')
    await expect(big.locator('p')).toContainText('b.png')
    await page.keyboard.press('ArrowLeft')
    await expect(big.locator('p')).toContainText('a.png')
    await page.keyboard.press('Escape')
    await expect(big).toHaveCount(0)

    // 关了：光标还在原处（选中的还是那张图），打字照常进文档、落在图下面
    expect((await ed(page)).sel).toEqual(before.sel)
    await page.keyboard.type('后来')
    await waitSaved(page)
    expect(readFileSync(join(vault, '两图.md'), 'utf8')).toBe(edited.replace('\n\n中间一段。', '\n\n后来\n\n中间一段。'))

    // ⌘W 关掉这个标签：大图跟着关
    await imgs.nth(1).click()
    await expect(big.locator('p')).toContainText('b.png')
    await page.keyboard.press('Meta+w')
    await expect(tabOn(page)).not.toHaveText('两图')
    await expect(big).toHaveCount(0)
  } finally {
    await restoreClipboard(app, clip)
    await run.close()
  }
})
