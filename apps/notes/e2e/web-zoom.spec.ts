/**
 * 网页栏的缩放（task-yyllz，用户：「我们的网页界面没法使用触控板变大变小」，照 Chrome）：
 * - 触控板捏合：右栏、新开的标签、网页占满、浮窗、中间开成一页的网页都能捏，网页的 visualViewport.scale 变大、版面宽度不变；
 *   软件界面不跟着缩（界面这一页的 visualViewport.scale、zoomFactor 不变）；笔记、白板上捏照旧（白板照它自己的比例缩）。
 *   捏合从软件窗口发（Input.synthesizePinchGesture 发给软件界面那一页，和真触控板一样走 macOS 的 magnifyWithEvent:），不直接发给网页。
 * - 两指轻点两下（智能缩放）：放大指针下那一段到占满宽，再点一下回到 1 倍；系统设置里关了不响应；笔记、白板上不响应。
 *   真的手势是 AppKit 发的 smartMagnifyWithEvent:，CDP 发不了；这里照 Chromium 把它交给页面的样子，往软件界面那一页送一下
 *   按着 Ctrl、deltaY 为 0 的滚轮（webContents.sendInputEvent，和 Chromium 的 GestureDoubleTap 先发的那一下一样）。
 * - ⌘+ ⌘+ ⌘- ⌘0：焦点在网页里时缩网页（Chrome 的档位 110%、125%），软件界面不变；同一网站另一个标签一样、别的网站 100%，重开软件还在。
 *   菜单的键是系统菜单栏接的，测试点菜单「显示 › 放大」那一项（和按键走同一个处理）。
 * - 地址框放大镜：不是 100% 时出现在星标左边，点开小框、点「重置」回到 100%、图标消失。
 * CN_SHOTS=<目录> 时存交付页的图（CN_SHOT_TONE=dark 深色）。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acts, launch, openNote, pane, rail, rmRoot, type Running, watchShown } from './app'
import { BOARD, BOARD_PATH, INK, INK_PATH } from './ink-samples'
import { shotPart, shotTone, shotWindow } from './shots'

let server: Server
let port = 0
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const p = (req.url ?? '/').split('?')[0]
    res.end(
      `<!doctype html><title>${p === '/b' ? '湖边的冬天' : '冬季自驾路线：七天环湖'}</title>` +
        `<body style="margin:0;font:15px/1.7 -apple-system,sans-serif;color:#222;background:#fff">` +
        `<header style="padding:14px 20px;background:#eef3f8;font-weight:600">深学笔记 · deeplearn.example</header>` +
        `<h1 style="margin:16px 20px 8px;font-size:22px">冬季自驾路线：七天环湖</h1>` +
        `<p id="lead" style="margin:0 20px 12px;width:180px;padding:8px;background:#fff6e0">第一天从湖的北岸出发，沿着环湖公路往东走，中午在渔村吃鱼。</p>` +
        `<img id="pic" alt="" style="display:block;margin:0 20px 12px;width:120px;height:80px;background:linear-gradient(135deg,#7fb3d5,#1f618d)">` +
        `<p style="margin:0 20px">${'编的正文：湖面结冰以后，清晨的雾会贴着冰面慢慢散开，远处的雪山一点点露出来。'.repeat(30)}</p></body>`,
    )
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})
test.afterAll(() => server.close())

/** 两个网站：同一台编的服务器，主机名不一样（Chrome 按主机名记缩放） */
const siteA = (path = '/a') => `http://127.0.0.1:${port}${path}`
const siteB = (path = '/a') => `http://localhost:${port}${path}`

const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const rightView = (page: Page) => page.locator('.right.web webview.on').first()
const call = (wv: Locator, code: string) => wv.evaluate((el, c) => (el as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
/** 网页的视觉缩放：倍数、版面宽度、看得见那一块左上角 */
const vv = async (wv: Locator) => JSON.parse((await call(wv, 'JSON.stringify({ s: visualViewport.scale, w: innerWidth, l: visualViewport.pageLeft, t: visualViewport.pageTop })')) as string) as { s: number; w: number; l: number; t: number }
/** 软件界面自己：visualViewport.scale（捏合会动它）、zoomFactor（⌘+ 会动它） */
const ui = async (run: Running) => ({
  s: await run.page.evaluate(() => visualViewport!.scale),
  z: await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor()),
})
/** 网页实际的 zoomFactor（⌘+ 改的） */
const pageZoom = (run: Running, wv: Locator) =>
  wv.evaluate((el) => Number((el as HTMLElement).dataset.wc)).then((id) => run.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.getZoomFactor(), id))

