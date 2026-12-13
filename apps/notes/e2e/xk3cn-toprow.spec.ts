// 地址栏那一排照 Chrome（task-xk3cn 做法 1）：‹ › ↻ · 地址框（查看网站信息、网址、剪藏去处、星标）· 彩色插件一排（我们的在前、Chrome 插件在后）· 拼图 · ⋯。
// 真点：查看网站信息、星标加书签；「ab ⌄」和引号不在这一排了（翻译的开关在彩色那颗的小窗里，剪藏这一页在 ⋯ 里）；
// 右栏 380、窄栏 300、网页占满、浮窗四处这一排都在、不出界，放不下从后往前收进拼图（Chrome 插件先收）；空网页上固定的插件照样在；
// 收成一行不写「+N 个标签页」；我们那几颗右键：名字、设置、取消固定 / 固定、管理插件，拼图里也列着；设置里搜得到插件设置整页的页（task-m73jf）。
import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { launch, rail, type Running, webMore, widenRight } from './app'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'

let server: Server
let base = ''
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><title>冬季自驾路线：七天环湖</title><body style="font:15px/1.7 sans-serif;padding:24px"><h1>冬季自驾路线：七天环湖</h1><p>${'编的正文。'.repeat(40)}</p></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

/** 纯色 32×32 的插件图标 */
function png(rgb: [number, number, number]): Buffer {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Buffer) => {
    let c = 0xffffffff
    for (const x of b) c = crcT[(c ^ x) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (t: string, d: Buffer) => {
    const l = Buffer.alloc(4)
    l.writeUInt32BE(d.length)
    const td = Buffer.concat([Buffer.from(t), d])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([l, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(32, 0)
  ihdr.writeUInt32BE(32, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const row = Buffer.from([0, ...Array.from({ length: 32 }, () => rgb).flat()])
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: 32 }, () => row)))), chunk('IEND', Buffer.alloc(0))])
}

const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const row = (page: Page) => web(page).getByTestId('web-row1')
const bar = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })
const own = (page: Page, id: string) => bar(page).locator(`[data-plugin="${id}"]`)
const puzzle = (page: Page) => bar(page).getByRole('button', { name: '插件', exact: true })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const away = (page: Page) => page.mouse.move(10, 600)

