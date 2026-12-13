/**
 * AI 回答的排版（task-5rk3i，设计页「AI 回答排版和出图」建议的数值，用户「都按照推荐来」）：
 * 段和段之间 0.85 倍字号（以前被「段落去掉上下边距」那条吃成 0）、大标题 1.15 倍上空 1.6 倍、小标题 1.05 倍上空 1.3 倍、标题下 0.45 倍，
 * 整行公式居中、字大 1.12 倍、上下 0.9 倍，列表缩进 1.4 倍，公式里的汉字用正文的无衬线，列表里夹分数的那行不比别的行高出一截；
 * AI 占满窗口时一行最长 40em（界面字号 13 时 520），整栏居中；「AI 对话字号」放大时间距跟着放大。
 * 写进笔记以后，AI 块（[!ai]）里的小标题也照这组倍数（用户「按照推荐」），用户自己写的标题、别的提示块里的标题不动。
 * 一律无头（CN_E2E=1）、假 AI 照原样吐用户给的验收目标那段（e2e/fixtures/svm-answer.ts）。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { editorText, launch, openAi, openNote, pane, waitSaved } from './app'
import { MATH_ANSWER } from './fixtures/svm-answer'

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function script(): string {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-5rk3i-')), 'script.json')
  writeFileSync(f, JSON.stringify([{ say: '讲讲软间隔', steps: [{ say: MATH_ANSWER }] }]))
  return f
}

async function ask(page: Page, q: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(q)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg').last()).toContainText('过拟合', { timeout: 30_000 })
  await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible()
}

/** 回答正文里量的：字号、段距、标题、公式、列表、汉字字体 */
const measure = (page: Page) =>
  chat(page)
    .getByTestId('ai-msg')
    .last()
    .locator('.md.md-ans')
    .first()
    .evaluate((md) => {
      const px = (v: string) => parseFloat(v)
      const kids = [...md.children] as HTMLElement[]
      const gap = (a: Element, b: Element) => b.getBoundingClientRect().top - a.getBoundingClientRect().bottom
      const paras = kids.filter((k) => k.classList.contains('md-p'))
      const pPair = kids.findIndex((k, i) => k.classList.contains('md-p') && kids[i + 1]?.classList.contains('md-list'))
      const h2 = md.querySelector<HTMLElement>('.md-h2')!
      const h3s = [...md.querySelectorAll<HTMLElement>('.md-h3')]
      const h3 = h3s[1]!
      const mb = md.querySelector<HTMLElement>('.mblock')!
      const list = md.querySelectorAll<HTMLElement>('.md-list')[1]!
      // 只有字和小公式的一项（ξ = 0：在马路外面）、夹着分数的一项（½w² 相当于正则化项），都是一行
      const lis = [md.querySelectorAll('.md-list')[0]!.querySelector('li')!, list.querySelectorAll('li')[1]!].map((l) => l.getBoundingClientRect().height)
      const kx = mb.querySelector<HTMLElement>('.katex')!
      const cjk = md.querySelector<HTMLElement>('.katex .cjk_fallback')!
      const body = px(getComputedStyle(paras[0]!).fontSize)
      const before = (el: HTMLElement) => gap(el.previousElementSibling!, el)
      const after = (el: HTMLElement) => gap(el, el.nextElementSibling!)
      return {
        body,
        lh: px(getComputedStyle(paras[0]!).lineHeight),
        pGap: pPair >= 0 ? gap(kids[pPair]!, kids[pPair + 1]!) : -1,
        h2: px(getComputedStyle(h2).fontSize),
        h3: px(getComputedStyle(h3).fontSize),
        h3Above: before(h3),
        h3Below: after(h3),
        mbAbove: before(mb),
        mbBelow: after(mb),
        mbCenter: Math.abs((kx.getBoundingClientRect().left + kx.getBoundingClientRect().right) / 2 - (mb.getBoundingClientRect().left + mb.getBoundingClientRect().right) / 2),
        mbFs: px(getComputedStyle(kx).fontSize),
        listPad: px(getComputedStyle(list).paddingLeft),
        lis,
        cjkFont: getComputedStyle(cjk).fontFamily,
        bodyFont: getComputedStyle(paras[0]!).fontFamily,
      }
    })

