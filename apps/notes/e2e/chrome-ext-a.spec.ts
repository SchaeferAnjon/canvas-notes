// Chrome 插件装上就能用（task-d0gek 甲线）：
// 1. 网页栏那排：导入的插件用自己的彩色图标、角标；放不下收进拼图；拼图里固定 / 取消固定；右键名字、版本、设置、管理插件。
// 2. 补的接口：runtime.onInstalled / onStartup（Electron 不发）、chrome.userScripts、chrome.tabCapture。
// 3. 从 Chrome 应用商店装：本机假商店页 + 假 .crx（CN_STORE_TEST_ORIGIN、CN_CRX_URL）。
// 4. 真的 Global Speed（CN_EXT_FIXTURES 指到 ext-fixtures 文件夹，里面有 global-speed-3.4.124/；没有就跳过）：
//    导入、A / D / S 变速、速度提示、输入框里不算、iframe、在它自己的设置里把本机网站加进「快捷键可用的网站」，重开软件还在；
//    声音（tabCapture + offscreen）：捕获、音高、音量增强（要真的媒体设备：CN_REAL_MEDIA=1，测试模式默认是假设备）。
// 测试实例不读用户真的 Chrome 资料：CN_CHROME_ROOT 指到临时的假 Chrome 目录，只放要导入的插件。
import { expect, test, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running, webMore, rmRoot } from './app'
import { installExtension, importDialog, pickImport } from './fake-chrome-data'
import { buildCrx, TEST_PUBLISHER_HASH } from './fake-crx'
import { solidPng } from './fixtures/png'
import { shotPart } from './shots'

const FIX = process.env.CN_EXT_FIXTURES
const GS_DIR = FIX ? join(FIX, 'global-speed-3.4.124') : ''
const GS = 'jpbjcnkcffbooppibceonlgknpkniiff'

let server: Server
let base: string
let other: string
/** 假商店卖的插件包：id → crx */
const crxs = new Map<string, Buffer>()

/** 440 Hz 的正弦波，30 秒（tabCapture 量得出是不是这一页的声音） */
function toneWav(): Buffer {
  const rate = 22050
  const n = rate * 30
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2)
  return b
}

