import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, webMore, rmRoot, widenRight } from './app'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'
import { solidPng } from './fixtures/png'

/**
 * 给 Chrome 插件补的接口（main/web/ext-api/、preload/ext-api.ts），用一个自己写的通用测试插件量，不认哪个真插件：
 * - offscreen：后台开一个看不见的页面，它能给后台发消息（Electron 45 自带的，这里确认能用）；
 * - declarativeNetRequest：静态规则集、动态规则、会话规则真拦、真改请求头、真改去处；动态规则重开软件还在；
 * - sidePanel：插件说「点按钮开侧边栏」，点地址栏右边它的按钮，右栏网页右边开出它的页面，能拖宽、双击回默认宽，关掉时插件收到 onClosed；
 * - 插件里调 hasListener 不报错（electron-chrome-extensions 原来直接抛「Method not implemented」）；没 webRequest 权限时没有 chrome.webRequest；
 *   有权限的插件收得到 webRequest 事件（Electron 在挂了 session.webRequest 的分区里不发，主进程转发）。
 * 插件后台把看到的结果发到本机测试服务器的 /report，测试看服务器收到了什么。
 */

let server: Server
let base: string
const reports: { k: string; v: unknown }[] = []
const seenHeaders: Record<string, string | undefined> = {}

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    res.setHeader('access-control-allow-origin', '*')
    if (u.pathname === '/report') {
      reports.push({ k: u.searchParams.get('k') ?? '', v: JSON.parse(u.searchParams.get('v') ?? 'null') })
      return res.end('ok')
    }
    if (u.pathname.startsWith('/echo')) {
      seenHeaders[u.pathname] = req.headers['x-test'] as string | undefined
      return res.end(`x-test=${req.headers['x-test'] ?? ''}`)
    }
    if (u.pathname === '/new') return res.end('NEW')
    res.setHeader('content-type', 'text/html; charset=utf-8')
    if (u.pathname === '/page') return res.end('<title>规则测试页</title><h1>规则测试页</h1>')
    res.end('plain ' + u.pathname)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })

function guest(page: Page, code: string): Promise<unknown> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
}

/** 在网页里发一个请求：成功给「状态 正文」，被拦给 blocked */
const fetchIn = (page: Page, path: string) => guest(page, `fetch(${JSON.stringify(base + path)}).then(async (r) => r.status + ' ' + (await r.text())).catch(() => 'blocked')`)

const reported = (k: string) => reports.filter((r) => r.k === k).map((r) => r.v)

