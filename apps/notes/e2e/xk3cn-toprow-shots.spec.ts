/**
 * 地址栏那一排照 Chrome（task-xk3cn 做法 1）交付截图，只在给了 CN_SHOTS 时跑：编的网站（*.example 指到本机）、编的三个 Chrome 插件，
 * 和设计页「网页栏对标 Chrome」原型（demo/）同一个网页 roadtrip.example/winter-lake-loop；
 * 天青（浅）/ 深湖（深）× 右栏 380、窄栏 300、网页占满，外加收成一行、空网页（新标签页）。截的是网页那一组（.dgrp）。
 * CN_SHOTS_TAG=before / after 加在文件名前面（修前用开发版截、修后用这个分支截）。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { launch, rail, type Running, webMore, widenRight } from './app'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'

const DIR = process.env.CN_SHOTS
const TAG = process.env.CN_SHOTS_TAG ?? 'after'
test.skip(!DIR, '只在 CN_SHOTS 给了时截图')

/** 32×32 的插件图标：圆角方块 + 中间一个白点（和设计页「现在」图里那三个编的 Chrome 插件一样） */
function iconPng(rgb: [number, number, number]): Buffer {
  const W = 32
  const CRC = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Buffer) => {
    let c = 0xffffffff
    for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (t: string, d: Buffer) => {
    const l = Buffer.alloc(4)
    l.writeUInt32BE(d.length)
    const td = Buffer.concat([Buffer.from(t), d])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([l, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(W, 0)
  ihdr.writeUInt32BE(W, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const rows: Buffer[] = []
  for (let y = 0; y < W; y++) {
    const r = [0]
    for (let x = 0; x < W; x++) {
      const cx = Math.max(7 - x, 0, x - 24)
      const cy = Math.max(7 - y, 0, y - 24)
      if (cx * cx + cy * cy > 49) r.push(0, 0, 0, 0)
      else if ((x - 15.5) ** 2 + (y - 15.5) ** 2 <= 36) r.push(255, 255, 255, 255)
      else r.push(rgb[0], rgb[1], rgb[2], 255)
    }
    rows.push(Buffer.from(r))
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}
const EXTS: [string, [number, number, number]][] = [
  ['单词本', [47, 111, 222]],
  ['番茄钟', [224, 72, 62]],
  ['夜间模式', [74, 79, 90]],
]
const SITES: [string, string, string][] = [
  ['roadtrip.example', '冬季自驾路线：七天环湖', '#e0703a'],
  ['ml-notes.example', '注意力机制图解：一步一步看懂 Transformer', '#4f6bed'],
  ['brew.example', '手冲咖啡入门：水温、研磨和比例', '#8a5a3c'],
]
const favicon = (c: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${c}"/><circle cx="8" cy="8" r="3.2" fill="#fff"/></svg>`)

let server: Server
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]
    const s = SITES.find((x) => x[0] === host) ?? SITES[0]!
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const para = '这是一段编的正文，用来占位，看网页栏的样子。'.repeat(6)
    res.end(`<!doctype html><title>${s[1]}</title><link rel="icon" href="${favicon(s[2])}"><body style="margin:0;font:15px/1.7 -apple-system,'PingFang SC',sans-serif;color:#1d1d1f;background:#fff">
<div style="height:46px;border-bottom:1px solid #e5e5e5;display:flex;align-items:center;gap:10px;padding:0 20px"><span style="width:18px;height:18px;border-radius:5px;background:${s[2]}"></span><b style="font-size:14px">${s[0].replace('.example', '')}</b></div>
<main style="max-width:680px;margin:0 auto;padding:26px 24px"><h1 style="font-size:26px;line-height:1.3;margin:0 0 14px">${s[1]}</h1>
<div style="height:200px;border-radius:10px;background:linear-gradient(135deg,${s[2]}33,${s[2]}88);margin:0 0 18px"></div><p>${para}</p><p>${para}</p></main></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const wrapDir = mkdtempSync(join(tmpdir(), 'cn-toprow-shots-'))
  const wrap = join(wrapDir, 'wrap.cjs')
  writeFileSync(wrap, `const { app } = require('electron')\napp.commandLine.appendSwitch('host-resolver-rules', 'MAP *.example 127.0.0.1:${port}')\nrequire(${JSON.stringify(join(__dirname, '../out/main/index.js'))})\n`)
  process.env.CN_E2E_ARGS = wrap
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const group = async (page: Page) => (await page.locator('.dgrp').filter({ has: page.getByTestId('dtab-web') }).boundingBox())!

async function shot(run: Running, name: string, h = 220) {
  const r = await group(run.page)
  const x = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.min(h, Math.round(r.height)) }
  await run.page.evaluate(() => document.querySelectorAll('[data-testid="tooltip"]').forEach((e) => ((e as HTMLElement).style.display = 'none')))
  await run.page.waitForTimeout(300)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, x) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(x)).toPNG().toString('base64'), x)
  writeFileSync(join(DIR!, `${TAG}-${name}.png`), Buffer.from(b64, 'base64'))
}
const away = (page: Page) => page.mouse.move(700, 895)

for (const skin of ['sky', 'petrol'] as const)
  test(`地址栏那一排 · ${skin}`, async () => {
    test.setTimeout(240_000)
    mkdirSync(DIR!, { recursive: true })
    const tone = skin === 'sky' ? 'light' : 'dark'
    const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
    makeFakeChrome(chrome, [])
    for (const [name, rgb] of EXTS) installExtension(join(chrome, 'Default'), { name, action: { default_title: name, default_icon: { '32': 'icon.png' } } }, { 'icon.png': iconPng(rgb) })
    const run = await launch({ '冬季自驾行程.md': '---\nread-along: http://roadtrip.example/\n---\n# 冬季自驾行程\n\n编的一篇。\n' }, { CN_CHROME_ROOT: chrome }, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page } = run
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      const tabs = SITES.map(([h, ti], i) => ({ id: 'w' + i, url: i === 0 ? `http://${h}/winter-lake-loop` : `http://${h}/`, title: ti }))
      const fav = Object.fromEntries(SITES.map(([h, , c]) => [h, favicon(c)]))
      await page.evaluate(
        ([t, f]) => {
          localStorage.setItem('cn.webtabs', JSON.stringify({ tabs: t, active: 'w0', owners: {} }))
          localStorage.setItem('cn.favicons', JSON.stringify(f))
        },
        [tabs, fav] as const,
      )
      await page.reload()
      await page.locator('.vault b').waitFor()
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      await expect(web(page).getByRole('textbox', { name: '网址' })).toHaveValue(/roadtrip/, { timeout: 15_000 })
      await page.addStyleTag({ content: '[data-testid="toast"], .toast, .toasts { display: none !important }' })
      await webMore(page, '插件')
      const panel = page.getByRole('dialog', { name: '插件' })
      await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
      await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
      await pickImport(page)
      await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem')).toHaveCount(3)
      await page.keyboard.press('Escape')
      await away(page)
      await shot(run, `${tone}-380`)
      if (TAG === 'after') {
        // 查看网站信息、右键我们的一颗、拼图（我们的在前）
        await web(page).locator('.wrow1 .addr .ainfo').click()
        await shot(run, `${tone}-380-siteinfo`, 300)
        await page.keyboard.press('Escape')
        await web(page).locator('.wactions [data-plugin="translate"]').click({ button: 'right' })
        await shot(run, `${tone}-380-ctx`, 300)
        await page.keyboard.press('Escape')
        await web(page).locator('.wactions .puz').click()
        await shot(run, `${tone}-380-puzzle`, 360)
        await page.keyboard.press('Escape')
        await away(page)
      }
      // 收成一行
      await page.keyboard.press('Shift+Meta+Backslash')
      await page.waitForTimeout(400)
      await shot(run, `${tone}-380-fold`, 120)
      await page.keyboard.press('Shift+Meta+Backslash')
      await page.waitForTimeout(400)
      // 窄栏 300
      await widenRight(page, -80)
      await away(page)
      await shot(run, `${tone}-300`)
      await widenRight(page, 80)
      await away(page)
      // 网页占满
      const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
      await max.click()
      await page.waitForTimeout(900)
      await away(page)
      await shot(run, `${tone}-full`, 160)
      await max.click()
      await page.waitForTimeout(600)
      // 空网页（新标签页）
      await web(page).locator('.vt-new').click()
      await page.waitForTimeout(800)
      await away(page)
      await shot(run, `${tone}-380-newtab`)
    } finally {
      await run.close()
    }
  })
