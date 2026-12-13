/**
 * 网页缩放的交付截图（task-yyllz）：同一个编的网页，右栏 380 宽和网页占满，捏合前、捏合后；网页缩放 110% 时地址框的放大镜和小框。
 * 只在给了 CN_SHOTS=<目录> 时跑；CN_SHOT_TONE=dark 深色；CN_SHOT_TAG=before|after 加在文件名前面
 * （修前拿开发版跑同一个脚本：CN_E2E_MAIN=<开发版工作副本>/apps/notes/out/main/index.js）。修前没有放大镜，那几张跳过。
 */
import { expect, test, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { launch, rail, type Running } from './app'
import { shotTone, shotWindow } from './shots'

const TAG = process.env.CN_SHOT_TAG ?? 'after'
let server: Server
let base = ''
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(
      `<!doctype html><title>冬季自驾路线：七天环湖</title><body style="margin:0;font:15px/1.7 -apple-system,sans-serif;color:#222;background:#fff">` +
        `<header style="padding:14px 20px;background:#eef3f8;font-weight:600">深学笔记 · deeplearn.example</header>` +
        `<h1 style="margin:16px 20px 8px;font-size:22px">冬季自驾路线：七天环湖</h1>` +
        `<p style="margin:0 20px 12px">第一天从湖的北岸出发，沿着环湖公路往东走，中午在渔村吃鱼。下午到东岸的观景台，天气好的时候能看到对岸的雪山。</p>` +
        `<p id="tip" style="margin:0 20px 12px;width:190px;padding:8px 10px;border-radius:6px;background:#fff6e0">小贴士：冰面上开车要慢，刹车提前，车距拉大一倍。</p>` +
        `<div style="margin:0 20px 12px;height:120px;border-radius:8px;background:linear-gradient(135deg,#7fb3d5,#1f618d)"></div>` +
        `<p style="margin:0 20px">${'湖面结冰以后，清晨的雾会贴着冰面慢慢散开，远处的雪山一点点露出来。'.repeat(20)}</p></body>`,
    )
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const wv = (page: Page) => page.locator('.right.web webview.on').first()

async function pinch(run: Running, scale: number) {
  const b = (await wv(run.page).boundingBox())!
  await run.app.evaluate(async ({ BrowserWindow }, a) => {
    const d = BrowserWindow.getAllWindows()[0]!.webContents.debugger
    d.attach('1.3')
    try {
      await d.sendCommand('Input.synthesizePinchGesture', { x: a.x, y: a.y, scaleFactor: a.scale, gestureSourceType: 'mouse' })
    } finally {
      d.detach()
    }
  }, { x: b.x + b.width * 0.45, y: b.y + 160, scale })
  await run.page.waitForTimeout(900)
}

/** 测试里代替两指轻点两下送的那一下滚轮会让 Chromium 记一个指针位置，顶上「更多」的悬停提示跟着冒出来（真手势不会）：截图前藏起来 */
const hideTip = (page: Page) => page.evaluate(() => document.querySelectorAll<HTMLElement>('.shell-tip').forEach((e) => (e.style.visibility = 'hidden')))

const menu = (run: Running, label: string) =>
  run.app.evaluate(({ Menu }, label) => Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!.submenu!.items.find((i) => i.label === label)!.click(), label)

test('网页缩放截图', async () => {
  test.skip(!process.env.CN_SHOTS, '只在给了 CN_SHOTS 时截')
  test.setTimeout(120_000)
  const run = await launch({ '读书笔记.md': '# 读书笔记\n\n湖边的冬天。\n' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 800))
    await shotTone(page)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(`${base}/winter-lake-loop`)
    await addr.press('Enter')
    await expect.poll(() => wv(page).evaluate((el) => (el as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript('document.readyState')).catch(() => '')).toBe('complete')
    await page.mouse.move(640, 790)
    await page.waitForTimeout(500)
    await shotWindow(run, `${TAG}-380-1x`)
    await pinch(run, 3)
    await shotWindow(run, `${TAG}-380-pinch`)
    await pinch(run, 0.2)

    const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(1000)
    await page.mouse.move(640, 790)
    await page.waitForTimeout(500)
    await shotWindow(run, `${TAG}-full-1x`)
    await pinch(run, 3)
    await shotWindow(run, `${TAG}-full-pinch`)
    await pinch(run, 0.2)
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeLessThan(1000)

    // 智能缩放（修后才有）：两指轻点两下第一段字。照 Safari 放到这一段占满宽；对照 Chrome 的做法（固定放到 1.2 倍、这一段居中）截一张
    if (TAG === 'after') {
      const lead = JSON.parse((await wv(page).evaluate((el) => (el as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript('JSON.stringify(document.getElementById("tip").getBoundingClientRect())'))) as string) as { left: number; top: number; width: number; height: number }
      const wb = (await wv(page).boundingBox())!
      const at = { x: Math.round(wb.x + lead.left + lead.width / 2), y: Math.round(wb.y + lead.top + lead.height / 2) }
      const tap = () => run.app.evaluate(({ BrowserWindow }, a) => BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type: 'mouseWheel', x: a.x, y: a.y, deltaX: 0, deltaY: 0, modifiers: ['control'] } as unknown as Electron.MouseWheelInputEvent), at)
      await page.mouse.move(640, 600)
      await tap()
      await page.waitForTimeout(900)
      await hideTip(page)
      await shotWindow(run, `${TAG}-380-smart`)
      await tap()
      await page.waitForTimeout(900)
      await run.app.evaluate(async ({ webContents }, id) => {
        const d = webContents.fromId(id)!.debugger
        d.attach('1.3')
        await d.sendCommand('Emulation.setPageScaleFactor', { pageScaleFactor: 1.2 })
        d.detach()
      }, await wv(page).evaluate((el) => Number((el as HTMLElement).dataset.wc)))
      await page.waitForTimeout(600)
      await hideTip(page)
      await shotWindow(run, `${TAG}-380-smart-chrome-like`)
      await pinch(run, 0.2)
    }

    // 放大镜和小框（修后才有）：点进网页，⌘+ 一下到 110%，点开放大镜
    const b = (await wv(page).boundingBox())!
    await page.mouse.click(b.x + 60, b.y + 300)
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WEBVIEW')
    await menu(run, '放大')
    await page.waitForTimeout(500)
    const chip = web(page).getByTestId('web-zoom')
    if (!(await chip.isVisible().catch(() => false))) return
    await page.waitForTimeout(2500)
    await chip.click()
    await expect(page.getByRole('dialog', { name: '缩放' })).toBeVisible()
    await page.mouse.move(640, 790)
    await shotWindow(run, `${TAG}-380-chip`)
    await page.keyboard.press('Escape')
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(1000)
    // 右栏和网页占满各记一份比例（task-2avo0）：占满时是 100%、没有放大镜，在这里再 ⌘+ 一下到 110%
    const fb = (await wv(page).boundingBox())!
    await page.mouse.click(fb.x + 60, fb.y + 300)
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WEBVIEW')
    await menu(run, '放大')
    await expect(chip).toBeVisible()
    await page.waitForTimeout(2500)
    await chip.click()
    await expect(page.getByRole('dialog', { name: '缩放' })).toBeVisible()
    await page.mouse.move(640, 790)
    await shotWindow(run, `${TAG}-full-chip`)
  } finally {
    await run.close()
  }
})
