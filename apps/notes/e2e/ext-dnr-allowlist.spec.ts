/**
 * AdBlock 的允许名单（task-16jb3）：照用户的路导入 AdBlock → 网页栏右键 AdBlock › 设置 →「自定义」里「不在某个网页或网域拦广告」加 news.example.org。
 * 加之前那个网站的广告（网页里的、网页里 iframe 里的）被拦；加了以后都放行，别的网站照样拦；重开软件（同一个库、同一个设置目录）还放行。
 * AdBlock 加的是一条 allowAllRequests：以前只放行网页本身，网页里的广告照样被拦（0.5.18 起）。
 * 网页分区的 http / https 全由主进程里的假网页回答，不对外连；软件自带的拦广告给一份空规则，只看 AdBlock。
 *
 * 跑法：CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures/all npx playwright test e2e/ext-dnr-allowlist.spec.ts（没有就跳过：真包只在本机）
 */
import { expect, type ElectronApplication, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, rmRoot, webMore } from './app'

const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const ADBLOCK = 'gighmmpiobklfepjocnamgkkbiglidom'
test.skip(!FIX || !existsSync(FIX) || !readdirSync(FIX).some((d) => d.startsWith(ADBLOCK + '-')), '没有 CN_EXT_FIXTURES（AdBlock 真包）：跳过')
test.setTimeout(10 * 60_000)

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const bar = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })
const guest = <T>(page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
// AdBlock 默认规则会拦的广告脚本：网页里一个，iframe（别的网站）里一个
const AD = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'
const AD_IN_FRAME = AD + '?in=frame'
const pageOf = (title: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body><h1>${title}</h1><script src="${AD}"></script><iframe src="https://widget.example.com/"></iframe></body>`

/** 主进程里的假网站：记下到了哪些网址（被拦的到不了） */
async function fake(app: ElectronApplication) {
  await app.evaluate(({ session }, [a, b]) => {
    const g = globalThis as unknown as { __hits: string[] }
    g.__hits = []
    const ses = session.fromPartition('persist:web')
    const reply = (req: Request) => {
      g.__hits.push(req.url)
      const u = new URL(req.url)
      const html = (s: string) => new Response(s, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      if (u.pathname === '/' && u.host === 'news.example.org') return html(a!)
      if (u.pathname === '/' && u.host === 'blog.example.net') return html(b!)
      if (u.pathname === '/' && u.host === 'widget.example.com') return html(`<!doctype html><title>小部件</title><script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?in=frame"></script>`)
      return new Response('', { status: 200 })
    }
    ses.protocol.handle('https', reply)
    ses.protocol.handle('http', reply)
  }, [pageOf('冰岛旅行日报'), pageOf('黑沙滩博客')])
}

/** 开一个网站，等网页和 iframe 都载完，交回网页里、iframe 里的广告脚本到没到假网站 */
async function ads(app: ElectronApplication, page: Page, url: string) {
  await app.evaluate(() => ((globalThis as unknown as { __hits: string[] }).__hits = []))
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(url)
  await addr.press('Enter')
  await expect.poll(() => guest<string>(page, 'document.readyState + "|" + location.href + "|" + document.querySelector("iframe")?.contentWindow?.length'), { timeout: 60_000 }).toBe(`complete|${url}|0`)
  await page.waitForTimeout(1500)
  const hits = (await app.evaluate(() => (globalThis as unknown as { __hits: string[] }).__hits)) as string[]
  expect(hits).toContain('https://widget.example.com/')
  return { 网页里: hits.includes(AD), iframe里: hits.includes(AD_IN_FRAME) }
}

/** 网页栏右键 AdBlock › 设置，切到「自定义」 */
async function openCustomize(page: Page) {
  // 地址栏那一排照 Chrome 以后（task-xk3cn），右栏 380 宽时 Chrome 插件收在拼图里：露着就右键那一颗，没露着就在拼图里右键那一行
  const btn = bar(page).getByRole('button', { name: /AdBlock/ })
  if (await btn.count()) await btn.click({ button: 'right' })
  else {
    await bar(page).getByRole('button', { name: '插件', exact: true }).click()
    await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: /AdBlock/ }).click({ button: 'right' })
  }
  await page.getByRole('dialog', { name: '插件' }).last().getByRole('menuitem', { name: '设置' }).click()
  const sel = 'webview[src*="/options.html"]'
  await expect(page.locator(sel)).toHaveCount(1, { timeout: 15_000 })
  const inOpt = <T>(code: string) => page.evaluate(([s, c]) => (document.querySelector(s!) as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c!), [sel, code]) as Promise<T>
  await expect.poll(() => inOpt<string>(`document.readyState`).catch(() => ''), { timeout: 30_000 }).toBe('complete')
  await expect.poll(() => inOpt<boolean>(`(() => { document.querySelector('a.tablink[href="#customize"]')?.click(); return location.hash === '#customize' })()`), { timeout: 30_000 }).toBe(true)
  await expect.poll(() => inOpt<boolean>(`!!document.getElementById('txtUnblock')`), { timeout: 30_000 }).toBe(true)
  return inOpt
}

