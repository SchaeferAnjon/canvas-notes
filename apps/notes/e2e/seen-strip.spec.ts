// AI 对话顶上「看得到」那一行（2026-11-27 用户定，design/seen-strip 方案 2，@cn/ai-chat 的 SeenStrip）：
// 永远一行，最左眼睛、接着在看什么（类型图标 + 名字 + 「 · 第 1 / 5 页」）、右边状态小图标（全文、记入、@、操作）、最右小箭头；
// 悬停看全称（data-tip），点眼睛、那一句、小箭头就地展开整张单子；放不下先截名字，图标还放不下收成「+N」；点「记入」打开那篇。
// 读 PDF、文档、白板三处，默认宽和最窄；一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）。
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, openAi, openNote, seenTips, tabOn, widenRight } from './app'
import { LECTURE } from './fixtures/pdf'

const PDF = '课程/认知心理学/Lecture05_Memory_and_Forgetting_Ebbinghaus_Spacing_Effect_Full_Slides.pdf'
const files = {
  [PDF]: LECTURE,
  '课程/认知心理学/第 3 讲 记忆的三个阶段.md': '# 第 3 讲 记忆的三个阶段\n\n感觉记忆、短时记忆、长时记忆。\n',
  '课程/认知心理学/间隔效应.md': '# 间隔效应\n\n分散学习比集中学习记得久。\n',
  '课程/认知心理学/遗忘曲线.md': '# 遗忘曲线\n\n一天后忘掉三分之二。\n',
  '课程/认知心理学/认知心理学复习.md': '---\ntype: board\ncolor: #5d9460\n---\n# 认知心理学复习\n\n<!-- card id=a1 x=80 y=80 w=260 -->\n感觉记忆\n',
}
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

/** 这一行只有一行：看得见的每一颗顶边对齐、行高 22、没有横着溢出 */
async function oneRow(strip: Locator) {
  const r = await strip.locator('.seen-row').evaluate((row) => {
    const tops = [...row.children].filter((c) => (c as HTMLElement).offsetParent !== null && getComputedStyle(c).visibility !== 'hidden').map((c) => Math.round(c.getBoundingClientRect().top))
    return { tops: new Set(tops).size, h: Math.round(row.getBoundingClientRect().height), over: row.scrollWidth - row.clientWidth }
  })
  expect(r).toEqual({ tops: 1, h: 22, over: 0 })
}

test('读 PDF：一行，眼睛 + PDF 名字 · 第 1 / 5 页 + 全文 + 记入；悬停全称、点开就地展开、再点收起；拉到最窄还是一行', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('Lecture05')
    await page.locator('.pal-row', { hasText: 'Lecture05' }).first().click()
    await expect(tabOn(page)).toContainText('Lecture05')
    await openAi(page)
    const sees = reading(page).getByTestId('reading-sees')
    await expect(sees).toContainText('全文 · 5 页', { timeout: 20_000 })
    await expect.poll(() => seenTips(sees)).toEqual([
      'Lecture05_Memory_and_Forgetting_Ebbinghaus_Spacing_Effect_Full_Slides.pdf · 第 1 / 5 页',
      '全文 · 5 页',
      '记入 Lecture05_Memory_and_Forgetting_Ebbinghaus_Spacing_Effect_Full_Slides 笔记',
    ])
    // 一行里写的：眼睛（没有「看得到」三个字）、名字被截、页码不截；全文写「全文」；记入只有呼吸点
    await expect(sees.locator('.seen-eye')).toHaveAttribute('aria-label', '上下文')
    await expect(sees.locator('.seen-row')).not.toContainText('上下文')
    await expect(sees.locator('[data-seen="page"] .seen-tl')).toHaveText(' · 第 1 / 5 页')
    expect(await sees.locator('[data-seen="page"] .seen-nm').evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true)
    await expect(sees.locator('.seen-row [data-seen="read"]')).toHaveText('全文')
    await expect(sees.locator('.seen-row [data-seen="rec"] .seen-ring')).toBeVisible()
    await oneRow(sees)
    // 展开、收起：点那一句、小箭头、眼睛都行
    const list = reading(page).getByTestId('reading-sees-list')
    await expect(list).toBeHidden()
    await sees.locator('[data-seen="page"]').click()
    await expect(list).toBeVisible()
    await expect(list.locator('li')).toHaveCount(3)
    await expect(list.locator('li[data-line="rec"]')).toContainText('记入 Lecture05')
    await sees.locator('.seen-chev').click()
    await expect(list).toBeHidden()
    await sees.locator('.seen-eye').click()
    await expect(list).toBeVisible()
    // 展开单子里「记入」那行的「打开」：PDF 的笔记在右栏「笔记」
    await list.locator('li[data-line="rec"]').getByRole('button', { name: '打开' }).click()
    await expect(page.getByRole('complementary', { name: /笔记/ }).first()).toBeVisible()
    // 翻到第 3 页：那一句跟着
    await page.getByRole('tab', { name: 'AI' }).first().click().catch(() => undefined)
    await openAi(page)
    // 拉到最窄（300）：还是一行
    await widenRight(page, -600)
    await page.waitForTimeout(400)
    await oneRow(reading(page).getByTestId('reading-sees'))
  } finally {
    await run.close()
  }
})

