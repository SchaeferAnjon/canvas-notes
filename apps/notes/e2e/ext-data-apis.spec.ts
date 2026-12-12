/**
 * Chrome 插件的浏览器数据那组接口（task-d0gek 第二步丙组，main/web/ext-api/、preload/ext-api.ts）：
 * 一个假插件从「⋯ › 插件 › 从Chrome导入」装进来，在它的后台（service worker）和它自己的页面里调 chrome.downloads、history、bookmarks、
 * sessions、topSites 和 _favicon，结果落在软件里用户看得见的地方：下载进「下载」文件夹、书签出现在书签栏、右栏去过的网页进历史、
 * 关掉的网页标签能重开。顺带看 browser 和 chrome 是同一个、chrome 没被冻住（对所有插件都要紧的那两件）。
 */
import { expect, type Page, test } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running, webMore } from './app'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'
import { solidPng } from './fixtures/png'

let server: Server
let base: string
const ICON = solidPng(32, 32, [200, 60, 40])

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/icon.png') {
      res.setHeader('content-type', 'image/png')
      return res.end(ICON)
    }
    if (req.url === '/notes.txt') {
      res.setHeader('content-type', 'text/plain; charset=utf-8')
      res.setHeader('content-disposition', 'attachment; filename="notes.txt"')
      return res.end('黑沙滩的笔记\n')
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const name = req.url === '/b' ? '冰川湖' : req.url === '/c' ? '黄金瀑布' : '黑沙滩'
    res.end(`<!doctype html><title>${name}</title><link rel="icon" href="/icon.png"><h1>${name}</h1><p>${name}的游记。</p>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const webTabs = (page: Page) => web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')

function guest(page: Page, code: string): Promise<unknown> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
}

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}

/** 假插件：后台把收到的事件记下来，页面要什么就转给后台去调（这样后台、页面两条路都走到） */
const BG = `
const log = []
const evs = { downloads: ['onCreated', 'onChanged', 'onErased'], history: ['onVisited', 'onVisitRemoved'], bookmarks: ['onCreated', 'onRemoved', 'onChanged', 'onMoved'], sessions: ['onChanged'] }
for (const [ns, names] of Object.entries(evs)) for (const n of names) chrome[ns][n].addListener((...a) => log.push([ns + '.' + n, a]))
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.type === 'log') return reply(log.splice(0))
  if (m.type === 'env') {
    const f = () => {}
    chrome.tabs.onUpdated.addListener(f)
    return reply({ same: globalThis.browser === chrome, windows: typeof browser.windows, frozen: Object.isFrozen(chrome), has: [chrome.tabs.onUpdated.hasListener(f), chrome.tabs.onRemoved.hasListeners()] })
  }
  if (m.type === 'call') {
    Promise.resolve(chrome[m.ns][m.fn](...m.args)).then((ok) => reply({ ok }), (e) => reply({ err: String(e && e.message) }))
    return true
  }
})
`
const PAGE_JS = `
window.bg = (msg) => chrome.runtime.sendMessage(msg)
window.callback = (ns, fn, ...args) => new Promise((r) => chrome[ns][fn](...args, (v) => r({ v, err: chrome.runtime.lastError && chrome.runtime.lastError.message })))
`

/** 在插件自己的页面里跑一段 JS（页面开在一个隐藏窗口里，和插件的设置页一样） */
async function inPage<T>(run: Running, id: string, code: string): Promise<T> {
  return (await run.app.evaluate(
    async ({ BrowserWindow, session }, [extId, js]) => {
      const g = globalThis as unknown as { extWin?: Electron.BrowserWindow }
      if (!g.extWin || g.extWin.isDestroyed()) {
        g.extWin = new BrowserWindow({ show: false, webPreferences: { session: session.fromPartition('persist:web') } })
        await g.extWin.loadURL(`chrome-extension://${extId}/page.html`)
      }
      return g.extWin.webContents.executeJavaScript(js as string)
    },
    [id, code] as const,
  )) as T
}

const bgCall = (run: Running, id: string, ns: string, fn: string, ...args: unknown[]) =>
  inPage<{ ok?: unknown; err?: string }>(run, id, `bg(${JSON.stringify({ type: 'call', ns, fn, args })})`)
const bgLog = (run: Running, id: string) => inPage<[string, unknown[]][]>(run, id, `bg({ type: 'log' })`)
/** 后台到现在收到的、这个接口的事件（名字和第一个参数）；读过的不再给 */
const eventsOf = async (run: Running, id: string, ns: string) =>
  (await bgLog(run, id)).filter(([n]) => n.startsWith(ns + '.')).map(([n, a]) => [n, a[0]])

