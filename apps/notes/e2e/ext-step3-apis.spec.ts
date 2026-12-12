/**
 * Chrome 插件丙线第三步（task-d0gek）：和电脑上的程序通话、Google 登录（launchWebAuthFlow）、允许访问文件网址、下载起名字和重开后还在、
 * 最近关闭的标签重开软件还在、隐私设置真改到网页请求、webNavigation 不报别的插件的页面。
 * 本机程序是这里造的假程序（python3 写的回声程序，清单放在假 Chrome 资料夹 CN_CHROME_ROOT/NativeMessagingHosts 里）；
 * 这台 Mac 上真装着的本机程序（iCloud 密码这些）测试模式下一个都不读、不起。登录服务器是本机假的。
 */
import { expect, type Page, test } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running, webMore, rmRoot } from './app'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'

let server: Server
let base: string
/** 假网站收到的请求头：路径 → 头 */
const seen = new Map<string, IncomingHttpHeaders>()

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    seen.set(u.pathname, req.headers)
    if (u.pathname === '/auth') {
      const back = u.searchParams.get('redirect_uri') ?? ''
      // 不用用户点：直接跳回
      if (u.searchParams.get('mode') === 'auto') {
        res.writeHead(302, { location: `${back}?code=abc123` })
        return res.end()
      }
      res.setHeader('content-type', 'text/html; charset=utf-8')
      return res.end(`<!doctype html><title>登录</title><button id="ok" onclick="location.href='${back}#access_token=tok-1'">允许</button>`)
    }
    if (u.pathname === '/notes.txt') {
      res.setHeader('content-type', 'text/plain; charset=utf-8')
      res.setHeader('content-disposition', 'attachment; filename="notes.txt"')
      return res.end('黑沙滩的笔记\n')
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const name = u.pathname === '/b' ? '冰川湖' : '黑沙滩'
    res.end(`<!doctype html><title>${name}</title><h1>${name}</h1><a id="next" href="/b">下一页</a>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const webTabs = (page: Page) => web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}

/** 假插件的后台：事件记下来；页面要什么就转给后台去调 */
const BG = `
const log = []
let port = null
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  if (item.url.endsWith('/notes.txt')) { setTimeout(() => suggest({ filename: '游记/冰岛.txt' }), 300); return true }
})
chrome.webNavigation.onCompleted.addListener((d) => d.frameId === 0 && log.push(['nav', d.url]))
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.type === 'log') return reply(log.splice(0))
  if (m.type === 'connect') {
    port = chrome.runtime.connectNative(m.name)
    port.onMessage.addListener((x) => log.push(['msg', x]))
    port.onDisconnect.addListener(() => log.push(['gone', chrome.runtime.lastError ? chrome.runtime.lastError.message : null]))
    return reply({})
  }
  if (m.type === 'post') return (port.postMessage(m.msg), reply({}))
  if (m.type === 'close') return (port.disconnect(), reply({}))
  if (m.type === 'call') {
    let o = chrome
    for (const k of m.path.slice(0, -1)) o = o[k]
    Promise.resolve(o[m.path[m.path.length - 1]](...m.args)).then((ok) => reply({ ok }), (e) => reply({ err: String(e && e.message) }))
    return true
  }
  if (m.type === 'callback') {
    let o = chrome
    for (const k of m.path.slice(0, -1)) o = o[k]
    o[m.path[m.path.length - 1]](...m.args, (v) => reply({ v, err: chrome.runtime.lastError ? chrome.runtime.lastError.message : null }))
    return true
  }
})
`

/** 回声程序：照 Chrome 的格式收一条回一条；big 回一条 300 KB 的；two 一次回两条；exit 退出 */
const HOST = `#!/usr/bin/env python3
import sys, json, struct, os
def read():
    h = sys.stdin.buffer.read(4)
    if len(h) < 4:
        return None
    n = struct.unpack('<I', h)[0]
    return json.loads(sys.stdin.buffer.read(n).decode('utf-8'))
def send(m):
    b = json.dumps(m, ensure_ascii=False).encode('utf-8')
    sys.stdout.buffer.write(struct.pack('<I', len(b)) + b)
    sys.stdout.buffer.flush()
while True:
    m = read()
    if m is None:
        break
    if m.get('cmd') == 'big':
        send({'big': 'x' * 300000})
    elif m.get('cmd') == 'two':
        send({'n': 1}); send({'n': 2})
    elif m.get('cmd') == 'exit':
        sys.exit(0)
    else:
        send({'echo': m, 'origin': sys.argv[1], 'cwd': os.getcwd()})
