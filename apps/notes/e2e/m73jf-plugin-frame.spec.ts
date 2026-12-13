// 我们自己插件的框架（task-m73jf，设计页「网页栏自己的插件」）：网页栏彩色插件那一排、角标、小窗外壳、设置整页外壳。
// 真点：点图标开小窗（340 宽、右边和图标对齐、离右栏左边至少 8）；小窗里大按钮在这个网站暂停，图标角标换成「‖」；Esc、点外面收起；
// 小窗底部「设置」开设置整页（和软件设置同一个框架），左边换页、页头「启用」；左上角回到设置 › 插件，那里的「设置」再进；插件面板的齿轮也进；
// 空网页上点图标说「先打开一个网页」。CN_SHOTS=<目录> 时截浅色（樱花）、深色（墨夜）两套，右栏 380 宽和网页占满各一张。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail, type Running, webMore, widenRight, newTabButton } from './app'

let server: Server
let port = 0
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/lists/easylist.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end('[Adblock Plus 2.0]\n/adframe/banner.js$script\n##.ad-banner\n')
    if (req.url === '/adframe/banner.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.__ad = 1')
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><title>Backpropagation, one step at a time</title>
      <body style="font:16px/1.6 Georgia,serif;padding:22px 26px;max-width:720px">
      <div class="ad-banner" id="ad" style="height:60px;background:#fc0">Ad</div>
      <h1>Backpropagation, one step at a time</h1><p>Backpropagation is the chain rule applied over and over, from the loss back to every weight.</p>
      <p>Each layer passes a gradient to the one before it.</p><script src="/adframe/banner.js"></script></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const row = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })
const icon = (page: Page, id: string) => row(page).locator(`[data-plugin="${id}"]`)
const pop = (page: Page, name: string) => web(page).getByRole('dialog', { name, exact: true })
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}

async function shot(run: Running, name: string) {
  const dir = process.env.CN_SHOTS
  if (!dir) return
  mkdirSync(dir, { recursive: true })
  await run.page.waitForTimeout(300)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

/**
 * 小窗和图标、右栏的位置：小窗 340 宽，挂在图标下面 4，右边和图标对齐，不出右栏；左边不压到竖排标签条上（网页那一格放得下时离标签条右边至少 8，
 * 放不下时退到整个右栏、离右栏左边 8，盖在标签条上面，task-0cdg7）
 */
async function expectPlaced(page: Page, name: string, id: string) {
  const p = (await pop(page, name).boundingBox())!
  const i = (await icon(page, id).boundingBox())!
  const panel = (await web(page).boundingBox())!
  const slot = (await web(page).getByTestId('vtabs').boundingBox())!
  const cell = slot.x + slot.width
  const box = panel.x + panel.width - cell - 16 >= 340 ? { ...panel, x: cell, width: panel.x + panel.width - cell } : panel
  expect(Math.round(p.width)).toBe(Math.min(340, Math.round(box.width) - 16))
  expect(Math.abs(p.y - (i.y + i.height + 4))).toBeLessThan(1.5)
  expect(p.x).toBeGreaterThanOrEqual(box.x + 8 - 0.5)
  expect(p.x + p.width).toBeLessThanOrEqual(box.x + box.width - 8 + 0.5)
  // 放得下时右边和图标右边对齐；放不下时贴着离左边 8
  if (i.x + i.width - 340 >= box.x + 8) expect(Math.abs(p.x + p.width - (i.x + i.width))).toBeLessThan(1.5)
  else expect(Math.abs(p.x - (box.x + 8))).toBeLessThan(1.5)
  // 左边沿点到的是小窗自己（没被标签条盖住）
  expect(await pop(page, name).evaluate((el) => el.contains(document.elementFromPoint(el.getBoundingClientRect().left + 4, el.getBoundingClientRect().top + 40)))).toBe(true)
  return { pop: p, icon: i, box: panel }
}

function prepare(skin: string) {
  return (vault: string) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
  }
}

