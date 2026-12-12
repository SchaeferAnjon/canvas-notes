import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, webMore, rmRoot } from './app'
import { pickImport } from './fake-chrome-data'

/**
 * 从 Chrome 导入的沉浸式翻译（真包）在右栏网页里真能用：小窗能翻当前网页、第一次点翻译它会先弹自己的新手提示（Chrome 里一样）、
 * 小窗里改的设置重开软件还在、它自己开的侧边栏开在网页右边。
 * 真包只在本机：CN_EXT_FIXTURES 指到放插件包的文件夹（里面有 immersive-translate-1.35.4/），没有就跳过。
 * 真翻译要联网（不登录就能用的微软翻译）：CN_EXT_REAL_NET=1 时才跑整页双语和划词翻译那两段；平时只测到「开始翻译」那一步（弹出它的新手提示）。
 * 网页是本机假的英文文章（虚构内容）。
 */
const FIX = process.env.CN_EXT_FIXTURES
const PKG = FIX ? join(FIX, 'immersive-translate-1.35.4') : ''
const ID = 'bpoadfkcbjbfhfodiogcnhhhpibjhbnh'
const REAL = process.env.CN_EXT_REAL_NET === '1'

let server: Server
let base: string
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>The Quiet Lighthouse</title></head><body style="font:17px Georgia,serif;max-width:640px;margin:24px auto">
      <h1>The Quiet Lighthouse on Gull Point</h1>
      <p>For nearly a century, the lighthouse on Gull Point guided fishing boats through the narrow channel between the cliffs. Its keeper kept a careful log of every storm.</p>
      <p>In the winter of 1931, a fierce gale knocked out the main lamp for three nights, and the keeper turned the beam by hand until new glass arrived.</p>
      <h2>A Village That Grew Around the Light</h2>
      <p>The small village below the cliffs grew into a busy harbor town, and the lighthouse became the symbol painted on every sign.</p></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

/** 插件页面里的 chrome（只写用到的几样） */
interface ExtChrome {
  windows: { getCurrent(): Promise<{ id: number }> }
  runtime: { sendMessage(m: unknown): Promise<unknown>; getContexts(f: unknown): Promise<unknown[]> }
}

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = (page: Page, code: string): Promise<unknown> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const translated = (page: Page) => guest(page, `document.querySelectorAll('.immersive-translate-target-wrapper').length`) as Promise<number>
/** 网页上沉浸式翻译自己画的东西（都在 shadow DOM 里）的字 */
const overlayText = (page: Page) => guest(page, `[...document.querySelectorAll('*')].filter((e) => e.shadowRoot).map((e) => e.shadowRoot.textContent).join(' ')`) as Promise<string>

/** 一个假 Chrome 用户，只装了沉浸式翻译（照 Chrome 的目录：Extensions/<id>/<版本>_0/） */
function fakeChrome(): string {
  const root = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  mkdirSync(join(root, 'Default', 'Extensions', ID), { recursive: true })
  writeFileSync(join(root, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(root, 'Default', 'Preferences'), JSON.stringify({ extensions: { settings: {} } }))
  cpSync(PKG, join(root, 'Default', 'Extensions', ID, '1.35.4_0'), { recursive: true })
  return root
}

async function openPopup(app: ElectronApplication, page: Page): Promise<Page> {
  const popP = app.waitForEvent('window')
  // 那一排前面是我们自己的彩色插件（task-m73jf）；380 宽时 Chrome 插件收在拼图里（task-xk3cn 做法 1），露着就点它、收着就从拼图里点
  const bar = web(page).getByRole('toolbar', { name: '插件按钮' })
  const it = bar.getByRole('button', { name: /^沉浸式翻译/ })
  if (await it.count()) await it.click()
  else {
    await bar.getByRole('button', { name: '插件', exact: true }).click()
    await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: /^沉浸式翻译/ }).click()
  }
  const pop = await popP
  await pop.locator('#translate-button').waitFor({ timeout: 20_000 })
  return pop
}

async function openWebPanel(page: Page) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
  await expect(web(page)).toBeVisible()
}

