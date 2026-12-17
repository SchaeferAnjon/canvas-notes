/**
 * AI 回答里出图（task-5rk3i，设计页「AI 回答排版和出图」方向 A，用户「都按照推荐来」）：
 * 回答里的 ```html / ```svg 就地画成图（同库里网页那套沙箱小框），图里能拖滑块、拖点；头上那条四颗按钮（查看代码、拷贝、保存到库、在中间打开）和「⋯」；
 * 整张图拖进笔记（插在放手那一段后面）、拖上白板（成一张卡），先存成库里的 .html；插进文档时图在 AI 块里原来的位置；
 * AI 写进库的 .html 在改动卡下面也是同一个预览框；越界的网页想做的事都被拦住（含让自己这个小框跳走）；深色主题下小框不垫白底。
 * 一律无头（CN_E2E=1）、编的样本库、假 AI 照原样吐（CN_FAKE_SCRIPT）。
 */
import { expect, type Frame, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acts, editorText, launch, openAi, openNote, pane, rmRoot, type Running, waitSaved, sendButton } from './app'
import { FIG_ANSWER, FIG_HTML, SVG_ANSWER } from './fixtures/svm-answer'

const NOTE = '机器学习/SVM 复习.md'
const BODY = '# SVM 复习\n\n间隔、支持向量、软间隔、核函数。\n\n上课说「路宽是 2/‖w‖」。\n\n下次课前把软间隔的例子再做一遍。\n'
const BOARD = '机器学习/SVM 白板.md'
const BOARD_BODY = '---\ntype: board\n---\n# SVM 白板\n\n<!-- card id=a x=60 y=60 w=240 -->\n间隔：两条路沿之间的空白\n'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

/** 越界测试：一张图里的脚本去做七件不该做的事，每件的结果写进 window.__probe（测试从小框里读） */
const PROBE = (origin: string) =>
  [
    '<!doctype html><html><head><meta charset="utf-8"><title>越界测试</title></head><body><p id="t">越界测试</p><script>',
    'const r={};window.__probe=r;const done=(k,v)=>{r[k]=v};',
    `fetch('${origin}/fetch').then(()=>done('net','ok'),()=>done('net','blocked'));`,
    "fetch('cn-file://vault/机器学习/SVM 复习.md').then(x=>x.text()).then(()=>done('vault','ok'),()=>done('vault','blocked'));",
    `const im=new Image();im.onload=()=>done('img','ok');im.onerror=()=>done('img','blocked');im.src='${origin}/img.png';`,
    "try{done('parent',String(!!parent.document.body))}catch(e){done('parent','blocked')}",
    "try{localStorage.setItem('x','1');done('storage','ok')}catch(e){done('storage','blocked')}",
    "try{const w=window.open('about:blank');done('open',w?'ok':'blocked')}catch(e){done('open','blocked')}",
    `try{top.location.href='${origin}/top';setTimeout(()=>done('top','not-moved'),300)}catch(e){done('top','blocked')}`,
    `setTimeout(()=>{location.href='${origin}/self'},800);`,
    '</script></body></html>',
  ].join('')

/** 没写 <title> 的整页图：存进「AI 图」时照「保存到库」的起名，叫「AI 画的图」 */
const NO_TITLE = '<!doctype html><html><head><meta charset=utf-8></head><body><p id="n">一张没写名字的图</p></body></html>'

/**
 * 图里排公式（用户「按照推荐」：放行软件自带的 KaTeX）：照系统提示调用全局的 katex，拖滑块时再 render 一遍。
 * 另外照 AI 的老习惯写了引外面 KaTeX 的 <link>、<script src>（指着本机假服务器）：应该被拦、服务器收不到，公式照样靠软件自带的那份画出来
 */
const TEX = (origin: string) =>
  [
    '<!doctype html><html><head><meta charset=utf-8><title>路宽公式</title>',
    `<link rel="stylesheet" href="${origin}/katex.min.css"><script src="${origin}/katex.min.js"></script></head>`,
    '<body><div id="f" style="font-size:20px"></div><input id="w" type="range" min="1" max="9" value="3" style="width:240px">',
    "<script>const f=document.getElementById('f'),w=document.getElementById('w');",
    "const draw=()=>katex.render('\\\\text{路宽} = \\\\frac{2}{\\\\|w\\\\|} = \\\\frac{2}{'+w.value+'}',f);draw();w.addEventListener('input',draw)</script>",
    '</body></html>',
  ].join('')

