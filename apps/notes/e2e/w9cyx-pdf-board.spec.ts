/**
 * PDF 右键「在白板中打开笔记」（task-w9cyx，2026-12-13 用户：「想对 pdf 建立一个空白的笔记，在白板里面写东西」「这个附属笔记就是和 ai 自动生成笔记的那个文档是同一个」）：
 * - 还没有笔记的 PDF：右键「新建笔记并在白板中打开」，旁边新建「X 笔记.md」（配对笔记，一篇 PDF 一篇），中间用白板看法打开，双击空白处能写；
 * - 已经有的：右键「在白板中打开笔记」，开着的那个标签从文档换到白板，不另开；
 * - 白板上有手写（iPad 写的，钉在空白处）：读 PDF 时再问一处，自动记进笔记的那一问在白板上是新的一列，不压在手写上，
 *   手写文件一个字节不动、前面的列不挪。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { freeInkBoxes, inkPathOf } from '@cn/format'
import { acts, launch, leftView, pane, rail, tabOn, waitSaved } from './app'
import { LECTURE } from './fixtures/pdf'
import { scribble, underline } from './ink-samples'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'

test.setTimeout(240_000)

const A = '课程/线代/第3讲 线性映射.pdf'
const B = '课程/线代/第4讲 特征值.pdf'
const NOTE_A = '课程/线代/第3讲 线性映射 笔记.md'
const NOTE_B = '课程/线代/第4讲 特征值 笔记.md'
const files = { [A]: LECTURE, [B]: LECTURE }

const tree = (page: Page) => page.locator('aside.side').getByRole('tree')
const row = (page: Page, p: string) => tree(page).locator(`[data-sel="${p}"]`)
const docBoard = (page: Page) => pane(page).getByTestId('doc-board')
const pdfPane = (page: Page) => page.locator('.pdfpane:not([hidden])')
const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const flowCols = (page: Page) => docBoard(page).locator('.db-plane > .db-cols > .db-row > *')

type Rect = { x: number; y: number; w: number; h: number }

/** 一排里每一列在白板上的位置（白板坐标） */
const colRects = (page: Page): Promise<Rect[]> =>
  docBoard(page).evaluate((root) => {
    const plane = root.querySelector<HTMLElement>('.db-plane')!
    const base = plane.getBoundingClientRect()
    const z = Number(getComputedStyle(plane).zoom) || 1
    return [...plane.querySelectorAll(':scope > .db-cols > .db-row > *')].map((el) => {
      const r = el.getBoundingClientRect()
      return { x: (r.left - base.left) / z, y: (r.top - base.top) / z, w: r.width / z, h: r.height / z }
    })
  })
const hits = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

async function openFolder(page: Page, p: string) {
  const r = row(page, p)
  if ((await r.getAttribute('aria-expanded')) !== 'true') await r.click()
  await expect(r).toHaveAttribute('aria-expanded', 'true')
}

/** 在 PDF 第 1 页上按住 ⌘ 框一块、回车问（假的 AI 答完、记进笔记） */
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
  const input = ai(page).getByRole('textbox', { name: '问 AI' })
  await expect(ai(page).getByTestId('reading-att')).toHaveCount(1)
  await input.press('Enter')
  await expect(ai(page).getByTestId('reading-msg')).toHaveCount(n + 1)
  await expect(ai(page).getByTestId('reading-msg').last().getByTestId('ai-noted')).toHaveAttribute('data-state', 'done', { timeout: 20_000 })
}

const tabNamed = (page: Page, name: string): Locator => page.locator('.tab', { hasText: name }).first()

