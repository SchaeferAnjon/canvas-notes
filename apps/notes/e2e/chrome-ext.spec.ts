/**
 * 官方「画布笔记」Chrome 扩展程序（task-katl3）：自己的临时 Chromium（--load-extension，不碰用户的 Chrome）装上设置里「在 Finder 中显示」
 * 拷出来的那个文件夹，对着测试模式（CN_E2E=1，窗口不上屏）的画布笔记和本机假网页、假 YouTube 真点小窗：
 * 1. 设置 › Chrome 扩展程序三种状态（未安装 / 已安装未配对 / 已连接）；拷贝网址、在 Finder 中显示只记下；配对；没令牌、别的来源、别的 Host 一律被拒。
 * 2. 剪藏三种：整页和右栏网页内置剪藏逐字节一样（只有剪藏时间那一行不同）；选中的内容和右栏 ⌘S 剪的那一块一字不差；框选截图存进附件。
 * 3. 划线加想法：右栏「笔记」标签列出来；重开这页网页上标出来；图标小点；点小标、点「打开」在软件里打开那篇。
 * 4. 视频记下这一刻：时间点和画面写进笔记，笔记里点时间回到那一秒。
 * 5. 画布笔记没开：剪藏、划线、视频时刻进暂存，开软件后自动保存、暂存清空；库只读时保存失败留着，改回来以后再保存。
 * 6. 课程笔记小窗：本机假 Coursera（learn.example），目录在 Chrome 那一页里取，勾一项生成，画布笔记底栏出进度、做好一篇；设置里那一行跳到 设置 › Chrome 扩展程序。
 * CN_SHOTS=<文件夹> 时顺手截交付页的图（浅色、深色）。
 */
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import electronPath from 'electron'
import { launch, openNote, pane, rail, rmRoot, type Running } from './app'
import { ARTICLE_TITLE, type Chrome, freePort, openPopup, PARAS, selectPara as selectInChrome, startChrome, startSite } from './chrome-ext'
import { guest, openWeb, pressInPage, selectPara as selectInApp, web } from './clip-web'
import { COURSE_NAME, ORIGIN, routeCoursera, SLUG, startFakeCoursera } from './fixtures/fake-coursera'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { CHROME_EXT_ID, CHROME_EXT_ORIGIN } from '../src/shared/chrome-ext'

test.setTimeout(300_000)
// 找不到按钮别一直等下去
test.use({ actionTimeout: 15_000 })

const SHOTS = process.env.CN_SHOTS
/** 截图的浅深：CN_SHOTS_TONE=dark 时软件用石墨、Chrome 和小窗用深色（浅色是石白） */
const TONE = process.env.CN_SHOTS_TONE === 'dark' ? 'dark' : 'light'
const DARK = TONE === 'dark'
const skin = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'graphite' : 'stone', frame: 'b' } }))
}
let site: Awaited<ReturnType<typeof startSite>>
let video: Awaited<ReturnType<typeof startFakeVideoSite>>
test.beforeAll(async () => {
  site = await startSite()
  video = await startFakeVideoSite()
})
test.afterAll(async () => {
  await site.close()
  await new Promise<void>((r) => video.server.close(() => r()))
})

const dlg = (page: Page) => page.getByRole('dialog', { name: '设置' })
const screen = (run: { app: Running['app'] }) => run.app.evaluate(() => (globalThis as unknown as { cnScreen: string[] }).cnScreen.slice())
const read = (vault: string, f: string) => readFileSync(join(vault, f), 'utf8')
const inbox = (vault: string) => (existsSync(join(vault, '收件箱')) ? readdirSync(join(vault, '收件箱')).filter((f) => f.endsWith('.md')).sort() : [])

async function shotApp(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.waitForTimeout(300)
  const r = (await dlg(run.page).boundingBox())!
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, x) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(x)).toPNG().toString('base64'), { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(b64, 'base64'))
}
/** 画布笔记的主窗口（底栏「后台在做的事」点开的那一块在里面；生成时后台还有一个不显示的窗口，不截它） */
async function shotRegion(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.waitForTimeout(300)
  const win = await run.app.browserWindow(run.page)
  const b64 = await win.evaluate(async (w) => (await w.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(b64, 'base64'))
}
/** 小窗截它自己那一块（360 宽，和 Chrome 里点图标出来的一样大）；网页截可见的那一屏 */
async function shotPage(p: Page, name: string, popup = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await p.waitForTimeout(300)
  if (popup) await p.locator('.cx-pop').screenshot({ path: join(SHOTS, `${name}.png`) })
  else await p.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** Chrome 里的假 YouTube：视频跳到第 sec 秒（停着），等那一帧画得出来 */
async function seekTo(p: Page, sec: number) {
  await p.evaluate((t) => {
    const v = document.querySelector('video')!
    v.pause()
    v.currentTime = t
  }, sec)
  await expect.poll(() => p.evaluate(() => { const v = document.querySelector('video')!; return v.readyState >= 2 && !v.seeking ? Math.round(v.currentTime * 10) / 10 : -1 }), { timeout: 20_000 }).toBe(sec)
}

/** 设置 › Chrome 扩展程序 */
async function openChromeSettings(page: Page) {
  if (!(await dlg(page).isVisible())) await page.keyboard.press('Meta+Comma')
  await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: 'Chrome 扩展程序', exact: true }).click()
  await expect(dlg(page).getByRole('heading', { name: 'Chrome 扩展程序' })).toBeVisible()
}
const state = (page: Page) => dlg(page).getByTestId('chrome-state')

