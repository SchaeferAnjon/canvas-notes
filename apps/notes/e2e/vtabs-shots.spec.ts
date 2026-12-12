/**
 * 竖排标签条交付截图（task-xk3cn，只在给了 CN_SHOTS 时跑）：编的网站（*.example 指到本机）、编的标签名，和设计页原型同一组网页、同一组分组；
 * 天青（浅）/ 深湖（深）× 3 个和 20 个网页 × 右栏 380 和网页占满，收起 / 弹出 / 固定展开；分组列表、搜索、指着；
 * 外加一段鼠标移入弹出、移出收回的连续截图（CN_SHOTS/frames-<tone>/）。截的是网页那一组（.dgrp），和设计页「现在」图同一块。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { launch, rail, type Running, webMore } from './app'
import { installExtension, pickImport } from './fake-chrome-data'
import { makeFakeChrome } from './fake-chrome'

const DIR = process.env.CN_SHOTS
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

/** 和设计页原型（demo/sites.js）同一组编的网站 */
const SITES: [string, string, string][] = [
  ['ml-notes.example', '注意力机制图解：一步一步看懂 Transformer', '#4f6bed'],
  ['roadtrip.example', '冬季自驾路线：七天环湖', '#e0703a'],
  ['brew.example', '手冲咖啡入门：水温、研磨和比例', '#8a5a3c'],
  ['stats.example', '交叉验证到底在验证什么', '#1f9d6b'],
  ['garden.example', '阳台种番茄的十个问题', '#d64545'],
  ['typo.example', '中文排版的标点挤压', '#6b5bd6'],
  ['astro.example', '今晚能看到哪些行星', '#22324f'],
  ['bread.example', '天然酵母面包时间表', '#c9932e'],
  ['piano.example', '左手伴奏的三种织体', '#3c3c3c'],
  ['hike.example', '山径徒步装备清单', '#3f7d3a'],
  ['lang.example', '德语格的一张总表', '#d6a01e'],
  ['chem.example', '为什么冰会浮在水上', '#2a8fbd'],
  ['film.example', '长镜头的十个经典例子', '#b0306a'],
  ['math.example', '线性代数的几何直觉', '#5560c8'],
  ['cook.example', '一锅出的周末炖菜', '#d9622b'],
  ['map.example', '老城区步行地图', '#4b8f8c'],
  ['bird.example', '冬天城市里常见的鸟', '#7a9a2c'],
  ['paper.example', '怎么读一篇论文的第一层', '#8a4fbf'],
  ['run.example', '十公里配速表', '#e04a5f'],
  ['tea.example', '乌龙茶的焙火程度', '#9c6b2f'],
]
/** 20 个时的先后和分组（照原型）：学习、出行、做饭（做饭收起） */
const ORDER20 = [0, 3, 13, 17, 1, 9, 15, 2, 7, 14, 4, 5, 6, 8, 10, 11, 12, 16, 18, 19]
const GROUPS: { title: string; color: string; sites: number[]; collapsed: boolean }[] = [
  { title: '学习', color: 'blue', sites: [0, 3, 13, 17], collapsed: false },
  { title: '出行', color: 'green', sites: [1, 9, 15], collapsed: false },
  { title: '做饭', color: 'orange', sites: [2, 7, 14], collapsed: true },
]

const favicon = (c: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${c}"/><circle cx="8" cy="8" r="3.2" fill="#fff"/></svg>`)

let server: Server
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]
    const s = SITES.find((x) => x[0] === host) ?? SITES[0]!
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const para = '这是一段编的正文，用来占位，看网页栏和标签条的样子。'.repeat(6)
    const body = `<!doctype html><title>${s[1]}</title><link rel="icon" href="${favicon(s[2])}"><body style="margin:0;font:15px/1.7 -apple-system,'PingFang SC',sans-serif;color:#1d1d1f;background:#fff">
<div style="height:46px;border-bottom:1px solid #e5e5e5;display:flex;align-items:center;gap:10px;padding:0 20px"><span style="width:18px;height:18px;border-radius:5px;background:${s[2]}"></span><b style="font-size:14px">${s[0].replace('.example', '')}</b></div>
<main style="max-width:680px;margin:0 auto;padding:26px 24px"><h1 style="font-size:26px;line-height:1.3;margin:0 0 14px">${s[1]}</h1>
<div style="height:200px;border-radius:10px;background:linear-gradient(135deg,${s[2]}33,${s[2]}88);margin:0 0 18px"></div>
<p>${para}</p><p>${para}</p><p>${para}</p></main></body>`
    // 长镜头那一页一直在载入（标签上转圈）
    if (host === 'film.example') return void setTimeout(() => res.end(body), 120_000)
    res.end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  // 主进程加一个开关：*.example 指到本机这个编的网站
  const wrapDir = mkdtempSync(join(tmpdir(), 'cn-vtabs-shots-'))
  const wrap = join(wrapDir, 'wrap.cjs')
  writeFileSync(wrap, `const { app } = require('electron')\napp.commandLine.appendSwitch('host-resolver-rules', 'MAP *.example 127.0.0.1:${port}')\nrequire(${JSON.stringify(join(__dirname, '../out/main/index.js'))})\n`)
  process.env.CN_E2E_ARGS = wrap
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).locator('nav.vt')
const group = async (page: Page) => (await page.locator('.dgrp').filter({ has: page.getByTestId('dtab-web') }).boundingBox())!

