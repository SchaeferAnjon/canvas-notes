// 网页上按住 ⌘ 框好一块的工具栏照设置 › 选中小条的表画（task-4y6p0，用户定「网页按住 ⌘ 框一块的工具条也照选中小条的表画」）：
// 以前这条画在网页里、按钮写死（讲解一下 · 翻译 + 讲一讲 · 引用 ｜ ⋯ ×），设置里怎么改都不变。现在和 PDF、HTML 框一块是同一个
// （sel-bar/CapBar.tsx），设置里勾了哪几颗、怎么排，这里就怎么出；网页上框的是一块图，「剪藏」「只看译文」不出现。
// 真走一遍：框一块看默认那几颗 → 设置 › 选中小条里真拖、真点勾 → 再框一块，工具栏跟着变；点自己加的那颗真的照它问。
// 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）、本机假网页（fixtures/d2l-pandas.ts）。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openNote, pane, rail, webAboveAi, widenRight } from './app'
import { d2l, type D2l } from './fixtures/d2l-pandas'

const NOTE = '课程/学习笔记：动手学深度学习.md'
const TITLE = '学习笔记：动手学深度学习'
const CMDS = '.canvas-notes/命令.json'
const OWN = '用高中生能懂的话讲'
const cmds =
  JSON.stringify({
    version: 1,
    own: [{ id: 'own-easy', name: OWN, kind: 'ai', target: '1. 用高中生能懂的话讲讲{选中的字}', rules: [{ t: '用高中生能懂的话讲讲{选中的字}' }], prompt: '用高中生能懂的话讲讲{选中的字}', out: 'note', where: ['web', 'pdf', 'html'], write: 'answer', desc: '用高中生能懂的话讲' }],
    bar: { on: ['explain', 'translate', 'quote', 'clip'], more: ['only', 'own-easy', 'copy'], off: [], enabled: true },
  }) + '\n'