function script(origin: string): string {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-5rk3i-')), 'script.json')
  const quiz = '<!doctype html><html><head><meta charset=utf-8><title>马路小测</title></head><body><p>马路小测：路宽是多少？</p></body></html>'
  writeFileSync(
    f,
    JSON.stringify([
      { say: '讲讲支持向量机', steps: [{ say: FIG_ANSWER }] },
      { say: '画个数轴', steps: [{ say: SVG_ANSWER }] },
      { say: '越界测试', steps: [{ say: '下图试一下：\n\n```html\n' + PROBE(origin) + '\n```\n' }] },
      { say: '做个小测验', steps: [{ bash: `printf '%s' '${quiz}' > '机器学习/马路小测.html'` }, { say: '做好了，在《马路小测》。' }] },
      { say: '没名字的图', steps: [{ say: '下图：\n\n```html\n' + NO_TITLE + '\n```\n' }] },
      { say: '排个公式', steps: [{ say: '下图把路宽写成公式：\n\n```html\n' + TEX(origin) + '\n```\n\n拖滑块看分母怎么变。' }] },
    ]),
  )
  return f
}

/** 回到首页：右栏换成首页那一段对话（没挂笔记） */
async function home(page: Page) {
  await page.locator('header.titlebar').getByRole('button', { name: '首页', exact: true }).click()
}

async function ask(page: Page, q: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  const n = await chat(page).getByTestId('ai-msg').count()
  await box.fill(q)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg')).toHaveCount(n + 1)
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
  return chat(page).getByTestId('ai-msg').last()
}

/** 回答里那张图的小框（Playwright 的 Frame，沙箱里的页面也能读） */
async function figFrame(page: Page, nth = -1): Promise<Frame> {
  const figs = chat(page).getByTestId('ai-fig-frame')
  const el = nth < 0 ? figs.last() : figs.nth(nth)
  await expect(el).toBeVisible()
  const h = await el.elementHandle()
  let fr: Frame | null = null
  await expect.poll(async () => !!(fr = await h!.contentFrame()) && (await fr.url()).startsWith('cn-file://'), { timeout: 10_000 }).toBe(true)
  await fr!.waitForLoadState()
  return fr!
}

let server: ReturnType<typeof createServer>
let origin = ''
const hits: string[] = []
test.beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? '')
    res.end('x')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => new Promise<void>((r) => server.close(() => r())))

/** 以前做的可视化：自己按系统深浅换色（@media prefers-color-scheme），浅色时整页白底 */
const LEGACY = '<!doctype html><html><head><meta charset=utf-8><title>旧图</title><style>:root{--bg:#ffffff;--fg:#222}@media (prefers-color-scheme: dark){:root{--bg:#1e2227;--fg:#e6e6e6}}body{margin:0;background:var(--bg);color:var(--fg)}</style></head><body><p>旧的可视化</p><div style="height:200px"></div></body></html>'

async function start(env: Record<string, string> = {}, prepare?: (v: string) => void): Promise<Running> {
  // 重开软件时（CN_VAULT 指着上一回的库）样本文件写进新建的那个空库，不碰上一回的
  const run = await launch({ [NOTE]: BODY, [BOARD]: BOARD_BODY, '机器学习/旧图.html': LEGACY, '机器学习/旧图笔记.md': '# 旧图笔记\n\n![可视化 · 旧图](旧图.html)\n' }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(origin), CN_FAKE_SAY_MS: '0', ...env }, prepare)
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(run.page, 'SVM 复习')
  await openAi(run.page)
  return run
}

