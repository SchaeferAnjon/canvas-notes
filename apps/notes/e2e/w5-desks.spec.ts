// 长期一起看的网页和笔记 · 方向 B「存成书桌」（task-kbnc0，原型 /private/tmp/canvas-notes-webpair/proto.html#scene=b）：
// 一张书桌记下中间开着哪几篇、右栏哪几个网页、各读到哪、左栏和网页开没开；存在库里 .canvas-notes/书桌/<名字>.json、跟着 Git 走；
// 从左栏「书桌」或 ⌘K 一下恢复，底栏「回到刚才」、⌘Z、后退、最上面那张「刚才」都回得去；开着时自动记下改动；改名、删（能撤回）、用现在的样子更新。
// 书桌里的网页是配好对的那本书时，读到哪用 读到哪.json 那一份（和方向 A 同一份）。
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, leftView, pane, rail, tabOn, type Running } from './app'
import { BOOK, fakeBook, type FakeBook, SLOW, SLOW_HEAD, TARGET, TARGET_HEAD } from './fixtures/fake-book'

const A = '课程/学习笔记：动手学深度学习.md'
const B = '课程/小论文计划.md'
const A_TEXT = '# 学习笔记：动手学深度学习\n\n张量 = n 维数组。\n'
const B_TEXT = '# 小论文计划\n\n先读两本书。\n'

let book: FakeBook
let other: FakeBook
test.beforeAll(async () => {
  book = await fakeBook()
  other = await fakeBook()
})
test.afterAll(async () => {
  await book.close()
  await other.close()
})

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const webTabs = (page: Page) => web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')
const addr = (page: Page) => web(page).getByRole('textbox', { name: '网址' })
const tree = (page: Page) => page.getByRole('tree', { name: '全部文件' })
const toast = (page: Page) => page.getByTestId('toast')
const away = (page: Page) => page.getByTestId('desk-away')
const desks = (page: Page) => page.locator('aside.side[aria-label="书桌"]')
const card = (page: Page, name: string) => desks(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: new RegExp(`^书桌「${name}」`) }) })
const deskPath = (vault: string, name: string) => join(vault, '.canvas-notes/书桌', `${name}.json`)
const readDesk = (vault: string, name: string) => JSON.parse(readFileSync(deskPath(vault, name), 'utf8'))
const readPos = (vault: string): Record<string, { head?: string }> => {
  try {
    return JSON.parse(readFileSync(join(vault, '.canvas-notes/读到哪.json'), 'utf8'))
  } catch {
    return {}
  }
}
const centerTabs = (page: Page) => page.getByTestId('tab-list').locator('.tab .tl .truncate')

const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => {
    const w = document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> } | null
    try {
      return w ? w.executeJavaScript(c).catch(() => null) : null
    } catch {
      return null
    }
  }, code) as Promise<T>

const where = (page: Page, text: string) =>
  guest<{ top: number; bottom: number; vh: number; scrolled: number } | null>(
    page,
    `(() => { const el = [...document.querySelectorAll('p')].find((p) => p.textContent.includes(${JSON.stringify(text.slice(0, 20))})); if (!el) return null;
      const r = el.getBoundingClientRect(); const sc = document.querySelector('main.mdl-layout__content') || document.scrollingElement;
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, scrolled: Math.round(sc.scrollTop) } })()`,
  )

async function expectInView(page: Page, text: string) {
  await expect
    .poll(async () => {
      const w = await where(page, text)
      return !!w && w.scrolled > 0 && w.top >= 0 && w.bottom <= w.vh
    }, { timeout: 15_000 })
    .toBe(true)
}

/** 像人一样滚：指针放在网页上，滚轮一下一下往下滚，滚到那段压着读的那一行（网页高的 18% 处，软件按这一行认读到哪） */
async function wheelTo(page: Page, text: string) {
  const box = (await web(page).locator('webview.on').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 200; i++) {
    const w = await where(page, text)
    const line = w ? w.vh * 0.18 : 0
    if (w && w.top <= line - 4 && w.bottom >= line + 4) return page.waitForTimeout(600)
    await page.mouse.wheel(0, w && w.top < line ? -40 : 40)
    await page.waitForTimeout(40)
  }
  throw new Error(`滚不到「${text.slice(0, 12)}」`)
}

