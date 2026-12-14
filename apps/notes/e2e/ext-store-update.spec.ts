// 商店插件（task-9ht1l）：商店签名检查、自动更新、第一次启动自动装。全用本机假商店、假更新服务器（不对外连）：
// - 假商店的包用 e2e/fake-crx.ts 的假商店钥匙签，软件在测试模式认它（CN_STORE_TEST_PUBLISHER）；
// - 更新照 Chrome 的 update2/crx 协议答（CN_EXT_UPDATE_URL），第一次和以后多久查一次用 CN_EXT_UPDATE_FIRST_MS / EVERY_MS 缩短；
// - 第一次启动自动装的名单用 CN_EXT_BUNDLED 换成假包。重开软件用同一个设置目录（CN_USER_DATA）。
// 交付图：CN_SHOTS=<目录>（CN_SHOT_TONE=dark 深色）。
import { expect, test, type Page } from '@playwright/test'
import { createHash, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rmRoot, type Running, webMore, widenRight } from './app'
import { importDialog, installExtension, pickImport } from './fake-chrome-data'
import { buildCrx, type FakeCrx, TEST_PUBLISHER_HASH } from './fake-crx'
import { solidPng } from './fixtures/png'
import { shotPart, shotTone, shotWindow } from './shots'

let store: Server
let base: string
/** 假商店卖的最新版：id → 包；/crx/<id> 和更新答的 /blob/<id> 都给它 */
const latest = new Map<string, { version: string; crx: Buffer }>()
/** 假商店、假更新服务器收到的请求（路径） */
const hits: string[] = []