test('图出在回答里、一出来就能拖：拖 C 的滑块路宽跟着变，拖红框那个点 ξ 跟着变；svg 也画成图', async () => {
  const run = await start()
  const { page } = run
  try {
    const msg = await ask(page, '讲讲支持向量机')
    const fig = msg.getByTestId('ai-fig')
    await expect(fig).toHaveCount(1)
    await expect(fig).toHaveAttribute('data-title', 'SVM 的马路')
    // 代码不当字露出来
    await expect(msg.locator('.md-code')).toHaveCount(0)
    await expect(msg).not.toContainText('<svg')
    // 小框：没有来源的沙箱，地址是内存里那一份（还没存）
    const el = fig.getByTestId('ai-fig-frame')
    await expect(el).toHaveAttribute('sandbox', 'allow-scripts')
    await expect(el).toHaveAttribute('src', /^cn-file:\/\/mem\/[0-9a-f]{16}\.html\?fit&theme=/)
    const fr = await figFrame(page)
    // 高跟着里面那一页（不是一开始的 200）
    await expect.poll(async () => (await el.boundingBox())!.height).toBeGreaterThan(220)
    expect((await el.boundingBox())!.height).toBeLessThanOrEqual(480)
    // 主题颜色送进去了：--cn-c1 有值、color-scheme 和软件一样
    const theme = await fr.evaluate(() => ({ c1: getComputedStyle(document.documentElement).getPropertyValue('--cn-c1').trim(), scheme: document.documentElement.style.colorScheme }))
    expect(theme.c1).toMatch(/^#|rgb/)
    expect(theme.scheme).toBe('light')

    // 真拖：C 的滑块往右拖，路宽变窄
    const tw = () => fr.locator('#tw').textContent()
    const before = await tw()
    const slider = fr.locator('#c')
    const sb = (await slider.boundingBox())!
    await page.mouse.move(sb.x + sb.width * 0.45, sb.y + sb.height / 2)
    await page.mouse.down()
    await page.mouse.move(sb.x + sb.width * 0.95, sb.y + sb.height / 2, { steps: 8 })
    await page.mouse.up()
    await expect.poll(tw).not.toBe(before)
    const cv = await fr.locator('#cv').textContent()
    expect(Number(cv!.replace(/[^\d.]/g, ''))).toBeGreaterThan(5)
    // 拖红框那个点：它的罚分（ξ）跟着变
    const pt = fr.locator('#drag')
    const pb = (await pt.boundingBox())!
    const xi = () => fr.locator('#xi text').allTextContents()
    const xi0 = (await xi()).join()
    await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2)
    await page.mouse.down()
    await page.mouse.move(pb.x - 60, pb.y + pb.height / 2, { steps: 6 })
    await page.mouse.up()
    await expect.poll(async () => (await xi()).join()).not.toBe(xi0)

    // svg 代码块也画成图（包成一页 HTML），没有「在中间打开」（只有整页 HTML 才有）
    const svgMsg = await ask(page, '画个数轴')
    const sfig = svgMsg.getByTestId('ai-fig')
    await expect(sfig).toHaveAttribute('data-lang', 'svg')
    await sfig.hover({ position: { x: 120, y: 12 } })
    await expect(sfig.getByRole('button', { name: '在中间打开' })).toHaveCount(0)
    const sfr = await figFrame(page)
    await expect(sfr.locator('svg')).toBeVisible()
    await expect(sfr.locator('text')).toHaveText('分界线')
  } finally {
    await run.close()
  }
})

