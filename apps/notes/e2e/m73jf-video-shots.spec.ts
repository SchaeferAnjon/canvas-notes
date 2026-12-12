// 交付页截图（task-0cdg7「视频」插件，从 task-m73jf「视频和翻译」那份改来）：CN_SHOTS=<目录> 时才跑。浅色（樱花）、深色（墨夜），右栏 380 宽和网页占满。
// 截：视频页点图标先出的小窗（有时刻、字幕在翻）、从小窗开视频条、不是视频页的小窗、设置整页六页。
// 网站名照设计页编的：Chromium 走本机一个小代理（CN_E2E_ARGS 的 --proxy-server），代理按网址里的网站名转给本机的两个假网站
// （tube.example 视频站、deeplearn.example 文章站），别的网站一律 404（测试里本来也不对外连）。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, openNote, rail, type Running } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { pairWith } from './pair-web'

const DIR = process.env.CN_SHOTS
test.skip(!DIR, '只在截交付页的图时跑')

let video: Server
let vport = 0
let site: Server
let aport = 0
let proxy: Server
let pport = 0
test.beforeAll(async () => {
  const v = await startFakeVideoSite()
  video = v.server
  vport = Number(new URL(v.base).port)
  site = createServer((_req, res) =>
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><title>Backpropagation, one step at a time</title>
      <body style="font:16px/1.6 Georgia,serif;padding:22px 26px;max-width:720px;color:#222;background:#fff">
      <div style="color:#888;font:13px system-ui">Chapter 2 · Calculus</div>
      <h1 style="font-size:28px;line-height:1.2">Backpropagation, one step at a time</h1>
      <div style="color:#888;font:13px system-ui">By J. Rivera · Mar 3, 2026 · 9 min read</div>
      <p>Backpropagation is nothing more than the chain rule applied over and over, from the loss back to every weight. Once you see the graph, the algebra writes itself.</p>
      <div style="height:120px;border-radius:8px;background:linear-gradient(135deg,#e8eefc,#f6e8fc)"></div>
      <p>Each node stores two things on the forward pass: its output and the local derivative of that output with respect to its inputs. On the backward pass we multiply them together, edge by edge.</p>
      <p>That is why training is roughly twice the cost of inference: one sweep forward, one sweep back.</p></body></html>`),
  )
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
  aport = (site.address() as { port: number }).port
  proxy = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    const port = u.hostname === 'tube.example' ? vport : u.hostname === 'deeplearn.example' ? aport : 0
    if (!port) return res.writeHead(404).end()
    const up = request({ host: '127.0.0.1', port, path: u.pathname + u.search, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers)
      r.pipe(res)
    })
    up.on('error', () => res.writeHead(502).end())
    req.pipe(up)
  })
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r))
  pport = (proxy.address() as { port: number }).port
})
test.afterAll(() => {
  video?.close()
  site?.close()
  proxy?.close()
})

const VBASE = () => 'http://tube.example'
const ART = () => 'http://deeplearn.example/backprop'
const pac = () => `--proxy-server=http://127.0.0.1:${pport}`
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const icon = (page: Page) => web(page).locator('[data-plugin="video"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '视频', exact: true })

function prepare(skin: string) {
  return (vault: string) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
  }
}

/** 截图用主窗口自己的 capturePage（网页那一格是 webview，这样截得到网页里的字），按要截的那块裁 */
async function shot(run: Running, name: string, what: 'web' | 'window' | 'dialog' = 'web') {
  const page = run.page
  mkdirSync(DIR!, { recursive: true })
  await page.waitForTimeout(500)
  const el = what === 'web' ? web(page) : what === 'dialog' ? page.getByRole('dialog', { name: '视频', exact: true }) : null
  const box = el ? await el.boundingBox() : null
  const rect = box ? { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) } : undefined
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toPNG().toString('base64'), rect)
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
}

async function go(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  await page.waitForTimeout(2500)
  await nudge(page)
}

/** 测试窗口不上屏，静止的网页有时不重画：滚一下再滚回来，截图里才有网页的字 */
async function nudge(page: Page) {
  await page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript('scrollBy(0, 1); new Promise((r) => requestAnimationFrame(() => { scrollBy(0, -1); r(0) }))').catch(() => null))
  await page.waitForTimeout(300)
}