test('沉浸式翻译：从 Chrome 导入能用；小窗能翻当前网页；改的设置重开还在；它开的侧边栏在网页右边', async () => {
  test.skip(!FIX || !existsSync(PKG), '没有 CN_EXT_FIXTURES（沉浸式翻译真包只在本机），跳过')
  test.setTimeout(240_000)
  const chromeDir = fakeChrome()
  const userData = mkdtempSync(join(tmpdir(), 'cn-ud-'))
  let run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chromeDir, CN_USER_DATA: userData })
  try {
    let { page, app } = run
    await openWebPanel(page)
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(base + '/lighthouse')
    await addr.press('Enter')
    await expect.poll(() => guest(page, 'document.readyState')).toBe('complete')
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    const pick = page.getByRole('menu', { name: '选 Chrome 用户' })
    if (await pick.isVisible().catch(() => false)) await pick.getByRole('menuitem', { name: /工作/ }).click()
    await pickImport(page)
    const item = panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: /沉浸式翻译/ })
    // 它要的接口都有了（以前标「多半用不了：缺按规则拦网络请求、拦截规则的统计、后台隐藏页面、侧边栏」）
    await expect(item.getByTestId('verdict')).toHaveText('能用')
    // 新装的插件按钮默认就在网页栏那排，不用再固定
    await page.keyboard.press('Escape')
    // 从 Chrome 导入的插件第一次起来收到的是 onInstalled 的 chrome_update，不是 install（task-hvl0d）：
    // 用户在 Chrome 里已经看过新手教程，这里不再开那一页。等它的后台问过一次（lifecycle.json 记下它）再看：没开新标签，还在原来的网页
    await expect.poll(() => { try { return readFileSync(join(userData, 'web', 'ext-api', 'lifecycle.json'), 'utf8') } catch { return '' } }, { timeout: 20_000 }).toContain(ID)
    await page.waitForTimeout(3000)
    await expect(web(page).locator('[role=tab][data-tip*="immersivetranslate.com"]')).toHaveCount(0)
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/lighthouse')

    // 小窗认得当前网页（以前写「暂无权限翻译当前页面」、翻译按钮是灰的）
    let pop = await openPopup(app, page)
    await expect(pop.locator('#translate-button')).toBeEnabled({ timeout: 20_000 })
    await expect(pop.locator('body')).not.toContainText('暂无权限')
    await pop.locator('#translate-button').click()
    // 第一次点：它先在网页上弹自己的新手提示（领 Token、悬浮球），Chrome 里也一样
    await expect.poll(() => overlayText(page), { timeout: 20_000 }).toMatch(/悬浮球|Token/)

    if (REAL) {
      // 关掉新手提示（点它右上角的 ×），它接着把整页翻完：每段下面一段中文
      const box = (await page.locator('.right.web webview.on').boundingBox())!
      for (let k = 0; k < 3 && (await translated(page)) < 4; k++) {
        const x = (await guest(page, `(() => { for (const h of document.querySelectorAll('*')) { if (!h.shadowRoot) continue; for (const el of h.shadowRoot.querySelectorAll('[class*=close]')) { const r = el.getBoundingClientRect(); if (r.width > 4 && r.width < 80) return { x: r.left + r.width / 2, y: r.top + r.height / 2 } } } return null })()`)) as { x: number; y: number } | null
        if (x) await page.mouse.click(box.x + x.x, box.y + x.y)
        await page.waitForTimeout(1500)
      }
      await expect.poll(() => translated(page), { timeout: 40_000 }).toBeGreaterThanOrEqual(4)
      expect(String(await guest(page, 'document.body.innerText'))).toMatch(/灯塔/)
      // 划词：拖选第一段，点它旁边的小图标，出译文
      const p = (await guest(page, `(() => { const r = document.querySelector('p').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width } })()`)) as { x: number; y: number; w: number }
      await page.mouse.move(box.x + p.x + 2, box.y + p.y + 6)
      await page.mouse.down()
      await page.mouse.move(box.x + p.x + p.w * 0.6, box.y + p.y + 26, { steps: 10 })
      await page.mouse.up()
      await expect
        .poll(() => guest(page, `(() => { const h = document.getElementById('immersive-translate-selection-translation-button'); const el = h && h.shadowRoot && h.shadowRoot.querySelector('button, .imt-selection-translation-button'); if (!el) return null; const r = el.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })()`), { timeout: 10_000 })
        .not.toBeNull()
      const at = (await guest(page, `(() => { const el = document.getElementById('immersive-translate-selection-translation-button').shadowRoot.querySelector('button, .imt-selection-translation-button'); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)) as { x: number; y: number }
      await page.mouse.click(box.x + at.x, box.y + at.y)
      await expect.poll(() => overlayText(page), { timeout: 30_000 }).toMatch(/世纪/)
    }

    // 小窗里改一项设置（简洁模式），关了再开还在
    if (!pop.isClosed()) await pop.close()
    pop = await openPopup(app, page)
    await pop.getByRole('switch').first().click()
    await pop.getByRole('button', { name: '开启简洁模式' }).click()
    await expect(pop.getByRole('switch').first()).toBeChecked()
    if (!pop.isClosed()) await pop.close()

    // 重开软件：设置还在
    await run.close()
    run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chromeDir, CN_USER_DATA: userData })
    ;({ page, app } = run)
    await openWebPanel(page)
    await expect.poll(() => guest(page, 'location.href').catch(() => ''), { timeout: 20_000 }).toContain('/lighthouse')
    pop = await openPopup(app, page)
    await expect(pop.getByRole('switch').first()).toBeChecked()

    // 侧边栏：它自己的那条路（小窗请后台 toggleSidePanel，后台调 chrome.sidePanel.setOptions / open）
    expect(await pop.evaluate(async () => {
      const c = (globalThis as unknown as { chrome: ExtChrome }).chrome
      const w = await c.windows.getCurrent()
      return c.runtime.sendMessage({ to: 'background:main', from: 'popup:main', payload: { method: 'toggleSidePanel', data: { open: true, source: 'popup_ad_banner', windowId: w.id } } })
    })).toEqual({ ok: true, data: true })
    const side = page.getByRole('region', { name: '侧边栏' })
    await expect(side).toBeVisible()
    await expect(side).toContainText('沉浸式翻译')
    await expect.poll(() => side.locator('webview').getAttribute('src')).toContain(`chrome-extension://${ID}/side-panel.html`)
    // 它问「侧边栏开着没有」（runtime.getContexts）答得上
    await expect
      .poll(() => pop.evaluate(async () => (await (globalThis as unknown as { chrome: ExtChrome }).chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length).catch(() => -1), { timeout: 10_000 })
      .toBe(1)
    await side.getByRole('button', { name: '关闭侧边栏' }).click()
    await expect(side).toHaveCount(0)
  } finally {
    await run.close()
    rmSync(chromeDir, { recursive: true, force: true })
    rmRoot(userData)
  }
})