test('PDF 右键：没有笔记新建并用白板打开、能写；有笔记换到白板；有手写时新记的一问不压在手写上', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  const read = (p: string) => readFileSync(join(vault, p), 'utf8')
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await armMenus(run)
    await leftView(page, '文件')
    await openFolder(page, '课程')
    await openFolder(page, '课程/线代')

    // ---------- 没有笔记的 PDF：右键「新建笔记并在白板中打开」 ----------
    await row(page, B).click({ button: 'right' })
    const m1 = menuLabels(await openedMenu(run))
    expect(m1).toContain('新建笔记并在白板中打开')
    expect(m1).not.toContain('在白板中打开笔记')
    // 紧挨在「在新标签页中打开」下面（这一篇还没有笔记，没有「单独打开笔记」）
    expect(m1.indexOf('新建笔记并在白板中打开')).toBe(m1.indexOf('在新标签页中打开') + 1)
    await pickMenu(run, '新建笔记并在白板中打开')
    await expect.poll(() => existsSync(join(vault, NOTE_B))).toBe(true)
    await expect(tabOn(page)).toHaveText('第4讲 特征值 笔记')
    await expect(docBoard(page)).toBeVisible()
    await expect(acts(page).getByRole('tab', { name: '白板' })).toHaveAttribute('aria-selected', 'true')
    // 新建的是配对笔记：开头配上这份 PDF，目录树里挂在 PDF 下面
    expect(read(NOTE_B)).toMatch(/^---\n类型: 笔记\n课程: 线代\n第几讲: "?4"?\n来源: "\[\[第4讲 特征值\.pdf\]\]"\n/)
    expect(read(NOTE_B)).toContain('\n# 第4讲 特征值 笔记\n')
    await expect(row(page, B).locator('xpath=following-sibling::*[1]')).toHaveAttribute('data-sel', NOTE_B)

    // 能写：双击空白处出一张卡，打字，点别处存下
    const box = (await docBoard(page).locator('.board-wrap').boundingBox())!
    await page.mouse.dblclick(box.x + 300, box.y + 260)
    await expect(docBoard(page).getByRole('textbox', { name: '新卡片的字' })).toBeFocused()
    await page.keyboard.type('特征向量 = 方向不变的向量')
    await page.mouse.click(box.x + 800, box.y + 560)
    await waitSaved(page)
    // 双击空白处新放的卡生来在空白处：位置行带 free=1（task-276m4）
    expect(read(NOTE_B)).toMatch(/<!-- card id=\w+ x=\d+ y=\d+ free=1 -->\n特征向量 = 方向不变的向量\n$/)
    // 空笔记没有节：写在空白处的第一张卡不算「离开所属节」，顶上不出「1 张卡已离开所属节 · 摆回原样」
    await page.waitForTimeout(800)
    await expect(docBoard(page).locator('.db-hint[data-kind="moved"]')).toHaveCount(0)
    await expect(docBoard(page)).not.toContainText('已离开所属节')

    // ---------- 已经有笔记：右键「在白板中打开笔记」，开着的标签从文档换回白板，不另开 ----------
    await acts(page).getByRole('tab', { name: '文档' }).click()
    await expect(docBoard(page)).toHaveCount(0)
    const tabs = await page.locator('.tab').count()
    await row(page, B).click({ button: 'right' })
    const m2 = menuLabels(await openedMenu(run))
    expect(m2).toContain('在白板中打开笔记')
    expect(m2).not.toContain('新建笔记并在白板中打开')
    expect(m2.indexOf('在白板中打开笔记')).toBe(m2.indexOf('单独打开笔记') + 1)
    await pickMenu(run, '在白板中打开笔记')
    await expect(docBoard(page)).toBeVisible()
    await expect(page.locator('.tab')).toHaveCount(tabs)
    await expect(docBoard(page).locator('.db-card.placed')).toHaveText('特征向量 = 方向不变的向量')
    // 一篇 PDF 一篇笔记：再点一次也不建第二篇
    expect(existsSync(join(vault, '课程/线代/第4讲 特征值 笔记 2.md'))).toBe(false)

    // ---------- 读 PDF 问两处：自动记进 A 的笔记 ----------
    await row(page, A).click()
    await expect(tabOn(page)).toHaveText('第3讲 线性映射.pdf')
    await rail(page).getByRole('button', { name: '打开 AI' }).click()
    await expect(ai(page)).toBeVisible()
    await ask(page, [0.1, 0.12], [0.7, 0.2])
    await ask(page, [0.1, 0.5], [0.6, 0.56])
    expect(read(NOTE_A).match(/^### /gm)).toHaveLength(2)

    // 白板看法打开 A 的笔记：两问两列
    await row(page, A).click({ button: 'right' })
    await pickMenu(run, '在白板中打开笔记')
    await expect(tabOn(page)).toHaveText('第3讲 线性映射 笔记')
    await expect(flowCols(page)).toHaveCount(2)
    const before = await colRects(page)
    // 画出来的一排：第一列在白板坐标 (0, 64)、列宽 400、列间距 22（AI 读白板 summarize 照这套算，test/board-ink-flow.test.ts）
    expect(before.map((r) => [Math.round(r.x), Math.round(r.y), Math.round(r.w)])).toEqual([
      [0, 64, 400],
      [422, 64, 400],
    ])

    // iPad 上在第二列右边的空白处手写了几行（同步过来：笔迹文件出现在这篇的附件文件夹里）
    const right = before[1]!.x + before[1]!.w
    const gx = right + 60
    const ink =
      '{"ink":1}\n' +
      `{"g":"hand0001","x":${gx},"y":120}\n` +
      `{"id":"hw000001","g":"hand0001","pen":"pen","c":"#1d2421","p":"${scribble(300, 1)}"}\n` +
      `{"id":"hw000002","g":"hand0001","pen":"pen","c":"#1d2421","p":"${scribble(260, 2).replace(/^(-?\d+),(-?\d+)/, (_, x, y) => `${x},${Number(y) + 4500}`)}"}\n` +
      `{"id":"hw000003","g":"hand0001","pen":"pen","c":"#1e4aa4","p":"${underline(280).replace(/^(-?\d+),(-?\d+)/, (_, x, y) => `${x},${Number(y) + 9000}`)}"}\n`
    const inkPath = inkPathOf(NOTE_A)
    mkdirSync(join(vault, inkPath, '..'), { recursive: true })
    writeFileSync(join(vault, inkPath), ink)
    await expect(docBoard(page).getByTestId('db-ink')).toHaveAttribute('data-strokes', '3')
    const hand = freeInkBoxes(ink)
    expect(hand).toHaveLength(1)
    // 手写正好在「下一列本该在的地方」
    expect(hits({ x: right + 22, y: before[1]!.y, w: before[1]!.w, h: 400 }, hand[0]!)).toBe(true)
    // 有了手写，前面两列不挪
    expect(await colRects(page)).toEqual(before)
    const noteBefore = read(NOTE_A)

    // ---------- 回到 PDF 再问一处：笔记里多一问，白板上多一列 ----------
    await tabNamed(page, '第3讲 线性映射.pdf').click()
    await ask(page, [0.1, 0.7], [0.6, 0.78])
    await expect.poll(() => read(NOTE_A).length).toBeGreaterThan(noteBefore.length)
    await tabNamed(page, '第3讲 线性映射 笔记').click()
    await expect(flowCols(page)).toHaveCount(3)
    await expect.poll(async () => {
      const now = await colRects(page)
      return now.length === 3 && !hits(now[2]!, hand[0]!)
    }).toBe(true)
    const after = await colRects(page)
    // 新的一列跳到手写右边，前面两列原地不动
    expect(after.slice(0, 2)).toEqual(before)
    // 落在手写右边再空 22：和 AI 读白板拿到的位置一样（test/board-ink-flow.test.ts 照同一套算）
    expect(Math.abs(after[2]!.x - (hand[0]!.x + hand[0]!.w + 22))).toBeLessThanOrEqual(1)
    // 手写一个字节不动
    expect(read(inkPath)).toBe(ink)
    // 让开是画的时候算的：笔记里没多出位置行
    expect(read(NOTE_A)).not.toContain('<!-- column')
  } finally {
    await run.close()
  }
})