async function start(): Promise<Running> {
  const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  makeFakeChrome(chrome, [])
  for (const [n, c] of [['单词本', [47, 111, 222]], ['番茄钟', [224, 72, 62]], ['夜间模式', [74, 79, 90]]] as const)
    installExtension(join(chrome, 'Default'), { name: n, action: { default_title: n, default_icon: { '32': 'i.png' } } }, { 'i.png': png([...c]) })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page } = run
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${base}/winter-lake-loop`)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + location.pathname')).toBe('complete/winter-lake-loop')
  await webMore(page, '插件')
  const panel = page.getByRole('dialog', { name: '插件' })
  await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
  await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
  await pickImport(page)
  await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem')).toHaveCount(3)
  await page.keyboard.press('Escape')
  await away(page)
  return run
}

/** 这一排不出界、各样东西不重叠，返回地址框的宽 */
async function rowFits(page: Page, where: string) {
  const r = row(page)
  expect(await r.evaluate((e) => e.scrollWidth - e.clientWidth), where).toBeLessThanOrEqual(0)
  const kids = await r.evaluate((e) => Array.from(e.children).filter((c) => (c as HTMLElement).offsetWidth > 0).map((c) => [c.getBoundingClientRect().left, c.getBoundingClientRect().right]))
  for (let i = 1; i < kids.length; i++) expect(kids[i]![0]!, where).toBeGreaterThanOrEqual(kids[i - 1]![1]! - 0.5)
  return (await r.locator('> .addr').boundingBox())!.width
}

/** 外面露着的 Chrome 插件 */
const shownExts = (page: Page) => bar(page).locator('.wact-x').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))

test('右栏 380：‹ › ↻、地址框写网址、查看网站信息、星标，「ab ⌄」和引号不在这一排；我们的在前、Chrome 插件收进拼图；窄栏 300、网页占满、浮窗都放得下；空网页照样有；收成一行不写 +N', async () => {
  const run = await start()
  const { page } = run
  try {
    // 这一排从左到右：后退、前进、重新载入、地址框、插件那排（我们的两颗、拼图）、⋯
    for (const n of ['后退', '前进', '重新载入', '更多']) await expect(row(page).getByRole('button', { name: n, exact: true })).toBeVisible()
    // 原来的「ab ⌄」那一对、引号「剪藏这一页」、竖线都不在了
    await expect(row(page).getByRole('toolbar', { name: '这一页' })).toHaveCount(0)
    await expect(row(page).getByRole('button', { name: '剪藏这一页' })).toHaveCount(0)
    await expect(row(page).locator('.wsep')).toHaveCount(0)
    // 地址框：网址照 Chrome，域名深色、路径灰色
    const addr = row(page).locator('> .addr')
    await expect(addr.locator('.adom')).toHaveText('127.0.0.1')
    await expect(addr.locator('.apath')).toHaveText('/winter-lake-loop')
    expect(await addr.locator('.adom').evaluate((e) => getComputedStyle(e).color)).not.toBe(await addr.locator('.apath').evaluate((e) => getComputedStyle(e).color))
    // 右端星标（剪藏去处在剪藏小窗里「配对的笔记」那一行）
    const star = addr.getByRole('button', { name: '为此标签页添加书签' })
    await expect(star).toBeVisible()
    expect(await rowFits(page, '380')).toBeGreaterThanOrEqual(130 - 0.5)
    // 我们的在前，380 宽时 Chrome 插件先收进拼图；自带插件拆成六颗以后（task-0cdg7）露着剪藏、视频、翻译三颗，拦广告从后往前收进拼图
    for (const id of ['clip', 'video', 'translate']) await expect(own(page, id)).toBeVisible()
    await expect(row(page).locator('[data-own="adblock"]')).toBeHidden()
    await expect(puzzle(page)).toBeVisible()
    const at380 = await shownExts(page)
    expect(at380.length).toBeLessThan(3)

    // 查看网站信息：本机网站是 http，写「连接不安全」；Esc 收起
    await addr.getByRole('button', { name: '查看网站信息' }).click()
    const info = page.getByRole('dialog', { name: '网站信息' })
    await expect(info).toContainText('127.0.0.1')
    await expect(info).toContainText('连接不安全')
    await page.keyboard.press('Escape')
    await expect(info).toHaveCount(0)

    // 星标：加书签，星变实心；再开是「修改书签」
    await star.click()
    await expect(addr.getByRole('button', { name: '修改书签' })).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    // 书签和 ⋯ 里是同一份
    await web(page).getByRole('button', { name: '更多', exact: true }).click()
    await expect(web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitemcheckbox', { name: /已添加书签|取消书签/ })).toHaveAttribute('aria-checked', 'true')
    // 「剪藏这一页」「翻译网页」都还在 ⋯ 里
    await expect(web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /剪藏这一页/ })).toBeVisible()
    await expect(web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /翻译网页/ })).toBeVisible()
    await page.keyboard.press('Escape')
    // 翻译的开关在彩色那颗（「翻译」，task-0cdg7）的小窗里：大按钮「翻译网页」
    await own(page, 'translate').click()
    await expect(web(page).getByRole('dialog', { name: '翻译', exact: true }).getByRole('button', { name: /^翻译网页/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // 窄栏 300：地址框最窄 110，拼图和 ⋯ 照样在；放不下的从后往前收进拼图，Chrome 插件先收
    await widenRight(page, -80)
    await away(page)
    await expect(web(page)).toHaveClass(/w-tiny/)
    expect(await rowFits(page, '300')).toBeGreaterThanOrEqual(110 - 0.5)
    await expect(puzzle(page)).toBeVisible()
    await expect(row(page).getByRole('button', { name: '更多', exact: true })).toBeVisible()
    expect(await shownExts(page)).toEqual([])
    // 我们的最后收、从后往前收：第一颗（剪藏）还露着，后面的在拼图里
    await expect(own(page, 'clip')).toBeVisible()
    await expect(bar(page).locator('[data-own="adblock"]')).toBeHidden()
    await widenRight(page, 80)
    await away(page)

    // 网页占满：地方够了，三个 Chrome 插件都露着，地址框比 380 宽时宽
    const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeGreaterThan(1000)
    await away(page)
    await expect.poll(() => shownExts(page)).toEqual(['单词本', '番茄钟', '夜间模式'])
    expect(await rowFits(page, '网页占满')).toBeGreaterThan(220)
    await max.click()
    await expect.poll(async () => (await web(page).boundingBox())!.width).toBeLessThan(1000)

    // 收成一行：标题块里不写「+N 个标签页」（先多开一个，以前这时会写 +1）
    await web(page).locator('.vt-new').click()
    await expect(web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')).toHaveCount(2)
    // 空网页（新标签页）上：固定的插件照样在，点了说先打开一个网页；星标、剪藏去处不在
    await away(page)
    await expect(own(page, 'video')).toBeVisible()
    await expect(row(page).locator('> .addr').getByRole('button', { name: '为此标签页添加书签' })).toHaveCount(0)
    await own(page, 'video').click()
    await expect(page.getByText('先打开一个网页')).toBeVisible()
    await page.keyboard.press('Shift+Meta+Backslash')
    const folded = web(page).getByTestId('web-top-folded')
    await expect(folded).toBeVisible()
    await expect(folded).not.toContainText('个标签页')
    await page.keyboard.press('Shift+Meta+Backslash')
    await expect(row(page)).toBeVisible()

    // 浮窗：拖网页那个标签到中间，这一排照样在、不出界
    const t = (await page.getByTestId('dtab-web').boundingBox())!
    const c = (await page.locator('main.center').boundingBox())!
    await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
    await page.mouse.down()
    await page.mouse.move(t.x + t.width / 2 + 8, t.y + t.height / 2 + 3, { steps: 2 })
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 12 })
    await expect(page.getByTestId('drop-mark')).toHaveText('浮在这里')
    await page.mouse.up()
    await expect(page.locator('.dfloat')).toHaveCount(1)
    await away(page)
    const fl = page.locator('.dview.in-float [data-testid="web-row1"]')
    await expect(fl).toBeVisible()
    expect(await fl.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    await expect(page.locator('.dview.in-float [data-plugin="translate"]')).toBeVisible()
    await expect(page.locator('.dview.in-float .addr .ainfo')).toHaveCount(1)
  } finally {
    await run.close()
  }
})

test('我们那几颗右键：名字、设置、取消固定（只在拼图里）、固定回来、管理插件；拼图里排在最前带图钉；设置里搜得到插件设置整页的页', async () => {
  const run = await start()
  const { page } = run
  try {
    // 右栏拉宽 40：我们的四颗都露着（380 宽时拦广告收在拼图里，task-0cdg7）
    await widenRight(page, 40)
    await page.mouse.move(10, 600)
    await expect(own(page, 'adblock')).toBeVisible()
    // 右键拦广告：名字和「画布笔记自带」、设置、五种放法（task-ubzwo：放在网页栏打勾）、管理插件
    await own(page, 'adblock').click({ button: 'right' })
    const ctx = page.getByRole('dialog', { name: '插件' })
    await expect(ctx.locator('.wact-ctxh')).toContainText('拦广告')
    await expect(ctx.locator('.wact-ctxh')).toContainText('画布笔记自带')
    await expect(ctx.locator('.mi')).toHaveText(['设置', '放在网页栏', '放在顶栏', '两处都放', '收进拼图', '隐藏', '管理插件'])
    await expect(ctx.getByRole('menuitemradio', { name: '放在网页栏' })).toHaveAttribute('aria-checked', 'true')
    await ctx.getByRole('menuitemradio', { name: '收进拼图' }).click()
    await expect(own(page, 'adblock')).toHaveCount(0)
    // 拼图里：我们的几颗在最前（剪藏、视频、翻译、拦广告），拦广告没固定（灰图钉），点它小窗贴着拼图开
    await away(page)
    await puzzle(page).click()
    const pop = page.getByRole('dialog', { name: '插件' })
    // 小窗是点了以后才画出来的：allTextContents 不等，读早了是空的，要等它画好再比
    await expect.poll(async () => (await pop.getByRole('menuitem').allTextContents()).slice(0, 4)).toEqual(['剪藏', '视频', '翻译', '拦广告'])
    await expect(pop.getByRole('button', { name: '固定 拦广告' })).toHaveAttribute('aria-pressed', 'false')
    await pop.getByRole('menuitem', { name: '拦广告' }).click()
    const ab = web(page).getByRole('dialog', { name: '拦广告', exact: true })
    await expect(ab).toBeVisible()
    const pb = (await ab.boundingBox())!
    const pz = (await puzzle(page).boundingBox())!
    expect(Math.abs(pb.y - (pz.y + pz.height + 4))).toBeLessThan(1.5)
    await page.keyboard.press('Escape')
    // 拼图里的图钉固定回来
    await puzzle(page).click()
    await page.getByRole('dialog', { name: '插件' }).getByRole('button', { name: '固定 拦广告' }).click()
    await page.keyboard.press('Escape')
    await expect(own(page, 'adblock')).toBeVisible()
    // 右键的「设置」开设置整页
    await own(page, 'adblock').click({ button: 'right' })
    await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '设置' }).click()
    await expect(page.getByRole('dialog', { name: '拦广告', exact: true }).getByTestId('settings-head').locator('h2')).toHaveText('常规')
    await page.keyboard.press('Escape')
    // 右键的「管理插件」开「⋯ › 插件」
    await own(page, 'translate').click({ button: 'right' })
    await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '管理插件' }).click()
    await expect(page.getByRole('dialog', { name: '插件' }).getByRole('list', { name: '插件列表' })).toBeVisible()
    await page.keyboard.press('Escape')

    // 设置的搜索：搜「例外网站」，结果里有「插件 › 拦广告」那一页，点了开拦广告的设置整页、到那一页
    await page.keyboard.press('Meta+,')
    const set = page.getByRole('dialog', { name: '设置', exact: true })
    await set.getByRole('textbox', { name: '搜设置' }).fill('例外网站')
    const hit = set.locator('.sa-rrow', { hasText: '插件 › 拦广告' })
    await expect(hit).toContainText('例外网站')
    await hit.click()
    const plug = page.getByRole('dialog', { name: '拦广告', exact: true })
    await expect(plug.getByTestId('settings-head').locator('h2')).toHaveText('例外网站')
    await page.keyboard.press('Escape')
  } finally {
    await run.close()
  }
})