/** 设置里「在 Finder 中显示」：软件把扩展程序文件夹拷进设置目录，记下要在访达里选中的那个文件；返回文件夹 */
async function revealDir(run: Running): Promise<string> {
  await openChromeSettings(run.page)
  await dlg(run.page).getByRole('button', { name: '在 Finder 中显示' }).click()
  await expect.poll(async () => (await screen(run)).find((s) => s.startsWith('在访达中显示 '))).toBeTruthy()
  const file = (await screen(run)).find((s) => s.startsWith('在访达中显示 '))!.slice('在访达中显示 '.length)
  return dirname(file)
}

/** 起软件（测试实例用一个空闲的口），从设置里拿到扩展程序文件夹，起 Chromium 装上，小窗里点「配对」 */
async function setup(files: Record<string, string>, o: { dark?: boolean } = {}, env: Record<string, string> = {}): Promise<{ run: Running; port: number; dir: string; chrome: Chrome }> {
  const port = await freePort()
  const run = await launch(files, { CN_CHROME_EXT_PORT: String(port), CN_VIDEO_TEST_ORIGIN: video.base, CN_AI_FAKE: '1', ...env }, skin)
  const dir = await revealDir(run)
  await run.page.keyboard.press('Escape')
  const chrome = await startChrome(dir, port, { dark: DARK, ...o, videoOrigin: video.base })
  const p = await chrome.ctx.newPage()
  await p.goto(`${site.base}/article`)
  const pop = await openPopup(chrome, p, { dark: DARK })
  await expect(pop.getByTestId('cx-state')).toHaveAttribute('data-state', 'unpaired')
  await pop.getByRole('button', { name: '配对' }).click()
  await expect(pop.getByTestId('cx-state')).toHaveAttribute('data-state', 'connected')
  await pop.close()
  await p.close()
  return { run, port, dir, chrome }
}

const api = (port: number, path: string, o: { origin?: string; host?: string; token?: string; method?: string; body?: unknown } = {}) =>
  new Promise<number>((resolve) => {
    // node 的 fetch 不让改 Host：用 http 模块
    const http = require('node:http') as typeof import('node:http')
    const req = http.request({ host: '127.0.0.1', port, path, method: o.method ?? 'POST', headers: { ...(o.origin ? { Origin: o.origin } : {}), Host: o.host ?? `127.0.0.1:${port}`, ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}), 'Content-Type': 'application/json' } }, (res) => {
      res.resume()
      resolve(res.statusCode ?? 0)
    })
    req.on('error', () => resolve(-1))
    req.write(JSON.stringify(o.body ?? {}))
    req.end()
  })

