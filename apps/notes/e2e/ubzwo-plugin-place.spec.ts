// 插件放在哪（task-ubzwo，设计页「插件放哪和插件规范」：顶栏右边默认、分工 A、用户能改每一个插件放哪）。真点：
// - 默认：顶栏右边只有翻译和拼图（作用在笔记上的那一面），网页栏照旧剪藏、视频、翻译在前；书签管家默认隐藏，两处拼图里都没有；
// - 右键顶栏的翻译：五种放法一组单选，打勾的是「两处都放」；选「放在网页栏」顶栏就没有它了；
// - 顶栏拼图里给剪藏点图钉：剪藏进顶栏；右栏收起时点它，小窗里写「先打开一个网页」；右栏开着时同一个小窗剪的是右栏这一页；
// - 顶栏的翻译点开是「翻译这篇笔记」（中间这篇的名字）；
// - 设置 › 插件「位置」：顶栏插件换到顶栏左边、窗口最右一列，排的地方跟着换；每个插件的下拉；「恢复默认位置」没改过时灰着，点了回去；
// - 窗口 960 宽：顶栏右边最多 6 颗，最左一颗离搜索框至少 28（留着拖窗口的空白）；顶栏左边放不下时「+ 新建」收成「+」；
// - 重开软件改过的位置还在；插件页（⋯ › 插件）卡片上的能力小块、筛选、放在哪的下拉。
import { expect, test, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, openNote, rail, rmRoot, webMore } from './app'

let server: Server
let port = 0
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><title>Ice caves in Iceland</title>
      <body style="font:16px/1.6 Georgia,serif;padding:22px 26px"><h1>Ice caves in Iceland</h1><p>Every winter, meltwater carves tunnels under Vatnajökull.</p></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})
test.afterAll(() => server.close())

const top = (page: Page) => page.getByRole('toolbar', { name: '顶栏插件' })
const webRow = (page: Page) => page.getByRole('complementary', { name: '网页' }).getByRole('toolbar', { name: '插件按钮' })
const topIds = (page: Page) => top(page).locator('[data-plugin]').evaluateAll((els) => els.map((e) => e.getAttribute('data-plugin')))
const NOTE = '冰岛自驾计划.md'

function prepare(vault: string) {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'sakura', frame: 'b' } }))
}

async function openWeb(page: Page) {
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = page.getByRole('complementary', { name: '网页' }).getByRole('textbox', { name: '网址' })
  await addr.fill(`http://127.0.0.1:${port}/`)
  await addr.press('Enter')
  await expect(webRow(page).locator('[data-plugin="clip"]')).toBeVisible()
}

async function settingsPlugins(page: Page) {
  await page.keyboard.press('Meta+,')
  await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '插件' }).click()
  return page.getByRole('dialog', { name: '设置', exact: true })
}

