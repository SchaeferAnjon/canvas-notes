/**
 * 交付对照图（task-7g4l8「划词翻译别进 AI 对话」）：编的 PDF、编的英文网页、编的库，PDF、网页、文档上选一段点「翻译」。
 * 只在截交付图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深湖（不给是天青），CN_SHOT_STAGE=before|after（文件名前缀）。平时跳过。
 * before 是修以前的软件（点「翻译 + 讲一讲」，译文进右栏 AI 对话成了一轮）；after 是译文小卡、卡上「问 AI」以后右栏多的那一轮。
 * 每张图上要标的框（CSS 像素，相对那张图的左上角）写进 boxes-<stage>-<tone>.json，交付页照着画框。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, pane, rail, type Running, tabOn, webAboveAi, widenRight } from './app'
import { lecturePdf } from './fixtures/pdf'
import { armMenus, pickMenu } from './menu'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
const STAGE = process.env.CN_SHOT_STAGE ?? 'after'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')

const tone = DARK ? 'dark' : 'light'
const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
}
type Rect = { x: number; y: number; width: number; height: number }

async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(700)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${STAGE}-${name}-${tone}.png`), Buffer.from(b64, 'base64'))
}
async function mark(name: string, what: Locator | Rect) {
  const b = 'x' in what ? what : (await what.first().boundingBox())!
  const f = join(DIR!, `boxes-${STAGE}-${tone}.json`)
  const all = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
  all[name] = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
  writeFileSync(f, JSON.stringify(all, null, 1))
}

// 编的论文段落（照用户截图里那种写法自己写的，不是哪篇真论文）和写好的译文
const LINES = [
  'The features described above are passed to the classification stage. We',
  'compare four common learning methods on the benchmark: decision tree (DT),',
  'random forest (RF), linear discriminant analysis (LDA) and k-nearest',
  'neighbours (kNN). The whole pipeline is written in Python and relies on',
  'the scikit-learn versions of these classifiers. Each forest uses 100 trees.',
]
const TR = '上面描述的特征会送进分类这一步。我们在基准上比较四种常见的学习方法：决策树（DT）、随机森林（RF）、线性判别分析（LDA）和 k 近邻（kNN）。整条流程用 Python 写成，分类器都用 scikit-learn 里现成的版本。每个随机森林用 100 棵树。'
const WEB_P = 'Cross-validation splits the data into several folds. Each fold is held out once while the model is trained on the rest, and the scores are averaged at the end.'
const WEB_TR = '交叉验证把数据分成几折。每一折轮流留出来做测试，其余几折用来训练模型，最后把几次的分数取平均。'
const DOC_P = 'A confusion matrix shows, for every true class, how many samples were predicted as each class.'
const DOC_TR = '混淆矩阵按每个真实类别列出：有多少样本被预测成了各个类别。'

const PDF = '论文/分类实验.pdf'
const PDF_BYTES = lecturePdf([
  { title: '4.2 Classification', lines: LINES },
  { title: '4.3 Evaluation', lines: ['We report accuracy and the F1 score for every class.', 'Scores are averaged over all folds.'] },
])
const NOTE = '论文/交叉验证 笔记.md'

function fakeMap(): string {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-7g4l8-map-')), 'map.json')
  writeFileSync(f, JSON.stringify({ 'The features described above': TR, 'Cross-validation splits': WEB_TR, 'A confusion matrix': DOC_TR }))
  return f
}

let server: Server
let base = ''
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><html lang="en"><title>Cross-validation</title><body style="font:17px/1.6 Georgia,serif;padding:24px 28px;max-width:640px;background:#fff;color:#1b1b1b">
      <h1 style="font-size:26px">3.1 Cross-validation</h1><p id="p1">${WEB_P}</p>
      <p id="p2">A common choice is five folds. With very small data sets, leave-one-out keeps one sample aside at a time.</p>
      <p id="p3">The folds should keep the class balance of the whole data set; this is called stratified splitting.</p></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const pdfPage = (page: Page, n: number) => page.locator('.pdfpane:not([hidden])').locator(`.pdfpage[data-page="${n}"]`)
const cap = (page: Page) => page.getByRole('toolbar', { name: '框好的这块' })
const card = (page: Page) => page.getByRole('dialog', { name: '译文' })
const trBtn = STAGE === 'before' ? '翻译 + 讲一讲' : '翻译'

async function start(files: Record<string, string | Uint8Array>) {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '200', CN_TR_FAKE_MAP: fakeMap(), CN_FAKE_NOTE_MS: '50' }, look)
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
  await expect.poll(() => run.page.evaluate(() => innerHeight)).toBe(887)
  return run
}

test('PDF：选一段点「翻译」', async () => {
  test.setTimeout(120_000)
  const run = await start({ [PDF]: PDF_BYTES })
  const { page } = run
  try {
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('分类实验')
    await page.locator('.pal-row', { hasText: '分类实验.pdf' }).first().click()
    await expect(tabOn(page)).toHaveText('分类实验.pdf')
    await expect(pdfPage(page, 1).locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await openAi(page)
    await expect(reading(page).getByTestId('reading-sees')).toContainText(STAGE === 'before' ? '读过全文2页' : '全文 · 2 页')
    // 选第 1 页那一段（第一行开头拖到第五行末尾）
    const spans = pdfPage(page, 1).locator('.textLayer span')
    const a = (await spans.filter({ hasText: 'The features' }).first().boundingBox())!
    const b = (await spans.filter({ hasText: 'Each forest' }).first().boundingBox())!
    await page.mouse.move(a.x + 1, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 10 })
    await page.mouse.up()
    await expect(cap(page)).toBeVisible()
    await cap(page).getByRole('button', { name: trBtn, exact: true }).click()
    const ai = (await reading(page).boundingBox())!
    if (STAGE === 'before') {
      await expect(reading(page).getByTestId('reading-msg')).toHaveCount(1)
      await expect(reading(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
      await shot(run, 'pdf')
      await mark('pdf-chat', reading(page).getByTestId('reading-msg').first())
      await mark('pdf-sel', { x: a.x - 4, y: a.y - 4, width: b.x + b.width - a.x + 8, height: b.y + b.height - a.y + 8 })
      return
    }
    await expect(card(page).locator('[data-tr]')).toHaveText(TR, { timeout: 20_000 })
    await page.mouse.move(700, 860)
    await shot(run, 'pdf')
    await mark('pdf-card', card(page))
    await mark('pdf-chat', { x: ai.x, y: ai.y + 120, width: ai.width, height: Math.min(300, ai.height - 200) })
    await mark('pdf-acts', card(page).locator('.trc-hd button'))
    await mark('pdf-ask', card(page).getByRole('button', { name: '问 AI' }))
    // 卡上点「问 AI」：右栏多一轮，问的里面带原文和译文
    await card(page).getByRole('button', { name: '问 AI' }).click()
    await expect(reading(page).getByTestId('reading-msg')).toHaveCount(1)
    await expect(reading(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
    await shot(run, 'pdf-ask')
    await mark('ask-msg', reading(page).locator('.um-wrap').first())
  } finally {
    await run.close()
  }
})

test('网页：选一段点小条上的「翻译」', async () => {
  test.setTimeout(120_000)
  const run = await start({ [NOTE]: `---\nread-along: ${base}/\n---\n# 交叉验证 笔记\n\n## 3.1 交叉验证\n\n先记下折数怎么选。\n` })
  const { page } = run
  const web = page.getByRole('complementary', { name: '网页' })
  const guest = <T,>(code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
  try {
    await openNote(page, '交叉验证 笔记')
    await widenRight(page, 160)
    if (!(await web.isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
    const addr = web.getByRole('textbox', { name: '网址' })
    await addr.click()
    await addr.fill(`${base}/cv`)
    await addr.press('Enter')
    await expect.poll(() => guest('document.readyState')).toBe('complete')
    const w = (await web.locator('webview.on').boundingBox())!
    const pts = await guest<number[]>(`(() => { const t = document.getElementById('p1').firstChild; const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, t.data.length); const rs = r.getClientRects(), f = rs[0], l = rs[rs.length - 1]; return [f.left + 1, f.top + f.height / 2, l.right - 1, l.top + l.height / 2] })()`)
    await page.mouse.move(w.x + pts[0]!, w.y + pts[1]!)
    await page.mouse.down()
    await page.mouse.move(w.x + pts[2]!, w.y + pts[3]!, { steps: 8 })
    await page.mouse.up()
    await expect.poll(() => guest(`document.getElementById('cn-clip-host')?.style.display`)).toBe('block')
    const btn = await guest<Rect>(`(() => { const b = [...document.getElementById('cn-clip-host').shadowRoot.querySelectorAll('.bar > button')].find((b) => b.getAttribute('aria-label') === ${JSON.stringify(trBtn)}); const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
    await page.mouse.click(w.x + btn.x + btn.width / 2, w.y + btn.y + btn.height / 2)
    if (STAGE === 'before') {
      await expect(reading(page).getByTestId('reading-msg')).toHaveCount(1, { timeout: 20_000 })
      await expect(reading(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
      await shot(run, 'web')
      await mark('web-chat', reading(page).getByTestId('reading-msg').first())
      return
    }
    await expect.poll(() => guest(`document.getElementById('cn-tr-card')?.shadowRoot?.querySelector('[data-tr]')?.textContent ?? ''`), { timeout: 20_000 }).toBe(WEB_TR)
    await page.mouse.move(700, 860)
    await shot(run, 'web')
    const c = await guest<Rect>(`(() => { const r = document.getElementById('cn-tr-card').shadowRoot.querySelector('.trc').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
    await mark('web-card', { x: w.x + c.x, y: w.y + c.y, width: c.width, height: c.height })
  } finally {
    await run.close()
  }
})

test('网页：按住 ⌘ 框一块点工具栏上的「翻译」', async () => {
  test.setTimeout(120_000)
  test.skip(STAGE === 'before', '修前那条黑条画在网页里，开发版已换成界面画的工具栏（task-4y6p0），只截修后')
  const run = await start({ [NOTE]: `---\nread-along: ${base}/\n---\n# 交叉验证 笔记\n\n## 3.1 交叉验证\n\n先记下折数怎么选。\n` })
  const { page } = run
  const web = page.getByRole('complementary', { name: '网页' })
  const guest = <T,>(code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
  const bar = page.getByTestId('web-box-bar')
  const box = async () => {
    const w = (await web.locator('webview.on').boundingBox())!
    const r = await guest<Rect>(`(() => { const r = document.getElementById('p1').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
    await page.keyboard.down('Meta')
    await page.mouse.move(w.x + r.x - 4, w.y + r.y - 4)
    await page.mouse.down()
    await page.mouse.move(w.x + r.x + r.width / 2, w.y + r.y + r.height / 2, { steps: 5 })
    await page.mouse.move(w.x + r.x + r.width + 4, w.y + r.y + r.height + 4, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.up('Meta')
    await expect(bar).toHaveCount(1)
  }
  try {
    await openNote(page, '交叉验证 笔记')
    await widenRight(page, 160)
    if (!(await web.isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
    const addr = web.getByRole('textbox', { name: '网址' })
    await addr.click()
    await addr.fill(`${base}/cv`)
    await addr.press('Enter')
    await expect.poll(() => guest('document.readyState')).toBe('complete')
    await box()
    await expect(reading(page)).toBeVisible()
    await webAboveAi(page)
    await page.keyboard.press('Escape')
    await box()
    await expect(bar).toBeVisible()
    await bar.locator('button[data-k="translate"]').click()
    await expect.poll(() => guest(`document.getElementById('cn-tr-card')?.shadowRoot?.querySelector('[data-tr]')?.textContent ?? ''`), { timeout: 20_000 }).toBe(WEB_TR)
    await page.mouse.move(700, 860)
    await shot(run, 'webbox')
    const w = (await web.locator('webview.on').boundingBox())!
    const c = await guest<Rect>(`(() => { const r = document.getElementById('cn-tr-card').shadowRoot.querySelector('.trc').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
    await mark('webbox-card', { x: w.x + c.x, y: w.y + c.y, width: c.width, height: c.height })
    await mark('webbox-ai', reading(page))
  } finally {
    await run.close()
  }
})

test('文档：选一段右键「翻译这段」', async () => {
  test.setTimeout(90_000)
  test.skip(STAGE === 'before', '文档右键翻译修前就是一张小卡，只截修后')
  const run = await start({ '收件箱/模型评估.md': `# 模型评估\n\n${DOC_P}\n\n下面接着记每一类的召回率。\n` })
  const { page } = run
  try {
    await openNote(page, '模型评估')
    await page.keyboard.press('Meta+j')
    const line = pane(page).locator('.cm-line', { hasText: 'confusion matrix' })
    await line.click({ clickCount: 3 })
    await armMenus(run)
    await line.click({ button: 'right' })
    await pickMenu(run, '翻译这段')
    await expect(card(page).locator('[data-tr]')).toHaveText(DOC_TR, { timeout: 20_000 })
    await page.mouse.move(700, 860)
    await shot(run, 'doc')
    await mark('doc-card', card(page))
  } finally {
    await run.close()
  }
})
