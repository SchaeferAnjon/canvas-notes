/**
 * 回答里的图右边的字被切（task-yd3nd，用户截图「这里被挡住了」）：AI 画的 SVG 字写出了自己的画布（viewBox）、只写死宽高没写 viewBox、
 * HTML 写死像素宽，在右栏的图框里右边被裁掉。改成：SVG 的画布扩到包住所有字、没 viewBox 的补上，整张按栏宽等比缩；HTML 比框宽的整页等比缩，
 * 不出横向滚动条；缩到最小的字不到 9 像素时图头一直露着、写缩成百分之几、出「在中间打开」，点了在中间按原尺寸完整显示。
 * 库里一张字出了画布的 .html 在中间打开也不裁字。右栏 380 宽和拉宽、深浅两套主题都量。
 * 一律无头（CN_E2E=1）、编的样本库、假 AI 照原样吐（CN_FAKE_SCRIPT）。
 */
import { expect, type Frame, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running, sendButton, tabOn, widenRight } from './app'
import { FIGS, VAULT_FIG, VAULT_PAGE } from './fixtures/yd3nd-figs'

test.setTimeout(300_000)

const NOTE = '计划与调研/考核.md'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function start(tone: 'light' | 'dark'): Promise<Running> {
  const dir = mkdtempSync(join(tmpdir(), 'cn-yd3nd-'))
  const script = join(dir, 'script.json')
  writeFileSync(script, JSON.stringify(Object.values(FIGS).map((f) => ({ say: f.ask, steps: [{ say: f.answer }] }))))
  const run = await launch({ [NOTE]: '# 考核\n\n论文 emo-14。\n', [VAULT_FIG]: VAULT_PAGE }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, (v) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'dark' ? 'pine' : 'mint', frame: 'b' } }))
  })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(run.page, '考核')
  await openAi(run.page)
  return run
}

async function ask(page: Page, q: string): Promise<Locator> {
  const box = chat(page).getByRole('textbox', { name: '问 AI' }).last()
  const msgs = chat(page).getByTestId('ai-msg')
  const n = await msgs.count()
  await box.fill(q)
  await box.press('Enter')
  await expect(msgs).toHaveCount(n + 1)
  await expect(sendButton(chat(page)).last()).toBeVisible({ timeout: 30_000 })
  return msgs.nth(n).getByTestId('ai-fig')
}

async function frameOf(el: Locator): Promise<Frame> {
  await expect(el).toBeVisible()
  const h = await el.elementHandle()
  let fr: Frame | null = null
  await expect.poll(async () => !!(fr = await h!.contentFrame()) && (await fr.url()).startsWith('cn-file://'), { timeout: 10_000 }).toBe(true)
  await fr!.waitForLoadState()
  return fr!
}

/**
 * 小框里每个字都看得全：没有横向滚动条；每一段字（SVG 的 <text>、HTML 的字）都在小框里，SVG 的字还得在它自己的画布里（画布外的被裁掉）。
 * 返回不对的地方和量到的数
 */
async function cutProblems(fr: Frame) {
  return fr.evaluate(() => {
    const d = document.documentElement
    const bad: string[] = []
    const W = d.clientWidth
    if (d.scrollWidth > W + 1) bad.push(`有横向滚动条：内容宽 ${d.scrollWidth}，小框宽 ${W}`)
    let right = 0
    for (const t of document.querySelectorAll('svg text')) {
      const r = t.getBoundingClientRect()
      const s = t.closest('svg')!.getBoundingClientRect()
      right = Math.max(right, r.right)
      if (r.right > s.right + 0.5 || r.left < s.left - 0.5) bad.push(`字出了 SVG 的画布（被裁掉）：${t.textContent}（字右 ${Math.round(r.right)}，画布右 ${Math.round(s.right)}）`)
      if (r.right > W + 0.5) bad.push(`字出了小框：${t.textContent}`)
    }
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (w.nextNode()) {
      const n = w.currentNode as Text
      const el = n.parentElement!
      if (!n.data.trim() || el.closest('svg, script, style, title')) continue
      const rg = document.createRange()
      rg.selectNodeContents(n)
      for (const r of rg.getClientRects()) {
        right = Math.max(right, r.right)
        if (r.right > W + 0.5) bad.push(`字出了小框：${n.data.trim()}（字右 ${Math.round(r.right)}，小框宽 ${W}）`)
      }
    }
    return { bad, right: Math.round(right), W }
  })
}

