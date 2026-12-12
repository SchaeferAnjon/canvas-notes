// 页码链接跳到段（功能小三件 2）：按住 ⌘ 悬停「第 2 页」弹出的预览浮窗、点一下出的预览卡，缩略图上也把那一段框出来
// （找法和点了跳过去同一个 @cn/format quoteRect；AI 引的那句找不到时只出那一页、不框）。PDF 开着、没开着（中间笔记里的链接）都认。真悬停、真按 ⌘。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { acts, launch, openNote, pane, tabOn } from './app'
import { lecturePdf } from './fixtures/pdf'

const PDF = '课程/c72/YitingWei_2026_C72_BST-GATNet.pdf'
const NOTE = '课程/c72/YitingWei_2026_C72_BST-GATNet 笔记.md'
const SHOTS = '/private/tmp/canvas-notes-visual/117-功能小三件'

const filler = (n: number) => [
  `Paragraph ${n} talks about driver stress and physiological signals in general,`,
  'which matters for safety because stressed drivers react more slowly and',
  'narrow their attention while the road keeps changing around them.',
  '',
]
// 第 2 页：前面三段别的，下面才是「B. Static Feature Stream」和它那一段（离页顶远，看得出是滚到段、不是滚到页顶）
const PAGE2 = [
  ...filler(1),
  ...filler(2),
  ...filler(3),
  'B. Static Feature Stream',
  '',
  'We additionally extract a static feature stream composed of low-frequency',
  'statistical descriptors computed over each 30-second window, which',
  'complements the dynamic stream with slow trends such as heart rate level.',
  '',
  ...filler(4),
]
const BST = lecturePdf([
  { title: 'BST-GATNet', lines: ['Driver stress detection with graph attention.', 'Bi-LSTM models the temporal evolution.'] },
  { title: 'III. Method', lines: PAGE2 },
  { title: 'III-B-3 Static Feature Stream', lines: ['Descriptors: mean, standard deviation, min and max.'] },
])

const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const msgs = (page: Page) => ai(page).getByTestId('reading-msg')
const pdfPane = (page: Page) => page.locator('.pdfpane:not([hidden])')
const peek = (page: Page) => page.locator('.pk[data-depth="0"]')

/** 框在那一页图上的哪儿（占图高的几成） */
const boxAt = (box: ReturnType<Page['locator']>) =>
  box.evaluate((b) => {
    const img = b.parentElement!.querySelector('img')!.getBoundingClientRect()
    const r = b.getBoundingClientRect()
    return { top: (r.top - img.top) / img.height, h: r.height / img.height, w: r.width / img.width }
  })

