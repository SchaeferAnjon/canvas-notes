/**
 * 竖排标签的悬停卡（task-g69za，用户 0.5.21：「当我把鼠标滑到图 1 框住的地方时 图 2 就会出现这个东西完全挡住」，照 Chrome 的标签悬停卡）：
 * - 标签条收起只露图标时：停 0.3 秒，标签条右边（网页那一格里）出一张卡，只写标题和网站，不写带追踪参数的整条网址；移走就没了；
 * - 停住弹出、固定展开时：名字看得见的那一行不出；名字被省略号截断的那一行停 1.3 秒才出，也在标签条右边，不盖住列表；
 * - 右栏 380、520、网页占满三种宽度各一遍。网页是本机假的（Chromium 走本机代理，video.example、docs.example 两个网站名），网址带长追踪参数。
 * CN_SHOTS=<目录> 时截交付页的图；CN_SHOTS_KIND=before 拿修前的开发版截，只截不查。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail, type Running, widenRight } from './app'

const LONG = '82 直观上对大间隔的理解：支持向量机为什么要把路修得尽量宽_哔哩哔哩_video'
const TRACK = '?spm_id_from=333.788.videopod.episodes&vd_source=420ddc4aa5a16bfac072c38acf954a28&p=2'
const TABS = [
  { id: 'w0', url: `http://video.example/video/BV1Fa411k7Pw/${TRACK}`, title: LONG },
  { id: 'w1', url: `http://docs.example/svm/intro?utm_source=newsletter&utm_medium=email&utm_campaign=winter`, title: '支持向量机入门' },
  { id: 'w2', url: `http://video.example/video/BV1xx411c7mD/${TRACK}`, title: '核函数' },
]

let site: Server
let proxy: Server
let pport = 0
test.beforeAll(async () => {
  site = createServer((req, res) => {
    const t = TABS.find((x) => new URL(x.url).pathname === new URL(req.url ?? '/', 'http://x').pathname)?.title ?? '编的网页'
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><title>${t}</title><body style="margin:0;padding:24px;font:15px/1.7 sans-serif;color:#222;background:#fff"><h1 style="font-size:22px">${t}</h1><p>${'编的正文，用来看悬停卡放在哪。'.repeat(40)}</p>`)
  })
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
  const sport = (site.address() as { port: number }).port
  // 网站名照编的写：Chromium 走这个本机代理，代理只认 video.example、docs.example，转给上面那个假网站，别的一律 404（不对外连）
  proxy = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    if (u.hostname !== 'video.example' && u.hostname !== 'docs.example') return res.writeHead(404).end()
    const up = request({ host: '127.0.0.1', port: sport, path: u.pathname + u.search, method: req.method, headers: req.headers }, (r) => {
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
  site?.close()
  proxy?.close()
})

const SHOTS = process.env.CN_SHOTS
const BEFORE = process.env.CN_SHOTS_KIND === 'before'
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).locator('nav.vt')
const tab = (page: Page, i: number) => strip(page).getByRole('tablist', { name: '标签页' }).getByRole('tab').nth(i)
const tip = (page: Page) => page.getByTestId('tooltip')
const box = async (l: Locator) => (await l.boundingBox())!

async function start(skin: string): Promise<Running> {
  process.env.CN_E2E_ARGS = `--proxy-server=http://127.0.0.1:${pport}`
  const run = await launch({ 'a.md': '# a\n' }, {}, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
  })
  await run.page.setViewportSize({ width: 1440, height: 900 })
  const { page } = run
  await page.evaluate((t) => localStorage.setItem('cn.webtabs', JSON.stringify({ tabs: t, active: 'w1', owners: {} })), TABS)
  await page.reload()
  await page.locator('.vault b').waitFor()
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  await expect(strip(page)).toBeVisible()
  await expect(strip(page).getByRole('tab')).toHaveCount(3)
  return run
}

/** 网页栏多宽：380（右栏默认）、520（拉宽）、full（网页占满，「⋯」里那一项） */
async function widthTo(page: Page, w: 380 | 520 | 'full') {
  if (w === 'full') return full(page, true)
  for (let k = 0; k < 3; k++) {
    const now = (await box(web(page))).width
    if (Math.abs(now - w) < 1) break
    await widenRight(page, w - now)
  }
  expect(Math.round((await box(web(page))).width)).toBe(w)
}

/** 网页占满 / 还原：「⋯」里那一项 */
async function full(page: Page, on: boolean) {
  await web(page).getByRole('button', { name: '更多', exact: true }).click()
  await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: on ? /^网页占满/ : /^还原/ }).click()
  await expect.poll(async () => (await box(web(page))).width > 900).toBe(on)
}


/** 鼠标停到网页正中（不在标签条上），等标签条收回 */
async function away(page: Page) {
  const b = await box(web(page).locator('.wstack'))
  await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.6)
  await expect.poll(() => strip(page).evaluate((e) => e.classList.contains('pop'))).toBe(false)
}

/** 截网页那一块（含悬停卡）：capturePage 截得到网页里的字 */
async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.waitForTimeout(250)
  const w = await box(web(run.page))
  // 左边多截 260：右栏 380 时标签条弹出，卡翻到标签条左边（中间那一栏上）
  const x = Math.max(0, Math.round(w.x) - 260)
  const r = { x, y: Math.round(w.y), width: Math.round(Math.min(w.x + w.width + 40, 1440) - x), height: 460 }
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, rect) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(rect)).toPNG().toString('base64'), r)
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(b64, 'base64'))
}

