// 「收起中间栏」和「移到中间」整合成方向 A「网页占满」（task-05p2w，用户 2026-11-22：「可以 就用设计a」，偏好「网页占满一颗按钮」）：
// - 窗口右上角那颗只做「网页占满 ↔ 还原」，⌃⌘\、网页 ⋯ 里的「网页占满 / 还原」是同一个开关；文档标签条上不再有「收起中间栏」；
// - 占满时地址栏一直挂「记进《这篇》」小牌，带这次剪了几条；点开换一篇，或剪进收件箱；剪一段底栏「记进《X》」带「看一眼」；
//   （剪藏去处 2026-11-25 起小牌不占满也挂着，选的收件箱、文件夹记在这个网站的去处里，还原以后也照旧）
// - 「移到中间」改名「在中间开成一页」（剪的照剪藏去处，2026-11-25 起右边不再写「剪的进收件箱」），只在网页 ⋯ 里；那一页的 ⋯、标签右键「放回右栏」；
// - 混用的毛病：占满 → 在中间开成一页 → 放回右栏、在中间开成一页 → ⌃⌘\ → 放回右栏，中间那篇都看得见。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { acts, editorText, launch, leftView, rail, tabOn, type Running } from './app'
import { armMenus, pickMenu } from './menu'
import { fakeBook, type FakeBook } from './fixtures/fake-book'

const NOTE = '阅读/杀死一只知更鸟.md'
const OTHER = '阅读/读书笔记.md'
const BODY = '# 杀死一只知更鸟\n\n读到第三章。\n'

let book: FakeBook
test.beforeAll(async () => {
  book = await fakeBook()
})
test.afterAll(() => book.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const addr = (page: Page) => web(page).getByRole('textbox', { name: '网址' })
const tree = (page: Page) => page.getByRole('tree', { name: '全部文件' })
const toast = (page: Page) => page.getByTestId('toast')
const center = (page: Page) => page.locator('.win > main.center')
/** 网页那一组组头最右的「占满」（每一栏都能占满起，标题栏那颗拿掉了） */
const tbWeb = (page: Page) => page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn')
const chip = (page: Page) => page.getByTestId('clip-chip')
const chipMenu = (page: Page) => page.getByRole('menu', { name: '剪藏到' })
/** 剪藏去处重新设计的选择框（换一篇…）和还没配对时问的小菜单 */
const chooser = (page: Page) => page.getByTestId('clip-pick')
const askMenu = (page: Page) => page.getByTestId('clip-ask')
/** 选择框里打字找《读书笔记》、选它、换过去 */
async function pickOther(page: Page) {
  await expect(chooser(page)).toBeVisible()
  await chooser(page).getByRole('textbox', { name: '搜索文件夹、笔记' }).fill('读书')
  await chooser(page).getByRole('listbox', { name: '笔记' }).getByRole('option', { name: /^读书笔记/ }).click()
  await page.getByTestId('clip-pick-go').click()
  await expect(chooser(page)).toHaveCount(0)
}
const RIGHT = '.right.web webview.on'
const MIDDLE = '.wpane:not([hidden]) webview'

const guest = <T = unknown>(page: Page, code: string, sel = RIGHT): Promise<T> =>
  page.evaluate(
    ([c, s]) => {
      const w = document.querySelector(s!) as unknown as { executeJavaScript(c: string): Promise<unknown> } | null
      try {
        return w ? w.executeJavaScript(c!).catch(() => null) : null
      } catch {
        return null
      }
    },
    [code, sel],
  ) as Promise<T>

async function openTree(page: Page, path: string, title: string) {
  await leftView(page, '文件')
  const folder = tree(page).getByRole('treeitem').filter({ hasText: /^阅读/ }).first()
  const toggle = folder.getByRole('button', { name: '展开 阅读' })
  if (await toggle.count()) await toggle.click()
  await tree(page).locator(`[data-path="${path}"]`).click()
  await expect(tabOn(page)).toHaveText(title)
}

async function goBook(page: Page) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  await addr(page).click()
  await addr(page).fill(`${book.base}/chapter_preface/index.html`)
  await addr(page).press('Enter')
  await expect.poll(() => guest(page, 'location.href')).toBe(`${book.base}/chapter_preface/index.html`)
}

/** 网页上第 n 段（前言里的段落）的字 */
const para = (page: Page, n: number, sel = RIGHT) => guest<string>(page, `[...document.querySelectorAll('p')].filter((p) => p.textContent.trim().length > 20)[${n}].textContent.trim()`, sel)