/** 指针挪到网页外面：竖排标签条停 300 毫秒收回 */
async function away(page: Page) {
  await page.mouse.move(10, 600)
  await expect(page.locator('nav.vt.pop')).toHaveCount(0)
  await page.waitForTimeout(400)
}

const center = async (l: Locator) => {
  const b = (await l.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** 从软件窗口发一次触控板捏合（和真触控板一样先到软件界面那一页），等主进程把这一下做完 */
async function pinch(run: Running, at: { x: number; y: number }, scale: number) {
  const before = await run.app.evaluate(() => (globalThis as { cnPinchDone?: number }).cnPinchDone ?? 0)
  await run.app.evaluate(async ({ BrowserWindow }, a) => {
    const d = BrowserWindow.getAllWindows()[0]!.webContents.debugger
    d.attach('1.3')
    try {
      await d.sendCommand('Input.synthesizePinchGesture', { x: a.x, y: a.y, scaleFactor: a.scale, gestureSourceType: 'mouse' })
    } finally {
      d.detach()
    }
  }, { ...at, scale })
  return before
}
const pinchDone = (run: Running, before: number) => expect.poll(() => run.app.evaluate(() => (globalThis as { cnPinchDone?: number }).cnPinchDone ?? 0)).toBeGreaterThan(before)

/** 两指轻点两下：照 Chromium 交给页面的样子送一下按着 Ctrl、deltaY 为 0 的滚轮 */
async function smartTap(run: Running, at: { x: number; y: number }) {
  const before = await run.app.evaluate(() => (globalThis as { cnPinchDone?: number }).cnPinchDone ?? 0)
  await run.app.evaluate(({ BrowserWindow }, a) => {
    BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(a.x), y: Math.round(a.y), deltaX: 0, deltaY: 0, modifiers: ['control'] } as unknown as Electron.MouseWheelInputEvent)
  }, at)
  return before
}

/** 右栏开网页、去这个网址 */
async function openRight(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  await expect.poll(() => call(rightView(page), 'document.readyState + location.href').catch(() => '')).toBe('complete' + url)
}

/** 菜单「显示 › 放大 / 缩小 / 实际大小」：系统菜单栏接的键走的就是它 */
async function menu(run: Running, label: '放大' | '缩小' | '实际大小') {
  await run.app.evaluate(({ Menu }, label) => {
    const view = Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!
    view.submenu!.items.find((i) => i.label === label)!.click()
  }, label)
}

const files = { '读书笔记.md': '# 读书笔记\n\n湖边的冬天。\n', [BOARD_PATH]: BOARD, [INK_PATH]: INK }