test('设置 › Chrome 扩展程序：未安装 → 已安装未配对 → 配对后已连接；拷贝网址、在 Finder 中显示只记下；没令牌、别的来源、别的 Host 都被拒', async () => {
  const port = await freePort()
  const run = await launch({ '读书笔记.md': '# 读书笔记\n' }, { CN_CHROME_EXT_PORT: String(port) }, skin)
  let chrome: Chrome | null = null
  try {
    await openChromeSettings(run.page)
    await expect(state(run.page)).toHaveAttribute('data-state', 'none')
    await expect(state(run.page)).toHaveText('未安装')
    await expect(dlg(run.page).getByText('2. 打开开发者模式')).toBeVisible()
    // 为什么要「所有网站」这一项权限
    await expect(dlg(run.page).locator('[data-row="chSites"]')).toContainText('在所有网站上：重新打开网页时标出以前的划线，工具栏图标亮小点')
    await shotApp(run, `settings-none-${TONE}`)
    // 第一步：Chrome 不让别的应用打开 chrome:// 网址，拷贝到剪贴板（测试里只记下）
    await dlg(run.page).getByRole('button', { name: '拷贝网址' }).click()
    await expect.poll(() => screen(run)).toContain('拷贝 chrome://extensions')
    const dir = await revealDir(run)
    expect(dir).toBe(join(run.userData, 'Canvas Notes Web Clipper'))
    expect(existsSync(join(dir, 'manifest.json')) && existsSync(join(dir, 'sw.js')) && existsSync(join(dir, 'content.js'))).toBe(true)

    // 从这个文件夹装上：编号是写死的那个；敲过门以后设置里变「已安装，未配对」
    chrome = await startChrome(dir, port, { dark: DARK })
    expect(chrome.id).toBe(CHROME_EXT_ID)
    const p = await chrome.ctx.newPage()
    await p.goto(`${site.base}/article`)
    const pop = await openPopup(chrome, p, { dark: DARK })
    await expect(pop.getByTestId('cx-state')).toHaveAttribute('data-state', 'unpaired')
    await expect(state(run.page)).toHaveAttribute('data-state', 'knocked')
    await shotApp(run, `settings-knocked-${TONE}`)
    await shotPage(pop, `popup-unpaired-${TONE}`)

    // 没配对时什么都拿不到
    expect(await api(port, '/page', { origin: CHROME_EXT_ORIGIN, body: { url: `${site.base}/article` } })).toBe(401)
    expect(await api(port, '/hello', { origin: CHROME_EXT_ORIGIN, method: 'GET' })).toBe(405)
    // 配对：软件里问「允许」（测试模式下记下这一句、照允许）
    await pop.getByRole('button', { name: '配对' }).click()
    await expect(pop.getByTestId('cx-state')).toHaveAttribute('data-state', 'connected')
    await expect.poll(() => screen(run)).toContain('提示框：允许「画布笔记」Chrome 扩展程序连接？')
    await expect(state(run.page)).toHaveAttribute('data-state', 'paired')
    await expect(state(run.page)).toContainText('已连接')
    await shotApp(run, `settings-paired-${TONE}`)
    await shotPage(pop, `popup-connected-${TONE}`)

    // 令牌只在扩展程序的 storage 里；拿它试几种冒充
    const token = await chrome.sw.evaluate(async () => ((await (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<{ token: string }> } } } }).chrome.storage.local.get('token')).token))
    expect(token.length).toBeGreaterThan(30)
    const page = '/page'
    expect(await api(port, page, { origin: CHROME_EXT_ORIGIN, token })).toBe(200)
    expect(await api(port, page, { origin: CHROME_EXT_ORIGIN })).toBe(401)
    expect(await api(port, page, { origin: CHROME_EXT_ORIGIN, token: 'x'.repeat(43) })).toBe(401)
    expect(await api(port, page, { origin: 'http://evil.example', token })).toBe(403)
    expect(await api(port, page, { origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop', token })).toBe(403)
    expect(await api(port, page, { token })).toBe(403)
    expect(await api(port, page, { origin: CHROME_EXT_ORIGIN, token, host: `evil.example:${port}` })).toBe(403)
    expect(await api(port, '/save', { origin: 'http://evil.example', method: 'POST', body: { kind: 'sel', url: 'https://a.example', title: 'x', sel: { text: 'x' }, dest: null } })).toBe(403)
    // 普通网页里发：浏览器带上网页自己的来源，被拒
    const fromPage = await p.evaluate((u) => fetch(u, { method: 'POST', body: '{}' }).then((r) => r.status, () => -1), `http://127.0.0.1:${port}/pair`)
    expect([403, -1]).toContain(fromPage)
    expect((await screen(run)).filter((s) => s.startsWith('提示框：允许'))).toHaveLength(1)

    // 取消配对：令牌作废
    await dlg(run.page).getByRole('button', { name: '取消配对' }).click()
    await expect(state(run.page)).toHaveAttribute('data-state', 'knocked')
    expect(await api(port, page, { origin: CHROME_EXT_ORIGIN, token })).toBe(401)
    await pop.close()
  } finally {
    await chrome?.close()
    await run.close()
  }
})

