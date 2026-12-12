/**
 * 适合宽度（task-2avo0，用户在 B 站视频页：右栏窄时评论挤成一条、页面比右栏宽、底下出横向滚动条）：
 * - 网页比右栏宽（编的网页最小宽度 1000）：地址框里放大镜那一处出「适合宽度」，点了整页缩到刚好放下、不再横向滚动，再点回原样；
 *   右栏拉宽时跟着重算；网页本来放得下时不出这颗；网页占满放得下时也不出。
 * - 和按网站记住的比例：适合宽度不存盘（重开软件、换个标签照网站记的比例）；按 ⌘+ / ⌘- / ⌘0 改网站比例时它让位；
 *   同一网站里换页接着开着，去了别的网站关掉；按网站记住的比例重开还在。
 * CN_SHOTS=<目录> 时存交付页的图（CN_SHOT_TONE=dark 深色）。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, rmRoot, type Running } from './app'
import { shotPart, shotTone, shotWindow } from './shots'

let server: Server
let port = 0
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const p = (req.url ?? '/').split('?')[0]!
    // /wide、/wide2：编的「最小宽度 1000」的网页（照 B 站那种，整页写死最小宽度）；/narrow：跟着窗口宽窄排的网页
    const wide = p.startsWith('/wide')
    res.end(
      `<!doctype html><title>${wide ? '湖边的冬天 · 评论' : '冬季自驾路线'}</title>` +
        `<body style="margin:0;font:15px/1.7 -apple-system,sans-serif;color:#222;background:#fff;${wide ? 'min-width:1000px' : ''}">` +
        `<header style="display:flex;gap:24px;padding:14px 20px;background:#eef3f8;font-weight:600"><span>深学笔记</span><span>首页</span><span>课程</span><span>直播</span><span>游戏中心</span><span>会员购</span></header>` +
        `<h1 style="margin:16px 20px 8px;font-size:22px">冬季自驾路线：七天环湖</h1>` +
        `<div style="display:flex;gap:28px;margin:0 20px 12px;color:#61666d"><span>👍 1.2万</span><span>投币 3325</span><span>收藏 4258</span><span>分享 425</span></div>` +
        `<section style="margin:0 20px"><h2 style="font-size:18px">评论 86</h2>` +
        Array.from({ length: 6 }, (_, i) => `<p style="margin:0 0 14px;padding-left:56px">编的评论 ${i + 1}：湖面结冰以后，清晨的雾会贴着冰面慢慢散开，远处的雪山一点点露出来，第三天的路最好走。</p>`).join('') +
        `</section></body>`,
    )
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})
test.afterAll(() => server.close())

const siteA = (path: string) => `http://127.0.0.1:${port}${path}`
const siteB = (path: string) => `http://localhost:${port}${path}`

const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const rightView = (page: Page) => page.locator('.right.web webview.on').first()
const fitBtn = (page: Page) => web(page).getByTestId('web-fit')
const call = (wv: Locator, code: string) => wv.evaluate((el, c) => (el as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
/** 网页的可见宽度、整页宽度（网页的 CSS 像素） */
const widths = async (wv: Locator) => JSON.parse((await call(wv, 'JSON.stringify({ cw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth })')) as string) as { cw: number; sw: number }
/** 网页实际的 zoomFactor */
const pageZoom = (run: Running, wv: Locator) =>
  wv.evaluate((el) => Number((el as HTMLElement).dataset.wc)).then((id) => run.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.getZoomFactor(), id))

async function openRight(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  await expect.poll(() => call(rightView(page), 'document.readyState + location.href').catch(() => '')).toBe('complete' + url)
}

/** 右栏拖到 w 宽（拖右栏左边那条分隔线） */
async function rightTo(page: Page, w: number) {
  for (let k = 0; k < 3; k++) {
    const now = (await web(page).boundingBox())!.width
    if (Math.abs(now - w) < 2) return
    const sep = (await page.getByRole('separator', { name: '拖动调整右栏宽度' }).boundingBox())!
    await page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
    await page.mouse.down()
    await page.mouse.move(sep.x + sep.width / 2 - (w - now), sep.y + 300, { steps: 6 })
    await page.mouse.up()
  }
}

