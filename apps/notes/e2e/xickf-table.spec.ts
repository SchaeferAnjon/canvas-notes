/**
 * 表格和 AI 回复链接修七件里的五件（task-xickf，用户 2026-12-09，0.5.16）：照用户的路径真点。
 * - 点格子进得去、打的字写回文件，只动那一格；整张表选中过（点了表格旁边、退格选中整块）以后点一格，整张表不再铺着选中的底色；
 * - 点表格右边的空白：不整张表选中、不滚到表格中间，进这一行最后一格；
 * - ⌘点格子里的双链（带别名、带标题的也算）开那一篇，⌘点格子里的网址（光秃秃的、[字](网址)）在右栏网页开，改字时也一样；
 * - AI 回答里没写成链接的网址画成能点的链接（点了出预览、⌘点右栏网页开），网址、笔记链接是强调色字加同色下划线（量算出来的颜色和线粗）。
 * 一律无头、临时库、假 AI；网址指向本机起的小网页服务，不连外网。
 */
import { expect, type Page, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { gitStatus, launch, openAi, openNote, pane, type Running, tabOn, waitSaved } from './app'
import { sampleFiles } from './xickf-sample'

test.setTimeout(180_000)

let server: Server
let base = ''
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<title>本机页 ${req.url}</title><body style="font:16px sans-serif;padding:20px"><h1>本机页</h1><p>${req.url}</p></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const table = (page: Page) => pane(page).locator('[data-part="表格"]').first()
const cell = (page: Page, row: number, col: number) => table(page).locator(`[data-row="${row}"][data-col="${col}"]`)
const file = (run: Running) => readFileSync(join(run.vault, '周会纪要.md'), 'utf8')
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const address = (page: Page) => web(page).getByRole('textbox', { name: '网址' })
/** 网页地址栏里写着本机小网页的这一页（地址栏不写 http://） */
const at = (path: string) => new RegExp(`${base.replace(/^https?:\/\//, '')}${path}$`.replace(/[.?]/g, '\\$&'))
/** 整张表铺着的选中底色（atomic-blocks.ts 的 cm-blk-selbg） */
const tinted = (page: Page) => pane(page).locator('.cm-blk-selbg')
/** 焦点在哪一格改字：[行, 列]；不在格子里给 null */
const editing = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null
    const td = a?.classList.contains('cm-cellin') ? (a.closest('td,th') as HTMLElement | null) : null
    return td ? [Number(td.dataset.row), Number(td.dataset.col)] : null
  })
/** 中间文档滚到哪了 */
const scrollTop = (page: Page) => pane(page).locator('.body').first().evaluate((e) => e.scrollTop)
/** 文档的选区盖住几个字（0：只是一个光标，没有选中整张表） */
const selLen = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('.pane:not([hidden]) .cm-content') as HTMLElement & { cmTile: { view: { state: { selection: { main: { from: number; to: number } } } } } }
    const s = el.cmTile.view.state.selection.main
    return s.to - s.from
  })

async function open() {
  const run = await launch(sampleFiles(base))
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
  await openNote(run.page, '周会纪要')
  await expect(table(run.page).locator('tbody tr')).toHaveCount(11)
  return run
}

