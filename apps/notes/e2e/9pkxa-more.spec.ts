// 讲解的写法、出图再接两处，加「做个可视化」收起（task-9pkxa 第二批，2026-12-12 用户定三件）：像用户一样点一遍。
// 1. 回答里已经就地画出图时，这一条回答下面不再出「做个可视化」；没图的照旧出（renderer/answer-row.tsx 一处判断，读 PDF、AI 对话都走它）；
// 2. 视频框一块问：系统提示带讲解的写法、出图（main/video/index.ts 的 askSystem），个性化里关掉哪段就收不到哪段；
// 3. 视频问框里回答的图就地画出来，记进笔记时存成库里的 .html、写一行嵌入（同 AI 对话、读 PDF）。
// 一律无头（CN_E2E=1）、编的样本库、假视频站、临时设置目录、假 AI（CN_AI_FAKE=1）；假 AI 每一问收到的系统提示记在 CN_FAKE_TURN_LOG，
// 照原样吐的回答写在 CN_FAKE_SCRIPT。交付图：CN_SHOTS=<目录> npx playwright test e2e/9pkxa-more.spec.ts
import { expect, type Locator, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, pane, rail, type Running, tabOn, sendButton } from './app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'
import { LECTURE } from './fixtures/pdf'

test.setTimeout(240_000)

let video: { server: Server; base: string }
test.beforeAll(async () => {
  video = await startFakeVideoSite()
})
test.afterAll(() => video.server.close())

const PDF = '课程/线代/第3讲.pdf'
const VNOTE = '看视频的笔记.md'
const files = {
  '随手记.md': '# 随手记\n\n一段字。\n',
  '课程/线代/线性映射.md': '# 线性映射\n\n旋转是线性映射。\n',
  [VNOTE]: '# 看视频的笔记\n\n我先写的一句。\n',
  [PDF]: LECTURE,
}

/** 旋转把两个基向量转到哪：只用 --cn-* 颜色、字 12、中文图名（同 9pkxa-pdf-prompts） */
const ROT_SVG = [
  '<svg viewBox="0 0 320 190" xmlns="http://www.w3.org/2000/svg" font-size="12">',
  '  <title>旋转把基向量转到哪</title>',
  '  <line x1="20" y1="150" x2="300" y2="150" style="stroke:var(--cn-line)"/>',
  '  <line x1="110" y1="20" x2="110" y2="180" style="stroke:var(--cn-line)"/>',
  '  <line x1="110" y1="150" x2="210" y2="150" style="stroke:var(--cn-text-2);stroke-width:2"/>',
  '  <line x1="110" y1="150" x2="110" y2="50" style="stroke:var(--cn-text-2);stroke-width:2"/>',
  '  <line x1="110" y1="150" x2="196.6" y2="100" style="stroke:var(--cn-c1);stroke-width:2.5"/>',
  '  <line x1="110" y1="150" x2="23.4" y2="100" style="stroke:var(--cn-c2);stroke-width:2.5"/>',
  '  <circle cx="196.6" cy="100" r="4" style="fill:var(--cn-c1)"/><circle cx="23.4" cy="100" r="4" style="fill:var(--cn-c2)"/>',
  '  <text x="214" y="154" style="fill:var(--cn-text-2)">e1</text>',
  '  <text x="116" y="48" style="fill:var(--cn-text-2)">e2</text>',
  '  <text x="204" y="98" style="fill:var(--cn-c1)">R 的第 1 列</text>',
  '  <text x="20" y="90" style="fill:var(--cn-c2)">R 的第 2 列</text>',
  '</svg>',
].join('\n')

