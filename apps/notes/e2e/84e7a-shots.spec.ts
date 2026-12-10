/**
 * 交付图（task-84e7a 表格五件）。只在截图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深湖（不给是樱花，和用户一样的浅色主题）。
 * 修前（开发版）修后用同一份脚本、同一个编的库、同一个窗口（1440×900）：开发版没有的那一项就跳过那一下，照样截。
 * 每张只截表格那一块（capturePage 带范围），要框的地方先在页面上画好红框再截；系统右键菜单截不到图，照测试读出来的项画在点的地方。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openNote, pane, type Running } from './app'
import { FILES } from './84e7a-sample'
import { armMenus, type MenuShot, openedMenu, dismissMenu, pickMenu } from './menu'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
test.setTimeout(5 * 60_000)
const tone = DARK ? 'dark' : 'light'
const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sakura', frame: 'b', winBg: 'aurora' } }))
}

type Box = { x: number; y: number; width: number; height: number }
const table = (page: Page) => pane(page).locator('[data-part="表格"]').first()
const cell = (page: Page, row: number, col: number) => table(page).locator(`[data-row="${row}"][data-col="${col}"]`)
/** 一列从 from 行到最后一行那一块 */
const colBox = async (page: Page, k: number, from = -1): Promise<Box> => {
  const a = (await cell(page, from, k).boundingBox())!
  const z = (await table(page).locator(`tbody tr:last-child [data-col="${k}"]`).boundingBox())!
  return { x: a.x, y: a.y, width: a.width, height: z.y + z.height - a.y }
}
const boxOf = async (m: Locator | Box): Promise<Box> => ('x' in m ? m : (await m.first().boundingBox())!)

/**
 * 截表格那一块（上下左右各留一点），marks 画红框。范围只按表格算（修前修后表格一样大），修前修后截的是同一块、并排时一样大；
 * tall：下面一直截到窗口底（菜单开着的那几张，修前修后菜单长短不一样）
 */
async function shot(run: Running, name: string, marks: (Locator | Box)[] = [], tall = false) {
  const { page } = run
  await page.waitForTimeout(450)
  const tb = await boxOf(table(page))
  const x0 = Math.max(0, tb.x - 90)
  const y0 = Math.max(0, tb.y - 60)
  const x1 = Math.min(1440, tb.x + tb.width + 90)
  const y1 = tall ? 900 : Math.min(900, tb.y + tb.height + 50)
  const boxes = await Promise.all(marks.map(boxOf))
  await page.evaluate((bs) => {
    for (const b of bs) {
      const d = document.createElement('div')
      d.className = 'shot-mark'
      Object.assign(d.style, { position: 'fixed', zIndex: '99999', pointerEvents: 'none', left: b.x - 3 + 'px', top: b.y - 3 + 'px', width: b.width + 6 + 'px', height: b.height + 6 + 'px', border: '3px solid #e5322d', borderRadius: '4px', boxSizing: 'border-box' })
      document.body.appendChild(d)
    }
  }, boxes)
  await page.waitForTimeout(120)
  const rect = { x: Math.round(x0), y: Math.round(y0), width: Math.round(x1 - x0), height: Math.round(y1 - y0) }
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toJPEG(86).toString('base64'), rect)
  writeFileSync(join(DIR!, `${name}-${tone}.jpg`), Buffer.from(b64, 'base64'))
  await page.evaluate(() => document.querySelectorAll('.shot-mark').forEach((e) => e.remove()))
}

