/**
 * 剪藏去处（2026-11-25 页 142 那一版的测试，剪藏去处重新设计 2026-11-27 以后改成新做法），全是真点、真按 ⌘S、真右键：
 * 1. 选择框挑一个深一层的文件夹新建一篇：剪两次都进这一篇（以前「选了文件夹每段一张卡片」拿掉了）；
 * 2. 地址栏一直挂剪藏小牌：没配对灰、配了强调色，点开「选择笔记…」「新建笔记…」「换一篇…」「解除配对」；
 * 3. 右键「剪进文档」带 md（公式）和回到那段的链接；以前剪成的卡片网页上照样打 💬，点了打开那张卡片；AI 剪整页抽正文、存图。
 * 右键图「剪藏到…」归剪藏去处重新设计别的剪法那一组测试。本机假网页（自己起的小服务器、fixtures/d2l-conv），无头（CN_E2E=1），不上网。
 */
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readdirSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { launch, leftView, openNote, pane, tabOn } from './app'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { guest, inboxFiles, openPickTarget, openWeb, pressInPage, read, selectPara, toast, web } from './clip-web'
import { d2lConv, type D2lSite, XIJ } from './fixtures/d2l-conv'
import { solidPng } from './fixtures/png'
import { clipMarkdown } from '../src/shared/layout'
import { fragmentUrl } from '../src/shared/web-link'

test.setTimeout(240_000)

const P = [
  '数据预处理的第一步是把原始数据读进来，常见的格式是逗号分隔的表格文件，每一行是一条记录。',
  '读进来以后先看有没有缺失值，缺失值可以用均值填补，也可以直接删掉那一行，看数据多少再定。',
  '接着把类别变量换成独热编码，这样每一类都成了一列零或一，模型才认得出来。',
  '最后把整张表换成张量，交给后面的模型去训练，这一步要注意数据类型是不是浮点数。',
]
const CAP = '图1.1 数据预处理的流程'
const PNG = solidPng(120, 80, [40, 160, 120])

let server: Server
let base: string
let conv: D2lSite
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/flow.png') {
      res.setHeader('content-type', 'image/png')
      return res.end(PNG)
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><html><head><meta charset="utf-8"><title>1.1 数据预处理 · 小书</title></head>
      <body style="font:15px sans-serif;padding:12px;max-width:640px"><article>
      <h1>1.1 数据预处理</h1>
      <h2>1.1.1 读数据</h2>
      <p id="p1">${P[0]}</p>
      <p id="p2">${P[1]}</p>
      <figure><img id="img" src="/flow.png" alt="flow" width="120" height="80" style="display:block"><figcaption>${CAP}</figcaption></figure>
      <h2>1.1.2 换成张量</h2>
      <p id="p3">${P[2]}</p>
      <p id="p4">${P[3]}</p>
      <p>${'这一节讲的都是动手之前的准备工作。'.repeat(12)}</p>
      </article></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  conv = await d2lConv()
})
test.afterAll(async () => {
  server.close()
  await conv.close()
})

const NOTE = '课程/读书笔记.md'
const ask = (page: Page) => page.getByTestId('clip-ask')
const pick = (page: Page) => page.getByTestId('clip-pick')
const go = (page: Page) => page.getByTestId('clip-pick-go')
const chip = (page: Page) => page.getByTestId('clip-chip')
const chipMenu = (page: Page) => page.getByRole('menu', { name: '剪藏到' })
/** 选择框左栏「全部文件夹」那一组里的一个文件夹 */
const folder = (page: Page, name: string) => pick(page).getByRole('listbox', { name: '文件夹' }).getByRole('option', { name, exact: true }).last()
const mdIn = (vault: string, dir: string) => (existsSync(join(vault, dir)) ? readdirSync(join(vault, dir)).filter((f) => f.endsWith('.md')).sort() : [])

async function clipPara(run: Awaited<ReturnType<typeof launch>>, id: string) {
  await selectPara(run.page, id)
  await pressInPage(run, 'S', ['meta'])
}