function testExtension(chrome: string) {
  return installExtension(
    join(chrome, 'Default'),
    {
      name: '规则测试插件',
      permissions: ['declarativeNetRequest', 'declarativeNetRequestFeedback', 'offscreen', 'sidePanel', 'storage', 'webNavigation'],
      host_permissions: ['<all_urls>'],
      background: { service_worker: 'bg.js' },
      action: { default_title: '规则测试插件', default_icon: { '32': 'icon.png' } },
      side_panel: { default_path: 'panel.html' },
      declarative_net_request: { rule_resources: [{ id: 'static_rules', enabled: true, path: 'rules.json' }] },
    },
    {
      'icon.png': solidPng(32, 32, [30, 130, 90]),
      'rules.json': JSON.stringify([{ id: 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/static-block', resourceTypes: ['xmlhttprequest'] } }]),
      'offscreen.html': '<!doctype html><meta charset="utf-8"><script src="offscreen.js"></script>',
      'offscreen.js': `chrome.runtime.sendMessage({ from: 'offscreen', text: 'offscreen:' + typeof document })`,
      'panel.html': '<!doctype html><meta charset="utf-8"><title>侧边栏</title><body style="font:14px sans-serif"><p id="hi">侧边栏页面</p></body>',
      'bg.js': `
        const BASE = ${JSON.stringify(base)}
        const report = (k, v) => fetch(BASE + '/report?k=' + k + '&v=' + encodeURIComponent(JSON.stringify(v ?? null)))
        chrome.runtime.onMessage.addListener((m) => { if (m && m.from === 'offscreen') report('offscreen', m.text) })
        chrome.sidePanel.onOpened.addListener((d) => report('panel-opened', d.path))
        chrome.sidePanel.onClosed.addListener((d) => report('panel-closed', d.path))
        ;(async () => {
          const before = await chrome.declarativeNetRequest.getDynamicRules()
          report('dynamic-at-start', before.map((r) => r.id))
          if (!before.length) await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [{ id: 20, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/dynamic-block', resourceTypes: ['xmlhttprequest'] } }] })
          await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [10, 11, 12], addRules: [
            { id: 10, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/session-block', resourceTypes: ['xmlhttprequest'] } },
            { id: 11, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'x-test', operation: 'set', value: 'from-rule' }] }, condition: { urlFilter: '/echo-rule', resourceTypes: ['xmlhttprequest'] } },
            { id: 12, priority: 1, action: { type: 'redirect', redirect: { url: BASE + '/new' } }, condition: { urlFilter: '/old', resourceTypes: ['xmlhttprequest'] } },
          ] })
          await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
          let hasListener
          try { hasListener = chrome.webNavigation.onBeforeNavigate.hasListener(() => {}) } catch (e) { hasListener = 'ERR ' + e.message }
          report('apis', { hasListener, webRequest: typeof chrome.webRequest, rulesets: await chrome.declarativeNetRequest.getEnabledRulesets() })
          if (!(await chrome.offscreen.hasDocument())) await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['WORKERS'], justification: '测试' })
          report('ready', true)
        })().catch((e) => report('error', String(e)))
      `,
    },
  )
}

/** 只看请求的插件（有 webRequest 权限）：Electron 在我们的分区里不发这些事件，靠主进程转发 */
function watcherExtension(chrome: string) {
  return installExtension(
    join(chrome, 'Default'),
    { name: '看请求的插件', permissions: ['webRequest'], host_permissions: ['http://127.0.0.1/*'], background: { service_worker: 'bg.js' } },
    {
      'bg.js': `
        const BASE = ${JSON.stringify(base)}
        const report = (k, v) => fetch(BASE + '/report?k=' + k + '&v=' + encodeURIComponent(JSON.stringify(v ?? null)))
        const filter = { urls: ['http://127.0.0.1/*'], types: ['xmlhttprequest'] }
        const mine = (d) => d.url.includes('/echo-plain')
        chrome.webRequest.onBeforeRequest.addListener((d) => mine(d) && report('wr-before', [d.method, d.type, d.tabId > 0]), filter)
        chrome.webRequest.onSendHeaders.addListener((d) => mine(d) && report('wr-headers', d.requestHeaders.some((h) => h.name.toLowerCase() === 'user-agent')), filter, ['requestHeaders'])
        chrome.webRequest.onCompleted.addListener((d) => mine(d) && report('wr-completed', d.statusCode), filter)
        chrome.webRequest.onErrorOccurred.addListener((d) => d.url.includes('/static-block') && report('wr-error', d.error), filter)
        // 挂监听是发给主进程登记的，要一会儿才到；再调一个接口、等它回来（同一条通道，按先后处理），说明前面的登记都到了，再报「好了」
        chrome.webRequest.handlerBehaviorChanged().then(() => report('wr-ready', chrome.webRequest.onBeforeRequest.hasListener(() => 1)))
      `,
    },
  )
}

test('补的 Chrome 插件接口：offscreen 能和后台通信、declarativeNetRequest 三种规则真生效、侧边栏开关、hasListener 不报错', async () => {
  test.setTimeout(150_000)
  const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  makeFakeChrome(chrome, [])
  testExtension(chrome)
  watcherExtension(chrome)
  const userData = mkdtempSync(join(tmpdir(), 'cn-ud-'))
  let run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData })
  try {
    let page = run.page
    await rail(page).getByRole('button', { name: '网页' }).click()
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(base + '/page')
    await addr.press('Enter')
    await expect.poll(() => guest(page, 'document.readyState + location.pathname')).toBe('complete/page')
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
    await pickImport(page)
    // 补上的接口不再算缺的
    await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '规则测试插件' }).getByTestId('verdict')).toHaveText('能用')
    await panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '看请求的插件' }).waitFor()
    await expect.poll(() => reported('ready').length, { timeout: 20_000 }).toBe(1)
    expect(reported('error')).toEqual([])
    expect(reported('apis')[0]).toEqual({ hasListener: false, webRequest: 'undefined', rulesets: ['static_rules'] })
    // offscreen：隐藏页面起来了，给后台发了消息；没有窗口跑到屏幕上
    await expect.poll(() => reported('offscreen'), { timeout: 10_000 }).toEqual(['offscreen:object'])

    // 只看请求的插件把监听登记到主进程以后，网页再发请求（登记到之前发的请求，Chrome 里也收不到）
    await expect.poll(() => reported('wr-ready'), { timeout: 20_000 }).toEqual([false])
    // declarativeNetRequest：静态 / 动态 / 会话规则拦下，改请求头，改去处；没规则的照常
    await expect.poll(() => fetchIn(page, '/static-block')).toBe('blocked')
    expect(await fetchIn(page, '/dynamic-block')).toBe('blocked')
    expect(await fetchIn(page, '/session-block')).toBe('blocked')
    expect(await fetchIn(page, '/echo-rule')).toBe('200 x-test=from-rule')
    expect(seenHeaders['/echo-rule']).toBe('from-rule')
    expect(await fetchIn(page, '/old')).toBe('200 NEW')
    expect(await fetchIn(page, '/echo-plain')).toBe('200 x-test=')
    // webRequest 的事件：另一个只看请求的插件看到了网页发的这个请求（被规则拦下的也看到出错）
    await expect.poll(() => reported('wr-before')).toEqual([['GET', 'xmlhttprequest', true]])
    await expect.poll(() => reported('wr-headers')).toEqual([true])
    await expect.poll(() => reported('wr-completed')).toEqual([200])
    await expect.poll(() => reported('wr-error')).toEqual(['net::ERR_BLOCKED_BY_CLIENT'])

    // 侧边栏：插件说了「点按钮开侧边栏」，点它的按钮开在网页右边；关掉
    // 新装的插件按钮默认就在网页栏那排
    // 我们自己的彩色插件（双语翻译、拦广告，task-m73jf）排在 Chrome 插件前面、固定显示；照设计页 380 宽时 Chrome 插件先收进拼图。
    // 地址栏那一排照 Chrome 重排（拿掉横排标签、「ab ⌄」、引号）以前，右栏拉宽 60 给这两颗腾出地方，下面照旧量 Chrome 插件
    // 2026-12-12 自带插件拆成六颗（task-0cdg7）以后，拉宽 60 时 Chrome 插件还收在拼图里：露着就点按钮，没露着从拼图里点那一行（同一个动作）
    await widenRight(page, 60)
    const tbar = web(page).getByRole('toolbar', { name: '插件按钮' })
    if (await tbar.getByRole('button', { name: '规则测试插件' }).isVisible()) await tbar.getByRole('button', { name: '规则测试插件' }).click()
    else {
      await tbar.getByRole('button', { name: '插件', exact: true }).click()
      await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '规则测试插件' }).click()
    }
    const side = page.getByRole('region', { name: '侧边栏' })
    await expect(side).toBeVisible()
    await expect(side).toContainText('规则测试插件')
    await expect
      .poll(() => side.locator('webview').evaluate((w) => (w as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript('document.getElementById("hi")?.textContent')).catch(() => null), { timeout: 15_000 })
      .toBe('侧边栏页面')
    await expect.poll(() => reported('panel-opened')).toEqual(['panel.html'])
    // 侧边栏左边那条缝能拖宽（网页至少留 320，所以先把网页栏占满），双击回默认宽
    await page.getByRole('button', { name: '占满：网页' }).first().click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(900)
    const w0 = (await side.boundingBox())!.width
    const sash = page.getByRole('separator', { name: '拖动调整侧边栏宽度' })
    const sb = (await sash.boundingBox())!
    await page.mouse.move(sb.x + sb.width / 2, sb.y + 200)
    await page.mouse.down()
    await page.mouse.move(sb.x + sb.width / 2 - 120, sb.y + 200, { steps: 8 })
    await page.mouse.up()
    await expect.poll(async () => Math.round((await side.boundingBox())!.width - w0)).toBe(120)
    await sash.dblclick()
    await expect.poll(async () => Math.round((await side.boundingBox())!.width)).toBe(Math.round(w0))
    // 侧边栏不是网页标签：标签还是一个
    await expect(web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')).toHaveCount(1)
    await side.getByRole('button', { name: '关闭侧边栏' }).click()
    await expect(side).toHaveCount(0)
    await expect.poll(() => reported('panel-closed')).toEqual(['panel.html'])

    // 重开软件：动态规则还在（后台起来时读到的就是上次加的那条）
    await run.close()
    reports.length = 0
    run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData })
    page = run.page
    await expect.poll(() => reported('dynamic-at-start'), { timeout: 30_000 }).toEqual([[20]])
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
    rmRoot(userData)
  }
})
