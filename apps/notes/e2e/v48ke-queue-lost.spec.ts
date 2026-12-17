/**
 * AI 在答时打的话不能丢（task-v48ke，全套里「视频框一块问」排着的那句偶尔不见了）。专门卡时刻：
 * - 视频问框选完「记到哪」，配对还在写时就点回输入框接着打：焦点不许被交给视频，字和回车都落在输入框；
 * - 第一问收尾前后各一百多毫秒按回车：每一句最后都问了、都记进笔记；
 * - 排着的那句轮到时，输入框里正打着的下一句不动、焦点不动（视频问框、AI 对话、读 PDF 的旁支）。
 * 一律无头（CN_E2E=1）、假 AI、假视频网站、临时库
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, openAi, openNote, pane, rail, type Running, sendButton, tabOn } from './app'
import { LECTURE } from './fixtures/pdf'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

const NOTE = '看视频的笔记.md'
let server: Server
let base: string
test.beforeAll(async () => {
  ;({ server, base } = await startFakeVideoSite())
})
test.afterAll(() => server.close())

const readAi = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const card = (page: Page) => web(page).getByRole('dialog', { name: '问 AI' })
const input = (page: Page) => card(page).getByRole('textbox', { name: '想问什么' })
const guest = (page: Page, code: string): Promise<unknown> => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
const inInput = (page: Page) => input(page).evaluate((el) => document.activeElement === el)

/** 开假视频、框一块，问框出来；问一次答 ms 毫秒 */
async function boxed(ms: number): Promise<Running> {
  const run = await launch({ [NOTE]: '# 看视频的笔记\n\n我先写的一句。\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '60', CN_AI_FAKE_ASK_MS: String(ms), CN_VIDEO_TEST_ORIGIN: base })
  const { page } = run
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
  await openNote(page, '看视频的笔记')
  await pane(page).getByText('我先写的一句。').click()
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
  await addr.press('Enter')
  await expect(web(page).getByRole('region', { name: '视频条' })).toBeVisible({ timeout: 15_000 })
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 6; v.pause(); return true })()`)
  await page.waitForTimeout(400)
  await pane(page).getByText('我先写的一句。').click()
  await page.keyboard.press('Alt+KeyD')
  await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
  const wv = (await web(page).locator('webview.on').boundingBox())!
  await page.mouse.move(wv.x + 40, wv.y + 30)
  await page.mouse.down()
  await page.mouse.move(wv.x + 200, wv.y + 120, { steps: 6 })
  await page.mouse.up()
  await expect(card(page)).toBeVisible()
  return run
}
const pickNote = async (page: Page) => {
  await expect(page.getByTestId('clip-ask')).toBeVisible()
  await page.getByTestId('clip-ask').getByRole('menuitem', { name: /保存到当前笔记/ }).click()
}
/** 问框里问过的话（第一问在头上的标题里） */
const asked = async (page: Page) => [await card(page).getByTestId('ak-title').innerText(), ...(await card(page).locator('.ak-q').allInnerTexts())]

test('视频问框：选完「保存到当前笔记」，配对还在写时就打下一句，焦点留在输入框，字和回车都不落到视频上', async () => {
  test.setTimeout(120_000)
  const run = await boxed(4000)
  const { page } = run
  try {
    // 写配对慢 600 毫秒：软件写完才把焦点交给视频，这中间用户已经点回输入框在打字
    await run.app.evaluate(({ ipcMain }) => {
      const all = (ipcMain as unknown as { _invokeHandlers: Map<string, (...a: unknown[]) => unknown> })._invokeHandlers
      const was = all.get('note:write')!
      all.set('note:write', async (...a) => (await new Promise((r) => setTimeout(r, 600)), was(...a)))
    })
    await guest(page, `(() => { window.__keys = []; addEventListener('keydown', (e) => __keys.push(e.key), true); return true })()`)
    await input(page).press('Enter')
    await pickNote(page)
    await input(page).click()
    await page.keyboard.type('abcdefghijklmnopqrst', { delay: 60 })
    await page.keyboard.press('Enter')
    await expect(card(page).getByTestId('ak-queued')).toHaveText(/排队中：abcdefghijklmnopqrst/)
    expect(await guest(page, '__keys')).toEqual([])
    await expect(card(page).locator('.ak-q').last()).toHaveText('abcdefghijklmnopqrst', { timeout: 30_000 })
  } finally {
    await run.close()
  }
})

test('视频问框：第一问收尾前后各一百多毫秒按回车，每一句都问了、都记进笔记', async () => {
  test.setTimeout(240_000)
  const MS = 500
  const run = await boxed(MS)
  const { page, vault } = run
  try {
    await input(page).press('Enter')
    await pickNote(page)
    await expect(card(page).getByText('已记进《看视频的笔记》')).toBeVisible({ timeout: 15_000 })
    // 先量一问从回车到答完多久，再围着它卡
    const answered = (n: number) => expect(card(page).getByTestId('ak-answer')).toHaveCount(n, { timeout: 30_000 })
    const idle = () => expect(card(page).getByRole('button', { name: '问', exact: true })).toBeVisible({ timeout: 30_000 })
    await input(page).click()
    await page.keyboard.insertText('量一下')
    const t0 = Date.now()
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => !!document.querySelector('.ak .ak-stop') || document.querySelectorAll('.ak .ak-q').length > 0)
    await page.waitForFunction(() => document.querySelector('.ak .ak-send')?.getAttribute('aria-label') === '问', null, { polling: 'raf' })
    const took = Date.now() - t0
    const want = ['讲解这一块', '量一下']
    for (const d of [-160, -100, -60, -40, -20, 0, 20, 40, 60, 100, 160]) {
      await idle()
      const a = `先问${want.length}`
      const b = `接着问${want.length}`
      await input(page).click()
      await page.keyboard.insertText(a)
      const at = Date.now()
      await page.keyboard.press('Enter')
      await input(page).click()
      await page.keyboard.insertText(b)
      await page.waitForTimeout(Math.max(0, at + took + d - Date.now()))
      await page.keyboard.press('Enter')
      want.push(a, b)
      await expect.poll(() => asked(page), { timeout: 15_000, message: `回车比答完${d < 0 ? '早' : '晚'} ${Math.abs(d)} 毫秒` }).toEqual(want)
    }
    await idle()
    await answered(want.length)
    await expect
      .poll(() => {
        const md = readFileSync(join(vault, NOTE), 'utf8')
        return want.filter((q) => !md.includes(q))
      }, { timeout: 20_000 })
      .toEqual([])
  } finally {
    await run.close()
  }
})

test('视频问框：排着的那句轮到时，正打着的第三句和焦点都不动，排着的那句也记进笔记', async () => {
  test.setTimeout(120_000)
  const run = await boxed(2500)
  const { page, vault } = run
  try {
    await input(page).press('Enter')
    await pickNote(page)
    await expect(card(page).getByTestId('ak-wait')).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(300)
    await input(page).click()
    await page.keyboard.insertText('第二句')
    await page.keyboard.press('Enter')
    await expect(card(page).getByTestId('ak-queued')).toHaveText(/排队中：第二句/)
    await page.keyboard.insertText('第三句打到一半')
    await expect(card(page).locator('.ak-q')).toHaveText(['第二句'], { timeout: 30_000 })
    await page.waitForTimeout(200)
    await expect(input(page)).toHaveValue('第三句打到一半')
    expect(await inInput(page)).toBe(true)
    await page.keyboard.insertText('，打完了')
    await page.keyboard.press('Enter')
    await expect(card(page).locator('.ak-q')).toHaveText(['第二句', '第三句打到一半，打完了'], { timeout: 30_000 })
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8'), { timeout: 20_000 }).toMatch(/第二句[\s\S]*第三句打到一半，打完了/)
  } finally {
    await run.close()
  }
})

/** 慢慢答一问、答一句短的、一句能选字的 */
function script(): string {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-v48ke-')), 'script.json')
  writeFileSync(
    f,
    JSON.stringify([
      { say: '慢慢看一下复习', steps: [{ say: '好，我先看看。' }, { tool: 'note_read', args: { path: '复习.md' } }, { wait: 4000 }, { say: '看完了。' }] },
      { say: '下一句', steps: [{ say: '收到下一句。' }] },
      { say: '讲讲线代', steps: [{ say: '列就是基向量转到哪里去。' }] },
    ]),
  )
  return f
}
/** 在回答里拖选整段 */
async function selectAnswer(page: Page, txt: Locator) {
  await txt.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(250)
  const r = await txt.evaluate((el) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n = w.nextNode() as Text
    while (!n.data.includes('列就是')) n = w.nextNode() as Text
    const g = document.createRange()
    g.selectNodeContents(n)
    const b = g.getClientRects()[0]!
    return [b.left + 1, b.top + b.height / 2, b.right - 1]
  })
  await page.mouse.move(r[0]!, r[1]!)
  await page.mouse.down()
  await page.mouse.move(r[2]!, r[1]!, { steps: 8 })
  await page.mouse.up()
}

for (const where of ['AI 对话', '读 PDF'] as const)
  test(`${where}：排着的那句轮到时，输入框里、开着的旁支里正打着的下一句都不动`, async () => {
    test.setTimeout(180_000)
    const run = await launch({ '复习.md': '# 复习\n\n先看线代。\n', '课程/线代/第3讲.pdf': LECTURE }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0' })
    const { page } = run
    const pdf = where === '读 PDF'
    try {
      if (pdf) {
        await page.keyboard.press('Meta+k')
        await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
        await page.locator('.pal-row', { hasText: '第3讲.pdf' }).first().click()
        await expect(tabOn(page)).toHaveText('第3讲.pdf')
        if (!(await readAi(page).isVisible())) await rail(page).getByRole('button', { name: '打开 AI' }).click()
      } else await openAi(page)
      const chat = pdf ? readAi(page) : page.getByRole('complementary', { name: 'AI 对话' })
      const msgs = chat.getByTestId(pdf ? 'reading-msg' : 'ai-msg')
      const box = chat.getByRole('textbox', { name: '问 AI' })
      const say = async (q: string) => (await box.fill(q), await box.press('Enter'))
      await say('讲讲线代')
      await expect(msgs.last()).toContainText('列就是基向量', { timeout: 30_000 })
      await expect(sendButton(chat)).toBeVisible({ timeout: 30_000 })
      const first = msgs.filter({ hasText: '列就是基向量' })

      // 主输入框里打着下一句
      await say('慢慢看一下复习')
      await expect(msgs.last().getByTestId('ai-step').first()).toBeVisible({ timeout: 30_000 })
      await box.fill('下一句')
      await box.press('Tab')
      const queued = chat.getByText(/排队中：下一句/)
      await expect(queued).toBeVisible()
      await box.focus()
      await page.keyboard.insertText('第三句打到一半')
      await expect(msgs.last()).toContainText('收到下一句。', { timeout: 30_000 })
      await expect(box).toHaveValue('第三句打到一半')
      expect(await box.evaluate((el) => document.activeElement === el)).toBe(true)

      // 旁支里打着一句
      await expect(chat.getByRole('button', { name: /^停止/ })).toHaveCount(0, { timeout: 30_000 })
      await say('慢慢看一下复习')
      await expect(msgs.last().getByTestId('ai-step').first()).toBeVisible({ timeout: 30_000 })
      await box.fill('下一句')
      await box.press('Tab')
      await expect(queued).toBeVisible()
      await selectAnswer(page, first.locator('.txt').first())
      await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
      const side = chat.getByRole('region', { name: '旁支' })
      await expect(side).toBeVisible()
      await page.keyboard.insertText('旁支里打到一半')
      const sin = side.locator('textarea')
      await expect(sin).toHaveValue('旁支里打到一半')
      // 旁支开着时主输入框缩成一行、不画排队条：看第二问还没轮到
      await expect(msgs.last()).not.toContainText('收到下一句。')
      await expect(msgs.last()).toContainText('收到下一句。', { timeout: 30_000 })
      await page.waitForTimeout(300)
      await expect(sin).toHaveValue('旁支里打到一半')
    } finally {
      await run.close()
    }
  })
