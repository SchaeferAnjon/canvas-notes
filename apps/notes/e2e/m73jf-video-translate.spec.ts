// 「翻译」插件（task-m73jf 合成「视频和翻译」时写的，task-0cdg7 拆回「翻译」一颗；视频那几条挪去 0cdg7-video-plugin.spec.ts）：真用鼠标和键盘走一遍。
// - 文章页：点图标开小窗，大按钮翻译网页 ⌥A / 显示原文（task-0cdg7 照 Fable 设计，点了小窗不收），总是翻译这个网站（重新载入自己翻），网页里按 ⌥A，阅读视图。
// - 视频页：小窗里翻译对象写「网页和字幕」，同一颗大按钮开关，开了网页里出译文。
// - 设置整页每页打开一次、改一项；笔记那页关了右键菜单的「翻译」，文档右键没有「翻译这段」；重开软件设置还在。
// 视频站、文章站都是本机假的（e2e/fixtures/fake-video.ts 当成 YouTube），AI 是假的（CN_AI_FAKE，译文是「译文：原文」）。
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import electronPath from 'electron'
import { rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, openNote, pane, rail, type Running } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { pressInWeb } from './keys-checks'
import { armMenus, menuLabels, openedMenu } from './menu'

let video: Server
let vbase: string
let site: Server
let abase: string
test.beforeAll(async () => {
  ;({ server: video, base: vbase } = await startFakeVideoSite())
  site = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><title>Backpropagation, one step at a time</title>
      <body style="font:16px/1.6 Georgia,serif;padding:22px 26px;max-width:720px">
      <h1>Backpropagation, one step at a time</h1>
      <p>Backpropagation is nothing more than the chain rule applied over and over, from the loss back to every weight.</p>
      <p>Each node stores two things on the forward pass: its output and the local derivative of that output.</p>
      <p>That is why training is roughly twice the cost of inference: one sweep forward, one sweep back.</p></body></html>`)
  })
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
  // 文章站用 localhost（视频站是 127.0.0.1）：「总是翻译」「自动显示」按网站记，两个网站分开
  abase = `http://localhost:${(site.address() as { port: number }).port}`
})
test.afterAll(() => {
  video.close()
  site.close()
})

const NOTE = '看视频的笔记.md'
const VURL = () => `${vbase}/watch?v=${FAKE_VIDEO_ID}`
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const icon = (page: Page) => web(page).locator('[data-plugin="translate"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '翻译', exact: true })
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>
const env = (extra: Record<string, string> = {}) => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: vbase, CN_E2E_VIDEO_TOOLS: 'hidden', ...extra })

type TSet = { target: string; display: string; style: string; clipWithTranslation: boolean; sites: string[]; scope: Record<string, boolean> }
const tset = (page: Page) =>
  page.evaluate(async () => (await (window as unknown as { cnPlugins: { list(): Promise<{ id: string; settings: unknown }[]> } }).cnPlugins.list()).find((p) => p.id === 'translate')!.settings) as Promise<TSet>