async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) return icon(page).click()
  await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '视频' }).click()
}

/** 网页占满 / 还原：「⋯」里那一项（焦点在网页里时 ⌃⌘\\ 归网页） */
async function full(page: Page) {
  await web(page).getByRole('button', { name: '更多', exact: true }).click()
  await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^(网页占满|还原)/ }).click()
  await page.waitForTimeout(400)
}

for (const [skin, tone] of [
  ['sakura', 'light'],
  ['ink', 'dark'],
] as const) {
  test(`截图 ${tone}`, async () => {
    test.setTimeout(240_000)
    // launch 从测试进程的环境里读 Chromium 开关
    process.env.CN_E2E_ARGS = pac()
    const run: Running = await launch(
      { '线性代数 学习笔记.md': '# 线性代数 学习笔记\n\n矩阵就是两个落点。\n' },
      { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: VBASE(), CN_E2E_VIDEO_TOOLS: 'hidden' },
      prepare(skin),
    )
    const { page } = run
    try {
      await pairWith(run, '线性代数 学习笔记.md', `${VBASE()}/watch?v=${FAKE_VIDEO_ID}`)
      await openNote(page, '线性代数 学习笔记')

      // 视频页 · 380：打开时没有视频条；记两个时刻（⌥S，视频条收着时照样记下并把它调出来），再收起视频条
      await go(page, `${VBASE()}/watch?v=${FAKE_VIDEO_ID}`)
      await page.waitForTimeout(2500)
      await shot(run, `${tone}-vid-380`)
      for (const at of [3.2, 9.5]) {
        await page.evaluate((t) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(`document.querySelector('video').currentTime=${t}`), at)
        await page.waitForTimeout(400)
        await page.keyboard.press('Alt+KeyS')
        await page.waitForTimeout(1200)
      }
      if (await strip(page).count()) await strip(page).getByRole('button', { name: '隐藏视频条' }).click()
      await page.keyboard.press('Escape')
      await nudge(page)

      // 点图标：先出小窗
      await clickIcon(page)
      await expect(pop(page)).toBeVisible()
      await shot(run, `${tone}-vid-pop-380`)
      // 小窗里开视频条
      await pop(page).getByRole('button', { name: /^显示视频条/ }).click()
      await expect(strip(page)).toBeVisible()
      await shot(run, `${tone}-vid-pop-on-380`)
      await page.keyboard.press('Escape')
      await shot(run, `${tone}-vid-on-380`)

      // 网页占满
      await full(page)
      await page.waitForTimeout(800)
      await clickIcon(page)
      await shot(run, `${tone}-vid-pop-full`)
      await page.keyboard.press('Escape')

      // 不是视频页
      await go(page, ART())
      await clickIcon(page)
      await shot(run, `${tone}-art-pop-full`)
      await page.keyboard.press('Escape')
      await full(page)
      await page.waitForTimeout(600)
      await clickIcon(page)
      await shot(run, `${tone}-art-pop-380`)

      // 设置整页六页
      await pop(page).getByRole('button', { name: '视频 设置' }).click()
      const set = page.getByRole('dialog', { name: '视频', exact: true })
      const nav = set.getByRole('navigation')
      for (const [name, id] of [
        ['视频条', 'tools'],
        ['字幕', 'subs'],
        ['记下这一刻', 'moment'],
        ['框一块问', 'ask'],
        ['快捷键', 'keys'],
        ['关于', 'about'],
      ] as const) {
        await nav.getByRole('button', { name, exact: true }).click()
        await expect(set.getByTestId('settings-head').locator('h2')).toHaveText(name)
        await shot(run, `${tone}-set-${id}`, 'dialog')
      }
      await page.keyboard.press('Escape')
    } finally {
      await run.close()
    }
  })
}