test('Chrome 插件的浏览器数据接口：下载、历史、书签、最近关闭、常去网站、网站图标都落在软件自己的那一份上', async () => {
  test.setTimeout(150_000)
  const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  const downloads = mkdtempSync(join(tmpdir(), 'cn-dl-'))
  makeFakeChrome(chrome, [])
  const id = installExtension(
    join(chrome, 'Default'),
    {
      name: '数据接口测试',
      permissions: ['downloads', 'history', 'bookmarks', 'sessions', 'topSites', 'favicon', 'storage'],
      background: { service_worker: 'bg.js' },
      options_page: 'page.html',
    },
    { 'bg.js': BG, 'page.html': '<!doctype html><meta charset="utf-8"><img id="fav"><script src="page.js"></script>', 'page.js': PAGE_JS },
  )
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, CN_DOWNLOADS_DIR: downloads })
  const { page } = run
  try {
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, `${base}/a`)
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
    await pickImport(page)
    // 补了的不再算缺；和 Chrome 不全一样的照实说
    const row = panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '数据接口测试' })
    await expect(row.getByTestId('verdict')).toHaveText('能用')
    await page.keyboard.press('Escape')

    // browser 和 chrome 是同一个，chrome 没冻住（后台和页面都是）；electron-chrome-extensions 的事件 hasListener 不再抛错
    await expect.poll(() => inPage(run, id, `bg({ type: 'env' })`), { timeout: 15_000 }).toEqual({ same: true, windows: 'object', frozen: false, has: [true, false] })
    expect(await inPage(run, id, `({ same: globalThis.browser === chrome, windows: typeof browser.windows, frozen: Object.isFrozen(chrome) })`)).toEqual({ same: true, windows: 'object', frozen: false })
    await bgLog(run, id)

    // ---------- history：右栏去过的网页（后台收到 onVisited），search 搜得到；deleteUrl 后「书签和历史」里也没了
    await go(page, `${base}/b`)
    await expect.poll(async () => (await bgLog(run, id)).filter(([n]) => n === 'history.onVisited').map(([, a]) => (a[0] as { url: string }).url)).toContain(`${base}/b`)
    const found = (await bgCall(run, id, 'history', 'search', { text: '127.0.0.1', startTime: 0 })).ok as { url: string; visitCount: number }[]
    expect(found.map((h) => h.url).sort()).toEqual([`${base}/a`, `${base}/b`])
    // 回调写法也认
    expect(await inPage(run, id, `callback('history', 'search', { text: '冰川', startTime: 0 })`)).toEqual({ v: [expect.objectContaining({ url: `${base}/b`, title: '冰川湖' })] })
    expect(await bgCall(run, id, 'history', 'deleteUrl', { url: `${base}/b` })).toEqual({})
    expect((await page.evaluate(() => (window as unknown as { cnWeb: { history(q: string, n: number): Promise<{ url: string }[]> } }).cnWeb.history('', 50))).map((h) => h.url)).toEqual([`${base}/a`])
    await expect.poll(() => eventsOf(run, id, 'history')).toEqual([['history.onVisitRemoved', { allHistory: false, urls: [`${base}/b`] }]])

    // ---------- topSites：从历史按次数排
    await go(page, `${base}/c`)
    await go(page, `${base}/a`)
    expect((await bgCall(run, id, 'topSites', 'get')).ok).toEqual([{ url: `${base}/a`, title: '黑沙滩' }])

    // ---------- bookmarks：插件建的书签出现在书签栏；用户在软件里删掉，插件收到 onRemoved
    const made = (await bgCall(run, id, 'bookmarks', 'create', { parentId: '1', title: '冰川湖（插件建的）', url: `${base}/b` })).ok as { id: string; parentId: string }
    expect(made.parentId).toBe('1')
    await web(page).getByRole('button', { name: '更多', exact: true }).click()
    await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitemcheckbox', { name: /显示书签栏/ }).click()
    const bar = web(page).getByRole('toolbar', { name: '书签栏' })
    await expect(bar).toContainText('冰川湖（插件建的）')
    const tree = (await bgCall(run, id, 'bookmarks', 'getTree')).ok as { children: { title: string; children: { title: string }[] }[] }[]
    expect(tree[0]!.children[0]!.children.map((c) => c.title)).toContain('冰川湖（插件建的）')
    await expect.poll(() => eventsOf(run, id, 'bookmarks')).toEqual([['bookmarks.onCreated', made.id]])
    await webMore(page, '书签和历史')
    await page.getByRole('button', { name: '删除书签 冰川湖（插件建的）' }).click()
    // 书签栏空了就不摆；软件的书签表里也没了
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as { cnWeb: { bookmarks(): Promise<{ title: string }[]> } }).cnWeb.bookmarks())).map((b) => b.title)).toEqual([])
    await expect.poll(() => eventsOf(run, id, 'bookmarks')).toEqual([['bookmarks.onRemoved', made.id]])
    await page.keyboard.press('Escape')

    // ---------- downloads：插件下载的文件放进「下载」文件夹，onCreated / onChanged 到 complete；search 查得到；erase 清掉记录
    const dl = await bgCall(run, id, 'downloads', 'download', { url: `${base}/notes.txt`, filename: 'sub/游记.txt' })
    expect(typeof dl.ok).toBe('number')
    await expect.poll(() => existsSync(join(downloads, '游记.txt'))).toBe(true)
    await expect.poll(async () => ((await bgCall(run, id, 'downloads', 'search', { id: dl.ok })).ok as { state: string }[])[0]?.state).toBe('complete')
    expect(readFileSync(join(downloads, '游记.txt'), 'utf8')).toBe('黑沙滩的笔记\n')
    const item = ((await bgCall(run, id, 'downloads', 'search', { id: dl.ok })).ok as Record<string, unknown>[])[0]!
    expect(item).toMatchObject({ url: `${base}/notes.txt`, filename: join(downloads, '游记.txt'), state: 'complete', exists: true, byExtensionId: id, mime: 'text/plain' })
    const names = (await eventsOf(run, id, 'downloads')).map(([n]) => n)
    expect(names[0]).toBe('downloads.onCreated')
    expect(names).toContain('downloads.onChanged')
    // 用户在网页里点的下载，插件也看得见（Chrome 一样）；页面里用回调写法查
    expect(await bgCall(run, id, 'downloads', 'erase', { id: dl.ok })).toEqual({ ok: [dl.ok] })
    expect(await inPage(run, id, `callback('downloads', 'search', {})`)).toEqual({ v: [] })
    expect(await bgCall(run, id, 'downloads', 'download', { url: 'file:///etc/hosts' })).toEqual({ err: 'Invalid URL' })

    // ---------- sessions：关掉一个网页标签，最近关闭里有它；restore 重开成新标签
    await web(page).getByRole('button', { name: '新标签页' }).click()
    await go(page, `${base}/c`)
    await expect(webTabs(page)).toHaveCount(2)
    // 竖排标签条：指着标签弹出、出 ×（task-xk3cn）
    await webTabs(page).nth(1).hover()
    await webTabs(page).nth(1).getByRole('button', { name: '关闭标签页' }).click()
    await expect(webTabs(page)).toHaveCount(1)
    const closed = (await bgCall(run, id, 'sessions', 'getRecentlyClosed', { maxResults: 5 })).ok as { tab: { url: string; title: string; sessionId: string } }[]
    expect(closed.map((s) => [s.tab.url, s.tab.title])).toEqual([[`${base}/c`, '黄金瀑布']])
    await bgCall(run, id, 'sessions', 'restore', closed[0]!.tab.sessionId)
    await expect(webTabs(page)).toHaveCount(2)
    await expect(webTabs(page).nth(1)).toHaveText('黄金瀑布')
    expect((await bgCall(run, id, 'sessions', 'getRecentlyClosed')).ok).toEqual([])
    expect((await eventsOf(run, id, 'sessions')).length).toBeGreaterThanOrEqual(2)

    // ---------- favicon：插件页面里 chrome-extension://<id>/_favicon/?pageUrl= 的图画得出来（右栏去过的网站报的图标）
    const fav = await inPage<number>(
      run,
      id,
      `new Promise((r) => { const i = document.getElementById('fav'); i.onload = () => r(i.naturalWidth); i.onerror = () => r(-1); i.src = chrome.runtime.getURL('/_favicon/?pageUrl=' + encodeURIComponent(${JSON.stringify(`${base}/a`)}) + '&size=32') })`,
    )
    expect(fav).toBe(32)
    const fetched = await inPage<string>(run, id, `fetch('/_favicon/?pageUrl=' + encodeURIComponent(${JSON.stringify(`${base}/a`)})).then((r) => r.headers.get('content-type'))`)
    expect(fetched).toBe('image/png')
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
    rmSync(downloads, { recursive: true, force: true })
  }
})
