/**
 * Chrome 插件照用户的路走一整遍（task-d0gek 三条线合起来以后）：
 * 假 Chrome 资料夹里放沉浸式翻译和 Global Speed → 「⋯ › 插件 › 从Chrome导入」→ 网页栏那排出现两颗彩色图标（右栏默认 380 宽、拉宽各一张）
 * → 英文网页整页双语 → 划词 → 视频页按 A / D / S（图标上的速度小牌跟着变）→ Global Speed 捕获声音、调音高、放大音量。
 * 两条：
 * - 本机那条（平时、测试机全套都跑）：内置浏览器的 https 全由本机假网页回答（沉浸式翻译第一次装好开的新手教程页也是），不连外网；
 *   整页双语只测到「点了翻译、它弹出自己的新手提示」，划词不测。
 * - 联网那条（CN_EXT_REAL_NET=1）：真翻译（沉浸式翻译不登录就能用的那家）、它从网上开的新手教程页，整页双语和划词都测；交付截图用这条。
 * 真包只在本机：CN_EXT_FIXTURES 指到放插件包的文件夹，没有就两条都跳过。录网页声音那一步要真的媒体设备：CN_REAL_MEDIA=1，没有就只跳过那一步。
 * 网页都是本机假的（虚构的英文文章、自己生成的视频和 440 Hz 声音）。
 * CN_SHOTS=<文件夹> 时每一步截一张（交付页用）。
 */
import { expect, test, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running, webMore } from './app'
import { importDialog, pickImport } from './fake-chrome-data'
import { shotPart, shotTone, shotWindow } from './shots'

const FIX = process.env.CN_EXT_FIXTURES
const IT = { id: 'bpoadfkcbjbfhfodiogcnhhhpibjhbnh', dir: 'immersive-translate-1.35.4', version: '1.35.4' }
const GS = { id: 'jpbjcnkcffbooppibceonlgknpkniiff', dir: 'global-speed-3.4.124', version: '3.4.124' }
const ready = !!FIX && existsSync(join(FIX, IT.dir)) && existsSync(join(FIX, GS.dir))
const REAL_NET = process.env.CN_EXT_REAL_NET === '1'
const REAL_MEDIA = process.env.CN_REAL_MEDIA === '1'

let server: Server
let base: string

/** 440 Hz 的正弦波，30 秒 */
function toneWav(): Buffer {
  const rate = 22050
  const n = rate * 30
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2)
  return b
}

