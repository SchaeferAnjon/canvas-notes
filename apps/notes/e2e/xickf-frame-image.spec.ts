/**
 * 视频上框一块问、记进笔记的那张「我框的」图（task-xickf，用户 2026-12-09：「这个图片显示不完全」）：照用户的路径真点，
 * 框一块（框得比较高）、问一句、记进配对的那篇，回到文档看那张图：显示的高等于按原图比例算出来的高（不按普通图的 220 高裁），
 * 鼠标停在图上时「存在哪 · 在访达中显示」那一行在图下面，不盖住图；md 里写的还是 `![我框的](…)`，打开再保存文件不变。
 * CN_SHOTS=目录：顺手截交付页用的图（框之前的文档、悬停在图上）。视频站是本机假的（fixtures/fake-video.ts），AI 是假的。
 */
import { expect, type Page, test } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { dirname, join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { launch, openNote, pane, rail, waitSaved } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { pairWith } from './pair-web'

let server: Server
let base: string
test.beforeAll(async () => {
  ;({ server, base } = await startFakeVideoSite())
})
test.afterAll(() => server.close())
test.setTimeout(180_000)

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const askCard = (page: Page) => web(page).getByRole('dialog', { name: '问 AI' })
const NOTE = '看视频的笔记.md'
const md = (vault: string) => readFileSync(join(vault, NOTE), 'utf8')
const SHOTS = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
const look = (vault: string) => {
  if (!SHOTS) return
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sakura', frame: 'b', winBg: 'aurora' } }))
}

function guest(page: Page, code: string): Promise<unknown> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
}

test('视频上框一块问记进笔记：文档里那张图按原图比例整张显示、不裁；悬停时存在哪那一行在图下面、不盖住图', async () => {
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\n我先写的一句。\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_AI_FAKE_ASK_MS: '800', CN_VIDEO_TEST_ORIGIN: base }, look)
  const { page, vault, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '看视频的笔记')
    await pairWith(run, NOTE, `${base}/watch?v=${FAKE_VIDEO_ID}`)
    await pane(page).getByText('我先写的一句。').click()
    await page.keyboard.press('End')
    // 开视频，停在第 6 秒
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
    await addr.press('Enter')
    await expect(strip(page)).toBeVisible({ timeout: 15_000 })
    await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 6; v.pause(); return true })()`)
    await page.waitForTimeout(400)
    await pane(page).getByText('我先写的一句。').click()
    // 框一块：比较高的一块（放进文档按版心宽画，高会超过普通图的 220）
    await page.keyboard.press('Alt+KeyD')
    await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
    const wv = (await web(page).locator('webview.on').boundingBox())!
    const player = (await guest(page, `(() => { const b = document.getElementById('movie_player').getBoundingClientRect(); return [b.left, b.top, b.width, b.height] })()`)) as number[]
    await page.mouse.move(wv.x + player[0]! + 10, wv.y + player[1]! + 8)
    await page.mouse.down()
    await page.mouse.move(wv.x + player[0]! + player[2]! * 0.55, wv.y + player[1]! + player[3]! - 10, { steps: 8 })
    await page.mouse.up()
    const ask = askCard(page)
    await expect(ask).toBeVisible()
    await ask.getByRole('textbox', { name: '想问什么' }).fill('没太看懂这一块')
    await page.keyboard.press('Enter')
    await expect(ask.getByTestId('ak-answer').first()).toContainText('框里是', { timeout: 20_000 })
    await expect.poll(() => md(vault), { timeout: 15_000 }).toContain('### 没太看懂这一块')
    expect(md(vault)).toMatch(/!\[我框的\]\([^)]+\)/)
    await waitSaved(page)

    // 回到文档看那张图（关掉问框，鼠标先挪开）
    await page.keyboard.press('Escape')
    const img = pane(page).locator('.cm-image img').first()
    await img.scrollIntoViewIfNeeded()
    await page.mouse.move(5, 450)
    await expect.poll(() => img.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    const size = await img.evaluate((i) => {
      const im = i as HTMLImageElement
      const r = im.getBoundingClientRect()
      return { w: r.width, h: r.height, nw: im.naturalWidth, nh: im.naturalHeight, fit: getComputedStyle(im).objectFit }
    })
    const capture = async (name: string) => {
      if (!SHOTS) return
      const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
      writeFileSync(join(SHOTS, `${name}-${DARK ? 'dark' : 'light'}.png`), Buffer.from(b64, 'base64'))
    }
    await capture('f1')
    // 鼠标停在图上：「存在哪 · 在访达中显示」出来
    await img.hover()
    const tag = pane(page).locator('.cm-image-tag').first()
    await expect(tag).toBeVisible()
    const ib = (await img.boundingBox())!
    const tb = (await tag.boundingBox())!
    if (SHOTS) writeFileSync(join(SHOTS, `f-boxes-${DARK ? 'dark' : 'light'}.json`), JSON.stringify({ img: [ib.x, ib.y, ib.width, ib.height].map((v) => Math.round(v * 2)), tag: [tb.x, tb.y, tb.width, tb.height].map((v) => Math.round(v * 2)) }))
    await capture('f2')

    // 显示的高 = 显示的宽 × 原图的高 / 原图的宽（不裁）；这张框得高，按比例画出来比普通图的 220 高
    expect(Math.abs(size.h - (size.w * size.nh) / size.nw)).toBeLessThanOrEqual(1.5)
    expect(size.h).toBeGreaterThan(220)
    expect(size.fit).not.toBe('cover')
    // 「存在哪」那一行在图的下沿下面，不盖住图
    await expect(tag.locator('span')).toContainText('附件 / ')
    expect(tb.y).toBeGreaterThanOrEqual(ib.y + ib.height)
    // 只是看、悬停：文件没再变（记进来那一次已经提交了以后不再多出改动）
    const before = md(vault)
    await page.waitForTimeout(800)
    expect(md(vault)).toBe(before)

    // 截图时多截一组「普通图（粘贴的截图）」给用户定：现在按普通图的 220 高裁，和整张显示并排（整张是临时换上的样子，软件里没有这一套）
    if (SHOTS) {
      const src = /!\[我框的\]\(([^)]+)\)/.exec(md(vault))![1]!
      await page.evaluate(async (s) => {
        const cn = (window as unknown as { cn: { writeNote(p: string, t: string, prev: string): Promise<{ ok: boolean }> } }).cn
        await cn.writeNote('粘贴的截图.md', `# 粘贴的截图\n\n下面是粘贴进来的一张截图。\n\n![](${s})\n\n截图下面的一段字。\n`, '')
      }, src)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.send('files:changed'))
      await page.waitForTimeout(500)
      await openNote(page, '粘贴的截图')
      const plain = pane(page).locator('.cm-image img').first()
      await expect.poll(() => plain.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      await page.mouse.move(5, 450)
      await capture('p1')
      await page.addStyleTag({ content: '.doc .cm-image img { max-height: none !important; object-fit: contain !important; }' })
      await page.waitForTimeout(300)
      await capture('p2')
    }
  } finally {
    await run.close()
  }
})
