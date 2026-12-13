// 插件规范两条线合到一起以后（task-ubzwo）真走一遍翻译写进清单的两项：
// 翻译的清单里写了 contributes.menus（网页右键「翻译」）和 contributes.selection（选中工具栏「翻译」），软件照旧画在原来的位置和样子：
// 右键菜单里「翻译」紧挨着「问 AI」（AI 那一组）、只出一次，插件那一组里不再另出一个；选中工具栏上「翻译」排在「讲解」后面、只出一颗；
// 点右键菜单的「翻译」，译文小卡照旧出在选区下面；翻译插件关了，两处都不出，开回来又出。
// CN_SHOTS=<目录> 时另截选中工具栏（樱花浅、墨夜深，窗口 1440 × 900），CN_SHOTS_TAG 是 before / after（修前拿另一份编好的包：CN_E2E_MAIN）。
// 假 AI（CN_AI_FAKE=1：翻译回「译文：原文前 40 个字」），本机网页，不对外连。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail } from './app'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'

const TEXT = 'The ice is older than the valley it fills.'
let server: Server
let base: string

test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><html lang="en"><title>Glacier walks</title><body style="font:17px/1.7 Georgia,serif;padding:24px 28px">
      <h1>Glacier walks</h1><p id="p1">${TEXT}</p><p>Walk with a guide and stay on the marked route.</p></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = <T = unknown,>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>

async function openWeb(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}

/** 在 #p1 里真拖选「from … to」，等选中工具栏出来 */
async function selectWords(page: Page, from: string, to: string) {
  const w = (await web(page).locator('webview.on').boundingBox())!
  const pts = await guest<number[]>(
    page,
    `(() => {
      const t = document.getElementById('p1').firstChild
      const s = t.data.indexOf(${JSON.stringify(from)}), e = t.data.indexOf(${JSON.stringify(to)}, s) + ${to.length}
      const r = document.createRange(); r.setStart(t, s); r.setEnd(t, e)
      const rs = r.getClientRects(), f = rs[0], l = rs[rs.length - 1]
      return [f.left + 1, f.top + f.height / 2, l.right - 1, l.top + l.height / 2]
    })()`,
  )
  await page.mouse.move(w.x + pts[0]!, w.y + pts[1]!)
  await page.mouse.down()
  await page.mouse.move(w.x + pts[2]!, w.y + pts[3]!, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => guest<boolean>(page, `getSelection().toString().trim().startsWith(${JSON.stringify(from)})`)).toBe(true)
  await expect.poll(() => guest(page, `document.getElementById('cn-clip-host')?.style.display`)).toBe('block')
}

/** 选中工具栏条上那几颗的名字 */
const barLabels = (page: Page) => guest<string[]>(page, `[...document.getElementById('cn-clip-host').shadowRoot.querySelectorAll('.bar > button')].map((b) => (b.getAttribute('aria-label') || b.textContent).trim())`)

/** 在选中的字上右键，读菜单 */
async function selMenu(r: Awaited<ReturnType<typeof launch>>) {
  // 上一个没点的菜单还记着：先清掉，读到的才是这一次弹的
  await armMenus(r)
  const w = (await web(r.page).locator('webview.on').boundingBox())!
  const p = await guest<{ x: number; y: number }>(r.page, `(() => { const b = getSelection().getRangeAt(0).getBoundingClientRect(); return { x: b.x + 20, y: b.y + b.height / 2 } })()`)
  await r.page.mouse.click(w.x + p.x, w.y + p.y, { button: 'right' })
  return menuLabels(await openedMenu(r))
}

test('翻译写进清单的右键「翻译」、选中工具栏「翻译」照旧在原来的位置、只出一次，点了出译文小卡；插件关了两处都不出', async () => {
  test.setTimeout(120_000)
  const r = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1' })
  const { page } = r
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openWeb(page, base)

    // 选中工具栏：「翻译」紧跟「讲解」，只一颗
    await selectWords(page, 'The', 'valley')
    // 插件表（清单那一份）是软件开起来以后从主进程推过来的：到了小条重画
    await expect.poll(() => barLabels(page).then((b) => b.filter((l) => l.startsWith('翻译')).length)).toBe(1)
    const bar = await barLabels(page)
    expect(bar.findIndex((l) => l.startsWith('翻译'))).toBe(bar.findIndex((l) => l.startsWith('讲解')) + 1)

    // 右键：「翻译」紧挨着「问 AI」，只一个（插件那一组里不另出）
    const m = await selMenu(r)
    expect(m.filter((l) => l === '翻译')).toHaveLength(1)
    expect(m.indexOf('问 AI')).toBe(m.indexOf('翻译') + 1)
    await pickMenu(r, '翻译')
    await expect.poll(() => guest(page, `document.getElementById('cn-tr-card')?.shadowRoot?.querySelector('[data-tr]')?.textContent ?? ''`), { timeout: 20_000 }).toMatch(/^译文：The ice is older than the valley/)
    await page.keyboard.press('Escape')

    // 翻译插件关了：两处都不出
    await page.evaluate(() => window.cnPlugins.setEnabled('translate', false))
    await guest(page, 'getSelection().removeAllRanges()')
    await page.waitForTimeout(300)
    await selectWords(page, 'The', 'valley')
    await expect.poll(() => barLabels(page).then((b) => b.some((l) => l.startsWith('翻译')))).toBe(false)
    expect(await selMenu(r)).not.toContain('翻译')

    // 开回来：又出
    await page.evaluate(() => window.cnPlugins.setEnabled('translate', true))
    await guest(page, 'getSelection().removeAllRanges()')
    await page.waitForTimeout(300)
    await selectWords(page, 'The', 'valley')
    await expect.poll(() => barLabels(page).then((b) => b.filter((l) => l.startsWith('翻译')).length)).toBe(1)
    expect((await selMenu(r)).filter((l) => l === '翻译')).toHaveLength(1)
  } finally {
    await r.close()
  }
})

// 交付页并排图（CN_SHOTS=<目录> 时才跑）：网页上选一段、选中工具栏那一块
for (const skin of ['sakura', 'ink'] as const)
  test(`截图 · 网页选中工具栏 · ${skin}`, async () => {
    const DIR = process.env.CN_SHOTS
    test.skip(!DIR, '只在 CN_SHOTS 给了时截图')
    test.setTimeout(120_000)
    const tag = process.env.CN_SHOTS_TAG ?? 'after'
    const tone = skin === 'sakura' ? 'light' : 'dark'
    const r = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1' }, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page } = r
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.addStyleTag({ content: '.cn-toast, .toasts { display: none !important }' })
      await openWeb(page, base)
      await selectWords(page, 'The', 'valley')
      await page.waitForTimeout(500)
      const w = (await web(page).boundingBox())!
      const rect = { x: Math.round(w.x), y: Math.round(w.y), width: Math.round(w.width), height: 300 }
      const b64 = await r.app.evaluate(async ({ BrowserWindow }, rc) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(rc)).toPNG().toString('base64'), rect)
      mkdirSync(join(DIR!, tag), { recursive: true })
      writeFileSync(join(DIR!, tag, `selbar-${tone}.png`), Buffer.from(b64, 'base64'))
    } finally {
      await r.close()
    }
  })