async function go(page: Page, u: string) {
  await addr(page).click()
  await addr(page).fill(u)
  await addr(page).press('Enter')
  await expect.poll(() => guest(page, 'location.href')).toBe(u)
}

async function openInTree(page: Page, path: string) {
  await leftView(page, '文件')
  const folder = tree(page).getByRole('treeitem').filter({ hasText: /^课程/ }).first()
  const toggle = folder.getByRole('button', { name: '展开 课程' })
  if (await toggle.count()) await toggle.click()
  await tree(page).locator(`[data-path="${path}"]`).click()
}

/** 关掉软件、同一个库再开（launch 自己另建的临时库不用，CN_VAULT 指回原来的库）；userData 给了是同一台 Mac，没给是换一台 */
async function relaunch(run: Running, vault: string, userData?: string): Promise<Running> {
  await run.close({ keep: true })
  return launch({ 'x.md': '# x\n' }, { CN_VAULT: vault, ...(userData ? { CN_USER_DATA: userData } : {}) })
}

async function palette(page: Page, q: string, row: string | RegExp) {
  await page.locator('main.center').click({ position: { x: 200, y: 300 } })
  await page.keyboard.press('Meta+k')
  const pal = page.getByRole('dialog', { name: '搜索和命令' })
  await pal.getByRole('textbox').fill(q)
  await pal.getByRole('option').filter({ hasText: row }).first().click()
}

