/**
 * 拦广告在主进程里每一处占了多久（task-m73jf：用户最在意软件卡）。用真的 EasyList、EasyPrivacy、EasyList China、Fanboy Annoyances
 * （AdBlock 包里带的原文，CN_EXT_FIXTURES 那个文件夹里，本机小服务器给），网页是录下的 bilibili 首页请求（CN_EXT_REPLAY，本机回放），不对外连。
 * 每一步量两样：
 * - 主进程卡了多久：主进程里每 5 毫秒一跳的计时器，两跳之间隔得比 5 毫秒长多少就是那一下被占了多久（最长一下、超过 50 毫秒的几下）；
 *   同时看那一下主进程花了多少 CPU：机器忙时系统没排上主进程也会隔得久，那时 CPU 几乎是 0，不是主进程在干活（「其中真在干活的最长」）；
 * - 拦广告自己记的每一段（测试模式的 globalThis.cnAdblockTimes：解析、建引擎、序列化、写盘、读出存着的引擎、自定义规则，每个请求判定、每次问隐藏规则）。
 * 几步：软件刚开、第一次去网站（取规则、合成）；刷三次看网页时每个请求判定多久；开一份列表（取、合成）；关掉它（不联网重合成）；立即更新；
 * 导入一大份自定义规则（Fanboy 那份 5 万行）和一小份（100 条）；重开软件（读出存着的引擎）。
 *
 * 跑法（先 `pnpm -C apps/notes build`）：
 *   CN_ADBLOCK_BENCH=1 CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures/all CN_EXT_REPLAY=~/.dispatch/run/cn-dispatcher/ext-fixtures/replay/bilibili-home.json npx playwright test e2e/adblock-mainblock.spec.ts
 * 结果打一行 ADBLOCK_MAINBLOCK {...}；CN_PERF_OUT=<文件> 另存一份。
 */
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, rmRoot } from './app'
import { REPLAY, replayPage, replayRequests } from './ext-bench/replay'

const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const ADBLOCK = 'gighmmpiobklfepjocnamgkkbiglidom'
test.skip(process.env.CN_ADBLOCK_BENCH !== '1' || !FIX || !existsSync(FIX) || !REPLAY || !existsSync(REPLAY), '量主进程的测试：CN_ADBLOCK_BENCH=1，还要 CN_EXT_FIXTURES、CN_EXT_REPLAY')
test.setTimeout(15 * 60_000)

