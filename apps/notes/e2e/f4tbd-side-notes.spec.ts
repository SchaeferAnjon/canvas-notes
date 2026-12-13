// 旁支记进笔记（task-f4tbd）：记笔记、旁支都开着时，从主回答里选一句开旁支问一句 → 那篇里被问那条回答下面多一块 [!side]，
// 右栏出「已记进 · 撤销」，撤销只拿掉那一块；旁支关着不写、记笔记关着不写。笔记里照右栏的样子画（SideCard），默认展开、能折。
// 视频：框一块问以后带到右栏接着问，那张图只写一次。以前问框和右栏两个编号计数器撞号，旁支被当成已记过或挂到别的问下面。
// 本机假视频站、假网页、编的 PDF、假 AI 引擎，窗口不上屏。
import { expect, test, type Locator, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, openAi, openNote, pane, rail, waitSaved, webAboveAi, widenRight, tabOn } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { LECTURE } from './fixtures/pdf'

let video: { server: Server; base: string }
test.beforeAll(async () => {
  video = await startFakeVideoSite()
})
test.afterAll(() => video.server.close())

const read = (vault: string, rel: string) => (existsSync(join(vault, rel)) ? readFileSync(join(vault, rel), 'utf8') : '')
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const askCard = (page: Page) => web(page).getByRole('dialog', { name: '问 AI' })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

/** 在一段 Locator 里按字拖选 */
async function selectText(page: Page, scope: Locator, from: string, to: string) {
  const pts = await scope.evaluate(
    (root, [a, b]) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let s: [Node, number] | null = null
      let e: [Node, number] | null = null
      while (w.nextNode()) {
        const n = w.currentNode as Text
        if (!s && n.data.includes(a!)) s = [n, n.data.indexOf(a!)]
        if (s && n.data.includes(b!, s[0] === n ? s[1] : 0)) {
          e = [n, n.data.indexOf(b!, s[0] === n ? s[1] : 0) + b!.length]
          break
        }
      }
      const r = document.createRange()
      r.setStart(s![0], s![1])
      r.setEnd(e![0], e![1])
      ;(s![0] as Text).parentElement!.scrollIntoView({ block: 'center' })
      const rs = r.getClientRects()
      return [rs[0]!.left + 1, rs[0]!.top + rs[0]!.height / 2, rs[rs.length - 1]!.right - 1, rs[rs.length - 1]!.top + rs[rs.length - 1]!.height / 2]
    },
    [from, to],
  )
  await page.mouse.move(pts[0]!, pts[1]!)
  await page.mouse.down()
  await page.mouse.move(pts[2]!, pts[3]!, { steps: 8 })
  await page.mouse.up()
}