test('AI 回答排版：段距、标题、公式、列表、公式里的汉字，都按正文字号的倍数；放大字号时一起放大', async () => {
  const run = await launch({ '机器学习/SVM 复习.md': '# SVM 复习\n\n间隔、支持向量。\n' }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0' })
  const { page } = run
  try {
    await openNote(page, 'SVM 复习')
    await openAi(page)
    await ask(page, '讲讲软间隔')
    const m = await measure(page)
    const near = (v: number, want: number, tol = 1.5) => expect(Math.abs(v - want), `${v} 应约等于 ${want}`).toBeLessThanOrEqual(tol)
    expect(m.body).toBe(14)
    near(m.lh, 14 * 1.7, 0.2)
    // 段和段之间（这里量段落和下面的列表）12（以前 0）
    near(m.pGap, 14 * 0.85)
    near(m.h2, 14 * 1.15, 0.2)
    near(m.h3, 14 * 1.05, 0.2)
    // 小标题上面空 1.3 倍小标题字号，下面 0.45 倍正文
    near(m.h3Above, 14 * 1.05 * 1.3)
    near(m.h3Below, 14 * 0.45)
    // 整行公式：上下 0.9 倍、居中、字大 1.12 倍
    near(m.mbAbove, 14 * 0.9)
    near(m.mbBelow, 14 * 0.9)
    expect(m.mbCenter).toBeLessThan(2)
    near(m.mbFs, 14 * 1.12, 0.3)
    near(m.listPad, 14 * 1.4, 0.3)
    // 列表里夹分数（½w²）的那一项不把行撑高：和只有字的一项差不到 0.3 个字高
    expect(m.lis[1]! - m.lis[0]!).toBeLessThan(14 * 0.3)
    // 公式里的汉字（\underbrace 下的「预测误差」）用正文那套无衬线，不落到宋体
    expect(m.cjkFont).toBe(m.bodyFont)

    // 「AI 对话字号」放大到 115%：间距跟着放大
    await page.evaluate(() => document.documentElement.style.setProperty('--pz-ai', '1.15'))
    const z = await chat(page).getByTestId('ai-msg').last().locator('.md.md-ans').first().evaluate((md) => {
      const kids = [...md.children]
      const i = kids.findIndex((k, j) => k.classList.contains('md-p') && kids[j + 1]?.classList.contains('md-list'))
      return { gap: (kids[i + 1]!.getBoundingClientRect().top - kids[i]!.getBoundingClientRect().bottom) / 1, w: md.getBoundingClientRect().width }
    })
    // getBoundingClientRect 在 zoom 里量的是放大后的：12 × 1.15
    near(z.gap, 14 * 0.85 * 1.15, 2)
  } finally {
    await run.close()
  }
})

test('AI 占满整个窗口：一行最长 40em（约 37 个字），整栏居中；右栏 380 宽时照旧占满栏宽', async () => {
  const run = await launch({ '机器学习/SVM 复习.md': '# SVM 复习\n\n间隔、支持向量。\n' }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0' })
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, 'SVM 复习')
    await openAi(page)
    await ask(page, '讲讲软间隔')
    const box = () =>
      chat(page)
        .locator('.msgs')
        .evaluate((el) => {
          const r = el.getBoundingClientRect()
          const cs = getComputedStyle(el)
          const md = el.querySelector('.md.md-ans')!.getBoundingClientRect()
          return { w: r.width, inner: r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), left: md.left - r.left, right: r.right - md.right, mdW: md.width }
        })
    const narrow = await box()
    // 右栏 380 宽：左右照旧 16 和给目录条留的 46
    expect(narrow.inner).toBeLessThan(330)
    await page.locator('.dhead:has([data-testid="dtab-ai"]) .maxbtn').click()
    await expect.poll(async () => (await box()).w).toBeGreaterThan(700)
    const wide = await box()
    // 13 × 40 = 520（回答右边还要让出一道滚动条）
    expect(wide.inner).toBeGreaterThan(510)
    expect(wide.inner).toBeLessThanOrEqual(521)
    expect(Math.abs(wide.left - wide.right)).toBeLessThan(16)
    // 一行约 37 个字（14 的汉字）
    expect(Math.round(wide.mdW / 14)).toBeGreaterThanOrEqual(35)
    expect(Math.round(wide.mdW / 14)).toBeLessThanOrEqual(38)
  } finally {
    await run.close()
  }
})