test('预览框的四颗按钮：查看代码、拷贝、保存到库（存进库、提交）、在中间打开；⋯ 里插进文档写一行嵌入', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    const msg = await ask(page, '讲讲支持向量机')
    const fig = msg.getByTestId('ai-fig')
    await fig.hover({ position: { x: 120, y: 12 } })
    const bar = fig.locator('.fb')
    await expect(bar).toHaveCSS('opacity', '1')
    // 查看代码：框里换成代码，再点回到图
    await fig.getByRole('button', { name: '查看代码' }).click()
    await expect(fig.locator('.fig-code')).toContainText('<title>SVM 的马路')
    await expect(fig.getByTestId('ai-fig-frame')).toBeHidden()
    await fig.getByRole('button', { name: '预览' }).click()
    await expect(fig.getByTestId('ai-fig-frame')).toBeVisible()
    // 拷贝：剪贴板里是这段代码
    await fig.getByRole('button', { name: '拷贝' }).click()
    await expect(fig.getByRole('button', { name: '已拷贝' })).toBeVisible()
    // 读剪贴板要等：按钮变「已拷贝」时字还在从页面送到系统剪贴板的路上（Chromium 的 writeText 送出去就算完，系统剪贴板晚 1 到 7 毫秒才有，task-v48ke）
    await expect.poll(async () => (await run.app.evaluate(({ clipboard }) => clipboard.readText())).trim()).toBe(FIG_HTML)
    // 保存到库：挨着中间开着的那篇存成「SVM 的马路.html」，属性写进 <head>，提交
    await fig.getByRole('button', { name: '保存到库' }).click()
    const file = join(vault, '机器学习/SVM 的马路.html')
    await expect.poll(() => existsSync(file)).toBe(true)
    const html = readFileSync(file, 'utf8')
    expect(html).toContain('<meta name="类型" content="可视化">')
    expect(html).toContain('stroke-dasharray')
    await expect.poll(() => execFileSync('git', ['-C', vault, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim()).toBe('AI 的图：SVM 的马路')
    await expect(fig).toHaveAttribute('data-saved', '机器学习/SVM 的马路.html')
    // 在中间打开：中间开一个标签，里面是同一张图
    await fig.getByRole('button', { name: '在中间打开' }).click()
    const big = pane(page).getByTestId('html-frame')
    await expect(big).toBeVisible()
    const bfr = (await (await big.elementHandle())!.contentFrame())!
    await expect(bfr.locator('#s')).toBeVisible()
    await expect(page.getByTestId('tab-on')).toHaveText('SVM 的马路')

    // ⋯ › 插进文档：回到那篇，插一行嵌入（已经存过的那份，不再另存）
    await openNote(page, 'SVM 复习')
    await fig.hover({ position: { x: 120, y: 12 } })
    await fig.getByRole('button', { name: '更多' }).click()
    await page.getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: '插进文档' }).click()
    await expect.poll(() => editorText(page)).toContain('![可视化 · SVM 的马路](SVM%20的马路.html)')
    await expect(pane(page).locator('.cm-viz')).toHaveCount(1)
    expect(existsSync(join(vault, '机器学习/SVM 的马路 2.html'))).toBe(false)
    // ⋯ 里另外三样在
    await fig.hover({ position: { x: 120, y: 12 } })
    await fig.getByRole('button', { name: '更多' }).click()
    const menu = page.getByRole('menu', { name: '更多' })
    await expect(menu.getByRole('menuitem')).toHaveText(['插进文档', '添加到白板', '拷贝为图片', '存储为…'])
    // 中间开着的是文档，不是白板：「添加到白板」灰着
    await expect(menu.getByRole('menuitem', { name: '添加到白板' })).toHaveAttribute('aria-disabled', 'true')
    // 拷贝为图片：剪贴板里是一张图
    await menu.getByRole('menuitem', { name: '拷贝为图片' }).click()
    await expect.poll(() => run.app.evaluate(async ({ clipboard }) => (await clipboard.read()).flatMap((i) => i.types).includes('image/png'))).toBe(true)
  } finally {
    await run.close()
  }
})

test('插进文档：图存成库里的 .html，在 AI 块里原来的位置写一行嵌入，笔记里画成能拖的图；打开再保存文件一个字节不变', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    const msg = await ask(page, '讲讲支持向量机')
    await msg.hover()
    await msg.getByRole('button', { name: '插进文档' }).click()
    await expect.poll(() => editorText(page)).toContain('> ![可视化 · SVM 的马路](SVM%20的马路.html)')
    const text = await editorText(page)
    // 在原来的位置：「下图画的是这条马路」之后、「拖 C 的滑块」之前；代码不进笔记
    const at = text.indexOf('![可视化')
    expect(text.lastIndexOf('下图画的是这条马路', at)).toBeGreaterThan(0)
    expect(text.indexOf('拖 C 的滑块', at)).toBeGreaterThan(at)
    expect(text).not.toContain('```html')
    expect(existsSync(join(vault, '机器学习/SVM 的马路.html'))).toBe(true)
    // AI 块里画成能拖的图（同块外的可视化），图里照样能拖
    const viz = pane(page).locator('.cm-viz')
    await expect(viz).toHaveCount(1)
    await expect(viz.locator('.vz-t')).toHaveText('可视化 · SVM 的马路')
    const fr = (await (await viz.locator('iframe').elementHandle())!.contentFrame())!
    await expect(fr.locator('#c')).toBeVisible()
    await waitSaved(page)

    // 打开再保存：关掉再开、点进去打一个字再删掉，文件一个字节不变
    const saved = readFileSync(join(vault, NOTE))
    await openNote(page, 'SVM 复习')
    await pane(page).locator('.cm-content').click({ position: { x: 30, y: 10 } })
    await page.keyboard.press('End')
    await page.keyboard.type('x')
    await page.keyboard.press('Backspace')
    await waitSaved(page)
    expect(readFileSync(join(vault, NOTE)).equals(saved)).toBe(true)
  } finally {
    await run.close()
  }
})