/** 照 Chrome 更新协议答：x=id%3D…%26v%3D…%26uc，有新版给 codebase、hash_sha256，没有 noupdate */
function answerUpdate(u: URL): string {
  const apps = u.searchParams.getAll('x').map((x) => {
    const p = new URLSearchParams(x)
    const id = p.get('id')!
    const l = latest.get(id)
    if (!l || l.version === p.get('v')) return `<app appid="${id}" status="ok"><updatecheck status="noupdate"/></app>`
    const sha = createHash('sha256').update(l.crx).digest('hex')
    return `<app appid="${id}" status="ok"><updatecheck codebase="${base}/blob/${id}" hash_sha256="${sha}" size="${l.crx.length}" status="ok" version="${l.version}"/></app>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?><gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">${apps.join('')}</gupdate>`
}

test.beforeAll(async () => {
  store = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    const p = u.pathname
    hits.push(p)
    const m = /^\/(?:crx|blob)\/([a-p]{32})$/.exec(p)
    if (m) return latest.has(m[1]!) ? res.writeHead(200, { 'content-type': 'application/x-chrome-extension' }).end(latest.get(m[1]!)!.crx) : res.writeHead(204).end()
    if (p === '/update') return res.writeHead(200, { 'content-type': 'text/xml' }).end(answerUpdate(u))
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const page = (t: string, b: string) => `<!doctype html><meta charset="utf-8"><title>${t}</title><body style="margin:0;padding:16px;font:15px -apple-system,sans-serif;background:#fff;color:#111"><h1 style="font-size:20px;margin:0 0 12px">${t}</h1>${b}</body>`
    const d = /^\/detail\/[^/]+\/([a-p]{32})$/.exec(p)
    if (d) return res.end(page('Chrome 应用商店', `<p>假商店页 · ${d[1]}</p><button disabled>添加至 Chrome</button>`))
    res.end(page('Lecture 3 · 线性代数', '<p>第 3 讲：矩阵乘法</p>'))
  })
  await new Promise<void>((r) => store.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(store.address() as AddressInfo).port}`
})
test.afterAll(() => store.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const bar = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })
const panel = (page: Page) => page.getByRole('dialog', { name: '插件' })
const toast = (page: Page) => page.locator('.toast-cn')
/** 后台自动装好那一句：底栏那一格（偏好「提示按四类放」，task-vv9nd） */
const barToast = (page: Page) => page.getByTestId('toast-bar')
const guest = <T = unknown>(page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
/** 插件面板用的那份列表（插件 id → 版本、开没开） */
const exts = (page: Page) => page.evaluate(async () => Object.fromEntries((await window.cnWeb.extensions()).map((x) => [x.name, `${x.version}${x.enabled ? '' : ' 关'}${x.error ? ` 错：${x.error}` : ''}`])))
const count = (p: string) => hits.filter((h) => h === p).length

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await page.getByRole('navigation', { name: '右栏' }).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

/** 有按钮、有内容脚本的假插件（内容脚本在网页上记下自己的版本） */
function fakeExt(name: string, version: string, o: { key?: { publicKey: KeyObject; privateKey: KeyObject }; publisher?: boolean; tamper?: boolean; permissions?: string[]; hosts?: string[]; heavy?: boolean } = {}): FakeCrx {
  return buildCrx(
    {
      'manifest.json': JSON.stringify({
        manifest_version: 3,
        name,
        version,
        update_url: 'https://clients2.google.com/service/update2/crx',
        // heavy：照真的沉浸式翻译要的那几样，shared/ext-weight.ts 估成「高」：看所有网站的网络请求、隐藏页面加定时器、注入所有网站
        ...(o.permissions ? { permissions: o.permissions } : o.heavy ? { permissions: ['storage', 'webRequest', 'offscreen', 'alarms'] } : {}),
        ...(o.hosts ? { host_permissions: o.hosts } : o.heavy ? { host_permissions: ['<all_urls>'] } : {}),
        icons: { '32': 'i.png' },
        action: { default_title: name, default_icon: { '32': 'i.png' } },
        content_scripts: [o.heavy ? { matches: ['<all_urls>'], js: ['c.js'], all_frames: true, run_at: 'document_start' } : { matches: ['http://127.0.0.1/*'], js: ['c.js'], run_at: 'document_end' }],
      }),
      // 图标颜色照名字定（网页栏那排看得出是两颗）
      'i.png': solidPng(32, 32, name === 'Global Speed' ? [70, 120, 200] : [214, 80, 120]),
      'c.js': `document.documentElement.dataset[${JSON.stringify(name.replace(/\W/g, '') || 'x')}] = ${JSON.stringify(version)}`,
    },
    { ...(o.key ? { key: o.key } : {}), ...(o.publisher === false ? { publisher: false } : {}), ...(o.tamper ? { tamper: true } : {}) },
  )
}

/** 起软件：同一个设置目录重开（CN_USER_DATA），stdout 里的主进程日志收着 */
async function start(userData: string, env: Record<string, string>): Promise<Running & { log: string[] }> {
  const run = await launch({ 'a.md': '# a\n' }, { CN_USER_DATA: userData, CN_STORE_TEST_ORIGIN: base, CN_STORE_TEST_PUBLISHER: TEST_PUBLISHER_HASH, ...env })
  const log: string[] = []
  run.app.process().stdout?.on('data', (d: Buffer) => log.push(...d.toString().split('\n')))
  run.app.process().stderr?.on('data', (d: Buffer) => log.push(...d.toString().split('\n')))
  return Object.assign(run, { log })
}

const bundledState = (userData: string) => JSON.parse(readFileSync(join(userData, 'web', 'extensions-bundled.json'), 'utf8')) as Record<string, { state: string; error?: string }>

test('第一次启动自动装：两个都装上、开着、在网页栏，底栏「已安装 …」带「管理」；验签不过的那个不装；重开不重装；移除的不装回来', async () => {
  const tr = fakeExt('沉浸式翻译', '1.35.4', { heavy: true })
  const gs = fakeExt('Global Speed', '3.4.124')
  const bad = fakeExt('坏包', '1.0.0', { publisher: false })
  for (const x of [tr, gs, bad]) latest.set(x.id, { version: '', crx: x.crx })
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-bundled-'))
  const userData = join(root, 'user-data')
  const env = { CN_CRX_URL: `${base}/crx/{id}`, CN_EXT_BUNDLED: [tr.id, gs.id, bad.id].join(',') }
  try {
    let run = await start(userData, env)
    try {
      await shotTone(run.page)
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
      // 后台装好：底栏那一格说一句，带「管理」
      await expect(barToast(run.page)).toContainText('已安装「沉浸式翻译」、「Global Speed」', { timeout: 30_000 })
      const manage = barToast(run.page).getByRole('button', { name: '管理' })
      await expect(manage).toBeVisible()
      await shotPart(barToast(run.page), 'ext-bundled-toast')
      await shotWindow(run, 'ext-bundled-window')
      expect(await exts(run.page)).toEqual({ 沉浸式翻译: '1.35.4', 'Global Speed': '3.4.124' })
      // 坏包：验签不过，没装，记着下次再装
      expect(bundledState(userData)[bad.id]).toMatchObject({ state: 'failed', error: '插件包里没有 Chrome 应用商店的签名' })
      expect(bundledState(userData)[tr.id]!.state).toBe('installed')
      // 「管理」：开网页「⋯ › 插件」
      await manage.click()
      await expect(panel(run.page)).toBeVisible()
      const list = panel(run.page).getByRole('list', { name: '插件列表' })
      await expect(list.getByRole('listitem', { name: '沉浸式翻译' })).toBeVisible()
      await expect(list.getByRole('listitem', { name: 'Global Speed' })).toBeVisible()
      await expect(list.getByRole('listitem', { name: '坏包' })).toHaveCount(0)
      // 来源（照 Chrome 扩展程序详情页）
      await expect(list.getByRole('listitem', { name: '沉浸式翻译' })).toContainText('来源：Chrome 应用商店')
      await list.evaluate((el) => el.scrollIntoView({ block: 'end' }))
      await shotPart(panel(run.page), 'ext-bundled-panel')
      await run.page.keyboard.press('Escape')
      // 开着、固定在网页栏，内容脚本进网页
      await go(run.page, `${base}/plain`)
      // 我们自己的彩色插件（双语翻译、拦广告，task-m73jf）排在 Chrome 插件前面、固定显示；照设计页 380 宽时 Chrome 插件先收进拼图。
      // 地址栏那一排照 Chrome 重排（拿掉横排标签、「ab ⌄」、引号）以前，右栏拉宽 60 给这两颗腾出地方，下面照旧量 Chrome 插件；
      // 2026-12-12 微信读书、书签管家也成了那一排里的一颗（task-0cdg7）：我们的六颗加两颗 Chrome 插件在 470 以下放不下，
      // 470 起地址块最窄的宽从 60 变 190（ActionButtons 量法），所以拉到 660 宽（比五颗时再宽 60）
      await widenRight(run.page, 280)
      await expect(bar(run.page).getByRole('button', { name: '沉浸式翻译', exact: true })).toBeVisible()
      await expect(bar(run.page).getByRole('button', { name: 'Global Speed', exact: true })).toBeVisible()
      await expect.poll(() => guest(run.page, 'document.documentElement.dataset.GlobalSpeed ?? "none"'), { timeout: 10_000 }).toBe('3.4.124')
      await shotPart(web(run.page).locator('.wrow1'), 'ext-bundled-bar')
      // 沉浸式翻译估成占用资源高（Global Speed 照 12-11 甲线实测调过的估法是低），但随软件安装的不算进「已导入 N 个扩展程序，其中 X 个占用资源较多」（只算从 Chrome 导入的）：
      // 装好以后让那条提示重新判一次（清掉「提示过」、重新载入界面），判完（又记下「提示过」）也不出
      expect(await run.page.evaluate(async () => (await window.cnWeb.extensions()).map((x) => `${x.name}:${x.weight}`).sort())).toEqual(['Global Speed:low', '沉浸式翻译:high'])
      await run.page.evaluate(() => localStorage.removeItem('cn.ext-heavy-hint'))
      await run.page.reload()
      await expect(run.page.locator('.vault b')).toHaveText('测试库')
      await expect.poll(() => run.page.evaluate(() => localStorage.getItem('cn.ext-heavy-hint')), { timeout: 10_000 }).toBe('1')
      await run.page.waitForTimeout(500)
      await expect(run.page.getByTestId('ext-heavy-hint')).toHaveCount(0)
    } finally {
      await run.close()
    }

    // 重开：装过的不重装、不再提示；坏包照样再试一次
    hits.length = 0
    run = await start(userData, env)
    try {
      await expect.poll(() => count(`/crx/${bad.id}`), { timeout: 30_000 }).toBe(1)
      await expect.poll(() => run.log.some((l) => l.includes('[ext-bundled] 装上 0 个')), { timeout: 10_000 }).toBe(true)
      expect(count(`/crx/${tr.id}`) + count(`/crx/${gs.id}`)).toBe(0)
      await expect(barToast(run.page).filter({ hasText: '已安装' })).toHaveCount(0)
      // 用户在插件面板里移除 Global Speed
      await go(run.page, `${base}/plain`)
      await webMore(run.page, '插件')
      await panel(run.page).getByRole('button', { name: '移除 Global Speed' }).click()
      await expect(panel(run.page).getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: 'Global Speed' })).toHaveCount(0)
    } finally {
      await run.close()
    }

    // 再重开：移除的不装回来，记成 removed
    hits.length = 0
    run = await start(userData, env)
    try {
      await expect.poll(() => run.log.some((l) => l.includes('[ext-bundled] 装上 0 个')), { timeout: 30_000 }).toBe(true)
      expect(count(`/crx/${gs.id}`)).toBe(0)
      expect(bundledState(userData)[gs.id]!.state).toBe('removed')
      expect(await exts(run.page)).toEqual({ 沉浸式翻译: '1.35.4' })
    } finally {
      await run.close()
    }
  } finally {
    rmRoot(root)
  }
})

test('第一次启动没网：不报错，各自记着没装上；联网后再启动补装', async () => {
  const tr = fakeExt('沉浸式翻译', '1.35.4')
  const gs = fakeExt('Global Speed', '3.4.124')
  for (const x of [tr, gs]) latest.set(x.id, { version: '', crx: x.crx })
  const dead = createServer()
  await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r))
  const deadPort = (dead.address() as AddressInfo).port
  await new Promise<void>((r) => dead.close(() => r()))
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-bundled-'))
  const userData = join(root, 'user-data')
  try {
    let run = await start(userData, { CN_CRX_URL: `http://127.0.0.1:${deadPort}/crx/{id}`, CN_EXT_BUNDLED: `${tr.id},${gs.id}` })
    try {
      await expect.poll(() => run.log.some((l) => l.includes('[ext-bundled] 装上 0 个')), { timeout: 30_000 }).toBe(true)
      expect(bundledState(userData)[tr.id]).toMatchObject({ state: 'failed', error: expect.stringContaining('net::ERR_CONNECTION_REFUSED') })
      expect(bundledState(userData)[gs.id]!.state).toBe('failed')
      // 不弹错
      await expect(barToast(run.page)).toHaveCount(0)
      expect(await exts(run.page)).toEqual({})
    } finally {
      await run.close()
    }
    run = await start(userData, { CN_CRX_URL: `${base}/crx/{id}`, CN_EXT_BUNDLED: `${tr.id},${gs.id}` })
    try {
      await expect(barToast(run.page)).toContainText('已安装「沉浸式翻译」、「Global Speed」', { timeout: 30_000 })
      expect(await exts(run.page)).toEqual({ 沉浸式翻译: '1.35.4', 'Global Speed': '3.4.124' })
    } finally {
      await run.close()
    }
  } finally {
    rmRoot(root)
  }
})

