/**
 * 拦广告开着时刷一个广告很多的网页，主进程花多少 CPU、网页多久载完（task-m73jf：按网页数、分广告和跟踪以后不能比以前慢）。
 * 规则是编的：6 万条（EasyList 那么多，网络规则和隐藏元素规则各一半）+ EasyPrivacy 2 万条，本机假服务器给；
 * 网页 120 个广告脚本、60 个跟踪像素、200 张正常的图、300 个广告位。先去一次（取规则），再刷 8 次，每次量：
 * 主进程 CPU（process.cpuUsage 的差，一核满算 100%）、网页载完（navigation 的 loadEventEnd）。
 *
 * 跑法（先 `pnpm -C apps/notes build`）：CN_ADBLOCK_BENCH=1 npx playwright test e2e/adblock-perf.spec.ts
 * 结果打一行 ADBLOCK_PERF {...}；CN_PERF_OUT=<文件> 另存一份。不对外连。
 */
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { launch, rail } from './app'

test.skip(process.env.CN_ADBLOCK_BENCH !== '1', '量 CPU 的测试：CN_ADBLOCK_BENCH=1 才跑')
test.setTimeout(10 * 60_000)

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

function lists() {
  const ads: string[] = ['[Adblock Plus 2.0]', '! Title: 编的 EasyList']
  for (let i = 0; i < 30_000; i++) ads.push(`||ad${i}-net.example^`)
  for (let i = 0; i < 30_000; i++) ads.push(`##.ad-unit-${i}`)
  ads.push('/ads/banner-$script', '##.ad-slot')
  const pri: string[] = ['[Adblock Plus 2.0]', '! Title: 编的 EasyPrivacy']
  for (let i = 0; i < 20_000; i++) pri.push(`||tr${i}-metrics.example^`)
  pri.push('/track/pixel.gif')
  return { easylist: ads.join('\n'), easyprivacy: pri.join('\n') }
}

function heavy(n: number) {
  const parts = [`<title>广告很多的网页 ${n}</title><body style="font:14px sans-serif">`]
  for (let i = 0; i < 120; i++) parts.push(`<script src="/ads/banner-${i}.js?n=${n}"></script>`)
  for (let i = 0; i < 60; i++) parts.push(`<img width=1 height=1 src="/track/pixel.gif?i=${i}&n=${n}">`)
  for (let i = 0; i < 200; i++) parts.push(`<img width=8 height=8 src="/img/${i}.png?n=${n}">`)
  for (let i = 0; i < 300; i++) parts.push(`<div class="ad-slot">广告位 ${i}</div><p>正文第 ${i} 段。</p>`)
  return parts.join('\n')
}

let server: Server
let base = ''
test.beforeAll(async () => {
  const l = lists()
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    if (u.pathname === '/lists/easylist.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end(l.easylist)
    if (u.pathname === '/lists/easyprivacy.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end(l.easyprivacy)
    if (u.pathname === '/lists/resources.json') return res.writeHead(200, { 'content-type': 'application/json' }).end('[]')
    if (u.pathname.startsWith('/ads/')) return res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.__ads = (window.__ads || 0) + 1')
    if (u.pathname.endsWith('.png') || u.pathname.endsWith('.gif')) return res.writeHead(200, { 'content-type': 'image/png' }).end(PNG)
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(heavy(Number(u.searchParams.get('n') ?? 0)))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = <T>(page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>

async function go(app: ElectronApplication, page: Page, n: number) {
  await app.evaluate(() => {
    const g = globalThis as unknown as { __cpu0: NodeJS.CpuUsage; __t0: number }
    g.__cpu0 = process.cpuUsage()
    g.__t0 = performance.now()
  })
  const u = `${base}/heavy?n=${n}`
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 60_000, intervals: [100] }).toBe(`complete|${u}`)
  const loadMs = await guest<number>(page, `Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd)`)
  // 广告脚本真被拦下了（不然量的不是拦着的样子）
  expect(await guest<number>(page, 'window.__ads || 0')).toBe(0)
  await page.waitForTimeout(1000)
  return app.evaluate(() => {
    const g = globalThis as unknown as { __cpu0: NodeJS.CpuUsage; __t0: number }
    const c = process.cpuUsage(g.__cpu0)
    const wall = performance.now() - g.__t0
    return { cpuMs: Math.round((c.user + c.system) / 1000), wallMs: Math.round(wall) }
  }).then((r) => ({ ...r, loadMs }))
}

test('拦广告开着刷广告很多的网页：主进程 CPU 和网页载入时间', async () => {
  // 新旧两版都认：旧版认 CN_ADBLOCK_LISTS / CN_ADBLOCK_RESOURCES，新版认 CN_ADBLOCK_BASE
  const run = await launch({ 'a.md': '# a\n' }, {
    CN_ADBLOCK_LISTS: `${base}/lists/easylist.txt,${base}/lists/easyprivacy.txt`,
    CN_ADBLOCK_RESOURCES: `${base}/lists/resources.json`,
    CN_ADBLOCK_BASE: `${base}/lists/`,
  })
  const { app, page } = run
  try {
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(app, page, 0)
    await page.waitForTimeout(2000)
    const runs: { cpuMs: number; wallMs: number; loadMs: number }[] = []
    for (let n = 1; n <= 8; n++) runs.push(await go(app, page, n))
    const avg = (k: 'cpuMs' | 'loadMs' | 'wallMs') => Math.round(runs.reduce((s, r) => s + r[k], 0) / runs.length)
    const med = (k: 'cpuMs' | 'loadMs') => [...runs.map((r) => r[k])].sort((a, b) => a - b)[Math.floor(runs.length / 2)]
    const out = { 主进程CPU毫秒平均: avg('cpuMs'), 主进程CPU毫秒中位: med('cpuMs'), 主进程CPU占一核: `${Math.round((avg('cpuMs') / avg('wallMs')) * 1000) / 10}%`, 载入毫秒平均: avg('loadMs'), 载入毫秒中位: med('loadMs'), runs }
    console.log('ADBLOCK_PERF ' + JSON.stringify(out))
    if (process.env.CN_PERF_OUT) writeFileSync(process.env.CN_PERF_OUT, JSON.stringify(out, null, 1))
  } finally {
    await run.close()
  }
})
