/**
 * task-qeodu：⌘ 预览链接时有时无。用户：「有时候呢，把鼠标放上去然后点 command，什么都不会出现；有时候点好几下可能会出现预览，不知道是为什么」
 * （右栏 AI 回答里的笔记链接，中间开着 PDF，回答里有一张 AI 画的图）。
 * 两处原因（peek/peek.tsx、main/peek-keys.ts）：
 * - 点一下 ⌘ 就松开：以前要按着 ⌘ 等到浮窗弹出（80 毫秒 + 认链接、读文件），松得早就作废，按得久不久、库大不大决定出不出；
 * - 焦点在嵌的小框（AI 画的图、中间栏的 HTML）、右栏网页里：按键只进那一页，软件窗口收不到 ⌘，按着也不弹。
 * 都是真按键、真鼠标（keyboard.down('Meta')、mouse.move），窗口不上屏（CN_E2E=1），假 AI 照原样吐（CN_FAKE_SCRIPT），临时库。
 * 松开 ⌘、移开鼠标照现有规矩（⌘预览常驻）：弹出来以后都不收，点空白、Esc 才收；还没弹出来就移开了不弹。
 */
import { createServer, type Server } from 'node:http'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { acts, failDump, launch, openAi, openNote, pane, rail, type Running, sendButton, tabOn, webAboveAi, webClick } from './app'
import { LECTURE } from './fixtures/pdf'

const ML = 'ml/Machine Learning Fundamentals Cross Validation.md'
const ML_TITLE = 'Machine Learning Fundamentals Cross Validation'
const FILLER = Array.from({ length: 30 }, (_, i) => `填充第 ${i + 1} 段：每轮拿一份当考试，其余拿来练，轮完取平均，凑出长度好往下滚。`)
/** 同用户截图那一条回答：一段里一个长链接（右栏宽度下折成两行），下面一张能点的图（AI 画的 HTML，在 iframe 里），再往下很长能滚 */
const ANSWER = [
  '打个比方：一套练习有 36 道题，你想知道自己的真实水平，不能用练过的题去考自己。',
  '',
  `所以留一就是 K 等于样本数的交叉验证，不是另一种方法。你看过的 [${ML_TITLE}](<${ML}>) 结尾提到的 Leave One Out，说的就是这个。`,
  '',
  '```html',
  '<!doctype html><html><body><button id="b">K 折</button> <button id="c">留一</button><input id="r" type="range" min="1" max="12" value="1"><p>示意图</p></body></html>',
  '```',
  '',
  ...FILLER.flatMap((l) => [l, '']),
].join('\n')
const PAGE_HTML = '<!doctype html><html><head><meta charset="utf-8"><title>页</title></head><body><h1>留一法</h1><button id="b">换一种</button><p id="p">每次留一段视频当考试。</p></body></html>'
const PLAN = '课程/小论文计划.md'
const BOARD_MD = ['# 读论文白板', '', '## 方法', '', '<!-- card id=c7 -->', '**LOSO 评估**', '留一被试，见 [[小论文计划]]。', ''].join('\n')
const PDF_NOTE = ['---', '类型: 笔记', '来源: "[[第3讲.pdf]]"', '---', '# 第3讲 笔记', '', '另见[第 4 页](第3讲.pdf#page=4&rect=0.1,0.2,0.5,0.2)。', ''].join('\n')
const FILES: Record<string, string | Uint8Array> = {
  [ML]: `# ${ML_TITLE}\n\n交叉验证的正文。\n\n结尾：Leave One Out。\n`,
  '收件箱/随手.md': '# 随手\n\n问问 AI。\n',
  '收件箱/起点.md': '# 起点\n\n双链：[[小论文计划]]\n',
  // 弹出来的浮窗在链接下面：要换过去的那个链接放上面，不被浮窗盖住
  '收件箱/两个.md': '# 两个\n\n先看 [[随手]]。\n\n再看 [[小论文计划]]。\n',
  [PLAN]: '# 小论文计划\n\n第 1 条：先读 SAGE。\n',
  '课程/读论文白板.md': BOARD_MD,
  '论文/第3讲.pdf': LECTURE,
  '论文/第3讲 笔记.md': PDF_NOTE,
  '可视化/页.html': PAGE_HTML,
}

