// 一般网站（不是 YouTube、B 站，网页里有 <video>）上「记下这一刻」：新建的那篇顶上画成视频卡，不露 <!-- video video=web:… --> 注释原文；
// 点时刻块的时间、视频卡「接着看」都在右栏回到那个网页的那一秒。已经存在的这种文件打开也画对，不改就保存一个字不变。
// 以前视频卡、点链接只按网址认视频（YouTube、B 站），一般网站的视频只能从块头那行的 web:<号> 认出来。
// 假网站 e2e/fixtures/fake-sites.ts 的 /lecture（随便一个带 <video><track> 的网页），AI 是假的（CN_AI_FAKE）。
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, openNote, pane, rail, tabOn } from './app'
import { startFakeSites } from './fixtures/fake-sites'
import { webVideoRef } from '../src/shared/video'
import { shotTone, shotWindow } from './shots'

let server: Server
let base: string
test.beforeAll(async () => {
  ;({ server, base } = await startFakeSites())
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const env = () => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: base })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const videoTime = async (page: Page) => Math.round(Number(await guest(page, `document.querySelector('video')?.currentTime ?? -1`)))

async function openLecture(page: Page) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${base}/lecture`)
  await addr.press('Enter')
  await expect(strip(page).getByRole('button', { name: '字幕' })).toContainText('英→中', { timeout: 20_000 })
}

async function seek(page: Page, t: number) {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = ${t}; v.pause(); return true })()`)
  await expect.poll(() => videoTime(page)).toBe(t)
}

/** 正文里看得见的字（不含藏起来的记号） */
const shownText = (page: Page) => pane(page).locator('.cm-content').innerText()

test('一般网站的视频上记下这一刻（还没配对，选择框里新建一篇）：顶上是视频卡、没有注释原文；点时间、点「接着看」回到那一秒', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page, vault } = run
  try {
    await shotTone(page)
    await openLecture(page)
    await seek(page, 7)
    await strip(page).getByRole('button', { name: '记下这一刻' }).click()
    // 剪藏去处（task-4ijnk）：这个网站还没配对，记的时候先问剪进哪篇；中间没开文档时是选择框，新建那一行是网页标题，回车新建
    await expect(page.getByTestId('clip-pick')).toBeVisible()
    await expect(page.getByTestId('clip-pick').getByRole('textbox', { name: '新笔记名称' })).toHaveValue('Lecture 3')
    await page.keyboard.press('Enter')
    await expect(page.locator('.vtoast')).toContainText('已新建《Lecture 3》', { timeout: 20_000 })
    const md = readFileSync(join(vault, '收件箱', 'Lecture 3.md'), 'utf8')
    const key = webVideoRef(`${base}/lecture`).key
    expect(md).toContain(`<!-- video video=${key} -->`)
    expect(md).toContain(`<!-- moment video=${key} t=7`)
    if ((await tabOn(page).textContent()) !== 'Lecture 3') await openNote(page, 'Lecture 3')
    await expect(tabOn(page)).toHaveText('Lecture 3')

    await expect(pane(page).locator('.cm-vmoment[data-part="时刻块"]')).toBeVisible()
    await shotWindow(run, 'moment-web-video-new')
    const card = pane(page).locator('.cm-vcard[data-part="视频卡"]')
    await expect(card).toBeVisible()
    await expect(card.locator('.tx b')).toHaveText('Lecture 3')
    await expect(card.locator('.tx span')).toContainText('已记录 1 处')
    expect(await shownText(page)).not.toContain('<!--')

    // 点时刻块上的时间：右栏那个网页跳回 00:07
    await seek(page, 1)
    await pane(page).locator('.cm-vmoment .vpill').click()
    await expect.poll(() => videoTime(page), { timeout: 10_000 }).toBe(7)
    // 同一个网页没再开一个标签
    await expect(web(page).locator('webview')).toHaveCount(1)

    // 视频卡「接着看」：从上次看到的地方接着（从 12 秒放了一会儿；放着时每 2 秒记一次看到哪）
    await seek(page, 12)
    await guest(page, `document.querySelector('video').play().then(() => true)`)
    await page.waitForTimeout(2600)
    await seek(page, 1)
    await card.getByRole('button', { name: /接着看/ }).click()
    await expect.poll(() => videoTime(page), { timeout: 10_000 }).toBeGreaterThanOrEqual(12)
  } finally {
    await run.close()
  }
})

