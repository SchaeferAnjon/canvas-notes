/**
 * Chrome 插件导入后卡不卡（task-hvl0d）：右栏开一个网页、中间开一篇笔记打字，照用户的样子量。
 *
 * 跑法（先 `pnpm -C apps/notes build`，量的是 out/ 里那一版）：
 *   CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures/all CN_EXT_PERF_OUT=<放结果的文件夹> npx playwright test e2e/ext-perf.spec.ts
 *   CN_EXT_PERF_SETS=none,all,off,each（默认 none,all,off）：0 个插件、20 个全开、20 个全导入但全关、一个个单开；
 *   还有 all2（重开软件后 20 个全开）、only:<插件 id 开头>（只开这一个）、but:<插件 id 开头>（除了它都开）
 * 没有 CN_EXT_FIXTURES（或文件夹不在）就跳过，同 ext-bench。真包只在本机，不进仓库。
 *
 * 装法和 ext-bench 一样（假 Chrome 资料夹 + APFS 克隆，点「⋯ › 插件 › 从 Chrome 导入」）；导一次以后把设置目录里的插件那几样拷下来，
 * 后面几组直接放进新开的软件的设置目录（开哪几个写在 extensions.json），省得每组都导一遍。网页全由本机假网页回答，不对外连。
 *
 * 每组量：
 * - 打字：中间那篇笔记里一个字一个字打 120 个（每个间隔 90 毫秒，像人打字），每个键从按下（keydown 的 timeStamp）到画出来（之后那一帧）多久，p50 / p95 / 最大；
 *   再记每个键从发出去到软件收下多久（keyRtt）：键盘事件先过主进程那条线程，主进程忙（拦截规则逐条比）时编辑器那页量不到，这一段量得到；
 *   打的时候右栏那个请求很多的网页（CN_EXT_REPLAY 回放的 bilibili 首页，没有就是一篇文章）每 2.5 秒刷新一次，像一边开着网页一边记笔记；
 *   打完核编辑器里的字和存到磁盘的字一个不少；
 * - CPU、内存：打字那 15 秒里每个进程的 CPU（app.getAppMetrics，占一个核的百分比）、内存，按主进程、编辑器那页、网页那页、插件后台、GPU、别的分开加；
 * - 闲着 10 秒的 CPU（什么都不做，看后台一直在跑的）；
 * - 网页栏：右栏网页里程序自己滚 3 秒的帧率、慢帧；切标签（两个标签来回切 6 次）从点到新标签画出来多久。
 */