const FIG_ANSWER = ['**第一步：看两个基向量去了哪**', '', '下图画的是逆时针转 θ 角时，e1、e2 各自转到的位置：', '', '```svg', ROT_SVG, '```', '', '**R 的第 1 列就是转过去的 e1，第 2 列就是转过去的 e2**。'].join('\n')
const PLAIN_ANSWER = ['**第一步：看两个基向量去了哪**', '', '逆时针转 θ 角，e1 落到 (cos θ, sin θ)，e2 落到 (−sin θ, cos θ)。', '', '**这两个落点就是 R 的两列**。'].join('\n')
const VIZ = '〔可以做个可视化〕'
const VIZ_PAGE = '<!doctype html><html><head><title>旋转矩阵 · 拖动角度看基向量</title></head><body><input type="range"><p>拖动角度看 e1、e2 转到哪</p></body></html>'

/** 画布 360 宽、只写 viewBox 的图（没写 width，以前会被放大到占满栏宽）：量它在各处显示多宽 */
const WIDE_SVG = ROT_SVG.replace('viewBox="0 0 320 190"', 'viewBox="0 0 360 190"').replace('<title>旋转把基向量转到哪</title>', '<title>画布三百六十宽</title>')
const FIT_ANSWER = ['**看两个基向量去了哪**', '', '```svg', WIDE_SVG, '```', '', '**R 的两列就是转过去的 e1、e2**。'].join('\n')
const ASK_FIT = '画一张三百六十宽的图'

const ASK_FIG = '画一下旋转把基向量转到哪'
const ASK_PLAIN = '用字讲讲旋转矩阵'
const VIDEO_FIG = '画一下这两个箭头去了哪'

type Turn = { said: string; prompt: string; system: string }
const turns = (log: string): Turn[] => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Turn) : [])
const lastTurn = (log: string) => turns(log).at(-1)!
const read = (vault: string, rel: string) => (existsSync(join(vault, rel)) ? readFileSync(join(vault, rel), 'utf8') : '')

const dlg = (page: Page) => page.getByRole('dialog', { name: '设置' })
const toast = (page: Page) => page.getByTestId('settings-toast')
const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const msgs = (page: Page) => ai(page).getByTestId('reading-msg')
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const webPane = (page: Page) => page.getByRole('complementary', { name: '网页' })
const card = (page: Page) => webPane(page).getByRole('dialog', { name: '问 AI' })
function guest<T = unknown>(page: Page, code: string): Promise<T> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
}

function setup(): { dir: string; log: string; script: string } {
  const dir = mkdtempSync(join(tmpdir(), 'cn-9pkxa-more-'))
  const script = join(dir, 'script.json')
  writeFileSync(
    script,
    // 先认后问的那句：读 PDF 第二问的话里带着前一轮（前一问的原话也在），照先后找第一个对上的
    JSON.stringify([
      // 「做个可视化」后台那一问（vizPrompt）带着整段问答，先认它：回一个能打开的网页
      { say: '做一个单文件 HTML 可视化', steps: [{ say: VIZ_PAGE }] },
      { say: ASK_PLAIN, steps: [{ say: `${PLAIN_ANSWER}\n\n${VIZ}` }] },
      { say: ASK_FIG, steps: [{ say: `${FIG_ANSWER}\n\n${VIZ}` }] },
      { say: VIDEO_FIG, steps: [{ say: FIG_ANSWER }] },
      { say: ASK_FIT, steps: [{ say: FIT_ANSWER }] },
    ]),
  )
  return { dir, log: join(dir, 'turns.jsonl'), script }
}

async function openPersonal(page: Page) {
  if (!(await dlg(page).isVisible())) await page.keyboard.press('Meta+,')
  await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
  await expect(dlg(page).getByTestId('personal-page')).toBeVisible()
}

/** 个性化里在列表上关掉一段提示词，等提示条说关好了，关掉设置 */
async function turnOff(page: Page, name: string) {
  // 焦点在网页里时 ⌘, 到不了软件：先点一下中间那篇
  await pane(page).getByText('我先写的一句。').click()
  await openPersonal(page)
  await dlg(page).getByTestId('pz-prompt').filter({ hasText: name }).getByRole('switch').click()
  await expect(toast(page)).toContainText(`已关闭「${name}」`)
  await page.keyboard.press('Escape')
  await expect(dlg(page)).toBeHidden()
}

