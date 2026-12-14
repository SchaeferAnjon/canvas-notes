/**
 * task-x7mk6：梦游对照里能点的东西接上和文档 ⌘点、AI 回答引用（cite.tsx）同一套点法。
 * 用户（0.5.1 截图：对照「收下后」那一栏末尾新加的「相关 [[第三方]]」点不开）：「这个能不能按住cmd 然后左键打开啊」。
 * 以前对照里的两栏（和当时的「收下后的样子」）是只读编辑器，只装了实时预览，没装文档里接 ⌘点的那段（note-doc.ts），谁都不接点击。
 * 现在：点一下出预览（2026-11-26 起和 ⌘ 悬停同一个浮窗；附件图片 2026-12-14 起点一下看大图，task-1wlgb）；⌘点打开（到那一篇 / 那一页）；⇧⌘点开在后面的新标签；网页 ⌥⌘点在中间栏开；「第 N 页」也是先出卡、⌘点翻过去（task-3e53q 已定 1）。
 * 指向这次梦游新建、改名后还没收下的笔记：开梦游分支上那一份（和文件条「打开「x」· 梦游分支上的」一样）。
 * 样本库照 m552v-dream（e2e/fixtures/dream2.ts），「极光」那篇的「视频 · youtube.com」改成一个网页链接。都是真点，窗口不上屏。
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { acts, launch, tabOn, type Running } from './app'
import { AURORA, AURORA_MD, DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'
import { solidPng } from './fixtures/png'

const VIZ_TITLE = '旋转矩阵 · 拖动角度看基向量'
// 封面换成一张 1:4 的竖图（400 × 1600）：对照里看得出图守不守「原比例、最高 400」（task-1wlgb）
const VAULT = { ...DREAM2_VAULT, [AURORA]: AURORA_MD.replace('视频 · youtube.com · 剪于', '[视频 · youtube.com](https://www.youtube.com/watch?v=aurora) · 剪于'), '附件/视频/极光/封面.png': solidPng(400, 1600, [40, 70, 110]) }

async function dreamed(): Promise<{ run: Running; page: Page; panel: Locator }> {
  const run = await launch(VAULT, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page } = run
  const card = page.getByTestId('dream-card')
  await card.getByRole('button', { name: '立即梦游' }).click()
  await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
  await card.getByRole('button', { name: '查看报告' }).click()
  const panel = page.getByRole('complementary', { name: '梦游报告' })
  await expect(panel.getByTestId('dream-item')).toHaveCount(7)
  return { run, page, panel }
}

const item = (panel: Locator, text: string | RegExp) => panel.getByTestId('dream-item').filter({ hasText: text })
const dtab = (page: Page) => page.locator('[data-testid="dream-tab"]:not([hidden])')
/** 点一下出的预览：和 ⌘ 悬停同一个浮窗（链接点开和悬停同一套预览，2026-11-26），最上面那层 */
const card = (page: Page) => page.locator('.pk').last()
const tabs = (page: Page) => page.getByTestId('tab-list').locator(':scope > .tab')
/** 收下后那一版：demo 没画的几组（可视化）照旧并排对照的右栏；双链的「完整差异」是合一的那一个编辑器（task-k0v8u） */
const after = (page: Page) => dtab(page).locator('.cm-merge-b, [data-testid="dream-whole-diff"] .dv-unified')
/** 双链那条「完整差异」（历史那一套对比，合一） */
const whole = (page: Page) => dtab(page).getByTestId('dream-whole-diff')

async function openItem(page: Page, panel: Locator, text: string | RegExp, file?: string) {
  await item(panel, text).click()
  await expect(dtab(page)).toBeVisible()
  // 双链（task-k0v8u 一次看一条）：正文是改前改后两行，整篇对照折在「完整差异」里，点开
  if ((await item(panel, text).getAttribute('data-group')) === 'link') {
    await dtab(page).getByTestId('dream-whole').click()
    await expect(whole(page).locator('.dv-diff')).toBeVisible()
  }
  // 归类那条：挪的那篇以外改了别的笔记（[[旧名]] 跟着换），「完整差异」点开是每个文件的对比
  if ((await item(panel, text).getAttribute('data-group')) === 'file') {
    await dtab(page).getByTestId('dream-whole').click()
    await expect(whole(page)).toBeVisible()
  }
  // 这条改了好几个文件（demo 没画的几组照旧是对比）：上面一排点那个文件
  if (file) await dtab(page).getByTestId('dream-file').filter({ hasText: file }).click()
  if (file) await expect(dtab(page).getByTestId('dream-fbar')).toContainText(file)
}

