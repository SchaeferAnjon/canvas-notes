/**
 * 「从 Chrome 导入」先勾选（task-hvl0d，用户：「一导入之后就变得非常卡……可以选择哪些插件要导入 哪些不需要导入」），真用鼠标走：
 * 1. 两个 Chrome 用户，先选用户；清单里每个插件一行（图标、名字、能不能用、资源占用低 / 中 / 高），默认只勾能用、占用低的；
 *    全选是三态；改了勾只导入勾了的，没勾的不在插件面板、没加载、网页里没注入。
 * 2. 再导入：导入过的标「已导入」，勾不勾照它现在开没开；不把用户关掉的又打开，也不重复。
 * 3. 插件面板里关一个：后台（service worker）没了、新开的网页里没注入；再打开回来。移除一个：不在列表、没加载，插件文件夹进了废纸篓。
 * 4. 以前全导进来的库，新版第一次打开：左栏底下提示「已导入 N 个……其中 X 个占用资源较多」，「全部停用」关掉那几个（后台没了），
 *    「查看」开插件面板、那几个标出来；重开不再提示。
 * 插件都是编的（fixtures/fake-extensions.ts）；不读用户的 Chrome 资料（CN_CHROME_ROOT 指临时假目录）；网页是本机的。
 */
import { expect, type Page, test } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, rmRoot, type Running, webMore } from './app'
import { importDialog } from './fake-chrome-data'
import { BLOCKER, type FakeExt, HIGHLIGHT, installFakes, PROXY, WORDS } from './fixtures/fake-extensions'