/** 适合宽度缩到的比例：网页那一格的宽 ÷ 1000（往小里取到千分之一） */
const fitOf = async (wv: Locator) => Math.floor(((await wv.boundingBox())!.width / 1000) * 1000) / 1000

/** 菜单「显示 › 放大 / 缩小 / 实际大小」（焦点在网页里时缩网页，和按 ⌘+ / ⌘- / ⌘0 同一个处理） */
async function menu(run: Running, label: '放大' | '缩小' | '实际大小') {
  await run.app.evaluate(({ Menu }, label) => {
    const view = Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!
    view.submenu!.items.find((i) => i.label === label)!.click()
  }, label)
}

async function focusPage(page: Page) {
  const b = (await rightView(page).boundingBox())!
  await page.mouse.click(b.x + 30, b.y + 200)
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WEBVIEW')
}

const files = { '读书笔记.md': '# 读书笔记\n\n湖边的冬天。\n' }

test('右栏 380、520：网页比右栏宽出「适合宽度」，点了缩到刚好放下，再点回原样；放得下的网页、网页占满时不出', async () => {
  test.setTimeout(180_000)
  const run = await launch(files)
  const { page } = run
  try {
    await shotTone(page)
    await openRight(page, siteA('/wide'))
    const wv = rightView(page)
    for (const w of [380, 520]) {
      await rightTo(page, w)
      // 网页比那一格宽：横向能滚，地址框里出那颗（没按下）
      await expect.poll(async () => (await widths(wv)).sw).toBe(1000)
      expect((await widths(wv)).cw).toBeLessThan(1000)
      await expect(fitBtn(page)).toBeVisible()
      await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'false')
      await expect(fitBtn(page)).toHaveAttribute('data-tip', '适合宽度')
      expect(await pageZoom(run, wv)).toBe(1)
      // 在放大镜那一处：星标左边
      const star = web(page).locator('.wrow1 .addr .star')
      expect((await fitBtn(page).boundingBox())!.x).toBeLessThan((await star.boundingBox())!.x)
      await shotWindow(run, `fit-before-${w}`)
      await shotPart(web(page).locator('.wrow1'), `fit-row-off-${w}`)

      // 点一下：整页缩到刚好放下，不再横向滚动
      await fitBtn(page).click()
      const want = await fitOf(wv)
      await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(want, 2)
      await expect.poll(async () => { const x = await widths(wv); return x.sw <= x.cw }).toBe(true)
      expect((await widths(wv)).cw).toBeGreaterThanOrEqual(1000)
      await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'true')
      await expect(fitBtn(page)).toHaveAttribute('data-tip', `适合宽度：${Math.round(want * 100)}%`)
      // 网站的比例没变：放大镜不出（还是 100%）
      await expect(web(page).getByTestId('web-zoom')).toHaveCount(0)
      await shotWindow(run, `fit-after-${w}`)
      await shotPart(web(page).locator('.wrow1'), `fit-row-on-${w}`)

      // 再点一下：回原样
      await fitBtn(page).click()
      await expect.poll(() => pageZoom(run, wv)).toBe(1)
      await expect.poll(async () => (await widths(wv)).sw).toBe(1000)
      await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'false')
    }

    // 开着时右栏拉宽：跟着重算（缩得少一点）
    await rightTo(page, 380)
    await fitBtn(page).click()
    await expect.poll(async () => pageZoom(run, wv)).toBeCloseTo(await fitOf(wv), 2)
    const narrow = await pageZoom(run, wv)
    await rightTo(page, 520)
    await expect.poll(async () => pageZoom(run, wv)).toBeCloseTo(await fitOf(wv), 2)
    expect(await pageZoom(run, wv)).toBeGreaterThan(narrow)
    expect((await widths(wv)).sw).toBeLessThanOrEqual((await widths(wv)).cw)

    // 网页占满（1300 多宽，放得下 1000）：开着也不用缩，回到 100%，那颗不画；退出占满又缩回去
    const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(1000)
    await expect.poll(() => pageZoom(run, wv)).toBe(1)
    await expect(fitBtn(page)).toHaveCount(0)
    await shotWindow(run, 'fit-full')
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeLessThan(1000)
    await expect.poll(async () => pageZoom(run, wv)).toBeCloseTo(await fitOf(wv), 2)
    await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'true')

    // 同一网站换一页：接着开着
    await openRight(page, siteA('/wide2'))
    await expect.poll(async () => pageZoom(run, wv)).toBeCloseTo(await fitOf(wv), 2)
    await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'true')
    // 同一网站里放得下的一页：不缩（回到 100%），那颗不画
    await openRight(page, siteA('/narrow'))
    await expect.poll(() => pageZoom(run, wv)).toBe(1)
    await expect(fitBtn(page)).toHaveCount(0)
    expect((await widths(wv)).sw).toBeLessThanOrEqual((await widths(wv)).cw)
    // 去了别的网站：关掉，网页比右栏宽时照旧出那颗、没按下
    await openRight(page, siteB('/wide'))
    await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'false')
    expect(await pageZoom(run, wv)).toBe(1)
  } finally {
    await run.close()
  }
})