test('捏合：右栏、新开的标签、网页占满、浮窗、中间那一页都能捏，版面不重排，软件界面不跟着缩', async () => {
  test.setTimeout(240_000)
  const run = await launch(files)
  const { page } = run
  try {
    await shotTone(page)
    await openRight(page, siteA())
    const wv = rightView(page)
    const w0 = (await vv(wv)).w
    expect(await vv(wv)).toMatchObject({ s: 1 })
    await shotWindow(run, 'pinch-1x-380')

    // 右栏（默认 380 宽）：捏 3 倍（照 Chrome 先过 1.5 倍的门槛，后面那段才缩，落在 2 倍上下）
    const at = await center(wv)
    await pinchDone(run, await pinch(run, at, 3))
    const a = await vv(wv)
    expect(a.s).toBeGreaterThan(1.6)
    expect(a.w).toBe(w0)
    // 指针下面那一点不动：捏之前在文档里的位置，捏之后还在指针下面（差不到 1.5 像素；以前每步从网页取整后的位置接着算，一次捏合攒出 3、4 像素）
    const box = (await wv.boundingBox())!
    expect(Math.abs(a.l + (at.x - box.x) / a.s - (at.x - box.x))).toBeLessThan(1.5)
    expect(Math.abs(a.t + (at.y - box.y) / a.s - (at.y - box.y))).toBeLessThan(1.5)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
    await shotWindow(run, 'pinch-2x-380')
    // 放大以后两指滚：Chromium 自己挪（先滚网页、到头再挪放大的那一块）
    await page.mouse.move(at.x, at.y)
    await page.mouse.wheel(0, 200)
    await expect.poll(async () => (await vv(wv)).t).toBeGreaterThan(a.t + 50)
    // 捏回去：到 1 倍为止
    await pinchDone(run, await pinch(run, at, 0.2))
    await expect.poll(async () => (await vv(wv)).s).toBe(1)

    // 新开的标签：去同一个网站，照样能捏
    await web(page).locator('.vt-new').click()
    await openRight(page, siteA('/b'))
    const wv2 = rightView(page)
    // 指针挪开，竖排标签条收回去（停在上面时它弹出 240 宽盖在网页上，捏在它上面不缩网页）
    await away(page)
    await pinchDone(run, await pinch(run, await center(wv2), 3))
    expect((await vv(wv2)).s).toBeGreaterThan(1.6)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
    // 跳到别的网页：新的一页从 1 倍开始（Chrome 也这样），再捏照样能捏
    await openRight(page, siteB('/a'))
    expect((await vv(wv2)).s).toBe(1)
    await pinchDone(run, await pinch(run, await center(wv2), 3))
    expect((await vv(wv2)).s).toBeGreaterThan(1.6)

    // 网页占满
    const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(1000)
    await pinchDone(run, await pinch(run, await center(wv2), 0.2))
    await expect.poll(async () => (await vv(wv2)).s).toBe(1)
    await pinchDone(run, await pinch(run, await center(wv2), 3))
    expect((await vv(wv2)).s).toBeGreaterThan(1.6)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
    await shotWindow(run, 'pinch-2x-full')
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeLessThan(1000)

    // 浮窗（单独的网页窗口）：拖网页那个标签到中间浮起来
    const t = (await page.getByTestId('dtab-web').boundingBox())!
    const c = (await page.locator('main.center').boundingBox())!
    await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
    await page.mouse.down()
    await page.mouse.move(t.x + t.width / 2 + 8, t.y + t.height / 2 + 3, { steps: 2 })
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 12 })
    await expect(page.getByTestId('drop-mark')).toHaveText('浮在这里')
    await page.mouse.up()
    await expect(page.locator('.dfloat')).toHaveCount(1)
    const fwv = page.locator('.dview.in-float webview.on')
    await pinchDone(run, await pinch(run, await center(fwv), 0.2))
    await expect.poll(async () => (await vv(fwv)).s).toBe(1)
    await pinchDone(run, await pinch(run, await center(fwv), 3))
    expect((await vv(fwv)).s).toBeGreaterThan(1.6)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })

    // 中间开成一页的网页（⋯ › 在中间开成一页）
    await page.locator('.dview.in-float').getByRole('button', { name: '更多', exact: true }).click()
    await page.getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: '在中间开成一页' }).click()
    const cwv = page.locator('main.center webview').first()
    await expect(cwv).toBeVisible()
    await expect.poll(() => call(cwv, 'document.readyState').catch(() => '')).toBe('complete')
    await pinchDone(run, await pinch(run, await center(cwv), 3))
    expect((await vv(cwv)).s).toBeGreaterThan(1.6)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
  } finally {
    await run.close()
  }
})

