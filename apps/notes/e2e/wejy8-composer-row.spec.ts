/**
 * task-wejy8 第 2、3 件（用户 0.5.16 截图 559、561）：
 * - 输入框下面「记笔记 ·《记进哪篇》▾ · 旁支 ｜ 全能模式」放同一排（以前两行，全能模式后面跟一句旁白），窄栏一档一档收；
 * - 读 PDF 问 AI：选中的那段只跟着选它的那一问，发出去就清，没选中不带；给 AI 的页是现在看的那一页（以前一直接着第 1 页那一处问，
 *   头上挂着第 1 页选的那段、AI「已读取第 1 页」）。框一块问、⌘↵ 问这一页照旧。
 * 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1，CN_FAKE_TURN_LOG 记下每一问交给引擎的话）、临时库、编的 PDF。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openAi, tabOn, type Running, sendButton } from './app'
import { CLOCK, NOW } from './clock'
import { lecturePdf } from './fixtures/pdf'

const NAME = 'Lecture-07_Signal_Processing_Basics_for_Wearables'
const PDF = `课程/信号处理/${NAME}.pdf`
const LECTURE = lecturePdf([
  { title: 'Lecture 7 Signals', lines: ['A signal is a number that changes over time.', 'The sampling rate says how many points per second.'] },
  { title: '7.2 Interpolation', lines: ['Missing samples are filled with straight lines.', 'Linear interpolation joins the two neighbours.'] },
  { title: '7.3 Fast and slow', lines: ['Any signal splits into slow and fast waves.', 'The Fourier transform finds how much of each.'], image: { x: 300, y: 380, w: 240, h: 180 } },
  { title: '7.4 Filters', lines: ['A filter keeps the slow waves and drops the fast ones.', 'The cutoff frequency is the size of the holes.'] },
  { title: '7.5 Windows', lines: ['A window slides along the long recording.', 'Each step gives one row of features.'] },
])
const files = { [PDF]: LECTURE, '随手记.md': '# 随手记\n\n一段字。\n' }

const pdfPane = (page: Page) => page.locator('.pdfpane:not([hidden])')
const pdfPage = (page: Page, n: number) => pdfPane(page).locator(`.pdfpage[data-page="${n}"]`)
const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const askBox = (page: Page) => ai(page).getByRole('textbox', { name: '问 AI' })
const asks = (page: Page) => ai(page).locator('.um-wrap')
const answers = (page: Page) => ai(page).getByTestId('reading-msg')
const cap = (page: Page) => pdfPane(page).getByRole('toolbar', { name: '框好的这块' })

async function openPdf(page: Page) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('Lecture-07')
  await page.locator('.pal-row', { hasText: NAME }).first().click()
  await expect(tabOn(page)).toHaveText(`${NAME}.pdf`)
  await expect(pdfPage(page, 1).locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
  await openAi(page)
  await expect(ai(page).getByTestId('reading-sees')).toContainText('全文 · 5 页')
}

/** 翻到第 n 页：点标签条上的页码、打数字回车（和人一样），等「看得到」那一行写第 n 页 */
async function goPage(page: Page, n: number) {
  await page.getByTestId('pdf-pager').getByRole('button').click()
  const box = page.getByRole('textbox', { name: '跳到第几页' })
  await box.fill(String(n))
  await box.press('Enter')
  await expect(page.getByTestId('pdf-pager')).toContainText(`${n} / 5`)
  await expect(ai(page).getByTestId('reading-sees')).toContainText(`第 ${n} / 5 页`)
}

