// 框一块问的问框放到视频左边（task-h89x0，用户在设计页 relay-from-dage/问框和截图/问框设计/ 选做法 1：「放到视频左边吧」，
// 另定「你问的那句只在头上留一句」「输入框默认 3 行」）。以前问框挤在视频下面：窗口 1440×900、右栏占一半时只剩 246 高，
// 回答区 71 高，刚答出来一行正文都看不见。现在：问框开在网页栏左边外 8、宽 480、上沿对齐视频上沿、尖角对着框的中间，不盖视频；
// 问出去长到网页栏底，长回答在问框里滚；头压成一行，标题就是问的那句，第一问不再重复气泡；记进笔记照旧。
// 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）；视频站是本机假的（fixtures/fake-video.ts）。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, openNote, pane, rail, waitSaved } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

let server: Server
let base: string
test.beforeAll(async () => {
  ;({ server, base } = await startFakeVideoSite())
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const askCard = (page: Page) => web(page).getByRole('dialog', { name: '问 AI' })
const NOTE = '看视频的笔记.md'
const guest = (page: Page, code: string): Promise<unknown> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

/** 视频在窗口里的位置 */
async function videoRect(page: Page) {
  const wv = (await web(page).locator('webview.on').boundingBox())!
  const r = (await guest(page, `(() => { const b = document.getElementById('movie_player').getBoundingClientRect(); return [b.left, b.top, b.width, b.height] })()`)) as number[]
  return { x: wv.x + r[0]!, y: wv.y + r[1]!, w: r[2]!, h: r[3]! }
}

async function frameOne(page: Page) {
  await page.keyboard.press('Alt+KeyD')
  await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
  const v = await videoRect(page)
  await page.mouse.move(v.x + v.w * 0.42, v.y + v.h * 0.3)
  await page.mouse.down()
  await page.mouse.move(v.x + v.w * 0.75, v.y + v.h * 0.72, { steps: 6 })
  await page.mouse.up()
  await expect(askCard(page)).toBeVisible()
}

test('问框在视频左边：480 宽、上沿对齐视频、尖角对着框，不盖视频；输入框 3 行；问出去头上只一句、长到栏底、长回答在框里滚；记进笔记照旧', async () => {
  test.setTimeout(150_000)
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\n我先写的一句。\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '60', CN_AI_FAKE_ASK_MS: '300', CN_VIDEO_TEST_ORIGIN: base })
  const { page, vault } = run
  const md = () => (existsSync(join(vault, NOTE)) ? readFileSync(join(vault, NOTE), 'utf8') : '')
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '看视频的笔记')
    await pane(page).getByText('我先写的一句。').click()
    await page.keyboard.press('End')
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
    await addr.press('Enter')
    await expect(strip(page)).toBeVisible({ timeout: 15_000 })
    await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 6; v.pause(); return true })()`)
    await page.waitForTimeout(400)
    await pane(page).getByText('我先写的一句。').click()
    await frameOne(page)
    const ask = askCard(page)

    // 摆在哪：网页栏左边外 8、宽 480、上沿和视频上沿齐，整个在窗口里，不盖视频
    const panel = (await web(page).boundingBox())!
    const v = await videoRect(page)
    let a = (await ask.boundingBox())!
    expect(Math.round(a.width)).toBe(480)
    expect(Math.round(panel.x - (a.x + a.width))).toBe(8)
    expect(Math.abs(a.y - Math.max(v.y, (await web(page).locator('webview.on').boundingBox())!.y))).toBeLessThan(2)
    expect(a.x).toBeGreaterThanOrEqual(0)
    expect(a.x + a.width).toBeLessThanOrEqual(v.x)
    // 问框真的在最上面（盖在中间那栏上，没被右栏那一格截掉）：四个角点下去都是问框
    const onTop = await ask.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [
        [r.left + 20, r.top + 20],
        [r.right - 20, r.top + 20],
        [r.left + 20, r.bottom - 20],
        [r.right - 20, r.bottom - 20],
      ].every(([x, y]) => el.contains(document.elementFromPoint(x!, y!)))
    })
    expect(onTop).toBe(true)
    // 尖角在右边、对着框的中间（框在视频高的 30%–72%，中间 51%）
    const tip = await ask.evaluate((el) => {
      const s = getComputedStyle(el, '::before')
      return { right: s.right, top: parseFloat(s.top) }
    })
    expect(tip.right).toBe('-6px')
    expect(Math.abs(a.y + tip.top + 6 - (v.y + v.h * 0.51))).toBeLessThan(3)

    // 输入框默认 3 行（13/1.5 一行 19.5），光标在里面；打满了长到 10 行为止
    const input = ask.getByRole('textbox', { name: '想问什么' })
    await expect(input).toBeFocused()
    expect(Math.round((await input.boundingBox())!.height)).toBe(59)
    await input.fill(Array.from({ length: 14 }, (_, i) => `第 ${i + 1} 行`).join('\n'))
    expect(Math.round((await input.boundingBox())!.height)).toBe(195)
    await input.fill('')

    // 问一句：头压成一行，标题就是问的那句（不带「你问：」），第一问下面不再重复气泡
    await page.keyboard.type('这两个箭头为什么能定整个网格？')
    await page.keyboard.press('Enter')
    const clip = page.getByTestId('clip-ask')
    await expect(clip).toBeVisible()
    await clip.getByRole('menuitem', { name: /保存到当前笔记/ }).click()
    const ans = ask.getByTestId('ak-answer').first()
    await expect(ans).toContainText('任何向量都是它俩的组合', { timeout: 15_000 })
    await expect(ask.getByTestId('ak-title')).toHaveText('这两个箭头为什么能定整个网格？')
    await expect(ask).not.toContainText('你问：')
    await expect(ask.locator('.ak-q')).toHaveCount(0)
    expect(Math.round((await ask.locator('.ak-thumb').boundingBox())!.height)).toBe(36)

    // 问出去长到网页栏下沿；上沿不动
    a = (await ask.boundingBox())!
    expect(Math.abs(a.y + a.height - (panel.y + panel.height))).toBeLessThan(2)
    const log = ask.getByRole('log', { name: '回答' })
    expect((await log.boundingBox())!.height).toBeGreaterThan(400)

    // 记进笔记照旧：问的那句和回答写进开着的这篇
    await expect(ask.getByRole('button', { name: /已记进《看视频的笔记》/ })).toBeVisible()
    await waitSaved(page)
    await expect.poll(md, { timeout: 15_000 }).toContain('这两个箭头为什么能定整个网格？')
    expect(md()).toContain('任何向量都是它俩的组合')

    // 接着问几句，回答比回答区长：问框不撑出窗口，回答在框里滚；第二问起有气泡
    for (const q of ['那三维呢？', '换个说法讲一遍？', '再举个例子？']) {
      await input.fill(q)
      await input.press('Enter')
      await expect(ask.locator('.ak-q').last()).toHaveText(q)
      await expect(ask.getByTestId('ak-ans-acts')).toBeVisible({ timeout: 15_000 })
    }
    a = (await ask.boundingBox())!
    expect(a.y + a.height).toBeLessThanOrEqual(panel.y + panel.height + 1)
    const sc = await log.evaluate((el) => ({ h: el.scrollHeight, c: el.clientHeight }))
    expect(sc.h).toBeGreaterThan(sc.c)
    await log.hover()
    await page.mouse.wheel(0, -2000)
    await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBe(0)
    // 下面还有字：回答区下沿渐隐；滚到底就不隐
    await expect(log).toHaveClass(/\bmore\b/)
    await page.mouse.wheel(0, 3000)
    await expect.poll(() => log.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2)).toBe(true)
    await expect(log).not.toHaveClass(/\bmore\b/)
    // 输入框一直在问框底下看得见
    const ib = (await ask.getByTestId('ak-in').boundingBox())!
    expect(ib.y + ib.height).toBeLessThanOrEqual(a.y + a.height)
    await expect.poll(md, { timeout: 15_000 }).toContain('再举个例子？')

    // 「已记进《…》」点了：中间是那篇；问框盖着中间栏，答完了就收起，不挡着那篇
    await ask.getByRole('button', { name: /已记进/ }).click()
    await expect(page.getByTestId('tab-on')).toContainText('看视频的笔记')
    await expect(ask).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('网页栏占满、旁边放不下：退回视频下面（宽 = 栏宽减 24，最多 640），不盖视频；问出去网页滚到视频顶、问框长到栏底', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\n我先写的一句。\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '60', CN_AI_FAKE_ASK_MS: '300', CN_VIDEO_TEST_ORIGIN: base })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '看视频的笔记')
    await pane(page).getByText('我先写的一句。').click()
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
    await addr.press('Enter')
    await expect(strip(page)).toBeVisible({ timeout: 15_000 })
    // 视频上面加 80 的站头（同真 YouTube，问出去以后要滚掉它）；播放器 640 宽（网站在宽窗口里不把视频铺满）
    await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 6; v.pause(); const h = document.createElement('div'); h.style.height = '80px'; document.body.prepend(h); document.getElementById('movie_player').style.width = '640px'; document.body.style.minHeight = '2000px'; return true })()`)
    // 网页栏占满整个窗口：左边没地方
    await page.getByRole('button', { name: '占满：网页' }).first().click()
    await expect(page.getByTestId('max-hint')).toBeVisible()
    await page.waitForTimeout(400)
    const panel = (await web(page).boundingBox())!
    expect(panel.x - 8).toBeLessThan(488)
    await frameOne(page)
    const ask = askCard(page)
    let a = (await ask.boundingBox())!
    let v = await videoRect(page)
    expect(await ask.evaluate((el) => el.classList.contains('tip-up'))).toBe(true)
    expect(Math.round(a.width)).toBe(Math.min(640, Math.round(panel.width) - 24))
    expect(a.x).toBeGreaterThanOrEqual(panel.x + 11)
    expect(a.x + a.width).toBeLessThanOrEqual(panel.x + panel.width - 11)
    expect(a.y).toBeGreaterThanOrEqual(v.y + v.h + 4)
    // 输入框照样 3 行
    expect(Math.round((await ask.getByRole('textbox', { name: '想问什么' }).boundingBox())!.height)).toBe(59)
    // 问出去：网页滚到视频上沿贴网页顶，问框贴着视频下沿下面 10、长到栏底
    await ask.getByRole('textbox', { name: '想问什么' }).press('Enter')
    const clip = page.getByTestId('clip-ask')
    await expect(clip).toBeVisible()
    await clip.getByRole('menuitem', { name: /保存到当前笔记/ }).click()
    await expect(ask.getByTestId('ak-answer').first()).toContainText('任何向量都是它俩的组合', { timeout: 15_000 })
    const wv = (await web(page).locator('webview.on').boundingBox())!
    await expect.poll(async () => Math.round((await videoRect(page)).y - wv.y)).toBe(0)
    v = await videoRect(page)
    await expect.poll(async () => Math.round((await ask.boundingBox())!.y - (v.y + v.h))).toBe(10)
    a = (await ask.boundingBox())!
    expect(Math.abs(a.y + a.height - (panel.y + panel.height - 8))).toBeLessThan(2)
  } finally {
    await run.close()
  }
})
