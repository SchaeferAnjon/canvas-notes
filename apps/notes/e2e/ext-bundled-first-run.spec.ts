/**
 * 第一次启动随软件从商店自动装的插件不开介绍页（task-9ht1l）：真的沉浸式翻译、Global Speed 包，用假商店钥匙重新签成 crx，
 * 放在本机假商店（CN_CRX_URL），第一次启动的名单换成它们（CN_EXT_BUNDLED）。
 * 沉浸式翻译收到 onInstalled 的 install 会在右栏开一页英文介绍网页；随软件装的用户没点过安装，第一次起来发 chrome_update（lifecycle.ts），
 * 和从 Chrome 导入一样。装好、两个插件的后台都问过一次以后，右栏只有新标签页一页；插件照常能用（后台在跑，Global Speed、沉浸式翻译的网页脚本进网页）。
 * 内置浏览器分区的 https 全由本机假网页回答，不对外连。
 *
 * 跑法：CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures npx playwright test e2e/ext-bundled-first-run.spec.ts（没有真包就跳过）
 */
import { expect, type Page, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { launch, rail } from './app'
import { buildCrx, type FakeCrx, TEST_PUBLISHER_HASH } from './fake-crx'

const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const IT = 'immersive-translate-1.35.4'
const GS = 'global-speed-3.4.124'
test.skip(!FIX || !existsSync(join(FIX, IT)) || !existsSync(join(FIX, GS)), '没有 CN_EXT_FIXTURES（指到放着沉浸式翻译、Global Speed 真包的 ext-fixtures）：跳过')
test.setTimeout(5 * 60_000)

/** 插件文件夹打成假商店签的 crx（不带 Chrome 写的 _metadata） */
function crxOf(dir: string): FakeCrx {
  const files: Record<string, Buffer> = {}
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      const rel = relative(dir, p)
      if (rel === '_metadata') continue
      if (statSync(p).isDirectory()) walk(p)
      else files[rel] = readFileSync(p)
    }
  }
  walk(dir)
  return buildCrx(files)
}

let server: Server
let base: string
const crx = new Map<string, Buffer>()

test.beforeAll(async () => {
  const video = readFileSync(join(__dirname, 'fixtures', 'video.webm'))
  server = createServer((req, res) => {
    const p = (req.url ?? '/').split('?')[0]!
    const m = /^\/crx\/([a-p]{32})$/.exec(p)
    if (m) return crx.has(m[1]!) ? res.writeHead(200, { 'content-type': 'application/x-chrome-extension' }).end(crx.get(m[1]!)) : res.writeHead(204).end()
    if (p === '/video.webm') return res.writeHead(200, { 'content-type': 'video/webm', 'content-length': video.length }).end(video)
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const page = (t: string, b: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${t}</title><body style="margin:0;padding:16px">${b}</body></html>`
    if (p === '/video') return res.end(page('Lecture 3', `<video id="v" src="/video.webm" muted loop autoplay playsinline style="width:100%;aspect-ratio:16/9;background:#000"></video>`))
    res.end(page('The Quiet Lighthouse', '<p>For nearly a century, the lighthouse on Gull Point guided fishing boats through the narrow channel between the cliffs.</p>'))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = <T = unknown>(page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

test('第一次启动随软件装沉浸式翻译、Global Speed：不开介绍页，右栏只有新标签页一页；两个插件照常能用', async () => {
  const it = crxOf(join(FIX!, IT))
  const gs = crxOf(join(FIX!, GS))
  crx.set(it.id, it.crx)
  crx.set(gs.id, gs.crx)
  const run = await launch({ 'a.md': '# a\n' }, { CN_CRX_URL: `${base}/crx/{id}`, CN_EXT_BUNDLED: `${it.id},${gs.id}`, CN_STORE_TEST_ORIGIN: base, CN_STORE_TEST_PUBLISHER: TEST_PUBLISHER_HASH })
  const { app, page } = run
  try {
    // 内置浏览器分区的 https 全由本机假网页回答（介绍页要是开了，也是这里答的一页）
    await app.evaluate(({ session }) => {
      session.fromPartition('persist:web').protocol.handle('https', (req) => {
        const u = new URL(req.url)
        if (/\.(js|mjs|css|png|jpe?g|gif|webp|svg|ico|json|woff2?|ttf|map|wasm)$/i.test(u.pathname) || req.headers.get('accept')?.startsWith('application/json')) return new Response('', { status: 404 })
        return new Response(`<!doctype html><meta charset="utf-8"><title>${u.host}</title><p>本机假网页：${u.host}${u.pathname}</p>`, { headers: { 'content-type': 'text/html; charset=utf-8' } })
      })
    })
    // 装好：底栏那一格说一句（第一次启动自动装的插件是后台的事，偏好「提示按四类放」，task-vv9nd）
    await expect(page.getByRole('contentinfo').getByTestId('toast-bar')).toContainText('已安装', { timeout: 60_000 })
    // 两个插件的后台都起来问过一次（lifecycle.json 记下）再等一会儿：沉浸式翻译收到 install 时就在这时开介绍页
    await expect.poll(() => { try { return readFileSync(join(run.userData, 'web', 'ext-api', 'lifecycle.json'), 'utf8') } catch { return '' } }, { timeout: 60_000 }).toMatch(new RegExp(`${it.id}[\\s\\S]*${gs.id}|${gs.id}[\\s\\S]*${it.id}`))
    await page.waitForTimeout(5000)
    const pages = (await app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => w.getType() === 'webview').map((w) => w.getURL()))) as string[]
    expect(pages.filter((u) => /^https?:/.test(u))).toEqual([])
    if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await expect(web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')).toHaveCount(1)

    // 照常能用：两个插件的后台都在跑；Global Speed 的网页脚本（main.js）进了网页、接管了视频的播放速度
    //（它的 A / D / S 默认只在「快捷键可用的网站」里生效，本机网站要先在它的设置里加，chrome-ext-a.spec.ts 测那一段）；沉浸式翻译的内容脚本进了网页
    const running = (await app.evaluate(({ session }) => Object.values(session.fromPartition('persist:web').serviceWorkers.getAllRunning()).map((w) => w.scope))) as string[]
    expect(running.filter((u) => u.includes(it.id) || u.includes(gs.id))).toHaveLength(2)
    await go(page, `${base}/video`)
    await expect.poll(() => guest<string>(page, `String(Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate').set)`), { timeout: 10_000 }).not.toContain('[native code]')
    await go(page, `${base}/lighthouse`)
    await expect
      .poll(() => guest<number>(page, `[...document.querySelectorAll('*')].filter((e) => /immersive-translate/i.test(e.id + ' ' + e.tagName + ' ' + (typeof e.className === 'string' ? e.className : ''))).length`), { timeout: 20_000 })
      .toBeGreaterThan(0)
  } finally {
    await run.close()
  }
})
