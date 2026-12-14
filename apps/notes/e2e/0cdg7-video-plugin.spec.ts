// 「视频」插件（task-0cdg7，2026-12-12 从「视频和翻译」拆出来，设计页「自带插件六个」视频一节）：真用鼠标和键盘走一遍。
// - 不是视频页：点图标出小窗，写「这一页没有视频」，底下「设置」能开。
// - 视频页：点图标先出小窗（不直接出视频条）；小窗里大按钮开关视频条、在这个网站上自动显示、字幕语言（换一条、关）、字幕翻译开关、
//   翻成什么、双语 / 只看译文、记下这一刻、框一块问、时刻列表点了跳过去；图标角标是记了几个时刻；视频条右端「⋯」也开这个小窗、× 收起；
//   ⌥V（焦点在界面里、在网页里）开关；视频条收着时按 ⌥S 记下并把视频条调出来；同一个网站重开软件视频条还开着。
// - 右栏 380 宽时那一排露着剪藏、视频、翻译，拦广告收进拼图；网页占满时四颗都露着。
// - 设置整页六页每页打开一次、改一项；字幕页「翻译 › 翻译服务」跳到翻译插件那一页；关于里重置再撤销；
//   只记下时 ⌥S 不调出视频条；插件关了视频条和 ⌥V 都不管用；重开软件设置还在。
// 视频站、文章站都是本机假的（e2e/fixtures/fake-video.ts 当成 YouTube），AI 是假的（CN_AI_FAKE，译文是「译文：原文」）。
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import electronPath from 'electron'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { failDump, launch, openNote, pane, rail, type Running } from './app'
import { FAKE_NO_SUBS_ID, FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { pressInWeb } from './keys-checks'
import { pairWith } from './pair-web'

let video: Server
let vbase: string
let site: Server
let abase: string
test.beforeAll(async () => {
  ;({ server: video, base: vbase } = await startFakeVideoSite())
  site = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><title>Backpropagation, one step at a time</title>
      <body style="font:16px/1.6 Georgia,serif;padding:22px 26px;max-width:720px">
      <h1>Backpropagation, one step at a time</h1>
      <p>Backpropagation is nothing more than the chain rule applied over and over.</p></body></html>`)
  })
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
  abase = `http://localhost:${(site.address() as { port: number }).port}`
})
test.afterAll(() => {
  video.close()
  site.close()
})

const NOTE = '看视频的笔记.md'
const VURL = () => `${vbase}/watch?v=${FAKE_VIDEO_ID}`
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const row = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const icon = (page: Page) => web(page).locator('[data-plugin="video"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '视频', exact: true })
const toast = (page: Page) => page.locator('.vtoast')
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>
const env = (extra: Record<string, string> = {}) => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: vbase, CN_E2E_VIDEO_TOOLS: 'hidden', ...extra })

type VSet = { tools: string; toolSites: string[]; hiddenKeys: string; mode: string; place: string; autoSubs: boolean; autoStt: boolean; withTranslation: boolean; marks: string; order: string; srcLang: string; keysOn: string; keys: { moment: string; ask: string } }
const vset = (page: Page) => page.evaluate(() => (window as unknown as { cnVideo: { settings(): Promise<unknown> } }).cnVideo.settings()) as Promise<VSet>
const tset = (page: Page) =>
  page.evaluate(async () => (await (window as unknown as { cnPlugins: { list(): Promise<{ id: string; settings: unknown }[]> } }).cnPlugins.list()).find((p) => p.id === 'translate')!.settings) as Promise<{ target: string }>