test.beforeAll(async () => {
  const video = readFileSync(join(__dirname, 'fixtures', 'video.webm'))
  const tone = toneWav()
  server = createServer((req, res) => {
    const p = (req.url ?? '/').split('?')[0]!
    if (p === '/video.webm') return res.writeHead(200, { 'content-type': 'video/webm', 'content-length': video.length }).end(video)
    if (p === '/tone.wav') return res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': tone.length }).end(tone)
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const page = (t: string, b: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${t}</title><body style="margin:0;padding:16px 20px;font:16px Georgia,serif;background:#fff;color:#111;max-width:640px"><h1 style="font-size:22px;margin:0 0 12px">${t}</h1>${b}</body></html>`
    if (p === '/lighthouse')
      return res.end(
        page(
          'The Quiet Lighthouse on Gull Point',
          `<p>For nearly a century, the lighthouse on Gull Point guided fishing boats through the narrow channel between the cliffs. Its keeper kept a careful log of every storm.</p>
          <p>In the winter of 1931, a fierce gale knocked out the main lamp for three nights, and the keeper turned the beam by hand until new glass arrived.</p>
          <h2 style="font-size:18px">A Village That Grew Around the Light</h2>
          <p>The small village below the cliffs grew into a busy harbor town, and the lighthouse became the symbol painted on every sign.</p>`,
        ),
      )
    if (p === '/video') return res.end(page('Lecture 3 · Linear Algebra', `<video id="v" src="/video.webm" muted loop autoplay playsinline style="width:100%;aspect-ratio:16/9;background:#000"></video>`))
    if (p === '/audio') return res.end(page('Lecture 5 · A video with sound', `<video id="v" src="/tone.wav" loop autoplay playsinline controls style="width:100%;height:60px"></video>`))
    res.end(page('Blank', '<p>Nothing here</p>'))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const bar = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })
const guest = <T = unknown>(page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
const wcId = (page: Page) => page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId())
const rate = (page: Page) => guest<number>(page, `document.querySelector('video')?.playbackRate ?? -1`)
const translated = (page: Page) => guest<number>(page, `document.querySelectorAll('.immersive-translate-target-wrapper').length`)
const overlayText = (page: Page) => guest<string>(page, `[...document.querySelectorAll('*')].filter((e) => e.shadowRoot).map((e) => e.shadowRoot.textContent).join(' ')`)

async function go(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

/** 焦点给网页，从主进程送一个真的按键（Playwright 的键盘进不了 webview） */
async function press(run: Running, key: string) {
  await run.app.evaluate(
    ({ webContents }, [id, k]) => {
      const wc = webContents.fromId(id as number)!
      wc.focus()
      wc.sendInputEvent({ type: 'keyDown', keyCode: k as string })
      wc.sendInputEvent({ type: 'char', keyCode: k as string })
      wc.sendInputEvent({ type: 'keyUp', keyCode: k as string })
    },
    [await wcId(run.page), key] as const,
  )
  await run.page.waitForTimeout(300)
}

async function openPopup(run: Running, name: RegExp) {
  const w = run.app.waitForEvent('window', { predicate: (p) => p.url().startsWith('chrome-extension://') })
  await bar(run.page).getByRole('button', { name }).click()
  const popup = await w
  await popup.waitForLoadState('domcontentloaded')
  return popup
}

/** 拖右栏左边的分隔条，拉宽 300 */
async function widen(page: Page) {
  const sep = (await page.getByRole('separator', { name: '拖动调整右栏宽度' }).boundingBox())!
  await page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
  await page.mouse.down()
  await page.mouse.move(sep.x - 150, sep.y + 300, { steps: 6 })
  await page.mouse.move(sep.x - 300, sep.y + 300, { steps: 6 })
  await page.mouse.up()
}

/** 本机那条：内置浏览器分区的 https 全由本机假网页回答（http 照常走，本机假网页在 http://127.0.0.1） */
async function offline(run: Running) {
  await run.app.evaluate(({ session }) => {
    const ses = session.fromPartition('persist:web')
    ses.protocol.handle('https', (req) => {
      const u = new URL(req.url)
      if (/\.(js|mjs|css|png|jpe?g|gif|webp|svg|ico|json|woff2?|ttf|map|wasm)$/i.test(u.pathname) || req.headers.get('accept')?.startsWith('application/json')) return new Response('', { status: 404 })
      return new Response(`<!doctype html><meta charset="utf-8"><title>${u.host}</title><p>本机假网页：${u.host}${u.pathname}</p>`, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    })
  })
}

async function walk(real: boolean) {
  const chrome = mkdtempSync(join(tmpdir(), 'cn-fake-chrome-'))
  mkdirSync(join(chrome, 'Default', 'Extensions'), { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '测试用户' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(chrome, 'Default', 'Preferences'), JSON.stringify({ extensions: { settings: {} } }))
  for (const x of [IT, GS]) cpSync(join(FIX!, x.dir), join(chrome, 'Default', 'Extensions', x.id, `${x.version}_0`), { recursive: true })
  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome, ...(REAL_MEDIA ? { CN_REAL_MEDIA: '1' } : {}) })
  const { page, app } = run
  const shots = real
  // 挂了的时候说清走到哪一步、各花了多久
  const t0 = Date.now()
  const steps: string[] = []
  const at = (what: string) => steps.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${what}`)
  try {
    if (!real) await offline(run)
    await app.evaluate(({ session }) => {
      const g = globalThis as unknown as { cnSwLog: string[] }
      g.cnSwLog = []
      session.fromPartition('persist:web').serviceWorkers.on('console-message', (_e, d) => g.cnSwLog.push(`${d.level} ${String(d.message).slice(0, 300)}`))
      session.fromPartition('persist:web').serviceWorkers.on('running-status-changed', (d) => g.cnSwLog.push(`status ${d.runningStatus} ${d.versionId}`))
    })
    if (shots) await shotTone(page)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await go(page, `${base}/lighthouse`)

    at('导入')
    // 1. ⋯ › 插件 › 从Chrome导入：两个都标「能用」
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    const pick = page.getByRole('menu', { name: '选 Chrome 用户' }).getByRole('menuitem', { name: /测试用户/ })
    await expect(pick.or(importDialog(page))).toBeVisible({ timeout: 30_000 })
    if (await pick.isVisible()) await pick.click()
    await pickImport(page)
    await expect(page.locator('.toast-cn')).toContainText('从 Chrome「测试用户」导入了 2 个扩展程序', { timeout: 30_000 })
    const list = panel.getByRole('list', { name: '插件列表' })
    await expect(list.getByRole('listitem', { name: /沉浸式翻译/ }).getByTestId('verdict')).toHaveText('能用')
    await expect(list.getByRole('listitem', { name: /Global Speed/ }).getByTestId('verdict')).toHaveText('能用')
    const itName = (await list.getByRole('listitem', { name: /沉浸式翻译/ }).getAttribute('aria-label'))!
    await list.getByRole('listitem', { name: /Global Speed/ }).scrollIntoViewIfNeeded()
    if (shots) await shotWindow(run, 'path-1-import')
    await page.keyboard.press('Escape')

    at('导入后不开新手教程')
    // 从 Chrome 导入的插件第一次起来收到的是 onInstalled 的 chrome_update，不是 install（task-hvl0d）：不再开新手教程那一页。
    // 等沉浸式翻译的后台问过一次（lifecycle.json 记下它）再看：没开新标签，还在文章
    await expect.poll(() => { try { return readFileSync(join(run.userData, 'web', 'ext-api', 'lifecycle.json'), 'utf8') } catch { return '' } }, { timeout: 30_000 }).toContain('bpoadfkcbjbfhfodiogcnhhhpibjhbnh')
    await page.waitForTimeout(3000)
    await expect(web(page).locator('[role=tab][data-tip*="immersivetranslate.com"]')).toHaveCount(0)
    await expect.poll(() => guest(page, 'location.pathname')).toBe('/lighthouse')

    at('网页栏那排')
    // 2. 网页栏那排：两颗彩色图标。右栏默认 380 宽、拉宽各一张
    const row = web(page).locator('.wrow1')
    expect(Math.round((await row.boundingBox())!.width)).toBe(380)
    // 380 宽时照设计页「网页栏对标 Chrome」做法 1（task-xk3cn）：地址框最窄 150、我们自己的彩色插件在前，Chrome 插件先收进拼图；
    // 拼图里两颗都在，名字和插件面板里同一个（照界面语言从插件的 _locales 取：中文界面是「沉浸式翻译」，不是英文名）
    await expect(bar(page).getByRole('button', { name: itName, exact: true })).toHaveCount(0)
    await bar(page).getByRole('button', { name: '插件', exact: true }).click()
    const puz = page.getByRole('dialog', { name: '插件' })
    await expect(puz.getByRole('menuitem', { name: itName, exact: true })).toBeVisible()
    await expect(puz.getByRole('menuitem', { name: /Global Speed/ })).toBeVisible()
    await page.keyboard.press('Escape')
    // 关标签时鼠标停在地址块上（悬停出 ×）：挪开再截
    await page.mouse.move(700, 600)
    await page.waitForTimeout(400)
    if (shots) await shotPart(row, 'path-2-row-380')
    await widen(page)
    await expect.poll(async () => Math.round((await row.boundingBox())!.width)).toBeGreaterThan(600)
    // 拉宽以后两颗露在外面
    await expect(bar(page).getByRole('button', { name: itName, exact: true })).toBeVisible()
    await expect(bar(page).getByRole('button', { name: /Global Speed/ })).toBeVisible()
    if (shots) await shotPart(row, 'path-3-row-wide')

    at('点翻译')
    // 3. 整页双语：小窗里点「翻译」，它先弹自己的新手提示，关掉后整页翻完
    const pop = await openPopup(run, /^沉浸式翻译/)
    await pop.locator('#translate-button').waitFor({ timeout: 20_000 })
    await pop.locator('#translate-button').click()
    if (!pop.isClosed()) await pop.close()
    await expect.poll(() => overlayText(page), { timeout: 20_000 }).toMatch(/悬浮球|Token/)
    if (real) {
      const box = (await page.locator('.right.web webview.on').boundingBox())!
      for (let k = 0; k < 3 && (await translated(page)) < 4; k++) {
        const x = await guest<{ x: number; y: number } | null>(page, `(() => { for (const h of document.querySelectorAll('*')) { if (!h.shadowRoot) continue; for (const el of h.shadowRoot.querySelectorAll('[class*=close]')) { const r = el.getBoundingClientRect(); if (r.width > 4 && r.width < 80) return { x: r.left + r.width / 2, y: r.top + r.height / 2 } } } return null })()`)
        if (x) await page.mouse.click(box.x + x.x, box.y + x.y)
        await page.waitForTimeout(1500)
      }
      await expect.poll(() => translated(page), { timeout: 40_000 }).toBeGreaterThanOrEqual(4)
      expect(await guest<string>(page, 'document.body.innerText')).toMatch(/灯塔/)
      if (shots) await shotWindow(run, 'path-4-translated')

      // 4. 划词：拖选第一段，点旁边的小图标，出译文
      const p = await guest<{ x: number; y: number; w: number }>(page, `(() => { const r = document.querySelector('p').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width } })()`)
      await page.mouse.move(box.x + p.x + 2, box.y + p.y + 6)
      await page.mouse.down()
      await page.mouse.move(box.x + p.x + p.w * 0.6, box.y + p.y + 26, { steps: 10 })
      await page.mouse.up()
      const btn = `(() => { const h = document.getElementById('immersive-translate-selection-translation-button'); const el = h && h.shadowRoot && h.shadowRoot.querySelector('button, .imt-selection-translation-button'); if (!el) return null; const r = el.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })()`
      await expect.poll(() => guest(page, btn), { timeout: 10_000 }).not.toBeNull()
      const pt = (await guest<{ x: number; y: number }>(page, btn))!
      await page.mouse.click(box.x + pt.x, box.y + pt.y)
      await expect.poll(() => overlayText(page), { timeout: 30_000 }).toMatch(/世纪/)
      if (shots) await shotWindow(run, 'path-5-selection')
    }

    at('Global Speed 设置页')
    // 5. 视频：Global Speed 的快捷键只在它设置里「快捷键可用的网站」里的网站上管用（它自己的规矩），先把本机这个网站加进去
    await bar(page).getByRole('button', { name: /Global Speed/ }).click({ button: 'right' })
    await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '设置' }).click()
    const opt = `webview[src="chrome-extension://${GS.id}/options.html"]`
    const inOpt = <T,>(code: string) => page.evaluate(([s, c]) => (document.querySelector(s!) as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c!), [opt, code]) as Promise<T>
    await expect.poll(() => inOpt<boolean>(`[...document.querySelectorAll('button')].some((b) => b.innerText.startsWith('URL 条件'))`), { timeout: 15_000 }).toBe(true)
    await inOpt(`[...document.querySelectorAll('button')].find((b) => b.innerText.startsWith('URL 条件')).click(), true`)
    await page.waitForTimeout(500)
    await inOpt(`[...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === '创建').at(-1).click(), true`)
    await page.waitForTimeout(300)
    await inOpt(`(() => { const i = [...document.querySelectorAll('input[type=text]')].at(-1); i.focus(); i.select(); return true })()`)
    const optId = await page.evaluate((s) => (document.querySelector(s) as unknown as { getWebContentsId(): number }).getWebContentsId(), opt)
    await app.evaluate(({ webContents }, [id, text]) => {
      const wc = webContents.fromId(id as number)!
      for (const ch of text as string) wc.sendInputEvent({ type: 'char', keyCode: ch })
    }, [optId, base] as const)
    await expect.poll(() => inOpt<string>(`chrome.storage.local.get('g:keybindsUrlCondition').then((r) => JSON.stringify(r))`), { timeout: 10_000 }).toContain(base)

    at('视频 A / D / S')
    await go(page, `${base}/video`)
    await page.waitForTimeout(1000)
    const badge = bar(page).getByRole('button', { name: /Global Speed/ }).locator('.badge')
    expect(await rate(page)).toBe(1)
    for (const [k, want] of [['d', 1.1], ['d', 1.2], ['d', 1.3], ['a', 1.2], ['s', 1], ['s', 1.2]] as const) {
      await press(run, k)
      await expect.poll(() => rate(page), { message: `按 ${k.toUpperCase()}` }).toBeCloseTo(want, 5)
    }
    await expect(badge).toHaveText('1.20')
    if (shots) await shotWindow(run, 'path-6-video-speed')
    if (shots) await shotPart(row, 'path-6-row-badge')

    if (REAL_MEDIA) {
      at('声音')
      // 6. 声音：小窗里「捕获音频」，隐藏页面拿到这一页的声音在放；音高 5、音量 3
      await go(page, `${base}/audio`)
      await guest(page, `document.getElementById('v').play(), true`)
      const gs = await openPopup(run, /Global Speed/)
      await gs.waitForTimeout(1500)
      // 中间还开着它的设置页：插件眼里的当前标签是右栏这一页（刚在右栏打了网址）
      expect(await gs.evaluate(async () => ((await (globalThis as unknown as { chrome: { tabs: { query(q: unknown): Promise<{ url: string }[]> } } }).chrome.tabs.query({ active: true, currentWindow: true }))[0]?.url ?? ''))).toBe(`${base}/audio`)
      await gs.mouse.click(193, 14)
      await expect(gs.getByText('捕获音频', { exact: true })).toBeVisible()
      await gs.getByText('捕获音频', { exact: true }).click()
      const offscreen = () => app.evaluate(({ webContents }, id) => webContents.getAllWebContents().find((w) => w.getURL() === `chrome-extension://${id}/offscreen.html`)?.isCurrentlyAudible() ?? null, GS.id)
      await expect.poll(offscreen, { timeout: 10_000 }).toBe(true)
      const inputs = gs.locator('input[type=text], input:not([type])')
      await inputs.nth(0).fill('5')
      await inputs.nth(0).press('Enter')
      await inputs.nth(1).fill('3')
      await inputs.nth(1).press('Enter')
      await gs.waitForTimeout(1000)
      if (shots && process.env.CN_SHOTS) await gs.screenshot({ path: join(process.env.CN_SHOTS, `path-7-gs-audio${process.env.CN_SHOT_TONE === 'dark' ? '-dark' : ''}.png`) })
      expect(await offscreen()).toBe(true)
    }
  } catch (e) {
    console.log(`[chrome-ext-path ${real ? '联网' : '本机'}] 挂在这一步之后：\n${steps.join('\n')}`)
    console.log('SWLOG', JSON.stringify(await app.evaluate(() => (globalThis as unknown as { cnSwLog: string[] }).cnSwLog.filter((l) => !/commands\.getAll|\(result\)|tabs\.onUpdated/.test(l))).catch(() => []), null, 1))
    throw e
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
}

test('照用户的路走一整遍（本机，不连外网）：从 Chrome 导入沉浸式翻译和 Global Speed → 两颗彩色图标 → 点翻译出它的新手提示 → 视频 A / D / S →（CN_REAL_MEDIA=1）调音高、放大音量', async () => {
  test.skip(!ready, '要 CN_EXT_FIXTURES（两个真包）')
  test.setTimeout(4 * 60_000)
  await walk(false)
})

test('照用户的路走一整遍（联网，CN_EXT_REAL_NET=1）：从 Chrome 导入 → 两颗彩色图标 → 整页双语 → 划词 → 视频 A / D / S →（CN_REAL_MEDIA=1）调音高、放大音量', async () => {
  test.skip(!ready || !REAL_NET, '要 CN_EXT_FIXTURES（两个真包）和 CN_EXT_REAL_NET=1')
  test.setTimeout(5 * 60_000)
  await walk(true)
})