/** 从 Chrome 导入：有勾选清单（0.5.20 以后的开发版）就全选再导入，没有就直接等导入完 */
async function importAll(page: Page) {
  const dlg = page.getByRole('dialog', { name: '从 Chrome 导入扩展程序' })
  const done = page.locator('.toast-cn', { hasText: '导入了' })
  await expect(dlg.or(done).first()).toBeVisible({ timeout: 120_000 })
  if (await dlg.isVisible()) {
    const all = dlg.getByRole('checkbox', { name: '全选' })
    if (!(await all.isChecked())) await all.click()
    await dlg.getByRole('button', { name: /^导入 \d+ 个$/ }).click()
  }
  await expect(done).toBeVisible({ timeout: 120_000 })
}

/** 回到第一个标签（设置页开在新标签里） */
async function backToFirstTab(page: Page) {
  const tabs = web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')
  if ((await tabs.count()) > 1) await tabs.first().click()
  await page.waitForTimeout(1000)
}

test('AdBlock 允许名单：加了的网站，网页里和 iframe 里的广告都放行，别的网站照样拦；重开软件还放行', async () => {
  const dir = readdirSync(FIX!).find((d) => d.startsWith(ADBLOCK + '-'))!
  const chrome = mkdtempSync(join(tmpdir(), 'cn-allow-chrome-'))
  mkdirSync(join(chrome, 'Default', 'Extensions', ADBLOCK), { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(chrome, 'Default', 'Preferences'), '{}')
  execFileSync('cp', ['-cR', join(FIX!, dir), join(chrome, 'Default', 'Extensions', ADBLOCK, `${dir.slice(33)}_0`)])
  // 软件自带的拦广告：一份空规则，只看 AdBlock
  const lists = createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/plain' }).end('[Adblock Plus 2.0]\n'))
  await new Promise<void>((r) => lists.listen(0, '127.0.0.1', r))
  const env = { CN_CHROME_ROOT: chrome, CN_ADBLOCK_LISTS: `http://127.0.0.1:${(lists.address() as AddressInfo).port}/empty.txt` }
  const out: Record<string, unknown> = {}
  const first = await launch({ '随手.md': '# 随手\n' }, env)
  let second: Awaited<ReturnType<typeof launch>> | null = null
  try {
    let { app, page } = first
    await fake(app)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    await importAll(page)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(8000)
    out['加之前·日报'] = await ads(app, page, 'https://news.example.org/')

    const inOpt = await openCustomize(page)
    await inOpt(`(() => { const a = document.getElementById('divExcludeBlock').previousElementSibling; (a.matches('a') ? a : a.querySelector('a')).click(); return true })()`).catch(() => undefined)
    // 设置页的脚本连上后台以后才接输入：没接上就再输一次
    await expect
      .poll(
        () =>
          inOpt<boolean>(`(async () => { const i = document.getElementById('txtUnblock'); i.closest('.addControls').style.display = ''; i.focus(); $(i).val('news.example.org').trigger('input'); await new Promise((r) => setTimeout(r, 500)); return !document.getElementById('btnAddExcludeFilter').disabled })()`),
        { timeout: 60_000 },
      )
      .toBe(true)
    await inOpt(`document.getElementById('btnAddExcludeFilter').click(), true`)
    await expect.poll(() => inOpt<string>(`document.getElementById('txtFiltersAdvanced').value`), { timeout: 15_000 }).toContain('@@news.example.org$document')
    out['AdBlock 加的规则'] = await inOpt<string>(`chrome.declarativeNetRequest.getDynamicRules().then((r) => JSON.stringify(r))`)
    await backToFirstTab(page)
    out['加完·日报'] = await ads(app, page, 'https://news.example.org/')
    out['加完·博客'] = await ads(app, page, 'https://blog.example.net/')

    // 重开软件：同一个库、同一个设置目录、同一个假 Chrome
    await first.close({ keep: true })
    second = await launch({ '占位.md': '# 占位\n' }, { ...env, CN_VAULT: first.vault, CN_USER_DATA: first.userData })
    ;({ app, page } = second)
    await fake(app)
    await page.waitForTimeout(3000)
    if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await expect(web(page)).toBeVisible()
    await page.waitForTimeout(8000)
    out['重开后·日报'] = await ads(app, page, 'https://news.example.org/')
    out['重开后·博客'] = await ads(app, page, 'https://blog.example.net/')
  } finally {
    console.log('ALLOWLIST ' + JSON.stringify(out))
    if (second) await second.close()
    else await first.close()
    lists.close()
    rmRoot(dirname(first.vault))
    rmRoot(chrome)
  }
  const blocked = { 网页里: false, iframe里: false }
  const passed = { 网页里: true, iframe里: true }
  expect(out['加之前·日报']).toEqual(blocked)
  expect(String(out['AdBlock 加的规则'])).toContain('"urlFilter":"news.example.org"')
  expect(String(out['AdBlock 加的规则'])).toContain('"type":"allowAllRequests"')
  expect(out['加完·日报']).toEqual(passed)
  expect(out['加完·博客']).toEqual(blocked)
  expect(out['重开后·日报']).toEqual(passed)
  expect(out['重开后·博客']).toEqual(blocked)
})
