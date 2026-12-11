// 提示弹在左栏底部（task-ga8e5）交付页的截图：B 浮岛书桌，浅色天青、深色深湖，1440 × 887，虚构的「冰岛旅行」库。
// 真点出来的：白板上改一张卡（白板的提示）+ 关掉后面一个标签（「已关闭「住宿」· 撤销」），左栏展开、收起各一张。
// 改之前、改之后同一份脚本截（改之前提示在底栏、白板正中）。只在给了 CN_SHOTS 时跑：
// CN_SHOTS=<文件夹> npx playwright test e2e/ga8e5-toast-shots.spec.ts
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, leftView, type Running, tabOn } from './app'
import { board, col, FILES, openBoard } from './fixtures/board-doc'

const SHOTS = process.env.CN_SHOTS
test.skip(!SHOTS, '只在截交付页的图时跑（给 CN_SHOTS）')
const TAG = process.env.CN_SHOT_TAG ?? 'after'

const settings = (appearance: Record<string, unknown>) => (v: string) => {
  const ud = join(dirname(v), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, ...appearance } }))
}
async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(450)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS!, `notes-${name}-${TAG}.png`), Buffer.from(b64, 'base64'))
}
/** 后面那个标签上的 ×：关掉它，底下说「已关闭「住宿」」 */
async function closeBehind(page: Page, name: string) {
  const tab = page.getByRole('tab').filter({ hasText: new RegExp(`^${name}$`) }).first()
  await tab.hover()
  await tab.getByRole('button', { name: '关闭标签页' }).click()
}

for (const tone of ['light', 'dark'] as const) {
  test(`提示的位置：${tone === 'light' ? '浅色天青' : '深色深湖'}`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const run = await launch(FILES, {}, settings({ skin: tone === 'light' ? 'sky' : 'petrol', frame: 'b' }))
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
      await openBoard(page, '住宿')
      await openBoard(page, '冰岛十天环岛')
      // 左栏换成「项目」（底下有「在「文件」中显示」那一行）；它在中间开了项目首页，关掉回到白板
      await leftView(page, '项目')
      await page.keyboard.press('Meta+w')
      await expect(tabOn(page)).toHaveText('冰岛十天环岛')
      await page.waitForTimeout(8500)
      // 白板上改一张卡：白板的提示「已修改：文档中已同步此段」
      const card = col(page, '出发前').locator('.db-card', { hasText: '11 月白天' })
      await card.dblclick()
      await expect(card.getByRole('textbox', { name: '卡片内容' })).toBeFocused()
      await page.keyboard.press('Meta+ArrowDown')
      await page.keyboard.type('冬天轮胎要带钉。')
      await board(page).locator('.board-wrap').click({ position: { x: 700, y: 760 } })
      await expect(page.locator('.db-toast')).toContainText('已修改')
      // 关掉后面那个标签：「已关闭「住宿」· 撤销」
      await closeBehind(page, '住宿')
      await expect(page.getByTestId('toast')).toContainText('已关闭「住宿」')
      await expect(tabOn(page)).toHaveText('冰岛十天环岛')
      await shot(run, `${tone}-展开`)
      // 左栏收起再来一句
      await page.waitForTimeout(8500)
      await page.keyboard.press('Meta+\\')
      await expect(page.locator('.win')).toHaveClass(/side-hidden/)
      await openBoard(page, '住宿')
      await openBoard(page, '冰岛十天环岛')
      await closeBehind(page, '住宿')
      await expect(page.getByTestId('toast')).toContainText('已关闭「住宿」')
      await shot(run, `${tone}-收起`)
    } finally {
      await run.close()
    }
  })
}