async function openPdf(page: Page) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
  await page.locator('.pal-row', { hasText: '第3讲.pdf' }).first().click()
  await expect(tabOn(page)).toHaveText('第3讲.pdf')
  if (!(await ai(page).isVisible())) await rail(page).getByRole('button', { name: '打开 AI' }).click()
  await expect(ai(page)).toBeVisible()
}

/** 在读 PDF 的右栏问一句，等答完（回答下面那排出来），回这条回答 */
async function askPdf(page: Page, text: string): Promise<Locator> {
  const n = await msgs(page).count()
  const input = ai(page).getByRole('textbox', { name: '问 AI' })
  await input.fill(text)
  await input.press('Enter')
  await expect(msgs(page)).toHaveCount(n + 1, { timeout: 30_000 })
  const msg = msgs(page).nth(n)
  await expect(msg.getByTestId('reading-ans-acts')).toBeVisible({ timeout: 30_000 })
  return msg
}

/** 回答下面那排（含收进 ⋯ 的）里有没有「做个可视化」：排上的直接数，⋯ 里的点开数 */
async function vizCount(page: Page, row: Locator): Promise<number> {
  const shown = await row.getByRole('button', { name: '做个可视化' }).count()
  const more = row.getByRole('button', { name: '这条回答还能做什么' })
  if (!(await more.count())) return shown
  await more.click()
  const inMenu = await page.getByRole('menuitem', { name: '做个可视化' }).count()
  await page.keyboard.press('Escape')
  return shown + inMenu
}

/** 小框里真画出来了：沙箱小框、cn-file:// 那一页里有 svg 和图里的字 */
async function figDrawn(fig: Locator) {
  const el = fig.getByTestId('ai-fig-frame')
  await expect(el).toHaveAttribute('sandbox', 'allow-scripts')
  // 小框答完以后还会重新挂上一次：回答从「正在出字」换成能选句开旁支的那一种时。所以每一轮都重新找小框，不攥着头一回拿到的那个
  // （攥着的那个被换下来以后 contentFrame 是空的、或者里面永远等不到 svg，task-v48ke）。
  // 记进笔记把图存进库、库里多一个文件时以前也整块重画一次，task-s7umc 起不再换（测试里另外断言）
  await expect
    .poll(
      async () => {
        const fr = await (await el.elementHandle({ timeout: 2000 }).catch(() => null))?.contentFrame()
        if (!fr || !fr.url().startsWith('cn-file://')) return 'no frame'
        const svg = await fr.locator('svg').isVisible().catch(() => false)
        const text = await fr.locator('text').filter({ hasText: 'R 的第 1 列' }).isVisible().catch(() => false)
        return svg && text ? 'drawn' : 'not drawn'
      },
      { timeout: 20_000 },
    )
    .toBe('drawn')
}

