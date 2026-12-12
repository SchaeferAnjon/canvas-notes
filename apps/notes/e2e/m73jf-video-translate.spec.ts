// 「视频和翻译」插件（task-m73jf，设计页「网页栏自己的插件」#v-show #v-pop #v-set）：真用鼠标和键盘走一遍。
// - 视频页：打开时没有视频工具那一条；点网页栏的图标出那一条（不弹小窗）、再点收起；那一条右端 × 收起、「⋯」开小窗；
//   ⌥V（焦点在界面里、在网页里）开关；工具收着时按 ⌥S 记下并把工具调出来，设置改成「只记下」后只记下；
//   同一个网站下次照上次（关掉软件再开，这个网站的视频工具还开着）。
// - 小窗（视频页）：大按钮显示 / 隐藏、在这个网站上自动显示、字幕四段、翻译这一页开关、翻成、对照、样式、剪藏带译文。
// - 文章页：点图标开小窗，大按钮翻译这一页 ⌥A / 恢复原文，总是翻译这个网站（重新载入自己翻），网页里按 ⌥A。
// - 设置整页九页每页打开一次、改一项；范围里关了「笔记」文档右键没有「翻译这段」；重开软件设置还在。
// 视频站、文章站都是本机假的（e2e/fixtures/fake-video.ts 当成 YouTube），AI 是假的（CN_AI_FAKE，译文是「译文：原文」）。
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import electronPath from 'electron'
import { readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, openNote, pane, rail, type Running } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { pressInWeb } from './keys-checks'
import { armMenus, menuLabels, openedMenu } from './menu'
import { pairWith } from './pair-web'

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
const pop = (page: Page) => web(page).getByRole('dialog', { name: '视频和翻译', exact: true })
const toast = (page: Page) => page.locator('.vtoast')
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>
const env = (extra: Record<string, string> = {}) => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: vbase, CN_E2E_VIDEO_TOOLS: 'hidden', ...extra })

type VSet = { tools: string; toolSites: string[]; hiddenKeys: string; mode: string; place: string; autoSubs: boolean; autoStt: boolean; withTranslation: boolean; marks: string; order: string; srcLang: string; keysOn: string }
const vset = (page: Page) => page.evaluate(() => (window as unknown as { cnVideo: { settings(): Promise<unknown> } }).cnVideo.settings()) as Promise<VSet>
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
 * 点网页栏上「视频和翻译」那一颗：中间开着笔记、右栏默认 380 宽时地址栏那一排放不下，我们的图标收进拼图（网页栏那条线的排法），
 * 这时从拼图里点（同一个 runOwnAction）。不拉宽右栏：测试模式里拉宽以后网页翻译的 IntersectionObserver 不再报（见交回）
 */
async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) return icon(page).click()
  await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '视频和翻译' }).click()
}

/** 视频页认出来了（主进程推来了这个网页的视频状态）：再点图标是开关工具，不是开小窗 */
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