test('存一张书桌 → 换一台 Mac 什么都没开 → 从左栏「书桌」恢复：篇、标签、各自读到哪都对；⌘K 也行；底栏「回到刚才」；文件在 .canvas-notes/书桌/、跟着 Git 走', async () => {
  test.setTimeout(240_000)
  let run = await launch({ [A]: `---\nread-along: ${book.base}/\n---\n${A_TEXT}`, [B]: B_TEXT })
  const vault = run.vault
  const dirs = [dirname(run.vault)]
  try {
    let page = run.page
    // 中间开两篇；右栏三个网页：配好对的书（读到 2.1.4）、另一个网站的两页
    await openInTree(page, B)
    await openInTree(page, A)
    await expect(web(page)).toBeVisible()
    await go(page, `${book.base}/chapter_preliminaries/ndarray.html`)
    await wheelTo(page, TARGET)
    await expect.poll(() => readPos(vault)[`${book.base}/`]?.head ?? '', { timeout: 10_000 }).toBe(TARGET_HEAD)
    await web(page).locator('button.vt-new').click()
    await go(page, `${other.base}/chapter_preface/index.html`)
    await web(page).locator('button.vt-new').click()
    await go(page, `${other.base}/`)
    // 回到书那个标签（存的时候它在前面）
    await webTabs(page).first().locator('.vt-tl').click()
    await expect.poll(() => guest(page, 'location.href')).toBe(`${book.base}/chapter_preliminaries/ndarray.html`)

    // ⌘K「存成书桌…」：列出会记下什么，别的网页默认不勾
    await palette(page, '存储为书桌', '存储为书桌…')
    const dlg = page.getByRole('dialog', { name: '存储为书桌' })
    await expect(dlg.getByRole('textbox', { name: '书桌的名字' })).toHaveValue(BOOK)
    await expect(dlg.getByRole('checkbox', { name: /学习笔记：动手学深度学习/ })).toBeChecked()
    await expect(dlg.getByRole('checkbox', { name: /小论文计划/ })).toBeChecked()
    const webChecks = dlg.getByRole('group', { name: '右栏的网页' }).getByRole('checkbox')
    await expect(webChecks).toHaveCount(3)
    await expect(webChecks.nth(0)).toBeChecked()
    await expect(webChecks.nth(0)).toContainText(`读到 ${TARGET_HEAD}`)
    await expect(webChecks.nth(1)).not.toBeChecked()
    // 另一个网站刚开 0.3 秒内网页还没报读到哪：对话框打开时问一遍，这一行也写读到哪
    await expect(webChecks.nth(1)).toContainText('读到 关于本书')
    await expect(webChecks.nth(2)).not.toBeChecked()
    await webChecks.nth(1).click()
    await expect(dlg.getByRole('switch', { name: /开着时自动记下改动/ })).toBeChecked()
    await expect(dlg).toContainText(`存在 .canvas-notes/书桌/${BOOK}.json，跟着 Git 走`)
    await dlg.getByRole('button', { name: '存储为书桌', exact: true }).click()
    await expect(dlg).toHaveCount(0)
    await expect(toast(page)).toContainText(`已保存书桌「${BOOK}」：2 篇笔记、2 个网页`)

    // 文件：两篇、两个网页；书那个标签记的是「这本书」（读到哪用 读到哪.json 那一份），另一个网站的记自己读到哪
    const d = readDesk(vault, BOOK)
    expect(d.notes).toEqual([B, A])
    expect(d.active).toBe(A)
    expect(d.web.map((t: { url: string }) => t.url)).toEqual([`${book.base}/chapter_preliminaries/ndarray.html`, `${other.base}/chapter_preface/index.html`])
    expect(d.web[0].book).toBe(`${book.base}/`)
    expect(d.web[0].pos).toBeUndefined()
    expect(d.web[1].pos?.url).toBe(`${other.base}/chapter_preface/index.html`)
    expect(d.auto).toBe(true)
    // 左栏换到「书桌」：这张开着，改动自动记下
    await expect(card(page, BOOK)).toContainText('2 篇笔记 · 2 个网页')
    await expect(card(page, BOOK)).toContainText('开着 · 改动自动记下')

    // 换一台 Mac：同一个库，本机什么都没记
    run = await relaunch(run, vault)
    dirs.push(dirname(run.vault))
    page = run.page
    await expect(tabOn(page)).toHaveText('首页')
    await expect(web(page)).toBeHidden()
    await leftView(page, '书桌')
    await expect(card(page, BOOK)).toContainText('2 篇笔记 · 2 个网页')
    await expect(card(page, BOOK)).toContainText(/上次 /)
    await card(page, BOOK).click()
    await expect(centerTabs(page)).toHaveText(['小论文计划', '学习笔记：动手学深度学习'])
    await expect(tabOn(page)).toHaveText('学习笔记：动手学深度学习')
    await expect(web(page)).toBeVisible()
    await expect(webTabs(page)).toHaveCount(2)
    await expect.poll(() => guest(page, 'location.href')).toBe(`${book.base}/chapter_preliminaries/ndarray.html`)
    await expectInView(page, TARGET)
    await expect(toast(page)).toContainText(`网页回到「${TARGET_HEAD}」那段`)
    await expect(away(page)).toContainText(`已切到书桌「${BOOK}」`)
    // 回到刚才（底栏那句一直在）：首页、右栏收着
    await away(page).getByRole('button', { name: '回到刚才' }).click()
    await expect(centerTabs(page)).toHaveText(['首页'])
    await expect(web(page)).toBeHidden()
    await expect(toast(page)).toContainText('回到了刚才的样子')

    // ⌘K 里「书桌」一组，打字搜名字也行
    await page.locator('main.center').click({ position: { x: 200, y: 300 } })
    await page.keyboard.press('Meta+k')
    const pal = page.getByRole('dialog', { name: '搜索和命令' })
    await expect(pal.locator('.pal-sec[data-g="desks"] .pal-g')).toHaveText('书桌')
    await expect(pal.locator('.pal-sec[data-g="desks"] .pal-row')).toContainText([`书桌：${BOOK}`])
    await pal.getByRole('textbox').fill('动手学')
    await pal.getByRole('option').filter({ hasText: `书桌：${BOOK}` }).first().click()
    await expect(centerTabs(page)).toHaveText(['小论文计划', '学习笔记：动手学深度学习'])
    await expectInView(page, TARGET)

    // 跟着 Git 走：提交里有这张书桌
    await page.evaluate(() => window.cn.commit())
    const files = execFileSync('git', ['-C', vault, 'log', '--name-only', '--format='], { encoding: 'utf8' })
    expect(files).toContain(`.canvas-notes/书桌/${BOOK}.json`)
  } finally {
    await run.close({ keep: true })
    for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('开着时自动记下多开的标签；「⋯」里改名、用现在的样子更新、删掉（笔记和网页都不动，底栏可撤销）', async () => {
  test.setTimeout(180_000)
  const run = await launch({ [A]: A_TEXT, [B]: B_TEXT })
  const { page, vault } = run
  try {
    await openInTree(page, A)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, `${book.base}/chapter_preface/index.html`)
    // 左栏「书桌」的 +：存成书桌
    await leftView(page, '书桌')
    await expect(desks(page)).toContainText('书桌保存中间打开的笔记、右栏的网页和各自的阅读位置。点击即切换到该书桌，按后退返回切换前。')
    await desks(page).getByRole('button', { name: '将当前布局存储为书桌' }).click()
    const dlg = page.getByRole('dialog', { name: '存储为书桌' })
    await dlg.getByRole('textbox', { name: '书桌的名字' }).fill('读书')
    await dlg.getByRole('button', { name: '存储为书桌', exact: true }).click()
    await expect.poll(() => existsSync(deskPath(vault, '读书'))).toBe(true)
    expect(readDesk(vault, '读书').web).toHaveLength(1)

    // 开着：多开一个网页、一篇笔记，自动记下
    await web(page).locator('button.vt-new').click()
    await go(page, `${other.base}/`)
    await openInTree(page, B)
    await expect.poll(() => readDesk(vault, '读书').web.length, { timeout: 10_000 }).toBe(2)
    await expect.poll(() => readDesk(vault, '读书').notes, { timeout: 10_000 }).toEqual([A, B])

    // 改名
    await leftView(page, '书桌')
    await card(page, '读书').hover()
    await card(page, '读书').getByRole('button', { name: '这张书桌的菜单' }).click()
    const menu = page.getByRole('dialog', { name: '书桌「读书」' })
    await expect(menu.getByRole('menuitem')).toHaveText([/^打开/, /^用现在的样子更新/, /^重命名…/, /^删除此书桌/])
    await menu.getByRole('menuitem', { name: /^重命名…/ }).click()
    const input = desks(page).getByRole('textbox', { name: '书桌的名字' })
    await input.fill('动手学深度学习')
    await input.press('Enter')
    await expect.poll(() => existsSync(deskPath(vault, '动手学深度学习'))).toBe(true)
    expect(existsSync(deskPath(vault, '读书'))).toBe(false)
    expect(readDesk(vault, '动手学深度学习').name).toBe('动手学深度学习')

    // 「用现在的样子更新」：照现在开着的写一遍
    await card(page, '动手学深度学习').hover()
    await card(page, '动手学深度学习').getByRole('button', { name: '这张书桌的菜单' }).click()
    await page.getByRole('dialog', { name: '书桌「动手学深度学习」' }).getByRole('menuitem', { name: /^用现在的样子更新/ }).click()
    await expect(toast(page)).toContainText('书桌「动手学深度学习」更新成现在的样子了')
    const before = readFileSync(deskPath(vault, '动手学深度学习'), 'utf8')
    expect(JSON.parse(before).web).toHaveLength(2)

    // 删掉：只删这张卡，笔记和网页都不动；撤回放回原样
    await card(page, '动手学深度学习').hover()
    await card(page, '动手学深度学习').getByRole('button', { name: '这张书桌的菜单' }).click()
    await page.getByRole('dialog', { name: '书桌「动手学深度学习」' }).getByRole('menuitem', { name: /^删除此书桌/ }).click()
    await expect.poll(() => existsSync(deskPath(vault, '动手学深度学习'))).toBe(false)
    await expect(toast(page)).toContainText('已删除书桌「动手学深度学习」：笔记和网页未更改')
    await expect(webTabs(page)).toHaveCount(2)
    await expect(centerTabs(page)).toHaveText(['首页', '学习笔记：动手学深度学习', '小论文计划'])
    await toast(page).getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => (existsSync(deskPath(vault, '动手学深度学习')) ? readFileSync(deskPath(vault, '动手学深度学习'), 'utf8') : '')).toBe(before)
    await expect(toast(page)).toContainText('书桌回来了')
    await expect(card(page, '动手学深度学习')).toBeVisible()

    // 笔记改了名：书桌里记着的路径跟着换（和置顶一样）
    await page.evaluate(() => window.cn.renameNote('课程/小论文计划.md', '小论文计划二稿'))
    await expect.poll(() => readDesk(vault, '动手学深度学习').notes, { timeout: 10_000 }).toEqual([A, '课程/小论文计划二稿.md'])
  } finally {
    await run.close()
  }
})

/** 右栏开着另一个网站的前言，存一张书桌「慢」（auto：开着时自动记下），交回存好的那一刻 */
async function deskOnPreface(run: Running, auto: boolean) {
  const { page, vault } = run
  await openInTree(page, A)
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  await go(page, `${other.base}/chapter_preface/index.html`)
  await leftView(page, '书桌')
  await desks(page).getByRole('button', { name: '将当前布局存储为书桌' }).click()
  const dlg = page.getByRole('dialog', { name: '存储为书桌' })
  await dlg.getByRole('textbox', { name: '书桌的名字' }).fill('慢')
  if (!auto) await dlg.getByRole('switch', { name: /开着时自动记下改动/ }).click()
  await dlg.getByRole('button', { name: '存储为书桌', exact: true }).click()
  await expect.poll(() => existsSync(deskPath(vault, '慢'))).toBe(true)
  expect(readDesk(vault, '慢').web[0].pos?.url).toBe(`${other.base}/chapter_preface/index.html`)
}

// 网页只在载完 0.3 秒后才报第一次读到哪；这一页的图 6 秒后才下完，下面两条都在它报之前就记
/** 前面那个标签翻到图很慢的那一页，标签上出了标题就算到了（go 用的 executeJavaScript 要等网页载完才跑，这里不能用） */
async function goSlow(page: Page) {
  await addr(page).click()
  await addr(page).fill(`${other.base}${SLOW}`)
  await addr(page).press('Enter')
  await expect(webTabs(page).first()).toContainText(SLOW_HEAD)
}
test('网页刚翻到一页、图还没下完（还没报过读到哪）就「用现在的样子更新」：记的是这一页读到哪，不是上一页那段', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [A]: A_TEXT })
  const { page, vault } = run
  try {
    await deskOnPreface(run, false)
    await goSlow(page)
    await card(page, '慢').hover()
    await card(page, '慢').getByRole('button', { name: '这张书桌的菜单' }).click()
    await page.getByRole('dialog', { name: '书桌「慢」' }).getByRole('menuitem', { name: /^用现在的样子更新/ }).click()
    await expect(toast(page)).toContainText('书桌「慢」更新成现在的样子了')
    const w = readDesk(vault, '慢').web[0]
    expect(w.url).toBe(`${other.base}${SLOW}`)
    expect(w.pos?.url).toBe(`${other.base}${SLOW}`)
    expect(w.pos?.head).toBe('图很慢的这一节')
  } finally {
    await run.close()
  }
})

