// 划词翻译别进 AI 对话（task-7g4l8，偏好「划词翻译别进AI对话」）：PDF、文档、网页上选一段点「翻译」，
// 译文在选区正下方弹一张小卡（翻译设置里那一家翻），不进右栏 AI 对话、不进对话的上下文、「记笔记」开着也不记；
// 卡上拷贝、关闭、「问 AI」：点了「问 AI」才把原文和译文带进右栏对话问一轮。
// 三处各一条：选中 → 翻译 → 卡在选区下面、右栏对话条数不变、下一问发出去的内容里没有译文 → 拷贝 → 「问 AI」后右栏多一轮且带原文和译文。
// 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1：翻译的假命令行回「译文：原文前 40 个字」，AI 对话的假引擎把每一轮收到的记进 CN_FAKE_TURN_LOG）。
import { expect, type Locator, type Page, test } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, pane, rail, type Running, tabOn, webAboveAi, widenRight, sendButton, watchShown } from './app'
import { d2l, type D2l, P1, P1_LAST } from './fixtures/d2l-pandas'
import { LECTURE } from './fixtures/pdf'
import { armMenus, clipboardText, pickMenu } from './menu'

interface Turn {
  said: string
  prompt: string
}

/** 起软件：假 AI，AI 对话每一轮交给引擎的话记下来 */
async function start(files: Record<string, string | Uint8Array>, env: Record<string, string> = {}) {
  const log = join(mkdtempSync(join(tmpdir(), 'cn-7g4l8-')), 'turns.jsonl')
  const run = await launch(files, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '400', CN_FAKE_TURN_LOG: log, CN_FAKE_NOTE_MS: '50', ...env })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  const turns = (): Turn[] => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Turn) : [])
  return Object.assign(run, { turns })
}

/** 假翻译的译文（main/plugins/cli-fake.ts）：「译文：」加原文前 40 个字 */
const fakeTr = (src: string) => `译文：${src.trim().slice(0, 40)}`

const card = (page: Page) => page.getByRole('dialog', { name: '译文' })

// ---------------------------------------------------------------- PDF

const PDF = '课程/线代/第3讲.pdf'
const PNOTE = '课程/线代/第3讲 笔记.md'
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const pdfPage = (page: Page, n: number) => page.locator('.pdfpane:not([hidden])').locator(`.pdfpage[data-page="${n}"]`)

async function openPdf(page: Page) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
  await page.locator('.pal-row', { hasText: '第3讲.pdf' }).first().click()
  await expect(tabOn(page)).toHaveText('第3讲.pdf')
  await expect(pdfPage(page, 1).locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
  await openAi(page)
  await expect(reading(page).getByTestId('reading-sees')).toContainText('全文 · 5 页')
}

