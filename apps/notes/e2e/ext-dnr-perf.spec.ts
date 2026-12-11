/**
 * 插件的拦截规则（declarativeNetRequest）在主进程里花多少 CPU（task-hvl0d）：照用户的样子从 Chrome 导入 AdBlock，
 * 右栏开一个请求很多的网页（bilibili 首页），刷三次，量主进程花的 CPU 时间、主进程卡住最长多久、网页多久载完；
 * 再在插件面板里关掉 AdBlock，同样刷三次，看是不是马上降下来。
 *
 * 跑法（先 `pnpm -C apps/notes build`）：
 *   CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures/all CN_EXT_REPLAY=~/.dispatch/run/cn-dispatcher/ext-fixtures/replay/bilibili-home.json npx playwright test e2e/ext-dnr-perf.spec.ts
 * 没有这两样就跳过（真包和录下的网址只在本机）。网页不对外连：录下的 bilibili 首页请求网址由本机假网页照原样回放
 * （图、脚本、接口、打点、字体、样式、框架都照录下的类型发），回放的网址每个都回一个空的 200。
 */
import { expect, type ElectronApplication, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, rmRoot, webMore } from './app'

const home = (p?: string) => p?.replace(/^~(?=\/)/, homedir())
const FIX = home(process.env.CN_EXT_FIXTURES)
const REPLAY = home(process.env.CN_EXT_REPLAY)
const ADBLOCK = 'gighmmpiobklfepjocnamgkkbiglidom'

test.skip(!FIX || !existsSync(FIX) || !REPLAY || !existsSync(REPLAY), '没有 CN_EXT_FIXTURES 或 CN_EXT_REPLAY：跳过')
test.setTimeout(15 * 60_000)

interface Recorded {
  url: string
  method: string
  resourceType: string
}

