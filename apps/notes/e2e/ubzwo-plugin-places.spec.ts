// 插件规范 A 线（task-ubzwo）真走一遍：装一个别人写的插件「位置探针」（单独运行），它在清单里写了
// 右键菜单两项（选中的字上、网页空白处）、选中工具条一颗、两条命令（一条带默认键 Ctrl+Alt+Y）：
// 网页里真右键、真选字点小条上那一颗、真按键，插件那边收到 menus.onClicked / commands.onRun 在底栏说一句；
// 「探针试接口」调这次新加的几样公开接口（列模型、配上、配对的笔记、取字幕、问 AI 带图、拆开），结果说出来。
// AI 用一个假的 claude 命令行（test/fixtures/fake-claude.mjs），不联网。
import { expect, test, type Page } from '@playwright/test'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, type Running } from './app'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { FAKE_VIDEO_ID, LINES, startFakeVideoSite } from './fixtures/fake-video'

const PLACES = join(__dirname, 'fixtures', 'plugins', 'places')
let server: Server
let base: string
let video: Server
let vbase: string

test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<title>Probe page</title><body style="font:16px sans-serif;padding:20px">
      <p id="p1">Seek wealth, not money or status.</p>
      <p id="blank" style="height:80px"></p></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
  ;({ server: video, base: vbase } = await startFakeVideoSite())
})
test.afterAll(() => {
  server.close()
  video.close()
})

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const toast = (page: Page, text: string | RegExp) => page.locator('.cn-toast', { hasText: text })
const guest = <T = unknown,>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>

function script(p: string, body: string) {
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, `#!/bin/sh\n${body}\n`)
  chmodSync(p, 0o755)
}

async function palette(page: Page, name: string) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill(name.replace(/…$/, ''))
  await page.locator('.pal-row').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${name}$`) }) }).first().click()
}

async function install(r: Running) {
  await r.app.evaluate((_e, d) => void (process.env.CN_PLUGIN_PICK = d), PLACES)
  await palette(r.page, '加载已解压的插件…')
  const s = r.page.locator('.pls-dlg')
  await expect(s.locator('b')).toHaveText('添加「位置探针」？')
  await s.getByRole('button', { name: '添加插件' }).click()
  await expect(toast(r.page, '已添加「位置探针」')).toBeVisible()
}

async function openWeb(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}

/** 网页里 #id 的中心（界面坐标） */
async function at(page: Page, id: string) {
  const w = (await web(page).locator('webview.on').boundingBox())!
  const r = await guest<{ x: number; y: number; width: number; height: number }>(page, `(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
  return { x: w.x + r.x + Math.min(r.width / 2, 40), y: w.y + r.y + r.height / 2 }
}

/** 在网页的 #p1 里真拖选「from … to」，等选中工具条出来 */
async function selectWords(page: Page, from: string, to: string) {
  const w = (await web(page).locator('webview.on').boundingBox())!
  const pts = await guest<number[]>(
    page,
    `(() => {
      const t = document.getElementById('p1').firstChild
      const s = t.data.indexOf(${JSON.stringify(from)}), e = t.data.indexOf(${JSON.stringify(to)}, s) + ${to.length}
      const r = document.createRange(); r.setStart(t, s); r.setEnd(t, e)
      const rs = r.getClientRects(), f = rs[0], l = rs[rs.length - 1]
      return [f.left + 1, f.top + f.height / 2, l.right - 1, l.top + l.height / 2]
    })()`,
  )
  await page.mouse.move(w.x + pts[0]!, w.y + pts[1]!)
  await page.mouse.down()
  await page.mouse.move(w.x + pts[2]!, w.y + pts[3]!, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => guest<boolean>(page, `(() => { const s = getSelection().toString().trim(); return s.startsWith(${JSON.stringify(from)}) && s.includes(${JSON.stringify(to)}) })()`)).toBe(true)
}