test('顶栏右边默认、右键五种放法、拼图图钉、右栏没开网页时说一句、顶栏的翻译翻这篇笔记、设置里换位置和恢复默认、重开还在、插件页卡片', async () => {
  test.setTimeout(180_000)
  const run = await launch({ [NOTE]: '# 冰岛自驾计划\n\n第一天从雷克雅未克出发，沿一号公路往东。\n' }, {}, prepare)
  const { page } = run
  let closed = false
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '冰岛自驾计划')
    await openWeb(page)

    // 默认：顶栏右边只有翻译（两处都放），拼图贴着「隐藏右栏」左边 8
    await expect.poll(() => topIds(page)).toEqual(['translate'])
    const tb = page.locator('.titlebar')
    const puz = (await top(page).getByRole('button', { name: '插件', exact: true }).boundingBox())!
    const hideRight = (await tb.locator('.tb-right .tb-btn').boundingBox())!
    expect(Math.round(hideRight.x - (puz.x + puz.width))).toBe(8)
    // 网页栏那一排照旧（自带的在前），书签管家默认隐藏：网页栏那一排、两处拼图里都没有
    await expect(webRow(page).locator('[data-own]')).toHaveCount(6)
    await expect(webRow(page).locator('[data-own="bookmarks"]')).toHaveCount(0)
    await top(page).getByRole('button', { name: '插件', exact: true }).click()
    const tpop = page.locator('.wact-pop')
    await expect(tpop.getByRole('menuitem', { name: '书签管家' })).toHaveCount(0)
    await expect(tpop.getByRole('button', { name: '取消固定 翻译' })).toHaveAttribute('aria-pressed', 'true')
    await expect(tpop.getByRole('button', { name: '固定 剪藏' })).toHaveAttribute('aria-pressed', 'false')

    // 顶栏拼图里给剪藏点图钉：剪藏进顶栏（网页栏的照旧在）
    await tpop.getByRole('button', { name: '固定 剪藏' }).click()
    // 顶栏右边从右往左排：先固定的那颗挨着拼图
    await expect.poll(() => topIds(page)).toEqual(['translate', 'clip'])
    await expect(webRow(page).locator('[data-own="clip"]')).toHaveCount(1)
    await page.keyboard.press('Escape')

    // 右栏开着：顶栏的剪藏小窗作用在右栏这一页（贴着图标、右边对齐）
    await top(page).locator('[data-plugin="clip"]').click()
    const clipPop = page.locator('.bar-pop[data-plugin-popup="clip"]')
    await expect(clipPop).toBeVisible()
    await expect(clipPop.getByRole('button', { name: /剪藏这一页/ })).toBeVisible()
    const ib = (await top(page).locator('[data-plugin="clip"]').boundingBox())!
    const pb = (await clipPop.boundingBox())!
    expect(Math.abs(pb.x + pb.width - (ib.x + ib.width))).toBeLessThan(1.5)
    expect(Math.abs(pb.y - (ib.y + ib.height + 4))).toBeLessThan(1.5)
    await page.keyboard.press('Escape')
    await expect(clipPop).toHaveCount(0)

    // 右栏收起：点顶栏的剪藏，小窗里写「先打开一个网页」，不画剪藏那块
    await page.getByRole('button', { name: '隐藏右栏' }).click()
    await top(page).locator('[data-plugin="clip"]').click()
    await expect(clipPop).toContainText('先打开一个网页')
    await expect(clipPop.getByRole('button', { name: /剪藏这一页/ })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // 顶栏的翻译：翻中间这篇笔记
    await top(page).locator('[data-plugin="translate"]').click()
    const trPop = page.locator('.bar-pop[data-plugin-popup="translate"]')
    await expect(trPop).toContainText('冰岛自驾计划')
    await expect(trPop).toContainText('中间这一栏')
    await trPop.getByRole('button', { name: '翻译这篇笔记' }).click()
    await expect(trPop).toHaveCount(0)
    await expect(page.locator('.trc-host')).toHaveCount(1)
    await page.keyboard.press('Escape')

    // 右键顶栏的翻译：五种放法，打勾的是两处都放；选「放在网页栏」
    await top(page).locator('[data-plugin="translate"]').click({ button: 'right' })
    const ctx = page.locator('.wact-ctx')
    await expect(ctx.locator('.wact-ctxh')).toContainText('画布笔记自带')
    await expect(ctx.getByRole('menuitemradio')).toHaveText(['放在网页栏', '放在顶栏', '两处都放', '收进拼图', '隐藏'])
    await expect(ctx.getByRole('menuitemradio', { name: '两处都放' })).toHaveAttribute('aria-checked', 'true')
    await ctx.getByRole('menuitemradio', { name: '放在网页栏' }).click()
    await expect.poll(() => topIds(page)).toEqual(['clip'])

    // 设置 › 插件「位置」：翻译那一行是网页栏、剪藏是网页栏和顶栏；恢复默认位置能点
    const set = await settingsPlugins(page)
    await expect(set.getByRole('combobox', { name: '翻译 的位置' })).toHaveValue('web')
    await expect(set.getByRole('combobox', { name: '剪藏 的位置' })).toHaveValue('both')
    const reset = set.locator('[data-row="plPlaceReset"]').getByRole('button', { name: '恢复' })
    await expect(reset).toBeEnabled()
    // 顶栏插件放到窗口最右一列：顶栏那一段没了，最右一列「历史」下面有；下拉里「顶栏」跟着写成「最右一列」
    await set.getByRole('combobox', { name: '顶栏插件' }).selectOption('rail')
    await expect(top(page)).toHaveCount(0)
    const railBar = page.getByRole('toolbar', { name: '最右一列插件' })
    await expect(railBar.locator('[data-plugin]')).toHaveCount(1)
    await expect(set.getByRole('combobox', { name: '剪藏 的位置' }).locator('option:checked')).toHaveText('网页栏和最右一列')
    // 顶栏左边：跟在「+ 新建」后面，在搜索框左边
    await set.getByRole('combobox', { name: '顶栏插件' }).selectOption('top-left')
    await expect(top(page)).toHaveClass(/top-left/)
    const lx = (await top(page).boundingBox())!
    const cmd = (await tb.locator('.cmd').boundingBox())!
    expect(lx.x + lx.width).toBeLessThanOrEqual(cmd.x - 28 + 0.5)
    await page.keyboard.press('Escape')

    // 重开软件：改过的位置、顶栏左边都还在
    await run.close({ keep: true })
    closed = true
    const saved = JSON.parse(readFileSync(join(run.userData, 'settings.json'), 'utf8')) as { appearance: { pluginBar: unknown } }
    expect(saved.appearance.pluginBar).toEqual({ where: 'top-left', place: { clip: 'both', translate: 'web' } })
    rmRoot(dirname(run.vault))
  } finally {
    if (!closed) await run.close()
  }
})