const peeks = (page: Page) => page.getByTestId('peek')
const title = (page: Page) => page.locator('.pk[data-depth="0"] .pk-t')

function script(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cn-qeodu-'))
  const f = join(dir, 'script.json')
  writeFileSync(f, JSON.stringify([{ say: '留一是什么', steps: [{ say: ANSWER }] }]))
  return f
}

async function quickOpen(page: Page, name: string, tab = name) {
  await page.keyboard.press('Meta+o')
  await page.getByRole('textbox', { name: '快速打开文件' }).fill(name)
  await expect(page.locator('.pal-row.on .nm')).toContainText(name)
  await page.keyboard.press('Enter')
  await expect(tabOn(page)).toHaveText(tab)
}

/** 在「边读边问 AI」里问，等答完；回答里那个长链接 */
async function ask(page: Page): Promise<{ msg: Locator; link: Locator }> {
  await openAi(page)
  const side = page.getByRole('complementary', { name: '边读边问 AI' })
  const box = side.getByRole('textbox', { name: '问 AI' })
  await box.fill('留一是什么')
  await box.press('Enter')
  const msg = side.locator('.am').last()
  await expect(msg).toContainText('填充第 30 段', { timeout: 30_000 })
  await expect(sendButton(side)).toBeVisible({ timeout: 30_000 })
  const link = msg.locator('a.cite', { hasText: 'Machine Learning' })
  await link.scrollIntoViewIfNeeded()
  return { msg, link }
}

/** 链接第 n 个框（折行的链接一行一个框）的中心 */
const boxCenter = (link: Locator, n = 0) =>
  link.evaluate((el, n) => {
    const r = el.getClientRects()[n]!
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, n)

/** 停到链接上（第 n 行），停一会儿（不按 ⌘ 什么都不弹） */
async function rest(page: Page, link: Locator, n = 0) {
  const c = await boxCenter(link, n)
  await page.mouse.move(c.x, c.y, { steps: 3 })
  await page.waitForTimeout(150)
}

/** 点一下 ⌘：按下 30 毫秒就松开（比弹出要等的 80 毫秒短） */
async function tapMeta(page: Page, ms = 30) {
  await page.keyboard.down('Meta')
  await page.waitForTimeout(ms)
  await page.keyboard.up('Meta')
}

/**
 * 焦点在右栏网页里时点一下 ⌘：按键送进网页那个 webContents（sendInputEvent，和真键盘一样先过主进程的 before-input-event，同 26nz7、6cxtc 在网页里按键）。
 * Playwright 的 keyboard 按在软件窗口那一页上，进不了另一个 webContents
 */
const webMeta = (run: Running, type: 'keyDown' | 'keyUp') =>
  run.app.evaluate(({ webContents }, type) => {
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().startsWith('http://127.0.0.1'))
    wc!.sendInputEvent({ type, keyCode: 'Meta' })
  }, type)
async function webTap(run: Running) {
  await webMeta(run, 'keyDown')
  await run.page.waitForTimeout(30)
  await webMeta(run, 'keyUp')
}

/** 软件窗口这一页从现在起收到几下按键（焦点在嵌的页面里时应该一下也收不到：证明按键确实没进软件窗口） */
async function countTopKeys(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const w = window as unknown as { __topKeys: number; __topKeysOn?: boolean }
    w.__topKeys = 0
    if (!w.__topKeysOn) addEventListener('keydown', () => w.__topKeys++, true)
    w.__topKeysOn = true
  })
  return () => page.evaluate(() => (window as unknown as { __topKeys: number }).__topKeys)
}

/** 弹了，弹的是这一篇 */
async function shown(page: Page, t = ML_TITLE) {
  await expect(peeks(page)).toHaveCount(1)
  await expect(title(page)).toHaveText(t)
}

/** Esc 收掉，鼠标移到左边空处 */
async function close(page: Page) {
  await page.keyboard.up('Meta')
  if (await peeks(page).count()) await page.keyboard.press('Escape')
  await expect(peeks(page)).toHaveCount(0)
  await page.mouse.move(4, 300)
}

