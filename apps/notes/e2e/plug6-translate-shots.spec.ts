/**
 * 翻译插件的设计页、交付页截图（task-0cdg7，只在给了 CN_SHOTS 时跑）：编的网站 glacier.example（指到本机）、编的库、假翻译（CN_TR_FAKE_MAP 回写好的中文），
 * 樱花（浅）/ 墨夜（深）× 右栏 380 和网页占满：小窗（没翻、正在翻译、已翻译、没翻成、译文样式展开、新标签页）、设置整页每一页。
 * CN_SHOTS_MAIN=<另一份 out/main/index.js>：拿修前的包截同一组（小窗、设置整页那几页）。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, type Running, newTabButton } from './app'
import { guest } from './clip-web'
import { startGlacierSite, TR_MAP } from './fixtures/glacier-site'

const DIR = process.env.CN_SHOTS
const MAIN = process.env.CN_SHOTS_MAIN ?? join(__dirname, '../out/main/index.js')
const BEFORE = !!process.env.CN_SHOTS_MAIN
test.skip(!DIR, '只在 CN_SHOTS 给了时截图')

let site: Server
let mapFile: string
test.beforeAll(async () => {
  const s = await startGlacierSite()
  site = s.server
  const dir = mkdtempSync(join(tmpdir(), 'cn-tr-shots-'))
  mapFile = join(dir, 'map.json')
  writeFileSync(mapFile, JSON.stringify(TR_MAP))
  const wrap = join(dir, 'wrap.cjs')
  writeFileSync(wrap, `const { app } = require('electron')\napp.commandLine.appendSwitch('host-resolver-rules', 'MAP *.example 127.0.0.1:${s.port}')\nrequire(${JSON.stringify(MAIN)})\n`)
  process.env.CN_E2E_ARGS = wrap
})
test.afterAll(() => site.close())

const URL = 'http://glacier.example/ice-caves'
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const icon = (page: Page) => web(page).locator('.wactions [data-plugin="translate"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '翻译', exact: true })
const group = async (page: Page) => (await page.locator('.dgrp').filter({ has: page.getByTestId('dtab-web') }).boundingBox())!

async function shot(run: Running, name: string, rect?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(350)
  const r = rect ?? (await group(run.page))
  const x = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
  await run.page.evaluate(() => document.querySelectorAll('[data-testid="tooltip"], .tip').forEach((e) => ((e as HTMLElement).style.display = 'none')))
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, x) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(x)).toPNG().toString('base64'), x)
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
  // 小窗开着时另截一张只有小窗的（和 Fable 原型的小窗同尺寸并排比）
  const p = pop(run.page)
  if (!rect && name.includes('-pop') && (await p.count())) {
    const r = (await p.boundingBox())!
    const y = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
    const c = await run.app.evaluate(async ({ BrowserWindow }, x) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(x)).toPNG().toString('base64'), y)
    writeFileSync(join(DIR!, `${name}-el.png`), Buffer.from(c, 'base64'))
  }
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
  if (!(await pop(page).isVisible())) {
    // 那一排放不下时翻译那颗收在拼图里，从拼图里点（同 e2e/app.ts 的 toggleTranslate）
    if (await icon(page).isVisible()) await icon(page).click()
    else {
      await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
      await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '翻译', exact: true }).click()
    }
  }
  await expect(pop(page)).toBeVisible()
}

const away = (page: Page) => page.mouse.move(700, 895)
const toggleFull = async (page: Page) => {
  await page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn').click()
  await page.waitForTimeout(900)
}
const trCount = (page: Page) => guest<number>(page, `document.querySelectorAll('cn-tr').length`)

for (const skin of ['sakura', 'ink'] as const)
  test(`翻译插件 · ${skin}${BEFORE ? ' · 修前' : ''}`, async () => {
    test.setTimeout(300_000)
    const tone = skin === 'sakura' ? 'light' : 'dark'
    const pre = BEFORE ? 'before' : 'after'
    mkdirSync(DIR!, { recursive: true })
    const run = await launch(
      { '剪藏/冰岛/Ice caves in Iceland.md': '# Ice caves in Iceland\n\nIce caves are only safe in winter.\n' },
      { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '2500', CN_TR_FAKE_MAP: mapFile },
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
      await go(page, URL)
      await away(page)
      // 没翻的小窗（380 宽）
      await openPop(page)
      await shot(run, `${pre}-pop-380-${tone}`)
      // 翻：点大按钮，翻的过程中（假翻译每批等 2.5 秒）再开小窗
      await pop(page).getByRole('button', { name: BEFORE ? /^翻译这一页/ : /^翻译网页/ }).click()
      await page.waitForTimeout(400)
      await openPop(page)
      if (!BEFORE) await shot(run, `${pre}-pop-busy-380-${tone}`)
      await expect.poll(() => trCount(page), { timeout: 20_000 }).toBeGreaterThan(3)
      await page.waitForTimeout(3000)
      await openPop(page)
      await shot(run, `${pre}-pop-done-380-${tone}`)
      if (!BEFORE) {
        await pop(page).getByRole('button', { name: '译文样式' }).click()
        await shot(run, `${pre}-pop-style-380-${tone}`)
        await pop(page).getByRole('radio', { name: '荧光笔' }).click()
        await page.waitForTimeout(400)
        await shot(run, `${pre}-pop-marker-380-${tone}`)
        await pop(page).getByRole('radio', { name: '淡色' }).click()
        await pop(page).getByRole('button', { name: '译文样式' }).click()
      }
      await page.keyboard.press('Escape')
      // 网页占满
      await toggleFull(page)
      await away(page)
      await openPop(page)
      await shot(run, `${pre}-pop-done-full-${tone}`)
      await page.keyboard.press('Escape')
      await toggleFull(page)
      // 新标签页（空网页）
      if (!BEFORE) {
        await newTabButton(page).click().catch(() => undefined)
        await page.waitForTimeout(600)
        if (await icon(page).isVisible()) {
          await icon(page).click()
          await page.waitForTimeout(300)
          await shot(run, `${pre}-pop-empty-380-${tone}`)
          await page.keyboard.press('Escape')
        }
      }
      // 鼠标悬停翻译：整页没开，指着第三段单按 ⇧，只翻这一段
      if (!BEFORE) {
        await go(page, URL)
        await page.evaluate(() => window.cnPlugins.setSettings('translate', { hover: 'shift' }))
        const w = (await web(page).locator('webview.on').boundingBox())!
        const r = await guest<{ x: number; y: number }>(page, `(() => { const b = document.getElementById('p2').getBoundingClientRect(); return { x: b.left + 30, y: b.top + 10 } })()`)
        await page.mouse.move(w.x + r.x, w.y + r.y, { steps: 4 })
        await page.evaluate(() => document.body.focus())
        await page.keyboard.press('Shift')
        await expect.poll(() => trCount(page), { timeout: 20_000 }).toBe(1)
        await expect.poll(() => guest(page, `document.querySelector('#p2 cn-tr')?.textContent ?? ''`), { timeout: 20_000 }).not.toContain('翻译中')
        await shot(run, `${pre}-hover-380-${tone}`)
        await page.evaluate(() => window.cnPlugins.setSettings('translate', { hover: 'off' }))
      }
      // 设置整页每一页
      await go(page, URL)
      await openPop(page)
      await pop(page).getByRole('button', { name: '翻译 设置' }).click()
      const set = page.getByRole('dialog', { name: '翻译', exact: true })
      await expect(set).toBeVisible()
      const names = BEFORE ? ['常规', '范围', '翻译服务', '快捷键', '关于'] : ['常规', '显示', '网页', '笔记', 'PDF', '选中的文字', '翻译服务', '缓存', '权限', '关于']
      for (const n of names) {
        if (tone === 'dark' && !['常规', '显示', '翻译服务'].includes(n)) continue
        await set.getByRole('navigation').getByRole('button', { name: n, exact: true }).click()
        await page.waitForTimeout(300)
        await shot(run, `${pre}-set-${names.indexOf(n)}-${tone}`, (await set.boundingBox())!)
      }
    } finally {
      await run.close()
    }
  })

for (const skin of ['sakura', 'ink'] as const)
  test(`翻译插件 · 未翻译 · ${skin}`, async () => {
    test.skip(BEFORE, '修前不截')
    test.setTimeout(120_000)
    const tone = skin === 'sakura' ? 'light' : 'dark'
    mkdirSync(DIR!, { recursive: true })
    const run = await launch(
      { 'a.md': '# a\n' },
      { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '100', CN_TR_FAKE_FAIL: 'claude=Claude Code 没答完：Invalid API key · Please run /login' },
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
      await page.evaluate(() => window.cnPlugins.setSettings('translate', { engineMode: 'pick', pick: 'claude' }))
      await go(page, URL)
      await openPop(page)
      await pop(page).getByRole('button', { name: /^翻译网页/ }).click()
      await expect(pop(page).locator('.ps-st')).toHaveText(/段未翻译/, { timeout: 20_000 })
      await away(page)
      await shot(run, `after-pop-fail-380-${tone}`)
    } finally {
      await run.close()
    }
  })

for (const skin of ['sakura', 'ink'] as const)
  test(`翻译插件 · 窄窗口的显示页 · ${skin}`, async () => {
    test.skip(BEFORE, '修前不截')
    test.setTimeout(120_000)
    const tone = skin === 'sakura' ? 'light' : 'dark'
    mkdirSync(DIR!, { recursive: true })
    const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1' }, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'a' } }))
    })
    const { page } = run
    try {
      // 用户报竖着折的那种：窗口 800 × 600、右栏网页开着，A 里设置是中间的标签，只剩三四百宽
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(800, 600))
      await page.waitForTimeout(600)
      await page.addStyleTag({ content: '[data-testid="toast"], .toast, .toasts { display: none !important }' })
      await go(page, URL)
      await openPop(page)
      await shot(run, `after-pop-narrow-${tone}`)
      await pop(page).getByRole('button', { name: /^译文样式/ }).click()
      await shot(run, `after-pop-style-narrow-${tone}`)
      await pop(page).getByRole('button', { name: '翻译 设置' }).click()
      const set = page.locator('.set')
      await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('常规')
      await set.getByRole('navigation').getByRole('button', { name: '显示', exact: true }).click()
      await page.waitForTimeout(400)
      await shot(run, `after-set-display-narrow-${tone}`, (await set.boundingBox())!)
    } finally {
      await run.close()
    }
  })
