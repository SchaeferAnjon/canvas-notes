/**
 * 剪藏两个毛病（剪藏入口统计 design/clip-survey 第 4 节前两条；剪藏去处重新设计 2026-11-27 以后改成新做法，真点、真按 ⌘S、真右键）：
 * 1. 「⋯ › 剪藏到…」换一篇：以前点了什么都不变，接着 ⌘S 照样进原来那篇。现在换到哪篇（这里是收件箱里新建的一篇），
 *    以后 ⌘S 就进哪篇，原来那篇一个字不动；再换回原来那篇又剪进它。
 * 2. 网页右键选字「剪藏到…」：以前直接拿右键给的纯文字，没有回到那段的链接、公式丢了 md。现在和 ⌘S 走同一条路，
 *    写进那篇的两段一字不差（公式 $…$、来源回到那段），⌘ 点来源回到那段、亮一下。
 * 本机假网页（fixtures/d2l-pandas、fixtures/d2l-conv），无头（CN_E2E=1），不上网。
 */
import { expect, test, type Page } from '@playwright/test'
import { launch, openNote, pane } from './app'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { clipTip, flashed, guest, inboxFiles, metaClickText, openPickTarget, openWeb, pressInPage, read, selectPara, toast, web } from './clip-web'
import { d2l, type D2l, P1, P2 } from './fixtures/d2l-pandas'
import { d2lConv, type D2lSite, HIJ, XIJ } from './fixtures/d2l-conv'

test.setTimeout(180_000)

let pandas: D2l
let conv: D2lSite
test.beforeAll(async () => {
  pandas = await d2l()
  conv = await d2lConv()
})
test.afterAll(async () => {
  await pandas.close()
  await conv.close()
})

const NOTE = '课程/读书笔记.md'
const ask = (page: Page) => page.getByTestId('clip-ask')
const pick = (page: Page) => page.getByTestId('clip-pick')
const go = (page: Page) => page.getByTestId('clip-pick-go')
const folder = (page: Page, name: string) => pick(page).getByRole('listbox', { name: '文件夹' }).getByRole('option', { name, exact: true }).last()

test('「⋯ › 剪藏到…」换到收件箱里新建的一篇：接着 ⌘S 进它、原来那篇一个字不动；再换回原来那篇又剪进它', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n' })
  const { page, vault } = run
  try {
    // 中间开着《读书笔记》、没配对：⌘S 问一次，回车放进当前笔记（顺手配成一对）
    await openNote(page, '读书笔记')
    await pane(page).locator('.cm-line', { hasText: '第一段' }).click()
    await page.keyboard.press('End')
    await openWeb(page, pandas.pandas)
    await selectPara(page, 'p1')
    await pressInPage(run, 'S', ['meta'])
    await expect(ask(page)).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(toast(page)).toContainText('剪藏到《读书笔记》光标处 · 已配对')
    await expect.poll(() => read(vault, NOTE)).toContain(P1.slice(0, 12))
    await expect.poll(() => read(vault, NOTE)).toContain('read-along:')
    expect(inboxFiles(vault)).toEqual([])

    // ⋯ › 剪藏到…：右边写着《读书笔记》；弹选择框，那篇打勾；换到收件箱里新建一篇
    await selectPara(page, 'p2')
    expect(await openPickTarget(page)).toContain('读书笔记')
    await expect(pick(page)).toBeVisible()
    await expect(pick(page).getByRole('option', { name: /^读书笔记/ }).locator('.ck')).toBeVisible()
    await folder(page, '收件箱').click()
    await pick(page).getByRole('textbox', { name: '新笔记名称' }).fill('pandas 摘录')
    await go(page).click()
    await expect(pick(page)).toHaveCount(0)
    await expect(toast(page)).toContainText('已新建《pandas 摘录》 · 收件箱')
    await expect.poll(() => inboxFiles(vault)).toEqual(['pandas 摘录.md'])
    await page.waitForTimeout(600)
    const before = read(vault, NOTE)
    expect(before).not.toContain('read-along:')

    // 接着 ⌘S（中间还开着《读书笔记》）：进新的那篇，那篇不动
    await selectPara(page, 'p2')
    expect(await clipTip(page)).toContain('剪藏到《pandas 摘录》末尾')
    await pressInPage(run, 'S', ['meta'])
    await expect(ask(page)).toHaveCount(0)
    await expect(toast(page)).toContainText('剪藏到《pandas 摘录》末尾')
    await expect.poll(() => read(vault, '收件箱/pandas 摘录.md')).toContain(`> ${P2}`)
    expect(read(vault, '收件箱/pandas 摘录.md')).toContain('#:~:text=')
    await page.waitForTimeout(800)
    expect(read(vault, NOTE)).toBe(before)

    // 再开「剪藏到…」：右边写新的那篇；换回《读书笔记》
    await selectPara(page, 'p1')
    expect(await openPickTarget(page)).toContain('pandas 摘录')
    await expect(pick(page)).toBeVisible()
    await folder(page, '课程').click()
    await pick(page).getByRole('option', { name: /^读书笔记/ }).click()
    await go(page).click()
    await expect(toast(page)).toContainText('已切换到《读书笔记》')
    await selectPara(page, 'p1')
    await pressInPage(run, 'S', ['meta'])
    // p1 剪过了：底栏说剪过了（进的是《读书笔记》，不是收件箱那篇）
    await expect(toast(page)).toContainText('中已有此段落')
    expect(inboxFiles(vault)).toEqual(['pandas 摘录.md'])
  } finally {
    await run.close()
  }
})