/** 主进程报上来的这个网页的视频状态（用的哪条字幕） */
const vstate = (page: Page) =>
  page.evaluate(async () => {
    const wc = (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId()
    return (await (window as unknown as { cnVideo: { state(id: number): Promise<{ track: string | null; moments: { t: number }[] } | null> } }).cnVideo.state(wc))!
  })

async function go(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${url}`)
}

/**
 * 点网页栏上「视频」那一颗：放不下收在拼图里时从拼图里点（同一个 runOwnAction）。
 * 视频页上小窗刚开时字幕还在读（右上写「读取字幕」），读完「字幕」那一段从一行变成几行，底下「视频 设置」往下挪 66 像素：
 * 接着就点里面的东西会点在挪动前的位置上（落进「时刻」那一段，什么都没发生；测试机全套里「设置整页」那条偶发挂就是这样）。等它读完再交回
 */
async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) await icon(page).click()
  else {
    await row(page).getByRole('button', { name: '插件', exact: true }).click()
    await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '视频', exact: true }).click()
  }
  await expect(pop(page).getByRole('status').filter({ hasText: '读取字幕' })).toHaveCount(0, { timeout: 20_000 })
}

/** 网页占满 / 还原：「⋯」里那一项（焦点在网页里时 ⌃⌘\ 归网页） */
async function full(page: Page) {
  await web(page).getByRole('button', { name: '更多', exact: true }).click()
  await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^(网页占满|还原)/ }).click()
  await page.waitForTimeout(400)
}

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

test('视频页：点图标先出小窗；小窗里每样都点一遍；视频条的 ×、⋯、⌥V、⌥S；380 宽和网页占满那一排；同一个网站重开软件还开着', async () => {
  test.setTimeout(300_000)
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\n我先写的一句。\n' }, env())
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  const errors: string[] = []
  run.page.on('pageerror', (e) => errors.push(String(e)))
  try {
    const { page } = run
    await pairWith(run, NOTE, VURL())
    await openNote(page, '看视频的笔记')

    // 不是视频页：小窗只写这一页没有视频，底下「设置」照旧
    await go(page, `${abase}/backprop`)
    await clickIcon(page)
    await expect(pop(page)).toBeVisible()
    await expect(pop(page).getByRole('status')).toHaveText('这一页没有视频')
    await expect(pop(page).getByRole('button', { name: /视频条/ })).toHaveCount(0)
    await expect(pop(page).getByRole('button', { name: '视频 设置' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(pop(page)).toHaveCount(0)

    await go(page, VURL())
    await videoReady(page)

    // 右栏 380 宽（中间开着笔记）：这个视频配了对，地址框里有配对小牌（task-mwqm7），那一排露着剪藏、视频，翻译、拦广告收进拼图
    expect(Math.round((await web(page).boundingBox())!.width)).toBe(380)
    await expect(web(page).getByTestId('pair-chip')).toBeVisible()
    expect(await row(page).locator('[data-own]').evaluateAll((els) => els.map((e) => e.getAttribute('data-own')))).toEqual(['clip', 'video', 'translate', 'adblock', 'weread', 'course-notes'])
    // 配了对、地址框多了小牌（task-mwqm7）：380 宽只露剪藏、视频，翻译和后面几颗都收在拼图里
    for (const id of ['clip', 'video']) await expect(row(page).locator(`[data-plugin="${id}"]`)).toBeVisible()
    for (const id of ['translate', 'adblock', 'weread', 'course-notes']) await expect(row(page).locator(`[data-own="${id}"]`)).toBeHidden()

    // 打开视频网页：图标没有短线，地址栏下面什么都没有
    await expect(icon(page)).toHaveAttribute('aria-label', '视频')
    await expect(icon(page)).not.toHaveClass(/\blit\b/)
    await page.waitForTimeout(800)
    await expect(strip(page)).toHaveCount(0)

    // 点图标：先出小窗，视频条不出来
    await clickIcon(page)
    const p = pop(page)
    await expect(p).toBeVisible()
    await expect(strip(page)).toHaveCount(0)
    const now = p.getByRole('group', { name: '这一页的视频' })
    await expect(now).toContainText('Linear transformations and matrices')
    await expect(now).toContainText('3Blue1Brown')
    // 默认状态右上不写字
    await expect(p.locator('.ps-st')).toHaveCount(0)

    // 字幕：语言下拉列这个视频的两条字幕和「关」；换成自动生成那条，再换回来
    const sg = p.getByRole('group', { name: '字幕' })
    const lang = sg.getByRole('combobox', { name: '字幕语言' })
    await expect(lang.locator('option')).toHaveText(['English', 'English (auto-generated)', '关'])
    await expect(lang).toHaveValue('en')
    await lang.selectOption('en#auto')
    await expect.poll(async () => (await vstate(page)).track).toBe('en#auto')
    await lang.selectOption('en')
    await expect.poll(async () => (await vstate(page)).track).toBe('en')
    // 选「关」：字幕关了、字幕翻译开关灰掉；再选回 English 字幕打开
    await lang.selectOption('__off')
    await expect.poll(async () => (await vset(page)).mode).toBe('off')
    await expect(sg.getByRole('switch', { name: '字幕翻译' })).toBeDisabled()
    await lang.selectOption('en')
    await expect.poll(async () => (await vset(page)).mode).toBe('bi')
    // 字幕翻译开关：关了只看原文，翻成那一行收起；再开回双语
    const tr = sg.getByRole('switch', { name: '字幕翻译' })
    await expect(tr).toHaveAttribute('aria-checked', 'true')
    await tr.click()
    await expect.poll(async () => (await vset(page)).mode).toBe('orig')
    await expect(sg.getByRole('combobox', { name: '字幕翻成' })).toHaveCount(0)
    await tr.click()
    await expect.poll(async () => (await vset(page)).mode).toBe('bi')
    // 双语 / 只看译文
    await sg.getByRole('radio', { name: '只看译文' }).click()
    await expect.poll(async () => (await vset(page)).mode).toBe('tr')
    await sg.getByRole('radio', { name: '双语' }).click()
    await expect.poll(async () => (await vset(page)).mode).toBe('bi')
    // 翻成：和网页翻译同一个设置
    await sg.getByRole('combobox', { name: '字幕翻成' }).selectOption('ja')
    await expect.poll(async () => (await tset(page)).target).toBe('ja')
    await sg.getByRole('combobox', { name: '字幕翻成' }).selectOption('zh-CN')
    await expect.poll(async () => (await tset(page)).target).toBe('zh-CN')

    // 时刻：还没有；「记下这一刻」：小窗收起，记进配对的那篇，视频条照设置调出来，图标角标 1
    const mg = p.getByRole('group', { name: '时刻' })
    await expect(mg).toContainText('没有时刻')
    await guest(page, `document.querySelector('video').currentTime = 6.5`)
    await mg.getByRole('button', { name: /^记下这一刻/ }).click()
    await expect(p).toHaveCount(0)
    await expect(toast(page)).toContainText('已记录到《看视频的笔记》', { timeout: 20_000 })
    await expect.poll(() => readFileSync(join(run.vault, NOTE), 'utf8'), { timeout: 10_000 }).toContain('<!-- moment video=')
    await expect(strip(page)).toBeVisible()
    await expect(icon(page).getByTestId('badge-video')).toHaveText('1')
    await expect(icon(page)).toHaveClass(/\blit\b/)

    // 再开小窗：时刻列表里那一条，点了视频跳回那一秒、小窗收起
    await clickIcon(page)
    await expect(mg.getByRole('listitem')).toHaveCount(1)
    await expect(mg.getByRole('listitem')).toContainText('00:06')
    await guest(page, `document.querySelector('video').pause(); document.querySelector('video').currentTime = 20`)
    await mg.getByRole('listitem').click()
    await expect(p).toHaveCount(0)
    await expect.poll(() => guest<number>(page, `Math.floor(document.querySelector('video').currentTime)`)).toBe(6)

    // 「框一块问」：小窗收起，视频上开始拖框；esc 取消
    await clickIcon(page)
    await mg.getByRole('button', { name: /^框一块问/ }).click()
    await expect(p).toHaveCount(0)
    await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
    await pressInWeb(run, 'Escape')
    await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(false)

    // 大按钮：视频条开着时是「隐藏视频条」，点了收起、按钮换成「显示视频条」；再点出来，这个网站记下
    await clickIcon(page)
    await now.getByRole('button', { name: /^隐藏视频条/ }).click()
    await expect(strip(page)).toHaveCount(0)
    await expect(now.getByRole('button', { name: /^显示视频条/ })).toContainText('⌥V')
    await now.getByRole('button', { name: /^显示视频条/ }).click()
    await expect(strip(page)).toBeVisible()
    await expect.poll(async () => (await vset(page)).toolSites).toContain('127.0.0.1')
    // 在这个网站上自动显示：关了名单里没有这个网站、视频条这一次还开着；再开回来
    const auto = now.getByRole('switch', { name: '在 127.0.0.1 上自动显示视频条' })
    await expect(auto).toHaveAttribute('aria-checked', 'true')
    await auto.click()
    await expect.poll(async () => (await vset(page)).toolSites).not.toContain('127.0.0.1')
    await expect(strip(page)).toBeVisible()
    await auto.click()
    await expect.poll(async () => (await vset(page)).toolSites).toContain('127.0.0.1')
    await page.keyboard.press('Escape')
    await expect(p).toHaveCount(0)

    // 视频条右端：「⋯」开的就是这个小窗；× 收起视频条
    await strip(page).getByRole('button', { name: '视频', exact: true }).click()
    await expect(p).toBeVisible()
    await page.keyboard.press('Escape')
    await strip(page).getByRole('button', { name: '隐藏视频条' }).click()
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

    // 视频条收着时按 ⌥S：照样记下，并把视频条调出来；角标变 2
    await guest(page, `document.querySelector('video').currentTime = 14`)
    await pressInWeb(run, '⌥S')
    await expect(toast(page)).toContainText('已记录到《看视频的笔记》', { timeout: 20_000 })
    await expect(strip(page)).toBeVisible()
    await expect(icon(page).getByTestId('badge-video')).toHaveText('2')

    // 网页占满（「⋯」里那一项，同 ⌃⌘\）：七颗都露着（课程笔记暂排最后，task-29yit）
    await full(page)
    await expect.poll(async () => Math.round((await web(page).boundingBox())!.width)).toBeGreaterThan(600)
    for (const id of ['clip', 'video', 'translate', 'adblock', 'weread', 'course-notes']) await expect(row(page).locator(`[data-plugin="${id}"]`)).toBeVisible()
    await clickIcon(page)
    await expect(p.getByRole('group', { name: '时刻' }).getByRole('listitem')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await full(page)

    // 同一个网站下次照上次：视频条开着关掉软件，再开、再打开这个网站的视频，视频条还开着
    again = await reopen(run)
    const p2 = again.page
    await go(p2, VURL())
    await videoReady(p2)
    await expect(strip(p2)).toBeVisible({ timeout: 10_000 })
    await expect(icon(p2)).toHaveClass(/\blit\b/)
    expect(errors).toEqual([])
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})

test('小窗在读字幕时和读好以后，底下「视频 设置」一点不挪（task-99etn：以前读好那一下往下跳 66 像素，刚开小窗就点的人点空）', async () => {
  test.setTimeout(120_000)
  const run = await launch({ 'a.md': '# a\n' }, env())
  try {
    const { page } = run
    // 先放 5 秒广告：这时播放器报的字幕轨是 0 条，小窗一直在读字幕（同真 YouTube）
    await go(page, `${vbase}/watch?v=${FAKE_VIDEO_ID}&ad=5000`)
    await videoReady(page)
    await icon(page).click()
    const reading = pop(page).getByRole('status').filter({ hasText: '读取字幕' })
    await expect(reading).toBeVisible()
    const set = pop(page).getByRole('button', { name: '视频 设置' })
    const moments = pop(page).getByRole('group', { name: '时刻' })
    const before = { set: (await set.boundingBox())!, moments: (await moments.boundingBox())! }
    // 读的时候照读好以后的几行排，后面几行灰着
    await expect(pop(page).getByRole('switch', { name: '字幕翻译' })).toBeDisabled()
    await expect(reading).toHaveCount(0, { timeout: 30_000 })
    await expect(pop(page).getByRole('combobox', { name: '字幕语言' })).toBeVisible()
    await expect(pop(page).getByRole('switch', { name: '字幕翻译' })).toBeEnabled()
    const after = { set: (await set.boundingBox())!, moments: (await moments.boundingBox())! }
    expect(Math.abs(after.set.y - before.set.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(after.moments.y - before.moments.y)).toBeLessThanOrEqual(1)
    // 读好以后点「设置」照旧开设置整页
    await set.click()
    await expect(page.getByRole('dialog', { name: '视频', exact: true }).getByRole('navigation').locator('.sa-sec')).toHaveText(['视频', '关于'])
  } finally {
    await run.close()
  }
})

test('没有字幕的视频：小窗写这个视频没有字幕，没填听写密钥时给「填写 Soniox 密钥」', async () => {
  test.setTimeout(120_000)
  const run = await launch({ 'a.md': '# a\n' }, env())
  try {
    const { page } = run
    await go(page, `${vbase}/watch?v=${FAKE_NO_SUBS_ID}`)
    await videoReady(page)
    await clickIcon(page)
    const sg = pop(page).getByRole('group', { name: '字幕' })
    await expect(sg).toContainText('这个视频没有字幕', { timeout: 15_000 })
    await expect(sg.getByRole('combobox', { name: '字幕语言' })).toHaveCount(0)
    await sg.getByRole('button', { name: '填写 Soniox 密钥' }).click()
    await expect(page.getByRole('dialog', { name: '设置', exact: true })).toBeVisible()
  } finally {
    await run.close()
  }
})

test('设置整页：六页每页打开、改一项；字幕页跳到翻译服务；重置再撤销；只记下时 ⌥S 不调出视频条；插件关了视频条和 ⌥V 不管用；重开软件还在', async () => {
  test.setTimeout(240_000)
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\n一句。\n' }, env())
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    const { page } = run
    await pairWith(run, NOTE, VURL())
    await openNote(page, '看视频的笔记')
    await go(page, VURL())
    await videoReady(page)
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '视频 设置' }).click()
    const set = page.getByRole('dialog', { name: '视频', exact: true })
    const nav = set.getByRole('navigation')
    const head = set.getByTestId('settings-head').locator('h2')
    await expect(nav.locator('.sa-sec')).toHaveText(['视频', '关于'])
    await expect(nav.locator('.si')).toHaveText(['视频条', '字幕', '记下这一刻', '框一块问', '快捷键', '关于'])
    const goPage = async (name: string) => {
      await nav.getByRole('button', { name, exact: true }).click()
      await expect(head).toHaveText(name)
    }

    // 1 视频条：打开视频网页时「不显示」再改回、隐藏时「只记下」、时间轴只画刻度、列表倒序、自动显示的网站添加一个再移除
    await expect(head).toHaveText('视频条')
    await set.getByRole('radiogroup', { name: '打开视频网页时' }).getByRole('radio', { name: '不显示' }).click()
    await expect.poll(async () => (await vset(page)).tools).toBe('hide')
    await set.getByRole('radiogroup', { name: '打开视频网页时' }).getByRole('radio', { name: '和上次一样' }).click()
    await expect.poll(async () => (await vset(page)).tools).toBe('last')
    await set.getByRole('radiogroup', { name: /^视频条隐藏时按/ }).getByRole('radio', { name: '只记下' }).click()
    await expect.poll(async () => (await vset(page)).hiddenKeys).toBe('only')
    await set.getByRole('radiogroup', { name: '时间轴上的时刻' }).getByRole('radio', { name: '刻度', exact: true }).click()
    await expect.poll(async () => (await vset(page)).marks).toBe('ticks')
    await set.getByRole('combobox', { name: '时刻列表' }).selectOption('latest')
    await expect.poll(async () => (await vset(page)).order).toBe('latest')
    await set.locator('[data-row="vtSites"]').getByRole('button', { name: '编辑…' }).click()
    await set.getByRole('textbox', { name: '自动显示视频条的网站：添加网站' }).fill('https://www.vod.example/watch')
    await set.getByRole('button', { name: '添加', exact: true }).click()
    await expect.poll(async () => (await vset(page)).toolSites).toContain('vod.example')
    await set.getByRole('list', { name: '自动显示视频条的网站' }).getByRole('button', { name: '移除 vod.example' }).click()
    await expect.poll(async () => (await vset(page)).toolSites).not.toContain('vod.example')

    // 2 字幕：默认只看译文、原文语言 English、放在画面下面；字幕翻译那一组写着翻成什么，「翻译 › 翻译服务」跳到翻译插件那一页
    await goPage('字幕')
    await set.getByRole('radiogroup', { name: '字幕默认怎么显示' }).getByRole('radio', { name: '只看译文' }).click()
    await expect.poll(async () => (await vset(page)).mode).toBe('tr')
    await set.getByRole('combobox', { name: '原文语言' }).selectOption('en')
    await set.getByRole('radiogroup', { name: '字幕放在哪' }).getByRole('radio', { name: '放在画面下面' }).click()
    await set.getByRole('switch', { name: '保存字幕全文时附带译文' }).click()
    await expect.poll(() => vset(page)).toMatchObject({ srcLang: 'en', place: 'below', withTranslation: false })
    await expect(set.locator('[data-row="vtTrTarget"]')).toContainText('简体中文')
    await set.locator('[data-row="vtTrEngine"]').getByRole('button', { name: /翻译 › 翻译服务/ }).click()
    const trSet = page.getByRole('dialog', { name: '翻译', exact: true })
    await expect(trSet.getByTestId('settings-head').locator('h2')).toHaveText('翻译服务')
    await page.keyboard.press('Escape')
    await clickIcon(page)
    await pop(page).getByRole('button', { name: '视频 设置' }).click()

    // 3 记下这一刻：键位和 设置 › 快捷键 同一个录键按钮，改成 ⌥X
    await goPage('记下这一刻')
    await set.getByRole('button', { name: '改 记下这一刻 的快捷键' }).click()
    await page.keyboard.press('Alt+KeyX')
    await expect.poll(async () => (await vset(page)).keys.moment).toBe('Alt+KeyX')

    // 4 框一块问：改成 ⌥Z；「设置 › AI」那一行在
    await goPage('框一块问')
    await set.getByRole('button', { name: '改 框一块问 的快捷键' }).click()
    await page.keyboard.press('Alt+KeyZ')
    await expect.poll(async () => (await vset(page)).keys.ask).toBe('Alt+KeyZ')
    await expect(set.getByRole('button', { name: '设置 › AI' })).toBeVisible()

    // 5 快捷键：⌥V 固定、⌥X 跟着改了；视频快捷键生效范围改成所有网页
    await goPage('快捷键')
    await expect(set.locator('[data-row="vt-k-cmd-video-tools"]')).toContainText('⌥V')
    await expect(set.locator('[data-row="vt-kSnap"]')).toContainText('⌥X')
    await set.getByRole('radiogroup', { name: '视频快捷键生效范围' }).getByRole('radio', { name: '所有网页' }).click()
    await expect.poll(async () => (await vset(page)).keysOn).toBe('all')

    // 6 关于：重置（视频条、字幕恢复默认，键和自动显示的网站不变），再撤销
    await goPage('关于')
    await set.getByRole('button', { name: '重置', exact: true }).click()
    await expect.poll(() => vset(page)).toMatchObject({ mode: 'bi', hiddenKeys: 'show' })
    await expect(page.getByText('已保存 · 视频恢复默认')).toBeVisible()
    await page.getByRole('button', { name: '撤销', exact: true }).last().click()
    await expect.poll(() => vset(page)).toMatchObject({ mode: 'tr', hiddenKeys: 'only' })

    // 关掉插件（页头「启用」）：图标没了、⌥V 不出视频条；再打开
    await set.getByRole('switch', { name: '启用 视频' }).click()
    await expect(icon(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(set).toHaveCount(0)
    await pane(page).locator('.cm-content').click()
    await page.keyboard.press('Alt+KeyV')
    await page.waitForTimeout(600)
    await expect(strip(page)).toHaveCount(0)
    await page.evaluate(() => (window as unknown as { cnPlugins: { setEnabled(id: string, on: boolean): Promise<unknown> } }).cnPlugins.setEnabled('video', true))
    await expect(icon(page)).toBeVisible()

    // 只记下：视频条收着时按新的键 ⌥X 记下这一刻，记下了、视频条不出来
    await expect(strip(page)).toHaveCount(0)
    await pressInWeb(run, '⌥X')
    await expect(toast(page)).toContainText('已记录到《看视频的笔记》', { timeout: 20_000 })
    await page.waitForTimeout(500)
    await expect(strip(page)).toHaveCount(0)

    // 重开软件：设置都还在
    again = await reopen(run)
    expect(await vset(again.page)).toMatchObject({ mode: 'tr', hiddenKeys: 'only', marks: 'ticks', order: 'latest', srcLang: 'en', place: 'below', keysOn: 'all' })
  } catch (e) {
    // 测试机全套里偶发一次「5 秒内没出现设置整页」、记录里没有页面快照（task-98vlt）：失败时把窗口当时的样子留下
    await failDump(again ?? run)
    throw e
  } finally {
    if (again) await again.close()
    else await run.close()
  }
})

/**
 * 字幕菜单、时刻菜单、视频小窗躲开竖排标签条（task-0cdg7 补：B 站那条线发现「原文用哪条字幕」只露出「文用哪条字幕」）：
 * 标签条收起（40）、停住弹出（240 盖在网页上）、固定展开（挤开网页）三种时，菜单整块在网页那一格里：左边不在标签条底下，左边沿上那一点点到的是菜单自己。
 * CN_SHOTS=<目录> 时顺手截这几张（交付页修前修后用；修前拿开发版跑同一条：CN_E2E_MAIN=<开发版>/out/main/index.js）
 */
test('竖排标签条收起、停住弹出、固定展开时，视频条的字幕菜单、时刻菜单和视频小窗整块露在网页那一格里', async () => {
  test.setTimeout(180_000)
  const run = await launch({ 'a.md': '# a\n' }, env({ CN_E2E_VIDEO_TOOLS: 'shown' }))
  try {
    const { page } = run
    await go(page, VURL())
    await videoReady(page)
    if (!(await strip(page).count())) await page.keyboard.press('Alt+KeyV')
    await expect(strip(page)).toBeVisible()
    const slot = web(page).getByTestId('vtabs')
    const nav = web(page).locator('nav.vt')
    const shots = process.env.CN_SHOTS
    const shot = async (name: string) => {
      if (!shots) return
      mkdirSync(shots, { recursive: true })
      await page.waitForTimeout(300)
      const b = (await web(page).boundingBox())!
      const r = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(Math.min(b.height, 620)) }
      const png = await run.app.evaluate(async ({ BrowserWindow }, rect) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(rect)).toPNG().toString('base64'), r)
      writeFileSync(join(shots, `${name}.png`), Buffer.from(png, 'base64'))
    }
    /**
     * 这一块没被标签条盖住：左边沿竖着几个点点到的都是它自己；网页那一格放得下它时整块在格子里（左边在标签条右边 8 以外），
     * 放不下（标签条固定展开、右栏 380）时退到整个右栏、盖在标签条上面
     */
    // 修前截图（CN_SHOTS_KIND=before，拿开发版跑）只截图，不查
    const before = process.env.CN_SHOTS_KIND === 'before'
    const clear = async (menu: ReturnType<Page['locator']>) => {
      const m = (await menu.boundingBox())!
      if (before) return { m, s: (await nav.boundingBox())! }
      const s = (await nav.boundingBox())!
      const cell = (await slot.boundingBox())!
      const w = (await web(page).boundingBox())!
      const room = w.x + w.width - (cell.x + cell.width) - 16
      if (m.width <= room) expect(m.x).toBeGreaterThanOrEqual(cell.x + cell.width + 7.5)
      else expect(m.x).toBeGreaterThanOrEqual(w.x + 7.5)
      expect(m.x + m.width).toBeLessThanOrEqual(w.x + w.width - 7.5)
      const ok = await menu.evaluate((el, ys) => ys.every((y) => el.contains(document.elementFromPoint(el.getBoundingClientRect().left + 4, y))), [m.y + 12, m.y + m.height / 2, m.y + m.height - 12])
      expect(ok).toBe(true)
      return { m, s }
    }
    const subsMenu = web(page).getByRole('dialog', { name: '字幕' })
    const openSubs = async () => {
      if (!(await subsMenu.count())) await strip(page).getByRole('button', { name: '字幕', exact: true }).click()
      await expect(subsMenu).toBeVisible()
      await expect(subsMenu.getByText('原文用哪条字幕')).toBeVisible()
    }

    // 1 标签条收起（40 宽）：字幕菜单左边在标签条右边，「原文用哪条字幕」整句看得见
    await page.mouse.move(700, 880)
    await openSubs()
    await clear(subsMenu)
    await shot('vtabs-subs-collapsed')

    // 2 鼠标停到标签条上、它弹出 240 盖在网页上：菜单还开着、画在标签条上面
    const sb = (await slot.boundingBox())!
    await page.mouse.move(sb.x + 20, sb.y + sb.height * 0.6)
    await expect(nav).toHaveClass(/\bpop\b/)
    await expect.poll(async () => Math.round((await nav.boundingBox())!.width)).toBe(240)
    await expect(subsMenu).toBeVisible()
    const { m, s } = await clear(subsMenu)
    expect(s.x + s.width).toBeGreaterThan(m.x)
    await shot('vtabs-subs-popped')
    await page.mouse.move(700, 880)
    await expect(nav).not.toHaveClass(/\bpop\b/)

    // 3 固定展开（挤开网页）：重开字幕菜单；那一格放得下就在格子里，放不下就盖在标签条上面，都看得全
    await page.keyboard.press('Escape')
    await expect(subsMenu).toHaveCount(0)
    await web(page).getByRole('button', { name: '展开标签页' }).click()
    await expect.poll(async () => Math.round((await slot.boundingBox())!.width)).toBeGreaterThan(150)
    await page.mouse.move(700, 880)
    await openSubs()
    await clear(subsMenu)
    await shot('vtabs-subs-pinned')
    await page.keyboard.press('Escape')

    // 时刻菜单（右对齐 330 宽，标签条固定展开后那一格放不下：退到整个右栏，盖在标签条上面）
    await strip(page).getByRole('button', { name: /个时刻$/ }).click()
    const mm = web(page).getByRole('dialog', { name: '时刻' })
    await expect(mm).toBeVisible()
    await clear(mm)
    await page.keyboard.press('Escape')

    // 视频小窗（视频条右端「⋯」开）：同一条规矩
    await strip(page).getByRole('button', { name: '视频', exact: true }).click()
    const vp = web(page).getByRole('dialog', { name: '视频', exact: true })
    await expect(vp).toBeVisible()
    await clear(vp)
    await shot('vtabs-popup-pinned')
    await page.keyboard.press('Escape')
    await web(page).getByRole('button', { name: '收起标签页' }).click()
  } finally {
    await run.close()
  }
})