test('开着「记笔记」：答完记进那篇，图同样存成 .html、在回答原来的位置写一行嵌入', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    await chat(page).getByRole('switch', { name: '记笔记' }).click()
    await expect(chat(page).getByRole('switch', { name: '记笔记' })).toBeChecked()
    await ask(page, '讲讲支持向量机')
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8'), { timeout: 15_000 }).toContain('![可视化 · SVM 的马路](SVM%20的马路.html)')
    const text = readFileSync(join(vault, NOTE), 'utf8')
    expect(text).not.toContain('```html')
    const at = text.indexOf('![可视化 · SVM 的马路]')
    expect(text.lastIndexOf('下图画的是这条马路', at)).toBeGreaterThan(0)
    expect(text.indexOf('拖 C 的滑块', at)).toBeGreaterThan(at)
    expect(existsSync(join(vault, '机器学习/SVM 的马路.html'))).toBe(true)
  } finally {
    await run.close()
  }
})

test('整张图拖进笔记（插在放手那一段后面）、拖上白板（成一张卡，卡里照样能拖），都先存成库里的 .html', async () => {
  const run = await start()
  const { page, vault } = run
  try {
    const msg = await ask(page, '讲讲支持向量机')
    const fig = msg.getByTestId('ai-fig')
    await fig.hover({ position: { x: 120, y: 12 } })
    // 拖进笔记：放在「上课说…」那一段上
    const target = pane(page).locator('.cm-line', { hasText: '上课说' })
    await fig.locator('.grip').dragTo(target)
    await expect.poll(() => editorText(page)).toContain('上课说「路宽是 2/‖w‖」。\n\n![可视化 · SVM 的马路](SVM%20的马路.html)\n\n下次课前')
    await expect(pane(page).locator('.cm-viz')).toHaveCount(1)
    await expect(page.getByText('已插入「SVM 的马路」')).toBeVisible()
    expect(existsSync(join(vault, '机器学习/SVM 的马路.html'))).toBe(true)

    // 拖上白板：成一张可视化卡
    await openNote(page, 'SVM 白板')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board).toBeVisible()
    await fig.hover({ position: { x: 120, y: 12 } })
    await fig.locator('.grip').dragTo(board, { targetPosition: { x: 500, y: 300 } })
    const card = board.locator('.db-vz')
    await expect(card).toHaveCount(1)
    await expect(card.locator('.vz-t')).toHaveText('SVM 的马路')
    await expect.poll(() => readFileSync(join(vault, BOARD), 'utf8')).toContain('![可视化 · SVM 的马路](SVM%20的马路.html)')
    const fr = (await (await card.locator('iframe').elementHandle())!.contentFrame())!
    await expect(fr.locator('#c')).toBeVisible()
  } finally {
    await run.close()
  }
})

test('AI 写进库里的 .html：改动卡下面放同一个预览框；在中间打开开的是库里那份', async () => {
  const run = await start()
  const { page } = run
  try {
    const msg = await ask(page, '做个小测验')
    await expect(msg.getByTestId('ai-change')).toContainText('马路小测.html')
    const fig = msg.getByTestId('ai-fig')
    await expect(fig).toHaveAttribute('data-title', '马路小测')
    await expect(fig.getByTestId('ai-fig-frame')).toHaveAttribute('src', /^cn-file:\/\/vault\/.*%E9%A9%AC%E8%B7%AF%E5%B0%8F%E6%B5%8B\.html\?fit&theme=/)
    const fr = await figFrame(page)
    await expect(fr.locator('p')).toHaveText('马路小测：路宽是多少？')
    await fig.hover({ position: { x: 120, y: 12 } })
    // 已经在库里：没有「保存到库」
    await expect(fig.getByRole('button', { name: '保存到库' })).toHaveCount(0)
    await fig.getByRole('button', { name: '在中间打开' }).click()
    await expect(page.getByTestId('tab-on')).toHaveText('马路小测')
  } finally {
    await run.close()
  }
})

