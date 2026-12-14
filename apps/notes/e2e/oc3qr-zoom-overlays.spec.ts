// task-oc3qr 续：中间栏放大（⌘+，CSS zoom）以后，编辑器里自己画的东西照样贴着它标的那一块。
// 以前块把手、拖块的落点线、表格的行列把手、选中整行的框、表格下边的「+」都把屏幕像素直接写进放大的那一层，被放大两次：
// 125% 时第 40 段的把手画在 971 像素，那一段在 474 像素；表格的行把手画在 1354，那一行在 504。现在都经 doc-zoom.ts 换算。
// 选中底、松手后的外圈画在 CodeMirror 的 layer 里，layer 自己套了 scale(1 / 缩放)，以前就是对的，这里一起量着，防以后改坏。
// 照用户的路真点菜单「显示 › 放大」两次到 125%，真悬停、真点把手、真拖，用 getBoundingClientRect 量。
import { expect, type Locator, type Page, test } from '@playwright/test'
import { editorText, launch, openNote, pane, type Running } from './app'
import { realMouse } from './lost-release'
import { solidPng } from './fixtures/png'
import { shotPart, shotTone } from './shots'

const para = (i: number) => `第 ${i} 段：先把材料读一遍，再按问题去原文里找对应的地方，找到了就记下页码和原话。`
const LONG = ['# 长', '', ...Array.from({ length: 60 }, (_, i) => [para(i + 1), '']).flat(), '![示意图](附件/图.png)', '', '| 问题 | 在哪找 |', '| --- | --- |', '| 任务是什么 | 摘要第一段 |', '| 用什么数据 | 第 3 节 |', '| 怎么评价 | 第 5 节 |', '', '最后一段。', ''].join('\n')
const files = { '长.md': LONG, '附件/图.png': solidPng(480, 300, [90, 140, 120]) }

type R = { top: number; bottom: number; left: number; right: number; height: number; width: number }
const rect = (l: Locator): Promise<R> => l.first().evaluate((e) => e.getBoundingClientRect().toJSON() as R)
const line = (page: Page, i: number) => pane(page).locator('.cm-line', { hasText: `第 ${i} 段：` }).first()
// SOFT=1：量完全部再报（拿修前的版本对照，看哪几样偏了）
const near = (a: number, b: number, what: string, tol = 3) => (process.env.SOFT ? expect.soft : expect)(Math.abs(a - b), `${what}：${a.toFixed(1)} 对 ${b.toFixed(1)}`).toBeLessThanOrEqual(tol)

/** 菜单「显示 › 放大」：鼠标停在中间的文档上按 ⌘+ 走的就是它 */
async function zoomCenter(run: Running, times: number) {
  const { page } = run
  const b = (await pane(page).locator('.cm-content').boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + 40)
  for (let i = 0; i < times; i++)
    await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!.submenu!.items.find((i) => i.label === '放大')!.click())
  const z = [1, 1.1, 1.25, 1.5][times]!
  await expect.poll(() => pane(page).locator('.cm-content').evaluate((e) => e.currentCSSZoom)).toBeCloseTo(z, 3)
  return z
}

/** 滚到 l 那一块在中间（编辑器只画看得见的那一截：先一屏一屏往下滚到画出来，再滚到正中） */
async function scrollTo(page: Page, l: Locator) {
  const body = pane(page).locator('.cm-editor').locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " body ")][1]')
  for (let k = 0; k < 40 && !(await l.count()); k++) {
    await body.evaluate((e) => e.scrollBy(0, e.clientHeight * 0.8))
    await page.waitForTimeout(80)
  }
  await l.first().evaluate((e) => e.scrollIntoView({ block: 'center' }))
}

