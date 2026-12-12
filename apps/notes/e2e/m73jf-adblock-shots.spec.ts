// 拦广告交付截图（task-m73jf）：编的网页 deeplearn.example（本机回放，不对外连）、编的统计和例外网站，浅色（樱花）、深色（墨夜）各一套，
// 右栏 380 宽和网页占满：小窗、暂停后的小窗、设置整页六页。和原型 proto.html 同尺寸并排比用。
// 跑法：CN_SHOTS=<目录> npx playwright test e2e/m73jf-adblock-shots.spec.ts
import { type ElectronApplication, expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail } from './app'

test.skip(!process.env.CN_SHOTS, '只在截图时跑')
test.setTimeout(240_000)

let server: Server
let base = ''
test.beforeAll(async () => {
  const ads = ['[Adblock Plus 2.0]', '! Title: 编的 EasyList', '/adframe/*$script', '##.ad-banner']
  for (let i = 0; i < 40_000; i++) ads.push(i % 2 ? `||ad${i}-net.example^` : `##.ad-unit-${i}`)
  const pri = ['[Adblock Plus 2.0]', '! Title: 编的 EasyPrivacy', '/track/pixel.gif']
  for (let i = 0; i < 21_000; i++) pri.push(`||tr${i}-metrics.example^`)
  const LISTS: Record<string, string> = { '/lists/easylist.txt': ads.join('\n'), '/lists/easyprivacy.txt': pri.join('\n'), '/lists/resources.json': '[]' }
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    if (u.pathname in LISTS) return res.writeHead(200, { 'content-type': 'text/plain' }).end(LISTS[u.pathname])
    res.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

/** 编的网页（同原型里那一页）：8 个广告脚本、4 个跟踪像素、3 个广告位 */
const ARTICLE = `<!doctype html><html lang="en"><title>Backpropagation, one step at a time</title>
<body style="font:17px/1.75 Georgia,serif;color:#2b1a1f;padding:26px 30px;max-width:760px;margin:0">
<div style="font:13px -apple-system,sans-serif;color:#6c5058">Chapter 2 · Calculus</div>
<h1 style="font-size:34px;line-height:1.2;margin:14px 0 6px">Backpropagation, one step at a time</h1>
<div style="font:13px -apple-system,sans-serif;color:#6c5058;margin-bottom:18px">By J. Rivera · Mar 3, 2026 · 9 min read</div>
<div class="ad-banner" style="height:60px;background:#fc0">Ad</div>
<p>Backpropagation is nothing more than the chain rule, applied over and over, from the loss back to every weight. Once you see it that way, the algorithm writes itself.</p>
<div class="ad-banner" style="height:60px;background:#fc0">Ad</div>
<div style="height:200px;border-radius:12px;background:linear-gradient(120deg,#c9d6f2,#e7d3ec 55%,#f3dfcf);margin:18px 0"></div>
<p>Each node stores two things on the forward pass: its output and the local derivative of that output with respect to its inputs. On the backward pass we multiply them together, edge by edge.</p>
<div class="ad-banner" style="height:60px;background:#fc0">Ad</div>
<p>That is why training is roughly twice the cost of inference: one sweep forward, one sweep back.</p>
${Array.from({ length: 8 }, (_, i) => `<script src="/adframe/a${i}.js"></script>`).join('')}
${Array.from({ length: 4 }, (_, i) => `<img src="/track/pixel.gif?i=${i}" width="1" height="1">`).join('')}
</body></html>`

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const icon = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="adblock"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '拦广告', exact: true })
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>

let app: ElectronApplication
async function shot(l: Locator, name: string) {
  const dir = process.env.CN_SHOTS!
  mkdirSync(dir, { recursive: true })
  await l.page().waitForTimeout(350)
  // 走窗口的 capturePage：网页（webview）里的内容也截进去（Playwright 的元素截图截不到它）
  const b = (await l.boundingBox())!
  const rect = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
  const b64 = await app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toPNG().toString('base64'), rect)
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

/** 编的统计（近 7 天，同原型的柱子）和例外网站、自定义规则（同原型） */
function seed(skin: string) {
  return (vault: string) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(join(ud, 'plugins', 'adblock'), { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    const now = Date.now()
    const day = (n: number) => {
      const d = new Date(now)
      const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12)
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
    }
    const per = [620, 980, 740, 1310, 1120, 860, 1272]
    const stats = Object.fromEntries(
      per.map((n, i) => {
        const tr = Math.round(n * 0.71)
        return [day(6 - i), { ads: n - tr, tracking: tr, sites: { 'tube.example': Math.round(n * 0.3), 'news.example': Math.round(n * 0.26), 'deeplearn.example': i === 6 ? 202 : 2 } }]
      }),
    )
    writeFileSync(join(ud, 'plugins', 'adblock', 'stats.json'), JSON.stringify(stats))
    writeFileSync(
      join(ud, 'plugins', 'state.json'),
      JSON.stringify({ enabled: {}, settings: { adblock: { allow: ['docs.example', 'bank.example'], allowAt: { 'docs.example': now - 3600_000, 'bank.example': new Date(new Date(now).getFullYear(), 11, 3, 10).getTime() }, custom: 'deeplearn.example##.newsletter-popup\ntube.example##.promo-shelf\n||ads.example^\n@@||docs.example^$document\n' } } }),
    )
  }
}