test('笔记、白板上捏合照旧：白板照它自己的比例缩；软件界面不跟着缩', async () => {
  const run = await launch(files)
  const { page } = run
  try {
    // 先开一下网页（网页挂上时给软件界面重设过上下限），再回到笔记
    await openRight(page, siteA())
    await openNote(page, '读书笔记')
    const doc = pane(page).locator('.cm-content')
    await run.app.evaluate(async ({ BrowserWindow }, a) => {
      const d = BrowserWindow.getAllWindows()[0]!.webContents.debugger
      d.attach('1.3')
      await d.sendCommand('Input.synthesizePinchGesture', { x: a.x, y: a.y, scaleFactor: 2, gestureSourceType: 'mouse' })
      d.detach()
    }, await center(doc))
    expect(await ui(run)).toEqual({ s: 1, z: 1 })

    await openNote(page, '组会白板')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const zoomBtn = pane(page).getByTestId('board-zoom')
    await expect(zoomBtn).toHaveText('100%')
    await run.app.evaluate(async ({ BrowserWindow }, a) => {
      const d = BrowserWindow.getAllWindows()[0]!.webContents.debugger
      d.attach('1.3')
      await d.sendCommand('Input.synthesizePinchGesture', { x: a.x, y: a.y, scaleFactor: 1.5, gestureSourceType: 'mouse' })
      d.detach()
    }, await center(pane(page).getByTestId('doc-board')))
    // 白板照它自己的比例放大（右上角的比例变了），软件界面不动
    await expect.poll(async () => Number((await zoomBtn.innerText()).replace('%', ''))).toBeGreaterThan(110)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
    // 两指轻点两下在白板上：照白板自己的规矩放大一倍、再点回原来（task-7wj77 起），软件界面不动
    const z = Number((await zoomBtn.innerText()).replace('%', ''))
    await smartTap(run, await center(pane(page).getByTestId('doc-board')))
    // 右上角写的是取整的比例，放大一倍以后差一两个百分点
    await expect.poll(async () => Math.abs(Number((await zoomBtn.innerText()).replace('%', '')) - Math.min(300, z * 2))).toBeLessThanOrEqual(2)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
    await smartTap(run, await center(pane(page).getByTestId('doc-board')))
    await expect.poll(async () => Number((await zoomBtn.innerText()).replace('%', ''))).toBe(z)
  } finally {
    await run.close()
  }
})

test('两指轻点两下（智能缩放）：放大指针下那一段到大致占满宽，再点一下回到 1 倍；系统设置关了不响应', async () => {
  test.setTimeout(120_000)
  const run = await launch(files)
  const { page } = run
  try {
    await shotTone(page)
    await openRight(page, siteA())
    const wv = rightView(page)
    const box = (await wv.boundingBox())!
    const lead = JSON.parse((await call(wv, 'JSON.stringify(document.getElementById("lead").getBoundingClientRect())')) as string) as { left: number; top: number; width: number; height: number }
    const at = { x: box.x + lead.left + lead.width / 2, y: box.y + lead.top + lead.height / 2 }
    await pinchDone(run, await smartTap(run, at))
    const z = await vv(wv)
    // 那一段（196 宽，四周各加 5%）放到占满网页那一格的宽
    expect(z.s).toBeCloseTo(z.w / (lead.width * 1.1), 1)
    const now = JSON.parse((await call(wv, 'JSON.stringify(document.getElementById("lead").getBoundingClientRect())')) as string) as { left: number; width: number }
    // 这一段大致填满宽：在看得见的那一块里占九成宽
    const seenW = z.w / z.s
    const leftInSeen = now.left - (z.l - (await call(wv, 'scrollX') as number))
    expect(leftInSeen).toBeGreaterThan(-1)
    expect(leftInSeen + now.width).toBeLessThan(seenW + 1)
    expect(now.width / seenW).toBeGreaterThan(0.88)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
    await shotWindow(run, 'smart-in-380')
    // 再点一下：回到 1 倍
    await pinchDone(run, await smartTap(run, at))
    expect((await vv(wv)).s).toBe(1)
    // 指着图片：整张放大（不超过 3 倍）
    const pic = JSON.parse((await call(wv, 'JSON.stringify(document.getElementById("pic").getBoundingClientRect())')) as string) as { left: number; top: number; width: number; height: number }
    await pinchDone(run, await smartTap(run, { x: box.x + pic.left + pic.width / 2, y: box.y + pic.top + pic.height / 2 }))
    expect((await vv(wv)).s).toBeCloseTo(Math.min(3, z.w / (pic.width * 1.1)), 1)
    await pinchDone(run, await smartTap(run, { x: box.x + pic.left + pic.width / 2, y: box.y + pic.top + pic.height / 2 }))
    expect((await vv(wv)).s).toBe(1)

    // 系统设置 › 触控板 › 智能缩放关掉（测试里用开关代替系统设置）：不响应
    await run.app.evaluate(() => ((globalThis as { cnSmartZoom?: boolean }).cnSmartZoom = false))
    await smartTap(run, at)
    await page.waitForTimeout(800)
    expect((await vv(wv)).s).toBe(1)
    await run.app.evaluate(() => ((globalThis as { cnSmartZoom?: boolean }).cnSmartZoom = true))
    await pinchDone(run, await smartTap(run, at))
    expect((await vv(wv)).s).toBeGreaterThan(1.3)

    // 笔记上：不响应（软件界面不缩）
    await openNote(page, '读书笔记')
    await smartTap(run, await center(pane(page).locator('.cm-content')))
    await page.waitForTimeout(500)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
  } finally {
    await run.close()
  }
})

