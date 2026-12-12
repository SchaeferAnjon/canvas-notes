/**
 * 剪藏插件交付截图（task-m73jf，只在给了 CN_SHOTS 时跑）：编的网站（deeplearn.example 等指到本机）、编的库，
 * 樱花（浅）/ 墨夜（深）× 右栏 380 和网页占满：小窗（配过对、剪过、没配对、截图、配对菜单、视频页）、高亮模式、设置整页十页。
 * 截的是网页那一组（.dgrp），和设计页原型 proto.html 的 .pane 同一块。
 * CN_SHOTS_MAIN=<另一份 out/main/index.js>：拿修前（开发版）的包截同一组网页的修前图（只截地址栏那一排、剪藏到菜单）。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, type Running } from './app'
import { guest, selectPara } from './clip-web'
import { startClipSite } from './fixtures/clip-site'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

const DIR = process.env.CN_SHOTS
const MAIN = process.env.CN_SHOTS_MAIN ?? join(__dirname, '../out/main/index.js')
const BEFORE = !!process.env.CN_SHOTS_MAIN
test.skip(!DIR, '只在 CN_SHOTS 给了时截图')

let site: Server
let video: { server: Server; base: string }
test.beforeAll(async () => {
  const s = await startClipSite()
  site = s.server
  video = await startFakeVideoSite()
  const dir = mkdtempSync(join(tmpdir(), 'cn-clip-shots-'))
  const wrap = join(dir, 'wrap.cjs')
  writeFileSync(wrap, `const { app } = require('electron')\napp.commandLine.appendSwitch('host-resolver-rules', 'MAP *.example 127.0.0.1:${s.port}')\nrequire(${JSON.stringify(MAIN)})\n`)
  process.env.CN_E2E_ARGS = wrap
})
test.afterAll(() => {
  site.close()
  video.server.close()
})

const NOTE = '学习/深度学习/反向传播 学习笔记.md'
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const icon = (page: Page) => web(page).locator('.wactions [data-plugin="clip"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '剪藏', exact: true })
const modes = (page: Page) => pop(page).getByRole('radiogroup', { name: '剪藏类型' })
const group = async (page: Page) => (await page.locator('.dgrp').filter({ has: page.getByTestId('dtab-web') }).boundingBox())!

async function shot(run: Running, name: string, rect?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(350)
  const r = rect ?? (await group(run.page))
  const x = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
  await run.page.evaluate(() => document.querySelectorAll('[data-testid="tooltip"], .tip').forEach((e) => ((e as HTMLElement).style.display = 'none')))
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, x) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(x)).toPNG().toString('base64'), x)
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
}

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 15_000 }).toBe(`complete|${u}`)
  await page.waitForTimeout(500)
}

async function openPop(page: Page) {
  if (!(await pop(page).isVisible())) await icon(page).click()
  await expect(pop(page)).toBeVisible()
}

const away = (page: Page) => page.mouse.move(700, 895)
const toggleFull = async (page: Page) => {
  await page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn').click()
  await page.waitForTimeout(900)
}

for (const skin of ['sakura', 'ink'] as const)
  test(`剪藏插件 · ${skin}${BEFORE ? ' · 修前' : ''}`, async () => {
    test.setTimeout(300_000)
    const tone = skin === 'sakura' ? 'light' : 'dark'
    mkdirSync(DIR!, { recursive: true })
    const run = await launch(
      {
        [NOTE]: '---\nread-along: http://deeplearn.example/\n---\n# 反向传播 学习笔记\n\n我的笔记。\n',
        '看视频的笔记.md': `---\nread-along: ${video.base}/watch?v=${FAKE_VIDEO_ID}\n---\n# 傅里叶变换 学习笔记\n\n`,
        '读书笔记.md': '# 读书笔记\n\n编的一篇。\n',
      },
      { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: video.base },
      (vault) => {
        const ud = join(dirname(vault), 'user-data')
        mkdirSync(ud, { recursive: true })
        writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
      },
    )
    const { page } = run
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.addStyleTag({ content: '[data-testid="toast"], .toast, .toasts { display: none !important }' })
      await go(page, 'http://deeplearn.example/backprop')
      await away(page)
      if (BEFORE) {
        // 修前（开发版）：地址栏那一排的剪藏小牌、引号；小牌点开「剪藏到」菜单
        await shot(run, `before-art-380-${tone}`)
        await page.getByTestId('clip-chip').click()
        await shot(run, `before-art-380-menu-${tone}`)
        await page.keyboard.press('Escape')
        await toggleFull(page)
        await away(page)
        await shot(run, `before-art-full-${tone}`)
        await toggleFull(page)
        await go(page, `${video.base}/watch?v=${FAKE_VIDEO_ID}`)
        await page.waitForTimeout(1500)
        await shot(run, `before-vid-380-${tone}`)
        return
      }
      // 修后：地址栏那一排（没开小窗）
      await shot(run, `after-art-380-row-${tone}`)
      // 配过对、还没剪过的小窗
      await openPop(page)
      await shot(run, `after-art-380-pop-${tone}`)
      // 配对菜单
      await pop(page).getByRole('button', { name: '配对的笔记' }).click()
      await shot(run, `after-art-380-menu-${tone}`)
      await page.keyboard.press('Escape')
      // 截图模式
      await modes(page).getByRole('radio', { name: '截图' }).click()
      await shot(run, `after-art-380-shotmode-${tone}`)
      await modes(page).getByRole('radio', { name: '正文' }).click()
      // 剪过了：整页剪一次、选一段剪一次、存一次链接；网页上选着一段再开小窗（右上「已剪藏」、这个网站三条、选中的内容能点）
      await pop(page).getByRole('button', { name: '剪藏这一页' }).click()
      await expect.poll(() => page.evaluate(() => document.querySelector('[data-testid="toast"]')?.textContent ?? ''), { timeout: 20_000 }).toContain('已新建')
      await selectPara(page, 'p1')
      await openPop(page)
      await modes(page).getByRole('radio', { name: '选中的内容' }).click()
      await pop(page).getByRole('button', { name: '剪藏选中的内容' }).click()
      await page.waitForTimeout(800)
      await openPop(page)
      await modes(page).getByRole('radio', { name: '链接' }).click()
      await pop(page).getByRole('button', { name: '保存链接' }).click()
      await page.waitForTimeout(800)
      await selectPara(page, 'p0')
      await openPop(page)
      await modes(page).getByRole('radio', { name: '选中的内容' }).click()
      await pop(page).getByRole('switch', { name: 'AI 摘要' }).click()
      await expect(pop(page).locator('.ps-st')).toBeVisible()
      await shot(run, `after-art-380-clipped-${tone}`)
      await pop(page).getByRole('switch', { name: 'AI 摘要' }).click()
      await page.keyboard.press('Escape')
      await guest(page, 'getSelection().removeAllRanges()')
      // 网页占满
      await toggleFull(page)
      await away(page)
      await shot(run, `after-art-full-row-${tone}`)
      await openPop(page)
      await shot(run, `after-art-full-pop-${tone}`)
      await page.keyboard.press('Escape')
      await expect(pop(page)).toHaveCount(0)
      await toggleFull(page)
      // 高亮模式：图标下面一道短线，选一段就剪、那段铺黄
      await openPop(page)
      await pop(page).getByRole('switch', { name: '高亮模式' }).click()
      await page.keyboard.press('Escape')
      await expect(pop(page)).toHaveCount(0)
      await guest(page, `document.getElementById('p2').scrollIntoView({ block: 'center' })`)
      const w = (await web(page).locator('webview.on').boundingBox())!
      const p = await guest<number[]>(page, `(() => { const a = document.getElementById('p2').firstChild; const f = document.createRange(); f.setStart(a, 0); f.setEnd(a, 1); const l = document.createRange(); l.setStart(a, 90); l.setEnd(a, 91); const r1 = f.getClientRects()[0], r2 = l.getClientRects()[0]; return [r1.left + 1, r1.top + r1.height / 2, r2.right - 1, r2.top + r2.height / 2] })()`)
      await page.mouse.move(w.x + p[0]!, w.y + p[1]!)
      await page.mouse.down()
      await page.mouse.move(w.x + p[2]!, w.y + p[3]!, { steps: 10 })
      await page.mouse.up()
      await page.waitForTimeout(900)
      await guest(page, 'getSelection().removeAllRanges()')
      await away(page)
      await shot(run, `after-art-380-hl-${tone}`)
      await openPop(page)
      await pop(page).getByRole('switch', { name: '高亮模式' }).click()
      await page.keyboard.press('Escape')
      // 没配对的网站
      await go(page, 'http://docs.example/chain')
      await openPop(page)
      await shot(run, `after-unpaired-380-pop-${tone}`)
      await page.keyboard.press('Escape')
      // 视频页
      await go(page, `${video.base}/watch?v=${FAKE_VIDEO_ID}`)
      await page.waitForTimeout(1500)
      await away(page)
      await shot(run, `after-vid-380-row-${tone}`)
      await openPop(page)
      await shot(run, `after-vid-380-pop-${tone}`)
      await page.keyboard.press('Escape')

      // 设置整页：每一页（浅色十页都截，深色截常规、笔记开头和来源、按网站）
      await go(page, 'http://deeplearn.example/backprop')
      await openPop(page)
      await pop(page).getByRole('button', { name: '剪藏 设置' }).click()
      const set = page.getByRole('dialog', { name: '剪藏', exact: true })
      await expect(set).toBeVisible()
      const pages = ['常规', '配对', '正文和图片', '截图', '视频页', '笔记开头和来源', '按网站', '摘要和标签', '权限', '关于']
      const ids = ['general', 'pair', 'content', 'shot', 'video', 'tpl', 'sites', 'ai', 'perm', 'about']
      for (let i = 0; i < pages.length; i++) {
        if (tone === 'dark' && !['general', 'tpl', 'sites'].includes(ids[i]!)) continue
        await set.getByRole('navigation').getByRole('button', { name: pages[i], exact: true }).click()
        await page.waitForTimeout(250)
        const b = (await set.boundingBox())!
        await shot(run, `after-set-${ids[i]}-${tone}`, b)
      }
    } finally {
      await run.close()
    }
  })
