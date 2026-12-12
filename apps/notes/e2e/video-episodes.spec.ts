// 视频条「选集」（task-9cgge）：用户把右栏拉窄后 B站网页把右边「视频选集」整列藏起来，看不到合集有几集、在第几集。
// 视频条上加「选集」：合集名、第几 / 共几、每集标题和时长，点一下换集（网页自己换，不整页打开）；换过去字幕、时刻、配对的笔记、视频小窗都是新那一集的。
// 网页栏窄于 470 时「选集」收进「⋯」开的视频小窗。B站合集、分 P、YouTube 播放列表各一条；不在合集里的视频没有「选集」。
// 本机假 B站（e2e/fixtures/fake-bili-set.ts）和假 YouTube（fake-video.ts 带 list=），不上网、不登录。截图：CN_SHOTS=<文件夹>
import { expect, test, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, rail, type Running } from './app'
import { epLine, PARTS, SEASON, SINGLE, startFakeBiliSet } from './fixtures/fake-bili-set'
import { FAKE_VIDEO_ID, FAKE_ZH_ID, PLAYLIST, startFakeVideoSite, ZH_LINES } from './fixtures/fake-video'
import { pairWith } from './pair-web'

let server: Server
let base: string

test.beforeAll(async () => {
  ;({ server, base } = await startFakeBiliSet())
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const epsBtn = (page: Page) => strip(page).getByRole('button', { name: /^选集/ })
const epsMenu = (page: Page) => web(page).getByRole('dialog', { name: '选集' })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

/** 画面上的字幕原文（只看原文时那一行） */
const subsText = (page: Page) =>
  guest(page, `(() => { const r = document.getElementById('cn-video-host')?.shadowRoot; const b = r && (r.querySelector('.subs:not(:empty)') || r.querySelector('.below:not(:empty)')); return b ? [...b.children].map((x) => x.textContent).join('|') : '' })()`) as Promise<string>

const env = (o: Record<string, string> = {}) => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: base, ...o })