/**
 * 悬停卡在标签条外侧、不盖住标签条：右边放得下就在右边（网页那一格里），放不下（右栏 380、标签条弹出 240）翻到标签条左边；
 * 只有标题和网站两行，没有整条网址、追踪参数
 */
async function expectCard(page: Page, title: string, siteName: string) {
  await expect(tip(page)).toBeVisible()
  const c = await box(tip(page))
  const s = await box(strip(page))
  const right = c.x >= s.x + s.width
  expect(right || c.x + c.width <= s.x, '卡不盖住标签条').toBe(true)
  if (s.x + s.width + 6 + c.width <= 1440 - 6) expect(right, '右边放得下就在右边').toBe(true)
  const lines = await tip(page).locator('.para').allTextContents()
  expect(lines).toEqual([title, siteName])
  await expect(tip(page)).not.toContainText('spm_id_from')
  await expect(tip(page)).not.toContainText('http')
}

for (const [w, skin] of [
  [380, 'sakura'],
  [520, 'ink'],
  ['full', 'sakura'],
] as const) {
  test(`右栏 ${w === 'full' ? '网页占满' : w + ' 宽'}：收起时停一下出标题和网站的卡；停住弹出、固定展开时看得见名字的不出，截断的那一行晚一点出，都在标签条右边`, async () => {
    test.setTimeout(150_000)
    const run = await start(skin)
    const { page } = run
    const tag = `${w}-${skin === 'ink' ? 'dark' : 'light'}`
    try {
      await widthTo(page, w)
      await away(page)

      // 1 停住弹出（默认「鼠标悬停时展开标签页」开着）：停在「支持向量机入门」的图标上，标签条弹出、名字看得见，1.6 秒里都不出卡
      const t1 = await box(tab(page, 1))
      await page.mouse.move(t1.x + 16, t1.y + t1.height / 2)
      await expect.poll(() => strip(page).evaluate((e) => e.classList.contains('pop'))).toBe(true)
      await page.waitForTimeout(1600)
      if (!BEFORE) await expect(tip(page)).toHaveCount(0)
      await shot(run, `${tag}-popped-short`)
      // 名字太长被省略号截断的那一行：停 1.3 秒才出卡，在弹出的标签条右边，不盖住列表
      const t0 = await box(tab(page, 0))
      await page.mouse.move(t0.x + 120, t0.y + t0.height / 2)
      await page.waitForTimeout(700)
      if (!BEFORE) await expect(tip(page)).toHaveCount(0)
      await page.waitForTimeout(900)
      if (!BEFORE) await expectCard(page, LONG, 'video.example')
      await shot(run, `${tag}-popped-long`)
      await away(page)
      await expect(tip(page)).toHaveCount(0)

      // 2 固定展开（挤开网页）：看得见名字的不出，截断的那一行晚一点出，在标签条右边
      await strip(page).getByRole('button', { name: '展开标签页' }).click()
      await away(page).catch(() => undefined)
      const p1 = await box(tab(page, 1))
      await page.mouse.move(p1.x + 60, p1.y + p1.height / 2)
      await page.waitForTimeout(1600)
      if (!BEFORE) await expect(tip(page)).toHaveCount(0)
      const p0 = await box(tab(page, 0))
      await page.mouse.move(p0.x + 60, p0.y + p0.height / 2)
      await page.waitForTimeout(1600)
      if (!BEFORE) await expectCard(page, LONG, 'video.example')
      await shot(run, `${tag}-pinned-long`)
      await strip(page).getByRole('button', { name: '收起标签页' }).click()
      await away(page)

      // 3 收起只露图标（「鼠标悬停时展开标签页」关掉，停住不弹）：停 0.3 秒出卡，标题和网站两行；换一个标签马上换；移走就没了。
      //   设置框在网页占满时不接 Esc：先还原，关掉那个开关再占满
      if (w === 'full') await full(page, false)
      await page.keyboard.press('Meta+Comma')
      const set = page.getByRole('dialog', { name: '设置' })
      await set.getByRole('navigation', { name: '设置分页' }).getByText('网页和视频', { exact: true }).click()
      await set.getByRole('switch', { name: '鼠标悬停时展开标签页' }).click()
      await expect(set.getByRole('switch', { name: '鼠标悬停时展开标签页' })).toHaveAttribute('aria-checked', 'false')
      await page.keyboard.press('Escape')
      await expect(set).toHaveCount(0)
      if (w === 'full') await full(page, true)
      await away(page)
      // 刚收起过别的提示（0.6 秒内）会马上出：先等开，量的是停 0.3 秒
      await page.waitForTimeout(800)
      const c0 = await box(tab(page, 0))
      await page.mouse.move(c0.x + c0.width / 2, c0.y + c0.height / 2)
      await page.waitForTimeout(120)
      if (!BEFORE) await expect(tip(page)).toHaveCount(0)
      await page.waitForTimeout(500)
      expect(await strip(page).evaluate((e) => e.classList.contains('wide'))).toBe(false)
      if (!BEFORE) await expectCard(page, LONG, 'video.example')
      await shot(run, `${tag}-collapsed`)
      const c1 = await box(tab(page, 1))
      await page.mouse.move(c1.x + c1.width / 2, c1.y + c1.height / 2)
      if (!BEFORE) await expect(tip(page).locator('.para')).toHaveText(['支持向量机入门', 'docs.example'])
      await away(page)
      await expect(tip(page)).toHaveCount(0)
    } finally {
      await run.close()
    }
  })
}