test('⌘+ ⌘+ ⌘- ⌘0 焦点在网页里缩网页（Chrome 的档位），软件界面不变；同一网站的另一个标签一样，别的网站 100%，重开软件还在；放大镜点开、重置', async () => {
  test.setTimeout(180_000)
  const userData = mkdtempSync(join(tmpdir(), 'cn-web-zoom-ud-'))
  let run = await launch(files, { CN_USER_DATA: userData })
  try {
    const { page } = run
    await shotTone(page)
    await openRight(page, siteA())
    const wv = rightView(page)
    const w0 = (await vv(wv)).w
    const chip = web(page).getByTestId('web-zoom')
    await expect(chip).toHaveCount(0)
    // 点进网页正文：焦点在网页里
    const b = (await wv.boundingBox())!
    await page.mouse.click(b.x + 60, b.y + 300)
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WEBVIEW')

    // 按键改的：小框照 Chrome 自己弹出来、写着新的比例，过一会儿自己收。小框 1.5 秒就收，机器一忙，等完网页比例、地址框图标再去看它已经没了：
    // 按键以前先盯上它（watchShown），事后查它弹过、写过几、什么时候收的（task-7nt4e）
    const bub = page.getByRole('dialog', { name: '缩放' })
    const pct = await watchShown(page, '[role="dialog"][aria-label="缩放"] .zb-pct')
    const t1 = Date.now()
    await menu(run, '放大')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.1, 3)
    await expect(chip).toHaveAttribute('aria-label', '缩放：110%')
    await expect.poll(pct.texts).toContain('110%')
    const t2 = Date.now()
    await menu(run, '放大')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.25, 3)
    await expect(chip).toHaveAttribute('aria-label', '缩放：125%')
    await expect.poll(pct.texts).toContain('125%')
    // 重新排版（不是放大镜）：版面宽度按比例变窄
    await expect.poll(async () => (await vv(wv)).w).toBe(Math.round(w0 / 1.25))
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
    await shotWindow(run, 'zoom-125-bubble-380')
    await expect(bub).toBeHidden({ timeout: 4000 })
    // 自己收的：最后一条是没了，离第二次按键至少 1.5 秒（弹出来才起算，只会更晚）；第一次按的那个写的是 110%，在第一次按键以后才弹
    const seen = await pct.log()
    expect(seen.at(-1)!.text).toBeNull()
    expect(seen.at(-1)!.at - t2).toBeGreaterThanOrEqual(1500)
    expect(seen.find((s) => s.text === '110%')!.at).toBeGreaterThanOrEqual(t1)
    // 放大的是带 + 的放大镜
    await expect(chip.locator('svg')).toHaveCount(1)

    await menu(run, '缩小')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.1, 3)
    await menu(run, '实际大小')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1, 3)
    await expect(chip).toHaveCount(0)
    expect(await ui(run)).toEqual({ s: 1, z: 1 })

    // 缩小到 90%：图标是带 − 的放大镜
    await menu(run, '缩小')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(0.9, 3)
    await expect(chip).toHaveAttribute('aria-label', '缩放：90%')
    await menu(run, '实际大小')
    await expect(chip).toHaveCount(0)

    // 放大到 125%，换到同一网站的另一个标签：比例一样；那个标签去别的网站：100%
    await menu(run, '放大')
    await menu(run, '放大')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.25, 3)
    await web(page).locator('.vt-new').click()
    await openRight(page, siteA('/b'))
    const wv2 = rightView(page)
    await expect.poll(() => pageZoom(run, wv2)).toBeCloseTo(1.25, 3)
    await expect(chip).toHaveAttribute('aria-label', '缩放：125%')
    await openRight(page, siteB('/a'))
    await expect.poll(() => pageZoom(run, wv2)).toBeCloseTo(1, 3)
    await expect(chip).toHaveCount(0)
    // 回到同一网站：又是 125%
    await openRight(page, siteA('/a'))
    await expect.poll(() => pageZoom(run, wv2)).toBeCloseTo(1.25, 3)

    // 焦点在笔记里：照以前缩整个软件界面（网页跟着软件界面缩，再乘回网站的比例）
    await openNote(page, '读书笔记')
    await pane(page).locator('.cm-content').click()
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.focus())
    const before = await ui(run)
    await menu(run, '放大')
    // 测试窗口不上屏、没有系统焦点：Electron 找不到有焦点的那一页时菜单什么都不做（以前的 zoomIn 也这样），网页比例不能被动到
    const after = await ui(run)
    if (after.z !== before.z) {
      expect(after.z).toBeCloseTo(before.z * 1.0954, 2)
      await expect.poll(() => pageZoom(run, wv2)).toBeCloseTo(after.z * 1.25, 2)
      await menu(run, '实际大小')
      await expect.poll(async () => (await ui(run)).z).toBe(1)
    }
    await expect.poll(() => pageZoom(run, wv2)).toBeCloseTo(1.25, 3)
  } finally {
    await run.close()
  }

  // 重开软件：同一网站还是 125%
  run = await launch(files, { CN_USER_DATA: userData })
  try {
    const { page } = run
    await openRight(page, siteA('/a'))
    const wv = rightView(page)
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.25, 3)
    const chip = web(page).getByTestId('web-zoom')
    await expect(chip).toHaveAttribute('aria-label', '缩放：125%')
    // 点开放大镜：小框里比例、−、+、重置；点 + 到 150%、点重置回 100%，图标消失
    await chip.click()
    const bub = page.getByRole('dialog', { name: '缩放' })
    await expect(bub).toBeVisible()
    await expect(bub.locator('.zb-pct')).toHaveText('125%')
    await bub.getByRole('button', { name: '放大' }).click()
    await expect(bub.locator('.zb-pct')).toHaveText('150%')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.5, 3)
    // 点小框里的按钮不会自己收
    await page.waitForTimeout(2000)
    await expect(bub).toBeVisible()
    await shotPart(web(page).locator('.wrow1'), 'zoom-chip-row-380')
    await shotWindow(run, 'zoom-150-bubble-380')
    await bub.getByRole('button', { name: '重置' }).click()
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1, 3)
    await expect(chip).toHaveCount(0)
    await expect(bub).toBeHidden()
    expect(await ui(run)).toEqual({ s: 1, z: 1 })

    // 网页占满时：放大镜照样在星标左边
    await bubbleFull(run)
  } finally {
    await run.close()
  }
})

