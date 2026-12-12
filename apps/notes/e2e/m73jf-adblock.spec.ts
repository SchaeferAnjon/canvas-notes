// 拦广告插件（task-m73jf，设计页「网页栏自己的插件」#s-ab）：照用户的路径真点一遍。
// 规则从本机假服务器取（CN_ADBLOCK_BASE：EasyList、EasyPrivacy、EasyList China、Fanboy Annoyances 各一份编的，另有一份自己订阅的），不对外连。
// - 图标角标写这一页拦了几条（广告 2 + 跟踪 1）；小窗分广告、跟踪、隐藏的元素；统计今天、近 7 天、这个网站；
// - 隐藏页面上的元素…：在网页上指着一块点一下，那一块藏起来、存成一条自定义规则；报告这个网页的问题…（测试里只记下来）；
// - 在这个网站暂停：重新载入、广告出来、角标「‖」、底下「已暂停拦截 · 127.0.0.1 · 撤销」，撤销拦回来；
// - 设置整页六页各打开一次、各改一项：常规（立即更新、角标开关、暂停后不重新载入）、规则列表（开 EasyList China、Fanboy，添加订阅、移除）、
//   自定义规则（打一条、导入、导出）、例外网站（添加、移除）、统计、关于（重置、撤销）；页头「启用」关了不拦；
// - 重开软件：设置、统计还在，存着的规则直接用、开软件不去取。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, rmRoot, type Running } from './app'

