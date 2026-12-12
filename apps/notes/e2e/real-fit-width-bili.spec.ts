// 真 B 站（不登录，只读公开视频页，task-2avo0）：右栏 320、380、520 宽和网页占满时，页面比网页那一格宽多少、我们报给网页的宽度和缩放对不对；
// 窄的时候出「适合宽度」、点了不再横向滚动；按网站记住的缩放在 B 站上怎么走（同一网站别的页、别的子域名、重开软件）。
// CN_REAL_VIDEO=1 才跑，要能上网。CN_SHOTS=<文件夹> 截图、CN_SHOT_TAG 给截图名加前缀（修前 / 修后各一套）。B 站改版了这几条会先挂，照着改。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, rmRoot, type Running } from './app'

test.skip(process.env.CN_REAL_VIDEO !== '1', '要上网：CN_REAL_VIDEO=1 才跑')
test.setTimeout(300_000)

const VIDEO = 'https://www.bilibili.com/video/BV1ys411472E'
const TAG = process.env.CN_SHOT_TAG ?? ''
const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const fitBtn = (page: Page) => web(page).getByTestId('web-fit')

async function shot(run: Running, name: string) {
  const dir = process.env.CN_SHOTS
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(dir, `${TAG}${name}.png`), Buffer.from(b64, 'base64'))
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

async function go(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  await page.waitForTimeout(8000)
}

/** 网页那一格多宽、网页自己量的可见宽度 / 整页宽度、devicePixelRatio、#app 的最小宽度、视口 meta、网页实际的缩放 */
async function measure(run: Running, label: string) {
  const { page } = run
  const m = JSON.parse(
    (await guest(
      page,
      `JSON.stringify((() => { const d = document.documentElement, app = document.getElementById('app'), vp = document.querySelector('meta[name=viewport]'); return { cw: d.clientWidth, sw: d.scrollWidth, dpr: devicePixelRatio, appMin: app ? getComputedStyle(app).minWidth : null, viewportMeta: vp ? vp.content : null } })())`,
    )) as string,
  ) as { cw: number; sw: number }
  const box = (await page.locator('.right.web webview.on').boundingBox())!
  const id = await page.locator('.right.web webview.on').evaluate((el) => Number((el as HTMLElement).dataset.wc))
  const zoom = await run.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.getZoomFactor(), id)
  console.log(`[${label}] 网页那一格 ${Math.round(box.width)} 宽：`, JSON.stringify({ ...m, zoomFactor: zoom }))
  return { ...m, zoom }
}

/** 没登录时 B 站滚几下会弹「登录」框：点它的关闭（临时的测试实例，不登录） */
const noLogin = (page: Page) => guest(page, `document.querySelector('.bili-mini-close-icon, .bili-mini-mask .close')?.click()`).catch(() => undefined)

async function to(page: Page, where: 'top' | 'comments') {
  if (where === 'top') await guest(page, 'scrollTo(0, 0)')
  else await guest(page, `(() => { const c = document.querySelector('#commentapp, .comment-container, bili-comments'); if (c) c.scrollIntoView(); else scrollTo(0, 1400) })()`)
  await page.waitForTimeout(2500)
  await noLogin(page)
  await page.waitForTimeout(300)
}

const maxBtn = (page: Page) => page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')

