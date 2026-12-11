import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openNote, pane, rail, rmRoot, type Running, webMore } from './app'
import { pressInWeb } from './keys-checks'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { pairWith } from './pair-web'
import { solidPng } from './fixtures/png'
import { shotPart, shotTone } from './shots'

/**
 * 插件的快捷键撞上视频页上的键（task-d0gek，2026-12-10 用户定两种都能选，设置 › 快捷键 › 视频「视频快捷键生效范围」）：
 * 网页翻译这类插件建议 ⌥S，画布笔记视频页上 ⌥S 是「记下这一刻」。
 * - 仅视频页（默认）：普通网页按 ⌥S 插件收到命令（和 Chrome 里一样）；视频页按 ⌥S 记下这一刻，插件收不到；
 *   插件面板写「⌥S 在视频页上用于「记下这一刻」」，键不划掉；commands.getAll 回 ⌥S。
 * - 所有网页：哪儿按 ⌥S 都归画布笔记（改之前的样子），插件收不到；面板写「⌥S 和「记下这一刻」撞了」、键划掉；getAll 回空。
 * - 切回仅视频页，普通网页按 ⌥S 又归插件。不用重开软件。
 * 用自己写的测试插件（假 Chrome 用户、编的名字），视频站是本机假的（结构照 YouTube），AI 是假的。
 */

let server: Server
let base: string
let video: Server
let vbase: string
const reports: { k: string; v: unknown }[] = []

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    res.setHeader('access-control-allow-origin', '*')
    if (u.pathname === '/report') {
      reports.push({ k: u.searchParams.get('k') ?? '', v: JSON.parse(u.searchParams.get('v') ?? 'null') })
      return res.end('ok')
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<title>${u.pathname}</title><h1>${u.pathname}</h1><p>Some words on this page.</p>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  ;({ server: video, base: vbase } = await startFakeVideoSite())
})
test.afterAll(() => {
  server.close()
  video.close()
})

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const reported = (k: string) => reports.filter((r) => r.k === k).map((r) => r.v)
const guest = (page: Page, code: string): Promise<unknown> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const dlg = (page: Page) => page.getByRole('dialog', { name: '设置' })
const panel = (page: Page) => page.getByRole('dialog', { name: '插件' })
const keysRow = (page: Page) => panel(page).getByRole('list', { name: '插件列表' }).getByRole('listitem', { name: '网页翻译测试插件' })

async function go(page: Page, url: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  const path = new URL(url).pathname
  await expect.poll(() => guest(page, 'document.readyState + location.pathname')).toBe('complete' + path)
}

/** 一个建议 ⌥S 的插件（照网页翻译插件的样子）：收到命令、getAll 的结果都报给本机测试服务器 */
function translateExtension(chrome: string) {
  return installExtension(
    join(chrome, 'Default'),
    {
      name: '网页翻译测试插件',
      permissions: ['storage'],
      action: { default_title: '网页翻译测试插件', default_icon: { '32': 'icon.png' } },
      background: { service_worker: 'bg.js' },
      commands: { toggleTranslatePage: { suggested_key: { default: 'Alt+S' }, description: '翻译网页' } },
    },
    {
      'icon.png': solidPng(32, 32, [60, 120, 200]),
      'bg.js': `const BASE = ${JSON.stringify(base)}; const report = (k, v) => fetch(BASE + '/report?k=' + k + '&v=' + encodeURIComponent(JSON.stringify(v ?? null)))
        chrome.commands.onCommand.addListener((name, tab) => report('cmd', [name, new URL(tab.url).pathname]))
        // 生效的键：变了就报（设置里换了以后不用重开软件）
        let last = ''
        setInterval(() => chrome.commands.getAll().then((all) => { const s = JSON.stringify(Object.fromEntries(all.map((c) => [c.name, c.shortcut]))); if (s !== last) { last = s; report('getAll', JSON.parse(s)) } }), 200)
      `,
    },
  )
}

async function setScope(page: Page, name: '仅视频页' | '所有网页') {
  // 焦点先回到中间的文档（网页有焦点时 Playwright 的键直接进网站，见 keys-checks 的 pressInWeb），再按 ⌘,
  await pane(page).locator('.cm-content').click()
  await page.keyboard.press('Meta+,')
  await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '快捷键', exact: true }).click()
  const row = dlg(page).locator('[data-row="kVideoOn"]')
  await row.scrollIntoViewIfNeeded()
  await row.getByRole('radio', { name }).click()
  await expect(row.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('settings-toast')).toContainText(`「视频快捷键生效范围」改成「${name}」`)
  await expect(row).toContainText(name === '仅视频页' ? '其他网页上，相同的扩展程序快捷键生效' : '所有网页上，相同的扩展程序快捷键不生效')
  await shotPart(dlg(page).getByRole('group', { name: '视频' }), `settings-scope-${name === '仅视频页' ? 'video' : 'all'}`)
  await shotPart(row, `settings-row-${name === '仅视频页' ? 'video' : 'all'}`)
  await page.keyboard.press('Escape')
  await expect(dlg(page)).toHaveCount(0)
}