test('写进笔记的 AI 块：小标题比正文大一号、上面多空一截，用户自己写的标题和别的提示块里的标题不变；打开再保存文件一个字节不变', async () => {
  const NOTE = '机器学习/SVM 复习.md'
  const body = '# SVM 复习\n\n### 我的小标题\n\n间隔、支持向量。\n\n> [!note] 提示\n> ### 提示里的标题\n> 先看课本第三章。\n'
  const run = await launch({ [NOTE]: body }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0' })
  const { page, vault } = run
  try {
    await openNote(page, 'SVM 复习')
    /** 编辑器里一行标题：字号、行高、和上下两行字之间的空（中间那个空行的高） */
    const head = (text: string) =>
      pane(page)
        .locator('.cm-content > .cm-line.cm-h', { hasText: text })
        .first()
        .evaluate((el) => {
          const r = el.getBoundingClientRect()
          const prev = el.previousElementSibling!.getBoundingClientRect()
          const next = el.nextElementSibling!.getBoundingClientRect()
          const body = getComputedStyle(el.closest('.cm-content')!).fontSize
          return { fs: parseFloat(getComputedStyle(el).fontSize), body: parseFloat(body), h: r.height, above: prev.height, below: next.height, cls: el.className }
        })
    const mine = await head('我的小标题')
    const tip = await head('提示里的标题')
    expect(mine.fs).toBe(mine.body)
    expect(tip.fs).toBe(tip.body)

    await openAi(page)
    await ask(page, '讲讲软间隔')
    const msg = chat(page).getByTestId('ai-msg').last()
    await msg.hover()
    await msg.getByRole('button', { name: '插进文档' }).click()
    await expect.poll(() => editorText(page)).toContain('### 第四步')
    await waitSaved(page)

    const near = (v: number, want: number, tol = 1) => expect(Math.abs(v - want), `${v} 应约等于 ${want}`).toBeLessThanOrEqual(tol)
    // AI 块里的小标题：比正文至少大 2 像素（1.14 倍，15 时 17；用户「只大不到 1 个像素等于没改」），上面空 1.3 倍小标题字号（约 22），下面 0.45 倍正文（约 7）
    const ai = await head('第四步')
    expect(ai.cls).toContain('cm-callout-ai')
    near(ai.fs, ai.body * 1.14, 0.2)
    expect(ai.fs - ai.body).toBeGreaterThanOrEqual(2)
    near(ai.above, ai.body * 1.14 * 1.3)
    near(ai.below, ai.body * 0.45)
    // 大标题（##）照旧比小标题大
    const big = await head('支持向量机的扩展')
    expect(big.fs).toBeGreaterThan(ai.fs)
    // 用户自己写的标题、别的提示块里的标题：一点没变
    expect(await head('我的小标题')).toEqual(mine)
    expect(await head('提示里的标题')).toEqual(tip)

    // 打开再保存：关掉再开、点进去打一个字再删掉，文件一个字节不变
    const saved = readFileSync(join(vault, NOTE))
    await openNote(page, 'SVM 复习')
    await pane(page).locator('.cm-content').click({ position: { x: 30, y: 10 } })
    await page.keyboard.press('End')
    await page.keyboard.type('x')
    await page.keyboard.press('Backspace')
    await waitSaved(page)
    expect(readFileSync(join(vault, NOTE)).equals(saved)).toBe(true)
  } finally {
    await run.close()
  }
})
