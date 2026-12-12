/**
 * 「翻译」插件（task-0cdg7，照 Fable 那份翻译设计做全）真点一遍，测试模式窗口不上屏，编的网站 glacier.example（本机，不上网），假翻译（CN_AI_FAKE）：
 * 1. 小窗：翻译对象那一格、翻译成、对照 / 只看译文、大按钮（翻译网页 → 右上进度 → 已翻译 · N 段、显示原文）、译文样式七格、剪藏时带上译文、
 *    总是翻译这个网站（重新载入自己就翻）、阅读视图（开成中间栏标签）、底下「设置」；网页占满时同一颗、同一个小窗。
 * 2. ⌥A：网页里按、界面里按都开关这一页。鼠标悬停翻译：设成 ⇧ 后指着一段单按 ⇧ 只翻这一段，再按收起；按着 ⇧ 又按别的键不算。
 * 3. 设置整页十页：每页打开、改一项都生效（翻译网页关了以后小窗大按钮点不了、⌥A 只说一句）；重开软件设置还在。
 */
import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running } from './app'
import { guest } from './clip-web'
import { PARAS, startGlacierSite, TITLE } from './fixtures/glacier-site'

let site: Server
test.beforeAll(async () => {
  const s = await startGlacierSite()
  site = s.server
  const dir = mkdtempSync(join(tmpdir(), 'cn-tr-'))
  const wrap = join(dir, 'wrap.cjs')
  writeFileSync(wrap, `const { app } = require('electron')\napp.commandLine.appendSwitch('host-resolver-rules', 'MAP *.example 127.0.0.1:${s.port}')\nrequire(${JSON.stringify(join(__dirname, '../out/main/index.js'))})\n`)
  process.env.CN_E2E_ARGS = wrap
})
test.afterAll(() => site.close())

const URL = 'http://glacier.example/ice-caves'
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const icon = (page: Page) => web(page).locator('.wactions [data-plugin="translate"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '翻译', exact: true })
const setPage = (page: Page) => page.getByRole('dialog', { name: '翻译', exact: true }).filter({ has: page.getByTestId('settings-head') })
const trOf = (page: Page, id: string) => guest<string | null>(page, `document.getElementById('${id}')?.querySelector('cn-tr')?.textContent ?? null`)
const trCount = (page: Page) => guest<number>(page, `document.querySelectorAll('cn-tr').length`)
const fake = (t: string) => ('译文：' + t.slice(0, 40)).trim()
/** 插件设置（存在设置目录的 plugins/state.json）；测试自己给了设置目录（CN_USER_DATA）时传那个目录 */
const saved = (run: Running | string): Record<string, unknown> => {
  const f = join(typeof run === 'string' ? run : run.userData, 'plugins/state.json')
  return existsSync(f) ? ((JSON.parse(readFileSync(f, 'utf8')) as { settings: { translate?: Record<string, unknown> } }).settings.translate ?? {}) : {}
}

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 15_000 }).toBe(`complete|${u}`)
}
async function openPop(page: Page) {
  if (!(await pop(page).count())) await icon(page).click()
  await expect(pop(page)).toBeVisible()
}
/** 网页里（焦点在网页上）按一个键：网页预加载自己接 */
async function pressInPage(run: Running, key: string, modifiers: ('alt' | 'shift')[] = []) {
  await run.page.evaluate(() => (document.querySelector('.right.web webview.on') as HTMLElement).focus())
  await run.app.evaluate(async ({ webContents }, a) => {
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().includes('glacier.example'))!
    wc.sendInputEvent({ type: 'keyDown', keyCode: a.key, modifiers: a.modifiers })
    wc.sendInputEvent({ type: 'keyUp', keyCode: a.key, modifiers: a.modifiers })
  }, { key, modifiers })
}
/** 鼠标移到网页里某一段上（真的鼠标，网页收到 mousemove） */
async function hoverPara(page: Page, id: string) {
  const w = (await web(page).locator('webview.on').boundingBox())!
  const r = await guest<{ x: number; y: number }>(page, `(() => { document.getElementById('${id}').scrollIntoView({ block: 'center' }); const b = document.getElementById('${id}').getBoundingClientRect(); return { x: b.left + 20, y: b.top + 8 } })()`)
  await page.mouse.move(w.x + r.x, w.y + r.y, { steps: 4 })
}

