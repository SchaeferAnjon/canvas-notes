// 发版前收尾（task-d5lwr）：白板上改卡、外面同时改了同一张卡、外部改动还没送到就存了（机器忙时文件通知晚到几秒）。
// 存卡走「存盘时先比后写」，照样出冲突副本，以前白板底部却说「已修改：文档中已同步此段」，冲突只在软件底栏说。
// 现在说出了冲突，带「打开」，点了开冲突副本；2026-12-14 起在这块白板顶上一条（偏好「提示按四类放」，task-vv9nd），白板底部那条「已修改」收起。
// CN_WATCH_LATE_MS 让文件通知晚 20 秒，一定撞得上
import { expect, test } from '@playwright/test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acts, launch, openNote, pane, tabOn } from './app'

/** 白板（新写法）：空白处三张卡，前面各一行位置 */
const BOARD = (c1: string) => `---\ntype: board\n---\n<!-- card id=c0 x=0 y=80 -->\n十一月\n\n<!-- card id=c1 x=300 y=80 -->\n${c1}\n\n<!-- card id=c2 x=600 y=80 -->\n想写的\n`

test('外部改动还没送到就存卡、撞上同一段：白板顶上说出了冲突，白板底部不再说「已修改」，点「打开」开冲突副本', async () => {
  const run = await launch({ '写作/写作计划.md': BOARD('十二月') }, { CN_WATCH_LATE_MS: '20000' })
  const { page, vault } = run
  const copies = () => readdirSync(join(vault, '写作')).filter((f) => f.includes('冲突'))
  try {
    await openNote(page, '写作计划').catch(() => {})
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await board.locator('.db-card[data-id="c1"]').dblclick()
    const box = pane(page).getByRole('textbox', { name: '卡片内容' })
    await expect(box).toBeFocused()
    await page.keyboard.press('End')
    await page.keyboard.type('我的')
    // 外面改了同一张卡，软件还没收到（通知晚 20 秒）就存
    writeFileSync(join(vault, '写作/写作计划.md'), BOARD('十二月外面的'))
    await page.keyboard.press('Escape')
    await expect(box).toHaveCount(0)
    await expect.poll(() => readFileSync(join(vault, '写作/写作计划.md'), 'utf8')).toContain('\n十二月我的\n')
    await expect.poll(copies).toHaveLength(1)
    const copy = copies()[0]!.replace(/\.md$/, '')
    const said = `《写作计划》的同一段在外部被修改：已保留本地版本，外部版本已存为《${copy}》`
    const toast = page.getByTestId('pane-alert')
    await expect(toast).toContainText(said)
    await expect(page.getByTestId('board-toast')).toHaveCount(0)
    await expect(page.locator('.cn-toast', { hasText: '同一段在外部被修改' })).toHaveCount(0)
    await toast.getByRole('button', { name: '打开' }).click()
    await expect(tabOn(page)).toHaveText(copy)
  } finally {
    await run.close()
  }
})
