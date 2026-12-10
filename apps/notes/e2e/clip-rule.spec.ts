/**
 * 剪藏去处（2026-11-27 剪藏去处重新设计，用户定）：一个网站只对一篇笔记。配了 → 剪的、问的、记下这一刻都进那篇；没配 → 先问一次（中间开着文档时
 * 小菜单，不然选择框），选了就配成一对。中间开着什么（文档、白板、文件夹首页、网页占满时看不见的那篇）都不改配对。
 * 这里测 ⌘S 以外的格子：网页占满、在中间开成一页的网页、整页剪藏（另建一篇，配对那篇只留一行链接）、右键「剪进文档」（不变）、
 * AI 剪整页 / 剪一段、视频记下这一刻、地址栏小牌。⌘S 本身的六个场景在 clip-redesign.spec.ts。本机假网页、假视频站、假 AI，无头（CN_E2E=1），不上网。
 */
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, openNote, pane, rail, type Running } from './app'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { guest, inboxFiles, openWeb, pressInPage, read, selectPara, toast, web } from './clip-web'
import { BOOK_P as P, startBook } from './fixtures/clip-book'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

test.setTimeout(300_000)

let server: Server
let base: string
let video: Server
let vbase: string
test.beforeAll(async () => {
  ;({ server, base } = await startBook())
  ;({ server: video, base: vbase } = await startFakeVideoSite())
})
test.afterAll(() => {
  server.close()
  video.close()
})

const NOTE = '课程/读书笔记.md'
const PAIRED = (site: string) => `---\nread-along: ${site}/\n---\n# 读书笔记\n\n第一段。\n`
const ask = (page: Page) => page.getByTestId('clip-ask')
const picker = (page: Page) => page.getByTestId('clip-pick')
const chip = (page: Page) => page.getByTestId('clip-chip')
const mdIn = (vault: string, dir: string) => (existsSync(join(vault, dir)) ? readdirSync(join(vault, dir)).filter((f) => f.endsWith('.md')).sort() : [])
const pairedTo = (vault: string, p: string, site: string) => read(vault, p).includes(`read-along: ${site}/\n`)
/** 整页剪藏那篇的名字：网页标题去掉网站名尾巴（「1.1 数据预处理 · 小书」→「1.1 数据预处理」） */
const PAGE_NOTE = '1.1 数据预处理'

async function clipPara(run: Running, id: string) {
  await selectPara(run.page, id)
  await pressInPage(run, 'S', ['meta'])
}

test('网页占满：没配对时 ⌘S 问一次，「保存到当前笔记」是看不见的中间那篇（接在末尾）并配成一对；以后不再问', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n' })
  const { page, vault } = run
  try {
    await openNote(page, '读书笔记')
    await openWeb(page, `${base}/book`)
    await page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn').click()
    await expect(page.locator('.win > main.center')).toHaveClass(/folded/)
    await clipPara(run, 'p1')
    await expect(ask(page)).toBeVisible()
    await expect(ask(page).getByRole('menuitem').first()).toContainText('读书笔记')
    await page.keyboard.press('Enter')
    await expect.poll(() => read(vault, NOTE)).toContain(`> ${P[0]}`)
    expect(pairedTo(vault, NOTE, base)).toBe(true)
    await expect(toast(page)).toContainText('剪藏到《读书笔记》末尾 · 已配对')
    await clipPara(run, 'p2')
    await expect.poll(() => read(vault, NOTE)).toContain(`> ${P[1]}`)
    await expect(ask(page)).toHaveCount(0)
    expect(inboxFiles(vault)).toEqual([])
  } finally {
    await run.close()
  }
})

test('地址栏小牌：配了是强调色、写那篇（中间开着白板、文件夹首页都不变）', async () => {
  const run = await launch({ [NOTE]: PAIRED(base), '白板.md': '---\ntype: board\n---\n# 白板\n\n<!-- card id=a x=60 y=60 w=240 -->\n一张卡\n', '剪藏/视频/字幕.md': '# 字幕\n' })
  const { page } = run
  try {
    await openNote(page, '白板')
    await openWeb(page, `${base}/book`)
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《读书笔记》')
    await expect(chip(page)).toHaveClass(/\bon\b/)
    await page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: '文件', exact: true }).click()
    const tree = page.getByRole('tree', { name: '全部文件' })
    const open = tree.getByRole('button', { name: '展开 剪藏' })
    if (await open.count()) await open.click()
    await tree.locator('[data-path="剪藏/视频"]').first().click()
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《读书笔记》')
  } finally {
    await run.close()
  }
})