/** 链接所在那一栏滚一下（鼠标不动，像触控板上两指滚：没有鼠标移动），让链接正好滚到鼠标底下；返回鼠标停的那一点 */
async function scrollUnder(page: Page, link: Locator): Promise<{ x: number; y: number }> {
  const at = await link.evaluate((el) => {
    let s = el.parentElement
    while (s && !(s.scrollHeight > s.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement
    if (!s) throw new Error('链接不在能滚的一栏里')
    const r = el.getClientRects()[0]!
    const box = s.getBoundingClientRect()
    const d = s.scrollTop >= 120 && r.top + 120 < box.bottom - 20 ? 120 : -120
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 + d, d }
  })
  await page.mouse.move(at.x, at.y, { steps: 3 })
  await page.waitForTimeout(150)
  await link.evaluate((el, d) => {
    let s = el.parentElement
    while (s && !(s.scrollHeight > s.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement
    s!.scrollTop -= d
  }, at.d)
  await expect.poll(() => page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('a.cite'), [at.x, at.y])).toBe(true)
  return at
}

test('右栏 AI 回答（中间开着 PDF、回答里有图）：先停后点一下 ⌘、按住 ⌘、先按 ⌘ 再移上去都出；连按两次都出；折行的第二行、滚过以后、焦点在 PDF 和图里都出；没弹出来就移开、⌘S 不弹', async () => {
  test.setTimeout(180_000)
  const run = await launch(FILES, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await quickOpen(page, '第3讲', '第3讲.pdf')
    const pdfPage = page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"]')
    await expect(pdfPage.locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    const { msg, link } = await ask(page)
    // 和用户截图一样折成两行
    expect(await link.evaluate((el) => el.getClientRects().length)).toBeGreaterThanOrEqual(2)

    // 不按 ⌘：停着不弹
    await rest(page, link)
    await page.waitForTimeout(600)
    await expect(peeks(page)).toHaveCount(0)

    // 1. 先停着，点一下 ⌘（30 毫秒就松）：出（修前：松得比弹出早就作废）
    await tapMeta(page)
    await shown(page)
    // 松开了、鼠标移开了：照旧留着（⌘预览常驻）；点空白处收
    await page.mouse.move(4, 300, { steps: 3 })
    await page.waitForTimeout(400)
    await expect(peeks(page)).toHaveCount(1)
    // 点 PDF 那一页上露着的空处：那一页比中间栏高，页的下沿在底栏下面；照页的下沿点会点到底栏（后台有事在跑时是「后台任务」那颗，点了开它的弹层，
    // 测试机上就是这样：之后按 ⌘ 那个弹层盖着，第 2 步一直不弹）。取页和中间栏露着的那一块的下沿
    const pb = (await pdfPage.boundingBox())!
    const cb = (await page.locator('.win > main.center').boundingBox())!
    const blank = { x: pb.x + 30, y: Math.min(pb.y + pb.height, cb.y + cb.height) - 30 }
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.pdfpage'), blank)).toBe(true)
    await page.mouse.click(blank.x, blank.y)
    await expect(peeks(page)).toHaveCount(0)
    await close(page)

    // 2. 先停着，按住 ⌘：出；松开不收，Esc 收
    await rest(page, link)
    await page.keyboard.down('Meta')
    await shown(page)
    await page.keyboard.up('Meta')
    await page.waitForTimeout(300)
    await expect(peeks(page)).toHaveCount(1)
    await close(page)

    // 3. 先按住 ⌘ 再移上去：出
    await page.keyboard.down('Meta')
    const c = await boxCenter(link)
    await page.mouse.move(c.x, c.y, { steps: 4 })
    await shown(page)
    await close(page)

    // 4. 点一下 ⌘ 马上移开（还没弹出来）：不弹
    await rest(page, link)
    await tapMeta(page, 20)
    await page.mouse.move(4, 300, { steps: 2 })
    await page.waitForTimeout(800)
    await expect(peeks(page)).toHaveCount(0)

    // 5. 连按两次 ⌘：第一次出、收掉，第二次照样出；连着快点两下只弹一层
    await rest(page, link)
    await tapMeta(page)
    await shown(page)
    await page.keyboard.press('Escape')
    await expect(peeks(page)).toHaveCount(0)
    await tapMeta(page)
    await shown(page)
    await close(page)
    await rest(page, link)
    await tapMeta(page)
    await page.waitForTimeout(30)
    await tapMeta(page)
    await shown(page)
    await page.waitForTimeout(400)
    await expect(peeks(page)).toHaveCount(1)
    await close(page)

    // 6. 折成两行的链接，停在第二行
    await rest(page, link, 1)
    await tapMeta(page)
    await shown(page)
    await close(page)

    // 7. 右栏滚过以后（鼠标没动，链接滚到鼠标底下）
    await scrollUnder(page, link)
    await tapMeta(page)
    await shown(page)
    await close(page)
    await link.scrollIntoViewIfNeeded()

    // 8. 焦点在中间栏 PDF 里（点过一下 PDF 页面）
    await pdfPage.click({ position: { x: 200, y: 200 } })
    await rest(page, link)
    await tapMeta(page)
    await shown(page)
    await close(page)

    // 9. 焦点在回答里那张图里（点过图上的按钮，iframe 拿着焦点）：按住、点一下都出（修前：软件窗口收不到这一下 ⌘）
    const fig = msg.locator('iframe').first()
    await fig.scrollIntoViewIfNeeded()
    await fig.contentFrame().locator('#b').click()
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME')
    await link.scrollIntoViewIfNeeded()
    await rest(page, link)
    // 软件窗口这一页真的收不到这一下 ⌘（按键进了图里）
    const topKeys = await countTopKeys(page)
    await page.keyboard.down('Meta')
    await shown(page)
    expect(await topKeys()).toBe(0)
    await page.keyboard.up('Meta')
    // 焦点还在图里时 Esc 也收（以前只有浮窗里的 HTML 报 Esc）
    await page.keyboard.press('Escape')
    await expect(peeks(page)).toHaveCount(0)
    expect(await topKeys()).toBe(0)
    await fig.contentFrame().locator('#c').click()
    await rest(page, link)
    await tapMeta(page)
    await shown(page)
    await close(page)

    // 10. ⌘S 这种快捷键：鼠标正好停在链接上，不顺手弹出来。焦点在图里时（按键由图报来）、在软件窗口里（问 AI 的输入框）时都一样
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME')
    await rest(page, link)
    await page.keyboard.press('Meta+s')
    await page.waitForTimeout(600)
    await expect(peeks(page)).toHaveCount(0)
    await page.getByRole('complementary', { name: '边读边问 AI' }).getByRole('textbox', { name: '问 AI' }).click()
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA')
    await rest(page, link)
    await page.keyboard.press('Meta+s')
    await page.waitForTimeout(600)
    await expect(peeks(page)).toHaveCount(0)
  } catch (e) {
    await failDump(run)
    throw e
  } finally {
    await run.close()
  }
})

let site: Server
let base = ''
test.beforeAll(async () => {
  site = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end('<!doctype html><html><head><meta charset="utf-8"><title>样本网页</title></head><body><h1>样本网页</h1><p id="p1">留一法的一段说明，点进来让网页拿着焦点。</p><input id="q"></body></html>')
  })
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
  const a = site.address()
  base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}/`
})
test.afterAll(() => site?.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

test('焦点在中间栏 HTML、右栏网页里，停右栏 AI 回答的链接点一下 ⌘：都出', async () => {
  test.setTimeout(180_000)
  const run = await launch(FILES, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await quickOpen(page, '页.html', '页')
    const center = pane(page).getByTestId('html-frame')
    await expect(center).toBeVisible()
    await expect(center.contentFrame().locator('#b')).toBeVisible()
    const { link } = await ask(page)

    // 中间栏的 HTML（iframe）拿着焦点
    await center.contentFrame().locator('#b').click()
    const seen: string[] = []
    for (const ms of [0, 200, 400, 800]) {
      await page.waitForTimeout(ms ? 200 : 0)
      seen.push(await page.evaluate(() => `${document.activeElement?.tagName}.${document.activeElement?.className}`))
    }
    console.log('HTML 标签点过以后焦点：', seen.join(' '))
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME')
    const topKeys = await countTopKeys(page)
    // 按住（修前这一下就不弹：软件窗口收不到），再点一下
    await rest(page, link)
    await page.keyboard.down('Meta')
    await shown(page)
    await page.keyboard.up('Meta')
    await close(page)
    await center.contentFrame().locator('#b').click()
    await rest(page, link)
    await tapMeta(page)
    await shown(page)
    expect(await topKeys()).toBe(0)
    await close(page)

    // 右栏网页拿着焦点：网页挪到上半，AI 在下半
    await rail(page).getByRole('button', { name: '网页' }).click()
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.click()
    await addr.fill(base)
    await addr.press('Enter')
    await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${base}`)
    await webAboveAi(page)
    await link.scrollIntoViewIfNeeded()
    await expect(link).toBeVisible()
    await webClick(page, `document.getElementById('q')`)
    await expect.poll(() => guest(page, 'document.activeElement && document.activeElement.id')).toBe('q')
    const topKeys2 = await countTopKeys(page)
    // 按住（修前这一下就不弹），再点一下
    await rest(page, link)
    await webMeta(run, 'keyDown')
    await shown(page)
    await webMeta(run, 'keyUp')
    expect(await topKeys2()).toBe(0)
    await close(page)
    await webClick(page, `document.getElementById('q')`)
    const topKeys3 = await countTopKeys(page)
    await rest(page, link)
    await webTap(run)
    await shown(page)
    expect(await topKeys3()).toBe(0)
    await close(page)
  } catch (e) {
    await failDump(run)
    throw e
  } finally {
    await run.close()
  }
})

