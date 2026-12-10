/**
 * 白板顶上那条「N 张卡已离开所属节 · 摆回原样 ×」和选中卡片后的操作条同时在时不叠（task-d5lwr）。
 * 以前操作条照「浮在选区上方 10」放，选的卡在第一行时正好落进顶上那一行，盖住提示条右半，「摆回原样」和 × 点不到。
 * 现在操作条让开顶上那一行里的东西（提示条、消失笔、缩放 · 收件箱）：上面放不下翻到卡片下面。
 * 都是真拖、真点：两张卡拖到提示条右半正下方，点上面那张出「已选 1 张」那条，量两者的框不相交；
 * 再加选下面那张出「已选 2 张」那条也量一遍；然后用鼠标点提示条上按钮的正中（被盖着就点到操作条上，不生效），「摆回原样」和 × 都要生效。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, waitSaved } from './app'
import { board, col, FILES, openBoard } from './fixtures/board-doc'

const TRAVEL = '项目/冰岛十天环岛.md'
const hint = (page: Page) => board(page).locator('.db-hint[data-kind="moved"]')

type Box = { x: number; y: number; width: number; height: number }
const meets = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y + 10, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 14 })
  await page.waitForTimeout(80)
  await page.mouse.up()
}

/** 顶上那一行里看得见的每一样（提示条、消失笔、缩放 · 收件箱）都不和操作条相交 */
async function clearOfTop(page: Page, bar: Locator) {
  await expect(bar).toBeVisible()
  await expect(bar).not.toHaveClass(/hide/)
  const b = (await bar.boundingBox())!
  const tops = await board(page).locator('.db-top > *').all()
  expect(tops.length).toBeGreaterThan(1)
  for (const el of tops) {
    const r = await el.boundingBox()
    if (!r || !r.width) continue
    expect(meets(b, r), `操作条 ${JSON.stringify(b)} 盖住了顶上的 ${await el.getAttribute('class')} ${JSON.stringify(r)}`).toBe(false)
  }
}

/** 用鼠标点这颗按钮的正中（像人一样：被别的东西盖着就点到别的东西上） */
async function clickCenter(page: Page, el: Locator) {
  const r = (await el.boundingBox())!
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)
}

/**
 * 两张卡拖出各自那一节（顶上出「2 张卡已离开所属节 · 摆回原样 ×」），再横着挪到提示条右半（「摆回原样」和 × 之间）正下方、一上一下，
 * 然后往下滚白板，让上面那张停在顶上那一行下面 24：照旧的排法操作条（卡片上方 10、40 高）正好落在提示条上
 */
async function underHint(page: Page) {
  const w = (await board(page).locator('.board-wrap').boundingBox())!
  const out = async (column: string, text: string, y: number) => {
    const c = (await col(page, column).locator('.db-card', { hasText: text }).boundingBox())!
    await dragTo(page, { x: c.x + 40, y: c.y + 16 }, { x: w.x + w.width / 2, y })
  }
  await out('出发前', '11 月白天', w.y + w.height - 300)
  await expect(hint(page)).toContainText('1 张卡已离开所属节')
  await out('住哪', '南岸在维克', w.y + w.height - 150)
  await expect(hint(page)).toContainText('2 张卡已离开所属节')
  const reset = hint(page).getByRole('button', { name: '摆回原样' })
  const x = hint(page).getByRole('button', { name: '先藏起这条' })
  await expect(reset).toBeVisible()

  const first = board(page).locator('.db-card.placed', { hasText: '11 月白天' })
  const second = board(page).locator('.db-card.placed', { hasText: '南岸在维克' })
  const rb = (await reset.boundingBox())!
  const xb = (await x.boundingBox())!
  const mid = (rb.x + xb.x + xb.width) / 2
  for (const card of [first, second]) {
    const c = (await card.boundingBox())!
    await dragTo(page, { x: c.x + 40, y: c.y + 16 }, { x: mid - c.width / 2 + 40, y: c.y + 16 })
    await waitSaved(page)
  }
  const h = (await hint(page).boundingBox())!
  let c = (await first.boundingBox())!
  await page.mouse.move(w.x + w.width - 60, w.y + w.height - 60)
  await page.mouse.wheel(0, c.y - (h.y + h.height + 24))
  await expect.poll(async () => Math.round((await first.boundingBox())!.y)).toBeLessThan(h.y + h.height + 40)
  c = (await first.boundingBox())!
  expect(Math.abs(c.x + c.width / 2 - mid)).toBeLessThan(30)
  expect(c.y - (h.y + h.height)).toBeLessThan(40)
  await expect(second).toBeInViewport()
  await expect(hint(page)).toContainText('2 张卡已离开所属节')
  return { placed: first, second, reset, x }
}