test('选择框挑一个深一层的文件夹新建一篇：剪两次都进这一篇（不再一段一张卡片），收件箱不多东西、中间那篇不动', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n', '剪藏/视频/字幕.md': '# 字幕\n' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    const before = read(vault, NOTE)

    // 中间什么都没开、没配对：⌘S 弹选择框；左栏点「视频」（剪藏下面一层，缩进），右栏列着它里面的一篇、第一行新建
    await clipPara(run, 'p1')
    await expect(pick(page)).toBeVisible()
    await folder(page, '视频').click()
    await expect(pick(page).locator('.where')).toHaveText('剪藏 / 视频')
    await expect(pick(page).getByRole('listbox', { name: '笔记' }).getByRole('option')).toHaveText([/新建笔记/, /字幕/])
    // 新建那一行名字先填网页标题（去掉「 · 小书」）
    await expect(pick(page).getByRole('textbox', { name: '新笔记名称' })).toHaveValue('1.1 数据预处理')
    await go(page).click()
    const made = '剪藏/视频/1.1 数据预处理.md'
    await expect(toast(page)).toContainText('已新建《1.1 数据预处理》 · 剪藏 / 视频')
    await expect.poll(() => existsSync(join(vault, made))).toBe(true)
    await expect(chip(page)).toHaveClass(/\bon\b/)

    // 再剪一段：不问，进同一篇末尾（中间开着它：光标处）
    await clipPara(run, 'p3')
    await expect(pick(page)).toHaveCount(0)
    await expect.poll(() => read(vault, made)).toContain(`> ${P[2]}`)
    const text = read(vault, made)
    expect(text).toContain(`> ${P[0]}`)
    expect(text.match(/\n—— \[[^\]]+\]\(http:\/\/127\.0\.0\.1:\d+\/book#:~:text=[^)]+\)/g)?.length).toBe(2)
    expect(mdIn(vault, '剪藏/视频')).toEqual(['1.1 数据预处理.md', '字幕.md'])
    expect(inboxFiles(vault)).toEqual([])
    await page.waitForTimeout(600)
    expect(read(vault, NOTE)).toBe(before)
  } finally {
    await run.close()
  }
})

test('地址栏小牌一直挂着：没配对灰色、「选择笔记…」「新建笔记…」；选了一篇变强调色、菜单列它在哪个文件夹并打勾，⌘S 不问直接进它', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n', '课程/线代/a.md': '# a\n' })
  const { page, vault } = run
  try {
    // 什么都没开：网页一开就挂着，没配对是灰的
    await openWeb(page, `${base}/book`)
    await expect(chip(page)).toBeVisible()
    await expect(chip(page)).not.toHaveClass(/\bon\b/)
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到…')
    await chip(page).click()
    await expect(chipMenu(page).getByRole('menuitem')).toHaveText(['选择笔记…', '新建笔记…'])

    // 选择笔记…：同一个选择框；挑「课程」里的《读书笔记》
    await chipMenu(page).getByRole('menuitem', { name: '选择笔记…' }).click()
    await expect(pick(page)).toBeVisible()
    await folder(page, '课程').click()
    await pick(page).getByRole('listbox', { name: '笔记' }).getByRole('option', { name: /^读书笔记/ }).click()
    await expect(go(page)).toContainText('保存到《读书笔记》')
    await go(page).click()
    await expect(toast(page)).toContainText('已切换到《读书笔记》')
    await expect(chip(page)).toHaveClass(/\bon\b/)
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《读书笔记》')
    await expect.poll(() => read(vault, NOTE)).toMatch(/^---\nread-along: http:\/\/127\.0\.0\.1:\d+\/\n---\n# 读书笔记/)
    await chip(page).click()
    await expect(chipMenu(page).getByRole('menuitem')).toHaveText([/读书笔记\s*课程/, '换一篇…', '新建笔记…', '解除配对'])
    await expect(chipMenu(page).locator('.pi[data-k="cur"] .ck')).toBeVisible()
    await page.keyboard.press('Escape')

    // 中间开着别的一篇：⌘S 不问，进配好对的那篇末尾
    await leftView(page, '文件')
    await openNote(page, 'a')
    await clipPara(run, 'p3')
    await expect(ask(page)).toHaveCount(0)
    await expect(toast(page)).toContainText('剪藏到《读书笔记》末尾')
    await expect.poll(() => read(vault, NOTE)).toContain(`> ${P[2]}`)

    // 新建笔记…：选择框亮着新建那一行、光标在名字里；建在「课程/线代」，小牌换成它
    await chip(page).click()
    await chipMenu(page).getByRole('menuitem', { name: '新建笔记…' }).click()
    await expect(pick(page)).toBeVisible()
    await expect(pick(page).getByRole('textbox', { name: '新笔记名称' })).toBeFocused()
    await folder(page, '线代').click()
    await pick(page).getByRole('textbox', { name: '新笔记名称' }).fill('线代摘抄')
    await pick(page).getByRole('textbox', { name: '新笔记名称' }).press('Enter')
    await expect(toast(page)).toContainText('已新建《线代摘抄》 · 课程 / 线代')
    await expect.poll(() => existsSync(join(vault, '课程/线代/线代摘抄.md'))).toBe(true)
    await expect(chip(page)).toHaveAttribute('aria-label', '剪藏到《线代摘抄》')
    // 一个网站只对一篇：《读书笔记》的配对解开了
    await expect.poll(() => read(vault, NOTE)).not.toContain('read-along')
  } finally {
    await run.close()
  }
})