test('文档、白板卡、PDF 笔记里的链接：停着点一下 ⌘ 都出', async () => {
  test.setTimeout(150_000)
  const run = await launch(FILES)
  const { page } = run
  try {
    // 文档里的双链
    await openNote(page, '起点')
    const wiki = pane(page).locator('.cm-wikilink', { hasText: '小论文计划' })
    await rest(page, wiki)
    await tapMeta(page)
    await shown(page, '小论文计划')
    await close(page)

    // 白板卡里的链接
    await openNote(page, '读论文白板')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board).toBeVisible()
    const card = board.locator('a.cite', { hasText: '小论文计划' })
    await expect(card).toBeVisible()
    await rest(page, card)
    await tapMeta(page)
    await shown(page, '小论文计划')
    await close(page)

    // PDF 的笔记里指 PDF 某一页的链接：弹那一页
    await openNote(page, '第3讲 笔记')
    const pg = pane(page).locator('.cm-link', { hasText: '第 4 页' })
    await rest(page, pg)
    await tapMeta(page)
    await shown(page, '第3讲.pdf')
    await expect(page.locator('.pk[data-depth="0"] .pk-sub')).toHaveText('论文 · 第 4 页')
    await close(page)
  } catch (e) {
    await failDump(run)
    throw e
  } finally {
    await run.close()
  }
})