test('重开还在；恢复默认位置；窄窗口：顶栏右边最多 6 颗留够拖窗口的空白，顶栏左边放不下「+ 新建」收成「+」；插件页卡片', async () => {
  test.setTimeout(180_000)
  const all = { clip: 'both', video: 'both', adblock: 'both', weread: 'both', 'course-notes': 'both', bookmarks: 'both' }
  const run = await launch({ [NOTE]: '# 冰岛自驾计划\n' }, {}, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'sakura', frame: 'b', pluginBar: { where: 'top-right', place: all } } }))
  })
  const { page } = run
  try {
    // 7 颗都放顶栏：1440 宽全在
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await expect.poll(async () => (await topIds(page)).length).toBe(7)
    // 960 宽：最多 6 颗，最左一颗离搜索框右边至少 28
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(960, 700))
    await expect.poll(async () => (await topIds(page)).length).toBe(6)
    const cmd = (await page.locator('.titlebar .cmd').boundingBox())!
    const first = (await top(page).locator('[data-plugin]').first().boundingBox())!
    expect(first.x - (cmd.x + cmd.width)).toBeGreaterThanOrEqual(28)
    // 放不下的那颗在拼图里
    await top(page).getByRole('button', { name: '插件', exact: true }).click()
    await expect(page.locator('.wact-pop').getByRole('menuitem')).toHaveCount(7 + 1)
    await page.keyboard.press('Escape')

    // 顶栏左边、960 宽：「+ 新建」收成「+」，只剩拼图
    const set = await settingsPlugins(page)
    await set.getByRole('combobox', { name: '顶栏插件' }).selectOption('top-left')
    await page.keyboard.press('Escape')
    await expect(page.locator('.titlebar')).toHaveClass(/ne-fold/)
    await expect(page.locator('.titlebar .ne-plus > span')).toBeHidden()
    await expect.poll(() => topIds(page)).toEqual([])
    await expect(top(page).getByRole('button', { name: '插件', exact: true })).toBeVisible()
    // 1440 宽「新建」两个字回来，排 3 颗
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await expect(page.locator('.titlebar')).not.toHaveClass(/ne-fold/)
    await expect.poll(async () => (await topIds(page)).length).toBe(3)

    // 恢复默认位置：回到只有翻译在顶栏
    const set2 = await settingsPlugins(page)
    await set2.getByRole('combobox', { name: '顶栏插件' }).selectOption('top-right')
    await set2.locator('[data-row="plPlaceReset"]').getByRole('button', { name: '恢复' }).click()
    await expect.poll(() => topIds(page)).toEqual(['translate'])
    await expect(set2.locator('[data-row="plPlaceReset"]').getByRole('button', { name: '恢复' })).toBeDisabled()
    await page.keyboard.press('Escape')

    // 插件页（⋯ › 插件）：卡片上能力小块，筛「能动画布笔记」时拦广告不在；卡片上的下拉改放法，顶栏跟着变
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await webMore(page, '插件')
    const pg = page.getByRole('dialog', { name: '插件' })
    const own = pg.getByRole('list', { name: '内置插件' })
    await expect(own.getByRole('listitem')).toHaveCount(7)
    await expect(own.getByRole('listitem', { name: '剪藏' }).locator('[data-cap]')).toHaveText(['网页', '画布笔记'])
    await expect(own.getByRole('listitem', { name: '拦广告' }).locator('[data-cap]')).toHaveText(['网页'])
    await pg.getByRole('radio', { name: '能动画布笔记' }).click()
    await expect(own.getByRole('listitem', { name: '拦广告' })).toHaveCount(0)
    await pg.getByRole('radio', { name: '只动网页' }).click()
    await expect(own.getByRole('listitem')).toHaveCount(1)
    await pg.getByRole('radio', { name: '全部' }).click()
    await pg.getByRole('searchbox', { name: '搜索插件' }).fill('视频')
    await expect(own.getByRole('listitem')).toHaveCount(1)
    await own.getByRole('combobox', { name: '视频 的位置' }).selectOption('top')
    await expect.poll(() => topIds(page)).toEqual(['translate', 'video'])
  } finally {
    await run.close()
  }
})