/** 第 n 页第 k 行字用鼠标拖选；回这一行的字和它在窗口里的方框 */
async function selectPdfLine(page: Page, n: number, k: number) {
  const span = pdfPage(page, n).locator('.textLayer span:not(.tf)').nth(k)
  await span.scrollIntoViewIfNeeded()
  const b = (await span.boundingBox())!
  await page.mouse.move(b.x + 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(page.getByRole('toolbar', { name: '框好的这块' })).toBeVisible()
  const sel = await page.evaluate(() => {
    const s = getSelection()!
    const r = s.getRangeAt(0).getBoundingClientRect()
    return { text: s.toString().replace(/\s+/g, ' ').trim(), bottom: r.bottom, left: r.left }
  })
  return sel
}

/** 卡在窗口里的方框 */
const boxOf = async (l: Locator) => (await l.boundingBox())!

test('PDF：选一段点「翻译」，译文小卡在选区下面，不进右栏对话、不记笔记；拷贝；下一问里没有译文；「问 AI」才多一轮、带原文和译文', async () => {
  test.setTimeout(150_000)
  const run = await start({ [PDF]: LECTURE })
  const { page, vault } = run
  try {
    await openPdf(page)
    const sel = await selectPdfLine(page, 1, 1)
    const bar = page.getByRole('toolbar', { name: '框好的这块' })
    await bar.getByRole('button', { name: '翻译', exact: true }).click()
    // 翻译中：转圈和「翻译中…」，工具栏收起
    await expect(card(page)).toBeVisible()
    await expect(bar).toBeHidden()
    const tr = fakeTr(sel.text)
    await expect(card(page).locator('[data-tr]')).toHaveText(tr, { timeout: 20_000 })
    // 在选区正下方，左边和选区对齐
    const c = await boxOf(card(page))
    expect(c.y).toBeGreaterThanOrEqual(sel.bottom)
    expect(c.y - sel.bottom).toBeLessThan(12)
    expect(Math.abs(c.x - sel.left)).toBeLessThan(2)
    // 不进右栏对话、引擎一轮都没收到、配对笔记没写（记笔记默认开着）
    await page.waitForTimeout(800)
    await expect(reading(page).getByTestId('reading-msg')).toHaveCount(0)
    expect(run.turns()).toHaveLength(0)
    expect(existsSync(join(vault, PNOTE)) ? readFileSync(join(vault, PNOTE), 'utf8') : '').not.toContain(tr)

    // 拷贝：译文进剪贴板，按钮变成「已拷贝」
    // 「已拷贝」1.5 秒就变回去，等完剪贴板再看可能已经变回去了（会自己收，先盯上再动手，事后查出现过，task-7nt4e）
    const copied = await watchShown(page, '[role="dialog"][aria-label="译文"] button[aria-label="已拷贝"]')
    await card(page).getByRole('button', { name: '拷贝' }).click()
    await expect.poll(() => clipboardText(run)).toBe(tr)
    await expect.poll(copied.seen).toBe(true)
    // Esc 收起
    await page.keyboard.press('Escape')
    await expect(card(page)).toBeHidden()

    // 右栏自己问一句：交给 AI 的话里没有这次的译文
    const input = reading(page).getByRole('textbox', { name: '问 AI' })
    await input.fill('这一页讲了什么')
    await input.press('Enter')
    await expect.poll(() => run.turns().length, { timeout: 20_000 }).toBe(1)
    expect(run.turns()[0]!.prompt).not.toContain(tr)
    expect(run.turns()[0]!.prompt).not.toContain('译文')
    await expect(reading(page).getByTestId('reading-msg')).toHaveCount(1)
    await expect(sendButton(reading(page))).toBeVisible({ timeout: 20_000 })

    // 再选这一段、翻译，卡上点「问 AI」：右栏多一轮，问的里面带原文（引用）和译文
    await selectPdfLine(page, 1, 1)
    await bar.getByRole('button', { name: '翻译', exact: true }).click()
    await expect(card(page).locator('[data-tr]')).toHaveText(tr, { timeout: 20_000 })
    await card(page).getByRole('button', { name: '问 AI' }).click()
    await expect(card(page)).toBeHidden()
    await expect(reading(page).getByTestId('reading-msg')).toHaveCount(2)
    await expect(reading(page).locator('.um').last()).toContainText('讲一讲这段')
    await expect(reading(page).locator('.um').last()).toContainText(tr)
    await expect.poll(() => run.turns().length, { timeout: 20_000 }).toBe(2)
    const asked = run.turns()[1]!.prompt
    expect(asked).toContain(tr)
    expect(asked).toContain(sel.text.slice(0, 30))
  } finally {
    await run.close()
  }
})

// ---------------------------------------------------------------- 文档

const DOC = '# 读书\n\nThe eigenvector of a matrix keeps its direction when the matrix acts on it.\n\n第二段。\n'
const DOC_LINE = 'The eigenvector of a matrix keeps its direction when the matrix acts on it.'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

test('文档：选一段右键「翻译这段」，译文小卡在这段下面，不进右栏对话；拷贝；下一问里没有译文；「问 AI」才多一轮、带原文和译文', async () => {
  test.setTimeout(120_000)
  const run = await start({ '读书.md': DOC })
  const { page } = run
  try {
    await openNote(page, '读书')
    await page.keyboard.press('Meta+j')
    await expect(chat(page).getByRole('textbox', { name: '问 AI' })).toBeVisible()
    // 选中那一行（三击），右键「翻译这段」
    const line = pane(page).locator('.cm-line', { hasText: 'eigenvector' })
    await line.click({ clickCount: 3 })
    const lb = await boxOf(line)
    // 系统右键菜单在测试模式里换成了记录器：直接点那一项（同 step21-ctx-menu）
    await armMenus(run)
    await line.click({ button: 'right' })
    await pickMenu(run, '翻译这段')
    const tr = fakeTr(DOC_LINE)
    await expect(card(page).locator('[data-tr]')).toHaveText(tr, { timeout: 20_000 })
    const c = await boxOf(card(page))
    expect(c.y).toBeGreaterThanOrEqual(lb.y + lb.height - 2)
    expect(c.y - (lb.y + lb.height)).toBeLessThan(14)
    await page.waitForTimeout(800)
    await expect(chat(page).getByTestId('ai-msg')).toHaveCount(0)
    expect(run.turns()).toHaveLength(0)

    await card(page).getByRole('button', { name: '拷贝' }).click()
    await expect.poll(() => clipboardText(run)).toBe(tr)
    // 点别处（标题那一行，卡在这段下面不挡着它）收起
    await pane(page).locator('.cm-line', { hasText: '读书' }).first().click()
    await expect(card(page)).toBeHidden()

    const input = chat(page).getByRole('textbox', { name: '问 AI' })
    await input.fill('你好')
    await input.press('Enter')
    await expect.poll(() => run.turns().length, { timeout: 20_000 }).toBe(1)
    expect(run.turns()[0]!.prompt).not.toContain(tr)
    await expect(chat(page).getByTestId('ai-msg')).toHaveCount(1)
    await expect(chat(page).getByTestId('ai-msg').last()).not.toHaveAttribute('aria-busy', 'true', { timeout: 20_000 })

    await line.click({ clickCount: 3 })
    await line.click({ button: 'right' })
    await pickMenu(run, '翻译这段')
    await expect(card(page).locator('[data-tr]')).toHaveText(tr, { timeout: 20_000 })
    await card(page).getByRole('button', { name: '问 AI' }).click()
    await expect(card(page)).toBeHidden()
    await expect(chat(page).getByTestId('ai-msg')).toHaveCount(2, { timeout: 20_000 })
    await expect.poll(() => run.turns().length, { timeout: 20_000 }).toBe(2)
    const asked = run.turns()[1]!.said
    expect(asked).toContain(DOC_LINE)
    expect(asked).toContain(tr)
  } finally {
    await run.close()
  }
})

// ---------------------------------------------------------------- 网页

const NOTE = '课程/学习笔记：动手学深度学习.md'
const TITLE = '学习笔记：动手学深度学习'
let site: D2l
test.beforeAll(async () => {
  site = await d2l()
})
test.afterAll(() => site.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
function guest<T = unknown>(page: Page, code: string): Promise<T> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
}
async function openWeb(page: Page, u: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}
/** 网页里一处（代码算出的元素）在窗口里的方框 */
async function guestBox(page: Page, code: string) {
  const w = (await web(page).locator('webview.on').boundingBox())!
  const r = await guest<{ x: number; y: number; width: number; height: number } | null>(page, `(() => { const e = ${code}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
  return r && { x: w.x + r.x, y: w.y + r.y, width: r.width, height: r.height }
}
/** 在 #p1 里从 from 拖到 to（真拖）；小条出来 */
async function selectIn(page: Page, from: string, to: string) {
  await guest(page, `document.getElementById('p1').scrollIntoView({ block: 'center' })`)
  const w = (await web(page).locator('webview.on').boundingBox())!
  const pts = await guest<number[]>(
    page,
    `(() => {
      const t = document.getElementById('p1').firstChild
      const s = t.data.indexOf(${JSON.stringify(from)}), e = t.data.indexOf(${JSON.stringify(to)}, s) + ${to.length}
      const r = document.createRange(); r.setStart(t, s); r.setEnd(t, e)
      const rs = r.getClientRects(), f = rs[0], l = rs[rs.length - 1]
      return [f.left + 1, f.top + f.height / 2, l.right - 1, l.top + l.height / 2]
    })()`,
  )
  await page.mouse.move(w.x + pts[0]!, w.y + pts[1]!)
  await page.mouse.down()
  await page.mouse.move(w.x + pts[2]!, w.y + pts[3]!, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => guest(page, `document.getElementById('cn-clip-host')?.style.display`)).toBe('block')
}
/** 右栏 AI 里答过的轮数（普通对话、边读边问都算） */
const rounds = (page: Page) => page.locator('[data-testid="ai-msg"], [data-testid="reading-msg"]')
const CARD = `document.getElementById('cn-tr-card')?.shadowRoot?.querySelector('.trc')`
const cardText = (page: Page) => guest<string>(page, `(${CARD})?.querySelector('[data-tr]')?.textContent ?? ''`)
async function clickIn(page: Page, code: string) {
  const b = (await guestBox(page, code))!
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}

test('网页：选一段点小条上的「翻译」，译文小卡在选区下面，不进右栏对话、不记进剪藏那篇；拷贝；下一问里没有译文；「问 AI」才多一轮、带原文和译文', async () => {
  test.setTimeout(150_000)
  const run: Running & { turns(): Turn[] } = await start({ [NOTE]: `---\nread-along: ${site.base}/\n---\n# ${TITLE}\n\n## 2.2 数据预处理\n\n先把数据读进来。\n` })
  const { page, vault } = run
  try {
    await openNote(page, TITLE)
    await widenRight(page, 200)
    await openWeb(page, site.pandas)
    await selectIn(page, '下面我们将', '写入CSV文件中。')
    const sel = await guest<{ bottom: number; left: number }>(page, `(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return { bottom: r.bottom, left: r.left } })()`)
    await clickIn(page, `[...document.getElementById('cn-clip-host').shadowRoot.querySelectorAll('.bar > button')].find((b) => b.getAttribute('aria-label') === '翻译')`)
    const tr = fakeTr(P1_LAST)
    await expect.poll(() => cardText(page), { timeout: 20_000 }).toBe(tr)
    // 小条收起，卡在选区下面（网页里的位置），左边和选区对齐
    expect(await guest(page, `document.getElementById('cn-clip-host').style.display`)).toBe('none')
    const c = await guest<{ top: number; left: number }>(page, `(() => { const r = (${CARD}).getBoundingClientRect(); return { top: r.top, left: r.left } })()`)
    expect(c.top).toBeGreaterThanOrEqual(sel.bottom)
    expect(c.top - sel.bottom).toBeLessThan(12)
    expect(Math.abs(c.left - sel.left)).toBeLessThan(2)
    // 头一行「译文」、右上拷贝、关闭；下面「问 AI」
    expect(await guest(page, `[...(${CARD}).querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim())`)).toEqual(['拷贝', '关闭', '问 AI'])
    // 不进右栏对话、引擎一轮都没收到、剪藏那篇没动
    await page.waitForTimeout(800)
    await expect(rounds(page)).toHaveCount(0)
    expect(run.turns()).toHaveLength(0)
    expect(readFileSync(join(vault, NOTE), 'utf8')).not.toContain(tr)

    // 拷贝
    await clickIn(page, `(${CARD}).querySelector('[data-act="copy"]')`)
    await expect.poll(() => clipboardText(run)).toBe(tr)
    // 点网页别处（这一段开头，卡在选区下面不挡着它）收起
    const p1 = (await guestBox(page, `document.getElementById('p1')`))!
    await page.mouse.click(p1.x + 10, p1.y + 6)
    await expect.poll(() => guest(page, `!!document.getElementById('cn-tr-card')`)).toBe(false)

    // 右栏 AI 自己问一句：交给 AI 的话里没有这次的译文
    await page.keyboard.press('Meta+j')
    const ask = page.getByRole('textbox', { name: '问 AI' }).first()
    await expect(ask).toBeVisible()
    await ask.fill('你好')
    await ask.press('Enter')
    await expect.poll(() => run.turns().length, { timeout: 20_000 }).toBe(1)
    expect(run.turns()[0]!.prompt).not.toContain(tr)
    await expect(rounds(page)).toHaveCount(1, { timeout: 20_000 })
    // AI 和网页叠在一组、AI 在前面：像人一样把网页拖到上半，一边看网页一边问
    await webAboveAi(page)

    // 再选、翻译、点卡上「问 AI」：进这个网页那一处的 AI 问一轮，带原文（引用）和译文
    await selectIn(page, '下面我们将', '写入CSV文件中。')
    await clickIn(page, `[...document.getElementById('cn-clip-host').shadowRoot.querySelectorAll('.bar > button')].find((b) => b.getAttribute('aria-label') === '翻译')`)
    await expect.poll(() => cardText(page), { timeout: 20_000 }).toBe(tr)
    await clickIn(page, `(${CARD}).querySelector('[data-act="ask"]')`)
    // 进哪段对话照「引用留在当前对话」（刚才问「你好」的那段）：那段多一轮，问的里面带着译文
    await expect(rounds(page)).toHaveCount(2, { timeout: 20_000 })
    await expect(page.locator('.um').last()).toContainText(tr)
    await expect.poll(() => run.turns().length, { timeout: 20_000 }).toBe(2)
    const asked = run.turns()[1]!.prompt
    expect(asked).toContain(tr)
    expect(asked).toContain(P1_LAST)
  } finally {
    await run.close()
  }
})

/** 网页上按住 ⌘ 框住 #id 那一段的头 h 高（真拖），框旁边的工具栏（界面画的，web/WebBoxBar.tsx）出来 */
async function boxIn(page: Page, id: string, h = 44) {
  await guest(page, `document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: 'center' })`)
  const w = (await web(page).locator('webview.on').boundingBox())!
  const r = { ...(await guestBox(page, `document.getElementById(${JSON.stringify(id)})`))!, height: h }
  await page.keyboard.down('Meta')
  await page.mouse.move(r.x - 4, r.y - 4)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 5 })
  await page.mouse.move(r.x + r.width + 4, r.y + r.height + 4, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Meta')
  await expect(page.getByTestId('web-box-bar')).toHaveCount(1)
  return { ...r, x: r.x - w.x, y: r.y - w.y }
}