/**
 * 窗口失焦一下：按住 ⌘ 时 CheatSheet 这类软件弹浮层、读菜单，可能让软件窗口失焦再回来（用户电脑上开着 CheatSheet、Bob、GetNewWord）。
 * 测试窗口不上屏，系统的焦点切不了（Playwright 让页面一直当自己有焦点）：照真失焦时页面看到的样子演——document.hasFocus() 变 false、窗口收到 blur；
 * 回来时 hasFocus() 变回 true、收到 focus。按键、鼠标照旧是真发的
 */
async function loseFocus(page: Page) {
  await page.evaluate(() => {
    const d = document as unknown as { hasFocus(): boolean; __realHasFocus?: () => boolean }
    d.__realHasFocus ??= d.hasFocus.bind(document)
    d.hasFocus = () => false
    window.dispatchEvent(new FocusEvent('blur'))
  })
}
async function regainFocus(page: Page) {
  await page.evaluate(() => {
    const d = document as unknown as { hasFocus(): boolean; __realHasFocus: () => boolean }
    d.hasFocus = d.__realHasFocus
    window.dispatchEvent(new FocusEvent('focus'))
  })
}

test('按住 ⌘ 时窗口失焦一下再回来（CheatSheet 这类软件弹浮层）：⌘ 还按着照样出、按着 ⌘ 换到别的链接照样换；切走不回来不弹', async () => {
  test.setTimeout(120_000)
  const run = await launch(FILES)
  const { page } = run
  try {
    await openNote(page, '两个')
    const a = pane(page).locator('.cm-wikilink', { hasText: '小论文计划' })
    const b = pane(page).locator('.cm-wikilink', { hasText: '随手' })

    // 停在链接上按下 ⌘，还没弹出来窗口就失焦；0.4 秒后回来，⌘ 一直按着：回来就弹（修前：失焦就作废）
    await rest(page, a)
    await page.keyboard.down('Meta')
    await loseFocus(page)
    await page.waitForTimeout(400)
    await expect(peeks(page)).toHaveCount(0)
    await regainFocus(page)
    await shown(page, '小论文计划')
    // 弹着、⌘ 还按着，窗口又失焦一下再回来：按着 ⌘ 移到另一个链接，换成那一篇
    await loseFocus(page)
    await page.waitForTimeout(200)
    await regainFocus(page)
    const c = await boxCenter(b)
    await page.mouse.move(c.x, c.y, { steps: 4 })
    await shown(page, '随手')
    await close(page)

    // 点一下 ⌘ 就松开，中间失焦再回来：照样弹
    await rest(page, a)
    await page.keyboard.down('Meta')
    await loseFocus(page)
    await page.waitForTimeout(30)
    await page.keyboard.up('Meta')
    await page.waitForTimeout(200)
    await regainFocus(page)
    await shown(page, '小论文计划')
    await close(page)

    // 按下 ⌘ 就切走了（⌘Tab），1.5 秒内没回来：不弹，过后回来也不弹
    await rest(page, a)
    await page.keyboard.down('Meta')
    await loseFocus(page)
    await page.keyboard.up('Meta')
    await page.waitForTimeout(2000)
    await regainFocus(page)
    await page.waitForTimeout(600)
    await expect(peeks(page)).toHaveCount(0)
  } catch (e) {
    await failDump(run)
    throw e
  } finally {
    await run.close()
  }
})