/** 在第 n 页拖着选中含 text 的那一行（真拖鼠标），等选中小条出来 */
async function selectLine(page: Page, n: number, text: string) {
  const span = pdfPage(page, n).locator('.textLayer span:not(.tf)', { hasText: text })
  await span.scrollIntoViewIfNeeded()
  const sb = (await span.boundingBox())!
  await page.mouse.move(sb.x + 2, sb.y + sb.height / 2)
  await page.mouse.down()
  await page.mouse.move(sb.x + sb.width - 2, sb.y + sb.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(cap(page)).toBeVisible()
}

async function drawBox(page: Page, n: number, a: [number, number], b: [number, number]) {
  const el = pdfPage(page, n)
  await el.scrollIntoViewIfNeeded()
  const r = (await el.boundingBox())!
  await page.mouse.move(r.x + r.width * a[0], r.y + r.height * a[1])
  await page.mouse.down()
  await page.mouse.move(r.x + r.width * b[0], r.y + r.height * b[1], { steps: 6 })
  await page.mouse.up()
}

/** 等第 n 条回答答完 */
async function answered(page: Page, n: number) {
  await expect(answers(page)).toHaveCount(n, { timeout: 20_000 })
  await expect(answers(page).last().locator('.txt')).not.toBeEmpty({ timeout: 20_000 })
  await expect(sendButton(ai(page))).toBeVisible({ timeout: 20_000 })
}

async function ask(page: Page, text: string, n: number) {
  await askBox(page).fill(text)
  await askBox(page).press('Enter')
  await answered(page, n)
}

/** 第 i 问（从 0 数）交给引擎的话（假引擎记在 CN_FAKE_TURN_LOG 里，一问一行） */
function prompts(log: string): string[] {
  return readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => (JSON.parse(l) as { prompt: string }).prompt)
    .filter((p) => p.includes('他说：'))
}

/** 这一问的气泡上没挂引用：没有「选中的那段」、没有材料那几行 */
async function bare(q: Locator) {
  await expect(q.locator('.uq')).toHaveCount(0)
  await expect(q.locator('.mat-rows')).toHaveCount(0)
}