test('首页的对话（没挂笔记）里还没存的图点「在中间打开」：存进库里的「AI 图」（task-009pm：挂着笔记的存在那篇旁边，见 009pm-fig-place）、中间开的就是那个文件；再点不多存一份，重开软件还在、同一张图也不再多存', async () => {
  let run = await start()
  const { vault, userData } = run
  const dir = join(vault, 'AI 图')
  const files = () => (existsSync(dir) ? readdirSync(dir).sort() : [])
  const commits = () => Number(execFileSync('git', ['-C', vault, 'rev-list', '--count', 'HEAD'], { encoding: 'utf8' }).trim())
  try {
    let page = run.page
    await home(page)
    const msg = await ask(page, '讲讲支持向量机')
    const fig = msg.getByTestId('ai-fig')
    expect(files()).toEqual([])
    await fig.hover({ position: { x: 120, y: 12 } })
    await fig.getByRole('button', { name: '在中间打开' }).click()
    // 存进「AI 图」，名字是图的 <title>，提交；中间开的是库里这个文件（地址是 cn-file://vault/AI 图/…）
    await expect.poll(files).toEqual(['SVM 的马路.html'])
    await expect(page.getByTestId('tab-on')).toHaveText('SVM 的马路')
    const big = pane(page).getByTestId('html-frame')
    await expect(big).toHaveAttribute('src', /^cn-file:\/\/vault\/AI%20%E5%9B%BE\/SVM%20%E7%9A%84%E9%A9%AC%E8%B7%AF\.html\?/)
    const bfr = (await (await big.elementHandle())!.contentFrame())!
    await expect(bfr.locator('#c')).toBeVisible()
    const html = readFileSync(join(dir, 'SVM 的马路.html'), 'utf8')
    expect(html).toContain('<meta name="类型" content="可视化">')
    expect(html).toContain('stroke-dasharray')
    await expect.poll(() => execFileSync('git', ['-C', vault, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim()).toBe('AI 的图：SVM 的马路')
    await expect(page.getByText('已保存到「AI 图/SVM 的马路.html」')).toBeVisible()
    // 这张图已经在库里：「保存到库」打勾、灰着
    await expect(fig).toHaveAttribute('data-saved', 'AI 图/SVM 的马路.html')
    await fig.hover({ position: { x: 120, y: 12 } })
    await expect(fig.getByRole('button', { name: '保存到库' })).toHaveAttribute('aria-disabled', 'true')
    const n = commits()
    // 回到首页再点一次：还是那一个文件，不多存、不多提交
    await home(page)
    await fig.hover({ position: { x: 120, y: 12 } })
    await fig.getByRole('button', { name: '在中间打开' }).click()
    await expect(page.getByTestId('tab-on')).toHaveText('SVM 的马路')
    expect(files()).toEqual(['SVM 的马路.html'])
    expect(commits()).toBe(n)

    // 没写 <title> 的图：照「保存到库」的起名，叫「AI 画的图」
    const msg2 = await ask(page, '没名字的图')
    const fig2 = msg2.getByTestId('ai-fig')
    await fig2.hover({ position: { x: 120, y: 12 } })
    await fig2.getByRole('button', { name: '在中间打开' }).click()
    await expect.poll(files).toEqual(['AI 画的图.html', 'SVM 的马路.html'])
    await expect(page.getByTestId('tab-on')).toHaveText('AI 画的图')

    // 退出软件再开：中间那个标签还在、开的是库里那个文件，图照样画得出来
    await run.close({ keep: true })
    run = await start({ CN_VAULT: vault, CN_USER_DATA: userData })
    page = run.page
    const tab = page.locator('[role="tab"][data-path="AI 图/SVM 的马路.html"]')
    await expect(tab).toHaveCount(1)
    await tab.click()
    await expect(page.getByTestId('tab-on')).toHaveText('SVM 的马路')
    const big2 = pane(page).getByTestId('html-frame')
    const bfr2 = (await (await big2.elementHandle())!.contentFrame())!
    await expect(bfr2.locator('#c')).toBeVisible()
    // 重开以后同一张图再点「在中间打开」：认出「AI 图」里已经有，不再存第二份
    const n2 = commits()
    await home(page)
    const again = (await ask(page, '讲讲支持向量机')).getByTestId('ai-fig')
    await again.hover({ position: { x: 120, y: 12 } })
    await again.getByRole('button', { name: '在中间打开' }).click()
    await expect(page.getByTestId('tab-on')).toHaveText('SVM 的马路')
    await expect(again).toHaveAttribute('data-saved', 'AI 图/SVM 的马路.html')
    expect(files()).toEqual(['AI 画的图.html', 'SVM 的马路.html'])
    expect(commits()).toBe(n2)
  } finally {
    await run.close()
    rmRoot(join(vault, '..'))
  }
})

test('图里排公式：调用软件自带的 KaTeX 画出分式和 KaTeX 的字体，拖滑块公式跟着变；引外面 KaTeX 的地址被拦，没有发出任何联网请求', async () => {
  const run = await start()
  const { page } = run
  try {
    const before = hits.length
    const msg = await ask(page, '排个公式')
    const fig = msg.getByTestId('ai-fig')
    await expect(fig).toHaveAttribute('data-title', '路宽公式')
    const fr = await figFrame(page)
    // 公式画出来了：KaTeX 的分式、汉字在 \text{} 里，有宽有高
    const tex = fr.locator('#f .katex')
    await expect(tex).toBeVisible()
    await expect(tex.locator('.mfrac')).toHaveCount(2)
    expect((await tex.boundingBox())!.width).toBeGreaterThan(80)
    await expect(fr.locator('#f .katex-mathml')).toContainText('2')
    // 用的是 KaTeX 自己的字体（软件写进页面的那份），载好了
    const fonts = await fr.evaluate(async () => {
      await document.fonts.ready
      const cjk = document.querySelector('#f .cjk_fallback')
      return { loaded: [...document.fonts].filter((x) => x.family.replace(/"/g, '').startsWith('KaTeX') && x.status === 'loaded').map((x) => x.family.replace(/"/g, '')), main: document.fonts.check('20px KaTeX_Main'), math: getComputedStyle(document.querySelector('#f .mathnormal')!).fontFamily, cjk: cjk ? getComputedStyle(cjk).fontFamily : '' }
    })
    // \text{路宽} 里的汉字用无衬线的苹方，不落到宋体
    expect(fonts.cjk).toContain('PingFang SC')
    expect(fonts.loaded).toEqual(expect.arrayContaining(['KaTeX_Main', 'KaTeX_Math']))
    expect(fonts.main).toBe(true)
    expect(fonts.math).toContain('KaTeX_Math')
    // 拖滑块：分母跟着变
    const ann = () => fr.locator('#f annotation').textContent()
    expect(await ann()).toContain('\\frac{2}{3}')
    const sl = (await fr.locator('#w').boundingBox())!
    await page.mouse.move(sl.x + sl.width * 0.3, sl.y + sl.height / 2)
    await page.mouse.down()
    await page.mouse.move(sl.x + sl.width - 2, sl.y + sl.height / 2, { steps: 6 })
    await page.mouse.up()
    await expect.poll(ann).toContain('\\frac{2}{9}')
    // 一个请求都没发出去：本机假服务器什么都没收到；页面记下的只有那两个被拦的地址，一个都没拿到回应
    const res = await fr.evaluate(() => (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((e) => ({ name: e.name, status: e.responseStatus, size: e.transferSize })))
    expect(res.map((r) => r.name).sort()).toEqual([`${origin}/katex.min.css`, `${origin}/katex.min.js`])
    expect(res.every((r) => r.status === 0 && r.size === 0)).toBe(true)
    expect(hits.slice(before)).toEqual([])
    // 小框的规则没变：照旧只许页面自己写的脚本和样式
    const csp = await run.app.evaluate(async ({ net }, u) => (await net.fetch(u)).headers.get('content-security-policy'), await fr.url())
    expect(csp).toBe("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:")
  } finally {
    await run.close()
  }
})

test('越界的网页做不成：连网、读库里的笔记、加载外面的图、碰外面的页面、本机存储、开新窗口、让整个软件跳走、让自己这个小框跳走，全被拦下', async () => {
  const run = await start()
  const { page } = run
  try {
    hits.length = 0
    await ask(page, '越界测试')
    const fr = await figFrame(page)
    await expect.poll(() => fr.evaluate(() => Object.keys((window as unknown as { __probe: object }).__probe).length), { timeout: 10_000 }).toBeGreaterThanOrEqual(7)
    const r = await fr.evaluate(() => (window as unknown as { __probe: Record<string, string> }).__probe)
    expect(r).toMatchObject({ net: 'blocked', vault: 'blocked', img: 'blocked', parent: 'blocked', storage: 'blocked', open: 'blocked' })
    expect(r.top === 'blocked' || r.top === 'not-moved').toBe(true)
    // 0.8 秒后它想让自己这个小框跳走：拦下，框里还是这一页
    await page.waitForTimeout(1500)
    expect(fr.url()).toMatch(/^cn-file:\/\/mem\//)
    await expect(fr.locator('#t')).toHaveText('越界测试')
    // 软件本身没被带走
    expect(page.url()).not.toContain('127.0.0.1')
    // 假服务器一次请求也没收到
    expect(hits).toEqual([])
  } finally {
    await run.close()
  }
})

test('深色主题下小框不垫白底：回答里的图、笔记里嵌的可视化都透出软件的底色，颜色跟着换', async () => {
  const run = await start({}, (v) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'pine', frame: 'b' } }))
  })
  const { page } = run
  try {
    const msg = await ask(page, '讲讲支持向量机')
    const fr = await figFrame(page)
    expect(await fr.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark')
    const text = await fr.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--cn-text').trim())
    // 松林的正文色是浅的
    const light = (c: string) => {
      const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(c)
      return m ? (parseInt(m[1]!, 16) + parseInt(m[2]!, 16) + parseInt(m[3]!, 16)) / 3 > 150 : false
    }
    expect(light(text)).toBe(true)
    // 小框里那一块：截出来是深色（不是一大块白）
    const avg = async (x: number, y: number) =>
      run.app.evaluate(async ({ BrowserWindow }, p) => {
        const img = await BrowserWindow.getAllWindows()[0]!.webContents.capturePage({ x: p.x, y: p.y, width: 4, height: 4 })
        const b = img.toBitmap()
        return (b[0]! + b[1]! + b[2]!) / 3
      }, { x, y })
    const el = msg.getByTestId('ai-fig-frame')
    const b = (await el.boundingBox())!
    // 图的左上角留白处（还没画东西的地方）
    const inside = await avg(Math.round(b.x + 3), Math.round(b.y + 3))
    expect(inside).toBeLessThan(120)

    // 笔记里嵌的可视化（插进文档）：同样不垫白底
    await msg.hover()
    await msg.getByRole('button', { name: '插进文档' }).click()
    const viz = pane(page).locator('.cm-viz iframe')
    await expect(viz).toBeVisible()
    const vb = (await viz.boundingBox())!
    await page.waitForTimeout(500)
    expect(await avg(Math.round(vb.x + 3), Math.round(vb.y + 3))).toBeLessThan(120)
    const vfr = (await (await viz.elementHandle())!.contentFrame())!
    expect(await vfr.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark')

    // 以前做的可视化（按系统深浅换色、系统是浅色）：照软件的深色画，不再一大块白底
    await openNote(page, '旧图笔记')
    const old = pane(page).locator('.cm-viz iframe')
    await expect(old).toBeVisible()
    const ofr = (await (await old.elementHandle())!.contentFrame())!
    await expect.poll(() => ofr.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(30, 34, 39)')
    const ob = (await old.boundingBox())!
    expect(await avg(Math.round(ob.x + 20), Math.round(ob.y + 60))).toBeLessThan(120)
  } finally {
    await run.close()
  }
})