test('翻译小窗：翻译对象、翻译成、对照 / 只看译文、翻译网页（右上进度、已翻译 · N 段）、显示原文、译文样式七格、剪藏带译文、总是翻译这个网站、阅读视图、设置；网页占满时同一个小窗', async () => {
  test.setTimeout(180_000)
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '1500' })
  const { page } = run
  try {
    await go(page, URL)
    await openPop(page)
    // 头上「翻译」，翻译对象那一格：网页、这一页的名字、网站
    const target = pop(page).getByRole('group', { name: '翻译对象' })
    await expect(target).toContainText('网页')
    await expect(target).toContainText(TITLE)
    await expect(target).toContainText('glacier.example')
    await expect(pop(page).locator('.vtp-lang .src')).toHaveText('English')
    // 翻译成日本語：记进设置
    await pop(page).getByRole('combobox', { name: '翻译成' }).selectOption('ja')
    await expect.poll(() => saved(run).target).toBe('ja')
    await pop(page).getByRole('combobox', { name: '翻译成' }).selectOption('zh-CN')
    // 翻译网页（⌥A）：小窗不收，右上「正在翻译 0 / N」，翻完「已翻译 · N 段」（绿点），按钮变「显示原文」，图标下一道短线
    const big = pop(page).getByRole('button', { name: /^翻译网页/ })
    await expect(big).toContainText('⌥A')
    await big.click()
    await expect(pop(page)).toBeVisible()
    await expect(pop(page).locator('.ps-st')).toHaveText(/^正在翻译 \d+ \/ \d+$/)
    await expect(target.getByLabel('已开启翻译')).toBeVisible()
    await expect.poll(() => trOf(page, 'p0'), { timeout: 15_000 }).toBe(fake(PARAS[0]!))
    await expect(pop(page).locator('.ps-st')).toHaveText(/^已翻译 · \d+ 段$/, { timeout: 15_000 })
    await expect(pop(page).locator('.ps-st .ps-dot.ok')).toBeVisible()
    await expect(pop(page).getByRole('button', { name: /^显示原文/ })).toBeVisible()
    await expect(icon(page)).toHaveClass(/\blit\b/)
    // 只看译文 / 对照
    await pop(page).getByRole('radiogroup', { name: '显示方式' }).getByRole('radio', { name: '只看译文' }).click()
    await expect.poll(() => guest(page, `getComputedStyle(document.querySelector('#p0 cn-orig')).display`)).toBe('none')
    await pop(page).getByRole('radiogroup', { name: '显示方式' }).getByRole('radio', { name: '对照' }).click()
    await expect.poll(() => guest(page, `document.querySelectorAll('cn-orig').length`)).toBe(0)
    // 译文样式：点开七格，点「荧光笔」，网页上马上换；行右边写着现在的
    await pop(page).getByRole('button', { name: /^译文样式/ }).click()
    await pop(page).getByRole('radiogroup', { name: '译文样式' }).getByRole('radio', { name: '荧光笔' }).click()
    await expect.poll(() => guest(page, `document.querySelector('#p0 cn-tr').getAttribute('data-s')`)).toBe('marker')
    await expect(pop(page).getByRole('button', { name: /^译文样式/ })).toContainText('荧光笔')
    await pop(page).getByRole('radiogroup', { name: '译文样式' }).getByRole('radio', { name: '淡色' }).click()
    await pop(page).getByRole('button', { name: /^译文样式/ }).click()
    await expect(pop(page).getByRole('radiogroup', { name: '译文样式' })).toHaveCount(0)
    // 剪藏时带上译文
    const clip = pop(page).getByRole('switch', { name: '剪藏时带上译文' })
    await clip.click()
    await expect(clip).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => saved(run).clipWithTranslation).toBe(true)
    // 显示原文：译文全拿掉，按钮回到「翻译网页」
    await pop(page).getByRole('button', { name: /^显示原文/ }).click()
    await expect.poll(() => trCount(page)).toBe(0)
    await expect(pop(page).getByRole('button', { name: /^翻译网页/ })).toBeVisible()
    await expect(pop(page).locator('.ps-st')).toHaveCount(0)
    // 总是翻译 glacier.example：打开、重新载入后自己就翻
    const always = pop(page).getByRole('switch', { name: '总是翻译 glacier.example' })
    await always.click()
    await expect.poll(() => saved(run).sites).toEqual(['glacier.example'])
    await page.keyboard.press('Escape')
    await expect(pop(page)).toHaveCount(0)
    await web(page).getByRole('button', { name: '重新载入' }).click()
    await expect.poll(() => trOf(page, 'p1'), { timeout: 15_000 }).toBe(fake(PARAS[1]!))
    await openPop(page)
    await pop(page).getByRole('switch', { name: '总是翻译 glacier.example' }).click()
    await expect.poll(() => saved(run).sites).toEqual([])
    // 底下右边写着用哪家翻译服务
    await expect(pop(page).locator('.ps-ft .r')).toContainText('Claude Code')

    // 网页占满：同一颗、同一个小窗
    await page.keyboard.press('Escape')
    await web(page).getByRole('button', { name: '更多' }).click()
    await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^网页占满/ }).click()
    await page.waitForTimeout(600)
    await openPop(page)
    await expect(pop(page).getByRole('button', { name: /^显示原文/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await web(page).getByRole('button', { name: '更多' }).click()
    await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^(网页占满|退出网页占满|还原)/ }).click()
    await page.waitForTimeout(600)

    // 阅读视图：开成中间栏标签，小窗收起
    await openPop(page)
    await pop(page).getByRole('button', { name: /^阅读视图/ }).click()
    await expect(pop(page)).toHaveCount(0)
    await expect(page.locator('main.center .tab.on')).toContainText('阅读视图')

    // 底下「设置」：开翻译的设置整页，第一页「常规」
    await openPop(page)
    await pop(page).getByRole('button', { name: '翻译 设置' }).click()
    await expect(setPage(page).getByTestId('settings-head').locator('h2')).toHaveText('常规')
  } finally {
    await run.close()
  }
})