test('和按网站记住的比例：适合宽度不存盘；⌘- 改网站比例时它让位；网站的比例重开还在', async () => {
  test.setTimeout(180_000)
  const root = mkdtempSync(join(tmpdir(), 'cn-fit-ud-'))
  const userData = join(root, 'ud')
  let run = await launch(files, { CN_USER_DATA: userData })
  try {
    const { page } = run
    await openRight(page, siteA('/narrow'))
    const wv = rightView(page)
    await expect(fitBtn(page)).toHaveCount(0)
    // 放得下的一页按 ⌘-：网站记 90%
    await focusPage(page)
    await menu(run, '缩小')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(0.9, 3)
    // 同一网站最小宽度 1000 的一页：90% 还是放不下，出那颗；点了缩到刚好放下（比 90% 小）
    await openRight(page, siteA('/wide'))
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(0.9, 3)
    await expect(fitBtn(page)).toBeVisible()
    await fitBtn(page).click()
    await expect.poll(async () => pageZoom(run, wv)).toBeCloseTo(await fitOf(wv), 2)
    // 放大镜写的还是网站记的 90%
    await expect(web(page).getByTestId('web-zoom')).toHaveAttribute('aria-label', '缩放：90%')
    // 不存盘：网站记的还是 90%
    const saved = JSON.parse(readFileSync(join(userData, 'web', 'site-zoom.json'), 'utf8')) as { side: Record<string, number> }
    expect(saved.side['127.0.0.1']).toBeCloseTo(0.9, 3)

    // 开着适合宽度时按 ⌘+：它让位，网站的比例 90% → 100%，网页回到 100%
    await focusPage(page)
    await menu(run, '放大')
    await expect.poll(() => pageZoom(run, wv)).toBe(1)
    await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'false')
    await menu(run, '缩小')
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(0.9, 3)
    // 再开适合宽度，关软件
    await fitBtn(page).click()
    await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await run.close()
  }

  // 重开软件：网站的 90% 还在，适合宽度没开（只管那一次的标签）
  run = await launch(files, { CN_USER_DATA: userData })
  try {
    const { page } = run
    await openRight(page, siteA('/wide'))
    const wv = rightView(page)
    await expect.poll(() => pageZoom(run, wv)).toBeCloseTo(0.9, 3)
    await expect(fitBtn(page)).toHaveAttribute('aria-pressed', 'false')
    await expect(web(page).getByTestId('web-zoom')).toHaveAttribute('aria-label', '缩放：90%')
  } finally {
    await run.close()
    rmRoot(root)
  }
})
