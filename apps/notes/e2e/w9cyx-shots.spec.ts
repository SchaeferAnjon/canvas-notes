/**
 * 交付图（task-w9cyx PDF 右键「在白板中打开笔记」、白板上新记的一问让开手写）。只在截图时跑：CN_SHOTS=目录，
 * CN_SHOT_TONE=dark 截深色（不给是浅色），CN_SHOT_TAG=before|after 写进文件名。修前（开发版，CN_E2E_MAIN 指过去）修后同一份脚本：
 * 开发版没有那一项菜单，就只截菜单、不点；白板都从标签条右边「白板」切过去。系统右键菜单截不到，照测试读出来的项画在点的地方。
 * 每张图旁边写一份 <图>.boxes.json（交付页的编号框，图上的像素）。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { freeInkBoxes, inkPathOf } from '@cn/format'
import { acts, launch, leftView, pane, rail, type Running, tabOn, waitSaved } from './app'
import { LECTURE } from './fixtures/pdf'
import { scribble, underline, circle } from './ink-samples'
import { armMenus, dismissMenu, type MenuShot, openedMenu, pickMenu } from './menu'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
const TAG = process.env.CN_SHOT_TAG ?? 'after'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
test.setTimeout(5 * 60_000)
const tone = DARK ? 'dark' : 'light'

const A = '课程/线代/第3讲 线性映射.pdf'
const B = '课程/线代/第4讲 特征值.pdf'
const NOTE_A = '课程/线代/第3讲 线性映射 笔记.md'

const tree = (page: Page) => page.locator('aside.side').getByRole('tree')
const row = (page: Page, p: string) => tree(page).locator(`[data-sel="${p}"]`)
const docBoard = (page: Page) => pane(page).getByTestId('doc-board')
const pdfPane = (page: Page) => page.locator('.pdfpane:not([hidden])')
const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })

type Box = { x: number; y: number; w: number; h: number }
type Mark = { n: number; box: Box; what: string; color?: 'red' | 'green' }

async function shot(run: Running, name: string, marks: Mark[] = []) {
  await run.page.waitForTimeout(500)
  const png = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  const buf = Buffer.from(png, 'base64')
  const w = buf.readUInt32BE(16)
  const h = buf.readUInt32BE(20)
  const k = w / 1440
  const file = `${name}-${TAG}-${tone}.png`
  writeFileSync(join(DIR!, file), buf)
  writeFileSync(
    join(DIR!, `${name}-${TAG}-${tone}.boxes.json`),
    JSON.stringify({ size: [w, h], items: marks.map((m) => ({ n: m.n, box: [m.box.x, m.box.y, m.box.w, m.box.h].map((v) => Math.round(v * k)), color: m.color ?? 'red', what: m.what })) }, null, 1),
  )
}

/** 系统右键菜单画在点的地方（样子照 macOS 菜单）；返回每一项的位置（窗口坐标） */
async function drawMenu(page: Page, items: MenuShot[], at: { x: number; y: number }): Promise<{ label: string; box: Box }[]> {
  return page.evaluate(
    ({ items, at, dark }) => {
      const m = document.createElement('div')
      m.className = 'shot-menu'
      Object.assign(m.style, {
        position: 'fixed', zIndex: '99998', left: at.x + 2 + 'px', top: at.y + 2 + 'px', width: '250px', padding: '5px', borderRadius: '8px',
        background: dark ? 'rgba(44,44,46,0.97)' : 'rgba(246,246,246,0.97)', boxShadow: '0 8px 28px rgba(0,0,0,.28), 0 0 0 0.5px rgba(0,0,0,.25)',
        font: '13px -apple-system, "PingFang SC", sans-serif', color: dark ? '#e8e8e8' : '#1d1d1f',
      })
      const rows: { label: string; el: HTMLElement }[] = []
      for (const it of items) {
        const r = document.createElement('div')
        if (it.type === 'separator') Object.assign(r.style, { height: '1px', margin: '5px 10px', background: dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.12)' })
        else {
          r.textContent = it.label + (it.submenu ? '  ›' : '')
          Object.assign(r.style, { height: '22px', lineHeight: '22px', padding: '0 10px 0 20px', opacity: it.enabled ? '1' : '0.35', whiteSpace: 'nowrap' })
          rows.push({ label: it.label, el: r })
        }
        m.appendChild(r)
      }
      document.body.appendChild(m)
      const h = m.getBoundingClientRect().height
      m.style.top = Math.max(8, Math.min(at.y + 2, innerHeight - h - 8)) + 'px'
      return rows.map(({ label, el }) => {
        const b = el.getBoundingClientRect()
        return { label, box: { x: b.x, y: b.y, w: b.width, h: b.height } }
      })
    },
    { items, at, dark: DARK },
  )
}
const clearMenu = (page: Page) => page.evaluate(() => document.querySelectorAll('.shot-menu').forEach((e) => e.remove()))

async function openFolder(page: Page, p: string) {
  const r = row(page, p)
  if ((await r.getAttribute('aria-expanded')) !== 'true') await r.click()
  await expect(r).toHaveAttribute('aria-expanded', 'true')
}

async function ask(page: Page, a: [number, number], b: [number, number]) {
  const pg = pdfPane(page).locator('.pdfpage[data-page="1"]')
  await expect(pg.locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
  const p = (await pg.boundingBox())!
  const n = await ai(page).getByTestId('reading-msg').count()
  await page.keyboard.down('Meta')
  await page.mouse.move(p.x + p.width * a[0], p.y + p.height * a[1])
  await page.mouse.down()
  await page.mouse.move(p.x + p.width * b[0], p.y + p.height * b[1], { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Meta')
  await expect(ai(page).getByTestId('reading-att')).toHaveCount(1)
  await ai(page).getByRole('textbox', { name: '问 AI' }).press('Enter')
  await expect(ai(page).getByTestId('reading-msg')).toHaveCount(n + 1)
  await expect(ai(page).getByTestId('reading-msg').last().getByTestId('ai-noted')).toHaveAttribute('data-state', 'done', { timeout: 20_000 })
}

/** 白板坐标的一块 → 窗口坐标 */
const toClient = (page: Page, b: Box) =>
  docBoard(page).evaluate((root, b) => {
    const plane = root.querySelector<HTMLElement>('.db-plane')!
    const r = plane.getBoundingClientRect()
    const z = Number(getComputedStyle(plane).zoom) || 1
    return { x: r.left + b.x * z, y: r.top + b.y * z, w: b.w * z, h: b.h * z }
  }, b)
const colsClient = (page: Page): Promise<Box[]> =>
  docBoard(page).evaluate((root) =>
    [...root.querySelectorAll('.db-plane > .db-cols > .db-row > *')].map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: Math.min(r.height, innerHeight - r.y - 8) }
    }),
  )
const colsPlane = (page: Page): Promise<Box[]> =>
  docBoard(page).evaluate((root) => {
    const plane = root.querySelector<HTMLElement>('.db-plane')!
    const base = plane.getBoundingClientRect()
    const z = Number(getComputedStyle(plane).zoom) || 1
    return [...plane.querySelectorAll(':scope > .db-cols > .db-row > *')].map((el) => {
      const r = el.getBoundingClientRect()
      return { x: (r.left - base.left) / z, y: (r.top - base.top) / z, w: r.width / z, h: r.height / z }
    })
  })

test('PDF 右键在白板中打开笔记、白板上新记的一问让开手写：交付图', async () => {
  const run = await launch({ [A]: LECTURE, [B]: LECTURE }, { CN_AI_FAKE: '1' }, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sakura', frame: 'b', winBg: 'aurora' } }))
  })
  const { page, vault } = run
  try {
    mkdirSync(DIR!, { recursive: true })
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await armMenus(run)
    await leftView(page, '文件')
    await openFolder(page, '课程')
    await openFolder(page, '课程/线代')

    // 读 PDF 问两处，笔记自动记下两问
    await row(page, A).click()
    await expect(tabOn(page)).toHaveText('第3讲 线性映射.pdf')
    await rail(page).getByRole('button', { name: '打开 AI' }).click()
    await ask(page, [0.1, 0.12], [0.7, 0.2])
    await ask(page, [0.1, 0.5], [0.6, 0.56])

    // 1 右键有笔记的 PDF
    const ra = (await row(page, A).boundingBox())!
    const atA = { x: ra.x + 60, y: ra.y + ra.height / 2 }
    await row(page, A).click({ button: 'right', position: { x: 60, y: ra.height / 2 } })
    const itemsA = await openedMenu(run)
    const rowsA = await drawMenu(page, itemsA, atA)
    const hitA = rowsA.find((r) => r.label === '在白板中打开笔记') ?? rowsA.find((r) => r.label === '单独打开笔记')!
    await shot(run, 'menu-has-note', [{ n: 1, box: hitA.box, what: TAG === 'after' ? '有笔记的 PDF：「在白板中打开笔记」，紧跟在「单独打开笔记」下面' : '修前：只有「单独打开笔记」，用文档打开' }])
    await clearMenu(page)
    await dismissMenu(run)

    // 2 右键没有笔记的 PDF
    const rb = (await row(page, B).boundingBox())!
    const atB = { x: rb.x + 60, y: rb.y + rb.height / 2 }
    await row(page, B).click({ button: 'right', position: { x: 60, y: rb.height / 2 } })
    const itemsB = await openedMenu(run)
    const rowsB = await drawMenu(page, itemsB, atB)
    const hitB = rowsB.find((r) => r.label === '新建笔记并在白板中打开') ?? rowsB.find((r) => r.label === '在新标签页中打开')!
    await shot(run, 'menu-no-note', [{ n: 1, box: hitB.box, what: TAG === 'after' ? '没有笔记的 PDF：「新建笔记并在白板中打开」' : '修前：没有笔记的 PDF 右键里没有新建笔记的一项' }])
    await clearMenu(page)
    if (itemsB.some((i) => i.label === '新建笔记并在白板中打开')) {
      // 3 点了：旁边新建「第4讲 特征值 笔记」，白板打开，双击空白处写一张
      await pickMenu(run, '新建笔记并在白板中打开')
      await expect(docBoard(page)).toBeVisible()
      const wb = (await docBoard(page).locator('.board-wrap').boundingBox())!
      await page.mouse.dblclick(wb.x + 260, wb.y + 200)
      await expect(docBoard(page).getByRole('textbox', { name: '新卡片的字' })).toBeFocused()
      await page.keyboard.type('特征向量：变换以后方向不变的向量')
      await page.mouse.click(wb.x + 700, wb.y + 520)
      await waitSaved(page)
      const card = (await docBoard(page).locator('.db-card.placed').boundingBox())!
      const noteRow = (await row(page, '课程/线代/第4讲 特征值 笔记.md').boundingBox())!
      await shot(run, 'new-board', [
        { n: 1, box: { x: noteRow.x, y: noteRow.y, w: noteRow.width, h: noteRow.height }, what: '新建的笔记挂在 PDF 下面，就是它的配对笔记' },
        { n: 2, box: { x: card.x, y: card.y, w: card.width, h: card.height }, what: '中间用白板打开，双击空白处写了一张卡' },
      ])
    } else await dismissMenu(run)

    // 4 白板看 A 的笔记：两问两列；iPad 上在第二列右边空白处写了几行字（同步过来）
    await row(page, NOTE_A).click()
    await expect(tabOn(page)).toHaveText('第3讲 线性映射 笔记')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    await expect(docBoard(page)).toBeVisible()
    await expect(docBoard(page).locator('.db-plane > .db-cols > .db-row > *')).toHaveCount(2)
    const two = await colsPlane(page)
    const gx = two[1]!.x + two[1]!.w + 50
    const ink =
      '{"ink":1}\n' +
      `{"g":"hand0001","x":${gx},"y":110}\n` +
      `{"id":"hw000001","g":"hand0001","pen":"pen","c":"#1d2421","p":"${scribble(300, 1)}"}\n` +
      `{"id":"hw000002","g":"hand0001","pen":"pen","c":"#1d2421","p":"${scribble(250, 2).replace(/^(-?\d+),(-?\d+)/, (_, x, y) => `${x},${Number(y) + 5000}`)}"}\n` +
      `{"id":"hw000003","g":"hand0001","pen":"pen","c":"#1d2421","p":"${scribble(280, 3).replace(/^(-?\d+),(-?\d+)/, (_, x, y) => `${x},${Number(y) + 10000}`)}"}\n` +
      `{"id":"hw000004","g":"hand0001","pen":"pen","c":"#9f2323","p":"${circle(60, 160, 40)}"}\n` +
      `{"id":"hw000005","g":"hand0001","pen":"pen","c":"#1e4aa4","p":"${underline(240).replace(/^(-?\d+),(-?\d+)/, (_, x, y) => `${x},${Number(y) + 13000}`)}"}\n`
    const inkPath = inkPathOf(NOTE_A)
    mkdirSync(join(vault, inkPath, '..'), { recursive: true })
    writeFileSync(join(vault, inkPath), ink)
    await expect(docBoard(page).getByTestId('db-ink')).toHaveAttribute('data-strokes', '5')

    // 回到 PDF 再问一处：笔记里多一问
    const before = readFileSync(join(vault, NOTE_A), 'utf8').length
    await page.locator('.tab', { hasText: '第3讲 线性映射.pdf' }).first().click()
    await ask(page, [0.1, 0.7], [0.6, 0.78])
    await expect.poll(() => readFileSync(join(vault, NOTE_A), 'utf8').length).toBeGreaterThan(before)
    await page.locator('.tab', { hasText: '第3讲 线性映射 笔记' }).first().click()
    await expect(docBoard(page).locator('.db-plane > .db-cols > .db-row > *')).toHaveCount(3)
    // 整块白板放进窗口（适合窗口），看得到三列和手写
    await docBoard(page).locator('.board-wrap').click({ position: { x: 5, y: 5 } })
    await page.keyboard.press('Shift+Meta+1')
    await page.waitForTimeout(800)
    const hand = await toClient(page, freeInkBoxes(ink)[0]!)
    const cols = await colsClient(page)
    await shot(run, 'board-ink', [
      { n: 1, box: hand, what: 'iPad 上写在空白处的手写：位置不变，笔迹文件不改' },
      { n: 2, box: cols[2]!, what: TAG === 'after' ? '再问一处，自动记下的新一问：一列跳到手写右边，不压在手写上' : '修前：新记的一问排在第二列右边，压在手写上' },
    ])
  } finally {
    await run.close()
  }
})