test('顶上提示条和选中操作条同时在：两者不相交，「摆回原样」和 × 都点得到、都生效', async () => {
  const run = await launch(FILES)
  const { page, vault } = run
  const file = () => readFileSync(join(vault, TRAVEL), 'utf8')
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await openBoard(page, '冰岛十天环岛')
    await expect(board(page)).toBeVisible()

    const { placed, second, reset, x } = await underHint(page)

    // 点这张卡：出「已选 1 张 · 样式 · 删除」，不盖顶上那一行
    await placed.click({ position: { x: 30, y: 12 } })
    const one = page.getByTestId('decor-cardbar')
    await expect(one.locator('.cnt')).toHaveText('已选 1 张')
    await clearOfTop(page, one)
    // 按钮正中点下去，最上面的就是按钮自己
    for (const b of [reset, x]) {
      const onTop = await b.evaluate((btn) => {
        const r = btn.getBoundingClientRect()
        return btn.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })
      expect(onTop, `${(await b.getAttribute('aria-label')) ?? (await b.textContent())} 正中被盖住`).toBe(true)
    }

    // ⇧ 再选一张：出「已选 2 张」那条，也不盖顶上那一行
    await second.click({ position: { x: 30, y: 12 }, modifiers: ['Shift'] })
    const many = page.getByTestId('db-selbar')
    await expect(many.locator('.cnt')).toHaveText('已选 2 张')
    await clearOfTop(page, many)

    // Esc 取消选择、再只选上面那张，真点「摆回原样」：两张卡回到各自那一节，位置行去掉，条子收起
    await page.keyboard.press('Escape')
    await expect(many).toHaveCount(0)
    await placed.click({ position: { x: 30, y: 12 } })
    await expect(one).toBeVisible()
    await clearOfTop(page, one)
    await clickCenter(page, reset)
    await expect(board(page).locator('.db-card.placed')).toHaveCount(0)
    await expect(hint(page)).toHaveCount(0)
    await expect(board(page).locator('.db-toast')).toContainText('已还原布局')
    await waitSaved(page)
    expect(file()).toBe(FILES[TRAVEL])

    // ⌘Z：卡又摆回提示条下面，条子回来；再选中它，真点 ×：条子收起，文件不动
    await page.keyboard.press('Meta+z')
    await expect(board(page).locator('.db-card.placed')).toHaveCount(2)
    await expect(hint(page)).toContainText('2 张卡已离开所属节')
    await waitSaved(page)
    const before = file()
    expect(before).toMatch(/<!-- card id=d1 x=\d+ y=\d+ -->\n11 月白天/)
    expect(before).toMatch(/<!-- card id=\w+ x=\d+ y=\d+ -->\n南岸在维克/)
    await placed.click({ position: { x: 30, y: 12 } })
    await expect(one.locator('.cnt')).toHaveText('已选 1 张')
    await clearOfTop(page, one)
    await clickCenter(page, x)
    await expect(hint(page)).toHaveCount(0)
    await expect(board(page).locator('.db-card.placed')).toHaveCount(2)
    await page.waitForTimeout(600)
    expect(file()).toBe(before)
  } finally {
    await run.close()
  }
})

/** 改前改后对照：CN_SHOTS_DIR 给了存那里，不给存 test-results/d5lwr-shots/。只截图，不验收 */
const DIR = process.env.CN_SHOTS_DIR ?? join(__dirname, '../test-results/d5lwr-shots')
for (const [tone, skin] of [
  ['light', 'sky'],
  ['dark', 'pine'],
] as const) {
  test(`对照截图（${tone}）`, async () => {
    mkdirSync(DIR, { recursive: true })
    const run = await launch(FILES)
    const { page, app } = run
    try {
      await page.evaluate((s) => window.cn.setSettings({ appearance: { followSystem: false, skin: s, frame: 'b' } }), skin)
      await page.reload()
      await page.locator('.vault b').waitFor()
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
      await openBoard(page, '冰岛十天环岛')
      await expect(board(page)).toBeVisible()
      const w = (await board(page).locator('.board-wrap').boundingBox())!
      const { placed, second } = await underHint(page)
      await placed.click({ position: { x: 30, y: 12 } })
      await expect(page.getByTestId('decor-cardbar')).toBeVisible()
      await page.mouse.move(w.x + w.width - 200, w.y + w.height - 100)
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(DIR, `${tone}-one.png`) })
      await second.click({ position: { x: 30, y: 12 }, modifiers: ['Shift'] })
      await expect(page.getByTestId('db-selbar')).toBeVisible()
      await page.mouse.move(w.x + w.width - 200, w.y + w.height - 100)
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(DIR, `${tone}-two.png`) })
    } finally {
      await run.close()
    }
  })
}