/** 在网页上选一段，点黑色小条上的「剪藏」（真点：量小条在网页里的位置） */
async function clipFromPage(page: Page, text: string, sel = RIGHT) {
  await guest(page, `(() => { const p = [...document.querySelectorAll('p')].find((x) => x.textContent.includes(${JSON.stringify(text)})); p.scrollIntoView({ block: 'center' }); const r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r) })()`, sel)
  const where = `(() => { const h = document.getElementById('cn-clip-host'); if (!h || h.style.display === 'none') return null; const b = h.shadowRoot.querySelector('button.clip').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`
  await expect.poll(() => guest(page, where, sel)).not.toBeNull()
  const at = (await guest<{ x: number; y: number }>(page, where, sel))!
  const wv = (await page.locator(sel).boundingBox())!
  await page.mouse.click(wv.x + at.x, wv.y + at.y)
}

/** 收件箱里有没有一张卡写着这段 */
const inInbox = (vault: string, text: string) => {
  const dir = join(vault, '收件箱')
  return existsSync(dir) && readdirSync(dir).some((f) => f.endsWith('.md') && readFileSync(join(dir, f), 'utf8').includes(text.slice(0, 12)))
}

/** 按 ⌃⌘\（焦点放在软件窗口上，不在网页里） */
async function pressFull(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.locator('.titlebar').focus().catch(() => undefined)
  await page.keyboard.press('Control+Meta+Backslash')
}