import { expect, type ElectronApplication, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { localizedName, readManifest } from '../src/main/web/chrome-data'
import { importDialog, pickImport } from './fake-chrome-data'
import { launch, openNote, rail, rmRoot, type Running, webMore } from './app'
import { replayPage, replayRequests } from './ext-bench/replay'

const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const OUT = process.env.CN_EXT_PERF_OUT?.replace(/^~(?=\/)/, homedir()) ?? join(tmpdir(), `cn-ext-perf-${Date.now()}`)
const SETS = (process.env.CN_EXT_PERF_SETS ?? 'none,all,off').split(',').map((s) => s.trim())

test.skip(!FIX || !existsSync(FIX), '没有 CN_EXT_FIXTURES 指的插件真包文件夹：跳过')
test.setTimeout(90 * 60_000)

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const NOTE = '# 打字\n\n'
const TYPED = 'The black sand beach stretches for almost two kilometres, and the basalt columns look like a staircase built for giants. '

interface Fixture {
  id: string
  version: string
  dir: string
  name: string
}

/** 本机假网页：一篇长的英文文章（够滚）、几个链接 */
const FAKE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Field notes from __HOST__</title></head>
<body style="font:16px/1.5 -apple-system,sans-serif;max-width:720px;margin:24px auto;padding:0 16px">
<h1>Field notes: walking the black sand beach</h1>
${Array.from({ length: 60 }, (_, i) => `<p>${i + 1}. The black sand beach stretches for almost two kilometres, and the basalt columns at its western end look like a staircase built for giants. Waves here arrive in sets of seven; locals say the seventh is always the largest. In winter the light lasts only four hours.</p>`).join('\n')}
<ul><li><a href="/a">Next: the glacier lagoon</a></li><li><a href="/b">Previous: the golden waterfall</a></li></ul>
</body></html>`

const REQS = replayRequests()
/** 右栏开着的那个网页：有录下的请求单就是回放的 bilibili 首页（请求多），没有就是一篇文章 */
const BUSY_URL = REQS ? 'https://www.bilibili.com/' : 'https://news.example.org/today'

async function fakeWeb(app: ElectronApplication) {
  await app.evaluate(
    ({ session }, [html, replay]) => {
      const ses = session.fromPartition('persist:web')
      const reply = (req: Request) => {
        const u = new URL(req.url)
        if (replay && u.host === 'www.bilibili.com' && u.pathname === '/') return new Response(replay, { headers: { 'content-type': 'text/html; charset=utf-8' } })
        if (/\.(js|mjs|css|png|jpe?g|gif|webp|svg|ico|json|woff2?|ttf|map|wasm|xml)$/i.test(u.pathname) || req.headers.get('accept')?.startsWith('application/json') || u.host !== 'example.com' && u.host !== 'news.example.org') return new Response('', { status: 200 })
        return new Response(html!.replaceAll('__HOST__', u.host), { headers: { 'content-type': 'text/html; charset=utf-8' } })
      }
      ses.protocol.handle('https', reply)
      ses.protocol.handle('http', reply)
    },
    [FAKE_PAGE, REQS ? replayPage(REQS) : null] as const,
  )
}

function guest<T = unknown>(page: Page, code: string): Promise<T> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
}

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

/** 每个进程是谁：主进程、编辑器（主窗口）、网页（右栏 webview）、插件（后台 service worker / 插件页面）、GPU、别的 */
interface Proc {
  pid: number
  kind: string
  cpu: number
  memKB: number
  who: string[]
}

/** chromium 的渲染进程号（--renderer-client-id，webContents.getProcessId / ServiceWorkerInfo.renderProcessId 用的那个）→ 系统进程号 */
function rendererIds(pids: number[]): Map<number, number> {
  const out = new Map<number, number>()
  if (!pids.length) return out
  const txt = execFileSync('ps', ['-o', 'pid=,args=', '-p', pids.join(',')], { encoding: 'utf8', timeout: 5000 })
  for (const line of txt.split('\n')) {
    const m = /^\s*(\d+)\s.*--renderer-client-id=(\d+)/.exec(line)
    if (m) out.set(Number(m[2]), Number(m[1]))
  }
  return out
}

/** getAppMetrics（CPU 是从上一次取到这一次的平均）+ 每个进程里跑着什么 */
async function snapshot(app: ElectronApplication, names: Record<string, string>): Promise<{ procs: Proc[]; wall: number }> {
  const raw = (await app.evaluate(({ app, session, webContents, BrowserWindow }, cores) => {
    const ses = session.fromPartition('persist:web')
    const main = BrowserWindow.getAllWindows()[0]?.webContents.id
    return {
      // percentCPUUsage 是除过核数的（14 核的 Mac 上跑满一个核报 7%）：乘回核数，算成占一个核的百分比（同活动监视器、Chrome 任务管理器）
      metrics: app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, cpu: m.cpu.percentCPUUsage * cores, memKB: m.memory.workingSetSize, name: m.serviceName ?? m.name ?? '' })),
      wcs: webContents.getAllWebContents().map((w) => ({ id: w.id, type: w.getType(), url: w.getURL(), pid: w.getOSProcessId(), main: w.id === main, host: w.hostWebContents?.id === main })),
      sws: Object.values(ses.serviceWorkers.getAllRunning()).map((s) => ({ scope: s.scope, rpid: s.renderProcessId })),
      wall: Date.now(),
    }
  }, cpus().length)) as {
    metrics: { pid: number; type: string; cpu: number; memKB: number; name: string }[]
    wcs: { id: number; type: string; url: string; pid: number; main: boolean; host: boolean }[]
    sws: { scope: string; rpid: number }[]
    wall: number
  }
  const ids = rendererIds(raw.metrics.filter((m) => m.type === 'Tab').map((m) => m.pid))
  const procs: Proc[] = raw.metrics.map((m) => {
    const who: string[] = []
    let kind = m.type === 'Browser' ? '主进程' : m.type === 'GPU' ? 'GPU' : m.type === 'Tab' ? '别的页面' : `别的（${m.name || m.type}）`
    for (const w of raw.wcs.filter((w) => w.pid === m.pid)) {
      const ext = /^chrome-extension:\/\/([a-p]{32})\//.exec(w.url)?.[1]
      if (w.main) (kind = '编辑器'), who.push('主窗口')
      else if (ext) who.push(`${names[ext] ?? ext} 的页面`)
      else if (w.host) who.push(`网页 ${w.url}`)
      else who.push(`${w.type} ${w.url.slice(0, 60)}`)
    }
    for (const s of raw.sws) {
      if (ids.get(s.rpid) !== m.pid) continue
      const ext = /^chrome-extension:\/\/([a-p]{32})\//.exec(s.scope)?.[1]
      who.push(ext ? `${names[ext] ?? ext} 的后台` : `后台 ${s.scope}`)
    }
    if (kind === '别的页面' || kind === '编辑器') {
      if (who.some((w) => w.startsWith('网页 '))) kind = kind === '编辑器' ? kind : '网页'
      else if (who.some((w) => / 的(后台|页面)$/.test(w))) kind = kind === '编辑器' ? kind : '插件'
    }
    return { pid: m.pid, kind, cpu: Math.round(m.cpu * 10) / 10, memKB: m.memKB, who }
  })
  return { procs, wall: raw.wall }
}

const sum = (procs: Proc[], f: (p: Proc) => number) => Math.round(procs.reduce((n, p) => n + f(p), 0) * 10) / 10
function byKind(procs: Proc[]) {
  const out: Record<string, { cpu: number; memMB: number; n: number }> = {}
  for (const p of procs) {
    const o = (out[p.kind] ??= { cpu: 0, memMB: 0, n: 0 })
    o.cpu = Math.round((o.cpu + p.cpu) * 10) / 10
    o.memMB = Math.round(o.memMB + p.memKB / 1024)
    o.n++
  }
  return out
}

const pct = (xs: number[], k: number) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor((s.length - 1) * k))]! * 10) / 10 : null
}

/** 编辑器那页：每个键按下到画出来（keydown 的 timeStamp → 之后那一帧画完） */
async function armLatency(page: Page) {
  await page.evaluate(() => {
    const g = window as unknown as { __lat: number[] }
    g.__lat = []
    document.addEventListener(
      'keydown',
      (e) => {
        const t0 = e.timeStamp
        requestAnimationFrame(() => setTimeout(() => g.__lat.push(performance.now() - t0), 0))
      },
      { capture: true },
    )
  })
}

async function measure(run: Running, names: Record<string, string>, label: string) {
  const { app, page } = run
  // 闲着 10 秒：什么都不做
  await snapshot(app, names)
  await page.waitForTimeout(10_000)
  const idle = await snapshot(app, names)

  // 打字
  const pane = page.locator('.pane:not([hidden])')
  await pane.locator('.cm-content').click()
  await page.keyboard.press('Meta+ArrowDown')
  await armLatency(page)
  const before = await snapshot(app, names)
  const t0 = Date.now()
  // 一边打字，右栏那个网页一边每 2.5 秒刷新一次
  let typing_ = true
  const reloads = (async () => {
    while (typing_) {
      await guest(page, 'location.reload()').catch(() => undefined)
      await page.waitForTimeout(2500)
    }
  })()
  // 一个字一个字打：每个键从发出去到软件收下（Playwright 那头等回话）多久，主进程忙的时候这一段变长（键盘事件先经过主进程那条线程）
  const rtt: number[] = []
  for (const ch of TYPED) {
    const k0 = Date.now()
    await page.keyboard.type(ch)
    const ms = Date.now() - k0
    rtt.push(ms)
    if (ms < 90) await page.waitForTimeout(90 - ms)
  }
  typing_ = false
  await reloads
  const typedMs = Date.now() - t0
  await page.waitForTimeout(300)
  const typing = await snapshot(app, names)
  const lat = (await page.evaluate(() => (window as unknown as { __lat: number[] }).__lat)) as number[]
  await expect.poll(() => guest(page, 'document.readyState'), { timeout: 60_000 }).toBe('complete')
  const text = await pane.locator('.cm-editor').evaluate((el) => (el as HTMLElement & { cnText: string }).cnText)
  await expect(page.locator('[data-testid="tab-acts"] [data-testid="save-state"]')).toHaveAttribute('data-state', 'saved', { timeout: 20_000 })
  const disk = readFileSync(join(run.vault, 'a.md'), 'utf8')
  void before

  // 网页栏：滚 3 秒的帧率
  const scroll = await guest<{ fps: number; p95: number; slow: number; n: number }>(
    page,
    `new Promise((done) => { const iv = []; const start = performance.now(); let last = 0; const max = document.documentElement.scrollHeight - innerHeight;
      const f = (ts) => { const t = (performance.now() - start) / 1000; if (t > 3) { const s = [...iv].sort((a, b) => a - b); return done({ fps: Math.round(iv.length / (iv.reduce((a, b) => a + b, 0) / 1000) * 10) / 10, p95: Math.round(s[Math.floor((s.length - 1) * 0.95)] * 10) / 10, slow: iv.filter((x) => x > 25).length, n: iv.length }) }
        if (last) iv.push(ts - last); last = ts; scrollTo(0, max * (0.5 - 0.5 * Math.cos(t * 2))); requestAnimationFrame(f) }; requestAnimationFrame(f) })`,
  )
  // 切标签：两个标签来回点，从点下去到那个标签的网页挂上 .on、再画一帧
  const tabs = web(page).getByRole('tablist', { name: '网页标签' }).getByRole('tab')
  const switches: number[] = []
  if ((await tabs.count()) >= 2) {
    for (let i = 0; i < 6; i++) {
      const target = tabs.nth(i % 2 === 0 ? 0 : 1)
      const ms = await target.evaluate(
        (el) =>
          new Promise<number>((done) => {
            const t0 = performance.now()
            ;(el.querySelector('button') as HTMLElement).click()
            const check = () => (el.getAttribute('aria-selected') === 'true' ? requestAnimationFrame(() => setTimeout(() => done(performance.now() - t0), 0)) : requestAnimationFrame(check))
            check()
          }),
      )
      switches.push(ms)
      await page.waitForTimeout(400)
    }
  }

  const result = {
    label,
    typing: {
      keys: lat.length,
      keyRttP50: pct(rtt, 0.5),
      keyRttP95: pct(rtt, 0.95),
      keyRttMax: pct(rtt, 1),
      p50: pct(lat, 0.5),
      p95: pct(lat, 0.95),
      max: pct(lat, 1),
      over50: lat.filter((x) => x > 50).length,
      over100: lat.filter((x) => x > 100).length,
      typedMs,
      lost: text.includes(TYPED) ? 0 : TYPED.length - commonPrefix(text.slice(NOTE.length), TYPED),
      savedOk: disk.includes(TYPED),
    },
    cpuTyping: { total: sum(typing.procs, (p) => p.cpu), byKind: byKind(typing.procs) },
    cpuIdle: { total: sum(idle.procs, (p) => p.cpu), byKind: byKind(idle.procs) },
    memMB: Math.round(sum(typing.procs, (p) => p.memKB) / 1024),
    procCount: typing.procs.length,
    web: { scroll, tabSwitchP50: pct(switches, 0.5), tabSwitchMax: pct(switches, 1) },
    procs: typing.procs.sort((a, b) => b.cpu - a.cpu),
    idleProcs: idle.procs.sort((a, b) => b.cpu - a.cpu),
  }
  return result
}

function commonPrefix(a: string, b: string) {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}

/** 开软件：右栏网页开两个标签（假网页），中间开那篇笔记，等插件后台起来 */
async function open(env: Record<string, string>, prepare?: (userData: string) => void): Promise<Running> {
  const run = await launch({ 'a.md': NOTE }, env, (vault) => prepare?.(join(vault, '..', 'user-data')))
  const { app, page } = run
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await fakeWeb(app)
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  await expect(web(page)).toBeVisible()
  await go(page, 'https://example.com/article')
  return run
}

async function secondTabAndNote(run: Running) {
  const { page } = run
  await web(page).getByRole('button', { name: '新网页' }).click()
  await go(page, BUSY_URL)
  await openNote(page, 'a')
  // 插件后台起来、第一次装好开的欢迎页这些先过去；欢迎页抢到前面的话，当前标签再开回那个请求多的网页
  await page.waitForTimeout(8000)
  if ((await guest(page, 'location.href')) !== BUSY_URL) await go(page, BUSY_URL)
}

test('Chrome 插件导入后打字、网页栏卡不卡：0 个、20 个全开、20 个全导入但全关', async () => {
  mkdirSync(OUT, { recursive: true })
  const fixtures: Fixture[] = []
  for (const d of readdirSync(FIX!).sort()) {
    const m = /^([a-p]{32})-(.+)$/.exec(d)
    if (!m) continue
    const dir = join(FIX!, d)
    const manifest = await readManifest(dir)
    fixtures.push({ id: m[1]!, version: m[2]!, dir, name: (await localizedName(dir, manifest)) || m[1]! })
  }
  const names = Object.fromEntries(fixtures.map((f) => [f.id, f.name]))
  const chrome = mkdtempSync(join(tmpdir(), 'cn-perf-chrome-'))
  mkdirSync(join(chrome, 'Default', 'Extensions'), { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(chrome, 'Default', 'Preferences'), '{}')
  for (const f of fixtures) {
    mkdirSync(join(chrome, 'Default', 'Extensions', f.id), { recursive: true })
    execFileSync('cp', ['-cR', f.dir, join(chrome, 'Default', 'Extensions', f.id, `${f.version}_0`)])
  }
  const build = execFileSync('git', ['-C', join(__dirname, '..'), 'rev-parse', '--short', 'HEAD']).toString().trim()
  const results: unknown[] = []
  const save = () => writeFileSync(join(OUT, 'perf.json'), JSON.stringify({ build, at: new Date().toISOString(), results }, null, 1))

  // 导一次（照用户的路径），拷下设置目录里插件那几样
  const cache = join(OUT, 'imported-user-data')
  {
    const run = await open({ CN_CHROME_ROOT: chrome })
    try {
      const { page } = run
      await webMore(page, '插件')
      const panel = page.getByRole('dialog', { name: '插件' })
      const t0 = Date.now()
      await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
      // 照用户的路径：清单里全选再导入（导入先勾选；修前的构建没有清单，直接导入）
      await expect(importDialog(page).or(page.locator('.toast-cn'))).toBeVisible({ timeout: 60_000 })
      if (await importDialog(page).isVisible()) await pickImport(page)
      await expect(page.locator('.toast-cn')).toContainText('导入了', { timeout: 180_000 })
      const importMs = Date.now() - t0
      await page.keyboard.press('Escape')
      await secondTabAndNote(run)
      if (SETS.includes('all')) {
        const r = await measure(run, names, '20 个全开（刚导入）')
        results.push({ ...r, importMs })
        console.log('EXT_PERF ' + JSON.stringify({ label: r.label, typing: r.typing, cpuTyping: r.cpuTyping.total, cpuIdle: r.cpuIdle.total, memMB: r.memMB, procs: r.procCount, web: r.web }))
        save()
      }
    } finally {
      await run.close({ keep: true })
      mkdirSync(cache, { recursive: true })
      for (const x of ['web/extensions', 'web/extensions.json', 'web/ext-api', 'web/extension-rules']) {
        if (existsSync(join(run.userData, x))) cpSync(join(run.userData, x), join(cache, x), { recursive: true })
      }
      rmRoot(join(run.userData, '..'))
    }
  }

  const withExts = (enabled: (id: string) => boolean) => (ud: string) => {
    cpSync(cache, ud, { recursive: true })
    const list = JSON.parse(readFileSync(join(ud, 'web', 'extensions.json'), 'utf8')) as { id: string; enabled: boolean }[]
    for (const r of list) r.enabled = enabled(r.id)
    writeFileSync(join(ud, 'web', 'extensions.json'), JSON.stringify(list))
  }
  const plan: [string, ((ud: string) => void) | undefined][] = []
  if (SETS.includes('none')) plan.push(['0 个插件', undefined])
  if (SETS.includes('off')) plan.push(['20 个全导入但全关', withExts(() => false)])
  if (SETS.includes('all2')) plan.push(['20 个全开（重开软件）', withExts(() => true)])
  if (SETS.includes('each')) for (const f of fixtures) plan.push([`只开 ${f.name}`, withExts((id) => id === f.id)])
  // only:<插件 id 开头几个字>：只开这一个（比如 only:gighm 是 AdBlock）；but:<…>：除了它都开
  for (const x of SETS.filter((x) => x.startsWith('only:'))) for (const f of fixtures.filter((f) => f.id.startsWith(x.slice(5)))) plan.push([`只开 ${f.name}`, withExts((id) => id === f.id)])
  for (const x of SETS.filter((x) => x.startsWith('but:'))) for (const f of fixtures.filter((f) => f.id.startsWith(x.slice(4)))) plan.push([`除了 ${f.name} 都开`, withExts((id) => id !== f.id)])
  for (const [label, prepare] of plan) {
    const run = await open({}, prepare)
    try {
      await secondTabAndNote(run)
      const r = await measure(run, names, label)
      results.push(r)
      console.log('EXT_PERF ' + JSON.stringify({ label: r.label, typing: r.typing, cpuTyping: r.cpuTyping.total, cpuIdle: r.cpuIdle.total, memMB: r.memMB, procs: r.procCount, web: r.web }))
      save()
    } finally {
      await run.close()
    }
  }
  rmRoot(chrome)
  save()
  console.log(`结果 → ${join(OUT, 'perf.json')}`)
})
