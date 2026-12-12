/**
 * AI「看得到」那一行跟着中间正在看的那一篇走（2026-12-12 用户，偏好「AI 看得到跟着眼前文档」，task-fhmnp）：
 * 用户截图：中间开着《SVM 大白话讲解》（HTML），右栏 AI 还是《【数之道】支持向量机》那段对话，顶上一条「这是在《【数之道】…》问的 · 切换到《SVM…》⌥⌘J」
 * 盖住了「看得到」那一行。改成：
 * - 没有那条横条；「看得到」一直写中间正在看的那一篇，下一问 AI 拿到的「当前标签」就是它；对话、历史、记笔记的去处都不换；
 * - 「+」给中间这一篇开新对话（读 HTML 那一格，认出这篇）；「切换到这一页的对话 ⌥⌘J」在「看得到」⌄ 单子里，⌥⌘J 照旧；
 * - 对话名下拉菜单五项照旧（这里 / 最近在别处问的 / 挂到这一页 / 不挂任何页 / 全部对话…），「这里」那一行标着 ⌥⌘J；
 * - 边角：首页、白板、PDF（写第几页）、中间分两格（认最后点过的那一格）、标签全关掉（软件自己开首页）、读 PDF 那一套的对话（不跟着走，写它自己那份）。
 * 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1，CN_FAKE_TURN_LOG 记下每一问交给引擎的话）、编的样本库。
 */
import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, type Running, seenAct, seenActText, tabOn } from './app'
import { LECTURE } from './fixtures/pdf'

const SZD = '【数之道】支持向量机SVM是什么，八分钟直觉理解其本质'
const SVM = 'SVM 大白话讲解'
const files = {
  [`项目/study project 2/${SZD}.md`]: `# ${SZD}\n\n支持向量机在两堆点中间找一条最宽的路。\n`,
  [`项目/study project 2/${SVM}.html`]: `<!doctype html><html><head><meta charset="utf-8"><title>${SVM}</title></head><body><h1>SVM 到底在干嘛？</h1><p>在两堆点中间，修一条尽量宽的路。</p><p>桌上有一堆红豆和一堆绿豆，中间画一条分界线。</p></body></html>`,
  '课程/第3讲.pdf': LECTURE,
  '冰岛自驾.md': '---\ntype: board\n---\n# 冰岛自驾\n\n## 第一天\n\n雷克雅未克\n',
  '周记.md': '# 周记\n\n这周读完了第 3 讲。\n',
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const menu = (page: Page) => page.getByRole('menu', { name: '对话' })
const seenPage = (page: Page) => chat(page).getByTestId('ai-sees').locator('.seen-row [data-seen="page"]')

interface Turn {
  said?: string
  prompt: string
}
async function start(): Promise<Running & { turns: () => Turn[] }> {
  const log = join(mkdtempSync(join(tmpdir(), 'cn-see-follow-')), 'turns.jsonl')
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_TURN_LOG: log })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  return Object.assign(run, { turns: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Turn) : []) })
}

/** ⌘O 打开一篇（HTML、PDF、白板照它自己的看法开） */
async function quickOpen(page: Page, name: string, tab = name) {
  await page.keyboard.press('Meta+o')
  await page.getByRole('textbox', { name: '快速打开文件' }).fill(name)
  // 等搜出这一篇再选（刚开软件时文件表还没读完，回车会落空）
  await expect(page.locator('.pal-row.on .nm')).toContainText(name)
  await page.keyboard.press('Enter')
  await expect(tabOn(page)).toHaveText(tab)
}

/** AI 对话那一格问一句，等答完；回这一问交给引擎的话 */
async function ask(run: Running & { turns: () => Turn[] }, text: string): Promise<Turn> {
  const { page } = run
  const before = run.turns().length
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toHaveText('这是测试回答（Claude Code）。', { timeout: 15_000 })
  await expect.poll(() => run.turns().length, { timeout: 15_000 }).toBeGreaterThan(before)
  return run.turns().at(-1)!
}

/** 在《数之道》那篇问过一句，再到中间开《SVM 大白话讲解》：用户截图 1 那样 */
async function svmOverSzd(run: Running & { turns: () => Turn[] }) {
  const { page } = run
  await quickOpen(page, SZD)
  if (!(await chat(page).isVisible())) await page.keyboard.press('Meta+j')
  // 右栏还留着别处那段（先在周记问过的）：切到这篇自己的对话
  if ((await chat(page).getByTestId('ai-conv').innerText()) !== SZD) await seenAct(chat(page))
  await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
  await ask(run, '支持向量机是什么')
  await quickOpen(page, SVM)
}