async function shot(run: Running, name: string) {
  const dir = process.env.CN_SHOTS
  if (!dir) return
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

async function go(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  await expect(strip(page)).toBeVisible({ timeout: 15_000 })
}

/** 像用户那样拖右栏的分隔条：dx 往左是负的（拉宽） */
async function drag(page: Page, dx: number) {
  const sep = (await page.getByRole('separator', { name: '拖动调整右栏宽度' }).boundingBox())!
  await page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
  await page.mouse.down()
  await page.mouse.move(sep.x + sep.width / 2 + dx, sep.y + 300, { steps: 8 })
  await page.mouse.up()
}

/** 网页占满（⌃⌘\\，焦点要在网页栏上：先点网页栏的标签那一行） */
async function full(page: Page) {
  await web(page).click({ position: { x: 160, y: 14 } })
  await page.keyboard.press('Control+Meta+Backslash')
  await expect.poll(() => webWidth(page)).toBeGreaterThan(720)
}

const webWidth = async (page: Page) => Math.round((await web(page).boundingBox())!.width)

/** 只看原文、停在第 4 秒（第 2 句） */
async function origAt4(page: Page) {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 4; v.pause(); return true })()`)
}

test('B站合集：选集列出合集名、第几 / 共几、每集标题和时长；点第 3 集网页自己换集，字幕、时刻、配对的笔记、视频小窗都换成第 3 集的', async () => {
  const run = await launch({ '线性回归 笔记.md': '# 线性回归 笔记\n', '决策树 笔记.md': '# 决策树 笔记\n' }, env())
  const { page } = run
  try {
    const [e1, , e3] = SEASON.eps
    await pairWith(run, '线性回归 笔记.md', `https://www.bilibili.com/video/${e1!.bvid}`)
    await pairWith(run, '决策树 笔记.md', `https://www.bilibili.com/video/${e3!.bvid}`)
    await go(page, `${base}/video/${e1!.bvid}`)
    await full(page)
    await expect(epsBtn(page)).toHaveText(/选集\s*1\/5/, { timeout: 15_000 })
    await origAt4(page)
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toContain(epLine(1, 1))
    // 记下一刻：记进第 1 集配对的那篇，「1 个时刻」
    await strip(page).getByRole('button', { name: '记下这一刻' }).click()
    await expect(strip(page).getByRole('button', { name: '1 个时刻' })).toBeVisible({ timeout: 15_000 })
    await expect(web(page).getByRole('button', { name: '打开配对的笔记《线性回归 笔记》' })).toBeVisible()
    await guest(page, 'window.__mark = 1, true')

    await epsBtn(page).click()
    const menu = epsMenu(page)
    await expect(menu).toContainText(SEASON.title)
    await expect(menu).toContainText('1 / 5')
    const rows = menu.getByRole('option')
    await expect(rows).toHaveCount(5)
    await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect(rows.nth(2)).toContainText(e3!.title)
    await expect(rows.nth(2)).toContainText('07:35')
    await expect(rows.nth(4)).toContainText('17:18')
    await shot(run, 'season-menu')
    await rows.nth(2).click()
    await expect(menu).toBeHidden()

    // 网页自己换的集（不整页打开：网页里记的 __mark 还在，点了一次），地址是第 3 集
    await expect.poll(() => guest(page, 'location.pathname')).toBe(`/video/${e3!.bvid}`)
    expect(await guest(page, 'window.__mark === 1 && window.switches === 1')).toBe(true)
    await expect(epsBtn(page)).toHaveText(/选集\s*3\/5/, { timeout: 15_000 })
    // 字幕是第 3 集的，时刻只算第 3 集（0 个），配对的笔记换成第 3 集那篇
    await origAt4(page)
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toContain(epLine(3, 1))
    await expect(strip(page).getByRole('button', { name: '0 个时刻' })).toBeVisible()
    await expect(web(page).getByRole('button', { name: '打开配对的笔记《决策树 笔记》' })).toBeVisible()
    await epsBtn(page).click()
    await expect(epsMenu(page).getByRole('option').nth(2)).toHaveAttribute('aria-selected', 'true')
    await expect(epsMenu(page)).toContainText('3 / 5')
    await page.keyboard.press('Escape')
    // 视频小窗：标题是第 3 集的，选集写 3 / 5
    await strip(page).getByRole('button', { name: '视频', exact: true }).click()
    const pop = page.getByRole('dialog', { name: '视频', exact: true })
    await expect(pop).toContainText(e3!.title)
    await expect(pop.getByRole('button', { name: /^选集 3\/5/ })).toBeVisible()
    await shot(run, 'season-popup')
    await page.keyboard.press('Escape')
    // esc 先收小窗；网页占满也跟着还原了的话再占满
    await expect(pop).toBeHidden()
    if ((await webWidth(page)) < 720) await full(page)
    // 再换回第 1 集：时刻又是 1 个、配对回到第 1 集那篇
    await epsBtn(page).click()
    await epsMenu(page).getByRole('option').nth(0).click()
    await expect(epsBtn(page)).toHaveText(/选集\s*1\/5/, { timeout: 15_000 })
    await expect(strip(page).getByRole('button', { name: '1 个时刻' })).toBeVisible()
    await expect(web(page).getByRole('button', { name: '打开配对的笔记《线性回归 笔记》' })).toBeVisible()
  } finally {
    await run.close()
  }
})

test('B站分 P：选集列出 3 个分 P，点 P3 换过去（地址 ?p=3），字幕是 P3 的', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await go(page, `${base}/video/${PARTS.bvid}`)
    await full(page)
    await expect(epsBtn(page)).toHaveText(/选集\s*1\/3/, { timeout: 15_000 })
    await epsBtn(page).click()
    await expect(epsMenu(page)).toContainText(PARTS.title)
    await expect(epsMenu(page).getByRole('option')).toHaveText([/01 向量究竟是什么\s*05:09/, /02 线性组合与基\s*09:57/, /03 矩阵与线性变换\s*10:55/])
    await epsMenu(page).getByRole('option').nth(2).click()
    await expect.poll(() => guest(page, 'location.search')).toContain('p=3')
    await expect(epsBtn(page)).toHaveText(/选集\s*3\/3/, { timeout: 15_000 })
    await origAt4(page)
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toContain(epLine(3, 1))
  } finally {
    await run.close()
  }
})

