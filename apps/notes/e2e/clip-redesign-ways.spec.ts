/**
 * 剪藏去处重新设计（2026-11-27 用户定）第 8、9 节：别的剪法也走这一套（这个网站配对的那篇；没配对先问，选了就配成一对）。
 * 这里是新加的格子：整页剪藏没配对时（选现成的一篇 / 新建）、网页图「剪藏到…」「剪藏到《配对那篇》」、AI 剪没配对时先弹选择框（取消就不剪）、
 * 视频那一行的「剪藏到」菜单（和地址栏小牌同一个）、视频什么都没开时记下这一刻（新建视频那篇在中间打开）、以前的 cn.videoDest 读到就删。
 * 本机假网页、假视频站、假 AI，无头（CN_E2E=1），不上网。
 */
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readdirSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, openNote, rail, tabOn } from './app'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { guest, inboxFiles, openWeb, read, web } from './clip-web'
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
const PAGE_NOTE = '1.1 数据预处理'
const picker = (page: Page) => page.getByTestId('clip-pick')
const go = (page: Page) => page.getByTestId('clip-pick-go')
const folder = (page: Page, name: string) => picker(page).getByRole('listbox', { name: '文件夹' }).getByRole('option', { name, exact: true }).last()
const note = (page: Page, name: string) => picker(page).getByRole('listbox', { name: '笔记' }).getByRole('option', { name: new RegExp(`^${name}`) })
const pairedTo = (vault: string, p: string, site: string) => read(vault, p).includes(`read-along: ${site}/\n`)
/** 视频网站一个视频一篇（2026-11-27 晚用户定）：配的是这个视频的网址 */
const videoPaired = (vault: string, p: string, id = FAKE_VIDEO_ID) => read(vault, p).includes(`read-along: ${vbase}/watch?v=${id}\n`)
const mdIn = (vault: string, dir: string) => (existsSync(join(vault, dir)) ? readdirSync(join(vault, dir)).filter((f) => f.endsWith('.md')).sort() : [])

async function clipWholePage(page: Page) {
  await web(page).getByRole('button', { name: '更多' }).click()
  await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: '剪藏这一页' }).click()
}

test('整页剪藏（没配对、什么都没开）：弹选择框，新建那一行就是整页那篇（名字是网页标题），和网站配对；不进别的篇', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    await clipWholePage(page)
    await expect(picker(page)).toBeVisible()
    await expect(picker(page).getByRole('textbox', { name: '新笔记名称' })).toHaveValue(PAGE_NOTE)
    await page.keyboard.press('Enter')
    const made = `收件箱/${PAGE_NOTE}.md`
    await expect.poll(() => (existsSync(join(vault, made)) ? read(vault, made) : ''), { timeout: 30_000 }).toContain(P[3])
    expect(read(vault, made)).toMatch(new RegExp(`^---\\ncreated: .*\\nsource: ${base.replace(/\./g, '\\.')}/book\\nread-along: ${base.replace(/\./g, '\\.')}/\\n---\\n# ${PAGE_NOTE}\\n`))
    expect(read(vault, NOTE)).toBe('# 读书笔记\n\n第一段。\n')
    await expect(page.getByTestId('clip-chip')).toHaveClass(/\bon\b/)
  } finally {
    await run.close()
  }
})

test('整页剪藏（没配对）：选择框里选现成的一篇，整页建在它旁边，它末尾加一行双链并和网站配对', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    await clipWholePage(page)
    await expect(picker(page)).toBeVisible()
    await folder(page, '课程').click()
    await note(page, '读书笔记').click()
    await go(page).click()
    await expect.poll(() => mdIn(vault, '课程'), { timeout: 30_000 }).toEqual([`${PAGE_NOTE}.md`, '读书笔记.md'])
    await expect.poll(() => read(vault, NOTE)).toContain(`[[${PAGE_NOTE}]]`)
    expect(pairedTo(vault, NOTE, base)).toBe(true)
    expect(read(vault, `课程/${PAGE_NOTE}.md`)).not.toContain('read-along')
    expect(inboxFiles(vault)).toEqual([])
  } finally {
    await run.close()
  }
})