test('读 PDF：回答里已经画出图时不出「做个可视化」，没图的照旧出、点了真做出来', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: t.log, CN_FAKE_SCRIPT: t.script, CN_FAKE_SAY_MS: '0' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openPdf(page)
    // 带图的回答（AI 也标了适合做可视化）：图就地画出来，回答下面那排没有「做个可视化」，标记那行也不露
    const withFig = await askPdf(page, ASK_FIG)
    await expect(withFig.getByTestId('ai-fig')).toHaveCount(1)
    await figDrawn(withFig.getByTestId('ai-fig'))
    await expect(withFig).not.toContainText(VIZ)
    const row1 = withFig.getByTestId('reading-ans-acts')
    await expect(row1.getByRole('button', { name: '还是不懂' })).toBeVisible()
    expect(await vizCount(page, row1)).toBe(0)
    if (process.env.CN_SHOTS) await menuShot(run, row1, '读PDF-有图-没有做个可视化.png')

    // 没图的回答（同样标了）：「做个可视化」照旧在那一排
    const plain = await askPdf(page, ASK_PLAIN)
    await expect(plain.getByTestId('ai-fig')).toHaveCount(0)
    const row2 = plain.getByTestId('reading-ans-acts')
    await expect(row2.getByRole('button', { name: '还是不懂' })).toBeVisible()
    expect(await vizCount(page, row2)).toBe(1)
    if (process.env.CN_SHOTS) await menuShot(run, row2, '读PDF-没图-有做个可视化.png')
    // 真点一下（右栏窄时它收在 ⋯ 里）：后台做好一个网页可视化（假 AI），这条回答下面写「已生成可视化」
    const viz = row2.getByRole('button', { name: '做个可视化' })
    if (await viz.isVisible()) await viz.click()
    else {
      await row2.getByRole('button', { name: '这条回答还能做什么' }).click()
      await page.getByRole('menuitem', { name: '做个可视化' }).click()
    }
    await expect(plain).toContainText('已生成可视化', { timeout: 30_000 })
    // 前一条带图的回答（悬停才露那一排）照旧没有
    await withFig.hover()
    expect(await vizCount(page, row1)).toBe(0)
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

/** 开视频、停在第 6 秒、框一块，问框出来 */
async function boxAsk(page: Page) {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = 6; v.pause(); return true })()`)
  await expect.poll(async () => Math.round(Number(await guest(page, 'document.querySelector("video").currentTime')))).toBe(6)
  await pane(page).getByText('我先写的一句。').click()
  await page.keyboard.press('Alt+KeyD')
  await expect.poll(() => guest(page, `!!document.getElementById('cn-video-host').shadowRoot.querySelector('.box')`)).toBe(true)
  const wv = (await webPane(page).locator('webview.on').boundingBox())!
  await page.mouse.move(wv.x + 40, wv.y + 30)
  await page.mouse.down()
  await page.mouse.move(wv.x + 200, wv.y + 120, { steps: 6 })
  await page.mouse.up()
  await expect(card(page)).toBeVisible()
}

/**
 * 问框第一问：这个视频还没配对、「记笔记」开着时先问记到哪（小菜单），选「保存到当前笔记」；已经配过的不问、直接答。
 * 等菜单和答完那一排谁先出来，不能只看一眼：菜单晚一点出来时一眼看不到，第一问就一直等着选（task-v48ke，同 irkps-interject）
 */
async function pickDestIfAsked(page: Page) {
  const menu = page.getByTestId('clip-ask')
  await expect(menu.or(card(page).getByTestId('ak-ans-acts')).first()).toBeVisible({ timeout: 20_000 })
  if (await menu.isVisible()) await menu.getByRole('menuitem', { name: /保存到当前笔记/ }).click()
}

async function openVideo(page: Page) {
  await openNote(page, '看视频的笔记')
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = webPane(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`${video.base}/watch?v=${FAKE_VIDEO_ID}`)
  await addr.press('Enter')
  await expect(webPane(page).getByRole('region', { name: '视频条' })).toBeVisible({ timeout: 15_000 })
}

test('视频框一块问：AI 收到讲解的写法和出图；回答里的图在问框里就地画出来、记进笔记是一行嵌入；个性化里关掉哪段就收不到哪段', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_AI_FAKE_ASK_MS: '600', CN_FAKE_TURN_LOG: t.log, CN_FAKE_SCRIPT: t.script, CN_VIDEO_TEST_ORIGIN: video.base })
  const { page, vault } = run
  try {
    // 个性化页：「用于」那一排写上视频提问；讲解的写法和出图都写上 iPhone 和 iPad（task-ngyfm 起手机的回答也就地画图）
    await openPersonal(page)
    await expect(dlg(page).getByTestId('pz-prompt').filter({ hasText: '讲解的写法' })).toContainText('AI 对话 · 读 PDF · 视频提问 · iPhone 和 iPad')
    await expect(dlg(page).getByTestId('pz-prompt').filter({ hasText: '出图' })).toContainText('AI 对话 · 读 PDF · 视频提问')
    await expect(dlg(page).getByTestId('pz-prompt').filter({ hasText: '出图' })).toContainText('iPhone 和 iPad')
    if (process.env.CN_SHOTS) await colShot(run, dlg(page), '个性化-用于-视频和手机.png')
    await page.keyboard.press('Escape')
    await expect(dlg(page)).toBeHidden()

    await openVideo(page)
    await boxAsk(page)
    await card(page).getByRole('button', { name: '讲解这一块', exact: true }).click()
    await expect(page.getByTestId('clip-ask')).toBeVisible()
    await page.getByTestId('clip-ask').getByRole('menuitem', { name: /保存到当前笔记/ }).click()
    await expect(card(page).getByTestId('ak-answer').first()).toContainText('框里是 i 帽', { timeout: 15_000 })
    await expect(card(page).getByRole('button', { name: /已记进《看视频的笔记》/ })).toBeVisible({ timeout: 15_000 })
    // 假 AI 这一问收到的系统提示：骨架在前，两段空一行接在后面；那段话里说了图写进 answer
    let turn = lastTurn(t.log)
    expect(turn.system).toContain('你是一位耐心的老师，帮一个人看懂视频里的一段')
    expect(turn.system).toMatch(/\n\n【讲解的写法】[\s\S]*\n\n【出图】/)
    expect(turn.system.indexOf('【讲解的写法】')).toBeGreaterThan(turn.system.indexOf('你是一位耐心的老师'))
    expect(turn.prompt).toContain('要画图时，图的 ```svg 或 ```html 代码块整块写进 answer')
    // 长短交给讲解的写法管：系统提示和那段话里都不再限「2 到 5 句」
    expect(turn.system + turn.prompt).not.toMatch(/2 到 5 句|讲通的讲法，\d/)

    // 接着问「画一下」：回答里的图在问框里就地画出来，代码不露
    const input = card(page).getByRole('textbox', { name: '想问什么' })
    await input.fill(VIDEO_FIG)
    // 图的高一帧一帧记下来（答完那一下回答换一种画法，图不能先缩回去再长）
    await card(page).evaluate((el) => {
      const w = window as unknown as { figH: number[]; figStop: boolean }
      w.figH = []
      w.figStop = false
      const tick = () => {
        const fs = [...el.querySelectorAll('[data-testid=ai-fig-frame]')] as HTMLElement[]
        if (fs.length) w.figH.push(Math.round(fs[fs.length - 1]!.getBoundingClientRect().height))
        if (!w.figStop) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await input.press('Enter')
    await expect(card(page).getByTestId('ak-answer')).toHaveCount(2)
    const second = card(page).getByTestId('ak-answer').nth(1)
    await expect(second).toContainText('R 的第 1 列就是转过去的 e1', { timeout: 15_000 })
    // 答完（回答下面那排出来）再看图：答完那一下回答换成能选句开旁支的那一种
    await expect(card(page).getByTestId('ak-ans-acts')).toBeVisible({ timeout: 15_000 })
    const fig = second.getByTestId('ai-fig')
    await expect(fig).toHaveCount(1)
    await expect(fig).toHaveAttribute('data-title', '旋转把基向量转到哪')
    await expect(second.locator('.md-code')).toHaveCount(0)
    await expect(second).not.toContainText('<svg')
    // 答完（换成能选句开旁支的那一种）以后的那个小框马上打个记号：答完约 0.8 秒记进笔记把图存进库（库里多一个文件），
    // 以后还是它，不整块重画（task-s7umc）
    const saved0 = await fig.getByTestId('ai-fig-frame').evaluate((el) => {
      el.setAttribute('data-s7umc', 'kept')
      return el.closest('[data-testid=ai-fig]')!.getAttribute('data-saved')
    })
    console.log('打记号时图存进库没有', saved0)
    await figDrawn(fig)
    await page.waitForTimeout(800)
    const hs = await page.evaluate(() => {
      const w = window as unknown as { figH: number[]; figStop: boolean }
      w.figStop = true
      return w.figH
    })
    // 量好高以后（这张图 320 宽的画布不放大，约 190 高）一帧都没变过：答完换画法那一下不先回到起始的 200 再缩回来
    const fin = hs.at(-1)!
    expect(fin).toBeGreaterThan(150)
    console.log('图的高', JSON.stringify([...new Set(hs)]))
    expect(hs.slice(hs.findIndex((h) => Math.abs(h - fin) <= 1)).every((h) => Math.abs(h - fin) <= 1), JSON.stringify(hs)).toBe(true)
    // 图不超出问框里回答那一栏（量页面里的位置：问框在影子 DOM 里）
    const [fw, fr, cr] = await fig.evaluate((el) => {
      const f = el.querySelector('[data-testid=ai-fig-frame]')!.getBoundingClientRect()
      const c = el.closest('.ak-an')!.getBoundingClientRect()
      return [f.width, f.right, c.right]
    })
    expect(fw).toBeGreaterThan(200)
    expect(fr).toBeLessThanOrEqual(cr + 1)
    // 头上那条（悬停才出）：保存到库这几颗按钮同 AI 对话
    await fig.hover({ position: { x: 120, y: 12 } })
    await expect(fig.getByRole('button', { name: '保存到库' })).toBeVisible()
    if (process.env.CN_SHOTS) await cardShot(run, '视频问框-出图-light.png')
    // 记进那篇：一行嵌入，图存成那篇旁边的 .html
    await expect.poll(() => read(vault, VNOTE), { timeout: 15_000 }).toContain('![可视化 · 旋转把基向量转到哪](旋转把基向量转到哪.html)')
    expect(read(vault, VNOTE)).not.toContain('```svg')
    expect(read(vault, VNOTE)).not.toContain('<svg')
    expect(readdirSync(vault)).toContain('旋转把基向量转到哪.html')
    expect(read(vault, '旋转把基向量转到哪.html')).toContain('R 的第 1 列')
    // 存进库了（图头上写着存在哪），库里的文件列表也跟上了：小框还是打了记号的那个
    await expect(fig).toHaveAttribute('data-saved', '旋转把基向量转到哪.html', { timeout: 15_000 })
    await page.waitForTimeout(1500)
    await expect(second.locator('[data-testid=ai-fig-frame][data-s7umc=kept]')).toHaveCount(1)

    // 个性化里关掉「讲解的写法」：下一问收不到它，出图还在
    await page.keyboard.press('Escape')
    await expect(card(page)).toBeHidden()
    await turnOff(page, '讲解的写法')
    const n = turns(t.log).length
    await boxAsk(page)
    await card(page).getByRole('button', { name: '讲解这一块', exact: true }).click()
    await expect(card(page).getByTestId('ak-answer').first()).toContainText('框里是 i 帽', { timeout: 15_000 })
    expect(turns(t.log).length).toBe(n + 1)
    turn = lastTurn(t.log)
    expect(turn.system).not.toContain('【讲解的写法】')
    expect(turn.system).toContain('【出图】')
    // 讲解的写法关了也不补回长度限制
    expect(turn.system + turn.prompt).not.toMatch(/2 到 5 句|讲通的讲法，\d/)

    // 再关掉「出图」：两段都收不到，那段话里也不再提画图
    await page.keyboard.press('Escape')
    await expect(card(page)).toBeHidden()
    await turnOff(page, '出图')
    await boxAsk(page)
    await card(page).getByRole('button', { name: '讲解这一块', exact: true }).click()
    await expect(card(page).getByTestId('ak-answer').first()).toContainText('框里是 i 帽', { timeout: 15_000 })
    expect(turns(t.log).length).toBe(n + 2)
    turn = lastTurn(t.log)
    expect(turn.system).not.toContain('【讲解的写法】')
    expect(turn.system).not.toContain('【出图】')
    expect(turn.prompt).not.toContain('要画图时')
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