test('剪藏三种：整页和右栏网页内置剪藏逐字节一样；选中的内容和右栏 ⌘S 剪的那一块一字不差；框选截图存进附件、来源回到这一页', async () => {
  const { run, chrome } = await setup({ '读书笔记.md': '# 读书笔记\n', '对照/说明.md': '# 说明\n' })
  const { page, vault } = run
  const url = `${site.base}/article`
  const moved = mkdtempSync(join(tmpdir(), 'cn-chrome-ref-'))
  try {
    // ① 先在软件右栏网页里用内置剪藏剪这一页（剪藏设置「没配过对的网站：放进收件箱」），存下这一份，挪出库
    await page.evaluate(() => window.cnPlugins.setSettings('clip', { unpaired: 'inbox' }))
    await openWeb(page, url)
    await web(page).locator('.wactions [data-plugin="clip"]').click()
    const clipPop = web(page).getByRole('dialog', { name: '剪藏', exact: true })
    await clipPop.getByRole('button', { name: /^剪藏这一页/ }).click()
    await expect.poll(() => inbox(vault)).toHaveLength(1)
    const name = inbox(vault)[0]!
    const stem = name.replace(/\.md$/, '')
    await expect.poll(() => existsSync(join(vault, '附件/收件箱', stem))).toBe(true)
    await page.waitForTimeout(800)
    const builtIn = read(vault, `收件箱/${name}`)
    const builtInImgs = readdirSync(join(vault, '附件/收件箱', stem)).map((f) => [f, readFileSync(join(vault, '附件/收件箱', stem, f))] as const)
    expect(builtIn).toContain('read-along:')
    expect(builtInImgs.length).toBe(1)
    renameSync(join(vault, `收件箱/${name}`), join(moved, name))
    renameSync(join(vault, '附件/收件箱', stem), join(moved, stem))
    // 软件那边认出这一篇没了（不再和网站配对）
    await expect.poll(() => page.evaluate(async (n) => (await window.cn.listNotes()).some((x) => x.path === `收件箱/${n}`), name)).toBe(false)

    // ② Chrome 里剪同一页：小窗「正文」→「剪藏这一页」，保存到收件箱（没配对时的默认）
    const p = await chrome.ctx.newPage()
    await p.goto(url)
    let pop = await openPopup(chrome, p, { dark: DARK })
    // 软件界面那边认出配对的那篇没了要一会儿（文件列表刷新）：没认出来时小窗写的还是那一篇，重开小窗
    for (let i = 0; i < 20 && (await pop.getByRole('combobox', { name: '保存到' }).locator('option:checked').textContent()) !== '收件箱'; i++) {
      await page.waitForTimeout(500)
      await pop.reload()
      await expect(pop.getByTestId('cx-state')).toBeVisible()
    }
    await expect(pop.getByRole('radio', { name: '正文' })).toHaveAttribute('aria-checked', 'true')
    await expect(pop.getByRole('combobox', { name: '保存到' })).toHaveValue('')
    await expect(pop.getByRole('combobox', { name: '保存到' }).locator('option:checked')).toHaveText('收件箱')
    await shotPage(pop, `popup-clip-${TONE}`)
    await pop.getByRole('button', { name: '剪藏这一页' }).click()
    await expect(pop.getByTestId('cx-said')).toHaveText(`已保存到《${stem}》`)
    await expect.poll(() => existsSync(join(vault, `收件箱/${name}`))).toBe(true)
    await page.waitForTimeout(800)
    const fromChrome = read(vault, `收件箱/${name}`)
    // 逐字节比：只有剪藏时间（created）那一行可以不同
    const noStamp = (s: string) => s.replace(/^created: .*$/m, 'created: <剪藏时间>')
    expect(noStamp(fromChrome)).toBe(noStamp(builtIn))
    expect(Buffer.from(fromChrome).length - Buffer.from(builtIn).length).toBe(Buffer.from(fromChrome.match(/^created: .*$/m)![0]).length - Buffer.from(builtIn.match(/^created: .*$/m)![0]).length)
    const chromeImgs = readdirSync(join(vault, '附件/收件箱', stem)).map((f) => [f, readFileSync(join(vault, '附件/收件箱', stem, f))] as const)
    expect(chromeImgs.map(([f]) => f)).toEqual(builtInImgs.map(([f]) => f))
    chromeImgs.forEach(([, b], i) => expect(b.equals(builtInImgs[i]![1])).toBe(true))
    // 和内置剪藏一样单独一次提交
    expect(execFileSync('git', ['-C', vault, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim()).toBe(`剪藏整页：${ARTICLE_TITLE} - 编的博客`)
    await pop.close()

    // ③ 选中的内容：软件右栏网页里 ⌘S 剪第二段（进配对的那篇末尾），Chrome 里选同一段剪进「对照」文件夹新建的一篇；两块一字不差
    await selectInApp(page, 'p2')
    await pressInPage(run, 'S', ['meta'])
    await expect.poll(() => read(vault, `收件箱/${name}`)).toContain(`> ${PARAS[1]}`)
    const appBlock = read(vault, `收件箱/${name}`).split('\n\n').find((b) => b.startsWith(`> ${PARAS[1]}`))!
    await selectInChrome(p, 'p2')
    pop = await openPopup(chrome, p, { dark: DARK })
    await expect(pop.getByRole('radio', { name: '选中的内容' })).toHaveAttribute('aria-checked', 'true')
    await pop.getByRole('combobox', { name: '保存到' }).selectOption({ label: '对照' })
    await pop.getByRole('button', { name: '剪藏选中的内容' }).click()
    await expect(pop.getByTestId('cx-said')).toHaveText(`已保存到《${stem}》`)
    await expect.poll(() => existsSync(join(vault, `对照/${name}`))).toBe(true)
    const chromeBlock = read(vault, `对照/${name}`).split('\n\n').find((b) => b.startsWith(`> ${PARAS[1]}`))!
    expect(chromeBlock).toBe(appBlock)
    expect(chromeBlock).toContain('#:~:text=')
    await pop.close()

    // ④ 选第一段不选去处：进这个网站配对的那篇（刚才选了「对照」那篇，就和它配成一对，和右栏网页里选了一篇一样）
    await selectInChrome(p, 'p1')
    pop = await openPopup(chrome, p, { dark: DARK })
    await expect(pop.getByRole('combobox', { name: '保存到' }).locator('option:checked')).toHaveText(`《${stem}》`)
    await pop.getByRole('button', { name: '剪藏选中的内容' }).click()
    await expect.poll(() => read(vault, `对照/${name}`)).toContain(`> ${PARAS[0]}`)
    await pop.close()

    // ⑤ 框选截图：小窗收起，在网页上拖一块，截那一块存进配对那篇的附件，来源回到这一页
    await p.evaluate(() => getSelection()!.removeAllRanges())
    pop = await openPopup(chrome, p, { dark: DARK })
    await pop.getByRole('radio', { name: '截图' }).click()
    await pop.getByRole('radio', { name: '框选' }).click()
    await shotPage(pop, `popup-shot-${TONE}`)
    await pop.getByRole('button', { name: '截图' }).click()
    await expect.poll(() => p.evaluate(() => { const c = document.getElementById('cn-ext-host')?.shadowRoot?.querySelector('.cover'); return c ? getComputedStyle(c).display : '' })).toBe('block')
    await p.bringToFront()
    const box = (await p.locator('h2').first().boundingBox())!
    await p.mouse.move(box.x, box.y - 4)
    await p.mouse.down()
    await p.mouse.move(box.x + 300, box.y + 90, { steps: 8 })
    await p.mouse.up()
    await expect.poll(() => read(vault, `对照/${name}`)).toMatch(/!\[\]\(\.\.\/附件\/对照\/[^)]+\.png\)/)
    const img = /!\[\]\(\.\.\/(附件\/对照\/[^)]+\.png)\)/.exec(read(vault, `对照/${name}`))![1]!
    const png = readFileSync(join(vault, decodeURI(img)))
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    // 框 300×94 CSS 像素：截出来的图宽高对得上（无头 Chromium 的 dpr 是 1）
    expect(png.readUInt32BE(16)).toBe(300)
    await expect.poll(() => p.evaluate(() => document.getElementById('cn-ext-host')?.shadowRoot?.querySelector('.tip')?.textContent ?? '')).toBe(`已保存到《${stem}》`)
  } finally {
    await chrome.close()
    await run.close()
    rmRoot(moved)
  }
})