test('文档：开记笔记、@ 两篇：右边记入、@ 2、操作；放不下时最后几颗收成「+N」，悬停列出收了哪几样、点了展开；点「记入」打开那篇', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await openNote(page, '第 3 讲 记忆的三个阶段')
    await openAi(page)
    const ai = chat(page)
    const sees = ai.getByTestId('ai-sees')
    await expect(sees.locator('[data-seen="page"]')).toHaveAttribute('data-tip', '文档 · 第 3 讲 记忆的三个阶段')
    await expect(sees.locator('.seen-row [data-seen="hands"]')).toHaveAttribute('data-tip', '操作 · 改写、插入、移动块')
    await ai.getByTestId('ai-note-main').click()
    await expect(sees.locator('.seen-row [data-seen="rec"]')).toHaveAttribute('data-tip', '记入 第 3 讲 记忆的三个阶段 · 不含旁支')
    const box = ai.getByRole('textbox', { name: '问 AI' })
    for (const name of ['间隔效应', '遗忘曲线']) {
      await box.pressSequentially(`@${name.slice(0, 2)}`)
      await expect(page.getByTestId('at-menu')).toBeVisible()
      await box.press('Tab')
    }
    await expect(sees.locator('.seen-row [data-seen="at"]')).toHaveAttribute('data-tip', '@间隔效应、@遗忘曲线')
    await expect(sees.locator('.seen-row [data-seen="at"]')).toHaveText('2')
    await expect.poll(() => seenTips(sees)).toEqual(['文档 · 第 3 讲 记忆的三个阶段', '@间隔效应、@遗忘曲线', '记入 第 3 讲 记忆的三个阶段 · 不含旁支', '操作 · 改写、插入、移动块'])
    await oneRow(sees)
    await expect(sees.getByTestId('seen-more')).toHaveCount(0)
    // 压到 260 宽：名字截短就放得下，不收（那一句撑满了剩下的地方，不能拿它撑开的宽当最少要的宽）
    const s260 = await page.addStyleTag({ content: '[data-testid="ai-sees"] .seen-row { max-width: 260px }' })
    await page.waitForTimeout(300)
    await expect(sees.getByTestId('seen-more')).toHaveCount(0)
    await oneRow(sees)
    // 放不下：把这一行压到 223 宽（以前 195，task-zd7g3 名字前面多了小字「当前」约 28 宽），名字截到最短后最后两颗（记入、操作）收成「+2」
    const s185 = await page.addStyleTag({ content: '[data-testid="ai-sees"] .seen-row { max-width: 223px }' })
    const more = sees.getByTestId('seen-more')
    await expect(more).toHaveText('+2')
    await expect(more).toHaveAttribute('data-tip', '另有 2 项：记入 第 3 讲 记忆的三个阶段 · 不含旁支、操作 · 改写、插入、移动块')
    await oneRow(sees)
    await more.click()
    await expect(ai.getByTestId('ai-sees-list')).toBeVisible()
    await expect(ai.getByTestId('ai-sees-list').locator('li')).toHaveCount(4)
    await more.click()
    // 放开：四颗都回来
    await s185.evaluate((e) => (e as Element).remove())
    await s260.evaluate((e) => (e as Element).remove())
    await expect(more).toHaveCount(0)
    // 点「记入」那颗打开那篇（就是这篇）
    await sees.locator('.seen-row [data-seen="rec"]').click()
    await expect(tabOn(page)).toContainText('第 3 讲 记忆的三个阶段')
  } finally {
    await run.close()
  }
})

test('白板：最左是白板自己的颜色方块 + 名字，右边操作；一行', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await openNote(page, '认知心理学复习')
    await openAi(page)
    const sees = chat(page).getByTestId('ai-sees')
    await expect(sees.locator('[data-seen="page"]')).toHaveAttribute('data-tip', '白板 · 认知心理学复习')
    expect(await sees.locator('[data-seen="page"] .seen-sw').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(93, 148, 96)')
    await expect(sees.locator('.seen-row [data-seen="hands"]')).toHaveAttribute('data-tip', '操作 · 移动卡片、排列成列、合并')
    await oneRow(sees)
  } finally {
    await run.close()
  }
})