/**
 * 对照是历史那一套（梦游对比滚动，2026-11-24 用户定）：没改的折成「展开没改的 N 行」。要点文首那几行（图、网页链接）先一路展开：
 * 编辑器只画看得见的那一截，从顶往下一屏一屏找，见到一条点一条
 */
async function expandAll(page: Page) {
  // 能滚的是中间一条那一整页（条目头、正文、对照一起滚）
  const sc = dtab(page).getByTestId('dream-view')
  const folds = dtab(page).locator('.cm-collapsedLines')
  await expect(dtab(page).locator('.cm-changedLine').first()).toBeVisible()
  await sc.evaluate((el) => (el.scrollTop = 0))
  for (let i = 0; i < 100; i++) {
    if (await folds.count()) {
      await folds.first().click()
      continue
    }
    if (await sc.evaluate((el) => (el.scrollTop + el.clientHeight >= el.scrollHeight - 1 ? true : ((el.scrollTop += el.clientHeight), false)))) break
  }
  await sc.evaluate((el) => (el.scrollTop = 0))
}

/** 回到梦游对照那个标签 */
const backToDream = (page: Page) => tabs(page).filter({ hasText: '梦游 ·' }).first().click()

test('用户截图那一处：补上的双链「相关：[[极光预报]]」点一下出预览卡，⌘点开那篇，⇧⌘点开在后面不切走；改前那栏、合一一样能点', async () => {
  const { run, page, panel } = await dreamed()
  try {
    // 左栏一行「极光 → 极光预报」（task-k0v8u）
    await openItem(page, panel, '极光预报')
    const link = after(page).locator('.cm-wikilink', { hasText: '极光预报' })
    await expect(link).toBeVisible()
    expect(await link.evaluate((e) => getComputedStyle(e).cursor)).toBe('pointer')

    // 点一下：和 ⌘ 悬停同一个浮窗（标题、在哪、整篇），按钮只有「打开」，不开标签
    const n = await tabs(page).count()
    await link.click()
    await expect(card(page)).toBeVisible()
    await expect(card(page).locator('.pk-t')).toHaveText('极光预报')
    await expect(card(page).locator('.pk-sub')).toHaveText('库根目录')
    await expect(card(page).getByTestId('peek-doc')).toContainText('每天下午看冰岛气象局的云量图')
    await expect(card(page).locator('.pk-head button')).toHaveText(['打开 ⌘点'])
    expect(await tabs(page).count()).toBe(n)
    await page.screenshot({ path: test.info().outputPath('card-wiki.png') })
    await page.keyboard.press('Escape')
    await expect(card(page)).toHaveCount(0)

    // ⇧⌘点：开在后面的新标签，还停在梦游对照
    await link.click({ modifiers: ['Meta', 'Shift'] })
    await expect(tabs(page)).toHaveCount(n + 1)
    await expect(tabOn(page)).toContainText('梦游 ·')
    // ⇧ 点不把对照里的字扩选上
    expect(await page.evaluate(() => window.getSelection()?.isCollapsed ?? true)).toBe(true)

    // ⌘点：中间开《极光预报》
    await link.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText('极光预报')

    // 没改的那一截（完整差异是合一的，改前改后同一栏）：附件图片点一下看大图（和文档里同一个，偏好「图片原比例最高400」），⌘点打开那张图（图在文首，没改的折着：先展开）
    await backToDream(page)
    await expandAll(page)
    const img = whole(page).locator('.cm-image img').first()
    // 和打开的文档同一条（偏好「图片原比例最高400」）：原比例、不放大、最高 400，1:4 的竖图画成 100 × 400
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBe(400)
    expect(await img.evaluate((e) => [(e as HTMLImageElement).offsetWidth, (e as HTMLImageElement).offsetHeight])).toEqual([100, 400])
    await img.click()
    const big = page.getByRole('dialog', { name: '查看大图' })
    await expect(big.locator('img')).toHaveAttribute('src', /%E5%B0%81%E9%9D%A2\.png$|封面\.png$/)
    await page.keyboard.press('Escape')
    await expect(big).toHaveCount(0)
    await img.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toContainText('封面.png')

    // 合一：一样 ⌘点
    await backToDream(page)
    if (!(await whole(page).count())) await dtab(page).getByTestId('dream-whole').click()
    await dtab(page).getByTestId('dream-diff-tools').getByRole('tab', { name: '合一' }).click()
    // 上面展开了没改的几段，编辑器只画看得见的那一截：「相关：」那一行在文末，在「完整差异」那一格里滚到底
    await whole(page).evaluate((el) => (el.scrollTop = el.scrollHeight))
    const uni = after(page).locator('.cm-wikilink', { hasText: '极光预报' }).first()
    await uni.scrollIntoViewIfNeeded()
    await uni.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText('极光预报')
  } finally {
    await run.close()
  }
})

