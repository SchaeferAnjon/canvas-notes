/**
 * 交付图（问框打 @，task-rb36a）：五种问框各打一次 @（右栏 AI、旁支、读 HTML、视频问框、AI 占满整个窗口），截那一格。
 * 只在截交付图时跑：CN_SHOTS=目录，CN_SHOT_SKIN=lilac|ink（浅色 / 深色）。平时跳过。
 * 修前那一组拿 0.5.21 的代码跑同一个脚本（CN_E2E_MAIN 指到那份编好的 main），所以这里不断言候选弹没弹出来，只截图。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, leftView, openNote, rail, tabOn, type Running } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

const DIR = process.env.CN_SHOTS
const SKIN = process.env.CN_SHOT_SKIN ?? 'lilac'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')

const HTML = 'study project 2/SVM 大白话讲解.html'
const files = {
  'study project 2/SVM 复习提纲.md': '# SVM 复习提纲\n\n间隔、支持向量、软间隔、核函数。\n',
  'study project 2/拉格朗日乘子笔记.md': '# 拉格朗日乘子笔记\n\n把约束挪进目标函数。\n',
  '读书/统计学习方法.pdf': '%PDF-1.4\n%%EOF\n',
  [HTML]: '<!doctype html><html><head><meta charset="utf-8"><title>SVM 大白话讲解</title><style>body{font:17px/1.8 -apple-system,sans-serif;max-width:640px;margin:40px auto;color:#222}h2{font-size:22px}</style></head><body><h2>第 4 步 罚款规则</h2><p>谁站进马路、甚至跑到对面去了，就罚款。分数 +1 和 −1 这两个位置，就是马路的两条路边。</p><p>红豆的罚款：分数 ≥ 1，一分不罚；低于 1，越低罚得越多。</p></body></html>',
}

const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: SKIN, frame: 'b' } }))
}

/** 那一格的下半截（问框和弹出来的候选都在里面）；整个窗口也存一张 */
async function shot(run: Running, name: string, scope: Locator, h = 460) {
  await run.page.waitForTimeout(500)
  const b = (await scope.boundingBox())!
  const top = Math.max(0, b.y + b.height - h)
  writeFileSync(join(DIR!, `${name}-${SKIN}.png`), await run.page.screenshot({ clip: { x: Math.max(0, b.x - 8), y: top, width: b.width + 16, height: Math.min(h + 8, b.y + b.height + 8 - top) } }))
}

/** 这一块和弹出来的候选（有的话）合起来那一片 */
async function around(run: Running, name: string, scope: Locator) {
  await run.page.waitForTimeout(500)
  const b = (await scope.boundingBox())!
  const m = await scope.getByRole('listbox', { name: '引用笔记' }).boundingBox({ timeout: 500 }).catch(() => null)
  const top = Math.max(0, Math.min(b.y, m?.y ?? b.y) - 8)
  const bottom = Math.max(b.y + b.height, m ? m.y + m.height : 0) + 8
  writeFileSync(join(DIR!, `${name}-${SKIN}.png`), await run.page.screenshot({ clip: { x: Math.max(0, b.x - 8), y: top, width: b.width + 16, height: bottom - top } }))
}

async function openHtml(page: Page) {
  await leftView(page, '文件')
  const tree = page.locator('aside.side').getByRole('tree')
  await tree.getByRole('treeitem').filter({ hasText: 'study project 2' }).first().click()
  await tree.getByRole('treeitem').filter({ hasText: 'SVM 大白话讲解' }).first().click()
  await expect(tabOn(page)).toContainText('SVM 大白话讲解')
}

async function size(run: Running) {
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
}

async function selectSome(page: Page, scope: Locator) {
  const pts = await scope.evaluate((root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    w.nextNode()
    const n = w.currentNode as Text
    const r = document.createRange()
    r.setStart(n, 0)
    r.setEnd(n, Math.min(6, n.data.length))
    const f = r.getClientRects()[0]!
    return [f.left + 1, f.top + f.height / 2, f.right - 1]
  })
  await page.mouse.move(pts[0]!, pts[1]!)
  await page.mouse.down()
  await page.mouse.move(pts[2]!, pts[1]!, { steps: 6 })
  await page.mouse.up()
}