test('笔记被挪走了还认得出：右键 PDF 写「在白板中打开笔记」，点了打开挪走的那一篇，不另建', async () => {
  const MOVED = '收件箱/第3讲 线性映射 笔记.md'
  const run = await launch({
    [A]: LECTURE,
    [MOVED]: '---\n类型: 笔记\n来源: "[[第3讲 线性映射.pdf]]"\n---\n# 第3讲 线性映射 笔记\n\n挪到收件箱以后写的一段\n',
  })
  const { page, vault } = run
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await armMenus(run)
    await leftView(page, '文件')
    await openFolder(page, '课程')
    await openFolder(page, '课程/线代')
    // 树里 PDF 下面没挂笔记（不在旁边），菜单照样认得出
    await row(page, A).click({ button: 'right' })
    const m = menuLabels(await openedMenu(run))
    expect(m).toContain('在白板中打开笔记')
    expect(m).not.toContain('新建笔记并在白板中打开')
    await pickMenu(run, '在白板中打开笔记')
    await expect(tabOn(page)).toHaveText('第3讲 线性映射 笔记')
    await expect(docBoard(page)).toBeVisible()
    await expect(docBoard(page)).toContainText('挪到收件箱以后写的一段')
    // 打开的是挪走的那篇，PDF 旁边没有另建一篇
    await page.waitForTimeout(500)
    expect(existsSync(join(vault, NOTE_A))).toBe(false)
  } finally {
    await run.close()
  }
})