test('划线加想法：右栏「笔记」标签列出来；重开这页网页上标出来；图标亮小点；点小标、小窗里点「打开」在软件里打开那篇', async () => {
  const { run, chrome } = await setup({ '读书笔记.md': '# 读书笔记\n' })
  const { page, vault } = run
  const url = `${site.base}/article`
  try {
    const p = await chrome.ctx.newPage()
    await p.goto(url)
    await selectInChrome(p, 'p3')
    let pop = await openPopup(chrome, p, { dark: DARK })
    await expect(pop.locator('.cx-quote')).toContainText('多头注意力')
    await pop.getByRole('textbox', { name: '想法' }).fill('像几组人分别看同一句话')
    await shotPage(pop, `popup-line-${TONE}`)
    await pop.getByRole('button', { name: '划线', exact: true }).click()
    await expect(pop.getByTestId('cx-said')).toContainText('已保存到《')
    const note = `收件箱/${inbox(vault)[0]}`
    const md = read(vault, note)
    expect(md).toMatch(new RegExp(`> ${PARAS[2]}\\n—— \\[查询、键和值 · [^\\]]+\\]\\(${url.replace(/[.]/g, '\\.')}#:~:text=[^)]+\\)\\n\\n像几组人分别看同一句话`))
    expect(md).toContain(`read-along: ${site.base}/`)
    await pop.close()

    // 软件里：右栏网页开这一页，「笔记」标签列出这一条
    await openWeb(page, url)
    await rail(page).getByRole('button', { name: /^笔记/ }).click()
    const notes = page.getByRole('complementary', { name: '笔记', exact: true })
    await expect(notes.getByTestId('web-note')).toHaveCount(1)
    await expect(notes.getByTestId('web-note').first()).toContainText('多头注意力')

    // 重开这一页：网页上那一段标出来（点线、小标），工具栏图标亮小点
    await p.reload()
    await expect.poll(() => p.evaluate(() => document.getElementById('cn-mark-host')?.shadowRoot?.querySelectorAll('.mk').length ?? 0), { timeout: 15_000 }).toBe(1)
    expect(await p.evaluate(() => document.getElementById('cn-mark-host')!.shadowRoot!.querySelectorAll('.u').length)).toBeGreaterThan(0)
    const tabId = await chrome.sw.evaluate(async (u) => (await (globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<{ id: number; url: string }[]> } } }).chrome.tabs.query({})).find((t) => t.url === u)!.id, url)
    await expect.poll(() => chrome.sw.evaluate((id) => (globalThis as unknown as { chrome: { action: { getBadgeText(o: object): Promise<string> } } }).chrome.action.getBadgeText({ tabId: id }), tabId)).toBe('•')
    await shotPage(p, `page-marked-${TONE}`, false)
    // 点小标：软件里打开那一篇
    await p.evaluate(() => (document.getElementById('cn-mark-host')!.shadowRoot!.querySelector('.mk') as HTMLElement).click())
    await expect.poll(() => screen(run)).toContain(`Chrome 扩展程序打开 ${note}`)
    await expect(page.getByTestId('tab-on')).toContainText(note.split('/').pop()!.replace(/\.md$/, ''))

    // 小窗里「这一页的笔记」：点「打开」
    pop = await openPopup(chrome, p, { dark: DARK })
    await expect(pop.getByTestId('cx-notes')).toContainText(note.split('/').pop()!.replace(/\.md$/, ''))
    await shotPage(pop, `popup-noted-${TONE}`)
    await pop.getByTestId('cx-notes').getByRole('button', { name: '打开' }).click()
    await expect.poll(async () => (await screen(run)).filter((s) => s === `Chrome 扩展程序打开 ${note}`).length).toBe(2)

    // 没剪过的页：没有小点、不放网页脚本
    const other = await chrome.ctx.newPage()
    await other.goto(`${site.base}/article?b=1`)
    await other.waitForTimeout(1500)
    expect(await other.evaluate(() => !!document.getElementById('cn-mark-host'))).toBe(false)
  } finally {
    await chrome.close()
    await run.close()
  }
})

