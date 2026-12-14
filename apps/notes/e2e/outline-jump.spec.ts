/**
 * 大纲跳转同一套（2026-11-26 用户点名）：在中间的目录浮层点一个标题，标题停在文档最上方；
 * 在右栏「大纲」点同一个标题，要停在同一个地方（误差 2 像素以内）。以前大纲只滚到刚好看得见，标题落在最底下。
 * 真点：指着目录条展开浮层点第 7 个标题、量它离文档顶多远；滚回顶；在右栏大纲点同一个标题，再量。
 * 2026-11-27 用户定链接也照这样：点文档里的 [[笔记#标题]]、AI 回答里的出处、梦游对照里的链接跳到标题，标题停的地方和目录点的一样（各一条，下面）。
 * 测试模式无头（CN_E2E=1）、自造的长文档、临时库；AI 和梦游用假 AI（CN_AI_FAKE=1）。OJ_SHOTS=<文件夹> 时把两次跳完的样子拍下来（交付页用）。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAi, openNote, pane, rail, tabOn, type Running } from './app'
import { AURORA, AURORA_MD, DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'

const PARA = '这一节写的是读书会的安排：每周四晚上七点，轮流领读一章，读完把要点和疑问记在这一篇里，下次开头先过一遍上周的疑问。'.repeat(3)
const HEADS = ['开场', '为什么要办读书会', '选书的办法', '每周怎么分工', '领读人要准备什么', '讨论时的规矩', '读完一章之后', '疑问怎么记', '线上还是线下', '一学期的安排']
const TITLE = '读书会手册'
const DOC = `# ${TITLE}\n\n` + HEADS.map((h, i) => `## ${i + 1}. ${h}\n\n${[PARA, PARA, PARA].join('\n\n')}\n`).join('\n')
/** 第 7 个标题 */
const SEVENTH = `7. ${HEADS[6]}`

/** 交付页画框用：几样东西在截图上的位置（CSS 像素，dpr 另记） */
const rects: Record<string, unknown> = {}
const rectOf = async (name: string, el: Locator) => void (rects[name] = await el.boundingBox())

const body = (page: Page) => pane(page).locator('.body:has(.cm-editor)')
const heading = (page: Page, text = SEVENTH) => pane(page).locator('.cm-line', { hasText: text }).first()
/** 标题离文档可视区顶多远（像素） */
const fromTop = async (page: Page, text = SEVENTH) => {
  const [h, b] = await Promise.all([heading(page, text).boundingBox(), body(page).boundingBox()])
  return h && b ? Math.round((h.y - b.y) * 10) / 10 : NaN
}
/** 滚动停下来以后的距离：连着两帧一样才算 */
async function settled(page: Page, text = SEVENTH) {
  let last = NaN
  await expect
    .poll(async () => {
      const d = await fromTop(page, text)
      const same = d === last
      last = d
      return same
    })
    .toBe(true)
  return last
}
/** 像人一样用滚轮滚回顶 */
async function wheelToTop(page: Page, el: Locator) {
  const b = (await el.boundingBox())!
  await page.mouse.move(b.x + b.width / 3, b.y + b.height / 2)
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, -3000)
      return el.evaluate((e) => e.scrollTop)
    })
    .toBe(0)
}

