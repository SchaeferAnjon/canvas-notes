/**
 * Chrome 插件第三步合并线（task-d0gek）：用自己写的测试插件，不认哪个真插件
 * - 开发者工具里的插件页（devtools_page）：网页右键「检查」开开发者工具（测试模式里放进从不显示的窗口），插件的开发者工具页拿到 chrome.devtools、建出面板；
 * - 网页栏显示标签分组：插件 chrome.tabs.group + tabGroups.update 以后，竖排标签条上出带颜色的组名块、组里的标签左边有同色竖线；点组名块收起，插件读到 collapsed（task-xk3cn：和用户自己建的组是同一份）；
 * - 录标签页的画面：chrome.tabCapture.getMediaStreamId 给的 id 在插件页面里 getUserMedia 拿得到画面（以前只做了声音）。要真的媒体设备：CN_REAL_MEDIA=1。
 */
import { expect, test, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running, webMore } from './app'
import { installExtension, pickImport } from './fake-chrome-data'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { shotPart, shotTone } from './shots'

let server: Server
let base: string
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const t = req.url === '/two' ? 'Second page' : 'First page'
    res.end(`<!doctype html><title>${t}</title><body style="margin:0;padding:20px;font:16px sans-serif;background:#2b6cb0;color:#fff"><h1 id="h">${t}</h1></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

function fakeChrome(): string {
  const root = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  mkdirSync(join(root, 'Default'), { recursive: true })
  writeFileSync(join(root, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '测试用户' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(root, 'Default', 'Preferences'), JSON.stringify({ extensions: { settings: {} } }))
  return root
}

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

async function importAll(page: Page) {
  await webMore(page, '插件')
  const panel = page.getByRole('dialog', { name: '插件' })
  await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
  await pickImport(page)
  await expect(page.locator('.toast-cn')).toContainText('从 Chrome「测试用户」导入了', { timeout: 30_000 })
  await page.keyboard.press('Escape')
}

/** 记下所有 webContents 的控制台（插件的开发者工具页在开发者工具里面，只能这样看） */
async function recordConsole(run: Running) {
  await run.app.evaluate(({ app }) => {
    const g = globalThis as unknown as { cnLog: string[] }
    g.cnLog = []
    app.on('web-contents-created', (_e, wc) => wc.on('console-message', (ev) => g.cnLog.push(String((ev as unknown as { message: string }).message))))
  })
  return () => run.app.evaluate(() => (globalThis as unknown as { cnLog: string[] }).cnLog)
}


/**
 * 在右栏网页里点右键：从主进程把鼠标事件直接送进网页（和真点一样走网页自己的右键）。
 * 不用 page.mouse 点在 webview 上：测试窗口不上屏，刚关掉插件面板那一下，主窗口还拿着旧的「哪一块是网页」，
 * 右键常常落到主窗口自己身上（量过：10 次里 6 次网页没收到右键、主窗口收到了）
 */
async function rightClickWeb(run: Running, x: number, y: number) {
  const id = await run.page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId())
  await run.app.evaluate(({ webContents }, [wid, px, py]) => {
    const wc = webContents.fromId(wid!)!
    wc.sendInputEvent({ type: 'mouseDown', x: px!, y: py!, button: 'right', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x: px!, y: py!, button: 'right', clickCount: 1 })
  }, [id, x, y])
}

/** 开发者工具窗口里的面板标签（Elements、Console……插件建的面板也在这一排） */
const devtoolsTabs = (run: Running) =>
  run.app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith('devtools://'))
    return (w?.webContents.executeJavaScript(
      `(() => { const out = []; const walk = (n) => { if (!n) return; if (n.shadowRoot) walk(n.shadowRoot); for (const c of n.children ?? []) { if (c.getAttribute && c.getAttribute('role') === 'tab') out.push(c.textContent); walk(c) } }; walk(document.body); return out })()`,
    ) ?? []) as Promise<string[]>
  })

test('开发者工具里的插件页：网页右键「检查」开开发者工具（不上屏），插件的开发者工具页拿到 chrome.devtools、建出面板', async () => {
  const chrome = fakeChrome()
  installExtension(join(chrome, 'Default'), { name: '调试面板', devtools_page: 'dt.html' }, {
    'dt.html': '<!doctype html><meta charset="utf-8"><script src="dt.js" charset="utf-8"></script>',
    'dt.js': `chrome.devtools.panels.create('假面板', '', 'panel.html', (p) => console.log('cn-devtools-panel', !!p, chrome.devtools.inspectedWindow.tabId))`,
    'panel.html': '<!doctype html><p>panel</p>',
  })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page, app } = run
  try {
    const logs = await recordConsole(run)
    await go(page, `${base}/one`)
    await importAll(page)
    await armMenus(run)
    await rightClickWeb(run, 120, 160)
    expect(menuLabels(await openedMenu(run))).toContain('检查')
    await pickMenu(run, '检查')
    const tabId = await page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId())
    await expect.poll(async () => (await logs()).find((l) => l.startsWith('cn-devtools-panel')) ?? '', { timeout: 20_000 }).toBe(`cn-devtools-panel true ${tabId}`)
    await expect.poll(() => devtoolsTabs(run), { timeout: 10_000 }).toContain('假面板')
    // 开发者工具开着，放它的那个窗口不上屏
    expect(
      await app.evaluate(({ BrowserWindow, webContents }, id) => {
        const dev = BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().startsWith('devtools://'))
        return { opened: !!webContents.fromId(id)!.devToolsWebContents, devWindows: dev.length, shown: dev.filter((w) => w.isVisible()).length }
      }, tabId),
    ).toEqual({ opened: true, devWindows: 1, shown: 0 })
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

test('真的 AdBlock（CN_EXT_FIXTURES）：开发者工具里出它的「AdBlock」面板', async () => {
  const dir = process.env.CN_EXT_FIXTURES ? join(process.env.CN_EXT_FIXTURES, 'all', 'gighmmpiobklfepjocnamgkkbiglidom-6.57.0') : ''
  test.skip(!dir || !existsSync(dir), '没有 AdBlock 真包：CN_EXT_FIXTURES 指到 ext-fixtures 文件夹（里面有 all/gighmm…-6.57.0）才跑')
  const chrome = fakeChrome()
  cpSync(dir, join(chrome, 'Default', 'Extensions', 'gighmmpiobklfepjocnamgkkbiglidom', '6.57.0_0'), { recursive: true })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page } = run
  try {
    await go(page, `${base}/one`)
    await importAll(page)
    // AdBlock 的开发者工具页开起来先问后台「开不开面板」（prefs.get show_devtools_panel），后台还没起好时这一问没人接、面板就不建
    //（Chrome 里刚装好马上开开发者工具也一样）。像用户装好过一会儿再开：先等它的后台答得上这一问
    const AB = 'gighmmpiobklfepjocnamgkkbiglidom'
    await go(page, `chrome-extension://${AB}/devtools-panel.html`)
    await expect
      .poll(() => guest(page, `chrome.runtime.sendMessage({ type: 'prefs.get', key: 'show_devtools_panel' }).catch((e) => String(e))`), { timeout: 30_000 })
      .toBe(true)
    await go(page, `${base}/one`)
    await armMenus(run)
    await rightClickWeb(run, 120, 160)
    await openedMenu(run)
    await pickMenu(run, '检查')
    await expect.poll(() => devtoolsTabs(run), { timeout: 20_000 }).toContain('AdBlock')
    // 交付截图：点开开发者工具里的「AdBlock」面板，截开发者工具那个窗口（它不上屏，从主进程截）
    if (process.env.CN_SHOTS) {
      await run.app.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith('devtools://'))!
        w.setSize(1100, 640)
        return w.webContents.executeJavaScript(
          `(() => { const walk = (n) => { if (!n) return null; if (n.shadowRoot) { const r = walk(n.shadowRoot); if (r) return r } for (const c of n.children ?? []) { if (c.getAttribute && c.getAttribute('role') === 'tab' && c.textContent === 'AdBlock') return c; const r = walk(c); if (r) return r } return null }; walk(document.body).click(); return true })()`,
        )
      })
      await page.waitForTimeout(2500)
      const png = await run.app.evaluate(async ({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith('devtools://'))!
        return (await w.webContents.capturePage()).toPNG().toString('base64')
      })
      writeFileSync(join(process.env.CN_SHOTS, `ext-devtools-adblock${process.env.CN_SHOT_TONE === 'dark' ? '-dark' : ''}.png`), Buffer.from(png, 'base64'))
    }
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