test('网页按住 ⌘ 框一块点工具栏上的「翻译」：译文小卡在框下面，工具栏收起，不进右栏对话；关了卡框一起收；「问 AI」才多一轮、带译文', async () => {
  test.setTimeout(150_000)
  const run = await start({ [NOTE]: `---\nread-along: ${site.base}/\n---\n# ${TITLE}\n\n## 2.2 数据预处理\n\n先把数据读进来。\n` })
  const { page, vault } = run
  const boxBar = page.getByTestId('web-box-bar')
  try {
    await openNote(page, TITLE)
    await widenRight(page, 200)
    await openWeb(page, site.pandas)
    await boxIn(page, 'p1')
    // 框好 AI 就开了、叠在网页前面：把网页拖到上半，一边看一边问（同 4y6p0）；网页变矮了，再框一次
    await expect(page.getByRole('complementary', { name: '边读边问 AI' })).toBeVisible()
    await webAboveAi(page)
    await page.keyboard.press('Escape')
    const r = await boxIn(page, 'p1')
    await expect(boxBar).toBeVisible()
    await boxBar.locator('button[data-k="translate"]').click()
    const tr = fakeTr(P1)
    await expect.poll(() => cardText(page), { timeout: 20_000 }).toBe(tr)
    // 工具栏收起，卡在框下面（网页里的位置），左边和框对齐
    await expect(boxBar).toHaveCount(0)
    const c = await guest<{ top: number; left: number }>(page, `(() => { const r = (${CARD}).getBoundingClientRect(); return { top: r.top, left: r.left } })()`)
    const boxBottom = r.y + r.height + 4
    expect(c.top).toBeGreaterThanOrEqual(boxBottom - 2)
    expect(c.top - boxBottom).toBeLessThan(12)
    expect(Math.abs(c.left - (r.x - 4))).toBeLessThan(3)
    // 不进右栏对话、引擎一轮都没收到、剪藏那篇没动
    await page.waitForTimeout(800)
    await expect(rounds(page)).toHaveCount(0)
    expect(run.turns()).toHaveLength(0)
    expect(readFileSync(join(vault, NOTE), 'utf8')).not.toContain(tr)
    // 卡上 × 关掉：框一起收起
    await clickIn(page, `(${CARD}).querySelector('[data-act="close"]')`)
    await expect.poll(() => guest(page, `!!document.getElementById('cn-tr-card')`)).toBe(false)
    await expect.poll(() => guest(page, `document.getElementById('cn-box-host')?.shadowRoot?.querySelector('.fr')?.style.display`)).toBe('none')

    // 再框一块、翻译、点「问 AI」：进这个网页那一处的 AI 问一轮，带着框的图和译文
    await boxIn(page, 'p1')
    await expect(boxBar).toBeVisible()
    await boxBar.locator('button[data-k="translate"]').click()
    await expect.poll(() => cardText(page), { timeout: 20_000 }).toBe(tr)
    await clickIn(page, `(${CARD}).querySelector('[data-act="ask"]')`)
    await expect(rounds(page)).toHaveCount(1, { timeout: 20_000 })
    await expect(page.locator('.um').last()).toContainText(tr)
    await expect.poll(() => run.turns().length, { timeout: 20_000 }).toBe(1)
    expect(run.turns()[0]!.prompt).toContain(tr)
  } finally {
    await run.close()
  }
})