test('已经存在的一般网站视频笔记：打开画成视频卡；点时间开那个网页跳到那一秒；不改就保存，文件一个字不变', async () => {
  const url = `${base}/lecture`
  const key = webVideoRef(url).key
  const md = [
    '# 一节课',
    '',
    `<!-- video video=${key} -->`,
    `[Lecture 3 · Notes](${url})`,
    '127.0.0.1',
    '',
    `<!-- moment video=${key} t=7 -->`,
    `[▶ 00:07 · Lecture 3 · Notes](${url}#t=7)`,
    '',
    '记一句。',
    '',
  ].join('\n')
  const run = await launch({ '一节课.md': md }, env())
  const { page, vault } = run
  try {
    await shotTone(page)
    await openNote(page, '一节课')
    await expect(pane(page).locator('.cm-vmoment[data-part="时刻块"]')).toBeVisible()
    await shotWindow(run, 'moment-web-video-old')
    const card = pane(page).locator('.cm-vcard[data-part="视频卡"]')
    await expect(card).toBeVisible()
    await expect(card.locator('.tx b')).toHaveText('Lecture 3 · Notes')
    expect(await shownText(page)).not.toContain('<!--')
    // 打开时光标不落进视频卡（落进去会被挪到卡片下面的块缝上，把缝撑成一整行）：卡片和时刻块之间是矮缝（12 加描边）
    const gap = () => page.evaluate(() => {
      const p = document.querySelector('.pane:not([hidden])')!
      return Math.round(p.querySelector('.cm-vmoment')!.getBoundingClientRect().top - p.querySelector('.cm-vcard')!.getBoundingClientRect().bottom)
    })
    expect(await gap()).toBeLessThan(16)
    // 右栏还没开这个网页：点时间开它，视频跳到 00:07
    await pane(page).locator('.cm-vmoment .vpill').click()
    await expect(strip(page)).toBeVisible({ timeout: 20_000 })
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBe(7)
    // 开的是那个网页本身（网址里没加 t=，加了就成了另一个网页）
    expect(await guest(page, 'location.href')).toBe(url)
    await shotWindow(run, 'moment-web-video-old-open')
    // 不改就保存
    await pane(page).getByText('记一句。').click()
    await page.keyboard.press('Meta+s')
    await page.waitForTimeout(800)
    expect(readFileSync(join(vault, '一节课.md'), 'utf8')).toBe(md)
  } finally {
    await run.close()
  }
})

const askCard = (page: Page) => web(page).getByRole('dialog', { name: '问 AI' })
const boxes = (page: Page) => guest(page, `[...document.getElementById('cn-video-host').shadowRoot.querySelectorAll('.box')].map((b) => b.className).join('|')`)

test('一般网站的视频上框一块问：第一问先问剪进哪篇，放进当前笔记，问答记进这篇', async () => {
  const run = await launch({ '一节课.md': '# 一节课\n\n跟着视频记。\n' }, env())
  const { page, vault } = run
  try {
    await shotTone(page)
    await openNote(page, '一节课')
    await openLecture(page)
    await seek(page, 7)
    await strip(page).getByRole('button', { name: '框一块问' }).click()
    await expect.poll(() => boxes(page)).toMatch(/(^|\|)box( dim)?($|\|)/)
    const wv = (await web(page).locator('webview.on').boundingBox())!
    await page.mouse.move(wv.x + 40, wv.y + 170)
    await page.mouse.down()
    await page.mouse.move(wv.x + 200, wv.y + 280, { steps: 6 })
    await page.mouse.up()
    await expect(askCard(page)).toBeVisible()
    await askCard(page).getByRole('textbox', { name: '想问什么' }).fill('这一块在讲什么？')
    await askCard(page).getByRole('textbox', { name: '想问什么' }).press('Enter')
    // 这个网站还没配对：第一问发之前问一次剪进哪篇（同 YouTube、B 站），放进中间开着的这篇
    await expect(page.getByTestId('clip-ask')).toBeVisible()
    await page.getByTestId('clip-ask').getByRole('menuitem', { name: /保存到当前笔记/ }).click()
    await expect(askCard(page).getByRole('button', { name: /已记进/ })).toBeVisible({ timeout: 15_000 })
    await expect.poll(() => readFileSync(join(vault, '一节课.md'), 'utf8')).toContain('这一块在讲什么？')
    await shotWindow(run, 'web-video-ask-saved')
    // 来源行是回到那一秒的链接（网页地址 #t=7）
    expect(readFileSync(join(vault, '一节课.md'), 'utf8')).toContain(`${base}/lecture#t=7`)
  } finally {
    await run.close()
  }
})