test('网页栏显示标签分组：插件建组、起名、换色以后竖排标签条上出组名块和同色竖线；点组名块收起，插件读到 collapsed', async () => {
  const chrome = fakeChrome()
  const id = installExtension(join(chrome, 'Default'), { name: '分组工具', permissions: ['tabGroups', 'tabs'] }, { 'page.html': '<!doctype html><title>分组工具</title><p>x</p>' })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page } = run
  try {
    await shotTone(page)
    await go(page, `${base}/one`)
    await importAll(page)
    await web(page).getByRole('button', { name: '新标签页' }).click()
    await go(page, `${base}/two`)
    await web(page).getByRole('button', { name: '新标签页' }).click()
    await go(page, `chrome-extension://${id}/page.html`)
    await shotPart(web(page).locator('nav.vt'), 'ext-tabgroup-row-before')
    const call = (code: string) => guest(page, `(async () => { ${code} })()`)
    const gid = await call(`const t = await chrome.tabs.query({ url: '${base}/*' }); const g = await chrome.tabs.group({ tabIds: t.map((x) => x.id) }); await chrome.tabGroups.update(g, { title: '资料', color: 'blue' }); return g`)
    const chip = web(page).getByRole('button', { name: '标签页分组 资料' })
    await expect(chip).toBeVisible()
    await expect(chip).toHaveAttribute('aria-expanded', 'true')
    await expect(chip).toHaveClass(/tg-blue/)
    await expect(web(page).locator('.vt-tab.tg-in')).toHaveCount(2)
    await shotPart(web(page).locator('nav.vt'), 'ext-tabgroup-row')
    await chip.click()
    await expect(chip).toHaveAttribute('aria-expanded', 'false')
    await expect(web(page).locator('.vt-tab.tg-in')).toHaveCount(0)
    expect(await call(`return (await chrome.tabGroups.get(${gid})).collapsed`)).toBe(true)
    await chip.click()
    await expect(web(page).locator('.vt-tab.tg-in')).toHaveCount(2)
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

test('录标签页的画面：getMediaStreamId 给的 id 在插件页面里拿得到画面（CN_REAL_MEDIA=1）', async () => {
  test.skip(process.env.CN_REAL_MEDIA !== '1', '要真的媒体设备：CN_REAL_MEDIA=1')
  const chrome = fakeChrome()
  const id = installExtension(join(chrome, 'Default'), { name: '录网页', permissions: ['tabCapture', 'tabs'] }, { 'page.html': '<!doctype html><title>录网页</title><p>x</p>' })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_REAL_MEDIA: '1' })
  const { page } = run
  try {
    await go(page, `${base}/one`)
    await importAll(page)
    await web(page).getByRole('button', { name: '新标签页' }).click()
    await go(page, `chrome-extension://${id}/page.html`)
    const r = await guest(
      page,
      `(async () => {
        const [t] = await chrome.tabs.query({ url: '${base}/*' })
        const me = await chrome.tabs.getCurrent()
        const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: t.id, consumerTabId: me.id })
        const src = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } }
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: src })
        const v = document.createElement('video')
        v.srcObject = s
        await v.play()
        await new Promise((ok) => setTimeout(ok, 500))
        const c = document.createElement('canvas')
        c.width = 8
        c.height = 8
        c.getContext('2d').drawImage(v, 0, 0, 8, 8)
        const [r, g, b] = c.getContext('2d').getImageData(4, 4, 1, 1).data
        return { w: s.getVideoTracks()[0].getSettings().width, rgb: [r, g, b] }
      })()`,
    )
    // 录到的就是那一页：蓝底（#2b6cb0）
    const { w, rgb } = r as { w: number; rgb: number[] }
    expect(w).toBeGreaterThan(0)
    expect(rgb[2]!).toBeGreaterThan(rgb[0]! + 60)
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})
