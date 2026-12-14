/**
 * 各栏字号和两指轻点两下（task-7wj77，用户：「我们能不能整个软件都支持 double tap 然后放大的功能 有时候说实话 我真的感觉 AI 的字体有点小 看不清楚」）：
 * - AI 回答正文默认 14（以前 13）；设置 › AI「AI 对话字号」改了 AI 栏当场变；
 * - 鼠标停在哪一栏点菜单「显示 › 放大 / 缩小 / 实际大小」（⌘+ / ⌘- / ⌘0 走的就是它）就缩那一栏，别的栏不变、不出横向滚动，重开还在；
 * - 两指轻点两下：真手势是 AppKit 的 smartMagnifyWithEvent:，这里照 Chromium 交给页面的样子往软件界面送一下 Ctrl + deltaY 0 的滚轮
 *   （webContents.sendInputEvent）。AI 栏、笔记、左栏放大一档、再点一下回原样；白板放大到指着的那张卡、PDF 放大到指着的那一栏，再点回原来；系统开关关了不响应。
 * CN_SHOTS=<目录> 时存交付截图（CN_SHOT_TONE=dark 深色）。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acts, launch, leftView, openAi, openNote, pane, type Running } from './app'
import { lecturePdf } from './fixtures/pdf'
import { BOARD, BOARD_PATH, INK, INK_PATH } from './ink-samples'
import { shotTone, shotWindow } from './shots'

const PDF = lecturePdf([
  { title: 'Lecture 05 · Neurons', lines: ['A neuron sums its weighted inputs and fires above a threshold.', 'Sodium channels open first, potassium channels follow.'] },
  { title: 'Action potential', lines: ['The membrane returns to rest within a few milliseconds.'] },
])
const NOTE = '# 读书笔记\n\n湖面结冰以后，清晨的雾会贴着冰面慢慢散开，远处的雪山一点点露出来。\n\n第一天从湖的北岸出发，沿着环湖公路往东走。\n'
const FILES = { '读书笔记.md': NOTE, [BOARD_PATH]: BOARD, [INK_PATH]: INK, '讲义.pdf': PDF }

const ai = (page: Page) => page.locator('.dview[data-view="ai"]')
const left = (page: Page) => page.locator('aside.side')
const doc = (page: Page) => pane(page).locator('.doc.doc')
/** 这一块实际的缩放（CSS zoom 叠起来的结果） */
const zoomOf = (l: Locator) => l.first().evaluate((el) => Math.round((el as Element & { currentCSSZoom: number }).currentCSSZoom * 1000) / 1000)
const zooms = async (page: Page) => ({ left: await zoomOf(left(page).locator('.nav')), center: await zoomOf(doc(page).locator('.cm-content')), ai: await zoomOf(ai(page).locator('.msgs')) })
/** 横向滚动条：内容比框宽 */
const hscroll = (l: Locator) => l.first().evaluate((el) => el.scrollWidth > el.clientWidth + 1)

const center = async (l: Locator) => {
  const b = (await l.first().boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 200) }
}

/** 菜单「显示 › 放大 / 缩小 / 实际大小」：系统菜单栏接的 ⌘+ / ⌘- / ⌘0 走的就是它 */
const menu = (run: Running, label: '放大' | '缩小' | '实际大小') =>
  run.app.evaluate(({ Menu }, label) => Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!.submenu!.items.find((i) => i.label === label)!.click(), label)

/** 两指轻点两下：照 Chromium 交给页面的样子送一下按着 Ctrl、deltaY 为 0 的滚轮 */
const tap2 = (run: Running, at: { x: number; y: number }) =>
  run.app.evaluate(({ BrowserWindow }, a) => {
    BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(a.x), y: Math.round(a.y), deltaX: 0, deltaY: 0, modifiers: ['control'] } as unknown as Electron.MouseWheelInputEvent)
  }, at)

async function setup(run: Running) {
  const { page } = run
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(page, '读书笔记')
  await openAi(page)
  const box = page.getByRole('textbox', { name: '问 AI' })
  await box.fill('湖面结冰以后能开车吗')
  await box.press('Enter')
  await expect(ai(page).locator('.md p, .cn-md p').first()).toBeVisible({ timeout: 30_000 })
}