test('别人的插件放在右键菜单、选中工具条上的项真点得到，清单里写的默认快捷键按下就跑，新加的几样公开接口都通', async () => {
  test.setTimeout(120_000)
  const home = mkdtempSync(join(tmpdir(), 'cn-e2e-home-'))
  script(join(home, '.local/bin/claude'), `exec "${process.execPath}" "${join(__dirname, '../test/fixtures/fake-claude.mjs')}" "$@"`)
  for (const c of ['codex', 'gemini', 'opencode']) script(join(home, '.local/bin', c), 'exit 1')
  script(join(home, 'shell'), 'PATH="$HOME/.local/bin:/usr/bin:/bin"; export PATH\nexec /bin/sh -c "$2"')
  const argvFile = join(home, 'claude-argv.jsonl')
  const r = await launch({ '探针笔记.md': '# 探针笔记\n\n配对用的一篇。\n' }, { HOME: home, ZDOTDIR: home, SHELL: join(home, 'shell'), PATH: '/usr/bin:/bin', FAKE_CLAUDE_ARGV: argvFile })
  const { page } = r
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await install(r)
    await openWeb(page, base)
    await armMenus(r)

    // 1 在选中的字上右键：插件那一项「引到探针」在最后一组，网页空白处那一项不出
    await selectWords(page, 'Seek', 'status')
    const p1 = await at(page, 'p1')
    await page.mouse.click(p1.x, p1.y, { button: 'right' })
    const m1 = menuLabels(await openedMenu(r))
    expect(m1.at(-1)).toBe('引到探针')
    expect(m1).not.toContain('探针看这一页')
    await pickMenu(r, '引到探针')
    await expect(toast(page, `探针 quote · Seek wealth, not money or status · ${base}`)).toBeVisible()

    // 2 在网页空白处右键：「探针看这一页」，选中的字那一项不出
    await guest(page, 'getSelection().removeAllRanges()')
    const blank = await at(page, 'blank')
    await page.mouse.click(blank.x, blank.y, { button: 'right' })
    const m2 = menuLabels(await openedMenu(r))
    expect(m2.at(-1)).toBe('探针看这一页')
    expect(m2).not.toContain('引到探针')
    await pickMenu(r, '探针看这一页')
    await expect(toast(page, `探针 page ·  · ${base}`)).toBeVisible()

    // 3 选中工具条：插件那一颗排在条上，点了插件收到选中的字，小条收起
    await selectWords(page, 'Seek', 'status')
    await expect.poll(() => guest(page, `document.getElementById('cn-clip-host')?.style.display`)).toBe('block')
    const labels = await guest<string[]>(page, `[...document.getElementById('cn-clip-host').shadowRoot.querySelectorAll('.bar > button')].map((b) => (b.getAttribute('aria-label') || b.textContent).trim())`)
    expect(labels.some((l) => l.startsWith('探针查一下'))).toBe(true)
    const w = (await web(page).locator('webview.on').boundingBox())!
    const b = await guest<{ x: number; y: number; width: number; height: number }>(
      page,
      `(() => { const b = [...document.getElementById('cn-clip-host').shadowRoot.querySelectorAll('.bar > button')].find((b) => (b.getAttribute('aria-label') || b.textContent).trim().startsWith('探针查一下')); const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`,
    )
    await page.mouse.click(w.x + b.x + b.width / 2, w.y + b.y + b.height / 2)
    await expect(toast(page, `探针 look · Seek wealth, not money or status · ${base}`)).toBeVisible()
    await expect.poll(() => guest(page, `document.getElementById('cn-clip-host')?.style.display`)).toBe('none')

    // 4 清单里写的默认键 Ctrl+Alt+Y：⌘K 里那一条写着 ⌃⌥Y，焦点在软件里按下就跑
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('探针打招呼')
    await expect(page.locator('.pal-row', { hasText: '探针打招呼' }).first()).toContainText('⌃⌥Y')
    await page.keyboard.press('Escape')
    await page.locator('.vault b').click()
    await page.keyboard.press('Control+Alt+KeyY')
    await expect(toast(page, '探针 你好')).toBeVisible()

    // 5 新加的接口：列模型、配上、配对的笔记、取字幕（不是视频页是 null）、问 AI 带图（假 claude 答）、拆开
    await palette(page, '探针试接口')
    await expect(toast(page, /^探针接口 /)).toHaveText(`探针接口 模型 ok | 配上 探针笔记 | 配对 探针笔记 | 字幕 null | 带图 ok | 拆开 探针笔记.md`, { timeout: 30_000 })
    // 配上那一下真写进了那篇的属性，拆开又拿掉了
    expect(readFileSync(join(r.vault, '探针笔记.md'), 'utf8')).not.toContain('read-along')
    // 带图那一问真起了 claude
    expect(readFileSync(argvFile, 'utf8').trim().split('\n').length).toBeGreaterThan(0)
  } finally {
    await r.close()
  }
})