/** 插件面板里这个插件那一行：键、那一句 */
async function panelSays(page: Page, text: string, struck: boolean, shot?: string) {
  await webMore(page, '插件')
  await expect(keysRow(page).getByRole('group', { name: '网页翻译测试插件 的快捷键' }).getByText('⌥S', { exact: true })).toBeVisible()
  if (shot) await shotPart(keysRow(page), shot)
  await expect(keysRow(page).locator('.wext-taken')).toHaveText(text)
  await expect(keysRow(page).locator('kbd.off')).toHaveCount(struck ? 1 : 0)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
}

const seek = async (page: Page, sec: number) => {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = ${sec}; v.pause(); return true })()`)
  await expect.poll(async () => Math.round(Number(await guest(page, 'document.querySelector("video").currentTime')))).toBe(sec)
}

/**
 * 视频页按 ⌥S（焦点在网页里）：记下这一刻记进配对的那篇，插件没收到。
 * button：先点视频条上的「记下这一刻」（按完焦点交回视频），再在网页里按 ⌥S（用户平时这么用）；⌥K 播放也照样接得住
 */
async function momentOnVideo(run: Running, sec: number, button = false) {
  const { page } = run
  await go(page, `${vbase}/watch?v=${FAKE_VIDEO_ID}`)
  await expect(strip(page).getByRole('button', { name: '字幕' })).toContainText('英→中', { timeout: 15_000 })
  const before = reported('cmd').length
  if (button) {
    await seek(page, sec - 2)
    await strip(page).getByRole('button', { name: '记下这一刻' }).click()
    await expect(page.locator('.vtoast')).toContainText(`已记录到《视频笔记》 · 00:0${sec - 2}`)
  }
  await seek(page, sec)
  await pressInWeb(run, '⌥S')
  await expect(page.locator('.vtoast')).toContainText(`已记录到《视频笔记》 · 00:0${sec}`)
  if (button) {
    await pressInWeb(run, '⌥K')
    await expect.poll(() => guest(page, 'document.querySelector("video").paused')).toBe(false)
    await pressInWeb(run, '⌥K')
    await expect.poll(() => guest(page, 'document.querySelector("video").paused')).toBe(true)
  }
  await page.waitForTimeout(500)
  expect(reported('cmd').length).toBe(before)
}

test('⌥S：仅视频页（默认）普通网页归插件、视频页记下这一刻；设置里切到所有网页哪儿都归画布笔记；切回又归插件', async () => {
  test.setTimeout(240_000)
  const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  makeFakeChrome(chrome, [])
  translateExtension(chrome)
  const userData = mkdtempSync(join(tmpdir(), 'cn-ud-'))
  const run = await launch({ '视频笔记.md': '# 视频笔记\n\n线性变换。\n' }, { CN_CHROME_ROOT: chrome, CN_USER_DATA: userData, CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '100', CN_VIDEO_TEST_ORIGIN: vbase })
  const { page } = run
  try {
    await shotTone(page)
    await openNote(page, '视频笔记')
    await pairWith(run, '视频笔记.md', `${vbase}/watch?v=${FAKE_VIDEO_ID}`)
    await rail(page).getByRole('button', { name: '网页' }).click()
    await go(page, base + '/plain')
    // 从假 Chrome 用户导入测试插件
    await webMore(page, '插件')
    await panel(page).getByRole('button', { name: '从 Chrome 导入' }).click()
    await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
    await pickImport(page)
    await expect(panel(page).getByRole('list', { name: '插件列表' }).getByRole('listitem')).toHaveCount(1)
    await page.keyboard.press('Escape')

    // 仅视频页（默认）：面板写在视频页上归谁、键不划掉；getAll 回 ⌥S
    await panelSays(page, '⌥S 在视频页上用于「记下这一刻」', false, 'panel-scope-video')
    await expect.poll(() => reported('getAll').at(-1), { timeout: 20_000 }).toEqual({ toggleTranslatePage: '⌥S' })
    // 普通网页按 ⌥S：插件收到（带当前标签）
    await go(page, base + '/plain')
    await pressInWeb(run, '⌥S')
    await expect.poll(() => reported('cmd')).toEqual([['toggleTranslatePage', '/plain']])
    // 视频页：先点视频条上的「记下这一刻」，再在网页里按 ⌥S、⌥K：都归画布笔记，插件没收到
    await momentOnVideo(run, 6, true)

    // 设置里切到所有网页：哪儿都归画布笔记（改之前的样子）
    await setScope(page, '所有网页')
    await panelSays(page, '⌥S 和「记下这一刻」撞了', true, 'panel-scope-all')
    await expect.poll(() => reported('getAll').at(-1)).toEqual({ toggleTranslatePage: '' })
    await go(page, base + '/plain2')
    await pressInWeb(run, '⌥S')
    await page.waitForTimeout(800)
    expect(reported('cmd')).toEqual([['toggleTranslatePage', '/plain']])
    // 视频页上记下这一刻照旧
    await momentOnVideo(run, 7)

    // 切回仅视频页：普通网页按 ⌥S 又归插件
    await setScope(page, '仅视频页')
    await expect.poll(() => reported('getAll').at(-1)).toEqual({ toggleTranslatePage: '⌥S' })
    await go(page, base + '/plain3')
    await pressInWeb(run, '⌥S')
    await expect.poll(() => reported('cmd')).toEqual([
      ['toggleTranslatePage', '/plain'],
      ['toggleTranslatePage', '/plain3'],
    ])
    await panelSays(page, '⌥S 在视频页上用于「记下这一刻」', false)
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
    rmRoot(userData)
  }
})