/** AdBlock 包里规则的文件名（按 ! Title 认的） */
const FILES: Record<string, string> = {
  '/lists/easylist.txt': '8C13E995-8F06-4927-BEA7-6C845FB7EEBF',
  '/lists/easyprivacy.txt': 'D72B6F06-52B2-4FED-96A2-1BF59CDD7AEC',
  '/lists/easylistchina.txt': '1D7F590C-B752-4BA0-9473-6A26DE1326B1',
  '/lists/fanboy-annoyance.txt': '0B0296EB-1CC5-49CD-AD38-8AF27420B7E4',
}
let server: Server
let base = ''
let abp = ''
test.beforeAll(async () => {
  abp = join(FIX!, readdirSync(FIX!).find((d) => d.startsWith(ADBLOCK + '-'))!, 'data', 'rules', 'abp')
  server = createServer((req, res) => {
    const f = FILES[req.url ?? '']
    if (f) return res.writeHead(200, { 'content-type': 'text/plain' }).end(readFileSync(join(abp, f)))
    res.writeHead(200, { 'content-type': 'application/json' }).end('[]')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = <T>(page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>

type Times = { spans: { name: string; ms: number }[]; match: { n: number; ms: number; max: number }; cosmetic: { n: number; ms: number; max: number } }

/** 主进程：回放 bilibili、每 5 毫秒一跳的计时器 */
async function setupMain(app: ElectronApplication, html: string) {
  await app.evaluate(({ session }, html) => {
    const reply = (req: Request) =>
      new URL(req.url).host === 'www.bilibili.com' && new URL(req.url).pathname === '/'
        ? new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
        : new Response('', { status: 200, headers: { 'access-control-allow-origin': '*' } })
    session.fromPartition('persist:web').protocol.handle('https', reply)
    const g = globalThis as unknown as { __lag: { max: number; busy: number; over50: number[]; gc: number[] } }
    g.__lag = { max: 0, busy: 0, over50: [], gc: [] }
    // 垃圾回收停顿也记下（超过 20 毫秒的）：卡的那一下是不是回收旧引擎
    const { PerformanceObserver } = process.getBuiltinModule('node:perf_hooks') as typeof import('node:perf_hooks')
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (e.duration > 20) g.__lag.gc.push(Math.round(e.duration))
    }).observe({ entryTypes: ['gc'] })
    let last = performance.now()
    let cpu = process.cpuUsage()
    setInterval(() => {
      const now = performance.now()
      const lag = now - last - 5
      const c = process.cpuUsage()
      // 这一下里主进程花了多少 CPU：和被占的时间差不多是真在干活；远小于是在等（磁盘、系统没排上它）
      const used = (c.user - cpu.user + c.system - cpu.system) / 1000
      last = now
      cpu = c
      if (lag > g.__lag.max) g.__lag.max = lag
      // 真在干活的那一段最多是 min(被占的时间, 这一下花的 CPU)（CPU 是整个主进程所有线程的，只会多算）
      const busy = Math.min(lag, used)
      if (busy > g.__lag.busy) g.__lag.busy = busy
      if (lag > 50) g.__lag.over50.push(`${Math.round(lag)}（CPU ${Math.round(used)}）` as unknown as number)
    }, 5)
  }, html)
}

/** 一步开始：清零计时器和拦广告记的；返回这一步结束时读数的函数 */
async function step(app: ElectronApplication) {
  const from = await app.evaluate(() => {
    const g = globalThis as unknown as { __lag: { max: number; busy: number; over50: number[]; gc: number[] }; cnAdblockTimes: Times; __cpu: NodeJS.CpuUsage }
    g.__lag.max = 0
    g.__lag.busy = 0
    g.__lag.over50 = []
    g.__lag.gc = []
    g.__cpu = process.cpuUsage()
    const t = g.cnAdblockTimes
    t.match = { n: 0, ms: 0, max: 0 }
    t.cosmetic = { n: 0, ms: 0, max: 0 }
    return t.spans.length
  })
  return () =>
    app.evaluate((_e, from) => {
      const g = globalThis as unknown as { __lag: { max: number; busy: number; over50: number[]; gc: number[] }; cnAdblockTimes: Times; __cpu: NodeJS.CpuUsage }
      const t = g.cnAdblockTimes
      const c = process.cpuUsage(g.__cpu)
      const r = (x: number) => Math.round(x * 100) / 100
      return {
        主进程最长被占毫秒: Math.round(g.__lag.max),
        其中真在干活的最长毫秒: Math.round(g.__lag.busy),
        超过50毫秒的几下: g.__lag.over50.slice(0, 10),
        垃圾回收超过20毫秒的几次: g.__lag.gc.slice(0, 10),
        主进程CPU毫秒: Math.round((c.user + c.system) / 1000),
        拦广告各段: t.spans.slice(from),
        每个请求判定: { 个数: t.match.n, 平均毫秒: t.match.n ? r(t.match.ms / t.match.n) : 0, 最长毫秒: r(t.match.max), 合计毫秒: r(t.match.ms) },
        每次问隐藏规则: { 次数: t.cosmetic.n, 平均毫秒: t.cosmetic.n ? r(t.cosmetic.ms / t.cosmetic.n) : 0, 最长毫秒: r(t.cosmetic.max) },
      }
    }, from)
}

const status = (page: Page) => page.evaluate(() => window.cnPlugins.call<{ state: string; rules: number; lists: { key: string; rules: number; updated: number }[] }>('adblock', 'status'))
const settings = (page: Page, patch: Record<string, unknown>) =>
  page.evaluate(async (p) => {
    await window.cnPlugins.setSettings('adblock', p)
    return window.cnPlugins.call('adblock', 'apply')
  }, patch)

async function go(page: Page, n: number) {
  const u = `https://www.bilibili.com/`
  await guest(page, 'window.__n = 0')
  if (n === 0) {
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(u)
    await addr.press('Enter')
  } else await web(page).getByRole('button', { name: '重新载入' }).click()
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href + "|" + (window.__n === undefined)'), { timeout: 120_000 }).toBe(`complete|${u}|true`)
  await page.waitForTimeout(1500)
}

test('拦广告在主进程里每一处占了多久', async () => {
  const reqs = replayRequests()!
  const env = { CN_ADBLOCK_BASE: `${base}/lists/` }
  let run = await launch({ 'a.md': '# a\n' }, env)
  const userData = run.userData
  const out: Record<string, unknown> = { 请求数: reqs.length }
  try {
    let { app, page } = run
    await setupMain(app, replayPage(reqs))
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()

    let end = await step(app)
    await go(page, 0)
    await expect.poll(async () => (await status(page)).state, { timeout: 120_000 }).toBe('ok')
    await page.waitForTimeout(1000)
    out['第一次去网站（取 EasyList、EasyPrivacy，合成）'] = await end()
    out['规则条数'] = (await status(page)).rules

    end = await step(app)
    for (let i = 1; i <= 3; i++) await go(page, i)
    out['看网页：刷三次'] = await end()

    end = await step(app)
    await settings(page, { lists: { easylist: true, easyprivacy: true, 'easylist-china': true, 'fanboy-annoyance': false } })
    await expect.poll(async () => (await status(page)).lists.filter((l) => l.updated).length, { timeout: 120_000 }).toBe(3)
    await page.waitForTimeout(1000)
    out['开一份列表（取 EasyList China，合成）'] = await end()

    end = await step(app)
    await settings(page, { lists: { easylist: true, easyprivacy: true, 'easylist-china': false, 'fanboy-annoyance': false } })
    await page.waitForTimeout(1500)
    out['关掉它（不联网重新合成）'] = await end()

    end = await step(app)
    await page.evaluate(() => window.cnPlugins.call('adblock', 'update'))
    await page.waitForTimeout(1000)
    out['立即更新（两份都重取，合成）'] = await end()

    const fanboy = readFileSync(join(abp, FILES['/lists/fanboy-annoyance.txt']!), 'utf8')
    end = await step(app)
    await settings(page, { custom: fanboy.split('\n').slice(0, 120).join('\n') })
    await page.waitForTimeout(1000)
    out['导入一小份自定义规则（100 多条）'] = await end()

    // 大份导入 10 次（每次稍有不同，都要重新存、重新合成）：每次主进程最长被占多久
    const big: unknown[] = []
    for (let i = 0; i < 10; i++) {
      end = await step(app)
      await settings(page, { custom: `! 第 ${i} 次\n` + fanboy.slice(0, 190_000) })
      await page.waitForTimeout(1200)
      big.push(await end())
    }
    out['导入一大份自定义规则（Fanboy 前 19 万字，约 6000 条）× 10'] = big
    // 改一下别的设置（关角标）：存设置本身占多久
    end = await step(app)
    await settings(page, { badge: false })
    await page.waitForTimeout(500)
    out['自定义规则很长时改一项别的设置'] = await end()

    await run.close({ keep: true })
    run = await launch({ 'a.md': '# a\n' }, { ...env, CN_USER_DATA: userData })
    ;({ app, page } = run)
    out['重开软件：读出存着的引擎'] = await app.evaluate(() => (globalThis as unknown as { cnAdblockTimes: Times }).cnAdblockTimes.spans)
  } finally {
    await run.close()
    rmRoot(userData.replace(/\/user-data$/, ''))
  }
  console.log('ADBLOCK_MAINBLOCK ' + JSON.stringify(out))
  if (process.env.CN_PERF_OUT) writeFileSync(process.env.CN_PERF_OUT, JSON.stringify(out, null, 1))
})