test('读 HTML 那一格、右栏 AI、AI 占满、两处旁支：打 @', async () => {
  test.setTimeout(180_000)
  mkdirSync(DIR!, { recursive: true })
  const run = await launch(files, { CN_AI_FAKE: '1' }, look)
  const { page } = run
  try {
    await size(run)
    // 1. 读 HTML 那一格（用户那一步）：记笔记、旁支、全能模式都开着，问过一问，再打 @
    await openHtml(page)
    await page.keyboard.press('Meta+j')
    const ra = page.getByRole('complementary', { name: '边读边问 AI' })
    const rbox = ra.getByRole('textbox', { name: '问 AI' })
    await rbox.click()
    for (const n of ['记笔记', '包括旁支', '全能模式']) {
      const sw = ra.getByRole('switch', { name: n })
      if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click()
    }
    await rbox.fill('讲讲这一屏')
    await rbox.press('Enter')
    await expect(ra.getByTestId('reading-msg').last().getByRole('button', { name: '还是不懂' })).toBeVisible({ timeout: 15_000 })
    await rbox.click()
    await page.keyboard.type('@')
    await shot(run, '1-读HTML', ra)
    await page.keyboard.type('SVM')
    await shot(run, '1b-读HTML-搜', ra)
    await page.keyboard.press('Enter')
    await page.keyboard.type('和这一屏对一下')
    await shot(run, '1c-读HTML-胶囊', ra)
    await rbox.fill('')

    // 2. 读 HTML 那一格的旁支
    const ranswer = ra.getByTestId('reading-msg').last().locator('.txt')
    await selectSome(page, ranswer)
    await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
    const rside = ra.getByRole('region', { name: '旁支' })
    await expect(rside.getByRole('textbox', { name: '问 AI' })).toBeFocused()
    await page.keyboard.type('@')
    await around(run, '2-旁支', rside)
    await page.keyboard.type('拉格朗日')
    await page.keyboard.press('Enter')
    await page.keyboard.type('里怎么讲的')
    await around(run, '2b-旁支-胶囊', rside)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // 3. 右栏 AI（文档那一格）
    await openNote(page, 'SVM 复习提纲')
    await page.keyboard.press('Alt+Meta+j')
    const ai = page.getByRole('complementary', { name: 'AI 对话' })
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await expect(box).toBeVisible()
    await box.click()
    await page.keyboard.type('@')
    await shot(run, '3-右栏AI', ai)
    await box.fill('')

    // 4. AI 占满整个窗口
    await page.keyboard.press('Control+Meta+Backslash')
    await expect(page.getByTestId('max-hint')).toBeVisible()
    await box.click()
    await page.keyboard.type('@')
    await shot(run, '4-AI占满', ai, 520)
  } finally {
    await run.close()
  }
})

let server: Server
let base: string
test.describe('视频问框', () => {
  test.beforeAll(async () => {
    ;({ server, base } = await startFakeVideoSite())
  })
  test.afterAll(() => server.close())

  test('视频问框：打 @', async () => {
    test.setTimeout(120_000)
    mkdirSync(DIR!, { recursive: true })
    const run = await launch(files, { CN_AI_FAKE: '1', CN_VIDEO_TEST_ORIGIN: base }, look)
    const { page } = run
    try {
      await size(run)
      const web = page.getByRole('complementary', { name: '网页' })
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      const addr = web.getByRole('textbox', { name: '网址' })
      await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
      await addr.press('Enter')
      await expect(web.getByRole('region', { name: '视频条' })).toBeVisible({ timeout: 15_000 })
      const guest = (code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
      await page.waitForTimeout(600)
      await page.keyboard.press('Alt+KeyD')
      await expect.poll(() => guest(`!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
      const wv = (await web.locator('webview.on').boundingBox())!
      await page.mouse.move(wv.x + 40, wv.y + 30)
      await page.mouse.down()
      await page.mouse.move(wv.x + 200, wv.y + 120, { steps: 6 })
      await page.mouse.up()
      const card = web.getByRole('dialog', { name: '问 AI' })
      await expect(card).toBeVisible()
      await page.keyboard.type('这里和 @')
      await around(run, '5-视频问框', card)
      await page.keyboard.type('统计')
      await page.keyboard.press('Enter')
      await page.keyboard.type('里的软间隔对得上吗')
      await around(run, '5b-视频问框-胶囊', card)
    } finally {
      await run.close()
    }
  })
})