test('视频「记下这一刻」：时间点和画面写进笔记（和视频栏记下这一刻同一种写法），笔记里点时间回到那一秒', async () => {
  const { run, chrome } = await setup({ '读书笔记.md': '# 读书笔记\n' })
  const { page, vault } = run
  try {
    const p = await chrome.ctx.newPage()
    await p.goto(`${video.base}/watch?v=${FAKE_VIDEO_ID}`)
    await seekTo(p, 12)
    const pop = await openPopup(chrome, p, { dark: DARK })
    await shotPage(pop, `popup-video-${TONE}`)
    await pop.getByRole('button', { name: '记下' }).click()
    await expect(pop.getByTestId('cx-said')).toHaveText('已保存到《Linear transformations and matrices》')
    const note = '收件箱/Linear transformations and matrices.md'
    const md = read(vault, note)
    expect(md).toContain(`视频: ${video.base}/watch?v=${FAKE_VIDEO_ID}`)
    expect(md).toContain(`<!-- video video=youtube:${FAKE_VIDEO_ID} -->`)
    expect(md).toContain(`<!-- moment video=youtube:${FAKE_VIDEO_ID} t=12 -->`)
    expect(md).toContain(`![00:12](../附件/视频/youtube-${FAKE_VIDEO_ID}/00-12.jpg)`)
    expect(md).toMatch(/\[▶ 00:12 · Linear transformations and matrices\]\([^)]*t=12/)
    const jpg = readFileSync(join(vault, `附件/视频/youtube-${FAKE_VIDEO_ID}/00-12.jpg`))
    expect(jpg[0]).toBe(0xff)
    expect(jpg[1]).toBe(0xd8)
    expect(execFileSync('git', ['-C', vault, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim()).toBe('视频：记下 00:12《Linear transformations and matrices》→ 收件箱')
    await pop.close()

    // 软件里打开那篇，点时间：右栏打开这个视频、跳到第 12 秒
    await openNote(page, 'Linear transformations and matrices')
    const m = pane(page).locator('[data-part="时刻块"]')
    await expect(m).toBeVisible()
    await m.locator('.vpill').click()
    await expect(web(page)).toBeVisible()
    await expect.poll(async () => Math.round(Number(await guest(page, 'document.querySelector("video") ? document.querySelector("video").currentTime : -1'))), { timeout: 20_000 }).toBe(12)
  } finally {
    await chrome.close()
    await run.close()
  }
})

test('画布笔记没开：剪藏、划线、视频时刻进暂存（小窗写「待保存 · 3」），打开软件后自动保存、暂存清空；库只读时保存失败的留着，改回来再保存', async () => {
  const { run, port, chrome } = await setup({ '读书笔记.md': '# 读书笔记\n' })
  const { vault, userData, trash } = run
  const root = dirname(vault)
  let again: Awaited<ReturnType<typeof electron.launch>> | null = null
  try {
    await run.close({ keep: true })
    const p = await chrome.ctx.newPage()
    await p.goto(`${site.base}/article`)
    await selectInChrome(p, 'p1')
    let pop = await openPopup(chrome, p, { dark: DARK })
    await expect(pop.getByTestId('cx-state')).toHaveAttribute('data-state', 'offline')
    await expect(pop.getByTestId('cx-offline')).toBeVisible()
    await pop.getByRole('button', { name: '剪藏选中的内容' }).click()
    await expect(pop.getByTestId('cx-said')).toHaveText('已加入待保存：画布笔记打开后自动保存')
    await selectInChrome(p, 'p3')
    await pop.reload()
    await expect(pop.locator('.cx-quote')).toContainText('多头注意力')
    await pop.getByRole('textbox', { name: '想法' }).fill('离线时写的想法')
    await pop.getByRole('button', { name: '划线', exact: true }).click()
    await expect(pop.getByTestId('cx-said')).toHaveText('已加入待保存：画布笔记打开后自动保存')
    await pop.close()
    const v = await chrome.ctx.newPage()
    await v.goto(`${video.base}/watch?v=${FAKE_VIDEO_ID}`)
    await seekTo(v, 6)
    pop = await openPopup(chrome, v, { dark: DARK })
    await pop.getByRole('button', { name: '记下' }).click()
    await expect(pop.getByTestId('cx-said')).toHaveText('已加入待保存：画布笔记打开后自动保存')
    await pop.reload()
    await expect(pop.getByTestId('cx-pending')).toHaveText('待保存 · 3')
    await shotPage(pop, `popup-offline-${TONE}`)
    // 「打开画布笔记」：用 canvas-notes:// 叫起软件（测试里只记下）
    await chrome.sw.evaluate(() => ((self as unknown as { cnOpenApp: (u: string) => void; opened: string[] }).opened = []))
    await chrome.sw.evaluate(() => ((self as unknown as { cnOpenApp: (u: string) => void; opened: string[] }).cnOpenApp = (u) => (self as unknown as { opened: string[] }).opened.push(u)))
    await pop.getByRole('button', { name: '打开画布笔记' }).click()
    await expect.poll(() => chrome.sw.evaluate(() => (self as unknown as { opened: string[] }).opened)).toEqual(['canvas-notes://open'])
    // 网页上暂存的划线也标出来
    await p.reload()
    await expect.poll(() => p.evaluate(() => document.getElementById('cn-mark-host')?.shadowRoot?.querySelectorAll('.mk').length ?? 0), { timeout: 15_000 }).toBeGreaterThan(0)
    await pop.close()
    expect(inbox(vault)).toEqual([])

    // 库只读：软件开着，保存失败（暂存留着、记下原因）
    const ro = (on: boolean) => execFileSync('chmod', ['-R', on ? 'a-w' : 'u+w', vault])
    ro(true)
    const env = { ...process.env, CN_VAULT: vault, CN_USER_DATA: userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: trash, CN_ICLOUD_CONTAINER: join(root, 'icloud'), CN_CHROME_EXT_PORT: String(port), CN_VIDEO_TEST_ORIGIN: video.base, CN_AI_FAKE: '1' }
    again = await electron.launch({ executablePath: electronPath as unknown as string, args: [join(__dirname, '../out/main/index.js')], env })
    const page = await again.firstWindow()
    await expect(page.locator('.vault b')).toHaveText('测试库')
    pop = await openPopup(chrome, p, { dark: DARK })
    await expect(pop.getByTestId('cx-state')).toHaveAttribute('data-state', 'connected')
    await expect.poll(async () => (await chrome.sw.evaluate(async () => ((await (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<{ queue: { tries: number }[] }> } } } }).chrome.storage.local.get('queue')).queue))).every((x) => x.tries >= 1), { timeout: 60_000 }).toBe(true)
    await pop.reload()
    await expect(pop.getByTestId('cx-pending')).toHaveText('待保存 · 3')
    expect(inbox(vault)).toEqual([])

    // 改回可写：下一次（小窗打开时、每 30 秒）自动保存进库，暂存清空
    ro(false)
    await pop.reload()
    await expect.poll(async () => (await chrome.sw.evaluate(async () => ((await (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<{ queue: unknown[] }> } } } }).chrome.storage.local.get('queue')).queue ?? []))).length, { timeout: 70_000 }).toBe(0)
    await pop.reload()
    await expect(pop.getByTestId('cx-pending')).toHaveCount(0)
    const files = inbox(vault)
    expect(files).toEqual(expect.arrayContaining([`${ARTICLE_TITLE}.md`, 'Linear transformations and matrices.md']))
    const art = read(vault, `收件箱/${files.find((f) => f.startsWith(ARTICLE_TITLE))}`)
    expect(art).toContain(`> ${PARAS[0]}`)
    expect(art).toContain(`> ${PARAS[2]}`)
    expect(art).toContain('离线时写的想法')
    expect(read(vault, '收件箱/Linear transformations and matrices.md')).toContain(`<!-- moment video=youtube:${FAKE_VIDEO_ID} t=6 -->`)
    await pop.close()
  } finally {
    try {
      execFileSync('chmod', ['-R', 'u+w', vault])
    } catch {
      // 库已经没了
    }
    await chrome.close()
    await again?.close()
    rmRoot(root)
  }
})