test('⌥A 在网页里、界面里都开关这一页；鼠标悬停翻译：指着一段单按 ⇧ 只翻这一段，再按收起，按着 ⇧ 打字不算，焦点在界面里也行；翻译网页关了以后大按钮点不了、⌥A 只说一句', async () => {
  test.setTimeout(180_000)
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50' })
  const { page } = run
  try {
    await go(page, URL)
    // 网页里按 ⌥A：翻；再按：显示原文
    await pressInPage(run, 'A', ['alt'])
    await expect.poll(() => trOf(page, 'p0'), { timeout: 15_000 }).toBe(fake(PARAS[0]!))
    await pressInPage(run, 'A', ['alt'])
    await expect.poll(() => trCount(page)).toBe(0)
    // 界面里（焦点在软件界面）按 ⌥A：同样开关
    await page.locator('.pane:not([hidden])').first().click({ position: { x: 200, y: 300 } }).catch(() => undefined)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Alt+KeyA')
    await expect.poll(() => trOf(page, 'p0'), { timeout: 15_000 }).toBe(fake(PARAS[0]!))
    await page.keyboard.press('Alt+KeyA')
    await expect.poll(() => trCount(page)).toBe(0)

    // 鼠标悬停翻译：设成 ⇧
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { hover: 'shift' }))
    await hoverPara(page, 'p2')
    await page.evaluate(() => (document.querySelector('.right.web webview.on') as HTMLElement).focus())
    await page.keyboard.press('Shift')
    await expect.poll(() => trOf(page, 'p2'), { timeout: 15_000 }).toBe(fake(PARAS[2]!))
    // 只翻了这一段
    expect(await trCount(page)).toBe(1)
    // 整页没开：图标不亮
    await expect(icon(page)).not.toHaveClass(/\blit\b/)
    // 指着别的一段：按着 ⇧ 又按了别的键，不翻
    await hoverPara(page, 'p3')
    await page.keyboard.press('Shift+KeyX')
    await page.waitForTimeout(500)
    expect(await trOf(page, 'p3')).toBeNull()
    // 再指着翻过的那段按一下：收起
    await hoverPara(page, 'p2')
    await page.keyboard.press('Shift')
    await expect.poll(() => trCount(page)).toBe(0)
    // 焦点在软件界面（比如在笔记里打字）时：鼠标指着网页里一段，单按 ⇧ 也翻那一段（界面转给网页）
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.evaluate(() => document.body.focus())
    await hoverPara(page, 'p1')
    await page.keyboard.press('Shift')
    await expect.poll(() => trOf(page, 'p1'), { timeout: 15_000 }).toBe(fake(PARAS[1]!))
    await page.keyboard.press('Shift')
    await expect.poll(() => trCount(page)).toBe(0)
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { hover: 'off' }))
    await hoverPara(page, 'p2')
    await page.keyboard.press('Shift')
    await page.waitForTimeout(500)
    expect(await trCount(page)).toBe(0)

    // 翻译网页关了：大按钮点不了，下面写「网页翻译已关闭」；界面里按 ⌥A 只说一句
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { scope: { web: false, note: true, pdf: true, ai: true, sel: true } }))
    await openPop(page)
    await expect(pop(page).getByRole('button', { name: /^翻译网页/ })).toBeDisabled()
    await expect(pop(page)).toContainText('网页翻译已关闭')
    await page.keyboard.press('Escape')
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Alt+KeyA')
    await expect(page.locator('.toast-cn')).toContainText('网页翻译已关闭')
    expect(await trCount(page)).toBe(0)
  } finally {
    await run.close()
  }
})