/** 网页占满时放大镜、小框（截图用；也查放大镜在星标左边） */
async function bubbleFull(run: Running) {
  const { page } = run
  const wv = rightView(page)
  // 占满和右栏各记一份比例（task-2avo0）：先占满，在占满时放大
  const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
  await max.click()
  await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(1000)
  const b = (await wv.boundingBox())!
  await page.mouse.click(b.x + 60, b.y + 300)
  const pct = await watchShown(page, '[role="dialog"][aria-label="缩放"] .zb-pct')
  await menu(run, '放大')
  const chip = web(page).getByTestId('web-zoom')
  await expect(chip).toBeVisible()
  await expect.poll(pct.texts).toContain('110%')
  const star = web(page).locator('.wrow1 .addr .star')
  expect((await chip.boundingBox())!.x).toBeLessThan((await star.boundingBox())!.x)
  // 按键弹出来的小框还开着时点放大镜：小框留着，过了 1.5 秒也不自己收（task-v48ke：以前点的那一下正赶上它，就把它关了）。
  // 「还开着」和点放在页面里同一下做，查完到点之间它不会正好自己收；机器忙、已经收了的照常点开
  const hit = await chip.evaluate((btn) => {
    const open = !!document.querySelector('[role="dialog"][aria-label="缩放"]')
    if (open) (btn as HTMLButtonElement).click()
    return open
  })
  if (!hit) await chip.click()
  console.log(hit ? '点放大镜时按键弹出的小框还开着' : '点放大镜时小框已经自己收了')
  await page.waitForTimeout(2000)
  await expect(page.getByRole('dialog', { name: '缩放' })).toBeVisible()
  await shotWindow(run, 'zoom-110-bubble-full')
  await page.getByRole('dialog', { name: '缩放' }).getByRole('button', { name: '重置' }).click()
  await expect(chip).toHaveCount(0)
  await max.click()
}