`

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
const bg = <T = { ok?: unknown; err?: string }>(run: Running, id: string, msg: Record<string, unknown>) => inPage<T>(run, id, `chrome.runtime.sendMessage(${JSON.stringify(msg)})`)
const logOf = async (run: Running, id: string, kind: string, into: [string, unknown][]) => {
  into.push(...(await bg<[string, unknown][]>(run, id, { type: 'log' })))
  return into.filter(([k]) => k === kind).map(([, v]) => v)
}

test('丙线第三步：本机程序通话、登录小窗、文件网址开关、下载起名字、重开后记录还在、隐私设置生效、webNavigation 只报网页', async () => {
  test.setTimeout(180_000)
  const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  const userData = mkdtempSync(join(tmpdir(), 'cn-ud-'))
  const downloads = mkdtempSync(join(tmpdir(), 'cn-dl-'))
  makeFakeChrome(chrome, [])
  const id = installExtension(
    join(chrome, 'Default'),
    {
      name: '第三步测试',
      permissions: ['nativeMessaging', 'identity', 'downloads', 'sessions', 'privacy', 'webNavigation', 'storage'],
      host_permissions: ['<all_urls>'],
      background: { service_worker: 'bg.js' },
    },
    { 'bg.js': BG, 'page.html': '<!doctype html><meta charset="utf-8"><p>page</p>' },
  )
  // 假本机程序和它的清单：一个认这个插件，一个只认别的插件
  const hostDir = join(chrome, 'NativeMessagingHosts')
  const binDir = join(chrome, 'bin')
  mkdirSync(hostDir, { recursive: true })
  mkdirSync(binDir, { recursive: true })
  writeFileSync(join(binDir, 'echo-host'), HOST)
  chmodSync(join(binDir, 'echo-host'), 0o755)
  writeFileSync(join(hostDir, 'com.example.echo.json'), JSON.stringify({ name: 'com.example.echo', description: '回声', path: join(binDir, 'echo-host'), type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] }))
  writeFileSync(join(hostDir, 'com.example.other.json'), JSON.stringify({ name: 'com.example.other', description: '别人的', path: join(binDir, 'echo-host'), type: 'stdio', allowed_origins: ['chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/'] }))
  const env = { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData, CN_DOWNLOADS_DIR: downloads }
  let run = await launch({ 'a.md': '# a\n' }, env)
  try {
    let { page } = run
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, `${base}/a`)
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
    await pickImport(page)
    const row = panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '第三步测试' })
    await expect(row.getByTestId('verdict')).toHaveText('部分能用：用 Chrome 登录的 Google 账户授权用不了')

    // ---------- 允许访问文件网址：默认关（和 Chrome 一样）；打开后插件问得到
    expect(await bg(run, id, { type: 'call', path: ['extension', 'isAllowedFileSchemeAccess'], args: [] })).toEqual({ ok: false })
    expect(await bg(run, id, { type: 'call', path: ['extension', 'isAllowedIncognitoAccess'], args: [] })).toEqual({ ok: false })
    await row.getByRole('switch', { name: '第三步测试 允许访问文件网址' }).click()
    await expect(row.getByRole('switch', { name: '第三步测试 允许访问文件网址' })).toBeChecked()
    // 插件重新加载了：测试拿来调插件的那个插件页面也换一个新的
    await run.app.evaluate(() => (globalThis as unknown as { extWin?: Electron.BrowserWindow }).extWin?.destroy())
    await expect.poll(async () => (await bg(run, id, { type: 'call', path: ['extension', 'isAllowedFileSchemeAccess'], args: [] }).catch(() => ({ ok: undefined }))).ok, { timeout: 15_000 }).toBe(true)
    await page.keyboard.press('Escape')

    // ---------- 本机程序：一问一答（中文照 UTF-8 字节算长度）、连着收发、一次两条、一条 300 KB、程序退出、找不到、不认这个插件、名字不对
    const one = (await bg(run, id, { type: 'call', path: ['runtime', 'sendNativeMessage'], args: ['com.example.echo', { text: '黑沙滩 ⛰' }] })).ok as { echo: unknown; origin: string; cwd: string }
    expect(one.echo).toEqual({ text: '黑沙滩 ⛰' })
    expect(one.origin).toBe(`chrome-extension://${id}/`)
    expect(realpathSync(one.cwd)).toBe(realpathSync(binDir))
    expect(await bg(run, id, { type: 'call', path: ['runtime', 'sendNativeMessage'], args: ['com.example.nope', {}] })).toEqual({ err: 'Specified native messaging host not found.' })
    expect(await bg(run, id, { type: 'call', path: ['runtime', 'sendNativeMessage'], args: ['com.example.other', {}] })).toEqual({ err: 'Access to the specified native messaging host is forbidden.' })
    expect(await bg(run, id, { type: 'callback', path: ['runtime', 'sendNativeMessage'], args: ['Bad Name', {}] })).toEqual({ err: 'Invalid native messaging host name specified.' })
    const got: [string, unknown][] = []
    await bg(run, id, { type: 'connect', name: 'com.example.echo' })
    await bg(run, id, { type: 'post', msg: { n: '第一条' } })
    await bg(run, id, { type: 'post', msg: { cmd: 'two' } })
    await bg(run, id, { type: 'post', msg: { cmd: 'big' } })
    await expect.poll(async () => (await logOf(run, id, 'msg', got)).length, { timeout: 10_000 }).toBe(4)
    const msgs = got.filter(([k]) => k === 'msg').map(([, v]) => v as Record<string, unknown>)
    expect((msgs[0]!.echo as Record<string, unknown>).n).toBe('第一条')
    expect(msgs.slice(1, 3)).toEqual([{ n: 1 }, { n: 2 }])
    expect(String(msgs[3]!.big).length).toBe(300000)
    await bg(run, id, { type: 'post', msg: { cmd: 'exit' } })
    await expect.poll(() => logOf(run, id, 'gone', got)).toEqual(['Native host has exited.'])
    await bg(run, id, { type: 'connect', name: 'com.example.nope' })
    await expect.poll(() => logOf(run, id, 'gone', got)).toEqual(['Native host has exited.', 'Specified native messaging host not found.'])

    // ---------- 登录小窗：直接跳回的、要点「允许」的（小窗不上屏，照真点）、不让露面却要点的、关掉小窗的
    expect(await bg(run, id, { type: 'call', path: ['identity', 'getRedirectURL'], args: ['cb'] })).toEqual({ ok: `https://${id}.chromiumapp.org/cb` })
    const back = `https://${id}.chromiumapp.org/cb`
    expect(await bg(run, id, { type: 'call', path: ['identity', 'launchWebAuthFlow'], args: [{ url: `${base}/auth?mode=auto&redirect_uri=${encodeURIComponent(back)}`, interactive: false }] })).toEqual({ ok: `${back}?code=abc123` })
    expect(await bg(run, id, { type: 'call', path: ['identity', 'launchWebAuthFlow'], args: [{ url: `${base}/auth?redirect_uri=${encodeURIComponent(back)}`, interactive: false }] })).toEqual({ err: 'User interaction required.' })
    const clicked = bg(run, id, { type: 'call', path: ['identity', 'launchWebAuthFlow'], args: [{ url: `${base}/auth?redirect_uri=${encodeURIComponent(back)}`, interactive: true }] })
    // 小窗里点「允许」（窗口不上屏：照按钮的位置把鼠标点下去）
    await expect
      .poll(() =>
        run.app.evaluate(({ BrowserWindow }) => {
          const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('/auth?'))
          if (!w || w.webContents.isLoading()) return false
          void w.webContents.executeJavaScript(`(() => { const r = document.getElementById('ok').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`).then(([x, y]: [number, number]) => {
            w.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
            w.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
          })
          return true
        }),
      )
      .toBe(true)
    expect(await clicked).toEqual({ ok: `${back}#access_token=tok-1` })
    const closed = bg(run, id, { type: 'call', path: ['identity', 'launchWebAuthFlow'], args: [{ url: `${base}/auth?redirect_uri=${encodeURIComponent(back)}`, interactive: true }] })
    await expect
      .poll(() => run.app.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('/auth?'))
        w?.close()
        return !!w
      }))
      .toBe(true)
    expect(await closed).toEqual({ err: 'The user did not approve access.' })
    expect(await bg(run, id, { type: 'call', path: ['identity', 'getProfileUserInfo'], args: [{}] })).toEqual({ ok: { email: '', id: '' } })
    expect(await bg(run, id, { type: 'call', path: ['identity', 'getAuthToken'], args: [{ interactive: false }] })).toEqual({ err: 'Invalid OAuth2 Client ID.' })

    // ---------- 隐私设置真改到网页请求：Do Not Track 加 DNT 头；不发 Referer
    expect(await bg(run, id, { type: 'call', path: ['privacy', 'websites', 'doNotTrackEnabled', 'set'], args: [{ value: true }] })).toEqual({})
    expect(await bg(run, id, { type: 'call', path: ['privacy', 'websites', 'referrersEnabled', 'set'], args: [{ value: false }] })).toEqual({})
    expect((await bg(run, id, { type: 'call', path: ['privacy', 'services', 'passwordSavingEnabled', 'get'], args: [{}] })).ok).toEqual({ value: false, levelOfControl: 'not_controllable' })
    await go(page, `${base}/a`)
    expect(seen.get('/a')?.dnt).toBe('1')
    await guest(page, `document.getElementById('next').click()`)
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/b')
    expect(seen.get('/b')?.referer).toBeUndefined()
    expect(await bg(run, id, { type: 'call', path: ['privacy', 'websites', 'doNotTrackEnabled', 'clear'], args: [{}] })).toEqual({})
    await go(page, `${base}/a?again`)
    expect(seen.get('/a')?.dnt).toBeUndefined()

    // ---------- webNavigation：网页报，别的插件自己的页面（插件页开成网页标签）不报
    const nav: [string, unknown][] = []
    await logOf(run, id, 'nav', nav)
    nav.length = 0
    await go(page, `${base}/b?nav`)
    await expect.poll(() => logOf(run, id, 'nav', nav)).toContain(`${base}/b?nav`)

    // ---------- 下载：插件 onDeterminingFilename 起了名字（带子文件夹），下完就是那个名字
    await go(page, `${base}/a`)
    await guest(page, `(() => { const a = document.createElement('a'); a.href = '/notes.txt'; document.body.appendChild(a); a.click() })()`)
    await expect.poll(() => existsSync(join(downloads, '游记', '冰岛.txt')), { timeout: 15_000 }).toBe(true)
    expect(readFileSync(join(downloads, '游记', '冰岛.txt'), 'utf8')).toBe('黑沙滩的笔记\n')
    expect(existsSync(join(downloads, 'notes.txt'))).toBe(false)
    await expect.poll(async () => ((await bg(run, id, { type: 'call', path: ['downloads', 'search'], args: [{}] })).ok as { filename: string; state: string }[])[0]).toMatchObject({ filename: join(downloads, '游记', '冰岛.txt'), state: 'complete' })

    // ---------- 最近关闭的标签：关一个
    await web(page).getByRole('button', { name: '新标签页' }).click()
    await go(page, `${base}/b?closed`)
    // 竖排标签条：指着标签弹出、出 ×（task-xk3cn）
    await webTabs(page).nth(1).hover()
    await webTabs(page).nth(1).getByRole('button', { name: '关闭标签页' }).click()
    await expect.poll(async () => ((await bg(run, id, { type: 'call', path: ['sessions', 'getRecentlyClosed'], args: [{}] })).ok as { tab: { url: string } }[]).map((s) => s.tab.url)).toContain(`${base}/b?closed`)

    // ---------- 重开软件：下载记录、最近关闭的标签、文件网址开关、隐私设置都还在
    await run.close({ keep: true })
    run = await launch({ 'a.md': '# a\n' }, env)
    page = run.page
    await expect.poll(async () => ((await bg(run, id, { type: 'call', path: ['downloads', 'search'], args: [{}] }).catch(() => ({ ok: [] }))).ok as { filename: string; exists: boolean }[]).map((d) => [d.filename, d.exists]), { timeout: 20_000 }).toEqual([[join(downloads, '游记', '冰岛.txt'), true]])
    expect(((await bg(run, id, { type: 'call', path: ['sessions', 'getRecentlyClosed'], args: [{}] })).ok as { tab: { url: string } }[]).map((s) => s.tab.url)).toContain(`${base}/b?closed`)
    expect(await bg(run, id, { type: 'call', path: ['extension', 'isAllowedFileSchemeAccess'], args: [] })).toEqual({ ok: true })
    expect((await bg(run, id, { type: 'call', path: ['privacy', 'websites', 'referrersEnabled', 'get'], args: [{}] })).ok).toEqual({ value: false, levelOfControl: 'controlled_by_this_extension' })
  } finally {
    await run.close()
    for (const d of [chrome, userData, downloads]) rmRoot(d)
  }
})