test('AI 回答正文默认 14；鼠标在哪一栏按 ⌘+ ⌘+ ⌘- ⌘0 就缩哪一栏，别的栏不变、不出横向滚动；设置里的 AI 对话字号是同一个比例；重开还在', async () => {
  test.setTimeout(180_000)
  const userData = mkdtempSync(join(tmpdir(), 'cn-pane-zoom-ud-'))
  let run = await launch(FILES, { CN_AI_FAKE: '1', CN_USER_DATA: userData })
  try {
    const { page } = run
    await shotTone(page)
    await setup(run)
    // 修前截图拿开发版跑同一个脚本（CN_E2E_MAIN），先截再查字号
    await shotWindow(run, 'ai-100')
    expect(await ai(page).locator('.md p, .cn-md p').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('14px')
    expect(await zooms(page)).toEqual({ left: 1, center: 1, ai: 1 })

    // AI 栏：⌘+ 两次（110%、125%）、⌘- 一次（110%）、⌘0（100%）
    await page.mouse.move(...(Object.values(await center(ai(page).locator('.msgs'))) as [number, number]))
    const seen: number[] = []
    for (const k of ['放大', '放大', '缩小', '实际大小'] as const) {
      await menu(run, k)
      await expect.poll(async () => (await zooms(page)).ai).not.toBe(seen.at(-1) ?? 1.0001)
      const z = await zooms(page)
      seen.push(z.ai)
      expect(z.left).toBe(1)
      expect(z.center).toBe(1)
      expect(await hscroll(ai(page).locator('.msgs'))).toBe(false)
      if (seen.length === 2) await shotWindow(run, 'ai-125-key')
    }
    expect(seen).toEqual([1.1, 1.25, 1.1, 1])

    // 中间的笔记、左栏各来一遍
    for (const [name, where] of [['center', doc(page).locator('.cm-content')], ['left', left(page).locator('.nav')]] as const) {
      await page.mouse.move(...(Object.values(await center(where)) as [number, number]))
      const before = await zooms(page)
      await menu(run, '放大')
      await expect.poll(async () => (await zooms(page))[name]).toBe(1.1)
      // 别的两栏不变
      expect(await zooms(page)).toEqual({ ...before, [name]: 1.1 })
      expect(await hscroll(name === 'center' ? pane(page).locator('.cm-scroller') : left(page))).toBe(false)
    }

    // 设置 › AI「AI 对话字号」：选 16，AI 栏当场到 16 / 14 那一档（这里是 110% 往上的 125%：14 × 1.25 = 17.5 写 18）
    await page.keyboard.press('Meta+Comma')
    const dlg = page.getByRole('dialog', { name: '设置' })
    await dlg.getByRole('navigation').getByRole('button', { name: 'AI', exact: true }).click()
    const sel = dlg.getByRole('combobox', { name: 'AI 对话字号' })
    await expect(sel).toHaveValue('1')
    await sel.selectOption('1.25')
    await expect.poll(async () => (await zooms(page)).ai).toBe(1.25)
    await page.keyboard.press('Escape')
  } finally {
    await run.close()
  }

  // 重开：三栏各自的比例还在
  run = await launch(FILES, { CN_AI_FAKE: '1', CN_USER_DATA: userData })
  try {
    await setup(run)
    expect(await zooms(run.page)).toEqual({ left: 1.1, center: 1.1, ai: 1.25 })
  } finally {
    await run.close()
  }
})

test('两指轻点两下：AI 栏、笔记、左栏放大一档再回原样，别的栏不动；白板放大到指着的那张卡、PDF 放大到指着的那一栏，再点回原来；系统里关了智能缩放就不响应', async () => {
  test.setTimeout(180_000)
  const run = await launch(FILES, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await shotTone(page)
    await setup(run)
    // AI 栏
    const at = await center(ai(page).locator('.msgs'))
    await tap2(run, at)
    await expect.poll(async () => (await zooms(page)).ai).toBe(1.1)
    expect((await zooms(page)).center).toBe(1)
    expect(await hscroll(ai(page).locator('.msgs'))).toBe(false)
    await shotWindow(run, 'ai-tap2')
    await tap2(run, at)
    await expect.poll(async () => (await zooms(page)).ai).toBe(1)
    // 笔记、左栏
    for (const [name, where] of [['center', doc(page).locator('.cm-content')], ['left', left(page).locator('.nav')]] as const) {
      const p = await center(where)
      await tap2(run, p)
      await expect.poll(async () => (await zooms(page))[name]).toBe(1.1)
      expect((await zooms(page)).ai).toBe(1)
      await tap2(run, p)
      await expect.poll(async () => (await zooms(page))[name]).toBe(1)
    }

    // 系统设置里关了智能缩放（测试里用开关代替）：不响应
    await run.app.evaluate(() => ((globalThis as { cnSmartZoom?: boolean }).cnSmartZoom = false))
    await tap2(run, at)
    await page.waitForTimeout(600)
    expect((await zooms(page)).ai).toBe(1)
    await run.app.evaluate(() => ((globalThis as { cnSmartZoom?: boolean }).cnSmartZoom = true))

    // 白板：指着一张卡轻点两下，放大到这张卡大致占满画面（四周留一点边）；再点回原来的比例和位置
    await openNote(page, '组会白板')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const zoomBtn = pane(page).getByTestId('board-zoom')
    await expect(zoomBtn).toHaveText('100%')
    const view = pane(page).getByTestId('doc-board')
    const card = view.locator('.db-card', { hasText: '情绪识别' }).first()
    const scroll0 = await view.locator('.board-wrap').first().evaluate((el) => [el.scrollLeft, el.scrollTop]).catch(() => null)
    await tap2(run, await center(card))
    await expect(zoomBtn).not.toHaveText('100%')
    await page.waitForTimeout(400)
    const vb = (await view.boundingBox())!
    const cb = (await card.boundingBox())!
    // 卡大致占满：宽或高占到画面的六成以上，整张都在画面里
    expect(Math.max(cb.width / vb.width, cb.height / vb.height)).toBeGreaterThan(0.6)
    expect(cb.x).toBeGreaterThanOrEqual(vb.x - 1)
    expect(cb.x + cb.width).toBeLessThanOrEqual(vb.x + vb.width + 1)
    await shotWindow(run, 'board-tap2')
    await tap2(run, await center(card))
    await expect(zoomBtn).toHaveText('100%')
    if (scroll0) expect(await view.locator('.board-wrap').first().evaluate((el) => [el.scrollLeft, el.scrollTop])).toEqual(scroll0)
    expect(await zooms(page).then((z) => z.ai)).toBe(1)

    // PDF：指着一段字轻点两下，放大到这一栏占满这一格的宽；再点回原来
    await leftView(page, '文件')
    await page.locator('aside.side .nav .si', { hasText: '讲义' }).first().click()
    await expect(pane(page).getByTestId('pdf-view')).toBeVisible()
    const pct = () => acts(page).getByTestId('pdf-zoom').textContent().then((s) => Number(s!.replace('%', '')))
    await expect.poll(pct).toBeGreaterThan(0)
    const p0 = await pct()
    const span = pane(page).locator('.textLayer span:not(.tf)', { hasText: 'A neuron sums' }).first()
    await expect(span).toBeVisible({ timeout: 20_000 })
    await tap2(run, await center(span))
    await expect.poll(pct).toBeGreaterThan(p0)
    await page.waitForTimeout(500)
    const pv = (await pane(page).getByTestId('pdf-view').boundingBox())!
    const sb = (await span.boundingBox())!
    // 这一行字（这一栏最宽的一行）占到这一格宽的七成以上、整行在画面里
    expect(sb.width / pv.width).toBeGreaterThan(0.7)
    expect(sb.x).toBeGreaterThanOrEqual(pv.x - 1)
    expect(sb.x + sb.width).toBeLessThanOrEqual(pv.x + pv.width + 1)
    await shotWindow(run, 'pdf-tap2')
    await tap2(run, await center(span))
    await expect.poll(pct).toBe(p0)
  } finally {
    await run.close()
  }
})