test('别人写的插件（说明页里的字数统计，作用在笔记上）：开发者模式加载以后在顶栏右边，点开是它自己的小窗；插件页「本地加载」一组有它的卡片，能力小块只有画布笔记；右键「收进拼图」后从拼图里打开', async () => {
  test.setTimeout(180_000)
  const root = mkdtempSync(join(tmpdir(), 'cn-ubzwo-'))
  const dir = join(root, 'word-count')
  cpSync(join(__dirname, '../../../docs/plugins/word-count'), dir, { recursive: true })
  const run = await launch({ [NOTE]: '# 冰岛自驾计划\n\n第一天从雷克雅未克出发。\n' }, { CN_PLUGIN_PICK: dir }, prepare)
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '冰岛自驾计划')
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    // 插件页右上角「开发者模式」→「加载已解压的插件」→ 装插件那一张「添加插件」
    await webMore(page, '插件')
    const pg = page.getByRole('dialog', { name: '插件' })
    await pg.getByRole('switch', { name: '开发者模式' }).click()
    await pg.getByRole('button', { name: '加载已解压的插件' }).click()
    await page.getByRole('button', { name: '添加插件' }).click()
    const local = pg.getByRole('list', { name: '本地加载' })
    await expect(local.getByRole('listitem', { name: '字数统计' })).toBeVisible()
    await expect(local.getByRole('listitem', { name: '字数统计' }).locator('[data-cap]')).toHaveText(['画布笔记'])
    await page.keyboard.press('Escape')

    // 作用在笔记上：默认放顶栏，排在翻译旁边
    await expect(top(page).locator('[data-bar-key$="/count"]')).toHaveCount(1)
    const wc = top(page).getByRole('button', { name: '字数统计' })
    await wc.click()
    await expect(page.locator('.pls-pop')).toBeVisible()
    await page.keyboard.press('Escape')
    // 右键「收进拼图」：顶栏没了，拼图里有、没固定；从拼图里打开
    await wc.click({ button: 'right' })
    await page.locator('.wact-ctx').getByRole('menuitemradio', { name: '收进拼图' }).click()
    await expect(top(page).getByRole('button', { name: '字数统计' })).toHaveCount(0)
    await top(page).getByRole('button', { name: '插件', exact: true }).click()
    await expect(page.locator('.wact-pop').getByRole('button', { name: '固定 字数统计' })).toHaveAttribute('aria-pressed', 'false')
    await page.locator('.wact-pop').getByRole('menuitem', { name: '字数统计' }).click()
    await expect(page.locator('.pls-pop')).toBeVisible()
  } finally {
    await run.close()
    rmRoot(root)
  }
})