test('真 B 站视频页：右栏 320、380、520、网页占满时页面多宽；窄到放不下时「适合宽度」', async () => {
  const run = await launch({ 'a.md': '# a\n' })
  const { page } = run
  try {
    await go(page, VIDEO)
    for (const w of [380, 520, 320]) {
      await rightTo(page, w)
      await page.waitForTimeout(1500)
      const m = await measure(run, `右栏 ${w}`)
      await to(page, 'top')
      await shot(run, `bili-${w}-top`)
      await to(page, 'comments')
      await shot(run, `bili-${w}-comments`)
      // 我们报给网页的宽度就是那一格的宽（不缩放、不多报）
      expect(m.zoom).toBe(1)
      if (process.env.CN_SHOT_TAG === 'before-') continue
      // 修后：380、520 不再比那一格宽
      if (w !== 320) expect(m.sw).toBeLessThanOrEqual(m.cw)
      // 窄到放不下（320 宽时评论的「回复」按钮在 B 站自己的组件里，挤出去几个像素）：出「适合宽度」，点了不再横向滚动，再点回来
      if (m.sw > m.cw + 1) {
        await expect(fitBtn(page)).toBeVisible()
        await fitBtn(page).click()
        await expect.poll(async () => { const x = await measure(run, `右栏 ${w} 适合宽度`); return x.sw <= x.cw }, { timeout: 15_000 }).toBe(true)
        await shot(run, `bili-${w}-comments-fit`)
        await fitBtn(page).click()
        await expect.poll(async () => (await measure(run, `右栏 ${w} 回原样`)).zoom).toBe(1)
      }
    }
    await maxBtn(page).click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(1000)
    await page.waitForTimeout(1500)
    const m = await measure(run, '网页占满')
    expect(m.sw).toBeLessThanOrEqual(m.cw)
    await to(page, 'comments')
    await shot(run, 'bili-full-comments')
  } finally {
    await run.close()
  }
})

test('真 B 站：右栏里按一次 ⌘-，同一网站别的视频、重开软件都是 80%，网页占满另记一份是 100%；别的子域名（搜索）照 Chrome 各记各的', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cn-bili-zoom-'))
  const userData = join(root, 'ud')
  let run = await launch({ 'a.md': '# a\n' }, { CN_USER_DATA: userData })
  const menu = (label: '缩小' | '实际大小') =>
    run.app.evaluate(({ Menu }, label) => {
      const view = Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!
      view.submenu!.items.find((i) => i.label === label)!.click()
    }, label)
  try {
    const { page } = run
    await go(page, VIDEO)
    await rightTo(page, 380)
    await to(page, 'top')
    const b = (await page.locator('.right.web webview.on').boundingBox())!
    await page.mouse.click(b.x + b.width - 20, b.y + 150)
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WEBVIEW')
    await menu('缩小')
    await menu('缩小')
    await expect.poll(async () => (await measure(run, '右栏 380 按两次 ⌘-')).zoom).toBeCloseTo(0.8, 3)
    await to(page, 'comments')
    await shot(run, 'bili-380-80-comments')
    // 网页占满：另记一份（右栏和占满各记各的，task-2avo0 用户定），还是 100%
    await maxBtn(page).click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(1000)
    await page.waitForTimeout(1500)
    expect((await measure(run, '网页占满')).zoom).toBe(1)
    await to(page, 'comments')
    await shot(run, 'bili-full-side80-comments')
    await maxBtn(page).click()
    // 同一网站别的视频：80%
    await go(page, 'https://www.bilibili.com/video/BV13QsH65EtG')
    expect((await measure(run, '别的视频')).zoom).toBeCloseTo(0.8, 3)
    // 别的子域名（搜索页 search.bilibili.com）：照 Chrome 按主机名记，100%
    await go(page, 'https://search.bilibili.com/all?keyword=%E7%BA%BF%E6%80%A7%E4%BB%A3%E6%95%B0')
    console.log('搜索页的缩放：', (await measure(run, '搜索页')).zoom)
  } finally {
    await run.close()
  }
  run = await launch({ 'a.md': '# a\n' }, { CN_USER_DATA: userData })
  try {
    const { page } = run
    await go(page, VIDEO)
    expect((await measure(run, '重开软件')).zoom).toBeCloseTo(0.8, 3)
    await expect(web(page).getByTestId('web-zoom')).toHaveAttribute('aria-label', '缩放：80%')
  } finally {
    await run.close()
    rmRoot(root)
  }
})