test('视频页：默认没有视频工具；点图标、×、⌥V 开关；收着时 ⌥S 记下并显示；「⋯」开小窗；同一个网站重开软件还开着', async () => {
  test.setTimeout(240_000)
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\n我先写的一句。\n' }, env())
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  const errors: string[] = []
  run.page.on('pageerror', (e) => errors.push(String(e)))
  try {
    const { page } = run
    await pairWith(run, NOTE, VURL())
    await openNote(page, '看视频的笔记')
    await go(page, VURL())
    await videoReady(page)

    // 打开视频网页：只有一颗「视频和翻译」，地址栏下面什么都没有
    await expect(icon(page)).toHaveAttribute('aria-label', '视频和翻译')
    await expect(icon(page)).not.toHaveClass(/\blit\b/)
    await page.waitForTimeout(800)
    await expect(strip(page)).toHaveCount(0)

    // 点图标：那一条出来，图标下一道短线；视频页上不弹小窗
    await clickIcon(page)
    await expect(strip(page)).toBeVisible()
    await expect(icon(page)).toHaveClass(/\blit\b/)
    await expect(pop(page)).toHaveCount(0)
    // 那一条就是原来那一条：字幕、记下这一刻、框一块问、时间轴、时刻；原来右端的「剪藏到…」没了，换成「⋯」和 ×
    for (const name of ['字幕', '记下这一刻', '框一块问']) await expect(strip(page).getByRole('button', { name, exact: true })).toBeVisible()
    await expect(strip(page).getByTestId('vtrack')).toBeVisible()
    await expect(strip(page).locator('.vdest')).toHaveCount(0)
    await expect(strip(page).getByRole('button', { name: '隐藏视频工具' })).toBeVisible()
    // 这个网站记下了（和上次一样）
    await expect.poll(async () => (await vset(page)).toolSites).toContain('127.0.0.1')

    // 再点图标收起
    await clickIcon(page)
    await expect(strip(page)).toHaveCount(0)
    await expect(icon(page)).not.toHaveClass(/\blit\b/)
    await expect.poll(async () => (await vset(page)).toolSites).not.toContain('127.0.0.1')

    // 点开，再点那一条右端的 × 收起
    await clickIcon(page)
    await expect(strip(page)).toBeVisible()
    await strip(page).getByRole('button', { name: '隐藏视频工具' }).click()
    await expect(strip(page)).toHaveCount(0)

    // ⌥V：焦点在界面里（文档里）按、焦点在网页里按，都开关
    await pane(page).locator('.cm-content').click()
    await page.keyboard.press('Alt+KeyV')
    await expect(strip(page)).toBeVisible()
    await page.keyboard.press('Alt+KeyV')
    await expect(strip(page)).toHaveCount(0)
    await pressInWeb(run, '⌥V')
    await expect(strip(page)).toBeVisible()
    await pressInWeb(run, '⌥V')
    await expect(strip(page)).toHaveCount(0)

    // 工具收着时按 ⌥S：照样记下（记进配对的那篇），并把工具调出来
    await pressInWeb(run, '⌥S')
    await expect(toast(page)).toContainText('已记录到《看视频的笔记》', { timeout: 20_000 })
    await expect(strip(page)).toBeVisible()
    await expect.poll(() => readFileSync(join(run.vault, NOTE), 'utf8'), { timeout: 10_000 }).toContain('<!-- moment video=')

    // 「⋯」开小窗：视频一段（大按钮、在这个网站上自动显示、字幕四段），翻译一段
    await strip(page).getByRole('button', { name: '视频和翻译', exact: true }).click()
    const p = pop(page)
    await expect(p).toBeVisible()
    const vg = p.getByRole('group', { name: '视频' })
    await expect(vg.getByRole('button', { name: /^隐藏视频工具/ })).toBeVisible()
    await expect(p.getByRole('group', { name: '翻译' })).toContainText('网页和字幕')
    // 默认状态右上不写字
    await expect(p.locator('.ps-st')).toHaveCount(0)
    // 大按钮：收起那一条，按钮换成「显示视频工具」；再点出来
    await vg.getByRole('button', { name: /^隐藏视频工具/ }).click()
    await expect(strip(page)).toHaveCount(0)
    await expect(vg.getByRole('button', { name: /^显示视频工具/ })).toBeVisible()
    await vg.getByRole('button', { name: /^显示视频工具/ }).click()
    await expect(strip(page)).toBeVisible()
    // 在这个网站上自动显示：关了名单里没有这个网站、工具这一次还开着；再开回来
    const auto = vg.getByRole('switch', { name: '在 127.0.0.1 上自动显示视频工具' })
    await expect(auto).toHaveAttribute('aria-checked', 'true')
    await auto.click()
    await expect(auto).toHaveAttribute('aria-checked', 'false')
    await expect.poll(async () => (await vset(page)).toolSites).not.toContain('127.0.0.1')
    await expect(strip(page)).toBeVisible()
    await auto.click()
    await expect.poll(async () => (await vset(page)).toolSites).toContain('127.0.0.1')
    // 字幕四段：原文 → 视频设置跟着变、那一条上的字幕写「原文」那一种；再回双语
    const subs = vg.getByRole('radiogroup', { name: '字幕怎么显示' })
    await expect(subs.getByRole('radio')).toHaveText(['双语', '译文', '原文', '关'])
    await subs.getByRole('radio', { name: '原文' }).click()
    await expect.poll(async () => (await vset(page)).mode).toBe('orig')
    await expect(subs.getByRole('radio', { name: '原文' })).toHaveAttribute('aria-checked', 'true')
    await subs.getByRole('radio', { name: '双语' }).click()
    await expect.poll(async () => (await vset(page)).mode).toBe('bi')
    // 翻译一段：翻成（下拉）、对照 / 只看译文、翻译这一页开关、样式、剪藏时带上译文
    const tg = p.getByRole('group', { name: '翻译' })
    // 翻译这一页（视频页上网页和字幕一起翻）：开了网页里出译文
    await tg.getByRole('switch', { name: '翻译这一页' }).click()
    await expect(tg.getByRole('switch', { name: '翻译这一页' })).toHaveAttribute('aria-checked', 'true', { timeout: 15_000 })
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 20_000 }).toBeGreaterThan(0)
    await tg.getByRole('switch', { name: '翻译这一页' }).click()
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 10_000 }).toBe(0)
    await tg.getByRole('combobox', { name: '翻成' }).selectOption('ja')
    await expect.poll(async () => (await tset(page)).target).toBe('ja')
    await tg.getByRole('combobox', { name: '翻成' }).selectOption('zh-CN')
    await expect.poll(async () => (await tset(page)).target).toBe('zh-CN')
    await tg.getByRole('radio', { name: '只看译文' }).click()
    await expect.poll(async () => (await tset(page)).display).toBe('only')
    await expect(tg.getByRole('combobox', { name: '译文样式' })).toBeDisabled()
    await tg.getByRole('radio', { name: '对照' }).click()
    await expect.poll(async () => (await tset(page)).display).toBe('below')
    await tg.getByRole('combobox', { name: '译文样式' }).selectOption('underline')
    await expect.poll(async () => (await tset(page)).style).toBe('underline')
    await tg.getByRole('switch', { name: '剪藏时带上译文' }).click()
    await expect.poll(async () => (await tset(page)).clipWithTranslation).toBe(true)
    // 底下：左边「设置」，右边用哪家翻
    await expect(p.locator('.ps-ft .r')).not.toBeEmpty()
    await page.keyboard.press('Escape')
    await expect(p).toHaveCount(0)

    // 同一个网站下次照上次：工具开着关掉软件，再开、再打开这个网站的视频，工具还开着
    await expect(strip(page)).toBeVisible()
    again = await reopen(run)
    const p2 = again.page
    await go(p2, VURL())
    await videoReady(p2)
    await expect(strip(p2)).toBeVisible({ timeout: 10_000 })
    await expect(icon(p2)).toHaveClass(/\blit\b/)
    // 刚才在小窗里改的翻译设置也还在
    expect(await tset(p2)).toMatchObject({ style: 'underline', clipWithTranslation: true })
    expect(errors).toEqual([])
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})