/**
 * 一张图在小框里画多宽：小框（iframe）多宽、里面的 svg 多宽、svg 左右各离框边多远。svg 的宽在小框那一页里量（CSS 像素，同窗口）
 */
async function figSize(frameEl: Locator): Promise<{ frame: number; svg: number; left: number; right: number; height: number }> {
  const h = (await frameEl.elementHandle())!
  let fr: Awaited<ReturnType<typeof h.contentFrame>> = null
  await expect.poll(async () => !!(fr = await h.contentFrame()) && (await fr.url()).startsWith('cn-file://'), { timeout: 10_000 }).toBe(true)
  await fr!.waitForLoadState()
  await expect(fr!.locator('svg')).toBeVisible()
  const inner = await fr!.locator('svg').first().evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { svg: r.width, left: r.left, right: document.documentElement.clientWidth - r.right, height: r.height }
  })
  const frame = await frameEl.evaluate((el) => el.getBoundingClientRect().width)
  return { frame, ...inner }
}

test('回答里的 SVG 最宽到自己的画布宽：视频问框、笔记里嵌的、AI 占满窗口时居中不放大，右栏 380 宽时照旧缩到栏宽', async () => {
  const t = setup()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_AI_FAKE_ASK_MS: '300', CN_FAKE_SCRIPT: t.script, CN_FAKE_SAY_MS: '0', CN_VIDEO_TEST_ORIGIN: video.base })
  const { page, vault } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // 右栏 AI 对话（380 宽）：栏比画布窄，图照旧缩到栏宽
    await openNote(page, '线性映射')
    await openAi(page)
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await box.fill(ASK_FIT)
    await box.press('Enter')
    const cfig = chat(page).getByTestId('ai-msg').last().getByTestId('ai-fig')
    await expect(cfig).toBeVisible({ timeout: 30_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
    const narrow = await figSize(cfig.getByTestId('ai-fig-frame'))
    console.log('右栏 380', JSON.stringify(narrow))
    expect(narrow.frame).toBeLessThan(360)
    expect(Math.abs(narrow.svg - narrow.frame)).toBeLessThan(1)
    // AI 占满整个窗口（回答一栏 520）：栏比画布宽，图 360 宽、居中
    await page.locator('.dhead:has([data-testid="dtab-ai"]) .maxbtn').click()
    await expect.poll(async () => (await figSize(cfig.getByTestId('ai-fig-frame'))).frame).toBeGreaterThan(400)
    const wide = await figSize(cfig.getByTestId('ai-fig-frame'))
    console.log('AI 占满', JSON.stringify(wide))
    expect(wide.svg).toBeLessThanOrEqual(360.5)
    expect(wide.svg).toBeGreaterThan(359)
    expect(Math.abs(wide.left - wide.right)).toBeLessThan(1)
    await page.locator('.dhead:has([data-testid="dtab-ai"]) .maxbtn').click()

    // 视频问框（回答一栏比 360 宽）：图 360 宽、居中、两边留白，记进笔记
    await openVideo(page)
    await boxAsk(page)
    const input = card(page).getByRole('textbox', { name: '想问什么' })
    await input.fill(ASK_FIT)
    await input.press('Enter')
    await pickDestIfAsked(page)
    await expect(card(page).getByTestId('ak-ans-acts')).toBeVisible({ timeout: 20_000 })
    const vfig = card(page).getByTestId('ak-answer').first().getByTestId('ai-fig')
    await expect(vfig).toBeVisible({ timeout: 20_000 })
    const inCard = await figSize(vfig.getByTestId('ai-fig-frame'))
    console.log('视频问框', JSON.stringify(inCard))
    expect(inCard.frame).toBeGreaterThan(380)
    expect(inCard.svg).toBeLessThanOrEqual(360.5)
    expect(inCard.svg).toBeGreaterThan(359)
    expect(Math.abs(inCard.left - inCard.right)).toBeLessThan(1)
    // 笔记里嵌的那一张（记进笔记时存成 .html）：同一套规则，不放大
    await expect.poll(() => read(vault, VNOTE), { timeout: 15_000 }).toContain('![可视化 · 画布三百六十宽](画布三百六十宽.html)')
    await page.keyboard.press('Escape')
    await expect(card(page)).toBeHidden()
    const emb = pane(page).locator('.cm-viz iframe')
    await expect(emb).toHaveCount(1, { timeout: 15_000 })
    await emb.scrollIntoViewIfNeeded()
    const inNote = await figSize(emb)
    console.log('笔记里', JSON.stringify(inNote))
    expect(inNote.svg).toBeLessThanOrEqual(360.5)
    if (inNote.frame > 362) expect(Math.abs(inNote.left - inNote.right)).toBeLessThan(1)
  } finally {
    await run.close()
    rmSync(t.dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- 交付图

/** 截一块（窗口里的那一块，原尺寸） */
async function colShot(run: Running, col: Locator, file: string) {
  mkdirSync(process.env.CN_SHOTS!, { recursive: true })
  const b = (await col.boundingBox())!
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c)).toPNG().toString('base64'), { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) })
  writeFileSync(join(process.env.CN_SHOTS!, file), Buffer.from(b64, 'base64'))
}

