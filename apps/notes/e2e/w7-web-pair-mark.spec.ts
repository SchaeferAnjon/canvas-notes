// 网页标签上的配对小标（task-z5jh4，偏好「网页标签配对小标能点开笔记」；2026-12-11 起在左边竖排标签条上，task-xk3cn）：
// 竖排条收起时网站图标右下角一个小笔记记号、不能点；弹出时名字后面那颗，鼠标移到标签上时小标和关闭的 × 都在、互不遮挡；
// 点小标在中间打开那篇配好对的笔记（开着就切过去，网页不跟着跳走），一个网页配了几篇时弹菜单选；点标签本身照样换网页、点 × 照样关。
// 本机假的在线书（fixtures/fake-book.ts），不上网。
import { expect, test, type Locator, type Page } from '@playwright/test'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { launch, openNote, rail, tabOn } from './app'
import { fakeBook, type FakeBook } from './fixtures/fake-book'

const NOTE = '课程/学习笔记：动手学深度学习.md'
const TITLE = '学习笔记：动手学深度学习'
const NOTE2 = '课程/第二章的习题.md'
const TITLE2 = '第二章的习题'

let book: FakeBook
test.beforeAll(async () => {
  book = await fakeBook()
})
test.afterAll(() => book.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const webTabs = (page: Page) => web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')
const addr = (page: Page) => web(page).getByRole('textbox', { name: '网址' })
const centerTabs = (page: Page, title: string) => page.locator('.center .tabs .tab').filter({ hasText: new RegExp(`^${title}$`) })
const paired = (book: string, title: string) => `---\nread-along: ${book}/\n---\n# ${title}\n\n记一句。\n`

const guestUrl = (page: Page) =>
  page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<string> }).executeJavaScript('location.href'))

async function go(page: Page, u: string) {
  await addr(page).click()
  await addr(page).fill(u)
  await addr(page).press('Enter')
  await expect.poll(() => guestUrl(page)).toBe(u)
}

async function newTab(page: Page, u: string) {
  await web(page).getByRole('button', { name: '新标签页' }).click()
  await go(page, u)
}

type Box = { x: number; y: number; w: number; h: number }
type Part = Box & { shown: boolean; hit: boolean }

/** 竖排标签条弹出（鼠标停在这个标签的名字上），量小标、×：看得见没有、正中间点下去点到的是不是它 */
async function hoverMeasure(page: Page, tab: Locator) {
  const tb = (await tab.boundingBox())!
  await page.mouse.move(tb.x + 14, tb.y + tb.height / 2)
  await expect(web(page).locator('nav.vt')).toHaveClass(/wide/)
  await expect.poll(async () => Math.round((await web(page).locator('nav.vt').boundingBox())!.width)).toBe(240)
  await page.mouse.move(tb.x + 60, tb.y + tb.height / 2)
  await page.waitForTimeout(150)
  return tab.evaluate((el) => {
    const box = (e: Element): Box => {
      const r = e.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    }
    const part = (e: Element | null): Part | null => {
      if (!e) return null
      const s = getComputedStyle(e)
      const b = box(e)
      const t = document.elementFromPoint(b.x + b.w / 2, b.y + b.h / 2)
      return { ...b, shown: s.display !== 'none' && s.visibility === 'visible' && Number(s.opacity) > 0.9 && b.w > 0, hit: !!t && (t === e || e.contains(t)) }
    }
    return { tab: box(el), mark: part(el.querySelector('.wpm')), x: part(el.querySelector('.vt-close')), name: box(el.querySelector('.vt-ti')!) }
  })
}

const apart = (a: Box, b: Box) => a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5
const inside = (a: Box, o: Box) => a.x >= o.x - 0.5 && a.x + a.w <= o.x + o.w + 0.5 && a.y >= o.y - 0.5 && a.y + a.h <= o.y + o.h + 0.5

/** 悬停时小标、× 都看得见、点得到，各自完整在标签里，两个的框不重叠，名字至少 4 个字宽 */
function expectBoth(m: Awaited<ReturnType<typeof hoverMeasure>>, what: string) {
  expect(m.mark, `${what}：有小标`).not.toBeNull()
  expect(m.mark!.shown, `${what}：小标看得见`).toBe(true)
  expect(m.mark!.hit, `${what}：小标点得到（没被盖住）`).toBe(true)
  expect(m.x!.shown, `${what}：× 看得见`).toBe(true)
  expect(m.x!.hit, `${what}：× 点得到`).toBe(true)
  expect(inside(m.mark!, m.tab), `${what}：小标整个在标签里`).toBe(true)
  expect(inside(m.x!, m.tab), `${what}：× 整个在标签里`).toBe(true)
  expect(apart(m.mark!, m.x!), `${what}：小标 ${JSON.stringify(m.mark)} 和 × ${JSON.stringify(m.x)} 重叠`).toBe(true)
  expect(apart(m.name, m.mark!), `${what}：名字和小标不压着`).toBe(true)
  expect(m.name.w, `${what}：名字的宽`).toBeGreaterThanOrEqual(52)
}