test.beforeAll(async () => {
  const video = (await import('node:fs')).readFileSync(join(__dirname, 'fixtures', 'video.webm'))
  const tone = toneWav()
  server = createServer((req, res) => {
    const p = (req.url ?? '/').split('?')[0]!
    if (p === '/video.webm') return res.writeHead(200, { 'content-type': 'video/webm', 'content-length': video.length }).end(video)
    if (p === '/tone.wav') return res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': tone.length }).end(tone)
    const m = /^\/crx\/([a-p]{32})$/.exec(p)
    if (m) return crxs.has(m[1]!) ? res.writeHead(200, { 'content-type': 'application/x-chrome-extension' }).end(crxs.get(m[1]!)) : res.writeHead(204).end()
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const page = (t: string, b: string) => `<!doctype html><meta charset="utf-8"><title>${t}</title><body style="margin:0;padding:16px;font:15px -apple-system,sans-serif;background:#fff;color:#111"><h1 style="font-size:20px;margin:0 0 12px">${t}</h1>${b}</body>`
    if (p === '/plain') return res.end(page('Lecture 3 · 线性代数', `<video id="v" src="/video.webm" muted loop autoplay playsinline style="width:100%;max-width:560px;aspect-ratio:16/9;background:#000"></video><p><input id="q" placeholder="搜索" style="font-size:15px;padding:4px"></p>`))
    if (p === '/frame') return res.end(page('Lecture 4 · 嵌在页面里的视频', `<iframe id="same" src="/inner" style="width:300px;height:180px;border:0"></iframe> <iframe id="cross" src="${other}/inner" style="width:300px;height:180px;border:0"></iframe>`))
    if (p === '/inner') return res.end(`<!doctype html><body style="margin:0;background:#000"><video src="/video.webm" muted loop autoplay playsinline style="width:100%"></video></body>`)
    if (p === '/audio') return res.end(page('Lecture 5 · 有声音的视频', `<video id="v" src="/tone.wav" loop autoplay playsinline controls style="width:100%;max-width:560px;height:60px"></video>`))
    const d = /^\/detail\/[^/]+\/([a-p]{32})$/.exec(p)
    if (d) return res.end(page('单词本 - Chrome 应用商店', `<p>假商店页 · ${d[1]}</p><button disabled>添加至 Chrome</button>`))
    res.end(page('空白页', '<p>没有视频</p>'))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  base = `http://127.0.0.1:${port}`
  other = `http://localhost:${port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const bar = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })
const guest = <T = unknown>(page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
const wcId = (page: Page) => page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId())
const rate = (page: Page) => guest<number>(page, `document.querySelector('video')?.playbackRate ?? -1`)

/** 窗口 1440 宽，右栏拖宽 300（网页栏那排放得下几颗图标） */
async function widen(run: Running) {
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
  if (!(await web(run.page).isVisible())) await rail(run.page).getByRole('button', { name: '网页', exact: true }).click()
  await expect(web(run.page)).toBeVisible()
  const sep = (await run.page.getByRole('separator', { name: '拖动调整右栏宽度' }).boundingBox())!
  await run.page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
  await run.page.mouse.down()
  await run.page.mouse.move(sep.x - 150, sep.y + 300, { steps: 6 })
  await run.page.mouse.move(sep.x - 300, sep.y + 300, { steps: 6 })
  await run.page.mouse.up()
}

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

/** 焦点给网页，从主进程送一个真的按键（Playwright 的键盘进不了 webview） */
async function press(run: Running, key: string, modifiers: ('alt' | 'meta' | 'shift' | 'control')[] = []) {
  await run.app.evaluate(
    ({ webContents }, [id, k, mods]) => {
      const wc = webContents.fromId(id as number)!
      wc.focus()
      wc.sendInputEvent({ type: 'keyDown', keyCode: k as string, modifiers: mods as never })
      wc.sendInputEvent({ type: 'char', keyCode: k as string, modifiers: mods as never })
      wc.sendInputEvent({ type: 'keyUp', keyCode: k as string, modifiers: mods as never })
    },
    [await wcId(run.page), key, modifiers] as const,
  )
  await run.page.waitForTimeout(300)
}

/** 假 Chrome 目录：Local State 一个用户、最小的 Preferences；插件照 Chrome 的结构放 Default/Extensions/<id>/<版本>_0 */
function fakeChrome(): string {
  const root = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  mkdirSync(join(root, 'Default'), { recursive: true })
  writeFileSync(join(root, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '测试用户' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(root, 'Default', 'Preferences'), JSON.stringify({ extensions: { settings: {} } }))
  return root
}

async function importAll(page: Page) {
  await webMore(page, '插件')
  const panel = page.getByRole('dialog', { name: '插件' })
  await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
  // 只有一个 Chrome 用户时不问，直接导
  const pick = page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /测试用户/ })
  await expect(pick.or(importDialog(page))).toBeVisible({ timeout: 30_000 })
  if (await pick.isVisible()) await pick.click()
  await pickImport(page)
  await expect(page.locator('.toast-cn')).toContainText('从 Chrome「测试用户」导入了', { timeout: 30_000 })
  return panel
}

/** 一颗插件的小窗（electron-chrome-extensions 开的小窗口）：点网页栏那颗，等窗口出来 */
async function openPopup(run: Running, name: string | RegExp) {
  const w = run.app.waitForEvent('window', { predicate: (p) => p.url().startsWith('chrome-extension://') })
  await bar(run.page).getByRole('button', { name }).click()
  const popup = await w
  await popup.waitForLoadState('domcontentloaded')
  return popup
}

test('网页栏那排：彩色图标、角标、拼图里固定 / 取消固定、放不下收进拼图、右键；onInstalled / onStartup 照 Chrome 发；userScripts 注册的脚本进网页', async () => {
  const chrome = fakeChrome()
  const userData = mkdtempSync(join(tmpdir(), 'cn-ud-'))
  const icon = (c: [number, number, number]) => solidPng(32, 32, c)
  // 后台：装上时记 reason、设角标、注册一段用户脚本；开软件时记 onStartup
  const bg = `
    chrome.runtime.onInstalled.addListener(async (d) => {
      await chrome.storage.local.set({ installed: d.reason })
      await chrome.action.setBadgeText({ text: '7' })
      await chrome.action.setBadgeBackgroundColor({ color: '#d23c3c' })
      await chrome.userScripts.register([{ id: 'mark', matches: ['http://127.0.0.1/*'], js: [{ code: 'document.documentElement.dataset.us = "yes"' }], world: 'MAIN', runAt: 'document_end' }])
    })
    chrome.runtime.onStartup.addListener(() => chrome.storage.local.set({ started: Date.now() }))`
  const popup = '<!doctype html><meta charset="utf-8"><body style="width:200px;height:60px"><p id="hi">单词本</p></body>'
  const ids = [
    installExtension(join(chrome, 'Default'), { name: '单词本', permissions: ['storage', 'userScripts'], background: { service_worker: 'bg.js' }, action: { default_title: '单词本', default_popup: 'popup.html', default_icon: { '32': 'i.png' } }, options_page: 'options.html' }, { 'bg.js': bg, 'popup.html': popup, 'options.html': '<meta charset="utf-8"><title>单词本设置</title><h1 id="opt">单词本设置</h1>', 'i.png': icon([31, 154, 135]) }),
    installExtension(join(chrome, 'Default'), { name: '暗色网页', permissions: ['storage'], action: { default_title: '暗色网页', default_icon: { '32': 'i.png' } } }, { 'i.png': icon([90, 60, 180]) }),
    installExtension(join(chrome, 'Default'), { name: '划词笔记', permissions: ['storage'], action: { default_title: '划词笔记', default_icon: { '32': 'i.png' } } }, { 'i.png': icon([208, 101, 28]) }),
  ]
  let run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData })
  try {
    await widen(run)
    let { page } = run
    await go(page, `${base}/plain`)
    const panel = await importAll(page)
    await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '单词本' }).getByTestId('verdict')).toHaveText('能用')
    await page.keyboard.press('Escape')

    // 三颗彩色图标都在那排（新装的默认固定），图片画出来了；最右是拼图
    for (const n of ['单词本', '暗色网页', '划词笔记']) {
      const b = bar(page).getByRole('button', { name: n, exact: true })
      await expect(b).toBeVisible()
      await expect.poll(() => b.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
    }
    await expect(bar(page).getByRole('button', { name: '插件', exact: true })).toBeVisible()
    // onInstalled 发了一次：角标「7」、存了 installed。从 Chrome 导入的，reason 是 chrome_update，不是 install（task-hvl0d：在 Chrome 里装过了，不再开欢迎页）
    await expect(bar(page).getByRole('button', { name: '单词本' }).locator('.badge')).toHaveText('7', { timeout: 10_000 })
    await shotPart(web(page).locator('.wrow1'), 'chrome-ext-a-row')
    const pop = await openPopup(run, '单词本')
    await expect(pop.locator('#hi')).toHaveText('单词本')
    expect(await pop.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<Record<string, unknown>> } } } }).chrome.storage.local.get('installed'))).toEqual({ installed: 'chrome_update' })
    // 小窗按内容定了大小（以前一直是 25×25 的小方块）
    await expect.poll(() => pop.evaluate(() => innerWidth >= 200 && innerHeight >= 60)).toBe(true)
    await pop.close()

    // userScripts：注册的脚本在网页载入时进去
    await go(page, `${base}/plain`)
    await expect.poll(() => guest(page, 'document.documentElement.dataset.us ?? "none"'), { timeout: 10_000 }).toBe('yes')

    // 拼图：取消固定「暗色网页」→ 那排里没了、拼图里还在；再固定回来
    await bar(page).getByRole('button', { name: '插件', exact: true }).click()
    const puz = page.getByRole('dialog', { name: '插件' })
    // 我们自己的插件排在最前（task-xk3cn），后面是 Chrome 插件、管理插件
    await expect.poll(async () => (await puz.getByRole('menuitem').allTextContents()).slice(-4)).toEqual(['暗色网页', '单词本', '划词笔记', '管理插件'])
    expect((await puz.getByRole('menuitem').allTextContents()).slice(0, -4)).toEqual(expect.arrayContaining(['视频和翻译', '拦广告']))
    await puz.getByRole('button', { name: '取消固定 暗色网页' }).click()
    await expect(bar(page).getByRole('button', { name: '暗色网页', exact: true })).toHaveCount(0)
    await shotPart(puz, 'chrome-ext-a-puzzle')
    await puz.getByRole('button', { name: '固定 暗色网页' }).click()
    await expect(bar(page).getByRole('button', { name: '暗色网页', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')

    // 右键：名字和版本、设置（有设置页）、取消固定、管理插件；「设置」在中间开成一页
    await bar(page).getByRole('button', { name: '单词本' }).click({ button: 'right' })
    const ctx = page.getByRole('dialog', { name: '插件' })
    await expect(ctx.locator('.wact-ctxh')).toHaveText('单词本1.0.0')
    await expect(ctx.getByRole('menuitem')).toHaveText(['设置', '取消固定', '管理插件'])
    await shotPart(ctx, 'chrome-ext-a-ctx')
    await ctx.getByRole('menuitem', { name: '设置' }).click()
    await expect(page.locator(`webview[src="chrome-extension://${ids[0]}/options.html"]`)).toHaveCount(1)
    await expect.poll(() => page.evaluate((id) => (document.querySelector(`webview[src="chrome-extension://${id}/options.html"]`) as unknown as { executeJavaScript(c: string): Promise<string> }).executeJavaScript(`document.getElementById('opt')?.textContent ?? ''`), ids[0])).toBe('单词本设置')

    // 网页栏窄了：放不下的从后往前收进拼图
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1100, 900))
    await expect(bar(page).getByRole('button', { name: '划词笔记', exact: true })).toHaveCount(0, { timeout: 5000 })
    await expect(bar(page).getByRole('button', { name: '插件', exact: true })).toBeVisible()

    // 重开软件：onInstalled 不再发，发 onStartup
    await run.close()
    run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData })
    page = run.page
    await widen(run)
    await go(page, `${base}/plain`)
    const pop2 = await openPopup(run, '单词本')
    await expect
      .poll(() => pop2.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { get(k: string[]): Promise<Record<string, unknown>> } } } }).chrome.storage.local.get(['installed', 'started'])), { timeout: 10_000 })
      .toMatchObject({ installed: 'chrome_update', started: expect.any(Number) })
    await pop2.close()
    // 注册的用户脚本重开后还在
    await expect.poll(() => guest(page, 'document.documentElement.dataset.us ?? "none"'), { timeout: 10_000 }).toBe('yes')
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
    rmRoot(userData)
  }
})

test('右栏默认 380 宽：网页标签不在这一排（task-xk3cn），我们自己的彩色插件在前（task-m73jf），照 Chrome 先缩地址框到最窄 130，三颗 Chrome 插件都在拼图里', async () => {
  const chrome = fakeChrome()
  for (const [n, c] of [['单词本', [31, 154, 135]], ['暗色网页', [90, 60, 180]], ['划词笔记', [208, 101, 28]]] as const)
    installExtension(join(chrome, 'Default'), { name: n, action: { default_title: n, default_icon: { '32': 'i.png' } } }, { 'i.png': solidPng(32, 32, [...c]) })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page } = run
  try {
    await go(page, `${base}/plain`)
    await importAll(page)
    await page.keyboard.press('Escape')
    expect(Math.round((await web(page).locator('.wrow1').boundingBox())!.width)).toBe(380)
    // 我们自己的彩色插件（剪藏、双语翻译、拦广告，task-m73jf）排在最前面；照 Chrome 先缩地址框到最窄 130（网址读得到），
    // 再放不下时 Chrome 插件先收进拼图，我们的最后从后往前收（task-xk3cn 设计页：380 宽时露着我们的两颗，Chrome 插件在拼图里）
    const mine = await bar(page).locator('.plug-own:not([hidden]) [data-plugin]').evaluateAll((els) => els.map((e) => e.getAttribute('data-plugin')))
    expect(mine.length).toBeGreaterThanOrEqual(2)
    for (const n of ['暗色网页', '单词本', '划词笔记']) await expect(bar(page).getByRole('button', { name: n, exact: true })).toHaveCount(0)
    // 地址块缩了，但还在这一行里、没被挤出去
    const row = (await web(page).locator('.wrow1').boundingBox())!
    const cur = (await web(page).locator('.wrow1 > .addr').boundingBox())!
    expect(cur.width).toBeGreaterThanOrEqual(130 - 0.5)
    expect(cur.x + cur.width).toBeLessThanOrEqual(row.x + row.width)
    await shotPart(web(page).locator('.wrow1'), 'chrome-ext-a-row-380')
    // 多开几个网页标签：标签在左边竖排条里（task-xk3cn），不挤地址栏那一排，外面那颗照样在外面；关掉它们回到原样
    //（以前横排标签多了要重新量、第 2 颗收进拼图；插件装好时正开着沉浸式翻译的新手教程那一页，关掉以后 Global Speed 一直待在拼图里）
    const tabs = web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')
    for (let n = 2; n <= 4; n++) {
      // 竖排条最下面那颗 +（开出来的标签名字也叫「新标签页」，不按名字找）
      await web(page).locator('.vt-new').click()
      await expect(tabs).toHaveCount(n)
    }
    // 新标签页上地址框里没有剪藏去处、星标，地址框照样最窄 130：Chrome 插件照样在拼图里
    await expect(bar(page).getByRole('button', { name: '暗色网页', exact: true })).toHaveCount(0)
    for (let n = 3; n >= 1; n--) {
      const cur = web(page).locator('.vt-tab.on')
      await cur.hover()
      await cur.getByRole('button', { name: '关闭标签页' }).click()
      await expect(tabs).toHaveCount(n)
    }
    await expect.poll(() => guest(page, 'location.href')).toBe(`${base}/plain`)
    await expect(bar(page).getByRole('button', { name: '暗色网页', exact: true })).toHaveCount(0)
    await page.mouse.move(10, 600)
    await bar(page).getByRole('button', { name: '插件', exact: true }).click()
    await expect(page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '划词笔记' })).toBeVisible()
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

test('从 Chrome 应用商店装：商店详情页上「⋯ › 插件」里有这一页的插件，点「安装」下载 .crx、验签名、装上，id 和商店一样；改过的包不装', async () => {
  const good = buildCrx({
    'manifest.json': JSON.stringify({ manifest_version: 3, name: '单词本', version: '2.0.1', content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['c.js'], run_at: 'document_end' }], action: { default_title: '单词本' } }),
    'c.js': 'document.documentElement.dataset.fromStore = "yes"',
  })
  const bad = buildCrx({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: '坏包', version: '1.0.0' }) }, { tamper: true })
  crxs.set(good.id, good.crx)
  crxs.set(bad.id, bad.crx)
  const run = await launch({ 'a.md': '# a\n' }, { CN_STORE_TEST_ORIGIN: base, CN_CRX_URL: `${base}/crx/{id}`, CN_STORE_TEST_PUBLISHER: TEST_PUBLISHER_HASH })
  const { page } = run
  try {
    await widen(run)
    await go(page, `${base}/detail/wordbook/${good.id}`)
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    const store = panel.getByRole('group', { name: 'Chrome 应用商店' })
    await expect(store).toContainText('单词本')
    await shotPart(panel, 'chrome-ext-a-store')
    await store.getByRole('button', { name: '安装' }).click()
    await expect(page.locator('.toast-cn')).toContainText('已安装「单词本」', { timeout: 20_000 })
    await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '单词本' })).toBeVisible()
    await expect(store.getByRole('button', { name: '更新' })).toBeVisible()
    // 装上的就是商店里那个 id；内容脚本进新开的网页
    expect(await run.app.evaluate(({ session }, id) => !!session.fromPartition('persist:web').extensions.getExtension(id), good.id)).toBe(true)
    await page.keyboard.press('Escape')
    await go(page, `${base}/plain`)
    await expect.poll(() => guest(page, 'document.documentElement.dataset.fromStore ?? "none"'), { timeout: 10_000 }).toBe('yes')

    // 改过的包：报签名对不上，不装
    await go(page, `${base}/detail/bad/${bad.id}`)
    await webMore(page, '插件')
    await panel.getByRole('group', { name: 'Chrome 应用商店' }).getByRole('button', { name: '安装' }).click()
    await expect(page.locator('.toast-cn')).toContainText('签名对不上')
    await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '坏包' })).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('tabCapture：插件小窗里 capture 拿到这一页的声音（440 Hz）；没开的标签报错（要真媒体设备，CN_REAL_MEDIA=1）', async () => {
  test.skip(process.env.CN_REAL_MEDIA !== '1', '测试模式默认是假媒体设备，录网页标签的声音也是假的：CN_REAL_MEDIA=1 才跑')
  const chrome = fakeChrome()
  installExtension(join(chrome, 'Default'), { name: '录声音', permissions: ['tabCapture'], action: { default_title: '录声音', default_popup: 'popup.html' } }, { 'popup.html': '<!doctype html><meta charset="utf-8"><body style="width:160px;height:40px">录声音</body>' })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_REAL_MEDIA: '1', CN_E2E_ARGS: '--autoplay-policy=no-user-gesture-required' })
  const { page } = run
  try {
    await widen(run)
    await go(page, `${base}/audio`)
    await importAll(page)
    await page.keyboard.press('Escape')
    await go(page, `${base}/audio`)
    await guest(page, `document.getElementById('v').play(), true`)
    const pop = await openPopup(run, '录声音')
    const r = await pop.evaluate(
      () =>
        new Promise<string>((done) => {
          const c = (globalThis as unknown as { chrome: { tabCapture: { capture(o: object, cb: (s: MediaStream | null) => void): void }; runtime: { lastError?: { message: string } } } }).chrome
          c.tabCapture.capture({ audio: true }, async (s) => {
            if (!s) return done('没拿到：' + c.runtime.lastError?.message)
            const ctx = new AudioContext()
            const sp = ctx.createScriptProcessor(4096, 1, 1)
            let n = 0
            let zc = 0
            let last = 0
            sp.onaudioprocess = (e) => {
              for (const x of e.inputBuffer.getChannelData(0)) {
                n++
                if (x >= 0 !== last >= 0) zc++
                last = x
              }
            }
            ctx.createMediaStreamSource(s).connect(sp)
            sp.connect(ctx.destination)
            await new Promise((w) => setTimeout(w, 3000))
            done(`${s.getAudioTracks().length} 条声音 · 约 ${Math.round(zc / 2 / (n / ctx.sampleRate))} Hz`)
          })
        }),
    )
    expect(r).toMatch(/^1 条声音 · 约 4[2-5]\d Hz$/)
    expect(await pop.evaluate(() => (globalThis as unknown as { chrome: { tabCapture: { getMediaStreamId(o: object): Promise<string> } } }).chrome.tabCapture.getMediaStreamId({ targetTabId: 999999 }).then(() => 'ok', (e: Error) => e.message))).toContain('No tab with id')
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

type Chrome = { [k: string]: any }
const ext = (p: Page, code: string) => p.evaluate((c) => (0, eval)(c), code)

test('第二步甲组：chrome.debugger 挂到网页发命令、收事件；tabGroups 建组改名；和电脑上的程序通话、Google 登录补上了，标「能用」', async () => {
  const chrome = fakeChrome()
  installExtension(join(chrome, 'Default'), { name: '调试工具', permissions: ['debugger', 'tabGroups', 'tabs'], action: { default_title: '调试工具', default_popup: 'p.html' } }, { 'p.html': '<!doctype html><meta charset="utf-8"><body style="width:160px;height:40px">调试</body>' })
  installExtension(join(chrome, 'Default'), { name: '密码本', permissions: ['nativeMessaging', 'identity'], action: { default_title: '密码本' } }, {})
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page } = run
  try {
    await widen(run)
    await go(page, `${base}/plain`)
    const panel = await importAll(page)
    await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '密码本' }).getByTestId('verdict')).toHaveText('部分能用：用 Chrome 登录的 Google 账户授权用不了')
    await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '调试工具' }).getByTestId('verdict')).toHaveText('能用')
    await page.keyboard.press('Escape')
    const pop = await openPopup(run, '调试工具')
    const r = await ext(
      pop,
      `(async () => {
        const c = chrome
        const [tab] = await c.tabs.query({ active: true, currentWindow: true })
        const got = []
        c.debugger.onEvent.addListener((src, method) => got.push(method))
        await c.debugger.attach({ tabId: tab.id }, '1.3')
        const v = await c.debugger.sendCommand({ tabId: tab.id }, 'Runtime.evaluate', { expression: '6 * 7', returnByValue: true })
        await c.debugger.sendCommand({ tabId: tab.id }, 'Runtime.enable')
        await new Promise((ok) => setTimeout(ok, 500))
        let again = ''
        try { await c.debugger.attach({ tabId: tab.id }, '1.3') } catch (e) { again = e.message }
        await c.debugger.detach({ tabId: tab.id })
        const g = await c.tabs.group({ tabIds: [tab.id] })
        await c.tabGroups.update(g, { title: '读书', color: 'green' })
        const info = await c.tabGroups.get(g)
        const all = await c.tabGroups.query({})
        return { value: v.result.value, events: got.includes('Runtime.executionContextCreated'), again, title: info.title, color: info.color, n: all.length }
      })()`,
    )
    expect(r).toEqual({ value: 42, events: true, again: expect.stringContaining('Another debugger is already attached'), title: '读书', color: 'green', n: 1 })
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

test('第二步甲组：插件的新标签页默认不顶掉书签主页，插件面板里开「用它当新标签页」后新网页标签开它', async () => {
  const chrome = fakeChrome()
  const id = installExtension(join(chrome, 'Default'), { name: '起始页', chrome_url_overrides: { newtab: 'nt.html' } }, { 'nt.html': '<!doctype html><meta charset="utf-8"><title>起始页</title><h1 id="nt">插件的新标签页</h1>' })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page } = run
  try {
    await go(page, `${base}/plain`)
    const panel = await importAll(page)
    const row = panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '起始页' })
    const sw = row.getByRole('switch', { name: '用 起始页 当新标签页' })
    await expect(sw).not.toBeChecked()
    await page.keyboard.press('Escape')
    const newTab = () => web(page).getByRole('button', { name: '新标签页' }).click()
    await newTab()
    await page.waitForTimeout(800)
    expect(await page.evaluate(() => document.querySelector('.right.web webview.on')?.getAttribute('src') ?? '')).not.toContain('chrome-extension://')
    await webMore(page, '插件')
    await sw.click()
    await expect(sw).toBeChecked()
    await shotPart(row, 'chrome-ext-a-newtab-switch')
    await page.keyboard.press('Escape')
    await newTab()
    await expect.poll(() => page.evaluate(() => document.querySelector('.right.web webview.on')?.getAttribute('src') ?? '')).toBe(`chrome-extension://${id}/nt.html`)
    await expect.poll(() => guest(page, `document.getElementById('nt')?.textContent ?? ''`)).toBe('插件的新标签页')
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

test('第二步甲组：地址栏打「插件关键词 + 空格」进它的关键词模式，建议列在下面，↓ 回车交给插件', async () => {
  const chrome = fakeChrome()
  const bg = `
    chrome.omnibox.setDefaultSuggestion({ description: '查词：%s' })
    chrome.omnibox.onInputChanged.addListener((text, suggest) => suggest([{ content: text + 'le', description: '<match>' + text + 'le</match> · 苹果' }, { content: text + 'ly', description: text + 'ly · 申请' }]))
    chrome.omnibox.onInputEntered.addListener((text) => chrome.storage.local.set({ entered: text }))`
  installExtension(join(chrome, 'Default'), { name: '查词', omnibox: { keyword: 'cd' }, permissions: ['storage'], background: { service_worker: 'bg.js' }, action: { default_title: '查词', default_popup: 'p.html' } }, { 'bg.js': bg, 'p.html': '<!doctype html><meta charset="utf-8"><body style="width:120px;height:40px">查词</body>' })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page } = run
  try {
    await widen(run)
    await go(page, `${base}/plain`)
    await importAll(page)
    await page.keyboard.press('Escape')
    // 插件后台刚装上要起一会儿，起来以后它的监听才登记上（真用时装好到打字之间早过了这一会儿）
    await page.waitForTimeout(1500)
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.click()
    await addr.fill('cd app')
    const box = page.getByRole('listbox', { name: '查词' })
    await expect(box.getByRole('option')).toHaveText(['查词查词：app', 'apple · 苹果', 'apply · 申请'])
    await shotPart(box, 'chrome-ext-a-omnibox')
    await addr.press('ArrowDown')
    await expect(box.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true')
    await addr.press('Enter')
    await expect(box).toHaveCount(0)
    const pop = await openPopup(run, '查词')
    await expect.poll(() => ext(pop, `chrome.storage.local.get('entered').then((r) => r.entered ?? '')`)).toBe('apple')
    // 网页没跳走（关键词模式不当网址打开）
    expect(await guest(page, 'location.href')).toBe(`${base}/plain`)
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

test.describe('真的 Global Speed（CN_EXT_FIXTURES）', () => {
  test.skip(!GS_DIR || !existsSync(GS_DIR), '没有 ext-fixtures：CN_EXT_FIXTURES 指到放着 global-speed-3.4.124 的文件夹才跑')
  test.setTimeout(4 * 60_000)

  function chromeWithGs(): string {
    const root = fakeChrome()
    cpSync(GS_DIR, join(root, 'Default', 'Extensions', GS, '3.4.124_0'), { recursive: true })
    return root
  }

  test('导入 → 那排出它的图标 → 在它的设置里把本机网站加进「快捷键可用的网站」→ A 减 0.1、D 加 0.1、S 在 1 倍和刚才的速度间切、速度提示、输入框里不算、⌘ ⌥ 不算、iframe 里的也变；重开软件还在', async () => {
    const chrome = chromeWithGs()
    const userData = mkdtempSync(join(tmpdir(), 'cn-ud-'))
    let run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData })
    try {
      await widen(run)
      let { page } = run
      await go(page, `${base}/plain`)
      const panel = await importAll(page)
      const verdict = panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: /Global Speed/ }).getByTestId('verdict')
      await expect(verdict).toHaveText('能用')
      await expect(verdict).not.toContainText('用户脚本')
      await shotPart(panel, 'chrome-ext-a-gs-panel')
      await page.keyboard.press('Escape')
      const gs = bar(page).getByRole('button', { name: /Global Speed/ })
      await expect(gs).toBeVisible()
      // 它在 onInstalled 里写的默认设置有了（以前 Electron 不发 onInstalled，这里一直是空的，按键全不管用）
      await expect(gs.locator('.badge')).toHaveText('1.00', { timeout: 10_000 })

      // 右键 › 设置：中间开它的设置页；「快捷键可用的网站」里加上本机这个网站
      await gs.click({ button: 'right' })
      await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '设置' }).click()
      const opt = `webview[src="chrome-extension://${GS}/options.html"]`
      const inOpt = <T,>(code: string) => page.evaluate(([s, c]) => (document.querySelector(s!) as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c!), [opt, code]) as Promise<T>
      await expect.poll(() => inOpt<boolean>(`[...document.querySelectorAll('button')].some((b) => b.innerText.startsWith('URL 条件'))`), { timeout: 15_000 }).toBe(true)
      expect(await inOpt<string>(`document.body.innerText`)).toMatch(/KeyA[\s\S]*KeyS[\s\S]*KeyD/)
      await inOpt(`[...document.querySelectorAll('button')].find((b) => b.innerText.startsWith('URL 条件')).click(), true`)
      await page.waitForTimeout(500)
      const rows = await inOpt<number>(`document.querySelectorAll('input[type=text]').length`)
      // 「创建」加一行，在最后那个输入框里打本机网站（真打字：主进程往设置页送按键）
      await inOpt(`[...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === '创建').at(-1).click(), true`)
      await expect.poll(() => inOpt<number>(`document.querySelectorAll('input[type=text]').length`)).toBe(rows + 1)
      await inOpt(`(() => { const i = [...document.querySelectorAll('input[type=text]')].at(-1); i.focus(); i.select(); return true })()`)
      const optId = await page.evaluate((s) => (document.querySelector(s) as unknown as { getWebContentsId(): number }).getWebContentsId(), opt)
      await run.app.evaluate(({ webContents }, [id, text]) => {
        const wc = webContents.fromId(id as number)!
        for (const ch of text as string) wc.sendInputEvent({ type: 'char', keyCode: ch })
      }, [optId, base] as const)
      await page.waitForTimeout(800)
      await page.screenshot({ path: test.info().outputPath('gs-url-condition.png') })
      await expect
        .poll(() => inOpt<string>(`chrome.storage.local.get('g:keybindsUrlCondition').then((r) => JSON.stringify(r))`), { timeout: 10_000 })
        .toContain(base)

      // 本机网页：A / D / S
      await go(page, `${base}/plain`)
      await page.waitForTimeout(1000)
      expect(await rate(page)).toBe(1)
      for (const [k, want] of [['d', 1.1], ['d', 1.2], ['d', 1.3], ['a', 1.2], ['s', 1], ['s', 1.2], ['s', 1]] as const) {
        await press(run, k)
        await expect.poll(() => rate(page), { message: `按 ${k.toUpperCase()}` }).toBeCloseTo(want, 5)
      }
      // 速度提示：它画在网页最上层（关着的 shadow DOM 里，读不到），所以比画面：视频停住，按之前、刚按完、3 秒后各截一张网页
      await guest(page, `(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 1; return true })()`)
      await page.waitForTimeout(2500)
      const snap = async () => run.app.evaluate(async ({ webContents }, id) => (await webContents.fromId(id)!.capturePage()).toBitmap().toString('base64'), await wcId(page))
      const differ = (a: string, b: string) => {
        const x = Buffer.from(a, 'base64')
        const y = Buffer.from(b, 'base64')
        let n = 0
        for (let i = 0; i < Math.min(x.length, y.length); i += 4) if (Math.abs(x[i]! - y[i]!) + Math.abs(x[i + 1]! - y[i + 1]!) + Math.abs(x[i + 2]! - y[i + 2]!) > 30) n++
        return n
      }
      const before = await snap()
      await press(run, 's')
      await expect.poll(() => rate(page)).toBeCloseTo(1.2, 5)
      const during = await snap()
      await shotPart(web(page), 'chrome-ext-a-gs-speed')
      expect(differ(before, during), '按了以后网页上多了速度提示').toBeGreaterThan(200)
      await expect.poll(async () => differ(before, await snap()), { timeout: 6000, message: '速度提示自己收了' }).toBeLessThan(20)
      await guest(page, `document.querySelector('video').play(), true`)
      // 输入框里打字不算；按着 ⌘ / ⌥ 不算（⌥A 是软件自己的双语翻译）
      await guest(page, `document.getElementById('q').focus(), true`)
      await press(run, 'd')
      expect(await rate(page)).toBeCloseTo(1.2, 5)
      expect(await guest(page, `document.getElementById('q').value`)).toBe('d')
      await guest(page, `document.activeElement.blur(), true`)
      await press(run, 'd', ['meta'])
      await press(run, 'a', ['alt'])
      expect(await rate(page)).toBeCloseTo(1.2, 5)
      // 网页自己把速度改回 1：它又改回来（Global Speed 守着）
      await guest(page, `document.querySelector('video').playbackRate = 1, true`)
      await expect.poll(() => rate(page)).toBeCloseTo(1.2, 5)

      // iframe 里的视频（同源、跨域）一起变
      await go(page, `${base}/frame`)
      await page.waitForTimeout(1000)
      await press(run, 'd')
      const frames = async () =>
        run.app.evaluate(async ({ webContents }, id) => {
          const out: number[] = []
          for (const f of webContents.fromId(id)!.mainFrame.frames) out.push(Number(await f.executeJavaScript(`document.querySelector('video')?.playbackRate ?? -1`)))
          return out
        }, await wcId(page))
      await expect.poll(frames).toEqual([expect.closeTo(1.3, 5), expect.closeTo(1.3, 5)])

      // 重开软件：插件、它的设置（快捷键可用的网站）都还在
      await run.close()
      run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData })
      page = run.page
      await widen(run)
      await go(page, `${base}/plain`)
      await page.waitForTimeout(1000)
      await press(run, 'd')
      await expect.poll(() => rate(page)).toBeGreaterThan(1)
    } finally {
      await run.close()
      rmSync(chrome, { recursive: true, force: true })
      rmRoot(userData)
    }
  })

  test('声音：小窗里「捕获音频」→ 隐藏页面拿到这一页的声音在放，音高、音量增强改得动（CN_REAL_MEDIA=1）', async () => {
    test.skip(process.env.CN_REAL_MEDIA !== '1', '要真的媒体设备：CN_REAL_MEDIA=1')
    const chrome = chromeWithGs()
    const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_REAL_MEDIA: '1', CN_E2E_ARGS: '--autoplay-policy=no-user-gesture-required' })
    const { page, app } = run
    const logs: string[] = []
    await app.evaluate(({ app: a }) => {
      const g = globalThis as unknown as { cnLog: string[] }
      g.cnLog = []
      a.on('web-contents-created', (_e, wc) => wc.on('console-message', (ev: { message: string }) => g.cnLog.push(ev.message)))
    })
    try {
      await widen(run)
      await go(page, `${base}/audio`)
      await importAll(page)
      await page.keyboard.press('Escape')
      await go(page, `${base}/audio`)
      await guest(page, `document.getElementById('v').play(), true`)
      const pop = await openPopup(run, /Global Speed/)
      await pop.waitForTimeout(1500)
      // 右上角的喇叭（有 tabCapture 和 offscreen 才有）：声音那一页
      await pop.mouse.click(193, 14)
      await expect(pop.getByText('捕获音频', { exact: true })).toBeVisible()
      await pop.getByText('捕获音频', { exact: true }).click()
      const offscreen = () => app.evaluate(({ webContents }, id) => webContents.getAllWebContents().find((w) => w.getURL() === `chrome-extension://${id}/offscreen.html`)?.isCurrentlyAudible() ?? null, GS)
      await expect.poll(offscreen, { timeout: 10_000 }).toBe(true)
      const inputs = pop.locator('input[type=text], input:not([type])')
      await inputs.nth(0).fill('5')
      await inputs.nth(0).press('Enter')
      await inputs.nth(1).fill('3')
      await inputs.nth(1).press('Enter')
      await pop.waitForTimeout(1000)
      await pop.screenshot({ path: test.info().outputPath('gs-audio.png') })
      logs.push(...((await app.evaluate(() => (globalThis as unknown as { cnLog: string[] }).cnLog)) as string[]))
      expect(logs.join('\n')).not.toMatch(/NotFoundError|Error starting tab capture/)
      expect(await offscreen()).toBe(true)
    } finally {
      await run.close()
      rmSync(chrome, { recursive: true, force: true })
    }
  })
})