/** 回答下面那排的 ⋯ 点开（右栏窄时「做个可视化」收在里面）截右栏，再关上 */
async function menuShot(run: Running, row: Locator, file: string) {
  await row.getByRole('button', { name: '这条回答还能做什么' }).click()
  await colShot(run, ai(run.page), file)
  await run.page.keyboard.press('Escape')
}

/** 问框那一块（问框浮在网页上，截它自己的框） */
const cardShot = (run: Running, file: string) => colShot(run, card(run.page), file)

/**
 * 并排对照用：浅色薄荷、深色松林各一组，同窗口大小（1440 × 900）。视频问框里的图、AI 对话里同一张图（「照 AI 对话那套做」）
 */
test('交付图：视频问框和 AI 对话里同一张图', async () => {
  test.skip(!process.env.CN_SHOTS, '只在给了 CN_SHOTS 时截')
  const t = setup()
  for (const [tone, skin] of [
    ['light', 'mint'],
    ['dark', 'pine'],
  ] as const) {
    const start = () =>
      launch(files, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '150', CN_AI_FAKE_ASK_MS: '300', CN_FAKE_SCRIPT: t.script, CN_FAKE_SAY_MS: '0', CN_VIDEO_TEST_ORIGIN: video.base }, (v) => {
        const ud = join(v, '..', 'user-data')
        mkdirSync(ud, { recursive: true })
        writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
      })
    const size = (run: Running) => run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    const run = await start()
    try {
      const { page } = run
      await size(run)
      await openVideo(page)
      await boxAsk(page)
      // 只问不记：截图不改库
      const input = card(page).getByRole('textbox', { name: '想问什么' })
      await input.fill(VIDEO_FIG)
      await input.press('Enter')
      await pickDestIfAsked(page)
      await expect(card(page).getByTestId('ak-ans-acts')).toBeVisible({ timeout: 20_000 })
      const fig = card(page).getByTestId('ak-answer').first().getByTestId('ai-fig')
      await expect(fig).toBeVisible({ timeout: 20_000 })
      await figDrawn(fig)
      await cardShot(run, `视频问框-出图-${tone}.png`)
      const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
      writeFileSync(join(process.env.CN_SHOTS!, `视频问框-出图整窗-${tone}.png`), Buffer.from(b64, 'base64'))
    } finally {
      await run.close()
    }
    const run2 = await start()
    try {
      const { page } = run2
      await size(run2)
      await openNote(page, '线性映射')
      await openAi(page)
      const box = chat(page).getByRole('textbox', { name: '问 AI' })
      await box.fill(VIDEO_FIG)
      await box.press('Enter')
      const fig = chat(page).getByTestId('ai-msg').last().getByTestId('ai-fig')
      await expect(fig).toBeVisible({ timeout: 30_000 })
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
      await figDrawn(fig)
      await fig.scrollIntoViewIfNeeded()
      await colShot(run2, chat(page), `AI对话-出图-${tone}.png`)
    } finally {
      await run2.close()
    }
  }
  rmSync(t.dir, { recursive: true, force: true })
})