test('竖排标签上的配对小标：收起时图标右下角一个记号、不能点；弹出时小标和 × 都在、不重叠；点小标中间打开那篇（开着就切过去），网页不跳走；点标签照样换、点 × 照样关', async () => {
  test.setTimeout(150_000)
  const run = await launch({ [NOTE]: paired(book.base, TITLE), 'x.md': '# x\n\n随手记。\n' })
  const { page } = run
  try {
    await openNote(page, 'x')
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const A = `${book.base}/chapter_preliminaries/ndarray.html`
    const B = `${book.base}/chapter_preliminaries/pandas.html`
    await go(page, A)
    await newTab(page, B)
    await expect(webTabs(page)).toHaveCount(2)
    const cur = webTabs(page).nth(1)
    const other = webTabs(page).nth(0)
    await expect(cur).toHaveAttribute('aria-selected', 'true')
    // 收起：两个标签的图标右下角都有记号，只是记号（不是按钮）
    await page.mouse.move(10, 600)
    await expect(web(page).locator('nav.vt')).not.toHaveClass(/wide/)
    await expect(web(page).locator('.vt-tab .vt-pmk')).toHaveCount(2)
    await expect(web(page).locator('.vt-tab .wpm')).toHaveCount(0)
    expect(await web(page).locator('.vt-tab .vt-pmk').first().evaluate((e) => e.tagName)).toBe('SPAN')

    // 弹出：当前那个悬停时小标和 × 都在
    const mc = await hoverMeasure(page, cur)
    expectBoth(mc, '当前标签')
    // 两个标签上都有小标，提示写清是哪篇
    const tip = `打开配对的笔记《${TITLE}》`
    await expect(cur.locator('.wpm')).toHaveAttribute('data-tip', tip)
    await expect(other.locator('.wpm')).toHaveAttribute('data-tip', tip)
    await expect(cur.getByRole('button', { name: tip })).toHaveCount(1)
    // 点小标：中间打开那篇；网页还在这一页（不跟着跳到读到哪）
    await cur.getByRole('button', { name: tip }).click()
    await expect(tabOn(page)).toHaveText(TITLE)
    await expect(webTabs(page).nth(1)).toHaveAttribute('aria-selected', 'true')
    expect(await guestUrl(page)).toBe(B)

    // 中间换回 x，再点别的那个标签上的小标：已经开着的那篇切过去（不另开一个），这个网页标签换到前面
    await centerTabs(page, 'x').click()
    await expect(tabOn(page)).toHaveText('x')
    const mo = await hoverMeasure(page, other)
    expectBoth(mo, '别的标签')
    await other.getByRole('button', { name: tip }).click()
    await expect(tabOn(page)).toHaveText(TITLE)
    await expect(centerTabs(page, TITLE)).toHaveCount(1)
    await expect(webTabs(page).nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => guestUrl(page)).toBe(A)

    // 点标签本身照样换网页（点名字那里）
    await webTabs(page).nth(1).locator('.vt-tl').click()
    await expect(webTabs(page).nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => guestUrl(page)).toBe(B)
    // 中间换回 x（右栏跟着换回 x 上次看的那一页），点另一个标签的小标：中间开那篇，右栏留在点的那个网页上
    await centerTabs(page, 'x').click()
    await expect(webTabs(page).nth(0)).toHaveAttribute('aria-selected', 'true')
    await hoverMeasure(page, webTabs(page).nth(1))
    await webTabs(page).nth(1).getByRole('button', { name: tip }).click()
    await expect(tabOn(page)).toHaveText(TITLE)
    await expect(webTabs(page).nth(1)).toHaveAttribute('aria-selected', 'true')
    await page.waitForTimeout(300)
    await expect(webTabs(page).nth(1)).toHaveAttribute('aria-selected', 'true')

    // × 照样关：悬停点 ×，剩一个
    await webTabs(page).nth(0).hover()
    await webTabs(page).nth(0).getByRole('button', { name: '关闭标签页' }).click()
    await expect(webTabs(page)).toHaveCount(1)
    const one = await hoverMeasure(page, webTabs(page).nth(0))
    expectBoth(one, '只剩一个标签')
  } finally {
    await run.close()
  }
})

test('一个网页配了两篇：点小标弹菜单选哪篇，选了在中间打开那篇', async () => {
  test.setTimeout(90_000)
  const run = await launch({ [NOTE]: paired(book.base, TITLE), [NOTE2]: paired(book.base, TITLE2), 'x.md': '# x\n' })
  const { page } = run
  try {
    await armMenus(run)
    await openNote(page, 'x')
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, `${book.base}/chapter_preliminaries/ndarray.html`)
    // 竖排标签条弹出才有这颗（task-xk3cn）
    await webTabs(page).first().hover()
    const mark = webTabs(page).first().locator('.wpm')
    await expect(mark).toHaveAttribute('data-tip', `打开配对的笔记：《${TITLE2}》《${TITLE}》`)
    await mark.click()
    const m = await openedMenu(run)
    // 按名字排（拼音）
    expect(menuLabels(m)).toEqual([`《${TITLE2}》`, `《${TITLE}》`])
    await pickMenu(run, `《${TITLE2}》`)
    await expect(tabOn(page)).toHaveText(TITLE2)
  } finally {
    await run.close()
  }
})