test('读 PDF：第 1 页选中一段问，翻到第 3 页不选再问两句都不带引用、AI 读的是第 3 页；第 3 页选中一段问只这一条带；框一块、⌘↵ 问这一页照旧', async () => {
  const log = test.info().outputPath('turns.jsonl')
  mkdirSync(dirname(log), { recursive: true })
  writeFileSync(log, '')
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: log })
  const { page } = run
  try {
    await openPdf(page)

    // 1. 第 1 页选中一段，点小条上的「讲解一下」：这一问带着选的那段
    await selectLine(page, 1, 'A signal is a number')
    await cap(page).getByRole('button', { name: /^讲解/ }).click()
    await answered(page, 1)
    await expect(asks(page).nth(0).locator('.uq')).toContainText('A signal is a number that changes over time')
    await expect(answers(page).nth(0).locator('.read')).toContainText('第 1 页')
    expect(prompts(log)[0]).toContain('他现在在看第 1 页')
    expect(prompts(log)[0]).toContain('他选中了这段字：「A signal is a number that changes over time')

    // 2. 翻到第 3 页，什么都不选问两句：都不带第 1 页那段，给 AI 的页是第 3 页
    await goPage(page, 3)
    await ask(page, '这一页讲什么', 2)
    await ask(page, '再说说那张图', 3)
    for (const i of [1, 2]) {
      await bare(asks(page).nth(i))
      await expect(answers(page).nth(i).locator('.read')).toContainText('第 3 页')
      await expect(answers(page).nth(i).locator('.read')).not.toContainText('第 1 页')
      const p = prompts(log)[i]!
      expect(p).toContain('他现在在看第 3 页')
      expect(p).toContain('Any signal splits into slow and fast waves.')
      expect(p).not.toContain('他选中了这段字')
      expect(p).not.toContain('「A signal is a number')
    }
    // 头上那一行写第 3 页，不再挂第 1 页选的那段
    await expect(ai(page).locator('.daysep').last()).toContainText('第 3 页')

    // 3. 第 3 页选中一段，点「引用」进输入框，打自己的问题回车：只这一条带
    await selectLine(page, 3, 'The Fourier transform')
    await cap(page).getByRole('button', { name: /^引用/ }).click()
    await expect(ai(page).getByTestId('ai-input').locator('.shelf')).toContainText('The Fourier transform finds how much of each')
    await askBox(page).fill('这句怎么理解')
    await askBox(page).press('Enter')
    await answered(page, 4)
    await expect(asks(page).nth(3).locator('.mat-rows')).toContainText('The Fourier transform finds how much of each')
    expect(prompts(log)[3]).toContain('他现在在看第 3 页')
    expect(prompts(log)[3]).toContain('引文①「The Fourier transform finds how much of each')
    // 发出去就清：输入框顶上那一排没了，接着不选再问一句不带
    await expect(ai(page).getByTestId('ai-input').locator('.shelf')).toHaveCount(0)
    await ask(page, '那第一句呢', 5)
    await bare(asks(page).nth(4))
    expect(prompts(log)[4]).toContain('他现在在看第 3 页')
    expect(prompts(log)[4]).not.toContain('引文①')
    expect(prompts(log)[4]).not.toContain('我引用的材料')

    // 4. 第 4 页框一块问：带框的那块（图），页是第 4 页
    await drawBox(page, 4, [0.1, 0.15], [0.6, 0.3])
    await expect(ai(page).getByTestId('reading-att').locator('img')).toBeVisible()
    await expect(askBox(page)).toHaveValue('给我讲解一下')
    await askBox(page).press('Enter')
    await answered(page, 6)
    await expect(asks(page).nth(5).locator('img')).toBeVisible()
    expect(prompts(log)[5]).toContain('他现在在看第 4 页')
    expect(prompts(log)[5]).toContain('他在这一页上框了一块，就是附上的图。')
    await expect(answers(page).nth(5).locator('.txt')).toContainText('图 1 张')

    // 5. 翻到第 2 页，输入框里 ⌘↵ 问这一页：带整页，页是第 2 页
    await goPage(page, 2)
    await askBox(page).click()
    await page.keyboard.press('Meta+Enter')
    await answered(page, 7)
    await expect(asks(page).nth(6).locator('img')).toBeVisible()
    expect(prompts(log)[6]).toContain('他现在在看第 2 页')
    expect(prompts(log)[6]).toContain('附上的图是整页。')
    // 同一页接着问：接着这一处，不再附图、不带引用
    await ask(page, '再详细一点', 8)
    await bare(asks(page).nth(7))
    expect(prompts(log)[7]).toContain('他现在在看第 2 页')
    expect(prompts(log)[7]).toContain('这是他接着刚才那处在追问。')
  } finally {
    await run.close()
  }
})

/**
 * 用户 561 的样子：上次在第 1 页选了一段问过（半小时前），这次翻到第 3 页什么都不选问「做好了么？」。
 * 以前接着第 1 页那一处问：隔了 10 分钟以上，气泡头上又挂一遍第 1 页选的那段，AI「已读取第 1 页」
 */