for (const skin of ['sakura', 'ink'] as const) {
  test(`拦广告截图（${skin === 'ink' ? '深色' : '浅色'}）`, async () => {
    const tone = skin === 'ink' ? 'dark' : 'light'
    const run = await launch({ 'a.md': '# a\n' }, { CN_ADBLOCK_BASE: `${base}/lists/` }, seed(skin))
    const { page } = run
    app = run.app
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      // deeplearn.example 由本机回放（https 走这里，规则还是从本机假服务器的 http 取）
      await app.evaluate(({ session }, html) => {
        session.fromPartition('persist:web').protocol.handle('https', (req) => {
          const u = new URL(req.url)
          if (u.pathname.startsWith('/adframe/')) return new Response('window.__ad = 1', { headers: { 'content-type': 'text/javascript' } })
          if (u.pathname.startsWith('/track/')) return new Response('', { headers: { 'content-type': 'image/gif' } })
          return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
        })
      }, ARTICLE)
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      const u = 'https://deeplearn.example/backprop'
      const addr = web(page).getByRole('textbox', { name: '网址' })
      await addr.fill(u)
      await addr.press('Enter')
      await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
      await expect(icon(page).getByTestId('badge-adblock')).toHaveText('12')
      await page.mouse.move(700, 600)

      // 右栏 380 宽：小窗
      await icon(page).click()
      await expect(pop(page).locator('.ab-kinds')).toContainText('隐藏的元素 · 3')
      await shot(web(page), `${tone}-380-popup`)
      // 暂停以后（不留底下那条提示，单截小窗）
      await pop(page).getByRole('button', { name: '在这个网站暂停' }).click()
      await expect(pop(page).getByRole('status')).toHaveText('在 deeplearn.example 已暂停')
      await expect.poll(() => guest(page, 'String(!!window.__ad)')).toBe('true')
      await shot(web(page), `${tone}-380-paused`)
      await shot(page.locator('body'), `${tone}-380-paused-window`)
      await pop(page).getByRole('button', { name: '在这个网站恢复' }).click()
      await expect.poll(() => guest(page, 'String(!!window.__ad)')).toBe('false')
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('adblock-toast')).toHaveCount(0, { timeout: 15_000 })

      // 隐藏页面上的元素…：指着网页上那张图，红框描出来、顶上一条「隐藏页面上的元素 · 取消」；Esc 不选
      await icon(page).click()
      await pop(page).getByRole('button', { name: '隐藏页面上的元素…' }).click()
      const wv = (await web(page).locator('webview.on').boundingBox())!
      const r = JSON.parse((await guest<string>(page, `JSON.stringify(document.querySelectorAll('div')[2].getBoundingClientRect())`))!)
      await page.waitForTimeout(300)
      await page.mouse.move(wv.x + r.x + 30, wv.y + r.y + 30)
      await page.mouse.move(wv.x + r.x + 60, wv.y + r.y + 40)
      await shot(web(page), `${tone}-380-pick`)
      await page.keyboard.press('Escape')

      // 网页占满
      await web(page).getByRole('button', { name: '更多', exact: true }).click()
      await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^网页占满/ }).click()
      await page.waitForTimeout(500)
      await icon(page).click()
      await expect(pop(page).locator('.ab-kinds')).toContainText('隐藏的元素 · 3')
      await shot(page.locator('body'), `${tone}-full-popup`)

      // 设置整页六页
      await pop(page).getByRole('button', { name: '拦广告 设置' }).click()
      const set = page.getByRole('dialog', { name: '拦广告', exact: true })
      for (const [name, id] of [['常规', 'general'], ['规则列表', 'lists'], ['自定义规则', 'custom'], ['例外网站', 'allow'], ['统计', 'stats'], ['关于', 'about']] as const) {
        await set.getByRole('navigation').getByRole('button', { name, exact: true }).click()
        await expect(set.getByTestId('settings-head').locator('h2')).toHaveText(name)
        if (id === 'stats') await expect(set.locator('.ab-bar')).toHaveCount(7)
        await shot(set, `${tone}-set-${id}`)
      }
    } finally {
      await run.close()
    }
  })
}
