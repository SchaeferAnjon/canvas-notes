import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, rmRoot, webMore } from './app'
import { pressInWeb } from './keys-checks'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'
import { solidPng } from './fixtures/png'
import { shotPart, shotTone } from './shots'

/**
 * Chrome 插件的按钮、快捷键、可选权限、侧边栏宽（main/web/ext-api/action.ts、commands.ts、permissions.ts，renderer/web/ExtSidePanel.tsx），
 * 用自己写的测试插件真点、真按键，不认哪个真插件：
 * - 按钮：插件先 action.disable()，页面规则（declarativeContent.ShowAction）让它只在 /show 页亮，SetIcon 换成插件自己画的红图；角标字、底色、字色；
 *   灰着时点了不发 onClicked，亮着时点了发；
 * - 快捷键：⌥⇧K 发 commands.onCommand（带当前标签）；⌥A 是软件「双语翻译」的键，插件那条不生效，插件面板里写着；⌥⇧L（_execute_action）开插件的弹窗；
 * - 可选权限：webRequest 是可选的，request 之前没有 chrome.webRequest，给了以后发 onAdded、马上能看请求；重开软件还记得（后台起来后再发一次 onAdded）；
 *   可选的网址（localhost）给了以后插件跨域取得到那里的东西（manifest 里写死的 Chromium 自己认，后给的靠 permissions.ts 补头）。
 * 侧边栏拉宽在 ext-apis.spec.ts（那里有开侧边栏的插件）。
 * 插件后台把看到的结果发到本机测试服务器的 /report。
 */