test('点格子进得去、打的字写回这一格；整张表选中过以后点一格，整张表不再铺着选中的底色', async () => {
  const run = await open()
  const { page } = run
  try {
    const before = file(run)
    // 点「课上讲过吗」那一列第 3 行（「没讲」）：光标进这一格，打字写回文件，只动这一行
    await cell(page, 1, 3).click()
    expect(await editing(page)).toEqual([1, 3])
    await page.keyboard.press('End')
    await page.keyboard.type('过')
    await waitSaved(page)
    const after = file(run)
    expect(after).toContain('| 2 | [[留一法]]（LOSO）、数据泄漏 | [[P31]] 的分组划分 | 没讲过 |')
    const diff = after.split('\n').filter((l, i) => l !== before.split('\n')[i])
    expect(diff).toHaveLength(1)

    // 表格上面一段的行尾按 Delete：整张表选中（选中的底色铺在整张表上，这是有意的：再按一次删）
    await pane(page).locator('.cm-line', { hasText: '按顺序补' }).click()
    await page.keyboard.press('Meta+ArrowRight')
    await page.keyboard.press('Delete')
    await expect(tinted(page)).toHaveCount(1)
    const top = (await table(page).boundingBox())!.y
    // 这时点一格：进这一格改字，整张表的底色收掉（以前一直铺着，看着还是整张表被选中）；表格不上下挪
    await cell(page, 6, 3).click()
    expect(await editing(page)).toEqual([6, 3])
    await expect(tinted(page)).toHaveCount(0)
    expect(await selLen(page)).toBe(0)
    await page.waitForTimeout(300)
    expect(Math.abs((await table(page).boundingBox())!.y - top)).toBeLessThanOrEqual(1)
    await page.keyboard.press('End')
    await page.keyboard.type('好')
    await waitSaved(page)
    expect(file(run)).toContain('| 7 | 一维卷积、循环网络 | [[P31]]、[[Q-05]] 的时间序列部分 | 没讲好 |')
  } finally {
    await run.close()
  }
})