test('课程笔记小窗：Chrome 小窗里画同一个组件；课程目录在 Chrome 那一页里取（带着 Chrome 里的登录）交给画布笔记认；勾一项点生成，画布笔记底栏出进度、做好一篇，小窗里那一项变「已生成」；课程笔记设置里那一行跳到 设置 › Chrome 扩展程序', async () => {
  // 本机假 Coursera（learn.example）：Chrome 和画布笔记都把 https://learn.example 交给它；Chrome 里带一个假的登录 cookie
  const coursera = await startFakeCoursera()
  // 假 AI 写一篇等 5 秒：小窗、底栏的「正在生成」看得到、截得到
  const { run, chrome } = await setup({ '读书笔记.md': '# 读书笔记\n' }, {}, { CN_COURSERA_TEST_ORIGIN: ORIGIN, CN_COURSE_FAKE_MS: '5000' })
  const { page, vault } = run
  const fromChrome: { path: string; cookie: string }[] = []
  try {
    await routeCoursera(run.app, coursera.base)
    await chrome.ctx.addCookies([{ name: 'CAUTH', value: 'chrome-login', domain: 'learn.example', path: '/', secure: true, httpOnly: true }])
    await chrome.ctx.route(`${ORIGIN}/**`, async (route) => {
      const u = new URL(route.request().url())
      fromChrome.push({ path: u.pathname, cookie: (await route.request().allHeaders()).cookie ?? '' })
      await route.fulfill({ response: await route.fetch({ url: coursera.base + u.pathname + u.search }) })
    })
    const p = await chrome.ctx.newPage()
    await p.goto(`${ORIGIN}/learn/${SLUG}/home/week/2`)
    const pop = await openPopup(chrome, p, { dark: DARK })
    // 认出这门课：按周列出，这一页是第 2 周（视频 15、Notebook 6；测验另写），这一周没生成的都勾着
    await expect(pop.getByTestId('course-panel')).toBeVisible()
    await expect(pop.getByTestId('course-info')).toContainText(COURSE_NAME)
    await expect(pop.getByTestId('course-info')).toContainText('learn.example')
    await expect(pop.locator('.cnc-week')).toHaveCount(4)
    await expect(pop.locator('.cnc-week[data-week="2"] .cnc-item')).toHaveCount(21)
    await expect(pop.locator('.cnc-week[data-week="2"] .cnc-quiz')).toHaveText('另有 4 个测验')
    await expect(pop.getByTestId('course-count')).toHaveText('已选 21 项')
    await shotPage(pop, `popup-course-open-${TONE}`)
    // 目录接口是在 Chrome 那一页里取的（带着 Chrome 里的登录 cookie），画布笔记自己没去取
    const mats = <T extends { path: string }>(l: T[]) => l.filter((r) => r.path.startsWith('/api/onDemandCourseMaterials.v2'))
    expect(mats(fromChrome).length).toBeGreaterThan(0)
    expect(mats(fromChrome).every((r) => r.cookie.includes('CAUTH=chrome-login'))).toBe(true)
    expect(coursera.requests.filter((r) => r.startsWith('/api/onDemandCourseMaterials.v2'))).toHaveLength(mats(fromChrome).length)

    // 勾一项：第 2 周先全不选，再勾上「Alternatives to the sigmoid activation」
    await pop.getByRole('checkbox', { name: 'Week 2', exact: true }).click()
    await expect(pop.getByTestId('course-count')).toHaveText('已选 0 项')
    const title = 'Alternatives to the sigmoid activation'
    await pop.getByRole('checkbox', { name: title, exact: true }).click()
    await expect(pop.getByTestId('course-count')).toHaveText('已选 1 项')
    await expect(pop.getByTestId('course-est')).toContainText('视频 5 分钟')
    await shotPage(pop, `popup-course-${TONE}`)
    await pop.locator('.cnc-go').click()

    // 画布笔记里：底栏「后台在做的事」出这一件，点开是这一项在做到哪一步
    const job = page.locator('.status').getByText(/^课程笔记 0 \/ 1/)
    await expect(job).toBeVisible({ timeout: 20_000 })
    await job.click()
    await expect(page.getByTestId('course-job-detail')).toContainText(title)
    await shotRegion(run, `app-course-progress-${TONE}`)
    // Chrome 小窗里同一件：正在生成、暂停、停止
    await expect(pop.getByTestId('course-run')).toContainText('正在生成 0 / 1', { timeout: 10_000 })
    // 小窗最高 600（Chrome 定的）：暂停、停止不用滚就看得到
    for (const name of ['暂停', '停止']) await expect(pop.getByTestId('course-run').getByRole('button', { name })).toBeInViewport({ ratio: 1 })
    await shotPage(pop, `popup-course-run-${TONE}`)

    // 做好一篇：写在库里这门课的文件夹，小窗里那一项变「已生成」
    const file = join(vault, '课程', COURSE_NAME, 'Week 2', `03 ${title}.md`)
    await expect.poll(() => existsSync(file), { timeout: 90_000 }).toBe(true)
    expect(read(vault, `课程/${COURSE_NAME}/Week 2/03 ${title}.md`)).toContain(`course-item: coursera:${SLUG}:`)
    const row = pop.locator('.cnc-item', { has: pop.getByText(title, { exact: true }) })
    await expect(row.locator('.st.ok')).toHaveText('已生成', { timeout: 10_000 })
    await expect(pop.getByTestId('course-run')).toHaveCount(0)
    // 生成过这一项、什么都没勾：这一周还有 20 项没生成，写「未选择任何项」，不说都生成了；没有能点的生成按钮
    await expect(pop.getByTestId('course-empty')).toHaveText('未选择任何项')
    await expect(pop.locator('.cnc-go')).toHaveCount(0)
    await shotPage(pop, `popup-course-done-${TONE}`)
    // 点名字：在画布笔记里打开那一篇（测试里记下打开了哪篇）
    await row.getByRole('button', { name: title }).click()
    await expect.poll(() => screen(run)).toContain(`Chrome 扩展程序打开 课程/${COURSE_NAME}/Week 2/03 ${title}.md`)
    // 画布笔记里打开的那一篇：每段的关键画面整张显示（不裁到 220 高）
    const frame = page.locator('.cm-image img.keyframe').first()
    await expect(frame).toBeVisible()
    if (SHOTS) {
      await frame.scrollIntoViewIfNeeded()
      await shotRegion(run, `app-course-note-${TONE}`)
      // 修前的样子：同一篇拿掉整张显示的样子（普通图裁到 220 高）
      await page.evaluate(() => document.querySelectorAll('.cm-image img.keyframe').forEach((x) => x.classList.remove('keyframe')))
      await shotRegion(run, `app-course-note-before-${TONE}`)
      await page.evaluate(() => document.querySelectorAll('.cm-image img[alt]').forEach((x) => /^\d{1,2}:\d{2}$/.test(x.getAttribute('alt') ?? '') && x.classList.add('keyframe')))
    }
    await pop.close()

    // 课程笔记的设置整页 › 关于：「Chrome 扩展程序」那一行的链接跳到 设置 › Chrome 扩展程序
    if (await page.getByTestId('course-job-detail').isVisible()) await page.keyboard.press('Escape')
    await page.keyboard.press('Meta+Comma')
    await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '插件', exact: true }).click()
    await dlg(page).getByRole('button', { name: '课程笔记 设置' }).first().click()
    const set = page.getByRole('dialog', { name: '课程笔记', exact: true })
    await set.getByRole('navigation').getByRole('button', { name: '关于' }).click()
    await set.getByRole('button', { name: '打开 设置 › Chrome 扩展程序' }).click()
    await expect(dlg(page).getByRole('heading', { name: 'Chrome 扩展程序' })).toBeVisible()
    await expect(state(page)).toHaveAttribute('data-state', 'paired')
  } finally {
    await chrome.close()
    await run.close()
    await new Promise<void>((r) => coursera.server.close(() => r()))
  }
})