test('读 PDF：半小时前在第 1 页选了一段问过，翻到第 3 页不选再问：不挂那段，AI 读的是第 3 页', async () => {
  const log = test.info().outputPath('turns.jsonl')
  mkdirSync(dirname(log), { recursive: true })
  writeFileSync(log, '')
  const before = NOW - 30 * 60_000
  const thread = `.canvas-notes/对话/${NAME}-p1-1.md`
  const state = {
    pdf: PDF,
    page: 1,
    threads: [{ id: thread, page: 1, quote: 'in-depth understanding', createdAt: before }],
    msgs: [
      { id: 1, role: 'user', thread, text: '给我讲解一下', time: before, page: 1 },
      { id: 2, role: 'ai', thread, text: '这一段讲信号是什么。', time: before, page: 1, engine: 'claude', read: '已读取第 1 页' },
    ],
  }
  // 读 PDF 的对话存在设置目录 reading/<库路径和 PDF 的哈希>.json（main/reading/chats.ts 的 readingKey）；库路径两种写法都放一份
  const seed = (vault: string) => {
    const dir = join(dirname(vault), 'user-data', 'reading')
    mkdirSync(dir, { recursive: true })
    for (const root of new Set([vault, realpathSync(vault)])) {
      const key = createHash('sha1').update(root + '\0' + PDF).digest('hex').slice(0, 16)
      writeFileSync(join(dir, `${key}.json`), JSON.stringify(state))
    }
  }
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: log, ...CLOCK }, seed)
  const { page } = run
  try {
    await openPdf(page)
    await expect(asks(page)).toHaveCount(1)
    await expect(asks(page).nth(0).locator('.uq')).toContainText('in-depth understanding')
    await goPage(page, 3)
    await ask(page, '做好了么？', 2)
    await bare(asks(page).nth(1))
    await expect(ai(page).locator('.daysep').last()).toHaveText('现在 · 第 3 页')
    await expect(answers(page).nth(1).locator('.read')).toContainText('第 3 页')
    expect(prompts(log)[0]).toContain('他现在在看第 3 页')
    expect(prompts(log)[0]).not.toContain('in-depth understanding')
  } finally {
    await run.close()
  }
})

/** 右栏拖到 w 宽（拖分隔线，跟人一样） */
async function rightWidth(page: Page, panel: Locator, w: number) {
  for (let i = 0; i < 3; i++) {
    const now = (await panel.boundingBox())!.width
    if (Math.abs(now - w) < 2) return
    const sep = (await page.getByRole('separator', { name: /^(拖动调整右栏宽度|Drag to resize the right sidebar)$/ }).boundingBox())!
    const dx = now - w
    await page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
    await page.mouse.down()
    await page.mouse.move(sep.x + sep.width / 2 + dx, sep.y + 300, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(200)
  }
}

/** 三颗开关在同一排（中线差不到 2）、这一排和整栏都不横着多出来；真点每一颗：开关换过来、再点换回去；点「▾」出记进哪篇的菜单 */
async function rowWorks(page: Page, panel: Locator, menu: Locator) {
  const row = panel.getByTestId('ai-switches')
  await expect(row).toBeVisible()
  const sws = [row.getByRole('switch', { name: '记笔记' }), row.getByRole('switch', { name: '包括旁支' }), row.getByRole('switch', { name: '全能模式' })]
  const mids = await Promise.all(sws.map(async (s) => ((b) => b.y + b.height / 2)((await s.boundingBox())!)))
  expect(Math.max(...mids) - Math.min(...mids)).toBeLessThan(2)
  // 从左到右：记笔记、旁支、全能模式
  const xs = await Promise.all(sws.map(async (s) => (await s.boundingBox())!.x))
  expect(xs[0]!).toBeLessThan(xs[1]!)
  expect(xs[1]!).toBeLessThan(xs[2]!)
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  // 那一句旁白不在这一排上
  await expect(row).not.toContainText('可读写本机文件')
  // 记笔记、旁支拨了以后输入框上面出一句「之后…」（输入框跟着长高）：等那一句换过来再点下一下，不然点的时候它正好把这一排顶走
  const said = () => panel.getByTestId('ai-note-tip').allInnerTexts().then((x) => x.join('|'))
  for (const s of sws) {
    for (let k = 0; k < 2; k++) {
      const was = await s.getAttribute('aria-checked')
      const before = await said()
      await s.click()
      await expect(s).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true')
      if (s !== sws[2]) await expect.poll(said).not.toBe(before)
    }
  }
  await row.getByTestId('ai-note-target').click()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  return Number(await row.getAttribute('data-fold'))
}

test('三个开关一排：读 PDF 和 AI 对话在 320、400、520 宽的右栏都在同一排、不横着多出来，真点都能用；窄了先缩篇名、再只剩 ▾，悬停写全', async () => {
  const run: Running = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openPdf(page)
    // 读 PDF：记进配对的那篇（名字长，「《Lecture-07_Signal_…》」）
    const panel = ai(page)
    const folds: Record<number, number> = {}
    for (const w of [520, 400, 320, 300]) {
      await rightWidth(page, panel, w)
      folds[w] = await rowWorks(page, panel, page.getByTestId('ai-note-menu'))
    }
    console.log('窄栏收到第几档', JSON.stringify(folds))
    // 520、400 全写（篇名放不下先省略号）；320 篇名不写、只剩 ▾；300（右栏最窄）开关的名字换成图标
    // 520、400 全写（篇名放不下先省略号）；320、300（右栏最窄）篇名不写、只剩 ▾；三颗开关的名字一直写着
    expect([folds[520], folds[400], folds[320], folds[300]]).toEqual([0, 0, 1, 1])
    const row = panel.getByTestId('ai-switches')
    // 收起来以后悬停照样写全：「▾」写记进哪篇，全能模式写两种模式各能做什么
    await page.mouse.move(5, 5)
    await row.getByTestId('ai-note-target').hover()
    await expect(page.getByTestId('tooltip')).toContainText(NAME)
    await page.mouse.move(5, 5)
    await row.getByRole('switch', { name: '全能模式' }).hover()
    await expect(page.getByTestId('tooltip')).toContainText('AI 可读写本机文件、运行命令、联网搜索')
    // 再拖宽：从头量，回到全写
    await rightWidth(page, panel, 520)
    await expect(row).toHaveAttribute('data-fold', '0')
    await expect(row.getByTestId('ai-note-target')).toContainText('《')

    // AI 对话（右栏，开一篇文档）：同一排
    await page.keyboard.press('Meta+o')
    await page.keyboard.type('随手记')
    await page.waitForTimeout(250)
    await page.keyboard.press('Enter')
    await expect(tabOn(page)).toHaveText('随手记')
    await expect(chat(page)).toBeVisible()
    for (const w of [520, 400, 320]) {
      await rightWidth(page, chat(page), w)
      await rowWorks(page, chat(page), page.getByTestId('ai-note-menu'))
    }
  } finally {
    await run.close()
  }
})