test('文章页：点图标开小窗；翻译这一页 / 恢复原文；总是翻译这个网站（重新载入自己翻）；网页里按 ⌥A；左右对照读', async () => {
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
    // 点图标：小窗开在图标下面，只有翻译一段
    await clickIcon(page)
    const p = pop(page)
    await expect(p).toBeVisible()
    await expect(p.getByRole('group', { name: '视频' })).toHaveCount(0)
    const tg = p.getByRole('group', { name: '翻译' })
    // 原文是网页报上来的语言
    await expect(tg.locator('.vtp-lang .src')).toHaveText('English')
    // 大按钮「翻译这一页 ⌥A」：小窗收起，网页里出译文，图标亮着
    const big = tg.getByRole('button', { name: /^翻译这一页/ })
    await expect(big).toContainText('⌥A')
    await big.click()
    await expect(p).toHaveCount(0)
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 20_000 }).toBe(4)
    await expect(icon(page)).toHaveClass(/\blit\b/)
    await expect.poll(() => guest<string>(page, `document.querySelector('cn-tr')?.textContent ?? ''`)).toContain('译文：')
    // 再开小窗：大按钮是「恢复原文」，点了译文都拿走
    await clickIcon(page)
    await tg.getByRole('button', { name: /^恢复原文/ }).click()
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 10_000 }).toBe(0)
    await expect(icon(page)).not.toHaveClass(/\blit\b/)

    // 总是翻译这个网站：打开开关，重新载入这一页，不按什么就翻好
    await clickIcon(page)
    const always = tg.getByRole('switch', { name: '总是翻译 localhost' })
    await expect(always).toHaveAttribute('aria-checked', 'false')
    await always.click()
    await expect.poll(async () => (await tset(page)).sites).toEqual(['localhost'])
    await page.keyboard.press('Escape')
    await web(page).getByRole('button', { name: '重新载入' }).click()
    await expect.poll(() => guest<number>(page, `document.querySelectorAll('cn-tr').length`), { timeout: 20_000 }).toBe(4)
    // 网页里按 ⌥A：恢复原文；再按又翻（⌥A 归画布笔记）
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

    // 在中间栏左右对照读：小窗收起，中间开一个阅读视图的标签
    await tg.getByRole('button', { name: '在中间栏左右对照读' }).click()
    await expect(p).toHaveCount(0)
    await expect(page.locator('main.center')).toContainText('Backpropagation', { timeout: 15_000 })

    // 小窗底下「设置」开设置整页（第一页「视频工具」）
    await clickIcon(page)
    await p.getByRole('button', { name: '视频和翻译 设置' }).click()
    const set = page.getByRole('dialog', { name: '视频和翻译', exact: true })
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('视频工具')
    await page.keyboard.press('Escape')
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})