/** 系统右键菜单画在点的地方（项照测试读出来的，样子照 macOS 菜单）；返回菜单那一块 */
async function drawMenu(page: Page, items: MenuShot[], at: { x: number; y: number }): Promise<Box> {
  return page.evaluate(
    ({ items, at, dark }) => {
      const m = document.createElement('div')
      m.className = 'shot-menu'
      const fg = dark ? '#e8e8e8' : '#1d1d1f'
      Object.assign(m.style, {
        position: 'fixed', zIndex: '99998', left: at.x + 2 + 'px', top: '0px', width: '230px', padding: '5px', borderRadius: '8px',
        background: dark ? 'rgba(44,44,46,0.97)' : 'rgba(246,246,246,0.97)', boxShadow: '0 8px 28px rgba(0,0,0,.28), 0 0 0 0.5px rgba(0,0,0,.25)',
        font: '13px -apple-system, "PingFang SC", sans-serif', color: fg,
      })
      for (const it of items) {
        const r = document.createElement('div')
        if (it.type === 'separator') {
          Object.assign(r.style, { height: '1px', margin: '5px 10px', background: dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.12)' })
        } else {
          r.textContent = (it.checked ? '✓ ' : '') + it.label + (it.submenu ? '  ›' : '')
          Object.assign(r.style, { height: '22px', lineHeight: '22px', padding: it.checked ? '0 10px 0 6px' : '0 10px 0 20px', opacity: it.enabled ? '1' : '0.35', whiteSpace: 'nowrap' })
        }
        m.appendChild(r)
      }
      document.body.appendChild(m)
      const h = m.getBoundingClientRect().height
      m.style.top = Math.max(8, Math.min(at.y + 2, innerHeight - h - 8)) + 'px'
      const b = m.getBoundingClientRect()
      return { x: b.x, y: b.y, width: b.width, height: b.height }
    },
    { items, at, dark: DARK },
  )
}

async function open() {
  const run = await launch(FILES, {}, look)
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(run.page, '阅读清单')
  await expect(table(run.page).locator('tbody tr')).toHaveCount(5)
  await run.page.waitForTimeout(400)
  return run
}

const hasItem = (m: MenuShot[], label: string) => m.some((i) => i.label === label && i.enabled)

/** 每一节开头回到同一个样子：光标放在表格下面那一段末尾，鼠标挪开 */
async function reset(page: Page) {
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await pane(page).locator('.cm-line', { hasText: '读完的写一段笔记' }).click()
  await page.keyboard.press('End')
  await page.mouse.move(5, 5)
  await page.waitForTimeout(300)
}

test('表格五件的修前修后图', async () => {
  const run = await open()
  const { page } = run
  try {
    mkdirSync(DIR!, { recursive: true })
    await armMenus(run)
    const tb = () => table(page).locator('table').boundingBox().then((b) => b!)

    // 1 挨着右边框、下边框
    await reset(page)
    const t = await tb()
    await page.mouse.move(t.x + t.width + 8, t.y + t.height / 2, { steps: 4 })
    await shot(run, 'add-r', [{ x: t.x + t.width - 2, y: t.y, width: 22, height: t.height }])
    await page.mouse.move(t.x + t.width / 2, t.y + t.height + 8, { steps: 4 })
    await shot(run, 'add-b', [{ x: t.x, y: t.y + t.height - 2, width: t.width, height: 16 }])
    // 点下去
    await page.mouse.move(t.x + t.width + 8, t.y + t.height / 2, { steps: 4 })
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(400)
    await shot(run, 'add-r2', [table(page).locator('thead th').last()])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Meta+z')
    await page.waitForTimeout(400)
    await reset(page)

    // 2 右键「页数」那一列第 2 行
    const c = (await cell(page, 1, 2).boundingBox())!
    const at = { x: c.x + c.width / 2, y: c.y + c.height / 2 }
    await cell(page, 1, 2).click({ button: 'right', position: { x: c.width / 2, y: c.height / 2 } })
    const items = await openedMenu(run)
    const mb = await drawMenu(page, items, at)
    await shot(run, 'ctx', [{ x: mb.x, y: mb.y, width: mb.width, height: Math.min(mb.height, 22 * 4 + 10) }], true)
    await page.evaluate(() => document.querySelectorAll('.shot-menu').forEach((e) => e.remove()))

    // 3 按「页数」升序（开发版没有这一项：菜单收起，表格照旧）
    if (hasItem(items, '升序')) await pickMenu(run, '升序')
    else await dismissMenu(run)
    await page.waitForTimeout(400)
    await shot(run, 'sort', [await colBox(page, 2, 0)])
    if (hasItem(items, '升序')) {
      await page.keyboard.press('Meta+z')
      await page.waitForTimeout(300)
    }
    await reset(page)

    // 4 点行把手：菜单开着；Esc 以后
    await cell(page, 2, 1).hover()
    await pane(page).locator('.tbl-rgrip').click()
    await page.waitForTimeout(300)
    await shot(run, 'grip1', [table(page).locator('tbody tr').nth(2)], true)
    await page.keyboard.press('Escape')
    await page.mouse.move(5, 5)
    await page.waitForTimeout(500)
    await shot(run, 'grip2', [table(page).locator('tbody tr').nth(2)])
    await reset(page)
    // 列把手
    await cell(page, 1, 2).hover()
    await pane(page).locator('.tbl-cgrip').click()
    await page.keyboard.press('Escape')
    await page.mouse.move(5, 5)
    await page.waitForTimeout(500)
    await shot(run, 'grip3', [await colBox(page, 2)])
    await reset(page)

    // 5 格子里连点三下
    await cell(page, 1, 1).click({ clickCount: 3 })
    await page.mouse.move(5, 5)
    await page.waitForTimeout(400)
    await shot(run, 'triple', [cell(page, 1, 1)])
  } finally {
    await run.close()
  }
})
