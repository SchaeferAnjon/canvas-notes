// 右栏网页标签栏（录屏 ① CN-15、16、32、35，方案 A；2026-11-21 task-sta8n 方向 A「紧凑两档」标签和地址并成一行）：
// 「占满 / 还原」在网页那一组组头最右（每一栏都能占满起；以前在标题栏最右，task-05p2w 方向 A）；当前标签就是地址块，+ 跟在标签后面；没有收起网页的 ×；
// 右栏的当前网页标签不画主题的标记，靠地址块的 --fill 底和别的标签分开。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail, type Running, newTabButton } from './app'
import { SKINS } from '../src/shared/appearance'

let server: Server
let base: string

test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const n = req.url?.slice(1) || '0'
    res.end(`<title>第 ${n} 页 - 雷克雅未克</title><body style="font:16px sans-serif;padding:20px"><h1>第 ${n} 页</h1><p>据《殖民之书》记载，公元 874 年英格尔夫·阿纳尔松在雷克雅未克建立定居点。</p></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const webTabs = (page: Page) => web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')
const titleBar = (page: Page) => page.getByRole('banner')
const settingsWith = (appearance: object) => (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, ...appearance } }))
}

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect(webTabs(page).and(page.locator('.on'))).toContainText(/第 \d+ 页/)
}

async function shot(run: Running, name: string) {
  const dir = process.env.CN_SHOTS
  if (!dir) return
  await run.page.waitForTimeout(300)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

for (const frame of ['b', 'a'] as const)
  test(`风格 ${frame.toUpperCase()}：网页那一组组头的「占满」让网页占满（中间那篇让出地方），同一颗变成「还原」，再点回原样（task-05p2w 方向 A，每一栏都能占满）`, async () => {
    const run = await launch({ 'a.md': '# a\n\n正文\n' }, {}, settingsWith({ skin: 'sky', frame }))
    const { page } = run
    try {
      // 每一栏都能占满起：这颗在网页那一组组头最右（标题栏那颗拿掉了）；没开网页时没有
      const full = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
      await expect(full).toHaveCount(0)
      await expect(titleBar(page).getByTestId('tb-web')).toHaveCount(0)
      await rail(page).getByRole('button', { name: '网页' }).click()
      await go(page, `${base}/1`)
      await expect(full).toHaveAccessibleName('占满：网页')
      await expect(full).toHaveAttribute('data-key', '⌃⌘\\')
      // 在「这一栏的布局」⋯ 右边、组头最右（三栏一律「把手 · ⋯ · 占满」）
      const box1 = (await full.boundingBox())!
      const more = (await page.locator('.dhead:has([data-testid="dtab-web"]) .dmore').boundingBox())!
      expect(box1.x).toBeGreaterThan(more.x + more.width - 1)
      const w1 = (await web(page).boundingBox())!.width
      await shot(run, `webbar-${frame}-right`)
      await full.click()
      // 网页还在右栏，宽到占满；中间那一栏收着
      await expect(page.locator('.win > main.center')).toHaveClass(/folded/)
      await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(w1 + 300)
      await expect(page.locator('.wpane')).toHaveCount(0)
      await expect(full).toHaveAccessibleName('还原')
      await shot(run, `webbar-${frame}-full`)
      await full.click()
      await expect(page.locator('.win > main.center')).not.toHaveClass(/folded/)
      await expect(webTabs(page)).toHaveText(['第 1 页 - 雷克雅未克'])
      await expect(full).toHaveAccessibleName('占满：网页')
      // 网页收起：这颗跟着没了
      await titleBar(page).getByRole('button', { name: '隐藏右栏' }).click()
      await expect(full).toHaveCount(0)
    } finally {
      await run.close()
    }
  })

test('地址栏点进去以后网页才载完（或跳了一页）：地址栏不被换掉，接着打的字不会接在旧网址后面；没打字就离开，地址栏补回现在的网址', async () => {
  const run = await launch({ 'a.md': '# a\n' }, {}, settingsWith({ skin: 'sky', frame: 'b' }))
  const { page } = run
  try {
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, `${base}/1`)
    const addr = web(page).getByRole('textbox', { name: '网址' })
    const jump = (n: number) =>
      page.evaluate((u) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(`location.href = ${JSON.stringify(u)}`), `${base}/${n}`)
    // 点进地址栏不打字，这时网页自己跳到第 2 页、载完；离开地址栏后它写的是现在这一页
    await addr.click()
    await jump(2)
    await expect(webTabs(page).and(page.locator('.on'))).toContainText('第 2 页')
    await page.locator('.center').click({ position: { x: 300, y: 300 } })
    await expect(addr).toHaveValue(/\/2$/)
    // 点进地址栏（全选），网页跳到第 3 页、载完，再打字：打的字换掉全选的网址，不接在旧网址后面
    await addr.click()
    await jump(3)
    await expect(webTabs(page).and(page.locator('.on'))).toContainText('第 3 页')
    await page.keyboard.type('冰岛')
    await expect(addr).toHaveValue('冰岛')
  } finally {
    await run.close()
  }
})

test('中间栏开成一页的网页，地址栏和右栏同一套：打了字网页再跳也不冲掉；没打字跟上网页、全选，接着打的字换掉整个网址；esc 还原', async () => {
  const run = await launch({ 'a.md': '# a\n' }, {}, settingsWith({ skin: 'sky', frame: 'b' }))
  const { page } = run
  try {
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, `${base}/1`)
    await web(page).getByRole('button', { name: '更多', exact: true }).click()
    await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: /在中间开成一页/ }).click()
    const mid = page.locator('.wpane:not([hidden])')
    await expect(mid.locator('webview')).toBeVisible()
    const addr = mid.getByRole('textbox', { name: '网址' })
    await expect(addr).toHaveValue(`${base}/1`)
    const jump = (n: number) =>
      page.evaluate((u) => (document.querySelector('.wpane:not([hidden]) webview') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(`location.href = ${JSON.stringify(u)}`), `${base}/${n}`)
    // 打了一半，网页自己跳到第 2 页：打的字留着
    await addr.click()
    await page.keyboard.type('冰岛')
    await jump(2)
    await expect.poll(() => page.evaluate(() => (document.querySelector('.wpane:not([hidden]) webview') as unknown as { getURL(): string }).getURL())).toBe(`${base}/2`)
    await page.waitForTimeout(300)
    await expect(addr).toHaveValue('冰岛')
    // esc：还原成正在看的网址（第 2 页）并全选；再打字换掉整个网址
    await page.keyboard.press('Escape')
    await expect(addr).toHaveValue(`${base}/2`)
    await page.keyboard.type('雷克雅未克')
    await expect(addr).toHaveValue('雷克雅未克')
    // 没打字（esc 还原）时网页跳到第 3 页：地址栏跟上、全选，接着打的字换掉它
    await page.keyboard.press('Escape')
    await jump(3)
    await expect(addr).toHaveValue(`${base}/3`)
    await page.keyboard.type('冰洞')
    await expect(addr).toHaveValue('冰洞')
  } finally {
    await run.close()
  }
})

test('地址栏那一排没有网页标签（task-xk3cn）：标签在左边竖排条里，+ 在条子最下面，没有收起网页的 ×；标签多了条子竖着滚，当前那个看得见，+ 一直在条子里', async () => {
  const run = await launch({ 'a.md': '# a\n' }, {}, settingsWith({ skin: 'sky', frame: 'b' }))
  const { page } = run
  try {
    await rail(page).getByRole('button', { name: '网页' }).click()
    await go(page, `${base}/1`)
    await expect(web(page).getByRole('button', { name: '收起网页' })).toHaveCount(0)
    await expect(web(page).getByRole('button', { name: '网页占满' })).toHaveCount(0)
    const strip = web(page).locator('nav.vt')
    const plus = newTabButton(page)
    // 地址栏那一排：地址块单独一块，没有标签
    await expect(web(page).getByTestId('web-row1').getByRole('tab')).toHaveCount(0)
    await expect(web(page).getByTestId('web-row1').getByRole('textbox', { name: '网址' })).toBeVisible()
    for (let i = 2; i <= 14; i++) {
      await plus.click()
      await go(page, `${base}/${i}`)
    }
    await expect(webTabs(page)).toHaveCount(14)
    const list = strip.locator('.vt-list')
    const panel = (await web(page).boundingBox())!
    const lb = (await list.boundingBox())!
    const cur = (await strip.locator('.vt-tab.on').boundingBox())!
    expect(cur.y).toBeGreaterThanOrEqual(lb.y - 1)
    expect(cur.y + cur.height).toBeLessThanOrEqual(lb.y + lb.height + 1)
    const p = (await plus.boundingBox())!
    expect(p.y).toBeGreaterThanOrEqual(lb.y + lb.height - 1)
    expect(p.y + p.height).toBeLessThanOrEqual(panel.y + panel.height)
    await shot(run, 'webbar-six-tabs')
  } finally {
    await run.close()
  }
})

for (const skin of SKINS)
  test(`主题 ${skin.name}：竖排标签条上当前网页标签是强调色淡底加左边一道强调色竖条，和别的标签分得清（task-xk3cn）`, async () => {
    const run = await launch({ 'a.md': '# a\n' }, {}, settingsWith({ skin: skin.id, frame: 'b' }))
    const { page } = run
    try {
      await rail(page).getByRole('button', { name: '网页' }).click()
      await go(page, `${base}/1`)
      await web(page).locator('button.vt-new').click()
      await go(page, `${base}/2`)
      const on = web(page).locator('.vt-tab.on')
      const off = web(page).locator('.vt-tab:not(.on)')
      const token = (name: string) =>
        on.evaluate((el, n) => {
          const probe = document.createElement('i')
          probe.style.background = `var(${n})`
          el.appendChild(probe)
          const c = getComputedStyle(probe).backgroundColor
          probe.remove()
          return c
        }, name)
      const bg = (l: typeof on) => l.evaluate((el) => getComputedStyle(el).backgroundColor)
      expect(await bg(on)).toBe(await token('--acc-soft'))
      expect(await on.evaluate((el) => getComputedStyle(el, '::before').backgroundColor)).toBe(await token('--acc'))
      expect(await bg(off)).toBe('rgba(0, 0, 0, 0)')
      // 中间栏的标签条照旧画主题标记
      if (skin.tab === 'top' || skin.tab === 'bottom') expect(await page.locator('.center .tabs .tab.on').evaluate((el) => getComputedStyle(el, '::before').content)).not.toBe('none')
      await shot(run, `webtab-${skin.id}`)
    } finally {
      await run.close()
    }
  })