test('翻译设置整页十页：每页打开、改一项都生效；「整份对照」跳到 设置 › 软件家族；重开软件设置还在', async () => {
  test.setTimeout(240_000)
  const dir = mkdtempSync(join(tmpdir(), 'cn-tr-ud-'))
  const userData = join(dir, 'user-data')
  let run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_USER_DATA: userData })
  let page = run.page
  try {
    await go(page, URL)
    // 先翻一次，缓存里有东西
    await openPop(page)
    await pop(page).getByRole('button', { name: /^翻译网页/ }).click()
    await expect.poll(() => trOf(page, 'p0'), { timeout: 15_000 }).toBe(fake(PARAS[0]!))
    await pop(page).getByRole('button', { name: '翻译 设置' }).click()
    const set = setPage(page)
    const nav = set.getByRole('navigation')
    const head = set.getByTestId('settings-head').locator('h2')
    const pages = ['常规', '显示', '网页', '笔记', 'PDF', '选中的文字', '翻译服务', '缓存', '权限', '关于']
    // 左上角「翻译」那一颗（回到设置 › 插件）之后是十页
    for (const n of pages) await expect(nav.getByRole('button', { name: n, exact: true })).toBeVisible()
    const toast = page.getByTestId('settings-toast')

    // 常规：翻译成、快捷键、鼠标悬停翻译
    await expect(head).toHaveText('常规')
    await set.getByRole('combobox', { name: '翻译成' }).selectOption('ja')
    await expect(toast).toContainText('已保存 · 翻译成日本語')
    await expect.poll(() => saved(userData).target).toBe('ja')
    await expect(set.locator('[data-row="vt-k-cmd-translate"]')).toContainText('⌥A')
    await set.getByRole('combobox', { name: '鼠标悬停翻译' }).selectOption('ctrl')
    await expect.poll(() => saved(userData).hover).toBe('ctrl')
    // 显示：只看译文那张卡、译文样式「左竖线」
    await nav.getByRole('button', { name: '显示', exact: true }).click()
    await expect(head).toHaveText('显示')
    await set.getByRole('radiogroup', { name: '显示方式' }).getByRole('radio', { name: /^只看译文/ }).click()
    await expect.poll(() => saved(userData).display).toBe('only')
    await set.getByRole('radiogroup', { name: '译文样式' }).getByRole('radio', { name: '左竖线' }).click()
    await expect.poll(() => saved(userData).style).toBe('bar')
    // 「撤销」：样式回到淡色
    await toast.getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => saved(userData).style).toBe('plain')
    await set.getByRole('radiogroup', { name: '译文样式' }).getByRole('radio', { name: '左竖线' }).click()
    // 网页：总是翻译的网站添加一个、剪藏带译文
    await nav.getByRole('button', { name: '网页', exact: true }).click()
    await set.locator('[data-row="trSites"]').getByRole('button', { name: '编辑…' }).click()
    await set.getByRole('textbox', { name: '总是翻译的网站：添加网站' }).fill('vedur.example')
    await set.getByRole('button', { name: '添加', exact: true }).click()
    await expect.poll(() => saved(userData).sites).toEqual(['vedur.example'])
    await set.getByRole('switch', { name: '剪藏时带上译文' }).click()
    await expect.poll(() => saved(userData).clipWithTranslation).toBe(true)
    await expect(set.getByRole('switch', { name: '翻译网页' })).toHaveAttribute('aria-checked', 'true')
    // 笔记、PDF、选中的文字：各一个开关
    await nav.getByRole('button', { name: '笔记', exact: true }).click()
    await set.getByRole('switch', { name: '右键菜单显示「翻译」' }).click()
    await expect.poll(() => (saved(userData).scope as Record<string, boolean>).note).toBe(false)
    await nav.getByRole('button', { name: 'PDF', exact: true }).click()
    await set.getByRole('switch', { name: '选中工具栏显示「翻译」' }).click()
    await expect.poll(() => (saved(userData).scope as Record<string, boolean>).pdf).toBe(false)
    await nav.getByRole('button', { name: '选中的文字', exact: true }).click()
    await set.getByRole('switch', { name: '选中工具栏显示「翻译」' }).click()
    await expect.poll(() => (saved(userData).scope as Record<string, boolean>).sel).toBe(false)
    // 翻译服务：换成自动切换
    await nav.getByRole('button', { name: '翻译服务', exact: true }).click()
    await set.getByRole('radiogroup', { name: '选择方式' }).getByRole('radio', { name: '自动切换' }).click()
    await expect.poll(() => saved(userData).engineMode).toBe('auto')
    await expect(set.getByRole('list', { name: '翻译服务' }).getByRole('listitem')).toHaveCount(6)
    // 缓存：清空
    await nav.getByRole('button', { name: '缓存', exact: true }).click()
    await expect(set.locator('[data-row="trCache"]')).toContainText(/已缓存 [1-9]\d* 段/)
    await set.getByRole('button', { name: '清空' }).click()
    await expect(set.locator('[data-row="trCache"]')).toContainText('已缓存 0 段')
    // 权限：四条，只看
    await nav.getByRole('button', { name: '权限', exact: true }).click()
    await expect(set.locator('[data-row^="translatePerm-"]')).toHaveCount(4)
    await expect(set).toContainText('把要翻译的文字发给选定的翻译服务')
    // 关于：版本
    await nav.getByRole('button', { name: '关于', exact: true }).click()
    await expect(set.locator('[data-row="trVer"]')).toContainText('画布笔记自带')
    // 搜设置：「缓存」
    await set.getByRole('textbox', { name: '搜设置' }).fill('缓存')
    await expect(nav.getByRole('button', { name: '缓存', exact: true })).toBeVisible()
    await expect(nav.getByRole('button', { name: '常规', exact: true })).toHaveCount(0)
    await set.getByRole('textbox', { name: '搜设置' }).fill('')
    // PDF：「整份对照」跳到 设置 › 软件家族的 ParaRead
    await nav.getByRole('button', { name: 'PDF', exact: true }).click()
    await set.getByRole('button', { name: '软件家族' }).click()
    await expect(page.locator('[data-row="fam-pararead"]')).toBeVisible()

    // 重开软件：改的都在
    const before = saved(userData)
    await run.close({ keep: true })
    run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_USER_DATA: userData })
    page = run.page
    expect(saved(userData)).toMatchObject({ target: 'ja', hover: 'ctrl', display: 'only', style: 'bar', sites: ['vedur.example'], clipWithTranslation: true, engineMode: 'auto' })
    expect(saved(userData)).toEqual(before)
    await go(page, URL)
    await openPop(page)
    await expect(pop(page).getByRole('combobox', { name: '翻译成' })).toHaveValue('ja')
    await expect(pop(page).getByRole('radiogroup', { name: '显示方式' }).getByRole('radio', { name: '只看译文' })).toHaveAttribute('aria-checked', 'true')
    // 关于 › 重置：翻译成、显示、样式、网站、悬停、范围回到默认；翻译服务不变
    await pop(page).getByRole('button', { name: '翻译 设置' }).click()
    await setPage(page).getByRole('navigation').getByRole('button', { name: '关于', exact: true }).click()
    await setPage(page).getByRole('button', { name: '重置' }).click()
    await expect.poll(() => saved(userData)).toMatchObject({ target: 'zh-CN', display: 'below', style: 'plain', sites: [], hover: 'off', clipWithTranslation: false, engineMode: 'auto' })
  } finally {
    await run.close()
  }
})