test('在中间开成一页的网页：剪藏照配对，进配对的那篇（以前一律进收件箱）', async () => {
  const run = await launch({ [NOTE]: PAIRED(base), 'a.md': '# a\n' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    await web(page).getByRole('button', { name: '更多' }).click()
    await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: /在中间开成一页/ }).click()
    const MID = '.wpane:not([hidden]) webview'
    await expect(page.locator(MID)).toBeVisible()
    const g = (code: string) => page.evaluate(([c, s]) => (document.querySelector(s!) as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c!), [code, MID])
    await expect.poll(() => g('document.readyState')).toBe('complete')
    await g(`(() => { const p = document.getElementById('p3'); p.scrollIntoView({ block: 'center' }); const r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r) })()`)
    const where = `(() => { const h = document.getElementById('cn-clip-host'); if (!h || h.style.display === 'none') return null; const b = h.shadowRoot.querySelector('button.clip').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`
    await expect.poll(() => g(where)).not.toBeNull()
    const at = (await g(where)) as { x: number; y: number }
    const wv = (await page.locator(MID).boundingBox())!
    await page.mouse.click(wv.x + at.x, wv.y + at.y)
    await expect.poll(() => read(vault, NOTE)).toContain(P[2])
    expect(inboxFiles(vault)).toEqual([])
  } finally {
    await run.close()
  }
})

test('整页剪藏（配了）：另建一篇整页的笔记放在配对那篇旁边（图存进它的附件），配对那篇末尾只加一行双链；一次提交，撤销一起撤', async () => {
  const run = await launch({ [NOTE]: PAIRED(base), 'x.md': '# x\n' })
  const { page, vault } = run
  try {
    await openNote(page, 'x')
    await openWeb(page, `${base}/book`)
    const was = read(vault, NOTE)
    await web(page).getByRole('button', { name: '更多' }).click()
    await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: '剪藏这一页' }).click()
    await expect(picker(page)).toHaveCount(0)
    const made = `课程/${PAGE_NOTE}.md`
    await expect.poll(() => (existsSync(join(vault, made)) ? read(vault, made) : ''), { timeout: 30_000 }).toContain(P[3])
    // 整页那篇先写好，图存进附件以后再改成相对路径（同一次提交）：等它改完
    await expect.poll(() => read(vault, made), { timeout: 30_000 }).toMatch(/\]\(\.\.\/附件\/课程\/1\.1%20数据预处理\/[^)]+\.png\)/)
    expect(read(vault, made)).not.toContain('read-along')
    await expect.poll(() => read(vault, NOTE)).toBe(`${was}\n[[${PAGE_NOTE}]]\n`)
    await expect(page.getByTestId('toast')).toContainText(`已新建《${PAGE_NOTE}》 · 课程`)
    const log = execFileSync('git', ['-C', vault, 'log', '-1', '--format=%s', '--name-only'], { encoding: 'utf8' })
    expect(log).toContain(made)
    expect(log).toContain(NOTE)
    await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click()
    await expect(page.getByTestId('toast')).toContainText('已撤销')
    await expect.poll(() => existsSync(join(vault, made))).toBe(false)
    expect(read(vault, NOTE)).toBe(was)
    expect(inboxFiles(vault)).toEqual([])
  } finally {
    await run.close()
  }
})

test('右键「剪藏到文档」进中间开着的这篇光标处（用户点明了），不进这个网站配对的另一篇；之后 ⌘S 照样进配对的那篇', async () => {
  const run = await launch({ [NOTE]: PAIRED(base), '另一篇.md': '# 另一篇\n\n开头。\n' })
  const { page, vault } = run
  try {
    await armMenus(run)
    await openNote(page, '另一篇')
    await pane(page).locator('.cm-line', { hasText: '开头' }).click()
    await page.keyboard.press('End')
    await openWeb(page, `${base}/book`)
    const paired = read(vault, NOTE)
    await selectPara(page, 'p2')
    const w = (await web(page).locator('webview.on').boundingBox())!
    const r = await guest<{ x: number; y: number }>(page, `(() => { const t = document.getElementById('p2').firstChild; const g = document.createRange(); g.setStart(t, 0); g.setEnd(t, 1); const b = g.getBoundingClientRect(); return { x: b.right + 2, y: b.top + b.height / 2 } })()`)
    await page.mouse.click(w.x + r.x, w.y + r.y, { button: 'right' })
    const labels = menuLabels(await openedMenu(run))
    expect(labels).toContain('剪藏到文档')
    expect(labels).toContain('剪藏到《读书笔记》')
    expect(labels).toContain('剪藏到…')
    expect(labels).not.toContain('剪成卡片')
    await pickMenu(run, '剪藏到文档')
    await expect.poll(() => read(vault, '另一篇.md')).toContain(P[1])
    await page.waitForTimeout(500)
    expect(read(vault, NOTE)).toBe(paired)
    await clipPara(run, 'p4')
    await expect.poll(() => read(vault, NOTE)).toContain(P[3])
    expect(read(vault, '另一篇.md')).not.toContain(P[3])
  } finally {
    await run.close()
  }
})