test('125%：第 40 段的把手画在那一段旁边；点把手的选中底、⌘点两块的选中底、拖块的落点线、松手后的外圈都贴着那一块', async () => {
  const run = await launch(files)
  const { page } = run
  try {
    await openNote(page, '长')
    const z = await zoomCenter(run, 2)
    const m = await realMouse(page)
    const l40 = line(page, 40)
    await scrollTo(page, l40)
    await page.waitForTimeout(300)
    // 悬停第 40 段：把手（24 高）的正中对着这一段头一行的正中，在正文左边外面
    let b = await rect(l40)
    await m.move(b.left + 40, b.top + 10)
    await m.move(b.left + 60, b.top + 12)
    const grip = pane(page).locator('.blk-bar:not([hidden]) .blk-grip')
    await expect(grip).toBeVisible()
    const g = await rect(grip)
    const firstLine = await l40.evaluate((e) => {
      const r = document.createRange()
      r.setStart(e.firstChild!, 0)
      r.setEnd(e.firstChild!, 1)
      return r.getBoundingClientRect().toJSON() as R
    })
    near((g.top + g.bottom) / 2, (firstLine.top + firstLine.bottom) / 2, '把手正中对这一段头一行正中')
    expect(g.right, '把手在正文左边外面').toBeLessThanOrEqual(b.left)

    // 点把手：块菜单开着，这一块盖一层选中底，比版心左右宽 8、上下宽 4（放大后跟着放大）
    await m.down((g.left + g.right) / 2, (g.top + g.bottom) / 2)
    await m.up()
    await expect(page.getByRole('menu', { name: '块菜单' })).toBeVisible()
    const content = await rect(pane(page).locator('.cm-content'))
    const hot = await rect(pane(page).locator('.cm-blk-hotbg'))
    near(hot.top, b.top - 4 * z, '选中底上沿')
    near(hot.bottom, b.bottom + 4 * z, '选中底下沿')
    near(hot.left, content.left - 8 * z, '选中底左边')
    near(hot.right, content.right + 8 * z, '选中底右边')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu', { name: '块菜单' })).toHaveCount(0)

    // ⌘点第 40、41 段的把手：选中两块，各一层底
    for (const i of [40, 41]) {
      const r = await rect(line(page, i))
      await m.move(r.left + 40, r.top + 10)
      await m.move(r.left + 60, r.top + 12)
      const gg = await rect(grip)
      await page.keyboard.down('Meta')
      await page.mouse.click((gg.left + gg.right) / 2, (gg.top + gg.bottom) / 2)
      await page.keyboard.up('Meta')
    }
    const sels = pane(page).locator('.cm-blk-sel')
    await expect(sels).toHaveCount(2)
    const s40 = await rect(sels.nth(0))
    const s41 = await rect(sels.nth(1))
    b = await rect(l40)
    const b41 = await rect(line(page, 41))
    near(s40.top, b.top - 4 * z, '选中第 40 段的底上沿')
    near(s41.bottom, b41.bottom + 4 * z, '选中第 41 段的底下沿')
    near(s40.left, content.left - 8 * z, '选中底左边')
    await page.keyboard.press('Escape')
    await expect(sels).toHaveCount(0)

    // 拖第 40 段的把手到第 43、44 段中间：落点线在两段中间
    b = await rect(l40)
    await m.move(b.left + 40, b.top + 10)
    await m.move(b.left + 60, b.top + 12)
    const g2 = await rect(grip)
    await m.down((g2.left + g2.right) / 2, (g2.top + g2.bottom) / 2)
    const l43 = await rect(line(page, 43))
    const l44 = await rect(line(page, 44))
    const gap = (l43.bottom + l44.top) / 2
    await m.drag(g2.left + 40, gap - 20, 6)
    await m.drag(l44.left + 80, gap + 2, 6)
    const drop = pane(page).locator('.blk-drop:not([hidden])')
    await expect(drop).toBeVisible()
    const d = await rect(drop)
    near((d.top + d.bottom) / 2, gap, '落点线在第 43、44 段中间', 4)
    await m.up()
    await expect.poll(() => editorText(page).then((t) => t.indexOf(para(40)) > t.indexOf(para(43)))).toBe(true)
    // 松手后挪过去的那一块闪一圈外圈：贴着它
    const flash = pane(page).locator('.cm-blk-flash')
    await expect(flash).toHaveCount(1)
    const f = await rect(flash)
    const moved = await rect(l40)
    near(f.top, moved.top, '外圈上沿')
    near(f.bottom, moved.bottom, '外圈下沿')
  } finally {
    await run.close()
  }
})