test('三个开关一排（英文界面，名字长）：右栏最窄 300 时篇名只剩 ▾，三颗开关的名字照写、在同一排、不横着多出来，真点能用', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_LANG: 'en' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await page.keyboard.press('Meta+o')
    await page.keyboard.type('Lecture-07')
    await page.waitForTimeout(250)
    await page.keyboard.press('Enter')
    await expect(pdfPage(page, 1).locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await openAi(page)
    const panel = page.locator('aside.reading-ai')
    const row = panel.getByTestId('ai-switches')
    await expect(row).toBeVisible()
    await rightWidth(page, panel, 520)
    await expect(row).toHaveAttribute('data-fold', '0')
    await rightWidth(page, panel, 300)
    await expect(row).toHaveAttribute('data-fold', '1')
    await expect(row.locator('.om .nm')).toHaveText(['Take notes', 'Side thread', 'Full access'])
    expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    const sws = row.getByRole('switch')
    await expect(sws).toHaveCount(3)
    const boxes = await Promise.all([0, 1, 2].map(async (i) => (await sws.nth(i).boundingBox())!))
    expect(Math.max(...boxes.map((b) => b.y)) - Math.min(...boxes.map((b) => b.y))).toBeLessThan(2)
    // 全能模式（没有输入框上面那一句提示）：点一下换过来，再点换回去
    const omni = row.getByTestId('ai-omni').getByRole('switch')
    await omni.click()
    await expect(omni).toHaveAttribute('aria-checked', 'false')
    await omni.click()
    await expect(omni).toHaveAttribute('aria-checked', 'true')
    await page.mouse.move(5, 5)
    await row.getByTestId('ai-note-target').hover()
    await expect(page.getByTestId('tooltip')).toContainText(NAME)
  } finally {
    await run.close()
  }
})