test('彩色插件一排、角标、小窗外壳（对齐、Esc 和点外面收起）、设置整页（换页、回到设置 › 插件、插件面板进）、空网页上点了说先打开网页、放不下最后才收进拼图', async () => {
  const run = await launch({ 'a.md': '# a\n' }, { CN_ADBLOCK_LISTS: `http://127.0.0.1:${port}/lists/easylist.txt` }, prepare('sakura'))
  const { page } = run
  try {
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const url = `http://127.0.0.1:${port}/`
    await go(page, url)

    // 我们自己的几颗在 Chrome 插件前面，按剪藏、视频、翻译、拦广告排，彩色图标 18、按钮 28 宽（和 Chrome 插件同大小）。
    // 右栏默认 380 宽时地址框最窄 130，露着前三颗，拦广告从后往前收进拼图（task-0cdg7 拆成六颗以后照现有规矩）；拉宽 40 四颗都露着
    expect(await row(page).locator('[data-own]').evaluateAll((els) => els.map((e) => e.getAttribute('data-own')))).toEqual(['clip', 'video', 'translate', 'adblock', 'weread', 'course-notes'])
    for (const id of ['clip', 'video', 'translate']) await expect(icon(page, id)).toBeVisible()
    await expect(row(page).locator('[data-own="adblock"]')).toBeHidden()
    // 微信读书（task-0cdg7）排在拦广告后面，也收在拼图里；书签管家默认两处都不放（task-ubzwo 分工 A）
    await expect(row(page).locator('[data-own="weread"]')).toBeHidden()
    await expect(row(page).locator('[data-own="bookmarks"]')).toBeHidden()
    await widenRight(page, 40)
    await page.mouse.move(10, 600)
    await expect(icon(page, 'adblock')).toBeVisible()
    for (const id of ['video', 'translate', 'adblock']) {
      const b = (await icon(page, id).boundingBox())!
      expect(Math.round(b.width)).toBe(28)
      const svg = (await icon(page, id).locator('svg.plogo').boundingBox())!
      expect(Math.round(svg.width)).toBe(18)
    }
    // 角标写这一页拦了几条（广告脚本那一个）
    await expect(icon(page, 'adblock').getByTestId('badge-adblock')).toHaveText('1')

    // 点拦广告：小窗开在图标下面，340 宽，右边和图标对齐；头上名字和「已开启」
    await icon(page, 'adblock').click()
    const ab = pop(page, '拦广告')
    await expect(ab).toBeVisible()
    await expect(icon(page, 'adblock')).toHaveAttribute('aria-expanded', 'true')
    const at = await expectPlaced(page, '拦广告', 'adblock')
    // 右栏 420 宽：小窗照样放得下
    expect(Math.round(at.box.width)).toBe(420)
    await expect(ab.getByRole('status')).toHaveText('已开启')
    await shot(run, 'frame-popup-380')

    // 大按钮：在这个网站暂停 → 网页重新载入、广告出来，图标角标换成「‖」，右上「在 127.0.0.1 已暂停」
    await ab.getByRole('button', { name: '在这个网站暂停' }).click()
    await expect(icon(page, 'adblock').getByTestId('badge-adblock')).toHaveText('‖')
    await expect(icon(page, 'adblock').getByTestId('badge-adblock')).toHaveAttribute('aria-label', '已暂停')
    await expect(ab.getByRole('status')).toHaveText('在 127.0.0.1 已暂停')
    await expect.poll(() => guest(page, 'String(!!window.__ad)')).toBe('true')
    await shot(run, 'frame-popup-paused-380')

    // Esc 收起
    await page.keyboard.press('Escape')
    await expect(ab).toHaveCount(0)
    await expect(icon(page, 'adblock')).toHaveAttribute('aria-expanded', 'false')
    // 再点开，点外面（网页上、小窗下面那一块）收起
    await icon(page, 'adblock').click()
    await expect(ab).toBeVisible()
    const wv = (await web(page).locator('webview.on').boundingBox())!
    await page.mouse.click(wv.x + wv.width / 2, wv.y + wv.height - 60)
    await expect(ab).toHaveCount(0)
    // 再点一下图标也是收起
    await icon(page, 'adblock').click()
    await expect(ab).toBeVisible()
    await icon(page, 'adblock').click()
    await expect(ab).toHaveCount(0)

    // 小窗底下「设置」：开设置整页（B 里是居中弹窗，名字是插件名），左上角彩色图标和名字，左边两组两页
    await icon(page, 'adblock').click()
    await ab.getByRole('button', { name: '拦广告 设置' }).click()
    await expect(ab).toHaveCount(0)
    const set = page.getByRole('dialog', { name: '拦广告', exact: true })
    await expect(set).toBeVisible()
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('常规')
    await expect(set.getByRole('switch', { name: '启用 拦广告' })).toHaveAttribute('aria-checked', 'true')
    await expect(set.getByRole('group', { name: '规则' })).toContainText('EasyList · EasyPrivacy')
    const nav = set.getByRole('navigation')
    await expect(nav.locator('.si')).toHaveText(['常规', '规则列表', '自定义规则', '例外网站', '统计', '关于'])
    await expect(nav.locator('.sa-sec')).toHaveText(['基础', '规则', '网站', '统计', '关于'])
    await shot(run, 'frame-settings-general')
    // 换页：例外网站里是刚暂停的 127.0.0.1；× 移除，网页栏的角标跟着没了
    await nav.getByRole('button', { name: '例外网站' }).click()
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('例外网站')
    const allowRows = set.getByRole('group', { name: '例外网站' }).locator('[data-row="abAllow"] .sa-lb')
    await expect(allowRows).toHaveText(['127.0.0.1'])
    await shot(run, 'frame-settings-allow')
    await set.getByRole('button', { name: '移除 127.0.0.1' }).click()
    await expect(allowRows).toHaveCount(0)
    // 角标不再是暂停记号（这一页还没重新载入，数的还是暂停时的 0：不写）
    await expect(icon(page, 'adblock').getByTestId('badge-adblock')).toHaveCount(0)
    // 搜这个插件的页
    await set.getByRole('textbox', { name: '搜设置' }).fill('例外')
    await expect(nav.locator('.si')).toHaveText(['例外网站'])
    await set.getByRole('textbox', { name: '搜设置' }).fill('')

    // 左上角回到设置 › 插件；那里拦广告那一块的「设置」再进整页
    await set.getByRole('button', { name: '返回「插件」' }).click()
    const app = page.getByRole('dialog', { name: '设置', exact: true })
    await expect(app).toBeVisible()
    const sec = app.getByRole('region', { name: '拦广告' })
    await expect(sec).toBeVisible()
    await sec.getByRole('button', { name: '拦广告 设置' }).click()
    await expect(page.getByRole('dialog', { name: '拦广告', exact: true })).toBeVisible()
    // Esc 关掉；⌘, 再打开是设置 › 插件（不是上次那个插件的整页）
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: '拦广告', exact: true })).toHaveCount(0)
    await page.keyboard.press('Meta+,')
    await expect(app.getByRole('region', { name: '拦广告' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(app).toHaveCount(0)

    // 插件面板（⋯ › 插件）那一行的齿轮：视频、翻译（task-0cdg7 从「视频和翻译」拆成两颗）各自的设置整页
    await webMore(page, '插件')
    await page.getByRole('dialog', { name: '插件' }).getByRole('button', { name: '视频 设置' }).click()
    const vs = page.getByRole('dialog', { name: '视频', exact: true })
    await expect(vs.getByTestId('settings-head').locator('h2')).toHaveText('视频条')
    await page.keyboard.press('Escape')
    await expect(vs).toHaveCount(0)
    await webMore(page, '插件')
    await page.getByRole('dialog', { name: '插件' }).getByRole('button', { name: '翻译 设置' }).click()
    const tr = page.getByRole('dialog', { name: '翻译', exact: true })
    await expect(tr.getByTestId('settings-head').locator('h2')).toHaveText('常规')
    await page.keyboard.press('Escape')
    await expect(tr).toHaveCount(0)

    // 翻译那一颗（文章页）：小窗里是翻译那一段（翻成、显示、样式），底下写用谁翻
    await icon(page, 'translate').click()
    const trp = pop(page, '翻译')
    await expect(trp.getByRole('combobox', { name: '翻译成' })).toBeVisible()
    await expectPlaced(page, '翻译', 'translate')
    await shot(run, 'frame-popup-translate-380')
    await page.keyboard.press('Escape')

    // 空网页（新标签页）：图标照样在，点了说「先打开一个网页」，不开小窗
    await newTabButton(page).click()
    await expect(icon(page, 'adblock')).toBeVisible()
    await icon(page, 'adblock').click()
    await expect(page.getByText('先打开一个网页')).toBeVisible()
    await expect(pop(page, '拦广告')).toHaveCount(0)

    // 放不下：右栏拉窄到 340（窄于 330 时整排收进「⋯」，另一回事），我们的从后往前收进拼图（拦广告先收），地址栏那一排不出界；拼图里点它，小窗贴着拼图开
    await go(page, url)
    await widenRight(page, -80)
    // 鼠标挪开：停在右栏左边那条缝上会让竖排标签条弹出来、盖住地址栏那一排
    await page.mouse.move(10, 600)
    await expect(row(page).locator('[data-own="adblock"]')).toBeHidden()
    // 微信读书（task-0cdg7）排在拦广告后面，也收在拼图里；书签管家默认两处都不放（task-ubzwo 分工 A）
    await expect(row(page).locator('[data-own="weread"]')).toBeHidden()
    await expect(row(page).locator('[data-own="bookmarks"]')).toBeHidden()
    // 最前面那颗（剪藏）还露着
    await expect(icon(page, 'clip')).toBeVisible()
    const r1 = web(page).locator('.wrow1')
    expect(await r1.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    await row(page).getByRole('button', { name: '插件', exact: true }).click()
    await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '拦广告' }).click()
    const ab2 = pop(page, '拦广告')
    await expect(ab2).toBeVisible()
    const pb = (await ab2.boundingBox())!
    const pz = (await row(page).getByRole('button', { name: '插件', exact: true }).boundingBox())!
    expect(Math.abs(pb.y - (pz.y + pz.height + 4))).toBeLessThan(1.5)
    await shot(run, 'frame-collapsed-puzzle')
    await page.keyboard.press('Escape')
    // 拉回去：地方够了，拦广告回到那一排
    await widenRight(page, 80)
    await page.mouse.move(10, 600)
    await expect(icon(page, 'adblock')).toBeVisible()
  } finally {
    await run.close()
  }
})