test('开着自动记下、网页刚翻到一页图还没下完：自动记下的第一次就是这一页读到哪，不是上一页那段', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [A]: A_TEXT })
  const { page, vault } = run
  try {
    await deskOnPreface(run, true)
    await goSlow(page)
    // 记下网址换成这一页的那一次（之后网页报了读到哪还会再记一次，那次不算）
    let first: { url: string; pos?: { url: string; head?: string } } | undefined
    await expect.poll(() => (first = readDesk(vault, '慢').web[0])!.url, { timeout: 5_000 }).toBe(`${other.base}${SLOW}`)
    expect(first!.pos?.url).toBe(`${other.base}${SLOW}`)
    expect(first!.pos?.head).toBe('图很慢的这一节')
  } finally {
    await run.close()
  }
})

test('第一次怎么建：这篇配好了一本书、又常和别的网站一起开，标题下出一句「存储为书桌？」，× 掉不再提', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [A]: `---\nread-along: ${book.base}/\n---\n${A_TEXT}` })
  const { page } = run
  try {
    const day = 86_400_000
    await page.evaluate(
      ({ n, h, day }) => localStorage.setItem('cn.coopen', JSON.stringify({ [`${n}\n${h}`]: [Date.now() - 3 * day, Date.now() - 2 * day, Date.now() - day] })),
      { n: A, h: '127.0.0.1', day },
    )
    await openInTree(page, A)
    await expect(web(page)).toBeVisible()
    // 别的网站（端口不同就是别的网站）
    await web(page).locator('button.vt-new').click()
    await go(page, `${other.base}/chapter_preface/index.html`)
    const hint = pane(page).getByRole('note', { name: '存储为书桌？' })
    await expect(hint).toContainText(`此笔记与网页「${BOOK}」本周同时打开了 4 次。存储为书桌？之后可一键恢复这一整套。`)
    await hint.getByRole('button', { name: '存储为书桌…' }).click()
    await expect(page.getByRole('dialog', { name: '存储为书桌' })).toBeVisible()
    await page.getByRole('dialog', { name: '存储为书桌' }).getByRole('button', { name: '取消' }).click()
    await hint.getByRole('button', { name: '不用，不再提' }).click()
    await expect(hint).toHaveCount(0)
    await expect(toast(page)).toContainText(/^不再提示。需要保存时：.+「存储为书桌…」或左栏「书桌」的 \+/)
  } finally {
    await run.close()
  }
})