test('整页剪藏：选择框取消就什么都不剪', async () => {
  const run = await launch({ 'a.md': '# a\n' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    await clipWholePage(page)
    await expect(picker(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    await page.waitForTimeout(800)
    expect(inboxFiles(vault)).toEqual([])
  } finally {
    await run.close()
  }
})

async function rightClickImg(page: Page) {
  await guest(page, `document.getElementById('img').scrollIntoView({ block: 'center' })`)
  const w = (await web(page).locator('webview.on').boundingBox())!
  const r = await guest<{ x: number; y: number }>(page, `(() => { const b = document.getElementById('img').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`)
  await page.mouse.click(w.x + r.x, w.y + r.y, { button: 'right' })
}

test('网页图右键：没配对只有「剪藏到…」（选择框，选了配对），图存进那篇的附件、带来源一行；配了多一项「剪藏到《那篇》」直接进；不再有「剪成卡片」', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n' })
  const { page, vault } = run
  try {
    await armMenus(run)
    await openWeb(page, `${base}/book`)
    await rightClickImg(page)
    let labels = menuLabels(await openedMenu(run))
    expect(labels).toContain('剪藏到…')
    expect(labels).not.toContain('剪成卡片')
    expect(labels.some((l) => l.startsWith('剪藏到《'))).toBe(false)
    await pickMenu(run, '剪藏到…')
    await expect(picker(page)).toBeVisible()
    await folder(page, '课程').click()
    await note(page, '读书笔记').click()
    await go(page).click()
    await expect.poll(() => read(vault, NOTE)).toMatch(/!\[图1\.1 数据预处理的流程\]\(\.\.\/附件\/课程\/读书笔记\/[^)]+\.png\)/)
    expect(read(vault, NOTE)).toContain('—— [')
    expect(pairedTo(vault, NOTE, base)).toBe(true)
    expect(readdirSync(join(vault, '附件/课程/读书笔记')).length).toBe(1)
    await expect(page.getByTestId('toast')).toContainText('剪藏到《读书笔记》末尾 · 已配对')

    await rightClickImg(page)
    labels = menuLabels(await openedMenu(run))
    expect(labels).toContain('剪藏到《读书笔记》')
    await pickMenu(run, '剪藏到《读书笔记》')
    await expect.poll(() => read(vault, NOTE).match(/!\[图1\.1/g)?.length ?? 0).toBe(2)
    await expect(picker(page)).toHaveCount(0)
    expect(inboxFiles(vault)).toEqual([])
  } finally {
    await run.close()
  }
})

test('AI 剪（没配对）：剪之前先弹选择框问；选了一篇就剪进它并配对；取消了不剪，AI 那边说用户没选', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n' }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    await page.keyboard.press('Meta+j')
    const ai = page.getByRole('complementary', { name: 'AI 对话' })
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await box.fill(`把网页里「${P[2]!.slice(0, 12)}」剪下来`)
    await box.press('Enter')
    await expect(picker(page)).toBeVisible({ timeout: 60_000 })
    // Esc 关这一问（同「取消」），不停下整轮：AI 那边收到用户没选
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    await expect(ai.getByTestId('ai-msg').last()).toContainText('用户未选择剪藏到哪篇', { timeout: 60_000 })
    expect(read(vault, NOTE)).not.toContain(P[2])
    await expect(ai.getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
    await box.fill(`把网页里「${P[2]!.slice(0, 12)}」剪下来`)
    await box.press('Enter')
    await expect(picker(page)).toBeVisible({ timeout: 60_000 })
    await folder(page, '课程').click()
    await note(page, '读书笔记').click()
    await go(page).click()
    await expect.poll(() => read(vault, NOTE), { timeout: 60_000 }).toContain(P[2])
    expect(pairedTo(vault, NOTE, base)).toBe(true)
    expect(inboxFiles(vault)).toEqual([])
  } finally {
    await run.close()
  }
})

// ---------------------------------------------------------------- 视频

const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const VTITLE = 'Linear transformations and matrices'
async function openVideo(page: Page) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${vbase}/watch?v=${FAKE_VIDEO_ID}`)
  await addr.press('Enter')
  await expect(strip(page)).toBeVisible({ timeout: 30_000 })
}
const venv = () => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_VIDEO_TEST_ORIGIN: vbase })

test('视频那一行的「剪藏到」：和地址栏小牌同一个菜单，选择笔记…弹选择框，选了配对；配了列那篇、换一篇、新建笔记、解除配对', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n' }, venv())
  const { page, vault } = run
  try {
    await openVideo(page)
    await strip(page).getByRole('button', { name: '剪藏到…' }).click()
    const menu = page.getByRole('menu', { name: '剪藏到' })
    await expect(menu.getByRole('menuitem')).toHaveText(['选择笔记…', '新建笔记…'])
    await menu.getByRole('menuitem', { name: '选择笔记…' }).click()
    await expect(picker(page)).toBeVisible()
    await folder(page, '课程').click()
    await note(page, '读书笔记').click()
    await go(page).click()
    await expect.poll(() => videoPaired(vault, NOTE)).toBe(true)
    await expect(strip(page).getByRole('button', { name: '剪藏到《读书笔记》' })).toBeVisible()
    await strip(page).getByRole('button', { name: '剪藏到《读书笔记》' }).click()
    await expect(menu.getByRole('menuitem')).toHaveText([/读书笔记\s*课程/, '换一篇…', '新建笔记…', '解除配对'])
    await menu.getByRole('menuitem', { name: '解除配对' }).click()
    await expect.poll(() => videoPaired(vault, NOTE)).toBe(false)
    await expect(strip(page).getByRole('button', { name: '剪藏到…' })).toBeVisible()
  } finally {
    await run.close()
  }
})

test('视频记下这一刻（没配对、什么都没开）：弹选择框，新建那一行是视频标题；新建的那篇带「视频: 网址」并配对，在中间打开，这一刻记进去', async () => {
  const run = await launch({ 'a.md': '# a\n' }, venv())
  const { page, vault } = run
  try {
    await openVideo(page)
    await expect(strip(page).getByRole('button', { name: '剪藏到…' })).toBeVisible()
    // 视频条出来时视频标题已经读到（新建那一行的名字是它）
    await page.waitForTimeout(800)
    await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 4; v.pause(); return true })()`)
    await strip(page).getByRole('button', { name: '记下这一刻' }).click()
    await expect(picker(page)).toBeVisible()
    await expect(picker(page).getByRole('textbox', { name: '新笔记名称' })).toHaveValue(VTITLE)
    await page.keyboard.press('Enter')
    await expect(page.locator('.vtoast')).toContainText(`已新建《${VTITLE}》`, { timeout: 30_000 })
    const made = `收件箱/${VTITLE}.md`
    await expect.poll(() => (existsSync(join(vault, made)) ? read(vault, made) : ''), { timeout: 30_000 }).toContain(`<!-- moment video=youtube:${FAKE_VIDEO_ID} t=4`)
    const text = read(vault, made)
    expect(text).toContain(`视频: ${vbase}/watch?v=${FAKE_VIDEO_ID}`)
    expect(videoPaired(vault, made)).toBe(true)
    await expect(tabOn(page)).toContainText(VTITLE)
  } finally {
    await run.close()
  }
})