// ---------- 交付截图：CN_SHOTS=<目录> CN_SHOT_TAG=修前|修后 时才跑（修前拿开发版编好的那份：CN_E2E_MAIN） ----------

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'

/** 鼠标停在哪画一个小圈（截图里看不到鼠标）；不挡命中（pointer-events: none） */
async function cursorMark(page: Page, at: { x: number; y: number }) {
  await page.evaluate(({ x, y }) => {
    const d = document.createElement('div')
    d.id = 'shot-cursor'
    d.style.cssText = `position:fixed;left:${x - 9}px;top:${y - 9}px;width:18px;height:18px;border-radius:50%;border:2px solid #e5484d;background:rgba(229,72,77,.18);pointer-events:none;z-index:2147483647`
    document.body.appendChild(d)
  }, at)
}
const unmark = (page: Page) => page.evaluate(() => document.getElementById('shot-cursor')?.remove())

/** 截整窗，旁边记下链接和浮窗的框（交付页圈出来用） */
async function shot(run: Running, name: string, link: Locator) {
  const { page } = run
  await page.waitForTimeout(900)
  const boxes = { link: await link.evaluate((el) => [...el.getClientRects()].map((r) => [r.left, r.top, r.width, r.height])), peek: await page.locator('.pk').first().boundingBox().catch(() => null) }
  writeFileSync(join(SHOTS!, `${TAG}-${name}.json`), JSON.stringify(boxes))
  await page.screenshot({ path: join(SHOTS!, `${TAG}-${name}.png`) })
}

test('交付截图：停在 AI 回答的链接上点一下 ⌘；点过回答里的图再按住 ⌘', async () => {
  test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
  test.setTimeout(150_000)
  const run = await launch(FILES, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: '0' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await quickOpen(page, '第3讲', '第3讲.pdf')
    await expect(page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    const { msg, link } = await ask(page)
    // 链接放到右栏当中（顶上那一截有渐隐，不放那里）
    await link.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(300)

    // 1. 停在链接上，点一下 ⌘（30 毫秒就松）
    const c = await boxCenter(link)
    await page.mouse.move(c.x, c.y, { steps: 3 })
    await page.waitForTimeout(200)
    await tapMeta(page)
    await cursorMark(page, c)
    await shot(run, '1-点一下', link)
    await unmark(page)
    await close(page)

    // 2. 点过回答里的图（焦点在图里），再停到链接上按住 ⌘
    const fig = msg.locator('iframe').first()
    await fig.contentFrame().locator('#b').click()
    await link.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(300)
    const c2 = await boxCenter(link)
    await page.mouse.move(c2.x, c2.y, { steps: 3 })
    await page.waitForTimeout(200)
    await page.keyboard.down('Meta')
    await cursorMark(page, c2)
    await shot(run, '2-焦点在图里', link)
    await page.keyboard.up('Meta')
  } finally {
    await run.close()
  }
})