test('右键选字「剪藏到…」和 ⌘S 写出同一段（公式是 $…$、来源带回到那段）；⌘ 点来源网页回到那段、亮一下', async () => {
  // 库里没有配这个网站的篇、中间没开文档
  const run = await launch({ '随手.md': '# 随手\n' })
  const { page, vault } = run
  try {
    await armMenus(run)
    await openWeb(page, conv.url)

    // 带行内公式的一段：右键「剪藏到…」（没配对时没有「剪藏到《…》」）→ 选择框，收件箱里新建一篇
    await selectPara(page, 'p2')
    const w = (await web(page).locator('webview.on').boundingBox())!
    const r = await guest<{ x: number; y: number }>(page, `(() => { const t = document.getElementById('p2').firstChild; const g = document.createRange(); g.setStart(t, 0); g.setEnd(t, 1); const b = g.getBoundingClientRect(); return { x: b.right + 2, y: b.top + b.height / 2 } })()`)
    await page.mouse.click(w.x + r.x, w.y + r.y, { button: 'right' })
    const labels = menuLabels(await openedMenu(run))
    expect(labels).toContain('剪藏到…')
    expect(labels.some((l) => l.startsWith('剪藏到《'))).toBe(false)
    await pickMenu(run, '剪藏到…')
    await expect(pick(page)).toBeVisible()
    await go(page).click()
    await expect(toast(page)).toContainText('已新建《')
    await expect.poll(() => inboxFiles(vault).length).toBe(1)
    const name = inboxFiles(vault)[0]!
    const path = `收件箱/${name}`

    // 同一段 ⌘S：配好对了，不问；这段剪过了，「再剪一份」照写
    await selectPara(page, 'p2')
    await pressInPage(run, 'S', ['meta'])
    await expect(toast(page)).toContainText('中已有此段落')
    await toast(page).getByRole('button', { name: '再剪一份' }).click()
    await expect.poll(() => read(vault, path).split(`$${XIJ}$`).length - 1).toBe(2)
    const md = read(vault, path)
    expect(md).toContain(`$${HIJ}$`)
    expect(md).toMatch(/\]\(http:\/\/[^)]+#:~:text=[^)]+\)/)
    // 两段一字不差：引文和来源一行前一半、后一半一样
    const lines = md.split('\n').filter((l) => l.startsWith('> ') || l.startsWith('—— '))
    const half = lines.length / 2
    expect(lines.slice(0, half)).toEqual(lines.slice(half))

    // 打开那篇，⌘ 点来源：右栏网页回到那段、亮一下
    await guest(page, 'getSelection().removeAllRanges(); window.scrollTo(0, document.body.scrollHeight)')
    // 那篇配好了这个网站：点开它网页跟着开到读到的那页（会重新载入），载入时取不到网页里的东西当 0
    await openNote(page, name.replace(/\.md$/, ''))
    await metaClickText(page, '限制 · 动手学')
    await expect.poll(() => flashed(page).catch(() => 0), { timeout: 8000 }).toBeGreaterThan(0)
    const top = await guest<number>(page, `document.getElementById('p2').getBoundingClientRect().top`)
    const h = await guest<number>(page, 'innerHeight')
    expect(top, '那段滚回看得见的地方').toBeGreaterThan(-10)
    expect(top).toBeLessThan(h)
  } finally {
    await run.close()
  }
})