test('别人的插件经 chrome.canvasNotes.video 取右栏正放着的视频的字幕、截某一秒的画面（后台开一页截，存进视频资料）', async () => {
  test.setTimeout(120_000)
  const r = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_VIDEO_TEST_ORIGIN: vbase, CN_E2E_VIDEO_TOOLS: 'hidden' })
  const { page } = r
  try {
    await install(r)
    const url = `${vbase}/watch?v=${FAKE_VIDEO_ID}`
    await openWeb(page, url)
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const wc = (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId()
            const st = (await (window as unknown as { cnVideo: { state(id: number): Promise<{ subs: string } | null> } }).cnVideo.state(wc)) as { subs: string } | null
            return st?.subs ?? null
          }),
        { timeout: 20_000 },
      )
      .toBe('ready')
    await palette(page, '探针取视频资料')
    await expect(toast(page, /^探针视频 /)).toHaveText(`探针视频 字幕 ${LINES.length} · 第一句 ${LINES[0]} · 画面 jpeg`, { timeout: 40_000 })
    // 截的那一张存进了视频资料（软件数据目录 video-cache/），下次不用再开一页截
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [f]))
    const cached = walk(join(r.userData, 'video-cache')).filter((f) => f.endsWith('.jpg')).length
    expect(cached).toBeGreaterThan(0)
  } finally {
    await r.close()
  }
})

// 交付页截图（CN_SHOTS=<目录> 时才跑）：樱花（浅）、墨夜（深），窗口 1440 × 900，选中工具条上插件那一颗、⌘K 里插件命令带默认键
for (const skin of ['sakura', 'ink'] as const)
  test(`截图 · 选中工具条上插件那一颗、⌘K 里插件命令的默认键 · ${skin}`, async () => {
    const DIR = process.env.CN_SHOTS
    test.skip(!DIR, '只在 CN_SHOTS 给了时截图')
    test.setTimeout(120_000)
    const tone = skin === 'sakura' ? 'light' : 'dark'
    const r = await launch({ 'a.md': '# a\n' }, {}, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page } = r
    const shot = async (name: string, rect?: { x: number; y: number; width: number; height: number }) => {
      mkdirSync(DIR!, { recursive: true })
      await page.waitForTimeout(400)
      const b64 = await r.app.evaluate(async ({ BrowserWindow }, rc) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(rc ?? undefined)).toPNG().toString('base64'), rect ?? null)
      writeFileSync(join(DIR!, `${name}-${tone}.png`), Buffer.from(b64, 'base64'))
    }
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await install(r)
      await page.addStyleTag({ content: '.cn-toast, .toasts { display: none !important }' })
      await openWeb(page, base)
      await selectWords(page, 'Seek', 'status')
      await expect.poll(() => guest(page, `document.getElementById('cn-clip-host')?.style.display`)).toBe('block')
      const w = (await web(page).boundingBox())!
      await shot('places-selbar', { x: Math.round(w.x), y: Math.round(w.y), width: Math.round(w.width), height: 300 })
      await guest(page, 'getSelection().removeAllRanges()')
      await page.keyboard.press('Meta+k')
      await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('探针')
      await expect(page.locator('.pal-row', { hasText: '探针打招呼' }).first()).toBeVisible()
      await shot('places-palette')
    } finally {
      await r.close()
    }
  })