let server: Server
let base = ''
/** 每份规则被取了几次 */
const got: Record<string, number> = {}
test.beforeAll(async () => {
  const LISTS: Record<string, string> = {
    '/lists/easylist.txt': '[Adblock Plus 2.0]\n! Title: 编的 EasyList\n/adframe/*$script\n##.ad-banner\n127.0.0.1##.site-ad\n',
    '/lists/easyprivacy.txt': '[Adblock Plus 2.0]\n! Title: 编的 EasyPrivacy\n/track/pixel.gif\n',
    '/lists/easylistchina.txt': '[Adblock Plus 2.0]\n! Title: 编的 EasyList China\n/cn-ad/*\n',
    '/lists/fanboy-annoyance.txt': '[Adblock Plus 2.0]\n! Title: 编的 Fanboy\n##.cookie-bar\n',
    '/lists/resources.json': '[]',
    '/sub/my.txt': '[Adblock Plus 2.0]\n! Title: 自己订阅的\n##.sub-hide\n',
  }
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    if (u.pathname in LISTS) {
      got[u.pathname] = (got[u.pathname] ?? 0) + 1
      return res.writeHead(200, { 'content-type': 'text/plain' }).end(LISTS[u.pathname])
    }
    if (u.pathname.startsWith('/adframe/') || u.pathname.startsWith('/cn-ad/')) return res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.__ad = (window.__ad || 0) + 1')
    if (u.pathname === '/track/pixel.gif') return res.writeHead(200, { 'content-type': 'image/gif' }).end(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'))
    // 量「露没露出来」的网页：订阅那一块（框选隐藏它）；对照两块引擎本来就藏的：只对这个网站的规则（127.0.0.1##.site-ad）、
    // 所有网站通用的（##.ad-banner）。从一开始每一帧画之前、DOM 一变、载完都看一次
    if (u.pathname === '/flash')
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><title>Flash</title><body style="margin:0;font:16px sans-serif">
      <div class="ad-banner" id="ad" style="height:60px;background:#fc0">Ad</div>
      <div class="site-ad" id="site" style="height:40px;background:#f9c">Site ad</div>
      <div id="newsletter" style="height:80px;background:#9cf">Subscribe to the newsletter</div>
      <p>Body text.</p>
      <script>
        window.__shown = { newsletter: 0, site: 0, ad: 0 }; window.__looks = 0
        const vis = (el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0
        const look = () => { window.__looks++; for (const id of ['newsletter', 'site', 'ad']) if (vis(document.getElementById(id))) window.__shown[id]++ }
        const t0 = performance.now()
        ;(function f() { look(); if (performance.now() - t0 < 2500) requestAnimationFrame(f) })()
        new MutationObserver(look).observe(document.documentElement, { subtree: true, childList: true, attributes: true })
        addEventListener('DOMContentLoaded', look); addEventListener('load', look)
      </script></body></html>`)
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><title>Backpropagation, one step at a time</title>
      <body style="font:16px/1.6 Georgia,serif;padding:22px 26px;max-width:720px;margin:0">
      <div class="ad-banner" id="ad" style="height:60px;background:#fc0">Ad</div>
      <div class="cookie-bar" style="height:30px;background:#ddd">We use cookies</div>
      <div id="newsletter" onclick="window.__clicked = (window.__clicked || 0) + 1" style="height:80px;background:#9cf;margin:8px 0">Subscribe to the newsletter</div>
      <div class="sub-hide" style="height:20px;background:#fcc">sub</div>
      <div class="promo" style="height:20px;background:#cfc">promo</div>
      <h1>Backpropagation, one step at a time</h1><p>Backpropagation is the chain rule applied over and over, from the loss back to every weight.</p>
      <img src="/track/pixel.gif" width="1" height="1"><script src="/adframe/a.js"></script><script src="/adframe/b.js"></script><script src="/cn-ad/c.js"></script></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const icon = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="adblock"]')
const badge = (page: Page) => icon(page).getByTestId('badge-adblock')
/**
 * 点拦广告那一颗：右栏默认 380 宽时那一排露着剪藏、视频、翻译，拦广告收在拼图里（task-0cdg7 拆成六颗以后照现有规矩），从拼图里点（同一个 runOwnAction）
 */
async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) return icon(page).click()
  await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '拦广告', exact: true }).click()
}
const pop = (page: Page) => web(page).getByRole('dialog', { name: '拦广告', exact: true })
const set = (page: Page) => page.getByRole('dialog', { name: '拦广告', exact: true }).last()
const toast = (page: Page) => page.getByTestId('adblock-toast')
const setToast = (page: Page) => page.getByTestId('settings-toast')
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>
/** 网页上看得见的：广告脚本跑了几个、哪几块没藏起来 */
const seen = (page: Page) =>
  guest<string>(page, `(window.__ad || 0) + '|' + ['ad', 'cookie-bar', 'newsletter', 'sub-hide', 'promo'].filter((k) => { const e = document.getElementById(k) || document.querySelector('.' + k); return e && getComputedStyle(e).display !== 'none' }).join(',')`)
const screen = (run: Running) => run.app.evaluate(() => (globalThis as unknown as { cnScreen: string[] }).cnScreen.join('\n'))

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}
const reload = async (page: Page) => {
  await guest(page, 'window.__mark = 1')
  await web(page).getByRole('button', { name: '重新载入' }).click()
  await expect.poll(() => guest(page, 'document.readyState + "|" + (window.__mark || 0)')).toBe('complete|0')
}
async function openSettings(page: Page, name: string) {
  const nav = set(page).getByRole('navigation')
  await nav.getByRole('button', { name, exact: true }).click()
  await expect(set(page).getByTestId('settings-head').locator('h2')).toHaveText(name)
}

test('拦广告：角标按网页数、小窗分广告跟踪隐藏的元素、框选隐藏、报告、暂停和撤销、设置整页六页各改一项、重开软件都还在', async () => {
  test.setTimeout(180_000)
  const env = { CN_ADBLOCK_BASE: `${base}/lists/` }
  let run = await launch({ 'a.md': '# a\n' }, env)
  let page = run.page
  const userData = run.userData
  const url = `${base}/`
  try {
    // 开软件不取规则；第一次去网站时取，这一页等规则取回来再放行
    await page.waitForTimeout(800)
    expect(got['/lists/easylist.txt'] ?? 0).toBe(0)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, url)
    expect(got['/lists/easylist.txt']).toBe(1)
    expect(got['/lists/easyprivacy.txt']).toBe(1)
    expect(got['/lists/easylistchina.txt'] ?? 0).toBe(0)
    // 两个广告脚本、一个跟踪像素拦下了；广告位藏起来；Fanboy 没开，Cookie 条还在；China 没开，那个脚本跑了
    await expect.poll(() => seen(page)).toBe('1|cookie-bar,newsletter,sub-hide,promo')
    await expect(badge(page)).toHaveText('3')
    await expect(badge(page)).toHaveAttribute('aria-label', '这一页已拦截 3 个')

    // 小窗：3 = 广告 2 + 跟踪 1，隐藏的元素 1；右上「已开启」；统计今天 3；底下规则和更新
    await clickIcon(page)
    await expect(pop(page).getByRole('status')).toHaveText('已开启')
    await expect(pop(page).locator('.ab-n')).toHaveText('3这一页已拦截')
    await expect(pop(page).locator('.ab-kinds')).toHaveText('广告 · 2跟踪 · 1隐藏的元素 · 1')
    await expect(pop(page).getByLabel('统计', { exact: true })).toHaveText('今天 3近 7 天 3这个网站 3')
    await expect(pop(page).locator('.ab-foot')).toHaveText('EasyList · EasyPrivacy · 今天更新')
    await expect(pop(page).locator('.ps-dest')).toHaveText('127.0.0.1 · 重新载入后生效')

    // 换一页（整页导航）：从 0 数起，又是 3
    await page.keyboard.press('Escape')
    await go(page, `${url}?p=2`)
    await expect(badge(page)).toHaveText('3')

    // 隐藏页面上的元素…：小窗收起，指着「订阅」那一块点一下，它藏起来；存成 127.0.0.1###newsletter
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '隐藏页面上的元素…' }).click()
    await expect(pop(page)).toHaveCount(0)
    const wv = (await web(page).locator('webview.on').boundingBox())!
    const r = JSON.parse((await guest<string>(page, `JSON.stringify(document.getElementById('newsletter').getBoundingClientRect())`))!)
    await page.waitForTimeout(300)
    await page.mouse.move(wv.x + r.x + 40, wv.y + r.y + 20)
    await page.mouse.move(wv.x + r.x + 60, wv.y + r.y + 30)
    await page.mouse.click(wv.x + r.x + 60, wv.y + r.y + 30)
    await expect(toast(page)).toContainText('已隐藏元素')
    await expect.poll(() => seen(page)).toBe('1|cookie-bar,sub-hide,promo')
    // 点下去没点进网页（没触发网页自己的点击）
    expect(await guest(page, 'String(window.__clicked || 0)')).toBe('0')
    await clickIcon(page)
    await expect(pop(page).locator('.ab-kinds')).toContainText('隐藏的元素 · 2')
    // 这一块当场用样式藏起来了；规则本身在单独的进程里合进引擎（一两秒），合好以后重新载入也藏着（下面暂停、撤销会重新载入）
    await page.evaluate(() => window.cnPlugins.call('adblock', 'apply'))

    // 报告这个网页的问题…：测试里不碰剪贴板、不打开，只记下来
    await pop(page).getByRole('button', { name: '报告这个网页的问题…' }).click()
    await expect(toast(page)).toContainText('已拷贝网址')
    await expect.poll(() => screen(run)).toContain(`拷贝 ${url}?p=2`)
    expect(await screen(run)).toContain('打开 https://github.com/easylist/easylist/issues/new/choose')

    // 在这个网站暂停：重新载入、广告都出来，角标「‖」，右上「在 127.0.0.1 已暂停」，底下能撤销
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '在这个网站暂停' }).click()
    await expect.poll(() => seen(page)).toBe('3|ad,cookie-bar,newsletter,sub-hide,promo')
    await expect(badge(page)).toHaveText('‖')
    await expect(pop(page).getByRole('status')).toHaveText('在 127.0.0.1 已暂停')
    await expect(pop(page).locator('.ab-n')).toHaveCount(0)
    await expect(toast(page)).toContainText('已暂停拦截 · 127.0.0.1')
    await toast(page).getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => seen(page)).toBe('1|cookie-bar,sub-hide,promo')
    await expect(badge(page)).toHaveText('3')
    // 点底下的提示算点了小窗外面，小窗收起了；再开是「在这个网站暂停」
    await clickIcon(page)
    await expect(pop(page).getByRole('button', { name: '在这个网站暂停' })).toBeVisible()

    // 小窗「统计 ›」：设置整页的统计页
    await pop(page).getByRole('button', { name: '统计' }).click()
    await expect(set(page).getByTestId('settings-head').locator('h2')).toHaveText('统计')
    await expect(set(page).locator('.ab-big')).toContainText('9近 7 天拦截')
    await expect(set(page).locator('.ab-bar')).toHaveCount(7)
    await expect(set(page).getByRole('group', { name: '拦得最多的网站' }).locator('[data-row="abTop"]')).toHaveText(['127.0.0.19'])

    // 常规：规则条数和今天更新；立即更新真去取；角标开关；暂停后不重新载入
    await openSettings(page, '常规')
    await expect(set(page).getByRole('group', { name: '规则' })).toContainText('EasyList · EasyPrivacy5 条规则 · 今天更新 · 每周更新一次')
    await set(page).getByRole('button', { name: '立即更新' }).click()
    await expect.poll(() => got['/lists/easylist.txt']).toBe(2)
    await set(page).getByRole('switch', { name: '图标上显示这一页拦截的数量' }).click()
    await expect(badge(page)).toHaveCount(0)
    await set(page).getByRole('combobox', { name: '暂停一个网站后' }).selectOption({ label: '不重新载入' })

    // 规则列表：开 EasyList China（马上去取）、Fanboy；添加订阅、再移除一次再加回来
    await openSettings(page, '规则列表')
    await set(page).getByRole('switch', { name: 'EasyList China' }).click()
    await expect.poll(() => got['/lists/easylistchina.txt']).toBe(1)
    await set(page).getByRole('switch', { name: 'Fanboy Annoyances' }).click()
    await expect.poll(() => got['/lists/fanboy-annoyance.txt']).toBe(1)
    await set(page).getByRole('button', { name: '添加订阅' }).click()
    await set(page).getByRole('textbox', { name: '规则列表的网址' }).fill('ftp://x')
    await set(page).getByRole('button', { name: '添加', exact: true }).click()
    await expect(setToast(page)).toContainText('网址需以 http:// 或 https:// 开头')
    await set(page).getByRole('textbox', { name: '规则列表的网址' }).fill(`${base}/sub/my.txt`)
    await set(page).getByRole('button', { name: '添加', exact: true }).click()
    await expect(setToast(page)).toContainText('已添加订阅 127.0.0.1')
    await expect(set(page).locator('[data-row="abSub"]')).toContainText('1 条规则 · 今天更新')
    expect(got['/sub/my.txt']).toBe(1)
    await set(page).getByRole('button', { name: '移除订阅 127.0.0.1' }).click()
    await expect(set(page).locator('[data-row="abSub"]')).toHaveCount(0)
    await setToast(page).getByRole('button', { name: '撤销' }).click()
    await expect(set(page).locator('[data-row="abSub"]')).toHaveCount(1)

    // 自定义规则：框选的那一条在里面；打一条新的（离开输入框就存）；导出（存储面板）；导入一个文件
    await openSettings(page, '自定义规则')
    const ta = set(page).getByRole('textbox', { name: '自定义规则' })
    await expect(ta).toHaveValue('127.0.0.1###newsletter\n')
    await ta.click()
    await page.keyboard.press('Meta+ArrowDown')
    await page.keyboard.type('127.0.0.1##.promo')
    await set(page).getByTestId('settings-head').click()
    await set(page).getByRole('button', { name: '导出…' }).click()
    await expect.poll(() => screen(run)).toContain('存储面板默认：')
    expect(await screen(run)).toContain('拦广告自定义规则.txt')
    const tmp = mkdtempSync(join(tmpdir(), 'cn-ab-import-'))
    writeFileSync(join(tmp, 'rules.txt'), '! 别人的规则\n127.0.0.1##.zzz\n127.0.0.1##.promo\n')
    await run.app.evaluate(({ dialog }, f) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as typeof dialog.showOpenDialog
    }, join(tmp, 'rules.txt'))
    await set(page).getByRole('button', { name: '导入…' }).click()
    await expect(setToast(page)).toContainText('已导入 1 条规则')
    await expect(ta).toHaveValue('127.0.0.1###newsletter\n127.0.0.1##.promo\n! 别人的规则\n127.0.0.1##.zzz\n')
    rmRoot(tmp)

    // 例外网站：直接添加一个、移除
    await openSettings(page, '例外网站')
    await set(page).getByRole('textbox', { name: '添加网站' }).fill('https://www.docs.example/a/b')
    await set(page).getByRole('textbox', { name: '添加网站' }).press('Enter')
    await expect(setToast(page)).toContainText('已添加例外网站 docs.example')
    await expect(set(page).locator('[data-row="abAllow"]')).toHaveText(['docs.example今天添加'])
    await set(page).getByRole('button', { name: '移除 docs.example' }).click()
    await expect(set(page).locator('[data-row="abAllow"]')).toHaveCount(0)

    // 关于：重置设置（规则都回默认），撤销回来
    await openSettings(page, '关于')
    await set(page).getByRole('button', { name: '重置', exact: true }).click()
    await expect(setToast(page)).toContainText('已重置设置')
    await setToast(page).getByRole('button', { name: '撤销' }).click()
    await openSettings(page, '自定义规则')
    await expect(ta).toHaveValue('127.0.0.1###newsletter\n127.0.0.1##.promo\n! 别人的规则\n127.0.0.1##.zzz\n')
    await page.keyboard.press('Escape')
    await expect(set(page)).toHaveCount(0)

    // 设置都生效：Fanboy 藏了 Cookie 条、订阅的藏了 sub-hide、自定义的藏了 promo、China 拦了那个脚本；角标关了不写数。
    // 改了规则以后引擎在单独的进程里重新合成（一两秒），等它合好再重新载入（apply 等到合好才回）
    await page.evaluate(() => window.cnPlugins.call('adblock', 'apply'))
    await reload(page)
    await expect.poll(() => seen(page)).toBe('0|')
    await expect(badge(page)).toHaveCount(0)
    // 暂停后不重新载入：点了暂停，这一页还是拦着的样子，重新载入才出来
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '在这个网站暂停' }).click()
    await expect(badge(page)).toHaveText('‖')
    await page.waitForTimeout(500)
    expect(await seen(page)).toBe('0|')
    await page.keyboard.press('Escape')
    await reload(page)
    await expect.poll(() => seen(page)).toBe('3|ad,cookie-bar,newsletter,sub-hide,promo')
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '在这个网站恢复' }).click()
    await page.keyboard.press('Escape')

    // 页头「启用」关了：不拦；开回来
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '拦广告 设置' }).click()
    await set(page).getByRole('switch', { name: '启用 拦广告' }).click()
    await page.keyboard.press('Escape')
    await expect(icon(page)).toHaveCount(0)
    await reload(page)
    await expect.poll(() => seen(page)).toBe('3|ad,cookie-bar,newsletter,sub-hide,promo')
    await page.keyboard.press('Meta+,')
    await page.getByRole('dialog', { name: '设置' }).getByRole('button', { name: '插件' }).click()
    await page.getByRole('region', { name: '拦广告' }).getByRole('switch', { name: '启用 拦广告' }).click()
    await page.keyboard.press('Escape')
    await expect(icon(page)).toHaveCount(1)
    await reload(page)
    await expect.poll(() => seen(page)).toBe('0|')

    // 重开软件：设置、统计都在；存着的规则直接用，开软件不去取
    const before = { ...got }
    await run.close({ keep: true })
    run = await launch({ 'a.md': '# a\n' }, { ...env, CN_USER_DATA: userData })
    page = run.page
    await page.waitForTimeout(800)
    expect(got).toEqual(before)
    // 右栏网页重开时还开着（上次就开着）
    if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, url)
    await expect.poll(() => seen(page)).toBe('0|')
    expect(got).toEqual(before)
    await expect(badge(page)).toHaveCount(0)
    await clickIcon(page)
    await expect(pop(page).locator('.ab-kinds')).toContainText('广告 · 3跟踪 · 1')
    await expect(pop(page).getByLabel('统计', { exact: true })).toHaveText('今天 25近 7 天 25这个网站 25') // 重开时右栏把上次那一页又载了一次，再加去的这一次
    await pop(page).getByRole('button', { name: '拦广告 设置' }).click()
    await openSettings(page, '规则列表')
    await expect(set(page).getByRole('switch', { name: 'Fanboy Annoyances' })).toHaveAttribute('aria-checked', 'true')
    await expect(set(page).locator('[data-row="abSub"]')).toHaveCount(1)
    await openSettings(page, '常规')
    await expect(set(page).getByRole('switch', { name: '图标上显示这一页拦截的数量' })).toHaveAttribute('aria-checked', 'false')
  } finally {
    await run.close()
    rmRoot(userData.replace(/\/user-data$/, ''))
  }
})

// 设置后台写（task-m73jf）：旧版 state.json 里的自定义规则第一次读时搬进单独的文件，核对后从 state.json 去掉；
// 改完设置马上退出软件，重开以后改动都在（退出时同步写掉还没落盘的）
test('自定义规则单独存、旧的搬过去；改完设置马上退出，重开后改动都在', async () => {
  const env = { CN_ADBLOCK_BASE: `${base}/lists/` }
  let run = await launch({ 'a.md': '# a\n' }, env, (vault) => {
    const ud = join(vault, '..', 'user-data', 'plugins')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'state.json'), JSON.stringify({ enabled: {}, settings: { adblock: { allow: ['docs.example'], custom: 'old.example##.banner\n' } } }))
  })
  const userData = run.userData
  const state = () => JSON.parse(readFileSync(join(userData, 'plugins', 'state.json'), 'utf8')) as { settings: { adblock: Record<string, unknown> } }
  const customFile = join(userData, 'plugins', 'adblock', 'custom.txt')
  try {
    let page = run.page
    // 搬：新文件里是旧的规则，state.json 里没有了，设置里照样看得到
    await expect.poll(() => (existsSync(customFile) ? readFileSync(customFile, 'utf8') : '')).toBe('old.example##.banner\n')
    await expect.poll(() => 'custom' in state().settings.adblock).toBe(false)
    expect(state().settings.adblock.allow).toEqual(['docs.example'])
    expect((await page.evaluate(() => window.cnPlugins.list())).find((p) => p.id === 'adblock')!.settings.custom).toBe('old.example##.banner\n')

    // 设置整页里真改：关掉角标、添加一个例外网站；再改自定义规则；改完马上退出（不等写盘）
    await page.keyboard.press('Meta+,')
    await page.getByRole('dialog', { name: '设置' }).getByRole('button', { name: '插件' }).click()
    await page.getByRole('region', { name: '拦广告' }).getByRole('button', { name: '拦广告 设置' }).click()
    await set(page).getByRole('switch', { name: '图标上显示这一页拦截的数量' }).click()
    await set(page).getByRole('navigation').getByRole('button', { name: '例外网站', exact: true }).click()
    await set(page).getByRole('textbox', { name: '添加网站' }).fill('bank.example')
    await set(page).getByRole('textbox', { name: '添加网站' }).press('Enter')
    await expect(set(page).locator('[data-row="abAllow"] .sa-lb')).toHaveText(['docs.example', 'bank.example'])
    await page.evaluate(() => window.cnPlugins.setSettings('adblock', { custom: 'old.example##.banner\nnew.example##.promo\n' }))
    await run.close({ keep: true })

    run = await launch({ 'a.md': '# a\n' }, { ...env, CN_USER_DATA: userData })
    page = run.page
    const s = (await page.evaluate(() => window.cnPlugins.list())).find((p) => p.id === 'adblock')!.settings
    expect(s.badge).toBe(false)
    expect(s.allow).toEqual(['docs.example', 'bank.example'])
    expect(s.custom).toBe('old.example##.banner\nnew.example##.promo\n')
    expect(readFileSync(customFile, 'utf8')).toBe('old.example##.banner\nnew.example##.promo\n')
    expect('custom' in state().settings.adblock).toBe(false)
  } finally {
    await run.close()
    rmRoot(userData.replace(/\/user-data$/, ''))
  }
})

// 框选隐藏以后规则在单独的进程里合进引擎要一两秒（task-m73jf）：这段时间里马上重新载入，那一块一次都不露出来
//（载入网页时把还没合进去的隐藏规则另外插进去，合好以后引擎接手）。网页自己从第一帧起每一帧都看一次可见性，广告位（引擎本来就藏的）做对照
test('框选隐藏后立刻重新载入：那一块一次都不露出来', async () => {
  const run = await launch({ 'a.md': '# a\n' }, { CN_ADBLOCK_BASE: `${base}/lists/` })
  const { page, app } = run
  try {
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const u = `${base}/flash`
    await go(page, u)
    await expect.poll(() => guest(page, "String(getComputedStyle(document.getElementById('ad')).display)")).toBe('none')
    // 框选「订阅」那一块
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '隐藏页面上的元素…' }).click()
    const wv = (await web(page).locator('webview.on').boundingBox())!
    const r = JSON.parse((await guest<string>(page, `JSON.stringify(document.getElementById('newsletter').getBoundingClientRect())`))!)
    await page.waitForTimeout(300)
    await page.mouse.move(wv.x + r.x + 40, wv.y + r.y + 20)
    await page.mouse.move(wv.x + r.x + 60, wv.y + r.y + 30)
    await page.mouse.click(wv.x + r.x + 60, wv.y + r.y + 30)
    await expect(toast(page)).toContainText('已隐藏元素')
    // 立刻重新载入（规则还在合）
    const reloadAt = await app.evaluate(() => Date.now())
    await guest(page, 'window.__mark = 1')
    await web(page).getByRole('button', { name: '重新载入' }).click()
    await expect.poll(() => guest(page, 'document.readyState + "|" + (window.__mark || 0)')).toBe('complete|0')
    await page.waitForTimeout(2800)
    const r2 = (await guest<{ shown: Record<string, number>; looks: number }>(page, '({ shown: window.__shown, looks: window.__looks })'))!
    // 看了很多次（每一帧、DOM 每次变、载完）：框选的那一块、只对这个网站的引擎规则那一块，一次都没露出来。
    // 所有网站通用的那种（##.ad-banner）引擎要等网页报上来有哪些 class 才插，载入时会露几帧：引擎本来如此，这里只记下来
    expect(r2.looks).toBeGreaterThan(20)
    expect({ newsletter: r2.shown.newsletter, site: r2.shown.site }).toEqual({ newsletter: 0, site: 0 })
    console.log(`通用隐藏规则（##.ad-banner）载入时露出的次数：${r2.shown.ad} / ${r2.looks}`)
    // 真是在规则合进引擎之前载入的（合好的那一刻在重新载入以后），不是等它合完才载
    const merged = await app.evaluate(() => (globalThis as unknown as { cnAdblockTimes: { spans: { name: string; at: number }[] } }).cnAdblockTimes.spans.filter((x) => x.name === '合成：读回主进程').map((x) => x.at))
    expect(merged.some((at) => at > reloadAt)).toBe(true)
    // 合好以后再重新载入：引擎接手，照样不露
    await page.evaluate(() => window.cnPlugins.call('adblock', 'apply'))
    await guest(page, 'window.__mark = 1')
    await web(page).getByRole('button', { name: '重新载入' }).click()
    await expect.poll(() => guest(page, 'document.readyState + "|" + (window.__mark || 0)')).toBe('complete|0')
    await page.waitForTimeout(2800)
    expect(await guest(page, '({ newsletter: window.__shown.newsletter, site: window.__shown.site })')).toEqual({ newsletter: 0, site: 0 })
  } finally {
    await run.close()
  }
})
