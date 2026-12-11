/**
 * 插件面板每一行的 CPU、内存（task-hvl0d），和插件吃资源的几种机制，用三个编的小插件测（不要真包，CI 也跑）：
 * - 「忙碌后台」：后台开一个隐藏页面（offscreen）一直在算（每 50 毫秒算 35 毫秒）；
 * - 「全站注入」：往所有网站注入内容脚本，没有后台；
 * - 「拦截规则」：静态拦截规则 3000 条（declarativeNetRequest）。
 * 照用户的路径从假 Chrome 导入，点开插件面板：每行有数、2 秒刷新一次、忙碌后台标出来；关面板就不再量；
 * 关掉忙碌后台后整个软件的 CPU 真的降下来；网页上 120 个请求过 3000 条规则，规则照样拦、主进程花的 CPU 打在输出里。
 */
import { expect, type ElectronApplication, type Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, rmRoot, webMore } from './app'
import { importDialog, installExtension, pickImport } from './fake-chrome-data'
import { solidPng } from './fixtures/png'
import { shotPart, shotTone, shotWindow } from './shots'

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = <T>(page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>

/** 3000 条拦截规则：||ads<i>.example.net^ 拦，另加一条拦 /banner/ */
function rules(): unknown[] {
  const out: unknown[] = Array.from({ length: 2999 }, (_, i) => ({ id: i + 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: `||ads${i}.example.net^`, resourceTypes: ['image', 'script', 'xmlhttprequest'] } }))
  out.push({ id: 3000, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/banner/', resourceTypes: ['image'] } })
  return out
}

/** 有 120 个请求的网页：图 100 张（其中 20 张会被拦：10 张 ads<i>.example.net、10 张 /banner/），接口 20 个 */
const BUSY_PAGE = `<!doctype html><meta charset="utf-8"><title>请求很多的网页</title><h1>请求很多的网页</h1>
${Array.from({ length: 80 }, (_, i) => `<img src="https://img${i % 8}.cdn.example.org/p/${i}.png" width="2" height="2">`).join('')}
${Array.from({ length: 10 }, (_, i) => `<img src="https://ads${i * 97}.example.net/x.png" width="2" height="2">`).join('')}
${Array.from({ length: 10 }, (_, i) => `<img src="https://img.cdn.example.org/banner/${i}.png" width="2" height="2">`).join('')}
<script>for (let i = 0; i < 20; i++) fetch('https://api.example.org/feed?page=' + i).catch(() => {})</script>`

const ARTICLE = `<!doctype html><meta charset="utf-8"><title>Field notes</title><h1>Field notes: walking the black sand beach</h1><p>The black sand beach stretches for almost two kilometres.</p>`

async function fakeWeb(app: ElectronApplication) {
  await app.evaluate(({ session }, [busy, article]) => {
    const ses = session.fromPartition('persist:web')
    const g = globalThis as unknown as { __served: number }
    g.__served = 0
    const reply = (req: Request) => {
      const u = new URL(req.url)
      g.__served++
      if (u.pathname === '/busy') return new Response(busy, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      if (u.pathname === '/article') return new Response(article, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      if (u.pathname.endsWith('.png')) return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'), { headers: { 'content-type': 'image/png' } })
      return new Response('{}', { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } })
    }
    ses.protocol.handle('https', reply)
  }, [BUSY_PAGE, ARTICLE] as const)
}

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

/** 整个软件各进程这 secs 秒里一共占几个核的百分比（cumulativeCPUUsage 前后相减；percentCPUUsage 是除过核数的，不用） */
async function appCpu(app: ElectronApplication, secs: number) {
  return app.evaluate(async ({ app }, secs) => {
    const sum = () => app.getAppMetrics().reduce((n, m) => n + (m.cpu.cumulativeCPUUsage ?? 0), 0)
    const a = sum()
    await new Promise((r) => setTimeout(r, secs * 1000))
    return Math.round(((sum() - a) / secs) * 1000) / 10
  }, secs)
}

test('插件面板的 CPU、内存：每行有数、2 秒刷新、占得多的标出来、关面板不量；关掉忙碌后台 CPU 降下来；3000 条拦截规则照拦、主进程不忙', async () => {
  test.setTimeout(180_000)
  const chrome = mkdtempSync(join(tmpdir(), 'cn-usage-chrome-'))
  const prof = join(chrome, 'Default')
  mkdirSync(prof, { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '测试用户' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(prof, 'Preferences'), JSON.stringify({ extensions: { settings: {} } }))
  // 后台一直在算：service worker 闲 30 秒就会被停，一直跑的插件（Zotero 这类）是开一个隐藏页面（offscreen）在里面跑
  installExtension(
    prof,
    { name: '忙碌后台', permissions: ['offscreen'], background: { service_worker: 'bg.js' } },
    {
      'bg.js': "chrome.offscreen.createDocument({ url: 'busy.html', reasons: ['WORKERS'], justification: '一直在算' })",
      'busy.html': '<!doctype html><script src="busy.js"></script>',
      // 隐藏页面自己的定时器会被压到一秒一次，算的放进 Worker（不压）
      'busy.js': "new Worker('worker.js')",
      'worker.js': 'setInterval(() => { const t = Date.now(); while (Date.now() - t < 35); }, 50)',
    },
  )
  installExtension(prof, { name: '全站注入', content_scripts: [{ matches: ['<all_urls>'], js: ['cs.js'], run_at: 'document_idle' }] }, { 'cs.js': 'document.documentElement.dataset.injected = "yes"' })
  installExtension(
    prof,
    { name: '拦截规则', permissions: ['declarativeNetRequest'], declarative_net_request: { rule_resources: [{ id: 'main', enabled: true, path: 'rules.json' }] }, background: { service_worker: 'bg.js' } },
    { 'rules.json': JSON.stringify(rules()), 'bg.js': '' },
  )

  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { app, page } = run
  const out: Record<string, unknown> = {}
  try {
    await fakeWeb(app)
    // 量的时候数一数 getAppMetrics 叫了几次（插件面板那一列靠它）
    await app.evaluate(({ app }) => {
      const g = globalThis as unknown as { __metrics: number }
      g.__metrics = 0
      const orig = app.getAppMetrics.bind(app)
      app.getAppMetrics = () => (g.__metrics++, orig())
    })
    const calls = () => app.evaluate(() => (globalThis as unknown as { __metrics: number }).__metrics)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, 'https://news.example.org/article')

    // 从 Chrome 导入三个
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    // 照用户的路径：清单里全选再导入（导入先勾选）
    await pickImport(page)
    await expect(page.locator('.toast-cn')).toContainText('从 Chrome「测试用户」导入了 3 个', { timeout: 30_000 })
    const row = (n: string) => panel.getByRole('listitem', { name: n })

    // 每行有数：忙碌后台在跑、占得多（CPU 那个数标黄、前面有 warning）
    const busy = row('忙碌后台').getByTestId('ext-usage')
    await expect(busy.getByTestId('ext-cpu')).toHaveClass('hi', { timeout: 15_000 })
    await expect(busy.locator('.warn')).toBeVisible()
    const busyCpu = parseFloat((await busy.getByTestId('ext-cpu').innerText()).replace('%', ''))
    expect(busyCpu).toBeGreaterThanOrEqual(5)
    await expect(busy.getByTestId('ext-mem')).toHaveText(/^\d+ MB$/)
    await expect(busy).toHaveAttribute('data-tip', /占用较高/)
    // 全站注入：没有后台，未运行；注入网页的部分写明和网页共用
    const inj = row('全站注入').getByTestId('ext-usage')
    await expect(inj).toHaveText('未运行')
    await expect(inj).toHaveAttribute('data-tip', /和网页共用/)
    // 拦截规则：后台在跑，不占多少
    await expect(row('拦截规则').getByTestId('ext-mem')).toHaveText(/^\d+ MB$/)
    out['忙碌后台'] = await busy.getAttribute('data-tip')
    out['拦截规则'] = await row('拦截规则').getByTestId('ext-usage').getAttribute('data-tip')

    // 2 秒刷新一次：6 秒里问了 3 次上下
    const c0 = await calls()
    await page.waitForTimeout(6200)
    const c1 = await calls()
    expect(c1 - c0).toBeGreaterThanOrEqual(3)
    expect(c1 - c0).toBeLessThanOrEqual(5)
    await page.screenshot({ path: test.info().outputPath('panel.png') })

    // 关面板就不量
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    const c2 = await calls()
    await page.waitForTimeout(5000)
    expect(await calls()).toBe(c2)

    // 关掉忙碌后台：整个软件的 CPU 降下来（各量 4 秒）
    const before = await appCpu(app, 4)
    await webMore(page, '插件')
    await panel.getByRole('switch', { name: '启用 忙碌后台' }).click()
    await expect(panel.getByRole('switch', { name: '启用 忙碌后台' })).toHaveAttribute('aria-checked', 'false')
    await expect(row('忙碌后台').getByTestId('ext-usage')).toHaveCount(0)
    await page.keyboard.press('Escape')
    const after = await appCpu(app, 4)
    out['整个软件CPU（忙碌后台开着 → 关掉）'] = `${before}% → ${after}%`
    expect(after).toBeLessThan(before - 30)

    // 全站注入真的进了网页；3000 条规则照拦（20 张该拦的图没出来），主进程花的 CPU
    await go(page, 'https://news.example.org/article')
    expect(await guest(page, 'document.documentElement.dataset.injected')).toBe('yes')
    // 只进网页，不进软件自己的页面（编辑器那页在别的分区，插件只装在网页分区里）
    expect(await page.evaluate(() => document.documentElement.dataset.injected ?? null)).toBeNull()
    const cpu0 = await app.evaluate(() => {
      const c = process.cpuUsage()
      return c.user + c.system
    })
    await go(page, 'https://news.example.org/busy')
    await page.waitForTimeout(1500)
    const mainMs = Math.round(((await app.evaluate(() => {
      const c = process.cpuUsage()
      return c.user + c.system
    })) - cpu0) / 1000)
    const broken = await guest<number>(page, `[...document.images].filter((i) => i.complete && i.naturalWidth === 0).length`)
    const shown = await guest<number>(page, `[...document.images].filter((i) => i.naturalWidth > 0).length`)
    out['120 个请求过 3000 条规则：主进程 CPU 毫秒'] = mainMs
    out['拦下的图 / 出来的图'] = `${broken} / ${shown}`
    expect(broken).toBe(20)
    expect(shown).toBe(80)
    console.log('EXT_USAGE ' + JSON.stringify(out))
  } finally {
    await run.close()
    rmRoot(chrome)
  }
})

/**
 * 交付页的截图（只在给了 CN_SHOTS 时跑，CN_SHOT_TONE=dark 换深色）：五个编的插件，插件面板开着等两轮刷新再截。
 * 修前的构建没有这一列，照样截（修前修后并排用）。
 */
test('交付截图：插件面板的 CPU、内存那一列', async () => {
  test.skip(!process.env.CN_SHOTS, '只在截交付图时跑（CN_SHOTS）')
  test.setTimeout(120_000)
  const chrome = mkdtempSync(join(tmpdir(), 'cn-usage-shot-'))
  const prof = join(chrome, 'Default')
  mkdirSync(prof, { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '测试用户' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(prof, 'Preferences'), JSON.stringify({ extensions: { settings: {} } }))
  const icon = (c: [number, number, number]) => solidPng(32, 32, c)
  const act = (name: string) => ({ action: { default_title: name, default_icon: { '32': 'i.png' } } })
  installExtension(prof, { name: '单词本', ...act('单词本'), background: { service_worker: 'bg.js' } }, { 'bg.js': '', 'i.png': icon([31, 154, 135]) })
  installExtension(prof, { name: '网页翻译', ...act('网页翻译'), background: { service_worker: 'bg.js' }, content_scripts: [{ matches: ['<all_urls>'], js: ['cs.js'] }] }, { 'bg.js': 'globalThis.cache = new Array(4_000_000).fill(1.5)', 'cs.js': '', 'i.png': icon([45, 110, 200]) })
  installExtension(
    prof,
    { name: '拦广告', ...act('拦广告'), permissions: ['declarativeNetRequest'], declarative_net_request: { rule_resources: [{ id: 'main', enabled: true, path: 'rules.json' }] }, background: { service_worker: 'bg.js' } },
    { 'rules.json': JSON.stringify(rules()), 'bg.js': 'globalThis.lists = Array.from({ length: 36_000_000 }, (_, i) => i * 1.1)', 'i.png': icon([200, 50, 50]) },
  )
  installExtension(prof, { name: '视频倍速', ...act('视频倍速'), background: { service_worker: 'bg.js' } }, { 'bg.js': 'setInterval(() => { const t = Date.now(); while (Date.now() - t < 12); }, 50)', 'i.png': icon([208, 101, 28]) })
  installExtension(prof, { name: '划词笔记', content_scripts: [{ matches: ['<all_urls>'], js: ['cs.js'] }] }, { 'cs.js': '' })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { app, page } = run
  try {
    await shotTone(page)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 900))
    await fakeWeb(app)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, 'https://news.example.org/article')
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    // 修前的构建没有勾选清单，直接导入
    await expect(importDialog(page).or(page.locator('.toast-cn'))).toBeVisible({ timeout: 30_000 })
    if (await importDialog(page).isVisible()) await pickImport(page)
    await expect(page.locator('.toast-cn')).toContainText('导入了 5 个', { timeout: 30_000 })
    // 后台都起来、刷两轮
    await page.waitForTimeout(9000)
    await page.mouse.move(5, 400)
    // 面板上面是软件自带的插件，滚到 Chrome 扩展程序那几行
    await panel.getByRole('list', { name: '插件列表' }).getByRole('listitem').last().scrollIntoViewIfNeeded()
    await shotPart(panel, 'ext-panel')
    await shotPart(panel.getByRole('list', { name: '插件列表' }), 'ext-list')
    await shotWindow(run, 'ext-window')
    const heavy = panel.getByRole('listitem', { name: '视频倍速' }).getByTestId('ext-usage')
    if (await heavy.count()) {
      await heavy.hover()
      await page.waitForTimeout(800)
      await shotWindow(run, 'ext-tip')
    }
  } finally {
    await run.close()
    rmRoot(chrome)
  }
})