test('商店页点安装：开发者自己签、没有商店签名的包装不上，报「没有 Chrome 应用商店的签名」', async () => {
  const self = fakeExt('自签插件', '1.0.0', { publisher: false })
  latest.set(self.id, { version: '1.0.0', crx: self.crx })
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-store-'))
  try {
    const run = await start(join(root, 'user-data'), { CN_CRX_URL: `${base}/crx/{id}` })
    try {
      await go(run.page, `${base}/detail/self/${self.id}`)
      await webMore(run.page, '插件')
      await panel(run.page).getByRole('group', { name: 'Chrome 应用商店' }).getByRole('button', { name: '安装' }).click()
      await expect(toast(run.page)).toContainText('插件包里没有 Chrome 应用商店的签名', { timeout: 20_000 })
      await expect(panel(run.page).getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '自签插件' })).toHaveCount(0)
      expect(existsSync(join(root, 'user-data', 'web', 'extensions', self.id))).toBe(false)
    } finally {
      await run.close()
    }
  } finally {
    rmRoot(root)
  }
})

test('自动更新：有新版就换（版本跟着变、网页里是新版的脚本，旧版进回收处）；没新版不下载；新版验签不过不换、旧版照用；断网不报错', async () => {
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const v1 = fakeExt('单词本', '2.0.1', { key })
  const v2 = fakeExt('单词本', '2.1.0', { key })
  const v3 = fakeExt('单词本', '2.2.0', { key, publisher: false })
  latest.set(v1.id, { version: '2.0.1', crx: v1.crx })
  // 更新服务器单独一个，最后关掉它当断网
  const upd = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    hits.push(`upd${u.pathname}`)
    res.writeHead(200, { 'content-type': 'text/xml' }).end(answerUpdate(u))
  })
  await new Promise<void>((r) => upd.listen(0, '127.0.0.1', r))
  const updUrl = `http://127.0.0.1:${(upd.address() as AddressInfo).port}/update`
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-update-'))
  const userData = join(root, 'user-data')
  try {
    const run = await start(userData, { CN_CRX_URL: `${base}/crx/{id}`, CN_EXT_UPDATE_URL: updUrl, CN_EXT_UPDATE_FIRST_MS: '1500', CN_EXT_UPDATE_EVERY_MS: '1500' })
    try {
      // 商店页点安装 2.0.1（真走一遍）
      await go(run.page, `${base}/detail/wordbook/${v1.id}`)
      await webMore(run.page, '插件')
      await panel(run.page).getByRole('group', { name: 'Chrome 应用商店' }).getByRole('button', { name: '安装' }).click()
      await expect(toast(run.page)).toContainText('已安装「单词本」', { timeout: 20_000 })
      await run.page.keyboard.press('Escape')
      // 没新版：问过两遍，一次都不下载
      const asked = count('upd/update')
      await expect.poll(() => count('upd/update'), { timeout: 20_000 }).toBeGreaterThanOrEqual(asked + 2)
      expect(count(`/blob/${v1.id}`)).toBe(0)

      // 商店出了 2.1.0：换上
      latest.set(v1.id, { version: '2.1.0', crx: v2.crx })
      await expect.poll(() => exts(run.page), { timeout: 20_000 }).toEqual({ 单词本: '2.1.0' })
      expect(count(`/blob/${v1.id}`)).toBe(1)
      await go(run.page, `${base}/plain`)
      await expect.poll(() => guest(run.page, 'document.documentElement.dataset["单词本".replace(/\\W/g, "") || "x"] ?? "none"'), { timeout: 10_000 }).toBe('2.1.0')
      await webMore(run.page, '插件')
      await expect(panel(run.page).getByRole('group', { name: 'Chrome 应用商店' })).toHaveCount(0)
      await expect(panel(run.page).getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '单词本' }).locator('b')).toHaveAttribute('title', '单词本 2.1.0')
      await run.page.keyboard.press('Escape')
      // 旧版在回收处
      const recycle = join(userData, 'web', '回收')
      expect(readFileSync(join(recycle, '记录.txt'), 'utf8')).toContain(`换下插件 ${v1.id} 的旧版本 2.0.1`)
      // 2.1.0 是最新的：再问两遍，不再下载
      const n = count('upd/update')
      await expect.poll(() => count('upd/update'), { timeout: 20_000 }).toBeGreaterThanOrEqual(n + 2)
      expect(count(`/blob/${v1.id}`)).toBe(1)

      // 2.2.0 没有商店签名：下了、验不过、不换，2.1.0 照用
      latest.set(v1.id, { version: '2.2.0', crx: v3.crx })
      await expect.poll(() => run.log.some((l) => l.includes(`${v1.id} 更新到 2.2.0 失败，旧版照用：插件包里没有 Chrome 应用商店的签名`)), { timeout: 20_000 }).toBe(true)
      expect(await exts(run.page)).toEqual({ 单词本: '2.1.0' })
      await run.page.reload()
      await expect(run.page.locator('.vault b')).toHaveText('测试库')
      await go(run.page, `${base}/plain`)
      await expect.poll(() => guest(run.page, 'document.documentElement.dataset["单词本".replace(/\\W/g, "") || "x"] ?? "none"'), { timeout: 10_000 }).toBe('2.1.0')

      // 断网：更新服务器关了，查不到就跳过，不报错
      await new Promise<void>((r) => upd.close(() => r()))
      await expect.poll(() => run.log.some((l) => l.includes('[ext-update] 查更新失败，下次再查')), { timeout: 20_000 }).toBe(true)
      await expect(toast(run.page)).toHaveCount(0)
      expect(await exts(run.page)).toEqual({ 单词本: '2.1.0' })
    } finally {
      await run.close()
    }
  } finally {
    upd.close()
    rmRoot(root)
  }
})