async function shot(run: Running, name: string, rect?: { x: number; y: number; width: number; height: number }) {
  const r = rect ?? (await group(run.page))
  const x = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
  // 鼠标挪开后还在淡出的悬停提示不进图
  await run.page.evaluate(() => document.querySelectorAll('[data-testid="tooltip"]').forEach((e) => ((e as HTMLElement).style.display = 'none')))
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, x) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(x)).toPNG().toString('base64'), x)
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
}
const away = (page: Page) => page.mouse.move(700, 895)
async function hoverStrip(page: Page, y = 0.55) {
  const b = (await strip(page).boundingBox())!
  await page.mouse.move(b.x + 20, b.y + b.height * y)
  await expect(strip(page)).toHaveClass(/pop/)
  await page.waitForTimeout(400)
}
async function collapse(page: Page) {
  await away(page)
  await expect(strip(page)).not.toHaveClass(/wide/)
  await page.waitForTimeout(400)
}

for (const skin of ['sky', 'petrol'] as const)
  for (const n of [3, 20])
    test(`竖排标签 · ${skin} · ${n} 个网页`, async () => {
      test.setTimeout(240_000)
      const tone = skin === 'sky' ? 'light' : 'dark'
      const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
      makeFakeChrome(chrome, [])
      for (const [name, rgb] of EXTS) installExtension(join(chrome, 'Default'), { name, action: { default_title: name, default_icon: { '32': 'icon.png' } } }, { 'icon.png': iconPng(rgb) })
      const run = await launch(
        { '读书笔记.md': '# 读书笔记\n\n编的一篇笔记。\n', '冬季自驾行程.md': '---\nread-along: http://roadtrip.example/\n---\n# 冬季自驾行程\n\n编的一篇。\n' },
        { CN_CHROME_ROOT: chrome },
        (vault) => {
          const ud = join(dirname(vault), 'user-data')
          mkdirSync(ud, { recursive: true })
          writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
        },
      )
      const { page } = run
      try {
        await page.setViewportSize({ width: 1440, height: 900 })
        const order = n === 3 ? [0, 1, 2] : ORDER20
        const tabs = order.map((i) => ({ id: 'w' + i, url: `http://${SITES[i]![0]}/`, title: SITES[i]![1] }))
        const fav = Object.fromEntries(SITES.map(([h, , c]) => [h, favicon(c)]))
        await page.evaluate(
          ([t, f]) => {
            localStorage.setItem('cn.webtabs', JSON.stringify({ tabs: t, active: 'w1', owners: {} }))
            localStorage.setItem('cn.favicons', JSON.stringify(f))
          },
          [tabs, fav] as const,
        )
        await page.reload()
        await page.locator('.vault b').waitFor()
        await rail(page).getByRole('button', { name: '网页', exact: true }).click()
        await expect(web(page).locator('.wrow1 .adisp')).toContainText('冬季自驾', { timeout: 15_000 })
        await page.addStyleTag({ content: '[data-testid="toast"], .toast, .toasts { display: none !important }' })
        await webMore(page, '插件')
        const panel = page.getByRole('dialog', { name: '插件' })
        await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
        await page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /工作/ }).click()
        await pickImport(page)
        await expect(panel.getByRole('list', { name: '插件列表' }).getByRole('listitem')).toHaveCount(3)
        await page.keyboard.press('Escape')
        const k = `${tone}-${n}`
        if (n === 20) {
          // 三个组（照原型）；钢琴那一页在出声、长镜头那一页一直在载入
          for (const g of GROUPS) {
            const id = await page.evaluate((keys) => window.cnWeb.tabGroup({ op: 'create', keys }), g.sites.map((i) => 'w' + i))
            await page.evaluate(([id, g]) => window.cnWeb.tabGroup({ op: 'update', id: id as number, title: (g as (typeof GROUPS)[0]).title, color: (g as (typeof GROUPS)[0]).color }), [id, g] as const)
          }
          const sel = (i: number) => strip(page).locator(`.vt-tab[data-id="w${i}"] .vt-tl`)
          await hoverStrip(page)
          await sel(8).click()
          await sel(12).click()
          await sel(1).click()
          await expect.poll(() => run.app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => w.getURL().includes('piano.example')).length)).toBe(1)
          // 测试窗口不上屏时报不出「开始出声」：照主进程那一句发给界面，直到钢琴那一行出喇叭
          await expect
            .poll(async () => {
              await run.app.evaluate(({ BrowserWindow, webContents }) => {
                const w = webContents.getAllWebContents().find((x) => x.getURL().includes('piano.example'))!
                BrowserWindow.getAllWindows()[0]!.webContents.send('web:audio', { id: w.id, playing: true })
              })
              return strip(page).locator('.vt-tab[data-id="w8"] .vt-mute').count()
            })
            .toBe(1)
          const cook = await page.evaluate(() => window.cnWeb.tabGroups().then((gs) => gs.find((g) => g.title === '做饭')!.id))
          await page.evaluate((id) => window.cnWeb.tabGroup({ op: 'update', id, collapsed: true }), cook)
          await collapse(page)
          await strip(page).locator('.vt-list').evaluate((e) => (e.scrollTop = 0))
        }
        await collapse(page)
        await shot(run, `vt-${k}-380-collapsed`)
        await hoverStrip(page)
        // 指着当前那个：出 ×、配对小标
        const cur = strip(page).locator('.vt-tab.on')
        const cb = (await cur.boundingBox())!
        await page.mouse.move(cb.x + 60, cb.y + cb.height / 2)
        await page.waitForTimeout(250)
        await page.evaluate(() => document.querySelectorAll('[data-testid="tooltip"]').forEach((e) => ((e as HTMLElement).style.display = 'none')))
        await shot(run, `vt-${k}-380-pop`)
        await strip(page).getByRole('button', { name: '展开标签页' }).click()
        await away(page)
        await page.waitForTimeout(500)
        await shot(run, `vt-${k}-380-pinned`)
        await strip(page).getByRole('button', { name: '收起标签页' }).click()
        await collapse(page)
        if (n === 20) {
          // 分组列表（收起时点「标签页分组」）
          await strip(page).getByRole('button', { name: '标签页分组', exact: true }).click()
          await expect(page.getByRole('dialog', { name: '标签页分组' })).toBeVisible()
          await page.waitForTimeout(300)
          await shot(run, `vt-${k}-groups`)
          await page.keyboard.press('Escape')
          // 搜索「咖啡」：收起的组里那一个也找得到
          await strip(page).getByRole('button', { name: '标签页搜索' }).click()
          await page.keyboard.type('咖啡')
          await away(page)
          await page.waitForTimeout(400)
          await shot(run, `vt-${k}-search`)
          await page.keyboard.press('Escape')
          await collapse(page)
          // 改一组
          await hoverStrip(page, 0.3)
          await strip(page).getByRole('button', { name: '标签页分组 出行' }).click({ button: 'right' })
          await expect(page.getByRole('dialog', { name: '编辑组' })).toBeVisible()
          await page.waitForTimeout(300)
          await shot(run, `vt-${k}-edit`)
          await page.keyboard.press('Escape')
          await collapse(page)
          // 鼠标移入弹出、移出收回：连续截图（每 50 毫秒一张）
          const frames = join(DIR!, `frames-${tone}`)
          mkdirSync(frames, { recursive: true })
          const g = await group(page)
          const b = (await strip(page).boundingBox())!
          let f = 0
          const grab = async (count: number) => {
            for (let i = 0; i < count; i++) {
              await shot(run, `frames-${tone}/f${String(f++).padStart(3, '0')}`, g)
              await page.waitForTimeout(30)
            }
          }
          await grab(4)
          await page.mouse.move(b.x + 20, b.y + b.height * 0.5, { steps: 6 })
          await grab(16)
          await page.mouse.move(b.x + 120, b.y + b.height * 0.45, { steps: 6 })
          await grab(6)
          await page.mouse.move(b.x + 400, b.y + b.height * 0.5, { steps: 6 })
          await grab(16)
        }
        // 网页占满
        const max = page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
        await max.click()
        await page.waitForTimeout(900)
        await collapse(page)
        await shot(run, `vt-${k}-full-collapsed`)
        await strip(page).getByRole('button', { name: '展开标签页' }).click()
        await away(page)
        await page.waitForTimeout(500)
        await shot(run, `vt-${k}-full-pinned`)
        await strip(page).getByRole('button', { name: '收起标签页' }).click()
        await max.click()
        await page.waitForTimeout(600)
      } finally {
        await run.close()
      }
    })