test('右键「剪藏到文档」和 ⌘S 一样：公式写成 $…$、来源带回到那段的链接、小标题', async () => {
  const run = await launch({ [NOTE]: '# 读书笔记\n\n第一段。\n' })
  const { page, vault } = run
  try {
    await armMenus(run)
    await openNote(page, '读书笔记')
    await pane(page).locator('.cm-line', { hasText: '第一段' }).click()
    await page.keyboard.press('End')
    await openWeb(page, conv.url)
    await selectPara(page, 'p2')
    const w = (await web(page).locator('webview.on').boundingBox())!
    const r = await guest<{ x: number; y: number }>(page, `(() => { const t = document.getElementById('p2').firstChild; const g = document.createRange(); g.setStart(t, 0); g.setEnd(t, 1); const b = g.getBoundingClientRect(); return { x: b.right + 2, y: b.top + b.height / 2 } })()`)
    await page.mouse.click(w.x + r.x, w.y + r.y, { button: 'right' })
    expect(menuLabels(await openedMenu(run))).toContain('剪藏到文档')
    await pickMenu(run, '剪藏到文档')
    // 用户点明了「剪进文档」：进中间开着的这篇光标处，不问、不配对
    await expect(ask(page)).toHaveCount(0)
    await expect(pick(page)).toHaveCount(0)
    await expect(toast(page)).toContainText('剪藏到《读书笔记》')
    await expect.poll(() => read(vault, NOTE)).toContain(`$${XIJ}$`)
    const md = read(vault, NOTE)
    expect(md).toMatch(/\n—— \[[^\]]+ · [^\]]+\]\(http:\/\/[^)]+#:~:text=[^)]+\)/)
  } finally {
    await run.close()
  }
})

test('以前剪成的卡片不动（升级以后）：收件箱里那张来自这一页的卡片，网页上那段照样打 💬，点了打开那张卡片', async () => {
  const card = `---\ncreated: 2026-11-25 10:00\nsource: ${fragmentUrl(`${base}/book`, P[1]!)}\n---\n${clipMarkdown(P[1]!, '1.1.1 读数据 · 小书', fragmentUrl(`${base}/book`, P[1]!))}\n`
  const run = await launch({ 'a.md': '# a\n', '收件箱/读进来以后先看有没有缺失值.md': card })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    const marks = () => guest<number>(page, `(() => { const h = document.getElementById('cn-mark-host'); return h && h.shadowRoot ? h.shadowRoot.querySelectorAll('[data-ids]').length : 0 })()`)
    await expect.poll(marks, { timeout: 10_000 }).toBeGreaterThanOrEqual(1)
    await guest(page, `getSelection().removeAllRanges(); document.getElementById('p2').scrollIntoView({ block: 'center' })`)
    await page.waitForTimeout(400)
    const w = (await web(page).locator('webview.on').boundingBox())!
    const m = await guest<{ x: number; y: number } | null>(
      page,
      `(() => { const h = document.getElementById('cn-mark-host').shadowRoot; const p = document.getElementById('p2').getBoundingClientRect(); const bs = [...h.querySelectorAll('[data-ids]')].map((e) => e.getBoundingClientRect()).filter((r) => r.height && Math.abs(r.top + r.height / 2 - (p.top + p.height / 2)) < p.height); const r = bs[0]; return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null })()`,
    )
    expect(m, '那段旁边有 💬').not.toBeNull()
    await page.mouse.click(w.x + m!.x, w.y + m!.y)
    await expect(tabOn(page)).toHaveText('读进来以后先看有没有缺失值')
    // 卡片一个字没动
    expect(read(vault, '收件箱/读进来以后先看有没有缺失值.md')).toBe(card)
  } finally {
    await run.close()
  }
})

test('AI 剪整页（web_clip whole=true）：抽正文成一篇，图保存到附件，不再整页 innerText 当一段引文', async () => {
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/book`)
    await page.keyboard.press('Meta+j')
    const ai = page.getByRole('complementary', { name: 'AI 对话' })
    const box = ai.getByRole('textbox', { name: '问 AI' })
    await box.fill('把这个网页整页剪藏到收件箱')
    await box.press('Enter')
    // 剪藏去处重新设计（已定第 7 件）：这个网站没配对，AI 剪之前先弹选择框问；从没剪过停在收件箱，回车新建整页那篇
    await expect(page.getByTestId('clip-pick')).toBeVisible({ timeout: 60_000 })
    await page.keyboard.press('Enter')
    await expect(ai.getByTestId('ai-msg').last()).toContainText('剪好了', { timeout: 60_000 })
    await expect.poll(() => inboxFiles(vault).length, { timeout: 20_000 }).toBe(1)
    const name = inboxFiles(vault)[0]!
    expect(name).toBe('1.1 数据预处理.md')
    const md = read(vault, `收件箱/${name}`)
    // 整页文章的写法：标题、来源一行、正文分段（小标题还是小标题），图是附件里的相对路径
    expect(md).toMatch(/^---\ncreated: .+\nsource: http:\/\/127\.0\.0\.1:\d+\/book\nread-along: http:\/\/127\.0\.0\.1:\d+\/\n---\n# 1\.1 数据预处理\n\n—— \[/)
    expect(md).toMatch(/^#{2,3} 1\.1\.1 读数据$/m)
    expect(md).toContain(P[0])
    expect(md).toMatch(/\]\(\.\.\/附件\/收件箱\/[^)]+\.png\)/)
    expect(md).not.toMatch(/^> /m)
  } finally {
    await run.close()
  }
})