test('右栏 380 宽（B站右边的「视频选集」被网页藏起来了）：选集收进「⋯」开的视频小窗，在那里换集；拉到 520 宽也在小窗里', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await go(page, `${base}/video/${SEASON.eps[0]!.bvid}`)
    expect(await webWidth(page)).toBeLessThan(470)
    // 网页自己的选集列表看不到（窄排版整列藏起来）
    await expect.poll(() => guest(page, `getComputedStyle(document.querySelector('.right-container')).display`)).toBe('none')
    await expect(strip(page).getByRole('button', { name: '1 个时刻' }).or(strip(page).getByRole('button', { name: '0 个时刻' }))).toBeVisible()
    await expect(epsBtn(page)).toHaveCount(0)
    await strip(page).getByRole('button', { name: '视频', exact: true }).click()
    const pop = page.getByRole('dialog', { name: '视频', exact: true })
    const row = pop.getByRole('button', { name: /^选集 1\/5/ })
    await expect(row).toBeVisible({ timeout: 15_000 })
    await row.click()
    const list = pop.getByRole('listbox', { name: '合集' })
    await expect(list.getByRole('option')).toHaveCount(5)
    await shot(run, 'narrow-popup')
    await list.getByRole('option').nth(1).click()
    await expect.poll(() => guest(page, 'location.pathname')).toBe(`/video/${SEASON.eps[1]!.bvid}`)
    await expect(pop.getByRole('button', { name: /^选集 2\/5/ })).toBeVisible({ timeout: 15_000 })
    await expect(pop).toContainText(SEASON.eps[1]!.title)
    await origAt4(page)
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toContain(epLine(2, 1))
    // 520 宽：这一行排满了，选集照样在小窗里，视频条上没有这一颗
    await page.keyboard.press('Escape')
    await drag(page, -140)
    expect(await webWidth(page)).toBeGreaterThan(470)
    expect(await webWidth(page)).toBeLessThan(720)
    await expect(strip(page).getByRole('button', { name: '视频', exact: true })).toBeVisible()
    await expect(epsBtn(page)).toHaveCount(0)
    await strip(page).getByRole('button', { name: '视频', exact: true }).click()
    await expect(page.getByRole('dialog', { name: '视频', exact: true }).getByRole('button', { name: /^选集 2\/5/ })).toBeVisible()
  } finally {
    await run.close()
  }
})

test('网页自己的选集列表点了没反应（网页刚打开、脚本还没接上）：3 秒后整页打开那一集', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await go(page, `${base}/video/${SEASON.eps[0]!.bvid}`)
    await full(page)
    await expect(epsBtn(page)).toHaveText(/选集\s*1\/5/, { timeout: 15_000 })
    // 换掉网页列表里每一项（去掉网页自己的点击）
    await guest(page, `document.querySelectorAll('.simple-base-item').forEach((el) => el.replaceWith(el.cloneNode(true))), window.__mark = 1, true`)
    await epsBtn(page).click()
    await epsMenu(page).getByRole('option').nth(3).click()
    await expect.poll(() => guest(page, 'location.pathname'), { timeout: 10_000 }).toBe(`/video/${SEASON.eps[3]!.bvid}`)
    expect(await guest(page, 'window.__mark === undefined')).toBe(true)
    await expect(epsBtn(page)).toHaveText(/选集\s*4\/5/, { timeout: 15_000 })
    await origAt4(page)
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toContain(epLine(4, 1))
  } finally {
    await run.close()
  }
})

test('不在合集里、只有一个分 P 的视频：没有「选集」', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await go(page, `${base}/video/${SINGLE.bvid}`)
    await full(page)
    await expect(strip(page).getByRole('button', { name: '0 个时刻' })).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(epsBtn(page)).toHaveCount(0)
    await strip(page).getByRole('button', { name: '视频', exact: true }).click()
    await expect(page.getByRole('dialog', { name: '视频', exact: true }).getByRole('button', { name: /^选集/ })).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('YouTube 播放列表（网址带 list=）：选集列出播放列表，点第 2 个换过去，字幕是第 2 个视频的', async () => {
  const yt = await startFakeVideoSite()
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: yt.base })
  const { page } = run
  try {
    await go(page, `${yt.base}/watch?v=${FAKE_VIDEO_ID}&list=${PLAYLIST.id}`)
    await full(page)
    await expect(epsBtn(page)).toHaveText(/选集\s*1\/3/, { timeout: 15_000 })
    await epsBtn(page).click()
    await expect(epsMenu(page)).toContainText(PLAYLIST.title)
    await expect(epsMenu(page).getByRole('option').nth(2)).toContainText('1:02:03')
    await epsMenu(page).getByRole('option').nth(1).click()
    await expect.poll(() => guest(page, `new URLSearchParams(location.search).get('v')`)).toBe(FAKE_ZH_ID)
    await expect(epsBtn(page)).toHaveText(/选集\s*2\/3/, { timeout: 15_000 })
    await origAt4(page)
    await expect.poll(() => subsText(page), { timeout: 20_000 }).toContain(ZH_LINES[1])
  } finally {
    await run.close()
    yt.server.close()
  }
})