test('中间换成《SVM 大白话讲解》：没有「这是在…问的」横条，「看得到」写这篇（名字淡入），对话和历史、记笔记的去处不换，下一问 AI 拿到的是这篇；⌄ 单子里「切换到《…》的 AI ⌥⌘J」点了切过去、⌥⌘J 照样能切', async () => {
  const run = await start()
  const { page } = run
  try {
    await svmOverSzd(run)
    // 右栏还是数之道那段：胶囊、历史都在
    await expect(chat(page)).toBeVisible()
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
    await expect(chat(page).locator('.um')).toHaveText(['支持向量机是什么'])
    // 没有横条，「看得到」写中间这篇（和读 HTML 那一格同一句：名字不带后缀、全称带）
    await expect(page.getByTestId('ai-away')).toHaveCount(0)
    await expect(seenPage(page)).toHaveAttribute('data-tip', `${SVM}.html`)
    await expect(chat(page).getByTestId('ai-sees-name')).toHaveText(SVM)
    // 换了篇：名字淡入一下
    await expect(chat(page).getByTestId('ai-sees-name')).toHaveClass(/fresh/)
    expect(await chat(page).getByTestId('ai-sees-name').evaluate((el) => getComputedStyle(el).animationName)).toBe('seen-fresh')
    // 记笔记的去处还是数之道那篇
    await expect(chat(page).getByTestId('ai-note-target')).toContainText('数之道')

    // 下一问：还在这段对话里，AI 拿到的当前标签是 SVM 那篇
    const t = await ask(run, '这篇讲得对吗')
    expect(t.prompt).toContain(`当前标签：HTML：项目/study project 2/${SVM}.html`)
    expect(t.prompt).not.toContain(`当前标签：文档「${SZD}」`)
    await expect(chat(page).locator('.um')).toHaveText(['支持向量机是什么', '这篇讲得对吗'])
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)

    // ⌄ 单子：最后一行「切换到《SVM 大白话讲解.html》的 AI ⌥⌘J」
    await expect.poll(() => seenActText(chat(page))).toBe(`切换到《${SVM}.html》的 AI ⌥⌘J`)
    await seenAct(chat(page))
    await expect(reading(page)).toBeVisible()
    await expect(reading(page).getByTestId('ai-conv')).toHaveText(`${SVM}.html`)
    await expect(reading(page).getByTestId('reading-sees').locator('.seen-row [data-seen="page"]')).toHaveAttribute('data-tip', `${SVM}.html`)

    // 对话菜单点回数之道那段（最近在别处问的），再按 ⌥⌘J 也切到这篇的
    await reading(page).getByTestId('ai-conv').click()
    await menu(page).getByTestId('ai-page').filter({ hasText: '【数之道】' }).click()
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
    await expect(seenPage(page)).toHaveAttribute('data-tip', `${SVM}.html`)
    await page.keyboard.press('Alt+Meta+KeyJ')
    await expect(reading(page)).toBeVisible()
    await expect(reading(page).getByTestId('ai-conv')).toHaveText(`${SVM}.html`)
  } finally {
    await run.close()
  }
})

test('看着《数之道》那段时按「+」：给中间这篇开新对话，认出《SVM 大白话讲解》；数之道那段还在、能点回去', async () => {
  const run = await start()
  const { page } = run
  try {
    await svmOverSzd(run)
    await expect(chat(page).getByTestId('ai-new')).toHaveAttribute('data-tip', `新对话：《${SVM}.html》`)
    await chat(page).getByTestId('ai-new').click()
    await expect(reading(page)).toBeVisible()
    await expect(reading(page).getByTestId('ai-conv')).toHaveText(`${SVM}.html`)
    await expect(reading(page).getByTestId('reading-sees').locator('.seen-row [data-seen="page"]')).toHaveAttribute('data-tip', `${SVM}.html`)
    await expect(reading(page).getByTestId('reading-msg')).toHaveCount(0)
    // 数之道那段没被清掉：菜单里点回去，历史都在
    await reading(page).getByTestId('ai-conv').click()
    await menu(page).getByTestId('ai-page').filter({ hasText: '【数之道】' }).click()
    await expect(chat(page).locator('.um')).toHaveText(['支持向量机是什么'])

    // 看着自己这一页的对话时「+」照旧：这段收进菜单，开一段空的
    await quickOpen(page, SZD)
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
    await chat(page).getByTestId('ai-new').click()
    await expect(chat(page).getByTestId('ai-msg')).toHaveCount(0)
    await chat(page).getByTestId('ai-conv').click()
    await expect(menu(page).getByTestId('ai-older').filter({ hasText: '支持向量机是什么' })).toHaveCount(1)
    await page.keyboard.press('Escape')
  } finally {
    await run.close()
  }
})