/** 录下的请求 → 一页照原样发这些请求的网页 */
function replayPage(reqs: Recorded[]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  const parts: string[] = []
  const fetches: string[] = []
  const beacons: string[] = []
  for (const r of reqs) {
    if (r.resourceType === 'image') parts.push(`<img src="${esc(r.url)}" width="1" height="1">`)
    else if (r.resourceType === 'script') parts.push(`<script src="${esc(r.url)}"></script>`)
    else if (r.resourceType === 'stylesheet') parts.push(`<link rel="stylesheet" href="${esc(r.url)}">`)
    else if (r.resourceType === 'subFrame') parts.push(`<iframe src="${esc(r.url)}" width="10" height="10"></iframe>`)
    else if (r.resourceType === 'font') parts.push(`<link rel="preload" as="font" crossorigin href="${esc(r.url)}">`)
    else if (r.resourceType === 'ping') beacons.push(r.url)
    else fetches.push(r.url)
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>哔哩哔哩 (゜-゜)つロ 干杯~</title></head><body>
<h1>回放：bilibili 首页的 ${reqs.length} 个请求</h1>${parts.join('\n')}
<script>for (const u of ${JSON.stringify(fetches)}) fetch(u, { mode: 'no-cors', credentials: 'include' }).catch(() => {});
for (const u of ${JSON.stringify(beacons)}) navigator.sendBeacon(u, 'x');</script></body></html>`
}

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = <T>(page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>

/** 主进程：回放的网页、数请求、量事件循环卡多久 */
async function setupMain(app: ElectronApplication, html: string) {
  await app.evaluate(({ session }, html) => {
    const ses = session.fromPartition('persist:web')
    const reply = (req: Request) => {
      const u = new URL(req.url)
      if (u.host === 'www.bilibili.com' && u.pathname === '/') return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      return new Response('', { status: 200, headers: { 'access-control-allow-origin': '*' } })
    }
    ses.protocol.handle('https', reply)
    ses.protocol.handle('http', reply)
    const g = globalThis as unknown as { __lag: { max: number; over50: number } }
    g.__lag = { max: 0, over50: 0 }
    let last = performance.now()
    setInterval(() => {
      const now = performance.now()
      const lag = now - last - 20
      last = now
      if (lag > g.__lag.max) g.__lag.max = lag
      if (lag > 50) g.__lag.over50++
    }, 20)
  }, html)
}

/** 刷一次：载完（load）后再等 2 秒让接口、打点发完；量这段时间主进程花的 CPU 时间（user + system） */
async function load(app: ElectronApplication, page: Page) {
  await app.evaluate(() => {
    const g = globalThis as unknown as { __lag: { max: number; over50: number }; __cpu0: NodeJS.CpuUsage; __t0: number }
    g.__lag.max = 0
    g.__lag.over50 = 0
    g.__cpu0 = process.cpuUsage()
    g.__t0 = performance.now()
  })
  const t0 = Date.now()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill('https://www.bilibili.com/')
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href + "|" + (performance.timeOrigin > ' + t0 + ')'), { timeout: 120_000 }).toBe('complete|https://www.bilibili.com/|true')
  const loadMs = Date.now() - t0
  await page.waitForTimeout(2000)
  return (await app.evaluate(() => {
    const g = globalThis as unknown as { __lag: { max: number; over50: number }; __cpu0: NodeJS.CpuUsage; __t0: number }
    const c = process.cpuUsage(g.__cpu0)
    const wall = performance.now() - g.__t0
    return { mainCpuMs: Math.round((c.user + c.system) / 1000), wallMs: Math.round(wall), mainCpuPct: Math.round(((c.user + c.system) / 1000 / wall) * 1000) / 10, lagMaxMs: Math.round(g.__lag.max), lagOver50: g.__lag.over50 }
  })).valueOf() as { mainCpuMs: number; wallMs: number; mainCpuPct: number; lagMaxMs: number; lagOver50: number } & { loadMs?: number }
}

test('AdBlock 的拦截规则：刷 bilibili 首页（回放）时主进程花多少 CPU，关掉 AdBlock 后马上降', async () => {
  const rec = JSON.parse(readFileSync(REPLAY!, 'utf8')) as { requests: Recorded[] }
  const reqs = rec.requests.filter((r) => /^https?:/.test(r.url) && r.resourceType !== 'mainFrame')
  const html = replayPage(reqs)
  const dir = readdirSync(FIX!).find((d) => d.startsWith(ADBLOCK + '-'))!
  const chrome = mkdtempSync(join(tmpdir(), 'cn-dnr-chrome-'))
  mkdirSync(join(chrome, 'Default', 'Extensions', ADBLOCK), { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(chrome, 'Default', 'Preferences'), '{}')
  execFileSync('cp', ['-cR', join(FIX!, dir), join(chrome, 'Default', 'Extensions', ADBLOCK, `${dir.slice(33)}_0`)])

  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { app, page } = run
  const out: Record<string, unknown> = { requests: reqs.length }
  try {
    await setupMain(app, html)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await expect(web(page)).toBeVisible()
    // 没有插件：刷三次
    const none = []
    for (let i = 0; i < 3; i++) none.push(await load(app, page))
    out['没有插件'] = none

    // 照用户的路径导入 AdBlock
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    await expect(page.locator('.toast-cn')).toContainText('导入了', { timeout: 120_000 })
    await page.keyboard.press('Escape')
    // AdBlock 第一次起来、读规则：等过去
    await page.waitForTimeout(8000)
    // 插件第一次起来开的欢迎页（导入时不再开，见 lifecycle.ts）：有的话回到第一个标签
    const tabs = web(page).getByRole('tablist', { name: '网页标签' }).getByRole('tab')
    if ((await tabs.count()) > 1) await tabs.first().getByRole('button').first().click()
    const on = []
    for (let i = 0; i < 3; i++) on.push(await load(app, page))
    out['开着 AdBlock'] = on
    // 拦下来几个（回放的网页里看得到的图、脚本：被拦的请求网页里报错）
    out['拦下的请求'] = await guest<number>(page, `performance.getEntriesByType('resource').filter((e) => e.responseStatus === 0 && e.transferSize === 0 && e.decodedBodySize === 0).length`)

    // 插件面板里关掉 AdBlock
    await webMore(page, '插件')
    await panel.getByRole('switch', { name: /^启用 AdBlock/ }).click()
    await expect(panel.getByRole('switch', { name: /^启用 AdBlock/ })).toHaveAttribute('aria-checked', 'false')
    await page.keyboard.press('Escape')
    const off = []
    for (let i = 0; i < 3; i++) off.push(await load(app, page))
    out['关掉 AdBlock 后'] = off
  } finally {
    await run.close()
    rmRoot(chrome)
  }
  const avg = (xs: { mainCpuMs: number }[]) => Math.round(xs.reduce((n, x) => n + x.mainCpuMs, 0) / xs.length)
  const summary = {
    请求数: reqs.length,
    '刷一次主进程CPU毫秒（没有插件）': avg(out['没有插件'] as never),
    '刷一次主进程CPU毫秒（开着AdBlock）': avg(out['开着 AdBlock'] as never),
    '刷一次主进程CPU毫秒（关掉AdBlock后）': avg(out['关掉 AdBlock 后'] as never),
    '每个请求多花毫秒': Math.round(((avg(out['开着 AdBlock'] as never) - avg(out['没有插件'] as never)) / reqs.length) * 10) / 10,
  }
  console.log('EXT_DNR_PERF ' + JSON.stringify({ summary, ...out }))
  if (process.env.CN_PERF_OUT) writeFileSync(process.env.CN_PERF_OUT, JSON.stringify({ summary, ...out }, null, 1))
  // 关掉以后要回到和没有插件差不多（各刷三次的平均，差不到 2 倍）
  expect(summary['刷一次主进程CPU毫秒（关掉AdBlock后）']).toBeLessThan(Math.max(2 * summary['刷一次主进程CPU毫秒（没有插件）'], 300))
  // 开着 AdBlock 刷一次主进程多花的不到 1.5 秒（修前是 10.8 秒：每个请求逐条比 6.4 万条规则）
  expect(summary['刷一次主进程CPU毫秒（开着AdBlock）']).toBeLessThan(Math.max(5 * summary['刷一次主进程CPU毫秒（没有插件）'], 1500))
})