test('读 PDF 的 AI 回答（这份 PDF 开在中间）：那一段不在屏上时 ⌘ 悬停「第 2 页」照旧弹浮窗、框出那一段、中间不动，点一下翻过去，看得见以后 ⌘ 悬停只闪不弹；中间换成笔记后 ⌘ 悬停浮窗里那一页框出引的那一段、点一下的浮窗也框，「第 3 页」只出页不框', async () => {
  const run = await launch({ [PDF]: BST, '课程/c72/读后感.md': '# 读后感\n\n静态流见[第 2 页](YitingWei_2026_C72_BST-GATNet.pdf#page=2&text=We%20additionally%20extract%20a%20static%20feature%20stream)，另见[第 3 页](YitingWei_2026_C72_BST-GATNet.pdf#page=3&text=This%20sentence%20is%20nowhere%20in%20the%20paper)。\n' }, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    mkdirSync(SHOTS, { recursive: true })
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('BST-GATNet')
    await page.locator('.pal-row', { hasText: 'BST-GATNet.pdf' }).first().click()
    await expect(tabOn(page)).toHaveText('YitingWei_2026_C72_BST-GATNet.pdf')
    await expect(pdfPane(page).locator('.pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await page.keyboard.press('Meta+j')
    await expect(ai(page).getByTestId('reading-sees')).toContainText('全文 · 3 页', { timeout: 15_000 })
    const box = ai(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('这两种输入 我怎么在之前看的时候没看到有两种输入呢')
    await box.press('Enter')
    await expect(msgs(page).first().getByTestId('reading-ans-acts')).toBeVisible({ timeout: 20_000 })
    const p2 = msgs(page).first().locator('a.pg', { hasText: '第 2 页' })
    const p3 = msgs(page).first().locator('a.pg', { hasText: '第 3 页' })
    await expect(p2).toHaveAttribute('data-text', 'We additionally extract a static feature stream')

    // 这份 PDF 就开在中间、停在第 1 页（task-rl73y）：引的那一段在第 2 页、不在屏上，按住 ⌘ 悬停「第 2 页」照旧弹浮窗，中间不动
    const flash = pdfPane(page).getByTestId('pdf-flash')
    const scroller = pdfPane(page).getByTestId('pdf-view')
    const top0 = await scroller.evaluate((el) => el.scrollTop)
    await p2.hover()
    await page.keyboard.down('Meta')
    await expect(peek(page).getByTestId('peek-pdf')).toBeVisible()
    const hb = peek(page).getByTestId('peek-pdf-box')
    await expect(hb).toBeVisible({ timeout: 10_000 })
    expect((await boxAt(hb)).top).toBeGreaterThan(0.2)
    await expect(flash).toHaveCount(0)
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(top0)
    await expect(acts(page).getByTestId('pdf-pager')).toHaveText('1 / 3')
    await page.keyboard.up('Meta')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('peek')).toHaveCount(0, { timeout: 3000 })
    // 点一下「第 2 页」：不弹，中间翻到那一段、闪（单点照旧滚过去）
    await p2.click()
    await expect(flash).toHaveCount(1, { timeout: 10_000 })
    await expect(page.getByTestId('peek')).toHaveCount(0)
    await expect(flash).toBeInViewport()
    await expect(flash).toHaveCount(0, { timeout: 4000 })
    await page.waitForTimeout(300)
    // 第 2 页那一段现在看得见：按住 ⌘ 悬停只闪不弹，中间不动
    const top2 = await scroller.evaluate((el) => el.scrollTop)
    await p2.hover()
    await page.keyboard.down('Meta')
    await expect(flash).toHaveCount(1, { timeout: 10_000 })
    await expect(flash).not.toHaveClass(/\bwhole\b/)
    expect(await flash.evaluate((f) => f.closest('.pdfslot')!.querySelector<HTMLElement>('.pdfpage')!.dataset.page)).toBe('2')
    await page.waitForTimeout(300)
    await expect(page.getByTestId('peek')).toHaveCount(0)
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(top2)
    await page.keyboard.up('Meta')
    await expect(flash).toHaveCount(0, { timeout: 4000 })

    // 中间开一篇笔记（PDF 换走了）：正文里带文件的页码链接 ⌘ 悬停，浮窗里第 2 页框住「B. Static Feature Stream」那一段（页中间往下、不是整页）
    await openNote(page, '读后感')
    const link = pane(page).locator('.cm-link', { hasText: '第 2 页' })
    await link.hover()
    await page.keyboard.down('Meta')
    await expect(peek(page).getByTestId('peek-pdf')).toBeVisible()
    const pb = peek(page).getByTestId('peek-pdf-box')
    await expect(pb).toBeVisible({ timeout: 10_000 })
    const a = await boxAt(pb)
    expect(a.top).toBeGreaterThan(0.2)
    expect(a.h).toBeGreaterThan(0.03)
    expect(a.h).toBeLessThan(0.25)
    expect(a.w).toBeLessThan(1)
    // 框滚到浮窗中间看得见
    const seen = await pb.evaluate((b) => {
      const body = b.closest('.pk-body')!.getBoundingClientRect()
      const r = b.getBoundingClientRect()
      return r.top >= body.top - 1 && r.bottom <= body.bottom + 1
    })
    expect(seen).toBe(true)
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(SHOTS, '3-悬停第2页框出那一段.png') })
    await page.keyboard.up('Meta')
    // 浮窗常驻（⌘预览常驻）：松开 ⌘ 不收，Esc 收
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('peek')).toHaveCount(0, { timeout: 3000 })

    // 那句在 PDF 里找不到的「第 3 页」：浮窗只出那一页，不框
    await pane(page).locator('.cm-link', { hasText: '第 3 页' }).hover()
    await page.keyboard.down('Meta')
    await expect(peek(page).getByTestId('peek-pdf').locator('img')).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(300)
    await expect(peek(page).getByTestId('peek-pdf-box')).toHaveCount(0)
    await page.keyboard.up('Meta')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('peek')).toHaveCount(0, { timeout: 3000 })

    // 右栏读 PDF 的 AI 回答里点一下「第 2 页」（PDF 已不在中间）：弹的也是这个浮窗（链接点开和悬停同一套预览），那一页上框那一段，按钮写「翻到这段」
    await expect(p2).toBeVisible()
    await p2.click()
    const card = page.locator('.pk').last()
    await expect(card).toContainText('翻到这段')
    const cb = card.getByTestId('peek-pdf-box')
    await expect(cb).toBeVisible({ timeout: 10_000 })
    const inThumb = await cb.evaluate((b) => {
      const th = b.closest('.pk-page')!.getBoundingClientRect()
      const r = b.getBoundingClientRect()
      return { inside: r.top >= th.top - 1 && r.bottom <= th.bottom + 1, h: r.height / th.height }
    })
    expect(inThumb.inside).toBe(true)
    expect(inThumb.h).toBeLessThan(0.9)
    expect(Math.abs((await boxAt(cb)).top - a.top)).toBeLessThan(0.01)
    await page.screenshot({ path: join(SHOTS, '4-点一下的浮窗框出那一段.png') })
    await page.keyboard.press('Escape')
  } finally {
    await run.close()
  }
})