test('对话名下拉菜单五项照旧（这里、最近在别处问的、挂到这一页、不挂任何页、全部对话…），「这里」那一行标着 ⌥⌘J；「挂到这一页」「不挂任何页」照旧能用', async () => {
  const run = await start()
  const { page } = run
  try {
    await quickOpen(page, '周记')
    await page.keyboard.press('Meta+j')
    await ask(run, '周记写了什么')
    await svmOverSzd(run)
    await chat(page).getByTestId('ai-conv').click()
    const m = menu(page)
    await expect(m.locator('.mh')).toHaveText(['这里', '最近在别处问的'])
    await expect(m.getByTestId('ai-convo').first()).toContainText(`${SVM}.html`)
    await expect(m.getByTestId('ai-convo').first().locator('kbd')).toHaveText('⌥⌘J')
    await expect(m.getByTestId('ai-page').locator('.lb')).toHaveText([SZD, '周记'])
    await expect(m.getByRole('menuitem')).toHaveText([`挂到这一页《${SVM}.html》`, '不挂任何页', '全部对话…'])
    // 挂到这一页：数之道那段搬到 SVM 这篇（当这一页的对话，⌄ 单子里没有「切换到…」）
    await m.getByRole('menuitem', { name: `挂到这一页《${SVM}.html》` }).click()
    await expect(chat(page).locator('.um')).toHaveText(['支持向量机是什么'])
    await expect.poll(() => seenActText(chat(page))).toBeNull()
    await chat(page).getByTestId('ai-conv').click()
    await expect(m.getByTestId('ai-convo').filter({ hasText: '支持向量机是什么' })).toHaveAttribute('aria-checked', 'true')
    // 不挂任何页：去了「未关联页面」，又是看着别处的那段，⌄ 单子里有「切换到…」
    await m.getByRole('menuitem', { name: '不挂任何页' }).click()
    await expect(chat(page).locator('.um')).toHaveText(['支持向量机是什么'])
    await expect.poll(() => seenActText(chat(page))).toBe(`切换到《${SVM}.html》的 AI ⌥⌘J`)
    await chat(page).getByTestId('ai-conv').click()
    await expect(m.getByTestId('ai-page').filter({ hasText: '未关联页面' })).toHaveCount(1)
    await m.getByRole('menuitem', { name: '全部对话…' }).click()
    await expect(m.locator('.gh .nm')).toHaveText(['未关联页面', '周记'])
    await page.keyboard.press('Escape')
  } finally {
    await run.close()
  }
})