test('视频网站一个视频一篇：同一个频道的两个视频各进各的一篇；以前整个视频网站配的那篇不算', async () => {
  const OLD = '收件箱/以前的视频笔记.md'
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n', [OLD]: `---\nread-along: ${vbase}/\n---\n# 以前的视频笔记\n` }, venv())
  const { page, vault } = run
  try {
    // 以前整个视频网站配的那篇：这个视频不算配了
    await openVideo(page)
    await expect(strip(page).getByRole('button', { name: '剪藏到…' })).toBeVisible()
    // 第一个视频配《读书笔记》
    await strip(page).getByRole('button', { name: '剪藏到…' }).click()
    await page.getByRole('menu', { name: '剪藏到' }).getByRole('menuitem', { name: '选择笔记…' }).click()
    await folder(page, '课程').click()
    await note(page, '读书笔记').click()
    await go(page).click()
    await expect.poll(() => videoPaired(vault, NOTE)).toBe(true)
    await expect(strip(page).getByRole('button', { name: '剪藏到《读书笔记》' })).toBeVisible()
    // 同一个频道的第二个视频：还没配，剪藏到…；新建一篇（名字是这个视频的标题）给它
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(`${vbase}/watch?v=secondvid02`)
    await addr.press('Enter')
    await expect(strip(page).getByRole('button', { name: '剪藏到…' })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('clip-chip')).not.toHaveClass(/\bon\b/)
    await strip(page).getByRole('button', { name: '剪藏到…' }).click()
    await page.getByRole('menu', { name: '剪藏到' }).getByRole('menuitem', { name: '新建笔记…' }).click()
    await expect(picker(page)).toBeVisible()
    await go(page).click()
    // 选择框停在刚剪进去过的「课程」：新建的那篇在那里，配的是第二个视频
    const second = () => mdIn(vault, '课程').find((f) => f !== '读书笔记.md')
    await expect.poll(second).toBeTruthy()
    expect(videoPaired(vault, `课程/${second()!}`, 'secondvid02')).toBe(true)
    // 两篇各配各的：第一个视频还是《读书笔记》
    expect(videoPaired(vault, NOTE)).toBe(true)
    await addr.fill(`${vbase}/watch?v=${FAKE_VIDEO_ID}`)
    await addr.press('Enter')
    await expect(strip(page).getByRole('button', { name: '剪藏到《读书笔记》' })).toBeVisible({ timeout: 30_000 })
  } finally {
    await run.close()
  }
})

test('以前每个视频在「记到哪」里另选的（cn.videoDest）：开软件读到就删，当成没配对', async () => {
  const run = await launch({ 'a.md': '# a\n' })
  const { page } = run
  try {
    await page.evaluate(() => localStorage.setItem('cn.videoDest', JSON.stringify({ 'youtube:x': 'inbox' })))
    await page.reload()
    await expect(page.getByRole('navigation', { name: '左栏' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => localStorage.getItem('cn.videoDest'))).toBeNull()
  } finally {
    await run.close()
  }
})