test('网页占满：右上角那颗、⌃⌘\\、网页 ⋯ 是同一个开关；地址栏剪藏小牌写配对的那篇，能换一篇、解除配对（再剪先问）；「查看」还原、那段亮一下', async () => {
  test.setTimeout(180_000)
  const TEXT = `---\nread-along: ${book.base}/\n---\n${BODY}`
  const run: Running = await launch({ [NOTE]: TEXT, [OTHER]: '# 读书笔记\n\n杂记。\n' })
  const { page, vault } = run
  try {
    await openTree(page, NOTE, '杀死一只知更鸟')
    await goBook(page)
    // 文档标签条上不再有「收起中间栏」；右上角那颗写「网页占满」带键；地址栏小牌一直挂着（剪藏去处重新设计：只有图标，提示写配对的那篇）
    await expect(page.getByTestId('center-fold')).toHaveCount(0)
    await expect(tbWeb(page)).toHaveAccessibleName('占满：网页')
    await expect(tbWeb(page)).toHaveAttribute('data-key', '⌃⌘\\')
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《杀死一只知更鸟》')
    const before = (await web(page).boundingBox())!.width
    const mid = (await center(page).boundingBox())!.width

    // 点右上角：网页占满（宽了中间那么多），那颗变「还原」，地址栏挂「记进《杀死一只知更鸟》」
    await tbWeb(page).click()
    await expect(center(page)).toHaveClass(/folded/)
    await expect.poll(async () => Math.round((await web(page).boundingBox())!.width)).toBeGreaterThan(before + mid - 20)
    await expect(tbWeb(page)).toHaveAccessibleName('还原')
    await expect(tbWeb(page)).toHaveAttribute('aria-pressed', 'true')
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《杀死一只知更鸟》')
    // 小牌：26 见方、只有图标、不铺底（同这一排别的按钮），配了是强调色
    const look = await chip(page).evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { w: r.width, h: r.height, bg: getComputedStyle(el).backgroundColor }
    })
    expect(look).toEqual({ w: 26, h: 26, bg: 'rgba(0, 0, 0, 0)' })
    await expect(chip(page)).toHaveClass(/\bon\b/)

    // 剪一段：写进配对的那篇（看不见也照写，不问），底栏「剪进《杀死一只知更鸟》末尾」带「查看」
    const p0 = await para(page, 0)
    await clipFromPage(page, p0.slice(0, 16))
    await expect(toast(page)).toContainText('剪藏到《杀死一只知更鸟》末尾')
    await expect(toast(page).getByRole('button', { name: '查看' })).toBeVisible()
    await expect(chooser(page)).toHaveCount(0)
    await expect(askMenu(page)).toHaveCount(0)
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8'), { timeout: 10_000 }).toContain(p0.slice(0, 16))

    // 点小牌：「剪藏到」· 这篇（打勾）· 换一篇… · 新建笔记… ｜ 解除配对
    await chip(page).click()
    const m = chipMenu(page)
    await expect(m).toBeVisible()
    await expect(m.getByRole('menuitem')).toHaveText([/杀死一只知更鸟/, '换一篇…', '新建笔记…', '解除配对'])

    // 换一篇…：选择框里选《读书笔记》；小牌跟着变，再剪的进它
    await m.getByRole('menuitem', { name: '换一篇…' }).click()
    await pickOther(page)
    await expect(toast(page)).toContainText('已切换到《读书笔记》')
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《读书笔记》')
    const p1 = await para(page, 1)
    await clipFromPage(page, p1.slice(0, 16))
    await expect(toast(page)).toContainText('剪藏到《读书笔记》末尾')
    await expect.poll(() => readFileSync(join(vault, OTHER), 'utf8'), { timeout: 10_000 }).toContain(p1.slice(0, 16))
    expect(readFileSync(join(vault, NOTE), 'utf8')).not.toContain(p1.slice(0, 16))

    // 解除配对：小牌灰着；再剪先问（小菜单），「放进当前笔记」是看不见的中间那篇
    await chip(page).click()
    await chipMenu(page).getByRole('menuitem', { name: '解除配对' }).click()
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到…')
    const p2 = await para(page, 2)
    await clipFromPage(page, p2.slice(0, 16))
    await expect(askMenu(page)).toBeVisible()
    // 焦点进了小菜单再按键（机器忙时网页晚一两帧才交出焦点）
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="clip-ask"]'))).toBe(true)
    await expect(askMenu(page).getByRole('menuitem').first()).toContainText('杀死一只知更鸟')
    await page.keyboard.press('Enter')
    await expect(toast(page)).toContainText('剪藏到《杀死一只知更鸟》末尾 · 已配对')
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8'), { timeout: 10_000 }).toContain(p2.slice(0, 16))

    // ⌃⌘\：还原，中间那篇回来；再按一次又占满，小牌照旧写配对的那篇
    await pressFull(page)
    await expect(center(page)).not.toHaveClass(/folded/)
    await expect(tbWeb(page)).toHaveAccessibleName('占满：网页')
    await expect.poll(() => editorText(page)).toContain(p0.slice(0, 16))
    await pressFull(page)
    await expect(center(page)).toHaveClass(/folded/)
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《杀死一只知更鸟》')
    // 小牌「换一篇…」选回《读书笔记》
    await chip(page).click()
    await chipMenu(page).getByRole('menuitem', { name: '换一篇…' }).click()
    await pickOther(page)
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《读书笔记》')

    // 网页 ⋯：浏览器一组是「还原 ⌃⌘\」「在中间开成一页」，没有「网页拉到最宽」；点「还原」还原
    await web(page).getByRole('button', { name: '更多' }).click()
    const more = web(page).getByRole('menu', { name: '更多' })
    await expect(more.getByRole('menuitem', { name: /^还原/ })).toContainText('⌃⌘\\')
    await expect(more.getByRole('menuitem', { name: /在中间开成一页/ })).not.toContainText('剪的进收件箱')
    await expect(more.getByText('网页拉到最宽')).toHaveCount(0)
    await expect(more.getByText('网页移到中间')).toHaveCount(0)
    await more.getByRole('menuitem', { name: /^还原/ }).click()
    await expect(center(page)).not.toHaveClass(/folded/)
    await web(page).getByRole('button', { name: '更多' }).click()
    await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: /^网页占满/ }).click()
    await expect(center(page)).toHaveClass(/folded/)

    // 剪一段，点底栏「看一眼」：还原，开着《读书笔记》，刚剪的那段亮一下（左边一道竖线）
    const p3 = await para(page, 3)
    await clipFromPage(page, p3.slice(0, 16))
    await expect(toast(page)).toContainText('剪藏到《读书笔记》末尾')
    await toast(page).getByRole('button', { name: '查看' }).click()
    await expect(center(page)).not.toHaveClass(/folded/)
    await expect(tabOn(page)).toHaveText('读书笔记')
    await expect.poll(() => editorText(page)).toContain(p3.slice(0, 16))
    await expect(page.locator('main.center .cm-flashbar:not([hidden])')).toBeVisible()
  } finally {
    await run.close()
  }
})

test('没配对的网页占满：剪的时候先问（小菜单），「保存到当前笔记」是看不见的中间那篇，接在末尾并配对；不进收件箱', async () => {
  test.setTimeout(120_000)
  const run = await launch({ 'a.md': '# 甲\n\n正文。\n' })
  const { page, vault } = run
  try {
    await page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: '文件', exact: true }).click()
    await tree(page).locator('[data-path="a.md"]').click()
    await expect(tabOn(page)).toHaveText('a')
    await goBook(page)
    await tbWeb(page).click()
    await expect(center(page)).toHaveClass(/folded/)
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到…')
    const p0 = await para(page, 0)
    await clipFromPage(page, p0.slice(0, 16))
    await expect(askMenu(page)).toBeVisible()
    // 焦点进了小菜单再按键（机器忙时网页晚一两帧才交出焦点）
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="clip-ask"]'))).toBe(true)
    await page.keyboard.press('Enter')
    await expect(toast(page)).toContainText('剪藏到《a》末尾 · 已配对')
    await expect.poll(() => readFileSync(join(vault, 'a.md'), 'utf8'), { timeout: 10_000 }).toContain(p0.slice(0, 16))
    expect(inInbox(vault, p0)).toBe(false)
    await expect(chip(page)).toHaveClass(/\bon\b/)
  } finally {
    await run.close()
  }
})