/** 写死宽的那一块（SVG 或 640 宽的 div）实际画了多宽、多高：缩放比例对 = 宽是 min(小框宽, 原来的宽)，高宽比不变 */
async function scaleProblems(fr: Frame, natural: { w: number; h?: number }) {
  return fr.evaluate((nat) => {
    const bad: string[] = []
    const W = document.documentElement.clientWidth
    const el = (document.querySelector('body > svg, body > div') as HTMLElement | SVGElement)!
    const r = el.getBoundingClientRect()
    const want = Math.min(W, nat.w)
    if (Math.abs(r.width - want) > 2) bad.push(`宽 ${r.width}，该是 ${want}（小框 ${W}，原来 ${nat.w}）`)
    if (nat.h && el instanceof SVGSVGElement) {
      const v = el.viewBox.baseVal
      if (Math.abs(r.height / r.width - v.height / v.width) > 0.01) bad.push(`高宽比变了：${r.height}/${r.width}，画布 ${v.height}/${v.width}`)
    }
    return bad
  }, natural)
}

/** 等小框量完、缩完（最多 8 秒）再拿不对的地方：不对的照记（软断言），每张、每种宽都量到 */
async function settledCut(fr: Frame) {
  let last = await cutProblems(fr)
  for (let i = 0; i < 16 && last.bad.length; i++) {
    await fr.page().waitForTimeout(500)
    last = await cutProblems(fr)
  }
  return last.bad
}

async function widen(page: Page) {
  const w0 = (await chat(page).boundingBox())!.width
  await widenRight(page, 360)
  await expect.poll(async () => (await chat(page).boundingBox())!.width).toBeGreaterThan(w0 + 200)
}

for (const tone of ['light', 'dark'] as const) {
  test(`三种写法的图（字出了画布的 SVG、写死宽高没写 viewBox 的 SVG、写死像素宽的 HTML）在右栏 380 宽和拉宽时都完整：字都在图框里、没有横向滚动条、缩放比例对；380 宽时缩到字太小、出「在中间打开」（${tone === 'light' ? '浅色' : '深色'}）`, async () => {
    const run = await start(tone)
    const { page } = run
    try {
      expect(Math.round((await chat(page).boundingBox())!.width)).toBe(380)
      const flow = await ask(page, FIGS.flow.ask)
      const fixedSvg = await ask(page, FIGS.fixedSvg.ask)
      const fixedHtml = await ask(page, FIGS.fixedHtml.ask)
      const figs: [string, Locator, { w: number; h?: number } | null][] = [
        ['字出了画布的 SVG', flow, null],
        ['写死宽高的 SVG', fixedSvg, { w: 640, h: 160 }],
        ['写死像素宽的 HTML', fixedHtml, { w: 640 }],
      ]
      for (const width of ['右栏 380 宽', '右栏拉宽']) {
        if (width === '右栏拉宽') await widen(page)
        for (const [name, fig] of figs) {
          await fig.scrollIntoViewIfNeeded()
          const fr = await frameOf(fig.getByTestId('ai-fig-frame'))
          expect.soft(await settledCut(fr), `${name}（${width}）`).toEqual([])
        }
        for (const [name, fig, nat] of figs) {
          if (!nat) continue
          const fr = await frameOf(fig.getByTestId('ai-fig-frame'))
          expect.soft(await scaleProblems(fr, nat), `${name}（${width}）缩放比例`).toEqual([])
        }
        // 右栏 380 宽时这三张都缩到最小的字不到 9 像素：图头写缩成百分之几、出「在中间打开」；拉宽以后放得下、字看得清，不出
        for (const [name, fig] of figs) {
          if (width === '右栏 380 宽') {
            await expect.soft(fig.getByTestId('ai-fig-zoom'), `${name}（${width}）`).toHaveText(/^\d+%$/)
            await expect.soft(fig.getByRole('button', { name: '在中间打开' }), `${name}（${width}）`).toBeVisible()
          } else await expect.soft(fig.getByTestId('ai-fig-zoom'), `${name}（${width}）`).toHaveCount(0)
        }
      }
    } finally {
      await run.close()
    }
  })
}