test('交付图「修前」：没有自动装时第一次启动，网页栏和插件面板是空的（只在 CN_SHOTS 时跑）', async () => {
  test.skip(!process.env.CN_SHOTS, '只截交付图')
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-before-'))
  try {
    const run = await start(join(root, 'user-data'), {})
    try {
      await shotTone(run.page)
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
      await go(run.page, `${base}/plain`)
      await shotPart(web(run.page).locator('.wrow1'), 'ext-bundled-bar-before')
      await webMore(run.page, '插件')
      await panel(run.page).getByRole('list', { name: '插件列表' }).evaluate((el) => el.scrollIntoView({ block: 'end' }))
      await shotPart(panel(run.page), 'ext-bundled-panel-before')
      await shotWindow(run, 'ext-bundled-window-before')
    } finally {
      await run.close()
    }
  } finally {
    rmRoot(root)
  }
})

test('要更多权限的更新：权限不变、变少的照常换；多了网站、多了接口权限的不换，插件面板那一行「新版本需要更多权限 · 查看」，取消留旧版、接受换上', async () => {
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pkg = (v: string, permissions: string[], hosts: string[] = []) => fakeExt('单词本', v, { key, permissions, hosts })
  const v1 = pkg('1.0.0', ['storage', 'notifications'])
  latest.set(v1.id, { version: '1.0.0', crx: v1.crx })
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-perm-'))
  const userData = join(root, 'user-data')
  const row = (page: Page) => panel(page).getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '单词本' })
  const checks = () => count('/update')
  /** 等更新服务器再被问两遍（前一遍的下载、换上都做完了） */
  const twoMore = async () => {
    const n = checks()
    await expect.poll(checks, { timeout: 20_000 }).toBeGreaterThanOrEqual(n + 2)
  }
  try {
    const run = await start(userData, { CN_CRX_URL: `${base}/crx/{id}`, CN_EXT_UPDATE_URL: `${base}/update`, CN_EXT_UPDATE_FIRST_MS: '1500', CN_EXT_UPDATE_EVERY_MS: '1500' })
    try {
      await shotTone(run.page)
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
      await go(run.page, `${base}/detail/wordbook/${v1.id}`)
      await webMore(run.page, '插件')
      await panel(run.page).getByRole('group', { name: 'Chrome 应用商店' }).getByRole('button', { name: '安装' }).click()
      await expect(toast(run.page)).toContainText('已安装「单词本」', { timeout: 20_000 })
      await run.page.keyboard.press('Escape')

      // 权限不变：照常换
      latest.set(v1.id, { version: '1.1.0', crx: pkg('1.1.0', ['storage', 'notifications']).crx })
      await expect.poll(() => exts(run.page), { timeout: 20_000 }).toEqual({ 单词本: '1.1.0' })
      // 只少了权限：照常换
      latest.set(v1.id, { version: '1.2.0', crx: pkg('1.2.0', ['storage']).crx })
      await expect.poll(() => exts(run.page), { timeout: 20_000 }).toEqual({ 单词本: '1.2.0' })

      for (const [what, perms, hosts, line] of [
        ['多了网站', ['storage'], ['https://example.org/*'], '读取和更改你在 example.org 上的数据'],
        ['多了接口权限', ['storage', 'bookmarks'], ['https://example.org/*'], '读取和更改你的书签'],
      ] as const) {
        const now = (await exts(run.page))['单词本']!
        const [a, b] = what === '多了网站' ? ['2.0.0', '2.1.0'] : ['3.0.0', '3.1.0']
        // 新版要更多权限：下好但不换，旧版照用
        latest.set(v1.id, { version: a, crx: pkg(a, [...perms], [...hosts]).crx })
        await expect.poll(() => run.log.some((l) => l.includes('要更多权限等确认 1 个')), { timeout: 20_000 }).toBe(true)
        run.log.length = 0
        expect(await exts(run.page)).toEqual({ 单词本: now })
        await webMore(run.page, '插件')
        await expect(row(run.page).getByTestId('ext-update-ask')).toContainText('新版本需要更多权限')
        await row(run.page).getByRole('button', { name: '查看 单词本 新版本需要的权限' }).click()
        const dlg = run.page.getByRole('alertdialog', { name: `「单词本」${a} 需要以下新权限` })
        await expect(dlg.getByRole('listitem')).toHaveText([line])
        if (what === '多了网站') {
          await row(run.page).evaluate((el) => el.scrollIntoView({ block: 'center' }))
          await shotPart(panel(run.page), 'ext-perm-row')
          await shotWindow(run, 'ext-perm-dialog')
        }
        // 取消：留旧版，这一版不再下、不再问
        await dlg.getByRole('button', { name: '取消' }).click()
        await expect(dlg).toHaveCount(0)
        await expect(row(run.page).getByTestId('ext-update-ask')).toHaveCount(0)
        const n = count(`/blob/${v1.id}`)
        await twoMore()
        expect(count(`/blob/${v1.id}`)).toBe(n)
        expect(await exts(run.page)).toEqual({ 单词本: now })
        await run.page.keyboard.press('Escape')
        await expect(panel(run.page)).toHaveCount(0)
        // 再出一版：再问，接受后换上
        latest.set(v1.id, { version: b, crx: pkg(b, [...perms], [...hosts]).crx })
        await expect.poll(() => run.log.some((l) => l.includes('要更多权限等确认 1 个')), { timeout: 20_000 }).toBe(true)
        run.log.length = 0
        await webMore(run.page, '插件')
        await row(run.page).getByRole('button', { name: '查看 单词本 新版本需要的权限' }).click()
        const dlg2 = run.page.getByRole('alertdialog', { name: `「单词本」${b} 需要以下新权限` })
        await expect(dlg2.getByRole('listitem')).toHaveText([line])
        await dlg2.getByRole('button', { name: '接受权限' }).click()
        await expect(toast(run.page)).toContainText(`已更新「单词本」到 ${b}`, { timeout: 20_000 })
        expect(await exts(run.page)).toEqual({ 单词本: b })
        await expect(row(run.page).getByTestId('ext-update-ask')).toHaveCount(0)
        await expect(row(run.page).locator('b')).toHaveAttribute('title', `单词本 ${b}`)
        await run.page.keyboard.press('Escape')
      }
    } finally {
      await run.close()
    }
  } finally {
    rmRoot(root)
  }
})