/** 右栏读书那一套 AI 里最后一条回答上选一句开旁支、问一句，等答完 */
async function sideOnLast(page: Page, q: string) {
  const last = reading(page).getByTestId('reading-msg').last()
  // 答完（回答下面那排出来）、列表不再跟着滚了再选
  await expect(last.getByTestId('reading-ans-acts')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(600)
  const txt = (await last.locator('.txt').innerText()).trim()
  const bar = page.getByRole('toolbar', { name: '选中内容' })
  for (let i = 0; i < 3 && !(await bar.isVisible()); i++) {
    await selectText(page, last.locator('.txt'), txt.slice(0, 2), txt.slice(4, 8))
    await bar.waitFor({ timeout: 2000 }).catch(() => undefined)
  }
  await bar.getByRole('button', { name: '询问 AI' }).click()
  await page.keyboard.insertText(q)
  await page.keyboard.press('Enter')
  const side = reading(page).getByRole('region', { name: '旁支' })
  await expect(side.getByTestId('side-msg').last()).toContainText(`问的是「${q}」`, { timeout: 20_000 })
  return side
}

const NOTE = '看视频的笔记.md'

test('视频页：框一块问后带到右栏接着问，图只写一次；旁支挂在被问那条回答下面、出「已记进」、撤销只拿掉它；笔记里照右栏样子展开、能折', async () => {
  test.setTimeout(180_000)
  const watch = `${video.base}/watch?v=${FAKE_VIDEO_ID}`
  const run = await launch({ [NOTE]: `---\nread-along: ${watch}\n---\n# 看视频的笔记\n\n我先写的一句。\n` }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_AI_FAKE_ASK_MS: '600', CN_VIDEO_TEST_ORIGIN: video.base })
  const { page, vault } = run
  try {
    await openNote(page, '看视频的笔记')
    await widenRight(page, 220)
    await pane(page).getByText('我先写的一句。').click()
    await page.keyboard.press('End')
    await page.waitForTimeout(1500)
    if (!(await web(page).getByRole('textbox', { name: '网址' }).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(watch)
    await addr.press('Enter')
    const strip = web(page).getByRole('region', { name: '视频条' })
    await expect(strip.getByRole('button', { name: '字幕', exact: true })).toContainText('英→中', { timeout: 20_000 })
    await openAi(page)
    if ((await page.locator('.dgrp').count()) < 2) await webAboveAi(page)
    // 框一块问
    await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 9; v.pause(); return true })()`)
    await pane(page).getByText('我先写的一句。').click()
    await page.keyboard.press('Alt+KeyD')
    await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
    const wv = (await web(page).locator('webview.on').boundingBox())!
    await page.mouse.move(wv.x + 40, wv.y + 30)
    await page.mouse.down()
    await page.mouse.move(wv.x + 200, wv.y + 120, { steps: 6 })
    await page.mouse.up()
    const ask = askCard(page)
    await ask.getByRole('button', { name: '讲解这一块', exact: true }).click()
    await expect(ask.getByRole('button', { name: /已记进《看视频的笔记》/ })).toBeVisible({ timeout: 20_000 })
    // 带到右栏接着问：图不再贴一份
    await ask.getByTestId('ak-ans-acts').last().locator('[data-act="more"]').click()
    await page.getByRole('menuitem', { name: '到 AI 对话里接着聊' }).click()
    const q = reading(page).getByRole('textbox', { name: '问 AI' })
    await q.click()
    await page.keyboard.type('那结果是不是会不一样啊')
    await q.press('Enter')
    await expect(reading(page).getByTestId('ai-noted').last()).toContainText('已记进', { timeout: 20_000 })
    await waitSaved(page)
    expect(read(vault, NOTE).match(/!\[我框的\]/g)).toHaveLength(1)
    // 右栏直接问一句，再在这条回答上开旁支
    await q.click()
    await page.keyboard.type('这个视频一共讲了几件事')
    await q.press('Enter')
    await expect(reading(page).getByTestId('ai-noted').last()).toContainText('已记进', { timeout: 20_000 })
    const side = await sideOnLast(page, '为什么？')
    await expect(side.getByTestId('side-noted')).toContainText('已记进《看视频的笔记》', { timeout: 20_000 })
    await waitSaved(page)
    let md = read(vault, NOTE)
    expect(md).not.toContain('#### 旁支：')
    const at = md.indexOf('> [!side] 为什么？')
    expect(at).toBeGreaterThan(md.indexOf('### 这个视频一共讲了几件事'))
    expect(md.slice(at)).toMatch(/^> \[!side\] 为什么？\n> > .+\n>\n/)
    // 笔记里照右栏的样子：竖线、头上「旁支 · 为什么？」、问的话是气泡、默认展开；⌄ 折成一行，再展开
    const card = pane(page).locator('[data-sidecard]').filter({ hasText: '为什么？' })
    await card.scrollIntoViewIfNeeded()
    await expect(card.locator('.sq')).toHaveText('为什么？')
    await expect(card.getByTestId('side-msg')).toContainText('问的是「为什么？」')
    await card.getByRole('button', { name: '折叠旁支' }).click()
    await expect(card.locator('.qa')).toHaveCount(0)
    await card.getByRole('button', { name: '展开旁支' }).click()
    await expect(card.locator('.qa')).toHaveCount(1)
    // 折叠只是看法：文件一个字不变
    expect(read(vault, NOTE)).toBe(md)
    // 撤销：只拿掉这一轮那一块
    await side.getByTestId('side-noted').getByTestId('ai-noted-undo').click()
    await expect.poll(() => read(vault, NOTE), { timeout: 15_000 }).not.toContain('[!side]')
    md = read(vault, NOTE)
    expect(md).toContain('### 这个视频一共讲了几件事')
    expect(md).toContain('### 那结果是不是会不一样啊')
  } finally {
    await run.close()
  }
})

test('视频页：旁支开关关着不写；记笔记关着时主回答和旁支都不写', async () => {
  test.setTimeout(150_000)
  const watch = `${video.base}/watch?v=${FAKE_VIDEO_ID}`
  const run = await launch({ [NOTE]: `---\nread-along: ${watch}\n---\n# 看视频的笔记\n\n我先写的一句。\n` }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_VIDEO_TEST_ORIGIN: video.base })
  const { page, vault } = run
  try {
    await openNote(page, '看视频的笔记')
    await widenRight(page, 220)
    await page.waitForTimeout(1500)
    if (!(await web(page).getByRole('textbox', { name: '网址' }).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(watch)
    await addr.press('Enter')
    await expect(web(page).getByRole('region', { name: '视频条' })).toBeVisible({ timeout: 20_000 })
    await openAi(page)
    if ((await page.locator('.dgrp').count()) < 2) await webAboveAi(page)
    const q = () => reading(page).getByRole('textbox', { name: '问 AI' })
    const sw = () => reading(page).getByTestId('ai-note-sw')
    // 框一块问，再带到右栏：右栏是这个视频自己的那段对话（读书那一套）
    await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 6; v.pause(); return true })()`)
    await page.keyboard.press('Alt+KeyD')
    await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
    const wv = (await web(page).locator('webview.on').boundingBox())!
    await page.mouse.move(wv.x + 40, wv.y + 30)
    await page.mouse.down()
    await page.mouse.move(wv.x + 200, wv.y + 120, { steps: 6 })
    await page.mouse.up()
    await askCard(page).getByRole('button', { name: '讲解这一块', exact: true }).click()
    await expect(askCard(page).getByRole('button', { name: /已记进/ })).toBeVisible({ timeout: 20_000 })
    await askCard(page).getByTestId('ak-ans-acts').last().locator('[data-act="more"]').click()
    await page.getByRole('menuitem', { name: '到 AI 对话里接着聊' }).click()
    await q().click()
    await page.keyboard.type('主问一句')
    await q().press('Enter')
    await expect(reading(page).getByTestId('ai-noted').last()).toContainText('已记进', { timeout: 20_000 })
    // 旁支开关关掉：旁支不写
    await sw().getByTestId('ai-note-side').click()
    await expect(sw().getByTestId('ai-note-side')).toHaveAttribute('aria-checked', 'false')
    const side = await sideOnLast(page, '旁支关着问的')
    await page.waitForTimeout(1500)
    await expect(side.getByTestId('side-noted')).toHaveCount(0)
    await waitSaved(page)
    expect(read(vault, NOTE)).not.toContain('旁支关着问的')
    await side.getByRole('button', { name: '收起旁支' }).first().click()
    // 记笔记关掉、旁支打开：主回答、旁支都不写
    await sw().getByTestId('ai-note-side').click()
    await sw().getByTestId('ai-note-main').click()
    await expect(sw().getByTestId('ai-note-main')).toHaveAttribute('aria-checked', 'false')
    const before = read(vault, NOTE)
    await q().click()
    await page.keyboard.type('记笔记关着问的')
    await q().press('Enter')
    await expect(reading(page).getByTestId('reading-msg').last().getByTestId('reading-ans-acts')).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(1500)
    expect(read(vault, NOTE)).toBe(before)
  } finally {
    await run.close()
  }
})

const PDF = '课程/线代/第3讲.pdf'
const PNOTE = '课程/线代/第3讲 笔记.md'

test('读 PDF：旁支写成 [!side] 挂在被问那条回答下面，「笔记」标签列在那一处下面、能按「旁支」筛；撤销只拿掉它', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [PDF]: LECTURE }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
    await page.locator('.pal-row', { hasText: '第3讲.pdf' }).first().click()
    await expect(tabOn(page)).toHaveText('第3讲.pdf')
    const pg = page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="2"]')
    await expect(page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await page.keyboard.press('Meta+j')
    await pg.scrollIntoViewIfNeeded()
    const r = (await pg.boundingBox())!
    await page.mouse.move(r.x + r.width * 0.11, r.y + r.height * 0.085)
    await page.mouse.down()
    await page.mouse.move(r.x + r.width * 0.42, r.y + r.height * 0.135, { steps: 6 })
    await page.mouse.up()
    // 框好以后「给我讲解一下」是等框的图截好才填进问框的：填进来之前按回车是空框，什么都不发（机器忙、跑打好的包时常撞上）
    await expect(reading(page).getByRole('textbox', { name: '问 AI' })).toHaveValue('给我讲解一下')
    await reading(page).getByRole('textbox', { name: '问 AI' }).press('Enter')
    await expect(reading(page).getByTestId('ai-noted').first()).toHaveAttribute('data-state', 'done', { timeout: 20_000 })
    const side = await sideOnLast(page, '为什么是这样？')
    await expect(side.getByTestId('side-noted')).toContainText('已记进《第3讲 笔记》', { timeout: 20_000 })
    const md = read(vault, PNOTE)
    expect(md).not.toContain('#### 旁支：')
    expect(md).toMatch(/> \[!ai\] AI 回答[^\n]*\n(?:>[^\n]*\n)+\n> \[!side\] 为什么是这样？\n> > /)
    // 「笔记」标签：挂在那一处下面，「旁支」筛选里有这一条
    await rail(page).getByRole('button', { name: /^笔记/ }).click()
    const notes = page.getByRole('complementary', { name: '笔记', exact: true })
    await expect(notes.locator('.nside')).toContainText('为什么是这样？')
    await notes.getByRole('tab', { name: '旁支' }).click()
    await expect(notes).toContainText('为什么是这样？')
    await notes.getByRole('tab', { name: '全部' }).click()
    // 撤销
    await openAi(page)
    await side.getByTestId('side-noted').getByTestId('ai-noted-undo').click()
    await expect.poll(() => read(vault, PNOTE), { timeout: 15_000 }).not.toContain('[!side]')
    expect(read(vault, PNOTE)).toContain('### 给我讲解一下')
  } finally {
    await run.close()
  }
})