test('缩得太小（最小的字不到 9 像素）时图头一直露着、写缩成百分之几、出「在中间打开」，点了在中间按原尺寸完整显示；拉宽右栏放得下了就不出', async () => {
  const run = await start('light')
  const { page } = run
  try {
    const fig = await ask(page, FIGS.wide.ask)
    const fr = await frameOf(fig.getByTestId('ai-fig-frame'))
    await expect.poll(async () => (await cutProblems(fr)).bad).toEqual([])
    // 不悬停也露着图头
    const box = (await chat(page).getByRole('textbox', { name: '问 AI' }).last().boundingBox())!
    await page.mouse.move(box.x + 10, box.y + 10)
    await expect(fig.getByTestId('ai-fig-zoom')).toHaveText(/^\d+%$/)
    const pct = Number((await fig.getByTestId('ai-fig-zoom').textContent())!.replace('%', ''))
    const W = await fr.evaluate(() => document.documentElement.clientWidth)
    expect(Math.abs(pct - (W / 680) * 100)).toBeLessThanOrEqual(1.5)
    await expect.poll(() => fig.locator('.fb').evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
    const big = fig.getByRole('button', { name: '在中间打开' })
    await expect(big).toBeVisible()
    await big.click()
    await expect(tabOn(page)).toContainText('很宽的流程')
    const mid = await frameOf(page.getByTestId('html-frame'))
    // 中间：按原尺寸（680 宽那一排就是 680），字都在
    await expect.poll(() => mid.evaluate(() => Math.round(document.querySelector('.row')!.getBoundingClientRect().width))).toBe(680)
    const m = await mid.evaluate(() => {
      const r = document.getElementById('last')!.getBoundingClientRect()
      return { right: r.right, W: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth }
    })
    expect(m.right).toBeLessThanOrEqual(m.W + 0.5)
    expect(m.sw).toBeLessThanOrEqual(m.W + 1)
    // 拉宽右栏：放得下了，不缩、不出（先回到那篇笔记：拖分隔线时指针划过中间的网页小框会被它接走）
    await page.locator('[role="tab"][data-path="计划与调研/考核.md"]').click()
    await expect(tabOn(page)).toHaveText('考核')
    await widen(page)
    await expect(fig.getByTestId('ai-fig-zoom')).toHaveCount(0)
    await expect(fig.getByRole('button', { name: '在中间打开' })).toHaveCount(1) // 整页 HTML 本来就有「在中间打开」（悬停才露）
  } finally {
    await run.close()
  }
})

test('库里一张字写出画布的 .html（用户那张「实验四步全流程」的写法）在中间打开：中间够宽时按原尺寸，字一个不裁', async () => {
  const run = await start('light')
  const { page } = run
  try {
    await page.keyboard.press('Meta+o')
    await page.getByRole('textbox', { name: '快速打开文件' }).fill('实验四步全流程')
    await page.keyboard.press('Enter')
    await expect(tabOn(page)).toContainText('实验四步全流程')
    const mid = await frameOf(page.getByTestId('html-frame'))
    await expect.poll(async () => (await cutProblems(mid)).bad).toEqual([])
    // 画布扩到包住所有字；这一页的 SVG 没写宽，铺满中间那一栏（宽 = 栏宽减两边 16 的留白），高宽比跟着画布
    const g = await mid.evaluate(() => {
      const s = document.querySelector('svg')!
      const r = s.getBoundingClientRect()
      const v = s.viewBox.baseVal
      return { vbw: v.width, ratio: r.height / r.width, vratio: v.height / v.width, w: r.width, W: document.documentElement.clientWidth - 32 }
    })
    expect(g.vbw).toBeGreaterThan(420)
    expect(Math.abs(g.w - g.W)).toBeLessThan(2)
    expect(Math.abs(g.ratio - g.vratio)).toBeLessThan(0.01)
  } finally {
    await run.close()
  }
})