test('右栏和网页占满各记一份比例（task-2avo0）：右栏 ⌘- 两次 80%，占满还是 100%；占满 ⌘+ 到 110%，回右栏还是 80%；重开软件两处都在；以前只记一份的当两处的初始值', async () => {
  test.setTimeout(180_000)
  const root = mkdtempSync(join(tmpdir(), 'cn-web-zoom-place-'))
  const userData = join(root, 'ud')
  // 以前的写法：只记一份（localhost 记了 125%）
  mkdirSync(join(userData, 'web'), { recursive: true })
  writeFileSync(join(userData, 'web', 'site-zoom.json'), JSON.stringify({ sites: { localhost: 1.25 } }))
  const max = (page: Page) => page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
  const toFull = async (page: Page, on: boolean) => {
    await max(page).click()
    await expect.poll(async () => (await web(page).boundingBox())!.width > 1000).toBe(on)
  }
  const focusPage = async (page: Page) => {
    const b = (await rightView(page).boundingBox())!
    await page.mouse.click(b.x + 60, b.y + 300)
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WEBVIEW')
  }
  let run = await launch(files, { CN_USER_DATA: userData })
  try {
    const { page } = run
    const chip = web(page).getByTestId('web-zoom')
    // 以前记的那一份：右栏、占满都是 125%
    await openRight(page, siteB())
    const wv = rightView(page)
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.25, 3)
    await toFull(page, true)
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.25, 3)
    await toFull(page, false)

    // 右栏 ⌘- 两次：80%
    await openRight(page, siteA())
    await focusPage(page)
    await menu(run, '缩小')
    await menu(run, '缩小')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(0.8, 3)
    await expect(chip).toHaveAttribute('aria-label', '缩放：80%')
    // 占满：100%，放大镜不出（写的是这一处的比例）
    await toFull(page, true)
    await expect.poll(() => pageZoom(run, wv)).toBe(1)
    await expect(chip).toHaveCount(0)
    // 占满时 ⌘+：110%
    await focusPage(page)
    await menu(run, '放大')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.1, 3)
    await expect(chip).toHaveAttribute('aria-label', '缩放：110%')
    // 回右栏：还是 80%
    await toFull(page, false)
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(0.8, 3)
    await expect(chip).toHaveAttribute('aria-label', '缩放：80%')
    expect(await ui(run)).toEqual({ s: 1, z: 1 })
  } finally {
    await run.close()
  }

  // 重开软件：两处都在
  run = await launch(files, { CN_USER_DATA: userData })
  try {
    const { page } = run
    await openRight(page, siteA())
    const wv = rightView(page)
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(0.8, 3)
    await toFull(page, true)
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(1.1, 3)
    await expect(web(page).getByTestId('web-zoom')).toHaveAttribute('aria-label', '缩放：110%')
    const saved = JSON.parse(readFileSync(join(userData, 'web', 'site-zoom.json'), 'utf8')) as { side: Record<string, number>; wide: Record<string, number> }
    expect(saved.side['127.0.0.1']).toBeCloseTo(0.8, 3)
    expect(saved.wide['127.0.0.1']).toBeCloseTo(1.1, 3)
    expect(saved.side.localhost).toBeCloseTo(1.25, 3)
    expect(saved.wide.localhost).toBeCloseTo(1.25, 3)
  } finally {
    await run.close()
    rmRoot(root)
  }
})