for (const skin of ['sakura', 'ink'] as const) {
  test(`截图：小窗和设置整页，${skin === 'ink' ? '深色' : '浅色'}，右栏 380 宽和网页占满`, async () => {
    test.skip(!process.env.CN_SHOTS, '只在截图时跑')
    const run = await launch({ 'a.md': '# a\n' }, { CN_ADBLOCK_LISTS: `http://127.0.0.1:${port}/lists/easylist.txt` }, prepare(skin))
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      await go(page, `http://127.0.0.1:${port}/`)
      // 右栏 380 宽时拦广告收在拼图里（我们的从后往前收，见上一条「放不下」）：从拼图开，小窗贴着拼图
      await page.mouse.move(10, 600)
      await expect(row(page).locator('[data-own="adblock"]')).toBeHidden()
      const puzzle = row(page).getByRole('button', { name: '插件', exact: true })
      await puzzle.click()
      await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '拦广告' }).click()
      await expect(pop(page, '拦广告')).toBeVisible()
      const pb = (await pop(page, '拦广告').boundingBox())!
      const pz = (await puzzle.boundingBox())!
      expect(Math.abs(pb.y - (pz.y + pz.height + 4))).toBeLessThan(1.5)
      await shot(run, `${skin}-380-adblock`)
      await page.keyboard.press('Escape')
      await icon(page, 'translate').click()
      await shot(run, `${skin}-380-translate`)
      await page.keyboard.press('Escape')
      // 网页占满（⌃⌘\ 的那一颗在「⋯」里）
      await web(page).getByRole('button', { name: '更多', exact: true }).click()
      await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^网页占满/ }).click()
      await page.waitForTimeout(400)
      await icon(page, 'adblock').click()
      await expectPlaced(page, '拦广告', 'adblock')
      await shot(run, `${skin}-full-adblock`)
      await pop(page, '拦广告').getByRole('button', { name: '拦广告 设置' }).click()
      await expect(page.getByRole('dialog', { name: '拦广告', exact: true })).toBeVisible()
      await shot(run, `${skin}-settings-adblock`)
    } finally {
      await run.close()
    }
  })
}