let site: D2l
test.beforeAll(async () => {
  site = await d2l()
})
test.afterAll(() => site.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const dlg = (page: Page) => page.getByRole('dialog', { name: '设置' })
const list = (page: Page) => dlg(page).getByRole('group', { name: '按钮' })
const zone = (page: Page, name: '条上' | '收进 ⋯' | '隐藏') => list(page).getByRole('list', { name, exact: true })
const bar = (page: Page) => page.getByTestId('web-box-bar')
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const guest = <T = unknown,>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>

async function openWeb(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}

/** 网页上按住 ⌘ 框住 #id 那一段（真拖），工具栏出来 */
async function boxIn(page: Page, id: string) {
  await guest(page, `document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: 'center' })`)
  const w = (await web(page).locator('webview.on').boundingBox())!
  const r = await guest<{ x: number; y: number; width: number; height: number }>(page, `(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
  await page.keyboard.down('Meta')
  await page.mouse.move(w.x + r.x - 4, w.y + r.y - 4)
  await page.mouse.down()
  await page.mouse.move(w.x + r.x + r.width / 2, w.y + r.y + r.height / 2, { steps: 5 })
  await page.mouse.move(w.x + r.x + r.width + 4, w.y + r.y + r.height + 4, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Meta')
  await expect(bar(page)).toHaveCount(1)
}

/** 工具栏上的几颗（字和键帽；⋯、× 写它们的名字；竖线写 |） */
const barTexts = (page: Page) => bar(page).locator(':scope > button, :scope > .sepv').evaluateAll((bs) => bs.map((b) => (b.classList.contains('sepv') ? '|' : b.textContent!.replace(/\s+/g, ' ').trim() || b.getAttribute('aria-label'))))

/** 设置里真拖一行：按住那一行，挪到另一行的上半截 */
async function dragRow(page: Page, name: string, before: string) {
  const a = (await list(page).getByRole('listitem', { name, exact: true }).boundingBox())!
  const b = (await list(page).getByRole('listitem', { name: before, exact: true }).boundingBox())!
  await page.mouse.move(a.x + 20, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + 20, a.y + a.height / 2 + 8, { steps: 2 })
  await page.mouse.move(a.x + 20, b.y + 6, { steps: 10 })
  await page.mouse.up()
}

test('网页 ⌘ 框一块的工具栏照设置 › 选中工具栏画：默认几颗（没有剪藏、只看译文）；设置里拖上自己那颗、去掉「翻译」，再框一块跟着变；点自己那颗照它问；框着的时候改也跟着变', async () => {
  test.setTimeout(150_000)
  const run = await launch({ [NOTE]: `# ${TITLE}\n\n先把数据读进来。\n`, [CMDS]: cmds }, { CN_AI_FAKE: '1', CN_FAKE_NOTE_MS: '50' })
  const { page } = run
  try {
    await openNote(page, TITLE)
    await pane(page).locator('.cm-line', { hasText: '先把数据读进来' }).click()
    await page.keyboard.press('End')
    await openWeb(page, site.pandas)
    await widenRight(page, 200)

    // 默认：条上讲解一下 ↵ · 翻译 · 引用 ⌘↵（「剪藏」只对选中的字，框的一块不出）｜ ⋯ ×；网页里不再画自己那条
    await boxIn(page, 'p1')
    // 框好 AI 就开了、叠在网页前面：把网页拖到上半，一边看一边问（同 6cxtc）
    await expect(reading(page)).toBeVisible()
    await webAboveAi(page)
    await expect(bar(page)).toBeVisible()
    expect(await barTexts(page)).toEqual(['讲解↵', '翻译', '引用⌘↵', '|', '更多', '取消'])
    expect(await guest(page, `!!document.getElementById('cn-box-host').shadowRoot.querySelector('.cap, [role=toolbar]')`)).toBe(false)
    // ⋯ 里：自己那颗、拷贝这块、翻译设置…、加一颗…、小条设置…（「只看译文」不出）
    await bar(page).getByRole('button', { name: '更多' }).click()
    await expect(bar(page).getByRole('menuitem')).toHaveText([OWN, /^拷贝这块/, '翻译设置…', /^加一颗…/, '工具栏设置…'])
    // ⋯ 里「小条设置…」直接开到设置 › 选中小条
    await bar(page).getByRole('menuitem', { name: '工具栏设置…' }).click()
    await expect(dlg(page)).toBeVisible()
    await expect(list(page)).toBeVisible()

    // 设置里改：自己那颗拖到条上「引用」前面；「翻译」去掉勾
    await dragRow(page, OWN, '引用')
    await expect.poll(() => zone(page, '条上').getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['讲解', '翻译', OWN, '引用', '剪藏'])
    await list(page).getByRole('listitem', { name: '翻译', exact: true }).getByRole('checkbox').click()
    await expect.poll(() => zone(page, '隐藏').getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['翻译'])
    // 关掉设置（底下「不出现了 · 撤回」那条提示先收一下）
    await page.keyboard.press('Escape')
    if (await dlg(page).isVisible()) await page.keyboard.press('Escape')
    await expect(dlg(page)).toBeHidden()
    // 框还在：工具栏当场跟着变
    await expect.poll(() => barTexts(page)).toEqual(['讲解↵', OWN, '引用⌘↵', '|', '更多', '取消'])

    // 再框一块：工具栏跟着变
    await boxIn(page, 'p1')
    await expect(bar(page)).toBeVisible()
    expect(await barTexts(page)).toEqual(['讲解↵', OWN, '引用⌘↵', '|', '更多', '取消'])
    await bar(page).getByRole('button', { name: '更多' }).click()
    await expect(bar(page).getByRole('menuitem')).toHaveText([/^拷贝这块/, '翻译设置…', /^加一颗…/, '工具栏设置…'])
    await bar(page).getByRole('button', { name: '更多' }).click()

    // 点自己那颗：照它的提示词问，带着框的那块图；工具栏收起
    await bar(page).getByRole('button', { name: OWN }).click()
    const ask = page.getByTestId('clip-ask')
    if (await ask.isVisible({ timeout: 3000 }).catch(() => false)) await ask.getByRole('menuitem', { name: /保存到当前笔记/ }).click()
    await expect(reading(page)).toBeVisible()
    await expect(reading(page)).toContainText('用高中生能懂的话讲讲', { timeout: 15_000 })
    await expect(bar(page)).toHaveCount(0)
  } finally {
    await run.close()
  }
})