test('125%：表格的行把手、列把手、选中整行的框、下边的「+」都贴着表格；图片块点把手，选中底贴着那张图', async () => {
  const run = await launch(files)
  const { page } = run
  try {
    await openNote(page, '长')
    await zoomCenter(run, 2)
    const m = await realMouse(page)
    // 表格：悬停「用什么数据」那一格，行把手正中对着那一行正中，列把手在表头上沿
    const table = pane(page).locator('.cm-table table').first()
    await scrollTo(page, table)
    await page.waitForTimeout(300)
    const cell = table.locator('td', { hasText: '用什么数据' })
    const c = await rect(cell)
    await m.move(c.left + 10, c.top + 5)
    await m.move(c.left + 20, (c.top + c.bottom) / 2)
    const rowGrip = pane(page).locator('.tbl-grip.tbl-rgrip:not([hidden])')
    await expect(rowGrip).toBeVisible()
    const rg = await rect(rowGrip)
    const tr = await rect(cell.locator('xpath=..'))
    near((rg.top + rg.bottom) / 2, (tr.top + tr.bottom) / 2, '行把手正中对这一行正中')
    const colGrip = pane(page).locator('.tbl-grip.tbl-cgrip:not([hidden])')
    await expect(colGrip).toBeVisible()
    const cg = await rect(colGrip)
    const th = await rect(table.locator('th').first())
    near((cg.left + cg.right) / 2, (th.left + th.right) / 2, '列把手正中对这一列正中')
    near((cg.top + cg.bottom) / 2, th.top, '列把手骑在表头上沿', 6)

    // 点行把手：选中整行，框贴着这一行
    await m.down((rg.left + rg.right) / 2, (rg.top + rg.bottom) / 2)
    await m.up()
    const box = pane(page).locator('.tbl-selbox')
    await expect(box).toBeVisible()
    const sb = await rect(box)
    near(sb.top, tr.top, '选中整行的框上沿')
    near(sb.bottom, tr.bottom, '选中整行的框下沿')
    near(sb.left, tr.left, '选中整行的框左边')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // 挨着表格下边框：下边的「+」贴着表格下沿，和表格一样宽
    const t = await rect(table)
    await m.move(t.left + 60, t.bottom - 20)
    await m.move(t.left + 60, t.bottom + 1)
    const add = pane(page).locator('.tbl-add-row:not([hidden])')
    await expect(add).toBeVisible()
    const a = await rect(add)
    near(a.top, t.bottom, '下边「+」贴着表格下沿', 5)
    near(a.left, t.left, '下边「+」左边和表格对齐')
    // 图片：点把手，选中底跟卡自己的大小
    const fig = pane(page).locator('.cm-image').first()
    await scrollTo(page, fig)
    await page.waitForTimeout(300)
    const fr = await rect(fig.locator('img'))
    await m.move(fr.left + 40, fr.top + 20)
    await m.move(fr.left + 60, fr.top + 22)
    const grip = pane(page).locator('.blk-bar:not([hidden]) .blk-grip')
    await expect(grip).toBeVisible()
    const g = await rect(grip)
    await m.down((g.left + g.right) / 2, (g.top + g.bottom) / 2)
    await m.up()
    await expect(page.getByRole('menu', { name: '块菜单' })).toBeVisible()
    const hot = await rect(pane(page).locator('.cm-blk-hotbg'))
    near(hot.top, fr.top, '图片选中底上沿')
    near(hot.left, fr.left, '图片选中底左边')
    near(hot.right, fr.right, '图片选中底右边')
    await page.keyboard.press('Escape')

  } finally {
    await run.close()
  }
})

// 交付截图（CN_SHOTS 才跑）：125% 时悬停第 40 段，块把手在哪
test('截图：125% 时第 40 段的块把手', async () => {
  test.skip(!process.env.CN_SHOTS, '只在截交付图时跑')
  const run = await launch(files)
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await shotTone(page)
    await openNote(page, '长')
    await zoomCenter(run, 2)
    const m = await realMouse(page)
    const l40 = line(page, 40)
    await scrollTo(page, l40)
    await page.waitForTimeout(300)
    const b = await rect(l40)
    await m.move(b.left + 40, b.top + 10)
    await m.move(b.left + 60, b.top + 12)
    await page.waitForTimeout(400)
    await shotPart(page.locator('main.center'), 'handle-125')
  } finally {
    await run.close()
  }
})