test('从一篇笔记点书桌卡跳过去：底栏「回到刚才」、⌘Z、后退、最上面那张「刚才」都回到原来那篇和原来的右栏；左栏「文件」回到文件树', async () => {
  test.setTimeout(240_000)
  const run = await launch({ [A]: A_TEXT, [B]: B_TEXT })
  let run2: Running | null = null
  const { page } = run
  const bookUrl = `${book.base}/chapter_preface/index.html`
  try {
    // 先存一张书桌「读书」：中间只有 B、右栏是另一个网站；不自动记下（后面在别处开的东西不改它）
    await openInTree(page, B)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await go(page, `${other.base}/`)
    await leftView(page, '书桌')
    await desks(page).getByRole('button', { name: '将当前布局存储为书桌' }).click()
    const dlg = page.getByRole('dialog', { name: '存储为书桌' })
    await dlg.getByRole('textbox', { name: '书桌的名字' }).fill('读书')
    await dlg.getByRole('switch', { name: /开着时自动记下改动/ }).click()
    await dlg.getByRole('button', { name: '存储为书桌', exact: true }).click()
    await expect(card(page, '读书')).toBeVisible()

    // 用户的样子：在 A 篇里读，右栏是那本书
    await openInTree(page, A)
    await go(page, bookUrl)
    await expect(tabOn(page)).toHaveText('学习笔记：动手学深度学习')
    const before = await centerTabs(page).allTextContents()
    expect(before).toContain('学习笔记：动手学深度学习')

    const jump = async () => {
      await leftView(page, '书桌')
      await card(page, '读书').getByRole('button', { name: /^书桌「读书」/ }).click()
      await expect(centerTabs(page)).toHaveText(['小论文计划'])
      await expect.poll(() => guest(page, 'location.href')).toBe(`${other.base}/`)
      await expect(away(page)).toContainText('已切到书桌「读书」')
      // 切之前的样子是最上面那张「刚才」
      const first = desks(page).getByRole('listitem').first()
      await expect(first).toContainText('刚才')
      await expect(first).toContainText('切到「读书」之前')
    }
    const backHome = async () => {
      await expect(centerTabs(page)).toHaveText(before)
      await expect(tabOn(page)).toHaveText('学习笔记：动手学深度学习')
      await expect.poll(() => guest(page, 'location.href')).toBe(bookUrl)
      await expect(away(page)).toHaveCount(0)
      await expect(desks(page).getByRole('listitem').first()).not.toContainText('刚才')
    }

    // 1. 底栏「回到刚才」
    await jump()
    await away(page).getByRole('button', { name: '回到刚才' }).click()
    await backHome()

    // 2. ⌘Z：换上来那篇光标在里面、还没打字，⌘Z 是回到刚才
    await jump()
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.cm-editor'))).toBe(true)
    await page.keyboard.press('Meta+z')
    await backHome()

    // 3. 后退 ⌘[，再一次用标题栏的后退按钮
    await jump()
    await page.keyboard.press('Meta+BracketLeft')
    await backHome()
    await jump()
    await page.getByRole('banner').getByRole('button', { name: '后退', exact: true }).click()
    await backHome()

    // 4. × 掉底栏那句：「刚才」卡还在，点它回来；隔了十几秒（底栏提示早没了）也一样
    await jump()
    await away(page).getByRole('button', { name: '关闭此提示' }).click()
    await expect(away(page)).toHaveCount(0)
    await page.waitForTimeout(11_000)
    await desks(page).getByRole('button', { name: /^刚才：切到书桌「读书」之前的样子/ }).click()
    await backHome()

    // 5. 左栏「文件」回到文件树
    await leftView(page, '书桌')
    await leftView(page, '文件')
    await expect(tree(page)).toBeVisible()
    await expect(desks(page)).toHaveCount(0)

    // 6. 切过去没回来就关了软件：同一台 Mac 再开，「刚才」卡还在（底栏那句不再出），点它回到那几篇和那本书
    await jump()
    run2 = await relaunch(run, run.vault, run.userData)
    const p2 = run2.page
    await leftView(p2, '书桌')
    await expect(p2.getByTestId('desk-away')).toHaveCount(0)
    await desks(p2).getByRole('button', { name: /^刚才：切到书桌「读书」之前的样子/ }).click()
    await expect(centerTabs(p2)).toHaveText(before.filter((x) => x !== '首页'))
    await expect(tabOn(p2)).toHaveText('学习笔记：动手学深度学习')
    await expect.poll(() => guest(p2, 'location.href')).toBe(bookUrl)
    await expect(desks(p2).getByRole('listitem').first()).not.toContainText('刚才')
  } finally {
    if (run2) {
      await run2.close({ keep: true })
      rmSync(dirname(run2.vault), { recursive: true, force: true, maxRetries: 5 })
      rmSync(dirname(run.vault), { recursive: true, force: true, maxRetries: 5 })
    } else await run.close()
  }
})

