/**
 * Chrome 插件的后台和系统那组接口（task-d0gek 第二步乙组，main/web/ext-api/、preload/ext-api.ts）：
 * 一个假插件从「⋯ › 插件 › 从Chrome导入」装进来，在它的后台（service worker）里调 chrome.alarms、idle、privacy、declarativeContent：
 * 定时器到点后台收到 onAlarm，重开软件后定时器还在、照样到点；空闲状态问得到；隐私设置有 Chrome 的默认值、设了记得住、发 onChange；
 * 页面规则对上右栏的网页时，把插件的脚本放进那个网页（网页里看得到它改的字）。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running, webMore, rmRoot } from './app'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'

let server: Server
let base: string

test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    if (req.url === '/form') return res.end('<!doctype html><title>登录</title><h1>登录</h1><form><input type="password" id="pw"></form>')
    res.end('<!doctype html><title>游记</title><h1>黑沙滩</h1><p>没有密码框的一页。</p>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })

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

/** 假插件的后台：收到的事件记下来；页面要什么就转给后台去调 */
const BG = `
const log = []
chrome.alarms.onAlarm.addListener((a) => log.push(['alarms.onAlarm', a.name]))
chrome.idle.onStateChanged.addListener((s) => log.push(['idle.onStateChanged', s]))
chrome.privacy.websites.doNotTrackEnabled.onChange.addListener((d) => log.push(['privacy.onChange', d]))
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.type === 'log') return reply(log.splice(0))
  if (m.type === 'call') {
    let o = chrome
    for (const k of m.path) o = o[k]
    const rule = (a) => (a && a.$rule ? { conditions: [new chrome.declarativeContent.PageStateMatcher(a.$rule.match)], actions: [new chrome.declarativeContent.RequestContentScript({ js: ['cs.js'] })] } : a)
    const args = m.args.map((a) => (Array.isArray(a) ? a.map(rule) : rule(a)))
    Promise.resolve(o(...args)).then((ok) => reply({ ok }), (e) => reply({ err: String(e && e.message) }))
    return true
  }
})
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

const bg = (run: Running, id: string, path: string[], ...args: unknown[]) => inPage<{ ok?: unknown; err?: string }>(run, id, `chrome.runtime.sendMessage(${JSON.stringify({ type: 'call', path, args })})`)
const bgLog = (run: Running, id: string) => inPage<[string, unknown][]>(run, id, `chrome.runtime.sendMessage({ type: 'log' })`)

test('Chrome 插件的系统接口：定时器到点、重开软件还在；空闲状态；隐私设置默认值和设了记得住；页面规则把脚本放进对上的网页', async () => {
  test.setTimeout(150_000)
  const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  const userData = mkdtempSync(join(tmpdir(), 'cn-ud-'))
  makeFakeChrome(chrome, [])
  const id = installExtension(
    join(chrome, 'Default'),
    {
      name: '系统接口测试',
      permissions: ['alarms', 'idle', 'privacy', 'declarativeContent', 'scripting', 'storage'],
      host_permissions: ['http://127.0.0.1/*'],
      background: { service_worker: 'bg.js' },
    },
    { 'bg.js': BG, 'page.html': '<!doctype html><meta charset="utf-8"><p>page</p>', 'cs.js': `document.documentElement.dataset.cnRule = 'on'` },
  )
  // 最短间隔缩到 1 秒（Chrome 是 30 秒），测试不用等
  const env = { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData, CN_EXT_ALARM_MIN_MS: '1000' }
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
    // 补了的不再算缺；和 Chrome 不全一样的照实说
    await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '系统接口测试' }).getByTestId('verdict')).toHaveText(
      '能用',
    )
    await page.keyboard.press('Escape')

    // ---------- alarms：一次性的到点发一次就没了；重复的一直在
    expect(await bg(run, id, ['alarms', 'create'], 'once', { delayInMinutes: 1 / 60 })).toEqual({})
    expect(await bg(run, id, ['alarms', 'create'], { periodInMinutes: 1 / 60 })).toEqual({})
    expect(await bg(run, id, ['alarms', 'create'], 'later', { delayInMinutes: 60 })).toEqual({})
    expect(((await bg(run, id, ['alarms', 'getAll'])).ok as { name: string }[]).map((a) => a.name).sort()).toEqual(['', 'later', 'once'])
    expect(await bg(run, id, ['alarms', 'create'], 'bad', { when: 1, delayInMinutes: 1 })).toEqual({ err: 'Cannot set both when and delayInMinutes.' })
    const fired: string[] = []
    await expect
      .poll(async () => {
        fired.push(...(await bgLog(run, id)).filter(([n]) => n === 'alarms.onAlarm').map(([, a]) => String(a)))
        return fired.includes('once') && fired.filter((n) => n === '').length >= 2
      }, { timeout: 15_000 })
      .toBe(true)
    expect(((await bg(run, id, ['alarms', 'getAll'])).ok as { name: string }[]).map((a) => a.name).sort()).toEqual(['', 'later'])
    expect(await bg(run, id, ['alarms', 'clear'], '')).toEqual({ ok: true })
    expect(await bg(run, id, ['alarms', 'get'], 'nope')).toEqual({})

    // ---------- idle
    expect(['active', 'idle', 'locked']).toContain((await bg(run, id, ['idle', 'queryState'], 15)).ok)
    expect(await bg(run, id, ['idle', 'setDetectionInterval'], 30)).toEqual({})

    // ---------- privacy：Chrome 的默认值；插件设了记得住、发 onChange；clear 回默认
    expect((await bg(run, id, ['privacy', 'websites', 'doNotTrackEnabled', 'get'], {})).ok).toEqual({ value: false, levelOfControl: 'controllable_by_this_extension' })
    expect(await bg(run, id, ['privacy', 'websites', 'doNotTrackEnabled', 'set'], { value: true })).toEqual({})
    expect((await bg(run, id, ['privacy', 'websites', 'doNotTrackEnabled', 'get'], {})).ok).toEqual({ value: true, levelOfControl: 'controlled_by_this_extension' })
    await expect.poll(async () => (await bgLog(run, id)).filter(([n]) => n === 'privacy.onChange').map(([, d]) => d)).toEqual([{ value: true, levelOfControl: 'controlled_by_this_extension' }])
    expect((await bg(run, id, ['privacy', 'network', 'webRTCIPHandlingPolicy', 'get'], {})).ok).toEqual({ value: 'default', levelOfControl: 'controllable_by_this_extension' })
    expect(await bg(run, id, ['privacy', 'websites', 'doNotTrackEnabled', 'set'], { value: 'no' })).toEqual({ err: 'Invalid value for websites.doNotTrackEnabled' })

    // ---------- declarativeContent：有密码框的网页才放脚本
    const added = (await bg(run, id, ['declarativeContent', 'onPageChanged', 'addRules'], [{ $rule: { match: { pageUrl: { hostEquals: '127.0.0.1' }, css: ['input[type="password"]'] } } }])).ok as { id: string }[]
    expect(added.map((r) => r.id)).toEqual(['_1_'])
    expect(((await bg(run, id, ['declarativeContent', 'onPageChanged', 'getRules'])).ok as { conditions: { instanceType: string }[] }[])[0]!.conditions[0]!.instanceType).toBe('declarativeContent.PageStateMatcher')
    await go(page, `${base}/b`)
    await page.waitForTimeout(1500)
    expect(await guest(page, `document.documentElement.dataset.cnRule ?? 'none'`)).toBe('none')
    await go(page, `${base}/form`)
    await expect.poll(() => guest(page, `document.documentElement.dataset.cnRule ?? 'none'`), { timeout: 10_000 }).toBe('on')

    // ---------- 重开软件：没到点的定时器、隐私设置、页面规则都还在
    await run.close({ keep: true })
    run = await launch({ 'a.md': '# a\n' }, env)
    page = run.page
    await expect.poll(async () => ((await bg(run, id, ['alarms', 'getAll'])).ok as { name: string }[] | undefined)?.map((a) => a.name), { timeout: 15_000 }).toEqual(['later'])
    expect((await bg(run, id, ['privacy', 'websites', 'doNotTrackEnabled', 'get'], {})).ok).toEqual({ value: true, levelOfControl: 'controlled_by_this_extension' })
    expect(((await bg(run, id, ['declarativeContent', 'onPageChanged', 'getRules'])).ok as unknown[]).length).toBe(1)
    expect(await bg(run, id, ['declarativeContent', 'onPageChanged', 'removeRules'])).toEqual({})
    expect((await bg(run, id, ['declarativeContent', 'onPageChanged', 'getRules'])).ok).toEqual([])
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
    rmRoot(userData)
  }
})
