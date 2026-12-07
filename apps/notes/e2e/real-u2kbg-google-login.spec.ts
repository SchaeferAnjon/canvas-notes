/**
 * 真网：内置浏览器里的 Google 登录页认不认我们（task-u2kbg，修之前输完邮箱就拒「此浏览器或应用可能不安全」）。
 * 输一个不存在的测试邮箱（随机），过了浏览器检查 Google 会说「找不到此账号」；不用任何真账号、不输密码。
 * 两条路：直接打开登录页；从 Google 文档跳转过去（302，软件要停下跳转换 UA 重开）。
 * 不进回归套件（要上真网）：
 *   CN_REAL_WEB=1 [CN_SHOTS=<目录>] npx playwright test e2e/real-u2kbg-google-login.spec.ts
 */
import { expect, type Page, test } from '@playwright/test'
import { join } from 'node:path'
import { launch, rail, type Running } from './app'
import { tempHome } from './net'

test.skip(!process.env.CN_REAL_WEB, '真网页才跑：CN_REAL_WEB=1')
// 网站不把它当自动化（真用户的软件没有这个开关的问题）
process.env.CN_E2E_ARGS = '--disable-blink-features=AutomationControlled'

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('webview') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const shot = (run: Running, name: string) => (process.env.CN_SHOTS ? run.page.screenshot({ path: join(process.env.CN_SHOTS, `${name}.png`) }) : Promise.resolve())

/** 地址栏打开，网页占满（登录页在窄栏里挤到一边） */
async function open(run: Running, url: string) {
  const addr = web(run.page).getByRole('textbox', { name: '网址' })
  if (!(await addr.isVisible())) await rail(run.page).getByRole('button', { name: '网页' }).click()
  await addr.fill(url)
  await addr.press('Enter')
  await expect(web(run.page).locator('webview')).toBeVisible()
  const max = run.page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
  if ((await max.getAttribute('aria-label'))?.startsWith('占满')) await max.click()
}

/** 网页里真点一个地方（原生鼠标事件发给网页） */
async function clickAt(run: Running, r: { x: number; y: number }) {
  await run.app.evaluate(({ webContents }, r) => {
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
    wc.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y })
    wc.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 })
  }, r)
}

/** 在邮箱框里真点、真打字，再真点「下一步」（原生鼠标、键盘事件发给网页） */
async function typeEmail(run: Running, email: string) {
  await expect.poll(() => guest(run.page, `!!document.querySelector('#identifierId')`).catch(() => false), { timeout: 30_000 }).toBe(true)
  await run.page.waitForTimeout(1500)
  const r = (await guest(run.page, `(() => { const b = document.querySelector('#identifierId').getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } })()`)) as { x: number; y: number }
  await run.app.evaluate(async ({ webContents }, { r, email }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
    const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
    wc.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y })
    wc.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 })
    await wait(300)
    for (const ch of email) {
      wc.sendInputEvent({ type: 'keyDown', keyCode: ch })
      wc.sendInputEvent({ type: 'char', keyCode: ch })
      wc.sendInputEvent({ type: 'keyUp', keyCode: ch })
      await wait(35)
    }
  }, { r, email })
  expect(await guest(run.page, `document.querySelector('#identifierId').value`)).toBe(email)
  await run.page.waitForTimeout(500)
  const next = (await guest(
    run.page,
    `(() => { const b = [...document.querySelectorAll('button')].find((x) => /^(下一步|Next)$/.test(x.innerText.trim())).getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } })()`,
  )) as { x: number; y: number }
  await clickAt(run, next)
}

/** 输完邮箱以后：过了浏览器检查（「找不到此账号」或到了输密码那一页），不是「此浏览器或应用可能不安全」 */
async function passed(run: Running) {
  await expect
    .poll(async () => String(await guest(run.page, `location.pathname + ' ' + document.body.innerText`).catch(() => '')), { timeout: 20_000 })
    .toMatch(/找不到此账号|Couldn.t find your Google Account|输入您的密码|Enter your password|\/rejected/)
  const now = String(await guest(run.page, `location.pathname + ' ' + document.body.innerText`))
  expect(now).not.toContain('/rejected')
  expect(now).not.toContain('此浏览器或应用可能不安全')
}

const probeEmail = () => `canvas.notes.probe.${Math.random().toString(36).slice(2, 8)}@gmail.com`

test('真网 Google 登录页：直接打开，输不存在的邮箱，到「找不到此账号」', async () => {
  test.setTimeout(120_000)
  const run = await launch({ 'a.md': 'a\n' }, tempHome())
  try {
    await open(run, 'https://accounts.google.com/signin/v2/identifier?hl=zh-CN')
    // 登录页上网页里读到的 UA 如实说是 Electron（打包的软件里还带 CanvasNotes/版本）
    await expect.poll(() => guest(run.page, 'navigator.userAgent').catch(() => '')).toMatch(/ Chrome\/[\d.]+ Electron\/[\d.]+ Safari\/537\.36$/)
    await typeEmail(run, probeEmail())
    await shot(run, 'google-direct-1-typed')
    await passed(run)
    await run.page.waitForTimeout(1000)
    await shot(run, 'google-direct-2-after')
  } finally {
    await run.close()
  }
})

test('真网 Google 登录页：从 Google 文档跳转过去，输不存在的邮箱，到「找不到此账号」', async () => {
  test.setTimeout(120_000)
  const run = await launch({ 'a.md': 'a\n' }, tempHome())
  try {
    await open(run, 'https://docs.google.com/document/u/0/?hl=zh-CN')
    await expect.poll(() => guest(run.page, 'location.hostname').catch(() => ''), { timeout: 30_000 }).toBe('accounts.google.com')
    await expect.poll(() => guest(run.page, 'navigator.userAgent').catch(() => '')).toMatch(/ Chrome\/[\d.]+ Electron\/[\d.]+ Safari\/537\.36$/)
    await typeEmail(run, probeEmail())
    await passed(run)
    await run.page.waitForTimeout(1000)
    await shot(run, 'google-docs-after')
  } finally {
    await run.close()
  }
})