test('插件面板那一行写来源：从 Chrome 导入的写那个 Chrome 用户名，商店装的写「Chrome 应用商店」', async () => {
  const st = fakeExt('单词本', '1.0.0')
  latest.set(st.id, { version: '1.0.0', crx: st.crx })
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-from-'))
  const chrome = join(root, 'chrome')
  mkdirSync(join(chrome, 'Default'), { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '测试用户' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(chrome, 'Default', 'Preferences'), JSON.stringify({ extensions: { settings: {} } }))
  installExtension(join(chrome, 'Default'), { name: '划词笔记', icons: { '32': 'i.png' }, action: { default_title: '划词笔记', default_icon: { '32': 'i.png' } } }, { 'i.png': solidPng(32, 32, [90, 160, 110]) })
  try {
    const run = await start(join(root, 'user-data'), { CN_CRX_URL: `${base}/crx/{id}`, CN_CHROME_ROOT: chrome })
    try {
      await shotTone(run.page)
      await go(run.page, `${base}/detail/wordbook/${st.id}`)
      await webMore(run.page, '插件')
      await panel(run.page).getByRole('group', { name: 'Chrome 应用商店' }).getByRole('button', { name: '安装' }).click()
      await expect(toast(run.page)).toContainText('已安装「单词本」', { timeout: 20_000 })
      await panel(run.page).getByRole('button', { name: '从 Chrome 导入' }).click()
      const pick = run.page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /测试用户/ })
      await expect(pick.or(importDialog(run.page))).toBeVisible({ timeout: 30_000 })
      if (await pick.isVisible()) await pick.click()
      await pickImport(run.page)
      const list = panel(run.page).getByRole('list', { name: '插件列表' })
      await expect(list.getByRole('listitem', { name: '划词笔记' })).toContainText('来源：测试用户', { timeout: 30_000 })
      await expect(list.getByRole('listitem', { name: '单词本' })).toContainText('来源：Chrome 应用商店')
      await list.evaluate((el) => el.scrollIntoView({ block: 'end' }))
      await shotPart(panel(run.page), 'ext-from-panel')
    } finally {
      await run.close()
    }
  } finally {
    rmRoot(root)
  }
})