test('点表格右边的空白：不整张表选中、不滚，进这一行最后一格；再点一格照样进那一格', async () => {
  const run = await open()
  const { page } = run
  try {
    // 表格中段滚到眼前（用户是看着表格中间那几行点的）
    await pane(page).locator('.body').first().evaluate((e) => (e.scrollTop = 260))
    await page.waitForTimeout(200)
    const top = await scrollTop(page)
    const row = (await cell(page, 6, 4).boundingBox())!
    const tb = (await table(page).boundingBox())!
    const content = (await pane(page).locator('.cm-content').first().boundingBox())!
    const x = Math.max(tb.x + tb.width, content.x + content.width) + 24
    const y = row.y + row.height / 2
    // 点的是中间栏的空白（不是表格、不是按钮）
    expect(await page.evaluate(([px, py]) => (document.elementFromPoint(px!, py!) as HTMLElement).className, [x, y])).toMatch(/\bdoc\b/)
    await page.mouse.click(x, y)
    await page.waitForTimeout(300)
    await expect(tinted(page)).toHaveCount(0)
    expect(Math.abs((await scrollTop(page)) - top)).toBeLessThanOrEqual(1)
    expect(await editing(page)).toEqual([6, 4])
    expect(await selLen(page)).toBe(0)
    // 接着打字：落在这一格末尾
    await page.keyboard.type('，先看第 3 节')
    await waitSaved(page)
    expect(file(run)).toContain('| 教材 6.1–6.5、8.4、9.2，先看第 3 节 |')
    // 再点别的格子：进那一格，表格还是不铺底色
    await cell(page, 8, 1).click()
    expect(await editing(page)).toEqual([8, 1])
    await expect(tinted(page)).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('⌘点格子里的双链开那一篇（带别名、带标题的也算），⌘点网址在右栏网页开，改字时也一样；单击还是进格子改字，文件不变', async () => {
  const run = await open()
  const { page } = run
  const back = async () => {
    await page.getByTestId('tab-list').locator(':scope > .tab').filter({ hasText: '周会纪要' }).click()
    await expect(table(page).locator('tbody tr')).toHaveCount(11)
  }
  try {
    // 单击双链：照旧进这一格改字（和正文里一样，单击放光标，⌘点打开）
    await cell(page, 1, 2).locator('.cm-wikilink', { hasText: 'P31' }).click()
    expect(await editing(page)).toEqual([1, 2])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    // ⌘点「P31」：开那一篇
    await cell(page, 1, 2).locator('.cm-wikilink', { hasText: 'P31' }).click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText('P31')
    await back()
    // ⌘点带别名、带标题的「综述第 7 页」（表格里写成 [[综述#第 7 页\|综述第 7 页]]）：开《综述》
    await cell(page, 5, 4).locator('.cm-wikilink', { hasText: '综述第 7 页' }).click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText('综述')
    await back()
    // 改着这一格的时候 ⌘点光秃秃的网址：右栏网页开它
    await cell(page, 1, 4).click()
    expect(await editing(page)).toEqual([1, 4])
    const bare = cell(page, 1, 4).locator('.cm-cellin')
    const box = (await bare.boundingBox())!
    // 「视频 http://…/cv-video 和 分组文档」：网址在第一行「视频 」后面
    await page.keyboard.down('Meta')
    await page.mouse.click(box.x + 60, box.y + 10)
    await page.keyboard.up('Meta')
    await expect(address(page)).toHaveValue(at('/cv-video'))
    // 没改字：文件一字节不变
    await page.keyboard.press('Escape')
    await expect.poll(() => gitStatus(run.vault), { timeout: 8000 }).toBe('')
    // 不改字时 ⌘点 [分组文档](网址)：右栏网页开它
    await cell(page, 1, 4).locator('.cm-link', { hasText: '分组文档' }).click({ modifiers: ['Meta'] })
    await expect(address(page)).toHaveValue(at('/grouped'))
    await expect.poll(() => gitStatus(run.vault), { timeout: 8000 }).toBe('')
  } finally {
    await run.close()
  }
})

test('AI 回答里的网址画成能点的链接，网址和笔记链接是强调色字加同色下划线；点一下出预览，⌘点在右栏网页开', async () => {
  const run = await launch(sampleFiles(base), { CN_AI_FAKE: '1', CN_FAKE_WEB: base })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await openNote(page, '周会纪要')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const ta = chat.getByRole('textbox', { name: '问 AI' })
    await ta.fill('这个我已经看完了，下一步学什么？直接给我链接吧')
    await ta.press('Enter')
    const msg = chat.getByTestId('ai-msg').last()
    await expect(msg).toContainText('数据泄漏', { timeout: 15_000 })
    await expect(chat.getByRole('button', { name: '停下' })).toHaveCount(0, { timeout: 15_000 })

    // 四个没写成链接的网址都认成链接，到网址结尾为止（中文逗号、句号不算进去，维基网址里成对的圆括号算进去）
    const urls = msg.locator('a.cite[data-href^="http"]')
    await expect(urls).toHaveText([`${base}/video`, `${base}/grouped#group-k-fold`, `${base}/pitfalls.html`, `${base}/wiki/Cross-validation_(statistics)`])
    expect(await urls.evaluateAll((as) => as.map((a) => (a as HTMLElement).dataset.href))).toEqual([`${base}/video`, `${base}/grouped#group-k-fold`, `${base}/pitfalls.html`, `${base}/wiki/Cross-validation_(statistics)`])
    // 光写名字的「周会纪要」（AI 读过它）、带别名的双链也是链接
    const named = msg.locator('a.cite[data-auto]', { hasText: /^周会纪要$/ })
    await expect(named).toHaveCount(1)
    const wiki = msg.locator('a.wl.cite', { hasText: '综述' })
    await expect(wiki).toHaveCount(1)

    // 量出来的样子：字是强调色（--acc-t），下划线和字同色、1px、离字 3px（以前网址是正文色纯字，笔记名的下划线是很淡的 --line2）
    const acc = await msg.evaluate((m) => {
      const p = document.createElement('span')
      p.style.color = 'var(--acc-t)'
      m.appendChild(p)
      const c = getComputedStyle(p).color
      p.remove()
      return c
    })
    // 鼠标挪开（指着双链时它有一层底）；平时谁都不垫底
    await page.mouse.move(5, 450)
    for (const a of [urls.first(), urls.nth(1), named, wiki]) {
      const s = await a.evaluate((e) => {
        const cs = getComputedStyle(e)
        return { color: cs.color, line: cs.textDecorationLine, deco: cs.textDecorationColor, thick: cs.textDecorationThickness, offset: cs.textUnderlineOffset, bg: cs.backgroundColor }
      })
      expect(s).toEqual({ color: acc, line: 'underline', deco: acc, thick: '1px', offset: '3px', bg: 'rgba(0, 0, 0, 0)' })
    }

    // 点一下网址：出预览（和别的引用同一套），不直接跳走
    await urls.first().click()
    await expect(page.locator('.pk').last()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.pk')).toHaveCount(0)
    // ⌘点：右栏网页开这个网址
    await urls.nth(2).click({ modifiers: ['Meta'] })
    await expect(address(page)).toHaveValue(at('/pitfalls.html'))
  } finally {
    await run.close()
  }
})