test('大纲跳转同一套：右栏大纲点标题和中间目录浮层点标题一样，标题停在文档最上方', async () => {
  const run = await launch({ [`${TITLE}.md`]: DOC })
  const { page, app } = run
  const shots = process.env.OJ_SHOTS
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await openNote(page, TITLE)
    // 先把右栏大纲打开（同用户截图：两处都开着），中间宽度在两次之间不变
    await rail(page).getByRole('button', { name: /^大纲/ }).click()
    const outline = page.getByRole('complementary', { name: '大纲' })
    await expect(outline.getByRole('listitem')).toHaveCount(11)

    // 中间：指着右边的目录条，展开浮层，点第 7 个标题
    const bar = pane(page).locator('.doc-toc')
    await expect(bar.locator('i')).toHaveCount(10)
    await bar.hover()
    const pop = page.getByRole('navigation', { name: '目录' })
    await expect(pop).toBeVisible()
    const row = pop.getByRole('button', { name: SEVENTH })
    if (shots) {
      await row.hover()
      await rectOf('tocRow', row)
      await rectOf('outlineRow', outline.getByRole('listitem').filter({ hasText: SEVENTH }))
      await page.screenshot({ path: join(shots, 'toc-open.png') })
    }
    await row.click()
    await expect(pop).toHaveCount(0)
    const viaToc = await settled(page)
    // 停在最上方：离顶就是那 24 的空加上行内边距，远小于一屏
    expect(viaToc).toBeGreaterThanOrEqual(0)
    expect(viaToc).toBeLessThan(80)
    if (shots) {
      await rectOf('afterToc', heading(page))
      await page.screenshot({ path: join(shots, 'toc.png') })
    }

    // 滚回顶
    await page.mouse.move(5, 450)
    await wheelToTop(page, body(page))
    expect(await fromTop(page)).toBeGreaterThan(400)

    // 右栏大纲点同一个标题：停在同一个地方
    await outline.getByRole('listitem').filter({ hasText: SEVENTH }).click()
    const viaOutline = await settled(page)
    if (shots) {
      await rectOf('afterOutline', heading(page))
      await rectOf('body', body(page))
      rects.dpr = await page.evaluate(() => devicePixelRatio)
      rects.viaToc = viaToc
      rects.viaOutline = viaOutline
      writeFileSync(join(shots, 'rects.json'), JSON.stringify(rects, null, 1))
      await page.screenshot({ path: join(shots, 'outline.png') })
    }
    expect(Math.abs(viaOutline - viaToc), `目录浮层 ${viaToc}，右栏大纲 ${viaOutline}`).toBeLessThanOrEqual(2)
    await expect(outline.locator('.ol.on')).toHaveText(SEVENTH)

    // 光标在那个标题上（两处一样放在标题末尾），接着打字就写在这一节
    const caretLine = () =>
      page.evaluate(() => {
        const n = document.getSelection()?.focusNode
        const el = (n?.nodeType === 1 ? n : n?.parentElement) as HTMLElement | null
        return el?.closest('.cm-line')?.textContent ?? ''
      })
    await expect.poll(caretLine).toContain(HEADS[6]!)
  } finally {
    await run.close()
  }
})

/** 同一篇里滚回顶，再在中间目录浮层点同一个标题：量出来的就是「目录跳转」的距离 */
async function viaToc(page: Page, text: string) {
  await page.mouse.move(5, 450)
  await wheelToTop(page, body(page))
  const bar = pane(page).locator('.doc-toc')
  await bar.hover()
  const pop = page.getByRole('navigation', { name: '目录' })
  await expect(pop).toBeVisible()
  await pop.getByRole('button', { name: text }).click()
  await expect(pop).toHaveCount(0)
  return settled(page, text)
}
/** 跳过去以后：标题停的地方和目录一样（2 像素以内），那一节左边亮一道（照旧闪一下） */
async function sameAsToc(page: Page, text: string, where: string) {
  await expect(heading(page, text)).toBeVisible()
  await expect(pane(page).locator('.cm-flashbar:not([hidden])')).toBeVisible()
  // 刚打开的一篇上面几行的高度一两百毫秒里才量准，跳转会盯着再对一次（heading-jump.ts，盯一秒）：等它盯完再量
  await page.waitForTimeout(1100)
  const viaLink = await settled(page, text)
  const toc = await viaToc(page, text)
  expect(toc).toBeLessThan(80)
  expect(Math.abs(viaLink - toc), `${where} ${viaLink}，目录浮层 ${toc}`).toBeLessThanOrEqual(2)
}

test('大纲跳转同一套：文档里 ⌘点 [[笔记#标题]]、嵌进来的一节点「去原文」，标题停的地方和目录点的一样', async () => {
  const run = await launch({ [`${TITLE}.md`]: DOC, '周会记录.md': `# 周会记录\n\n这周轮到小林领读，读完以后照手册里的 [[${TITLE}#${SEVENTH}]] 做。\n\n![[${TITLE}#${SEVENTH}]]\n` })
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await openNote(page, '周会记录')
    await pane(page).locator('.cm-line', { hasText: '小林领读' }).getByText(/读书会手册/).first().click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText(TITLE)
    await sameAsToc(page, SEVENTH, '文档里的链接')
    // 嵌进来的一节，头上「去原文 ›」：以前只打开那一篇（停在上次看的地方），现在也跳到这一节
    await page.getByTestId('tab-list').locator(':scope > .tab').filter({ hasText: '周会记录' }).click()
    await expect(tabOn(page)).toHaveText('周会记录')
    await pane(page).locator('[data-part="嵌进来的一节"]').getByRole('button', { name: '转到原文 ›' }).click()
    await expect(tabOn(page)).toHaveText(TITLE)
    await sameAsToc(page, SEVENTH, '嵌进来的一节「去原文」')
  } finally {
    await run.close()
  }
})