test('边角：中间是首页、白板、PDF（写第几页、AI 拿到第几页）、中间分两格（认最后点过的那一格）、标签全关掉（软件自己开首页），「看得到」都跟着写，对话不换', async () => {
  const run = await start()
  const { page } = run
  try {
    await quickOpen(page, '周记')
    await page.keyboard.press('Meta+j')
    await ask(run, '周记写了什么')
    const still = () => expect(chat(page).getByTestId('ai-conv')).toHaveText('周记')

    // 首页
    await page.locator('header.titlebar').getByRole('button', { name: '首页', exact: true }).click()
    await still()
    await expect(seenPage(page)).toHaveAttribute('data-tip', '首页')
    expect((await ask(run, '首页上有什么')).prompt).toContain('当前标签：首页')

    // 白板
    await quickOpen(page, '冰岛自驾')
    await still()
    await expect(seenPage(page)).toHaveAttribute('data-tip', '白板 · 冰岛自驾')

    // PDF：写第几页、一共几页；AI 拿到的当前标签带着第几页
    await quickOpen(page, '第3讲', '第3讲.pdf')
    await expect(page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await still()
    await expect(seenPage(page)).toHaveAttribute('data-tip', '第3讲.pdf · 第 1 / 5 页')
    await expect(chat(page).getByTestId('ai-sees-name')).toHaveText('第3讲')
    expect((await ask(run, '这一页讲什么')).prompt).toContain('当前标签：PDF：课程/第3讲.pdf，正翻到第1页（共5页）')

    // 中间分两格：左格 PDF，右格周记；点哪一格认哪一格
    await page.keyboard.press('Control+Backslash')
    await expect(page.getByTestId('tab-on-other')).toHaveText('第3讲.pdf')
    await quickOpen(page, '周记')
    await expect(seenPage(page)).toHaveAttribute('data-tip', '文档 · 周记')
    await page.locator('main.center > .cslot[data-pane="0"]:not([hidden])').click({ position: { x: 200, y: 200 } })
    await expect(tabOn(page)).toHaveText('第3讲.pdf')
    await expect(seenPage(page)).toHaveAttribute('data-tip', /^第3讲\.pdf · 第 \d \/ 5 页$/)
    expect((await ask(run, '左边这格呢')).prompt).toContain('当前标签：PDF：课程/第3讲.pdf')
    await page.locator('main.center > .cslot[data-pane="1"]:not([hidden])').click({ position: { x: 200, y: 200 } })
    await expect(seenPage(page)).toHaveAttribute('data-tip', '文档 · 周记')

    // 中间什么都没开：标签都关掉（标签上的 ×，标签那一块后面紧跟的按钮）。软件关空了自己开一个首页（关不掉），「看得到」写首页
    // （标签多了标签条两头出滚动按钮，会挡住 ×，直接派点击）
    const x = page.locator('.tabs button.x')
    for (let i = 0; i < 12 && (await x.count()); i++) await x.first().dispatchEvent('click')
    await expect(tabOn(page)).toHaveText('首页')
    await expect(page.getByTestId('tab-on-other')).toHaveCount(0)
    await still()
    await expect(seenPage(page)).toHaveAttribute('data-tip', '首页')
    expect((await ask(run, '现在呢')).prompt).toContain('当前标签：首页')
    await expect(chat(page).locator('.um')).toHaveText(['周记写了什么', '首页上有什么', '这一页讲什么', '左边这格呢', '现在呢'])
  } finally {
    await run.close()
  }
})

test('边角：读 PDF 那一套的对话（在 PDF 上问过）换到别的篇时右栏留着它，「看得到」照旧写那份 PDF（每一问落在那份的某一页上），没有横条；⌄ 单子里「切换到《周记》的 AI ⌥⌘J」', async () => {
  const run = await start()
  const { page } = run
  try {
    await quickOpen(page, '第3讲', '第3讲.pdf')
    await expect(page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await page.keyboard.press('Meta+j')
    const box = reading(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('这一讲讲什么')
    await box.press('Enter')
    await expect(reading(page).getByTestId('reading-msg').last().locator('.txt')).not.toBeEmpty({ timeout: 15_000 })
    await expect(reading(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 15_000 })
    await quickOpen(page, '周记')
    await expect(reading(page)).toBeVisible()
    await expect(page.getByTestId('ai-away')).toHaveCount(0)
    await expect(reading(page).getByTestId('reading-sees').locator('.seen-row [data-seen="page"]')).toHaveAttribute('data-tip', /^第3讲\.pdf · 第 1 \/ 5 页$/)
    await expect.poll(() => seenActText(reading(page))).toBe('切换到《周记》的 AI ⌥⌘J')
    await seenAct(reading(page))
    await expect(chat(page)).toBeVisible()
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('周记')
    await expect(seenPage(page)).toHaveAttribute('data-tip', '文档 · 周记')
  } finally {
    await run.close()
  }
})

// 真 Claude Code 走一遍用户那条路（要联网、花一点额度，平时跳过；只问一句）：
//   CN_REAL_AI=1 npx playwright test e2e/ai-see-follow.spec.ts -g 真   （在 Claude Code 终端里跑先去掉父会话的 CLAUDECODE、CLAUDE_CODE_* 环境变量）
test('真 Claude Code：在《数之道》那段对话里，中间换成《SVM 大白话讲解》问「中间这篇里拿哪两种豆打比方」，回答是这篇里才有的红豆、绿豆（数之道那篇没有）', async () => {
  test.skip(!process.env.CN_REAL_AI, '真 AI 才跑：CN_REAL_AI=1')
  test.setTimeout(10 * 60_000)
  const run = await launch(files, { CN_AI_MODEL: 'sonnet' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await quickOpen(page, SZD)
    await page.keyboard.press('Meta+j')
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('用一句话说支持向量机是什么')
    await box.press('Enter')
    await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 240_000 })
    await quickOpen(page, SVM)
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
    await expect(seenPage(page)).toHaveAttribute('data-tip', `${SVM}.html`)
    await box.fill('我中间现在开着的这篇里，拿哪两种豆子打比方？只答两个豆子的名字')
    await box.press('Enter')
    const a = chat(page).getByTestId('ai-msg').last().locator('.txt')
    await expect(a).toContainText('红豆', { timeout: 240_000 })
    await expect(a).toContainText('绿豆')
    await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 240_000 })
    console.log('回答：', await a.textContent())
    await expect(chat(page).locator('.um')).toHaveCount(2)
    await page.screenshot({ path: '/private/tmp/canvas-notes-visual/ai-see-follow-real.png' })
  } finally {
    await run.close()
  }
})