test('翻译中转圈写「翻译中…」；没翻成写原因带「重试」，「问 AI」照样能点；重试翻好了', async () => {
  test.setTimeout(90_000)
  const run = await start({ '读书.md': DOC }, { CN_AI_FAKE_DELAY_MS: '1500', CN_TR_FAKE_FAIL: 'claude=Claude Code 没答完：Invalid API key · Please run /login' })
  const { page } = run
  try {
    // 指定只用 Claude Code，它没登录（问了才知道）
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { engineMode: 'pick', pick: 'claude' }))
    await openNote(page, '读书')
    const line = pane(page).locator('.cm-line', { hasText: 'eigenvector' })
    await line.click({ clickCount: 3 })
    await armMenus(run)
    await line.click({ button: 'right' })
    await pickMenu(run, '翻译这段')
    await expect(card(page).getByRole('status')).toHaveText('翻译中…')
    await expect(card(page).locator('.trc-spin svg')).toBeVisible()
    await expect(card(page).getByRole('alert')).toHaveText('翻译失败：Claude Code 尚未登录', { timeout: 20_000 })
    await expect(card(page).getByRole('button')).toHaveText(['', '重试', '问 AI'])
    // 改用 Codex 以后点重试：翻好了
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { engineMode: 'pick', pick: 'codex' }))
    await card(page).getByRole('button', { name: '重试' }).click()
    await expect(card(page).locator('[data-tr]')).toHaveText(fakeTr(DOC_LINE), { timeout: 20_000 })
    expect(run.turns()).toHaveLength(0)
  } finally {
    await run.close()
  }
})