test('大纲跳转同一套：AI 回答里的出处 [[笔记#标题]] ⌘点过去，标题停的地方和目录点的一样', async () => {
  // 假 AI 问「列出引用」答里有 [[第3讲 笔记#定义]]；这篇做长，「定义」排第 7 节，后面还有好几屏
  const heads = HEADS.map((h, i) => (i === 6 ? '定义' : h))
  const note = '# 第3讲 笔记\n\n' + heads.map((h) => `## ${h}\n\n${[PARA, PARA, PARA].join('\n\n')}\n`).join('\n')
  const run = await launch({ '课程/线代/第3讲 笔记.md': note, '收件箱/随手.md': '# 随手\n\n问问 AI。\n' }, { CN_AI_FAKE: '1' })
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await openNote(page, '随手')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const ta = chat.getByRole('textbox', { name: '问 AI' })
    await ta.fill('列出引用')
    await ta.press('Enter')
    const link = chat.getByTestId('ai-msg').last().locator('a.cite', { hasText: '第3讲 笔记' })
    await expect(link).toBeVisible({ timeout: 15_000 })
    await link.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText('第3讲 笔记')
    await sameAsToc(page, '定义', 'AI 回答里的出处')
  } finally {
    await run.close()
  }
})

test('大纲跳转同一套：梦游对照里 ⌘点 [[笔记#标题]]，标题停的地方和目录点的一样', async () => {
  // 照梦游对照的样本库（e2e/fixtures/dream2.ts），「极光」那篇开头加一句带标题的双链
  const vault = { ...DREAM2_VAULT, [`${TITLE}.md`]: DOC, [AURORA]: AURORA_MD.replace('视频 · youtube.com · 剪于 11-21 22:40', `视频 · youtube.com · 剪于 11-21 22:40\n\n看极光那周的领读照 [[${TITLE}#${SEVENTH}]]。`) }
  const run: Running = await launch(vault, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    // 梦游新设计（task-k0v8u，随 task-1wlgb 合进来）：首页梦游卡写「N 条待处理」，报告左栏一行一条，中间那条的「完整差异」点开才是整篇对照
    const card = page.getByTestId('dream-card')
    await card.getByRole('button', { name: '立即梦游' }).click()
    await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
    await card.getByRole('button', { name: '查看报告' }).click()
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    // 双链那一条（极光 → 极光预报）
    await panel.locator('[data-testid="dream-item"][data-group="link"]').filter({ has: page.locator('.r1 .t', { hasText: /^极光$/ }) }).filter({ has: page.locator('.to', { hasText: /^极光预报$/ }) }).first().click()
    const dtab = page.locator('[data-testid="dream-tab"]:not([hidden])')
    await expect(dtab).toBeVisible()
    await dtab.getByTestId('dream-whole').click()
    const whole = dtab.getByTestId('dream-whole-diff')
    await expect(whole).toBeVisible()
    // 对照里没改的折着：从顶往下一屏一屏展开，找到那句
    const sc = dtab.getByTestId('dream-scroll')
    const folds = whole.locator('.cm-collapsedLines')
    const link = whole.locator('.cm-merge-b .cm-wikilink', { hasText: TITLE })
    for (let i = 0; i < 100 && !(await link.count()); i++) {
      if (await folds.count()) await folds.first().click()
      else await sc.evaluate((el) => (el.scrollTop += el.clientHeight))
    }
    await link.first().scrollIntoViewIfNeeded()
    await link.first().click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText(TITLE)
    await sameAsToc(page, SEVENTH, '梦游对照里的链接')
  } finally {
    await run.close()
  }
})