let server: Server
let base: string
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><meta charset="utf-8"><title>文章 ${req.url}</title><body style="font:15px -apple-system,sans-serif;padding:16px"><h1>一篇文章</h1><p>本机测试网页。</p></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const panelOf = (page: Page) => page.getByRole('dialog', { name: '插件' })
const rows = (page: Page) => panelOf(page).getByRole('list', { name: '插件列表' })
const guest = <T = unknown>(page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

/** 网页里注入了哪几个编的插件（内容脚本在 <html> 上记的 data-cn-ext-<key>） */
const injected = (page: Page) => guest<string[]>(page, `[...document.documentElement.attributes].map((a) => a.name).filter((n) => n.startsWith('data-cn-ext-')).map((n) => n.slice(12)).sort()`)

/** 主进程里：加载着的插件、后台正在跑的插件（service worker 的 scope） */
async function runtime(run: Running): Promise<{ loaded: string[]; workers: string[] }> {
  return run.app.evaluate(({ session }) => {
    const ses = session.fromPartition('persist:web')
    return {
      loaded: ses.extensions.getAllExtensions().map((e) => e.id),
      workers: Object.values(ses.serviceWorkers.getAllRunning())
        .map((w) => /^chrome-extension:\/\/([a-p]{32})\//.exec(w.scope)?.[1])
        .filter((x): x is string => !!x),
    }
  })
}

/** 后台起来（MV3 的 service worker 没事时会睡，这里叫醒它再看；没加载的叫不醒） */
const wake = (run: Running, id: string) =>
  run.app.evaluate(async ({ session }, i) => {
    try {
      await session.fromPartition('persist:web').serviceWorkers.startWorkerForScope(`chrome-extension://${i}/`)
      return true
    } catch {
      return false
    }
  }, id)

/** 假 Chrome：两个用户「工作」「个人」，插件装在「工作」 */
function fakeChrome(exts: FakeExt[]) {
  const root = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  writeFileSync(join(root, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' }, 'Profile 1': { name: '个人' } }, profiles_order: ['Default', 'Profile 1'] } }))
  for (const p of ['Default', 'Profile 1']) mkdirSync(join(root, p), { recursive: true })
  const { ids, disabledIds } = installFakes(join(root, 'Default'), exts)
  writeFileSync(join(root, 'Default', 'Preferences'), JSON.stringify({ extensions: { settings: Object.fromEntries(disabledIds.map((id) => [id, { state: 0 }])) } }))
  writeFileSync(join(root, 'Profile 1', 'Preferences'), '{}')
  return { root, ids }
}

async function openImport(page: Page) {
  await webMore(page, '插件')
  await panelOf(page).getByRole('button', { name: '从 Chrome 导入' }).click()
  await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
  const dlg = importDialog(page)
  await expect(dlg.getByRole('list', { name: 'Chrome 扩展程序' })).toBeVisible({ timeout: 30_000 })
  return dlg
}

const box = (page: Page, name: string) => importDialog(page).getByRole('list', { name: 'Chrome 扩展程序' }).getByRole('checkbox', { name, exact: true })
const line = (page: Page, name: string) => importDialog(page).getByRole('listitem').filter({ has: page.getByRole('checkbox', { name, exact: true }) })

test('从 Chrome 导入先勾选：默认勾能用、占用低的，只导入勾了的；再导入标已导入、不把关掉的打开；面板里关掉后台和注入都没了；移除进废纸篓', async () => {
  test.setTimeout(240_000)
  const { root: chrome, ids } = fakeChrome([WORDS, HIGHLIGHT, BLOCKER, PROXY])
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page } = run
  try {
    await go(page, `${base}/a`)
    // ---------- 1. 先选 Chrome 用户，再弹清单
    const dlg = await openImport(page)
    await expect(dlg).toContainText('Chrome 用户「工作」')
    await expect(dlg.getByRole('listitem')).toHaveCount(4)
    // 每行：图标、名字、能不能用、资源占用
    await expect(line(page, '单词卡片').locator('img.ext-imp-icon')).toHaveAttribute('src', /^data:image\/png;base64,/)
    await expect(line(page, '单词卡片').getByTestId('verdict')).toHaveText('能用')
    await expect(line(page, '代理切换').getByTestId('verdict')).toHaveText('部分能用：缺代理')
    await expect(line(page, '单词卡片').getByTestId('ext-weight')).toHaveText('低')
    await expect(line(page, '页面高亮').getByTestId('ext-weight')).toHaveText('中')
    await expect(line(page, '广告拦截器').getByTestId('ext-weight')).toHaveText('高')
    // 悬停看理由
    await line(page, '广告拦截器').getByTestId('ext-weight').hover()
    await expect(page.getByTestId('tooltip')).toHaveText(['资源占用高', '每个网络请求都唤醒后台', '每个网页都注入脚本', '拦截规则 1.2 万条，常驻内存'].join(''))
    await expect(line(page, '单词卡片').getByTestId('ext-weight')).toHaveAttribute('data-tip', '资源占用低')
    // 默认只勾能用、占用低的
    await expect(box(page, '单词卡片')).toBeChecked()
    for (const n of ['页面高亮', '广告拦截器', '代理切换']) await expect(box(page, n)).not.toBeChecked()
    const all = dlg.getByRole('checkbox', { name: '全选' })
    await expect(all).not.toBeChecked()
    expect(await all.evaluate((e) => (e as HTMLInputElement).indeterminate)).toBe(true)
    await expect(dlg.getByRole('button', { name: '导入 1 个' })).toBeEnabled()
    // 全选 → 全不选（照 macOS：横线时点一下全勾，再点全不勾）
    await all.click()
    await expect(dlg.getByRole('button', { name: '导入 4 个' })).toBeVisible()
    await all.click()
    for (const n of ['单词卡片', '页面高亮', '广告拦截器', '代理切换']) await expect(box(page, n)).not.toBeChecked()
    await expect(dlg.getByRole('button', { name: '导入 0 个' })).toBeDisabled()
    // 取消：什么都不导
    await dlg.getByRole('button', { name: '取消' }).click()
    await expect(dlg).toBeHidden()
    await expect(panelOf(page)).toBeVisible()
    await expect(panelOf(page)).toContainText('还没有插件')

    // ---------- 2. 改勾以后只导入勾了的：单词卡片（默认）+ 页面高亮（自己勾）
    await panelOf(page).getByRole('button', { name: '从 Chrome 导入' }).click()
    await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
    await expect(importDialog(page).getByRole('listitem')).toHaveCount(4)
    // 点整行（名字那里）也能勾
    await line(page, '页面高亮').getByText('页面高亮').click()
    await expect(box(page, '页面高亮')).toBeChecked()
    await importDialog(page).getByRole('button', { name: '导入 2 个' }).click()
    await expect(importDialog(page)).toBeHidden()
    await expect(page.locator('.toast-cn')).toContainText('从 Chrome「工作」导入了 2 个扩展程序')
    await expect(rows(page).getByRole('listitem')).toHaveCount(2)
    await expect(rows(page).getByRole('listitem', { name: '单词卡片' })).toBeVisible()
    await expect(rows(page).getByRole('listitem', { name: '页面高亮' })).toBeVisible()
    await expect(rows(page).getByRole('listitem', { name: '广告拦截器' })).toHaveCount(0)
    let rt = await runtime(run)
    expect(rt.loaded.sort()).toEqual([ids.words!, ids.hl!].sort())
    // 网页重新载入后：勾了的页面高亮注入了，没勾的广告拦截器没有
    await page.keyboard.press('Escape')
    await go(page, `${base}/b`)
    await expect.poll(() => injected(page)).toEqual(['hl'])

    // ---------- 3. 面板里关掉页面高亮：后台没了，新开的网页里没注入
    // 刚导入加载的插件：Chromium 登记它的后台（service worker）比 loadExtension 返回晚一点（机器忙时实测晚 50 毫秒左右），这之前叫不醒，等登记好
    await expect.poll(() => wake(run, ids.hl!)).toBe(true)
    await expect.poll(async () => (await runtime(run)).workers).toContain(ids.hl!)
    await webMore(page, '插件')
    const hlToggle = rows(page).getByRole('listitem', { name: '页面高亮' }).getByRole('switch', { name: '启用 页面高亮' })
    await expect(hlToggle).toBeChecked()
    await hlToggle.click()
    await expect(hlToggle).not.toBeChecked()
    await expect.poll(async () => (await runtime(run)).workers, { timeout: 15_000 }).not.toContain(ids.hl!)
    rt = await runtime(run)
    expect(rt.loaded).not.toContain(ids.hl!)
    expect(await wake(run, ids.hl!)).toBe(false)
    // 关着的也画自己的图标（灰一点）
    await expect(rows(page).getByRole('listitem', { name: '页面高亮' })).toHaveClass(/\boff\b/)
    await expect(rows(page).getByRole('listitem', { name: '页面高亮' }).locator('.wext-icon img')).toHaveAttribute('src', /^data:image\/png/)
    await page.keyboard.press('Escape')
    await go(page, `${base}/c`)
    await page.waitForTimeout(800)
    expect(await injected(page)).toEqual([])

    // ---------- 4. 再导入：导入过的标「已导入」，勾照它现在开没开；关掉的页面高亮不被打开，不重复
    const again = await openImport(page)
    await expect(line(page, '单词卡片').getByText('已导入')).toBeVisible()
    await expect(line(page, '页面高亮').getByText('已导入')).toBeVisible()
    await expect(line(page, '广告拦截器').getByText('已导入')).toHaveCount(0)
    await expect(box(page, '单词卡片')).toBeChecked()
    await expect(box(page, '页面高亮')).not.toBeChecked()
    await expect(box(page, '广告拦截器')).not.toBeChecked()
    await again.getByRole('button', { name: '导入 1 个' }).click()
    await expect(again).toBeHidden()
    // 导完才有这句（单词卡片换成 Chrome 里的版本、重新加载）
    await expect(page.locator('.toast-cn')).toContainText('从 Chrome「工作」导入了 1 个扩展程序')
    await expect(rows(page).getByRole('listitem')).toHaveCount(2)
    await expect(rows(page).getByRole('listitem', { name: '页面高亮' }).getByRole('switch', { name: '启用 页面高亮' })).not.toBeChecked()
    expect((await runtime(run)).loaded).toEqual([ids.words!])

    // 面板里再打开：加载回来、网页里又注入
    await rows(page).getByRole('listitem', { name: '页面高亮' }).getByRole('switch', { name: '启用 页面高亮' }).click()
    await expect.poll(async () => (await runtime(run)).loaded.sort()).toEqual([ids.words!, ids.hl!].sort())
    await page.keyboard.press('Escape')
    await go(page, `${base}/d`)
    await expect.poll(() => injected(page)).toEqual(['hl'])

    // ---------- 5. 移除单词卡片：不在列表、没加载，插件文件夹进了废纸篓（测试的废纸篓是临时文件夹）
    await webMore(page, '插件')
    const wordsRow = rows(page).getByRole('listitem', { name: '单词卡片' })
    await wordsRow.hover()
    await wordsRow.getByRole('button', { name: '移除 单词卡片' }).click()
    await expect(rows(page).getByRole('listitem')).toHaveCount(1)
    expect((await runtime(run)).loaded).toEqual([ids.hl!])
    expect(readdirSync(run.trash).some((f) => f.endsWith(`-${ids.words!}`))).toBe(true)
    expect(existsSync(join(run.userData, 'web', 'extensions', ids.words!))).toBe(false)
    // 再导入时它又是没导入过的
    await panelOf(page).getByRole('button', { name: '从 Chrome 导入' }).click()
    await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
    await expect(line(page, '单词卡片')).toBeVisible()
    await expect(line(page, '单词卡片').getByText('已导入')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(importDialog(page)).toBeHidden()
    // Esc 只收清单，插件面板还开着
    await expect(panelOf(page)).toBeVisible()
  } finally {
    await run.close()
    rmRoot(chrome)
  }
})

/** 以前「从 Chrome 导入」一股脑全导进来的样子：插件文件夹在设置目录里、extensions.json 里都开着 */
function oldImport(vault: string, chrome: string, ids: Record<string, string>) {
  const dir = join(dirname(vault), 'user-data', 'web', 'extensions')
  mkdirSync(dir, { recursive: true })
  const list = []
  for (const [key, id] of Object.entries(ids)) {
    const src = join(chrome, 'Default', 'Extensions', id)
    const ver = readdirSync(src)[0]!
    cpSync(join(src, ver), join(dir, id), { recursive: true })
    list.push({ id, name: { words: WORDS, hl: HIGHLIGHT, block: BLOCKER, proxy: PROXY }[key]!.name, version: '1.0.0', enabled: true, from: '工作' })
  }
  writeFileSync(join(dir, '..', 'extensions.json'), JSON.stringify(list))
}

test('以前全导进来的库：新版第一次打开提示占用资源较多的，「全部停用」关掉那几个、可撤销；重开不再提示；「查看」开插件面板标出来', async () => {
  test.setTimeout(240_000)
  const { root: chrome, ids } = fakeChrome([WORDS, HIGHLIGHT, BLOCKER, PROXY])
  let run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome }, (vault) => oldImport(vault, chrome, ids))
  const keep = { vault: run.vault, userData: run.userData }
  try {
    const { page } = run
    const hint = page.getByTestId('ext-heavy-hint')
    await expect(hint).toBeVisible({ timeout: 20_000 })
    await expect(hint).toContainText('已导入 4 个扩展程序，其中 1 个占用资源较多')
    // 在左栏最下面（共用的弹出提示）
    const side = (await page.getByRole('complementary', { name: '最近' }).boundingBox())!
    const hb = (await hint.boundingBox())!
    expect(hb.x).toBeGreaterThanOrEqual(side.x)
    expect(hb.x + hb.width).toBeLessThanOrEqual(side.x + side.width + 1)
    expect(hb.y).toBeGreaterThan(side.y + side.height / 2)
    // 不自己收起
    await page.waitForTimeout(9000)
    await expect(hint).toBeVisible()
    expect(await wake(run, ids.block!)).toBe(true)
    await page.getByTestId('ext-heavy-off').click()
    await expect(page.locator('.cn-toast').filter({ hasText: '已停用 1 个扩展程序' })).toBeVisible()
    await expect.poll(async () => (await runtime(run)).loaded.sort()).toEqual([ids.words!, ids.hl!, ids.proxy!].sort())
    await expect.poll(async () => (await runtime(run)).workers, { timeout: 15_000 }).not.toContain(ids.block!)
    // 撤销：开回来
    await page.locator('.cn-toast').filter({ hasText: '已停用 1 个扩展程序' }).getByRole('button', { name: '撤销' }).click()
    await expect.poll(async () => (await runtime(run)).loaded).toContain(ids.block!)
    // 再停用一次，重开软件：还关着，不再提示
    await go(page, `${base}/a`)
    await webMore(page, '插件')
    await rows(page).getByRole('listitem', { name: '广告拦截器' }).getByRole('switch', { name: '启用 广告拦截器' }).click()
    await expect.poll(async () => (await runtime(run)).loaded).not.toContain(ids.block!)
    await run.close({ keep: true })
    run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_VAULT: keep.vault, CN_USER_DATA: keep.userData })
    await run.page.waitForTimeout(4000)
    await expect(run.page.getByTestId('ext-heavy-hint')).toHaveCount(0)
    expect((await runtime(run)).loaded).not.toContain(ids.block!)
  } finally {
    await run.close()
    rmRoot(dirname(keep.vault))
  }

  // 「查看」：另一个以前全导进来的库
  const run2 = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome }, (vault) => oldImport(vault, chrome, ids))
  try {
    const { page } = run2
    await go(page, `${base}/a`)
    await expect(page.getByTestId('ext-heavy-hint')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('ext-heavy-view').click()
    await expect(panelOf(page)).toBeVisible()
    const marked = rows(page).locator('.wextrow.mark')
    await expect(marked).toHaveCount(1)
    await expect(marked).toHaveAttribute('aria-label', '广告拦截器')
    await expect(marked.getByTestId('ext-heavy')).toContainText('每个网页都注入脚本')
    // 「查看」不替用户关
    expect((await runtime(run2)).loaded).toContain(ids.block!)
    // 面板关了再开（不是从提示来的）不再标
    await page.keyboard.press('Escape')
    await webMore(page, '插件')
    await expect(rows(page).locator('.wextrow.mark')).toHaveCount(0)
  } finally {
    await run2.close()
    rmRoot(chrome)
  }
})

test('没有占用资源较多的插件：第一次打开不提示', async () => {
  const { root: chrome, ids } = fakeChrome([WORDS, PROXY])
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome }, (vault) => oldImport(vault, chrome, ids))
  try {
    await run.page.waitForTimeout(4000)
    await expect(run.page.getByTestId('ext-heavy-hint')).toHaveCount(0)
    expect((await runtime(run)).loaded.sort()).toEqual([ids.words!, ids.proxy!].sort())
  } finally {
    await run.close()
    rmRoot(chrome)
  }
})