test('网页链接：点一下卡上写网址，⌥⌘点在中间栏开一个网页标签', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await openItem(page, panel, '极光预报')
    // 网页链接在文首，没改的折着：先展开
    await expandAll(page)
    const web = after(page).locator('.cm-link', { hasText: '视频 · youtube.com' })
    await web.click()
    await expect(card(page).locator('.pk-sub')).toHaveText('youtube.com/watch?v=aurora')
    await expect(card(page).locator('.pk-head button')).toHaveText(['右栏打开 ⌘点'])
    await page.keyboard.press('Escape')
    const n = await tabs(page).count()
    await web.click({ modifiers: ['Meta', 'Alt'] })
    await expect(tabs(page)).toHaveCount(n + 1)
    await expect(tabOn(page)).not.toContainText('梦游 ·')
  } finally {
    await run.close()
  }
})

test('读 PDF 的笔记里「第 N 页」：点一下出预览卡（那页缩略图，和 AI 回答里的页码小牌一样，task-3e53q 已定 1），⌘点翻到那一页', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await openItem(page, panel, VIZ_TITLE)
    await expandAll(page)
    const pg = after(page).locator('.cm-link', { hasText: /^第 3 页$/ }).first()
    await pg.scrollIntoViewIfNeeded()
    const n = await tabs(page).count()
    await pg.click()
    await expect(card(page).locator('.pk-in')).toHaveClass(/\bk-pdf\b/)
    await expect(card(page).locator('.pk-sub')).toContainText('第 3 页')
    expect(await tabs(page).count()).toBe(n)
    await page.keyboard.press('Escape')
    await pg.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toContainText('.pdf')
    await expect(acts(page).getByTestId('pdf-pager')).toHaveText(/^3 \//, { timeout: 15_000 })
  } finally {
    await run.close()
  }
})

test('改名未收下：「冰岛行程」里换成的 [[极光 2]] 库里还没有，卡上说在梦游分支上，⌘点开梦游分支上那一份', async () => {
  const { run, page, panel } = await dreamed()
  try {
    // 左栏归类那一行：标题是新名字「极光 2」（task-k0v8u），中间点「冰岛行程」那个文件看它的改动
    await openItem(page, panel, /^极光 2/, '冰岛行程')
    // 改了的「 2」另包一层，一个双链拆成两截，点哪截都一样
    const link = after(page).locator('.cm-wikilink[data-target="极光 2"]').first()
    await link.scrollIntoViewIfNeeded()
    await link.click()
    await expect(card(page).locator('.pk-t')).toHaveText('极光 2')
    await expect(card(page).locator('.pk-sub')).toHaveText('梦游分支上的 · 收下后才在库里')
    await expect(card(page).getByTestId('peek-doc')).toContainText('视频 · youtube.com')
    await expect(card(page).locator('.pk-head button')).toHaveText(['打开分支上那份 ⌘点'])
    await page.screenshot({ path: test.info().outputPath('card-branch.png') })
    await page.keyboard.press('Escape')
    await link.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toContainText('极光 2 · 梦游分支上的')
    // 没开出「极光 2」空白新笔记
    expect(existsSync(join(run.vault, '极光 2.md'))).toBe(false)
  } finally {
    await run.close()
  }
})