test('设置整页：九页每页打开、改一项；只记下时 ⌥S 不调出工具；范围里关了「笔记」文档右键没有翻译；重开软件还在', async () => {
  test.setTimeout(240_000)
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\nThe eigenvector keeps its direction.\n' }, env())
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    const { page } = run
    await pairWith(run, NOTE, VURL())
    await openNote(page, '看视频的笔记')
    await go(page, VURL())
    await videoReady(page)
    await clickIcon(page)
    await strip(page).getByRole('button', { name: '视频和翻译', exact: true }).click()
    await pop(page).getByRole('button', { name: '视频和翻译 设置' }).click()
    const set = page.getByRole('dialog', { name: '视频和翻译', exact: true })
    const nav = set.getByRole('navigation')
    const head = set.getByTestId('settings-head').locator('h2')
    await expect(nav.locator('.sa-sec')).toHaveText(['视频', '翻译', '关于'])
    await expect(nav.locator('.si')).toHaveText(['视频工具', '字幕', '记下这一刻', '框一块问', '常规', '范围', '翻译服务', '快捷键', '关于'])
    const goPage = async (name: string) => {
      await nav.getByRole('button', { name, exact: true }).click()
      await expect(head).toHaveText(name)
    }

    // 1 视频工具：打开视频网页时「不显示」、工具隐藏时「只记下」、时间轴只画刻度、列表倒序、自动显示的网站添加一个再移除
    await expect(head).toHaveText('视频工具')
    await set.getByRole('radiogroup', { name: '打开视频网页时' }).getByRole('radio', { name: '不显示' }).click()
    await expect.poll(async () => (await vset(page)).tools).toBe('hide')
    await set.getByRole('radiogroup', { name: '打开视频网页时' }).getByRole('radio', { name: '和上次一样' }).click()
    await expect.poll(async () => (await vset(page)).tools).toBe('last')
    await set.getByRole('radiogroup', { name: /^视频工具隐藏时按/ }).getByRole('radio', { name: '只记下' }).click()
    await expect.poll(async () => (await vset(page)).hiddenKeys).toBe('only')
    await set.getByRole('radiogroup', { name: '时间轴上的时刻' }).getByRole('radio', { name: '刻度', exact: true }).click()
    await expect.poll(async () => (await vset(page)).marks).toBe('ticks')
    await set.getByRole('combobox', { name: '时刻列表' }).selectOption('latest')
    await expect.poll(async () => (await vset(page)).order).toBe('latest')
    await set.locator('[data-row="vtSites"]').getByRole('button', { name: '编辑…' }).click()
    const sites = set.getByRole('list', { name: '自动显示的网站' })
    await expect(sites.getByRole('listitem')).toHaveText(['127.0.0.1'])
    await set.getByRole('textbox', { name: '自动显示的网站：添加网站' }).fill('https://www.vod.example/watch')
    await set.getByRole('button', { name: '添加', exact: true }).click()
    await expect.poll(async () => (await vset(page)).toolSites).toEqual(['127.0.0.1', 'vod.example'])
    await sites.getByRole('button', { name: '移除 vod.example' }).click()
    await expect.poll(async () => (await vset(page)).toolSites).toEqual(['127.0.0.1'])

    // 2 字幕：默认只看译文、原文语言 English、放在画面下面、打开视频就开字幕关、没有字幕时自动、字幕全文不带译文
    await goPage('字幕')
    await set.getByRole('radiogroup', { name: '字幕默认怎么显示' }).getByRole('radio', { name: '只看译文' }).click()
    await expect.poll(async () => (await vset(page)).mode).toBe('tr')
    await set.getByRole('combobox', { name: '原文语言' }).selectOption('en')
    await set.getByRole('radiogroup', { name: '字幕放在哪' }).getByRole('radio', { name: '放在画面下面' }).click()
    await set.getByRole('switch', { name: '打开视频就开字幕' }).click()
    await set.getByRole('combobox', { name: '没有字幕时' }).selectOption('auto')
    await set.getByRole('switch', { name: '保存字幕全文时附带译文' }).click()
    await expect.poll(() => vset(page)).toMatchObject({ srcLang: 'en', place: 'below', autoSubs: false, autoStt: true, withTranslation: false })
    // 视频那一条上的字幕菜单是同一份：写着只看译文、放在画面下面
    await page.keyboard.press('Escape')
    await strip(page).getByRole('button', { name: '字幕', exact: true }).click()
    const sm = web(page).locator('.vsubmenu')
    await expect(sm.getByRole('radiogroup', { name: '字幕怎么显示' }).getByRole('radio', { name: '只看译文' })).toHaveAttribute('aria-checked', 'true')
    await expect(sm.getByRole('radiogroup', { name: '字幕放在哪' }).getByRole('radio', { name: '放在画面下面' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
    await strip(page).getByRole('button', { name: '视频和翻译', exact: true }).click()
    await pop(page).getByRole('button', { name: '视频和翻译 设置' }).click()

    // 3 记下这一刻：键位和 设置 › 快捷键 同一个录键按钮，改成 ⌥X
    await goPage('记下这一刻')
    await set.getByRole('button', { name: '改 记下这一刻 的快捷键' }).click()
    await page.keyboard.press('Alt+KeyX')
    await expect.poll(async () => ((await vset(page)) as unknown as { keys: { moment: string } }).keys.moment).toBe('Alt+KeyX')
    await expect(set.getByRole('button', { name: '改 记下这一刻 的快捷键' })).toHaveText('⌥X')
    await expect(set.getByText('写进什么')).toBeVisible()

    // 4 框一块问：改成 ⌥Z；「设置 › AI」那一行在
    await goPage('框一块问')
    await set.getByRole('button', { name: '改 框一块问 的快捷键' }).click()
    await page.keyboard.press('Alt+KeyZ')
    await expect.poll(async () => ((await vset(page)) as unknown as { keys: { ask: string } }).keys.ask).toBe('Alt+KeyZ')
    await expect(set.getByRole('button', { name: '设置 › AI' })).toBeVisible()

    // 5 翻译 · 常规：翻成日本語、总是翻译的网站添加一个
    await goPage('常规')
    await set.getByRole('combobox', { name: '翻成' }).selectOption('ja')
    await expect.poll(async () => (await tset(page)).target).toBe('ja')
    await set.locator('[data-row="trSites"]').getByRole('button', { name: '编辑…' }).click()
    await set.getByRole('textbox', { name: '总是翻译的网站：添加网站' }).fill('docs.example')
    await set.getByRole('textbox', { name: '总是翻译的网站：添加网站' }).press('Enter')
    await expect.poll(async () => (await tset(page)).sites).toEqual(['docs.example'])
    await expect(set.locator('[data-row="trCache"]')).toContainText('翻译缓存')

    // 6 范围：关掉「笔记」，文档右键就没有「翻译这段」
    await goPage('范围')
    await set.getByRole('switch', { name: '在笔记中显示翻译' }).click()
    await expect.poll(async () => (await tset(page)).scope.note).toBe(false)

    // 7 翻译服务：自动切换
    await goPage('翻译服务')
    await set.getByRole('radiogroup', { name: '怎么选翻译引擎' }).getByRole('radio', { name: '自动切换' }).click()
    await expect.poll(async () => ((await tset(page)) as unknown as { engineMode: string }).engineMode).toBe('auto')

    // 8 快捷键：⌥V 固定、视频快捷键生效范围改成所有网页
    await goPage('快捷键')
    await expect(set.locator('[data-row="vt-k-cmd-video-tools"]')).toContainText('⌥V')
    await expect(set.locator('[data-row="vt-kSnap"]')).toContainText('⌥X')
    await set.getByRole('radiogroup', { name: '视频快捷键生效范围' }).getByRole('radio', { name: '所有网页' }).click()
    await expect.poll(async () => (await vset(page)).keysOn).toBe('all')

    // 9 关于：版本；重置（视频工具、字幕、翻译恢复默认，键和自动显示的网站不变），再撤销
    await goPage('关于')
    await set.getByRole('button', { name: '重置', exact: true }).click()
    await expect.poll(() => vset(page)).toMatchObject({ mode: 'bi', hiddenKeys: 'show', toolSites: ['127.0.0.1'] })
    await expect.poll(async () => (await tset(page)).target).toBe('zh-CN')
    // 提示条在设置左栏最下面（和全软件的提示同一份，挂在设置框外面）
    await expect(page.getByText('已保存 · 视频和翻译恢复默认')).toBeVisible()
    await page.getByRole('button', { name: '撤销', exact: true }).last().click()
    await expect.poll(() => vset(page)).toMatchObject({ mode: 'tr', hiddenKeys: 'only' })
    await expect.poll(async () => (await tset(page)).target).toBe('ja')
    await page.keyboard.press('Escape')
    await expect(set).toHaveCount(0)

    // 只记下：收起工具后按新的键 ⌥X 记下这一刻，记下了、工具不出来
    await clickIcon(page)
    await expect(strip(page)).toHaveCount(0)
    await pressInWeb(run, '⌥X')
    await expect(toast(page)).toContainText('已记录到《看视频的笔记》', { timeout: 20_000 })
    await page.waitForTimeout(500)
    await expect(strip(page)).toHaveCount(0)

    // 范围里关了「笔记」：文档里选一段右键，没有「翻译这段」
    const line = pane(page).locator('.cm-line', { hasText: 'eigenvector' })
    await line.click({ clickCount: 3 })
    await armMenus(run)
    await line.click({ button: 'right' })
    await expect.poll(async () => menuLabels(await openedMenu(run))).toContain('问 AI 这段')
    expect(menuLabels(await openedMenu(run))).not.toContain('翻译这段')
    await page.keyboard.press('Escape')

    // 重开软件：设置都还在
    again = await reopen(run)
    expect(await vset(again.page)).toMatchObject({ mode: 'tr', hiddenKeys: 'only', marks: 'ticks', order: 'latest', srcLang: 'en', place: 'below', keysOn: 'all' })
    expect(await tset(again.page)).toMatchObject({ target: 'ja', sites: ['docs.example'] })
    expect((await tset(again.page)).scope.note).toBe(false)
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})