async function go(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${url}`)
}

/**
 * 点网页栏上「翻译」那一颗：中间开着笔记、右栏默认 380 宽时地址栏那一排放不下，我们的图标收进拼图（网页栏那条线的排法），
 * 这时从拼图里点（同一个 runOwnAction）。不拉宽右栏：测试模式里拉宽以后网页翻译的 IntersectionObserver 不再报（见交回）
 */
async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) return icon(page).click()
  await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '翻译', exact: true }).click()
}

/** 视频页认出来了（主进程推来了这个网页的视频状态） */
async function videoReady(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const wc = (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId()
          return !!(await (window as unknown as { cnVideo: { state(id: number): Promise<unknown> } }).cnVideo.state(wc))
        }),
      { timeout: 20_000 },
    )
    .toBe(true)
}

/** 关掉再用同一个库、同一个设置目录开（看重开软件后还记得） */
async function reopen(run: Running): Promise<{ page: Page; run: Running; close(): Promise<void> }> {
  await run.close({ keep: true })
  const root = dirname(run.vault)
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [process.env.CN_E2E_MAIN ?? join(__dirname, '../out/main/index.js')],
    env: { ...process.env, CN_VAULT: run.vault, CN_USER_DATA: run.userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: run.trash, CN_ICLOUD_CONTAINER: join(root, 'icloud'), ...env() },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
  const again: Running = { ...run, app, page, close: async () => undefined }
  return {
    page,
    run: again,
    async close() {
      await app.close()
      rmSync(root, { recursive: true, force: true, maxRetries: 10 })
    },
  }
}

test('视频页：小窗里大按钮「翻译网页 / 显示原文」，开了网页里出译文、关了拿走；翻译成、对照、样式、剪藏带译文；重开软件还在', async () => {
  test.setTimeout(180_000)
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\n一句。\n' }, env())
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    const { page } = run
    await go(page, VURL())
    await videoReady(page)
    await clickIcon(page)
    const p = pop(page)
    await expect(p).toBeVisible()
    const tg = p
    await expect(p.getByRole('group', { name: '翻译对象' })).toContainText('网页和字幕')
    await tg.getByRole('button', { name: /^翻译网页/ }).click()
    await expect(tg.getByRole('button', { name: /^显示原文/ })).toBeVisible({ timeout: 15_000 })
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 20_000 }).toBeGreaterThan(0)
    await tg.getByRole('button', { name: /^显示原文/ }).click()
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 10_000 }).toBe(0)
    await tg.getByRole('combobox', { name: '翻译成' }).selectOption('ja')
    await expect.poll(async () => (await tset(page)).target).toBe('ja')
    await tg.getByRole('combobox', { name: '翻译成' }).selectOption('zh-CN')
    await tg.getByRole('radiogroup', { name: '显示方式' }).getByRole('radio', { name: '只看译文' }).click()
    await expect.poll(async () => (await tset(page)).display).toBe('only')
    await expect(tg.getByRole('button', { name: /^译文样式/ })).toBeDisabled()
    await tg.getByRole('radiogroup', { name: '显示方式' }).getByRole('radio', { name: '对照' }).click()
    await tg.getByRole('button', { name: /^译文样式/ }).click()
    await tg.getByRole('radiogroup', { name: '译文样式' }).getByRole('radio', { name: '下划线' }).click()
    await expect.poll(async () => (await tset(page)).style).toBe('underline')
    await tg.getByRole('switch', { name: '剪藏时带上译文' }).click()
    await expect.poll(async () => (await tset(page)).clipWithTranslation).toBe(true)
    // 底下：左边「设置」，右边用哪家翻
    await expect(p.locator('.ps-ft .r')).not.toBeEmpty()
    await page.keyboard.press('Escape')
    again = await reopen(run)
    expect(await tset(again.page)).toMatchObject({ style: 'underline', clipWithTranslation: true })
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})

test('文章页：点图标开小窗；翻译网页 / 显示原文；总是翻译这个网站（重新载入自己翻）；网页里按 ⌥A；阅读视图', async () => {
  test.setTimeout(180_000)
  const run = await launch({ 'a.md': '# a\n' }, env())
  const errors: string[] = []
  run.page.on('pageerror', (e) => errors.push(String(e)))
  try {
    const { page } = run
    const url = `${abase}/backprop`
    await go(page, url)
    await expect(icon(page)).toBeVisible()
    await expect(strip(page)).toHaveCount(0)
    // 点图标：小窗开在图标下面
    await clickIcon(page)
    const p = pop(page)
    await expect(p).toBeVisible()
    const tg = p
    // 原文是网页报上来的语言
    await expect(tg.locator('.vtp-lang .src')).toHaveText('English')
    // 大按钮「翻译网页 ⌥A」：小窗不收（右上写进度），网页里出译文，图标亮着；Esc 收起小窗
    const big = tg.getByRole('button', { name: /^翻译网页/ })
    await expect(big).toContainText('⌥A')
    await big.click()
    await expect(tg.getByRole('button', { name: /^显示原文/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(p).toHaveCount(0)
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 20_000 }).toBe(4)
    await expect(icon(page)).toHaveClass(/\blit\b/)
    await expect.poll(() => guest<string>(page, `document.querySelector('cn-tr')?.textContent ?? ''`)).toContain('译文：')
    // 再开小窗：大按钮是「显示原文」，点了译文都拿走
    await clickIcon(page)
    await tg.getByRole('button', { name: /^显示原文/ }).click()
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 10_000 }).toBe(0)
    await expect(icon(page)).not.toHaveClass(/\blit\b/)

    // 总是翻译这个网站（点了「显示原文」小窗还开着）：打开开关，重新载入这一页，不按什么就翻好
    await expect(p).toBeVisible()
    const always = tg.getByRole('switch', { name: '总是翻译 localhost' })
    await expect(always).toHaveAttribute('aria-checked', 'false')
    await always.click()
    await expect.poll(async () => (await tset(page)).sites).toEqual(['localhost'])
    await page.keyboard.press('Escape')
    await web(page).getByRole('button', { name: '重新载入' }).click()
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 20_000 }).toBe(4)
    // 网页里按 ⌥A：显示原文；再按又翻（⌥A 归画布笔记）
    await pressInWeb(run, '⌥A')
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 10_000 }).toBe(0)
    await pressInWeb(run, '⌥A')
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 20_000 }).toBe(4)
    await pressInWeb(run, '⌥A')
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 10_000 }).toBe(0)
    // 关掉总是翻译
    await clickIcon(page)
    await always.click()
    await expect.poll(async () => (await tset(page)).sites).toEqual([])

    // 阅读视图：小窗收起，中间开一个阅读视图的标签
    await tg.getByRole('button', { name: /^阅读视图/ }).click()
    await expect(p).toHaveCount(0)
    await expect(page.locator('main.center')).toContainText('Backpropagation', { timeout: 15_000 })

    // 小窗底下「设置」开设置整页（第一页「常规」）
    await clickIcon(page)
    await p.getByRole('button', { name: '翻译 设置' }).click()
    const set = page.getByRole('dialog', { name: '翻译', exact: true })
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('常规')
    await page.keyboard.press('Escape')
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})

test('设置整页：每页打开、改一项；笔记那页关了右键菜单的「翻译」，文档右键没有翻译；重开软件还在', async () => {
  test.setTimeout(240_000)
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\nThe eigenvector keeps its direction.\n' }, env())
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    const { page } = run
    await openNote(page, '看视频的笔记')
    await go(page, `${abase}/backprop`)
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '翻译 设置' }).click()
    const set = page.getByRole('dialog', { name: '翻译', exact: true })
    const nav = set.getByRole('navigation')
    const head = set.getByTestId('settings-head').locator('h2')
    await expect(nav.locator('.si')).toContainText(['常规', '显示', '网页', '笔记', 'PDF', '选中的文字', '翻译服务', '缓存', '权限', '关于'])
    const goPage = async (name: string) => {
      await nav.getByRole('button', { name, exact: true }).click()
      await expect(head).toHaveText(name)
    }

    // 常规：翻译成日本語；网页：总是翻译的网站添加一个；缓存：写着几段
    await goPage('常规')
    await set.getByRole('combobox', { name: '翻译成' }).selectOption('ja')
    await expect.poll(async () => (await tset(page)).target).toBe('ja')
    await goPage('网页')
    await set.locator('[data-row="trSites"]').getByRole('button', { name: '编辑…' }).click()
    await set.getByRole('textbox', { name: '总是翻译的网站：添加网站' }).fill('docs.example')
    await set.getByRole('textbox', { name: '总是翻译的网站：添加网站' }).press('Enter')
    await expect.poll(async () => (await tset(page)).sites).toEqual(['docs.example'])
    await goPage('缓存')
    await expect(set.locator('[data-row="trCache"]')).toContainText('已缓存')

    // 笔记：关掉右键菜单的「翻译」，文档右键就没有「翻译这段」
    await goPage('笔记')
    await set.getByRole('switch', { name: '右键菜单显示「翻译」' }).click()
    await expect.poll(async () => (await tset(page)).scope.note).toBe(false)

    // 翻译服务：自动切换
    await goPage('翻译服务')
    await set.getByRole('radiogroup', { name: '选择方式' }).getByRole('radio', { name: '自动切换' }).click()
    await expect.poll(async () => ((await tset(page)) as unknown as { engineMode: string }).engineMode).toBe('auto')
    await page.keyboard.press('Escape')
    await expect(set).toHaveCount(0)

    // 笔记那页关了：文档里选一段右键，没有「翻译这段」
    const line = pane(page).locator('.cm-line', { hasText: 'eigenvector' })
    await line.click({ clickCount: 3 })
    await armMenus(run)
    await line.click({ button: 'right' })
    await expect.poll(async () => menuLabels(await openedMenu(run))).toContain('问 AI 这段')
    expect(menuLabels(await openedMenu(run))).not.toContain('翻译这段')
    await page.keyboard.press('Escape')

    // 重开软件：设置都还在
    again = await reopen(run)
    expect(await tset(again.page)).toMatchObject({ target: 'ja', sites: ['docs.example'] })
    expect((await tset(again.page)).scope.note).toBe(false)
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})