test('存盘慢时点了「存储为书桌」紧接着点左栏「文件」：存好以后不再被拉回「书桌」（左栏在点下去那一下就换到书桌）', async () => {
  const run = await launch({ [A]: A_TEXT, [B]: B_TEXT })
  const { page, app } = run
  try {
    await openInTree(page, B)
    // 存盘慢（盘忙、库大）：存书桌那一次 IPC 晚 1.5 秒才回
    await app.evaluate(({ ipcMain }) => {
      const m = (ipcMain as unknown as { _invokeHandlers: Map<string, (...a: unknown[]) => unknown> })._invokeHandlers
      const orig = m.get('desk:save')!
      m.set('desk:save', async (...a: unknown[]) => (await new Promise((r) => setTimeout(r, 1500)), orig(...a)))
    })
    await palette(page, '存储为书桌', '存储为书桌…')
    const dlg = page.getByRole('dialog', { name: '存储为书桌' })
    await dlg.getByRole('textbox', { name: '书桌的名字' }).fill('读书')
    await dlg.getByRole('button', { name: '存储为书桌', exact: true }).click()
    // 点下去马上回左栏「文件」（存好还要 1.5 秒）
    const bar = page.getByRole('navigation', { name: '左栏' })
    await leftView(page, '文件')
    await expect(toast(page)).toContainText('已保存书桌「读书」')
    await expect(bar.getByRole('button', { name: '文件', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(tree(page)).toBeVisible()
  } finally {
    await run.close()
  }
})