let server: Server
let base: string
const reports: { k: string; v: unknown }[] = []

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    // /nocors：不给别的来源读（插件要有这个网址的 host 权限才读得到，Chrome 一样）
    if (u.pathname === '/nocors') return res.end('harbor')
    res.setHeader('access-control-allow-origin', '*')
    if (u.pathname === '/report') {
      reports.push({ k: u.searchParams.get('k') ?? '', v: JSON.parse(u.searchParams.get('v') ?? 'null') })
      return res.end('ok')
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<title>${u.pathname}</title><h1>${u.pathname}</h1><p>Some words on this page.</p>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const reported = (k: string) => reports.filter((r) => r.k === k).map((r) => r.v)
const guest = (page: Page, code: string): Promise<unknown> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const report = () => `const BASE = ${JSON.stringify(base)}; const report = (k, v) => fetch(BASE + '/report?k=' + k + '&v=' + encodeURIComponent(JSON.stringify(v ?? null)))`

async function go(page: Page, path: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(base + path)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + location.pathname')).toBe('complete' + path)
}

/** 按钮：先关上，规则让它在 /show 亮、换红图；角标；点了报 */
function buttonExtension(chrome: string) {
  return installExtension(
    join(chrome, 'Default'),
    { name: '按钮测试插件', permissions: ['declarativeContent', 'tabs'], host_permissions: ['http://127.0.0.1/*'], action: { default_title: '按钮测试插件', default_icon: { '32': 'icon.png' } }, background: { service_worker: 'bg.js' } },
    {
      'icon.png': solidPng(32, 32, [40, 90, 200]),
      'bg.js': `${report()}
        const red = () => { const d = new ImageData(16, 16); for (let i = 0; i < d.data.length; i += 4) d.data.set([220, 30, 30, 255], i); return d }
        chrome.action.onClicked.addListener((tab) => report('clicked', new URL(tab.url).pathname))
        ;(async () => {
          await chrome.action.disable()
          await chrome.action.setBadgeText({ text: '5' })
          await chrome.action.setBadgeBackgroundColor({ color: [200, 0, 0, 255] })
          await chrome.action.setBadgeTextColor({ color: '#ffff00' })
          await new Promise((ok) => chrome.declarativeContent.onPageChanged.removeRules(undefined, ok))
          await chrome.declarativeContent.onPageChanged.addRules([{ conditions: [new chrome.declarativeContent.PageStateMatcher({ pageUrl: { pathEquals: '/show' } })], actions: [new chrome.declarativeContent.ShowAction(), new chrome.declarativeContent.SetIcon({ imageData: { 16: red() } })] }])
          report('ready', { enabled: await chrome.action.isEnabled(), textColor: await chrome.action.getBadgeTextColor({}) })
        })().catch((e) => report('error', String(e)))
      `,
    },
  )
}

/** 快捷键：一条普通的、一条和软件撞的、一条开弹窗的 */
function keysExtension(chrome: string) {
  return installExtension(
    join(chrome, 'Default'),
    {
      name: '快捷键测试插件',
      permissions: ['storage'],
      action: { default_title: '快捷键测试插件', default_popup: 'popup.html', default_icon: { '32': 'icon.png' } },
      background: { service_worker: 'bg.js' },
      commands: {
        'say-hi': { suggested_key: { default: 'Alt+Shift+K' }, description: '说你好' },
        clash: { suggested_key: { default: 'Alt+A' }, description: '和软件撞的' },
        _execute_action: { suggested_key: { default: 'Alt+Shift+L' } },
      },
    },
    {
      'icon.png': solidPng(32, 32, [150, 60, 160]),
      'popup.html': '<!doctype html><meta charset="utf-8"><body style="width:200px;height:60px"><p id="p">快捷键开的弹窗</p></body>',
      'bg.js': `${report()}
        chrome.commands.onCommand.addListener((name, tab) => report('cmd', [name, new URL(tab.url).pathname]))
        chrome.commands.getAll().then((all) => report('getAll', Object.fromEntries(all.map((c) => [c.name, c.shortcut]))), (e) => report('error', String(e)))
      `,
    },
  )
}

/** 可选权限：webRequest 给了才有 */
function optionalExtension(chrome: string) {
  return installExtension(
    join(chrome, 'Default'),
    { name: '可选权限测试插件', permissions: ['storage'], optional_permissions: ['webRequest'], host_permissions: ['http://127.0.0.1/*'], optional_host_permissions: ['http://localhost/*'], options_page: 'options.html', background: { service_worker: 'bg.js' } },
    {
      'options.html': '<!doctype html><meta charset="utf-8"><title>可选权限测试</title><p>设置</p>',
      'bg.js': `${report()}
        report('at-start', typeof chrome.webRequest)
        const watch = () => chrome.webRequest && !chrome.webRequest.onCompleted.hasListener(seen) && chrome.webRequest.onCompleted.addListener(seen, { urls: ['http://127.0.0.1/*'] })
        const seen = (d) => d.url.includes('/watched') && report('seen', new URL(d.url).pathname)
        watch()
        chrome.permissions.onAdded.addListener((p) => (report('added', p.permissions), watch()))
        chrome.permissions.onRemoved.addListener((p) => report('removed', [...p.permissions, ...p.origins]))
      `,
    },
  )
}

async function importAll(page: Page) {
  await webMore(page, '插件')
  const panel = page.getByRole('dialog', { name: '插件' })
  await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
  await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
  await pickImport(page)
  await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem')).toHaveCount(3)
  return panel
}

/** 一张插件按钮的图（crx:// 图标，主进程的默认分区里处理）中间那个点的颜色 [r, g, b] */
const pixelOf = (app: ElectronApplication, src: string) =>
  app.evaluate(async ({ nativeImage, session }, u) => {
    const img = nativeImage.createFromBuffer(Buffer.from(await (await session.defaultSession.fetch(u)).arrayBuffer()))
    const { width, height } = img.getSize()
    const bmp = img.toBitmap()
    const i = ((height >> 1) * width + (width >> 1)) * 4
    // toBitmap 是 BGRA
    return [bmp[i + 2], bmp[i + 1], bmp[i]]
  }, src)

test('Chrome 插件的按钮（关上、按网页亮、换图、角标）、快捷键（软件的键优先、开弹窗）、可选权限（给了才有、重开还在）', async () => {
  test.setTimeout(180_000)
  const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  makeFakeChrome(chrome, [])
  buttonExtension(chrome)
  keysExtension(chrome)
  optionalExtension(chrome)
  const userData = mkdtempSync(join(tmpdir(), 'cn-ud-'))
  let run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData })
  let app: ElectronApplication = run.app
  try {
    let page = run.page
    await shotTone(page)
    await rail(page).getByRole('button', { name: '网页' }).click()
    await go(page, '/plain')
    const panel = await importAll(page)
    await expect.poll(() => reported('ready').length, { timeout: 20_000 }).toBe(1)
    expect(reported('error')).toEqual([])
    expect(reported('ready')[0]).toEqual({ enabled: false, textColor: [255, 255, 0, 255] })

    // 快捷键在插件面板里：生效的照常写，和软件撞的划掉、下面写是谁的键
    const keysRow = panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '快捷键测试插件' })
    for (const k of ['⌥⇧K', '⌥A', '⌥⇧L']) await expect(keysRow.getByRole('group', { name: '快捷键测试插件 的快捷键' }).getByText(k, { exact: true })).toBeVisible()
    await expect(keysRow.locator('kbd.off')).toHaveText('⌥A')
    await expect(keysRow).toContainText('⌥A 和「双语翻译」撞了')
    await expect.poll(() => reported('getAll')[0] ?? reported('error')).toEqual({ 'say-hi': '⌥⇧K', clash: '', _execute_action: '⌥⇧L' })

    // 按钮都摆到地址栏右边
    for (const name of ['按钮测试插件', '快捷键测试插件']) {
      const pin = panel.getByRole('button', { name: new RegExp(`^(取消)?固定 ${name}$`) })
      await expect(pin).toBeVisible()
      if ((await pin.getAttribute('aria-pressed')) !== 'true') await pin.click()
      await expect(pin).toHaveAttribute('aria-pressed', 'true')
    }
    await page.keyboard.press('Escape')
    // 网页栏占满，几颗插件按钮都露在地址栏右边（窄了会收进拼图）
    await page.getByRole('button', { name: '占满：网页' }).first().click()
    const bar = web(page).getByRole('toolbar', { name: '插件按钮' })
    const btn = bar.getByRole('button', { name: '按钮测试插件' })

    // 按钮：在 /plain 上是灰的，点了插件收不到；角标 5、红底黄字
    await expect(btn).toHaveAttribute('aria-disabled', 'true')
    await expect(btn.locator('.badge')).toHaveText('5')
    await expect(btn.locator('.badge')).toHaveCSS('background-color', 'rgb(200, 0, 0)')
    await expect(btn.locator('.badge')).toHaveCSS('color', 'rgb(255, 255, 0)')
    // 灰着的按钮照样点得到（Playwright 见 aria-disabled 会等它变能点，这里硬点，和用户一样）
    await btn.click({ force: true })
    await page.waitForTimeout(800)
    expect(reported('clicked')).toEqual([])
    expect(await pixelOf(app, (await btn.locator('img').getAttribute('src')) as string)).toEqual([40, 90, 200])
    // 换到 /show：页面规则让它亮，图换成插件画的红图；点了插件收到
    await go(page, '/show')
    await expect(btn).not.toHaveAttribute('aria-disabled', 'true')
    await expect.poll(async () => pixelOf(app, (await btn.locator('img').getAttribute('src')) as string)).toEqual([220, 30, 30])
    await btn.click()
    await expect.poll(() => reported('clicked')).toEqual(['/show'])

    // 快捷键（网页有焦点时按，按键送进网页，同 keys-checks 的 pressInWeb）：⌥⇧K 发给插件（带当前标签）；⌥A 还是软件的双语翻译，插件收不到
    await pressInWeb(run, '⌥⇧K')
    await expect.poll(() => reported('cmd')).toEqual([['say-hi', '/show']])
    await pressInWeb(run, '⌥A')
    await expect(web(page).getByRole('button', { name: '双语翻译' }).first()).toHaveAttribute('aria-pressed', 'true')
    await pressInWeb(run, '⌥A')
    await page.waitForTimeout(500)
    expect(reported('cmd')).toEqual([['say-hi', '/show']])
    // ⌥⇧L（_execute_action）：开插件的弹窗，和点它的按钮一样
    const popP = app.waitForEvent('window')
    await pressInWeb(run, '⌥⇧L')
    const pop = await popP
    await expect(pop.locator('#p')).toHaveText('快捷键开的弹窗')
    await pop.close()

    // 可选权限：一开始没有 chrome.webRequest；在插件自己的设置页里 request 给了以后发 onAdded，马上能看请求
    expect(reported('at-start')).toEqual(['undefined'])
    const optId = (await app.evaluate(({ session }) => session.fromPartition('persist:web').extensions.getAllExtensions().find((e) => e.name === '可选权限测试插件')!.id)) as string
    await go(page, '/plain')
    // 插件的设置页（和右键菜单「设置」开的一样）在当前网页标签里打开
    await app.evaluate(({ webContents }, u) => webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().endsWith('/plain'))!.loadURL(u), `chrome-extension://${optId}/options.html`)
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/options.html')
    expect(await guest(page, 'typeof chrome.webRequest')).toBe('undefined')
    // 照 Chrome 问用户：软件自己的框写清哪个插件要什么。先点「拒绝」：回 false、还是没有；同一项再要不再问，直接 false
    const ask = page.getByRole('alertdialog', { name: '「可选权限测试插件」请求以下权限' })
    let asked = guest(page, `chrome.permissions.request({ permissions: ['webRequest'] })`)
    await expect(ask).toBeVisible()
    await expect(ask.getByRole('listitem')).toHaveText(['查看网页的网络请求'])
    await shotPart(ask, 'ext-permission-ask')
    await ask.getByRole('button', { name: '拒绝' }).click()
    expect(await asked).toBe(false)
    await expect(ask).toHaveCount(0)
    expect(await guest(page, 'typeof chrome.webRequest')).toBe('undefined')
    expect(await guest(page, `chrome.permissions.request({ permissions: ['webRequest'] })`)).toBe(false)
    await expect(ask).toHaveCount(0)
    // 插件面板里记着「已拒绝」，点「撤销」：下次再要时再问
    await webMore(page, '插件')
    const perms = panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '可选权限测试插件' }).getByRole('group', { name: '可选权限测试插件 的可选权限' })
    await expect(perms).toHaveText(/已拒绝查看网页的网络请求撤销/)
    await perms.getByRole('button', { name: '撤销 查看网页的网络请求' }).click()
    await expect(perms).toHaveCount(0)
    await page.keyboard.press('Escape')
    // 再要：又问，这回点「允许」
    asked = guest(page, `chrome.permissions.request({ permissions: ['webRequest'] })`)
    await expect(ask).toBeVisible()
    await ask.getByRole('button', { name: '允许' }).click()
    expect(await asked).toBe(true)
    expect(await guest(page, 'typeof chrome.webRequest')).toBe('object')
    expect(await guest(page, `chrome.permissions.contains({ permissions: ['webRequest'] })`)).toBe(true)
    await expect.poll(() => reported('added')).toEqual([['webRequest']])
    // 可选的网址：给之前插件页面跨域取 localhost 被挡，给了以后取得到
    const nocors = `fetch(${JSON.stringify(base.replace('127.0.0.1', 'localhost') + '/nocors')}).then((r) => r.text(), () => 'blocked')`
    expect(await guest(page, nocors)).toBe('blocked')
    asked = guest(page, `chrome.permissions.request({ origins: ['http://localhost/*'] })`)
    await expect(ask.getByRole('listitem')).toHaveText(['读取和更改你在 localhost 上的数据'])
    await ask.getByRole('button', { name: '允许' }).click()
    expect(await asked).toBe(true)
    expect(await guest(page, nocors)).toBe('harbor')
    expect(await guest(page, `chrome.permissions.contains({ origins: ['http://localhost/*'] })`)).toBe(true)
    await go(page, '/watched-1')
    await expect.poll(() => reported('seen')).toContain('/watched-1')

    // 重开软件：可选权限还在，后台起来后再发一次 onAdded，又能看请求
    await run.close()
    reports.length = 0
    run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData })
    app = run.app
    page = run.page
    await expect.poll(() => reported('added'), { timeout: 30_000 }).toEqual([['webRequest']])
    if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
    await go(page, '/watched-2')
    await expect.poll(() => reported('seen')).toContain('/watched-2')
    // 插件面板里两项都是「已允许」；「移除」一项：插件收到 onRemoved，再问就没有了
    await webMore(page, '插件')
    const granted = page.getByRole('dialog', { name: '插件' }).getByRole('listitem', { name: '可选权限测试插件' }).getByRole('group', { name: '可选权限测试插件 的可选权限' })
    await expect(granted.locator('.wext-perm')).toHaveText(['已允许查看网页的网络请求移除', '已允许读取和更改你在 localhost 上的数据移除'])
    await shotPart(page.getByRole('dialog', { name: '插件' }).getByRole('listitem', { name: '可选权限测试插件' }), 'ext-permission-panel')
    await granted.getByRole('button', { name: '移除 查看网页的网络请求' }).click()
    await expect(granted.locator('.wext-perm')).toHaveText(['已允许读取和更改你在 localhost 上的数据移除'])
    await expect.poll(() => reported('removed')).toEqual([['webRequest']])
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
    rmRoot(userData)
  }
})