test('混用一：占满 → 网页 ⋯ 在中间开成一页（剪的照剪藏去处，右上角那颗不出）→ 这一页 ⋯ 移回右栏：中间那篇看得见', async () => {
  test.setTimeout(120_000)
  const TEXT = `---\nread-along: ${book.base}/\n---\n${BODY}`
  const run = await launch({ [NOTE]: TEXT })
  const { page, vault } = run
  try {
    await openTree(page, NOTE, '杀死一只知更鸟')
    await goBook(page)
    await tbWeb(page).click()
    await expect(center(page)).toHaveClass(/folded/)

    await web(page).getByRole('button', { name: '更多' }).click()
    await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: /在中间开成一页/ }).click()
    // 网页开成中间的一页：中间看得见（不再收着），右上角那颗不出
    await expect(page.locator(MIDDLE)).toBeVisible()
    await expect(center(page)).not.toHaveClass(/folded/)
    await expect(tbWeb(page)).toHaveCount(0)
    await expect(chip(page)).toHaveCount(0)
    // 在这一页上剪的照剪藏去处：这个网站配好对的那篇（以前一律进收件箱）
    await expect.poll(() => guest(page, 'document.readyState', MIDDLE)).toBe('complete')
    const p0 = await para(page, 0, MIDDLE)
    await clipFromPage(page, p0.slice(0, 16), MIDDLE)
    await expect(toast(page)).toContainText('剪藏到《杀死一只知更鸟》')
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8'), { timeout: 10_000 }).toContain(p0.slice(0, 16))
    expect(inInbox(vault, p0)).toBe(false)

    // 这一页标签条右端 ⋯ › 放回右栏：网页回右栏，中间那篇看得见，右上角那颗回来写「网页占满」
    await acts(page).getByRole('button', { name: '更多' }).click()
    await page.getByRole('dialog', { name: '这一页' }).getByRole('menuitem', { name: /移回右栏/ }).click()
    await expect(page.locator(MIDDLE)).toHaveCount(0)
    await expect(web(page)).toBeVisible()
    await expect(center(page)).not.toHaveClass(/folded/)
    await expect(tabOn(page)).toHaveText('杀死一只知更鸟')
    await expect(page.locator('main.center .cm-content')).toBeVisible()
    await expect(tbWeb(page)).toHaveAccessibleName('占满：网页')
  } finally {
    await run.close()
  }
})

test('混用二：网页 ⋯ 在中间开成一页 → 按 ⌃⌘\\（什么都不记）→ 标签右键移回右栏：中间那篇看得见', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [NOTE]: BODY })
  const { page } = run
  const dirs = [dirname(run.vault)]
  try {
    await armMenus(run)
    await openTree(page, NOTE, '杀死一只知更鸟')
    await goBook(page)
    await web(page).getByRole('button', { name: '更多' }).click()
    await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: /在中间开成一页/ }).click()
    await expect(page.locator(MIDDLE)).toBeVisible()
    // 每一栏都能占满起：⌃⌘\ 占满当前这栏（中间开着的这一页），不是网页那一组
    await pressFull(page)
    await expect(center(page)).toHaveClass(/maxed/)
    await expect(center(page)).not.toHaveClass(/folded/)

    await page.locator('.center .tabs .tab.on').click({ button: 'right' })
    await pickMenu(run, '移回右栏')
    // 布局变了：先回原样
    await expect(page.getByTestId('max-hint')).toHaveCount(0)
    await expect(page.locator(MIDDLE)).toHaveCount(0)
    await expect(web(page)).toBeVisible()
    await expect(center(page)).not.toHaveClass(/folded/)
    await expect(tabOn(page)).toHaveText('杀死一只知更鸟')
    await expect(page.locator('main.center .cm-content')).toBeVisible()
    await expect(tbWeb(page)).toHaveAccessibleName('占满：网页')
  } finally {
    await run.close({ keep: true })
    for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 })
  }
})
