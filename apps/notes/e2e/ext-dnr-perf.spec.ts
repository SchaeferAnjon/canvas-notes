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
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pickImport } from './fake-chrome-data'
import { launch, rail, rmRoot, webMore } from './app'
import { REPLAY, replayPage, replayRequests } from './ext-bench/replay'

const home = (p?: string) => p?.replace(/^~(?=\/)/, homedir())
const FIX = home(process.env.CN_EXT_FIXTURES)
const ADBLOCK = 'gighmmpiobklfepjocnamgkkbiglidom'

test.skip(!FIX || !existsSync(FIX) || !REPLAY || !existsSync(REPLAY), '没有 CN_EXT_FIXTURES 或 CN_EXT_REPLAY：跳过')
test.setTimeout(15 * 60_000)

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
  const reqs = replayRequests()!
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
    // 照用户的路径：清单里全选再导入（导入先勾选）
    await pickImport(page)
    await expect(page.locator('.toast-cn')).toContainText('导入了', { timeout: 120_000 })
    await page.keyboard.press('Escape')
    // AdBlock 第一次起来、读规则：等过去
    await page.waitForTimeout(8000)
    // 从 Chrome 导入的不再开欢迎页（lifecycle.ts）：还是一个标签
    await expect(web(page).getByRole('tablist', { name: '网页标签' }).getByRole('tab')).toHaveCount(1)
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

/**
 * 软件自带的「拦广告」（Ghostery 引擎 + EasyList、EasyPrivacy，默认开着）和 AdBlock 一起开：两套各在主进程里判一遍。
 * 自带的规则从本机取（AdBlock 包里带的 EasyList、EasyPrivacy 原文，本机小服务器给，CN_ADBLOCK_LISTS），不对外连
 */
test('自带的拦广告和 AdBlock 一起开：刷 bilibili 首页（回放）时主进程花多少 CPU', async () => {
  const reqs = replayRequests()!
  const html = replayPage(reqs)
  const dir = readdirSync(FIX!).find((d) => d.startsWith(ADBLOCK + '-'))!
  const abp = join(FIX!, dir, 'data', 'rules', 'abp')
  const lists: Record<string, string> = { '/easylist.txt': join(abp, '8C13E995-8F06-4927-BEA7-6C845FB7EEBF'), '/easyprivacy.txt': join(abp, 'D72B6F06-52B2-4FED-96A2-1BF59CDD7AEC') }
  const server = createServer((req, res) => {
    const f = lists[req.url ?? '']
    if (f) return res.writeHead(200, { 'content-type': 'text/plain' }).end(readFileSync(f))
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"js":[],"resources":[],"redirects":[],"scriptlets":[]}')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const chrome = mkdtempSync(join(tmpdir(), 'cn-dnr-chrome-'))
  mkdirSync(join(chrome, 'Default', 'Extensions', ADBLOCK), { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(chrome, 'Default', 'Preferences'), '{}')
  execFileSync('cp', ['-cR', join(FIX!, dir), join(chrome, 'Default', 'Extensions', ADBLOCK, `${dir.slice(33)}_0`)])

  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_ADBLOCK_LISTS: `${base}/easylist.txt,${base}/easyprivacy.txt`, CN_ADBLOCK_RESOURCES: `${base}/resources.json` })
  const { app, page } = run
  const out: Record<string, unknown> = { requests: reqs.length }
  try {
    await setupMain(app, html)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await expect(web(page)).toBeVisible()
    // 第一次去网站时自带的拦广告去取规则、编引擎：先刷一次等它编好
    await load(app, page)
    await expect.poll(() => page.evaluate(() => (window as unknown as { cnPlugins?: { call(id: string, m: string): Promise<{ state: string; rules: number }> } }).cnPlugins?.call('adblock', 'status').then((s) => s.state + ' ' + s.rules) ?? 'no-api'), { timeout: 60_000 }).toMatch(/^ok [1-9]/)
    const builtin = []
    for (let i = 0; i < 3; i++) builtin.push(await load(app, page))
    out['只有自带的拦广告'] = builtin

    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    // 照用户的路径：清单里全选再导入（导入先勾选）
    await pickImport(page)
    await expect(page.locator('.toast-cn')).toContainText('导入了', { timeout: 120_000 })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(8000)
    // 从 Chrome 导入的不再开欢迎页（lifecycle.ts）：还是一个标签
    await expect(web(page).getByRole('tablist', { name: '网页标签' }).getByRole('tab')).toHaveCount(1)
    const both = []
    for (let i = 0; i < 3; i++) both.push(await load(app, page))
    out['自带的拦广告 + AdBlock'] = both
  } finally {
    await run.close()
    rmRoot(chrome)
    server.close()
  }
  const avg = (xs: { mainCpuMs: number }[]) => Math.round(xs.reduce((n, x) => n + x.mainCpuMs, 0) / xs.length)
  const summary = { 请求数: reqs.length, '刷一次主进程CPU毫秒（只有自带的拦广告）': avg(out['只有自带的拦广告'] as never), '刷一次主进程CPU毫秒（自带 + AdBlock）': avg(out['自带的拦广告 + AdBlock'] as never) }
  console.log('EXT_DNR_PERF_BOTH ' + JSON.stringify({ summary, ...out }))
  if (process.env.CN_PERF_OUT) writeFileSync(process.env.CN_PERF_OUT.replace(/(\.json)?$/, '-both.json'), JSON.stringify({ summary, ...out }, null, 1))
  expect(summary['刷一次主进程CPU毫秒（自带 + AdBlock）']).toBeLessThan(Math.max(5 * summary['刷一次主进程CPU毫秒（只有自带的拦广告）'], 1500))
})