test('AI 剪（配了）：整页另建一篇在配对那篇旁边、配对那篇加一行链接；剪一段写进配对那篇末尾；收件箱不动', async () => {
  const run = await launch({ [NOTE]: PAIRED(base), 'a.md': '# a\n' }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    await page.keyboard.press('Meta+j')
    const ai = page.getByRole('complementary', { name: 'AI 对话' })
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await box.fill('把这个网页整页剪下来')
    await box.press('Enter')
    await expect(ai.getByTestId('ai-msg').last()).toContainText('剪好了', { timeout: 60_000 })
    await expect.poll(() => mdIn(vault, '课程'), { timeout: 20_000 }).toEqual([`${PAGE_NOTE}.md`, '读书笔记.md'])
    await expect.poll(() => read(vault, NOTE)).toContain(`[[${PAGE_NOTE}]]`)
    await expect(ai.getByRole('button', { name: '发送' })).toBeVisible()
    await box.fill(`把网页里「${P[2]!.slice(0, 12)}」剪下来`)
    await box.press('Enter')
    await expect.poll(() => read(vault, NOTE), { timeout: 60_000 }).toContain(P[2])
    await expect(picker(page)).toHaveCount(0)
    expect(inboxFiles(vault)).toEqual([])
  } finally {
    await run.close()
  }
})

// ---------------------------------------------------------------- 视频记下这一刻

const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const VTITLE = 'Linear transformations and matrices'
async function openVideo(page: Page) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${vbase}/watch?v=${FAKE_VIDEO_ID}`)
  await addr.press('Enter')
  await expect(strip(page)).toBeVisible({ timeout: 30_000 })
}
async function seek(page: Page, sec: number) {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = ${sec}; v.pause(); return true })()`)
  await expect.poll(async () => Math.round(Number(await guest(page, 'document.querySelector("video").currentTime'))), { timeout: 20_000 }).toBe(sec)
}
const venv = () => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_VIDEO_TEST_ORIGIN: vbase })

test('视频记下这一刻：没配对、中间开着文档时，「记下这一刻」下面问一次，「保存到当前笔记」插在光标处并配对；配了以后直接进那篇（没开着就接在末尾）', async () => {
  const run = await launch({ '第3讲 笔记.md': '# 第3讲 笔记\n\n线性。\n', [NOTE]: '# 读书笔记\n\n第一段。\n' }, venv())
  const { page, vault } = run
  try {
    await openNote(page, '第3讲 笔记')
    await openVideo(page)
    await expect(strip(page).getByRole('button', { name: '剪藏到…' })).toBeVisible({ timeout: 30_000 })
    await seek(page, 4)
    await strip(page).getByRole('button', { name: '记下这一刻' }).click()
    await expect(ask(page)).toBeVisible()
    // 小菜单挂在「记下这一刻」下面
    const btn = (await strip(page).getByRole('button', { name: '记下这一刻' }).boundingBox())!
    const menu = (await ask(page).boundingBox())!
    expect(Math.abs(menu.y - (btn.y + btn.height + 6))).toBeLessThan(2)
    await ask(page).getByRole('menuitem', { name: /保存到当前笔记/ }).click()
    await expect(page.locator('.vtoast')).toContainText('00:04', { timeout: 30_000 })
    await expect.poll(() => read(vault, '第3讲 笔记.md'), { timeout: 20_000 }).toContain(`<!-- moment video=youtube:${FAKE_VIDEO_ID} t=4`)
    // 视频网站一个视频一篇：配的是这个视频的网址
    expect(read(vault, '第3讲 笔记.md')).toContain(`read-along: ${vbase}/watch?v=${FAKE_VIDEO_ID}\n`)
    await expect(strip(page).getByRole('button', { name: '剪藏到《第3讲 笔记》' })).toBeVisible()
    expect(existsSync(join(vault, `收件箱/${VTITLE}.md`))).toBe(false)

    // 换成别的一篇开在中间：照样进配对的那篇，接在它末尾（不问、不动开着的这篇）
    await openNote(page, '读书笔记')
    const other = read(vault, NOTE)
    await seek(page, 7)
    await strip(page).getByRole('button', { name: '记下这一刻' }).click()
    await expect(page.locator('.vtoast')).toContainText('00:07', { timeout: 30_000 })
    await expect(ask(page)).toHaveCount(0)
    await expect.poll(() => read(vault, '第3讲 笔记.md'), { timeout: 20_000 }).toContain('t=7')
    expect(read(vault, NOTE)).toBe(other)
  } finally {
    await run.close()
  }
})
