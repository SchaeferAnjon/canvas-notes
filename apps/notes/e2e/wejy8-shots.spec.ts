/**
 * 交付对照图（task-wejy8 三个开关一排、引用只跟当次选中）：读 PDF 的 AI 在 320、400、520 宽的右栏截输入框那一块，AI 对话 400 宽截一张，
 * 用户 561 的样子（半小时前第 1 页选了一段问过，翻到第 3 页不选再问）截对话那一块。改前改后的构建都能跑（只认两边都有的东西）。
 * 只在截交付图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深色。平时跳过。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openAi, tabOn, type Running } from './app'
import { CLOCK, NOW } from './clock'
import { lecturePdf } from './fixtures/pdf'
import { shotTone } from './shots'

const DIR = process.env.CN_SHOTS
const TONE = process.env.CN_SHOT_TONE === 'dark' ? 'dark' : 'light'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')

const NAME = 'Lecture-07_Signal_Processing_Basics_for_Wearables'
const PDF = `课程/信号处理/${NAME}.pdf`
const LECTURE = lecturePdf([
  { title: 'Lecture 7 Signals', lines: ['A signal is a number that changes over time.', 'The sampling rate says how many points per second.'] },
  { title: '7.2 Interpolation', lines: ['Missing samples are filled with straight lines.', 'Linear interpolation joins the two neighbours.'] },
  { title: '7.3 Fast and slow', lines: ['Any signal splits into slow and fast waves.', 'The Fourier transform finds how much of each.'], image: { x: 300, y: 380, w: 240, h: 180 } },
  { title: '7.4 Filters', lines: ['A filter keeps the slow waves and drops the fast ones.', 'The cutoff frequency is the size of the holes.'] },
  { title: '7.5 Windows', lines: ['A window slides along the long recording.', 'Each step gives one row of features.'] },
])
const files = { [PDF]: LECTURE, '随手记.md': '# 随手记\n\n一段字。\n' }
const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function openPdf(page: Page) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('Lecture-07')
  await page.locator('.pal-row', { hasText: NAME }).first().click()
  await expect(tabOn(page)).toHaveText(`${NAME}.pdf`)
  await expect(page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
  await openAi(page)
  await expect(ai(page).getByTestId('reading-sees')).toContainText('全文 · 5 页')
}

async function rightWidth(page: Page, panel: Locator, w: number) {
  for (let i = 0; i < 3; i++) {
    const now = (await panel.boundingBox())!.width
    if (Math.abs(now - w) < 2) return
    const sep = (await page.getByRole('separator', { name: '拖动调整右栏宽度' }).boundingBox())!
    await page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
    await page.mouse.down()
    await page.mouse.move(sep.x + sep.width / 2 + now - w, sep.y + 300, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(250)
  }
}

/** 整窗截（主进程截，屏幕外的窗口也对） */
async function win(run: Running, name: string) {
  await run.page.mouse.move(5, 5)
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}-${TONE}.png`), Buffer.from(b64, 'base64'))
}

/** 截右栏里从 top 那一块的上沿到栏底（输入框和下面的开关） */
async function part(page: Page, panel: Locator, top: Locator, name: string) {
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  const p = (await panel.boundingBox())!
  const t = (await top.boundingBox())!
  await page.screenshot({ path: join(DIR!, `${name}-${TONE}.png`), clip: { x: p.x, y: t.y - 10, width: p.width, height: p.y + p.height - t.y + 10 } })
}

test('读 PDF 的 AI 和 AI 对话：输入框下面那几颗开关，320、400、520 宽', async () => {
  mkdirSync(DIR!, { recursive: true })
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await shotTone(page)
    await openPdf(page)
    for (const w of [520, 400, 320]) {
      await rightWidth(page, ai(page), w)
      await part(page, ai(page), ai(page).getByTestId('ai-input'), `row-pdf-${w}`)
    }
    await rightWidth(page, ai(page), 400)
    await win(run, 'win-pdf-400')
    await page.keyboard.press('Meta+o')
    await page.keyboard.type('随手记')
    await page.waitForTimeout(250)
    await page.keyboard.press('Enter')
    await expect(tabOn(page)).toHaveText('随手记')
    await expect(chat(page)).toBeVisible()
    await rightWidth(page, chat(page), 400)
    await part(page, chat(page), chat(page).getByTestId('ai-input'), 'row-chat-400')
  } finally {
    await run.close()
  }
})

test('用户 561 的样子：半小时前第 1 页选了一段问过，翻到第 3 页不选问「做好了么？」', async () => {
  mkdirSync(DIR!, { recursive: true })
  const before = NOW - 30 * 60_000
  const thread = `.canvas-notes/对话/${NAME}-p1-1.md`
  const state = {
    pdf: PDF,
    page: 1,
    threads: [{ id: thread, page: 1, quote: 'in-depth understanding', createdAt: before }],
    msgs: [
      { id: 1, role: 'user', thread, text: '给我讲解一下', time: before, page: 1 },
      { id: 2, role: 'ai', thread, text: '这一段讲信号是什么：一个随时间在变的数。', time: before, page: 1, engine: 'claude', read: '已读取第 1 页' },
    ],
  }
  const seed = (vault: string) => {
    const dir = join(dirname(vault), 'user-data', 'reading')
    mkdirSync(dir, { recursive: true })
    for (const root of new Set([vault, realpathSync(vault)])) writeFileSync(join(dir, `${createHash('sha1').update(root + '\0' + PDF).digest('hex').slice(0, 16)}.json`), JSON.stringify(state))
  }
  const run = await launch(files, { CN_AI_FAKE: '1', ...CLOCK }, seed)
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await shotTone(page)
    await openPdf(page)
    await rightWidth(page, ai(page), 480)
    await page.getByTestId('pdf-pager').getByRole('button').click()
    await page.getByRole('textbox', { name: '跳到第几页' }).fill('3')
    await page.getByRole('textbox', { name: '跳到第几页' }).press('Enter')
    await expect(ai(page).getByTestId('reading-sees')).toContainText('第 3 / 5 页')
    const box = ai(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('做好了么？')
    await box.press('Enter')
    await expect(ai(page).getByTestId('reading-msg')).toHaveCount(2, { timeout: 20_000 })
    await expect(ai(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(600)
    await win(run, 'quote-561')
    const p = (await ai(page).boundingBox())!
    const q = (await ai(page).locator('.um-wrap').last().boundingBox())!
    const a = (await ai(page).getByTestId('reading-msg').last().boundingBox())!
    const top = Math.max(p.y, q.y - 40)
    await page.screenshot({ path: join(DIR!, `quote-561-part-${TONE}.png`), clip: { x: p.x, y: top, width: p.width, height: Math.min(a.y + a.height, p.y + p.height) - top + 8 } })
  } finally {
    await run.close()
  }
})
