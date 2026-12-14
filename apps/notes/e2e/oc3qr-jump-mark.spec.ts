// task-oc3qr：点链接跳到一篇笔记里的一块，左边闪的那道竖线（insert-flash.ts）要贴着被链接的那一块。
// 0.5.23 用户截图：AI 回答里点「进度与计划」，竖线离正文左边隔一大段（不贴内容），
// 而且从表格第一行一直拉到下一个标题，少了被链接的标题和表头，多了表下面那段话和下一个标题。
// 根因：中间栏按 ⌘+ 放大是 CSS zoom，竖线的 top、height 用的是屏幕像素，写进放大的那层里又被放大一次，
// 离文档顶越远偏得越多、越长越拉长（100% 时不偏）。所以这里 100% 和放大后都量。
// 这里用 getBoundingClientRect 量：竖线上下沿和被链接那块的上下沿差 2 像素以内，左边贴着正文（同引用块那道竖线），
// 那块在视口上方三分之一，闪完淡掉。表格（多行单元格）、图片、公式块、长文中间那一节；AI 回答里的链接、文档里的 [[双链]]、链到标题的、链到几行的都走一遍。
import { expect, test, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAi, openNote, pane, tabOn, type Running } from './app'
import { shotPart, shotTone, shotWindow } from './shots'
import { solidPng } from './fixtures/png'

const para = (s: string, n = 1) => Array.from({ length: n }, (_, i) => `${s}（第 ${i + 1} 段）：先把材料读一遍，再按问题去原文里找对应的地方，找到了就记下页码和原话，方便以后回头查。`).join('\n\n')

const PLAN = [
  '# 进度与计划',
  '',
  para('开头', 4),
  '',
  '## 已有材料',
  '',
  '| 篇 | 状态 |',
  '| --- | --- |',
  '| ASCERTAIN | 读完<br>写了笔记<br>还差图 |',
  '| DEAP | 读了一半 |',
  '',
  '![示意图](附件/图.png)',
  '',
  para('材料', 2),
  '',
  '$$',
  'E = \\sum_{i=1}^{n} w_i x_i',
  '$$',
  '',
  '## 读论文第一层：四个问题',
  '',
  '| 问题 | 在 ASCERTAIN 里去哪找 |',
  '| --- | --- |',
  '| 任务是什么 | 摘要第一段<br>引言第二段 |',
  '| 用什么数据 | 第 3 节「数据采集」 |',
  '| 怎么评价 | 第 5 节<br>表 2<br>图 4 |',
  '| 结论能不能信 | 讨论和局限 |',
  '',
  '表下面这段话：先照这张表把四个问题答完，再读第二层。',
  '',
  '## 进度日志',
  '',
  para('日志', 6),
  '',
].join('\n')

const IMG = [
  '# 图片一节',
  '',
  para('开头', 3),
  '',
  '![前面的图](附件/宽图.png)',
  '',
  '| 项 | 值 |',
  '| --- | --- |',
  '| 采样 | 128 Hz<br>每窗 30 秒 |',
  '',
  '## 实验装置',
  '',
  '![装置图](附件/图.png)',
  '',
  '装置下面这段话。',
  '',
  '## 后面一节',
  '',
  para('后面', 6),
  '',
].join('\n')

const MATH = [
  '# 公式一节',
  '',
  para('开头', 3),
  '',
  '$$',
  'a^2 + b^2 = c^2',
  '$$',
  '',
  '## 损失函数',
  '',
  '$$',
  '\\mathcal{L} = -\\frac{1}{N}\\sum_{i=1}^{N} \\Big( y_i \\log \\hat{y}_i',
  '+ (1 - y_i) \\log (1 - \\hat{y}_i) \\Big)',
  '$$',
  '',
  '公式下面这段话。',
  '',
  '## 后面一节',
  '',
  para('后面', 6),
  '',
].join('\n')

const LONG = ['# 长文', '', para('前面', 40), '', '## 中间这节', '', '中间这节的第一段，链接指的就是这一段。', '', para('后面', 40), ''].join('\n')

const LINKS = [
  '# 链接',
  '',
  '表格那节：[[进度与计划#读论文第一层：四个问题]]',
  '',
  '图片那节：[[图片一节#实验装置]]',
  '',
  '公式那节：[[公式一节#损失函数]]',
  '',
  '长文中间：[[长文#中间这节]]',
  '',
].join('\n')

const files = {
  '进度与计划.md': PLAN,
  '图片一节.md': IMG,
  '公式一节.md': MATH,
  '长文.md': LONG,
  '链接.md': LINKS,
  '附件/图.png': solidPng(480, 300, [90, 140, 120]),
  '附件/宽图.png': solidPng(900, 260, [120, 110, 160]),
}

/** 那几行在文件里是第几行到第几行（1 起），给「链到几行」用 */
const linesOf = (md: string, first: string, last: string) => {
  const ls = md.split('\n')
  return { from: ls.findIndex((l) => l.includes(first)) + 1, to: ls.findIndex((l) => l.includes(last)) + 1 }
}
const TABLE_L = linesOf(PLAN, '## 读论文第一层', '| 结论能不能信')

/** AI 回答里的链接：假 AI 照 CN_FAKE_SCRIPT 说这一段 */
const ANSWER = [
  '[进度与计划](进度与计划.md#读论文第一层：四个问题) 里那张表就是照这一层做的。',
  '',
  `- 几行：[表那几行](进度与计划.md#L${TABLE_L.from}-L${TABLE_L.to})`,
  '- 图片：[[图片一节#实验装置]]',
  '- 公式：[公式那节](公式一节.md#损失函数)',
  '- 长文：[[长文#中间这节]]',
].join('\n')

/** 被链接的那一块：.cm-content 下从含 first 的那一个到含 last 的那一个（含首尾），合起来的上下沿；正文左边 */
async function target(page: Page, first: string, last: string) {
  return pane(page)
    .locator('.cm-content')
    .evaluate(
      (el, [first, last]) => {
        const kids = [...el.children] as HTMLElement[]
        const has = (k: HTMLElement, s: string) => (k.textContent ?? '').includes(s) || !!k.querySelector(`img[alt="${s}"]`) || (k.querySelector('.katex-mathml annotation')?.textContent ?? '').includes(s)
        const a = kids.findIndex((k) => has(k, first))
        const b = kids.findIndex((k, i) => i >= a && has(k, last))
        if (a < 0 || b < 0) return null
        const rs = kids.slice(a, b + 1).map((k) => k.getBoundingClientRect())
        return { top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)), left: el.getBoundingClientRect().left }
      },
      [first, last] as const,
    )
}

const bar = (page: Page) => pane(page).locator('.cm-flashbar:not([hidden])')
const barRect = (page: Page) => bar(page).evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
/** 中间栏看得见的那一截（滚的是 .cm-editor 外面那层） */
const viewport = (page: Page) =>
  pane(page)
    .locator('.cm-editor')
    .evaluate((ed) => {
      let s: HTMLElement | null = ed.parentElement
      while (s && !(s.scrollHeight > s.clientHeight && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement
      const r = (s ?? ed).getBoundingClientRect()
      return { top: r.top, height: r.height }
    })

type Case = { name: string; note: string; first: string; last: string }
const CASES: Record<string, Case> = {
  table: { name: '表格', note: '进度与计划', first: '读论文第一层：四个问题', last: '结论能不能信' },
  img: { name: '图片', note: '图片一节', first: '实验装置', last: '装置图' },
  math: { name: '公式', note: '公式一节', first: '损失函数', last: '\\Big)' },
  long: { name: '长文', note: '长文', first: '中间这节', last: '中间这节的第一段' },
}

/** 竖线贴着那一块：上下沿差 2 以内；竖线在正文左边外侧，离正文 4 到 8（app.css：左沿在正文左边外 8，放大时跟着放大）；那块在视口上方三分之一 */
async function expectMark(page: Page, c: Case, label: string, zoom = 1) {
  await expect(tabOn(page)).toHaveText(c.note)
  await expect(bar(page)).toBeVisible()
  // 等滚动、表格和图片量准（标题跳转有一秒的找补）
  await page.waitForTimeout(500)
  const t = await target(page, c.first, c.last)
  const b = await barRect(page)
  const v = await viewport(page)
  const got = { label, bar: { top: b.top, bottom: b.bottom, left: b.left, right: b.right }, target: t, viewport: v }
  console.log(JSON.stringify(got))
  expect(t, label).not.toBeNull()
  expect.soft(Math.abs(b.top - t!.top), `${label} 上沿 ${JSON.stringify(got)}`).toBeLessThanOrEqual(2)
  expect.soft(Math.abs(b.bottom - t!.bottom), `${label} 下沿 ${JSON.stringify(got)}`).toBeLessThanOrEqual(2)
  expect.soft(b.right, `${label} 竖线在正文左边外侧`).toBeLessThanOrEqual(t!.left)
  expect.soft(t!.left - b.right, `${label} 竖线贴着正文 ${JSON.stringify(got)}`).toBeLessThanOrEqual(8 * zoom)
  expect.soft(t!.left - b.right, `${label} 竖线不压字 ${JSON.stringify(got)}`).toBeGreaterThanOrEqual(4)
  expect.soft(t!.top - v.top, `${label} 在视口上方三分之一 ${JSON.stringify(got)}`).toBeGreaterThanOrEqual(0)
  expect.soft(t!.top - v.top, `${label} 在视口上方三分之一 ${JSON.stringify(got)}`).toBeLessThanOrEqual(v.height / 3 + 2)
}

async function askAi(run: Running) {
  const { page } = run
  await openNote(page, '链接')
  await openAi(page)
  const chat = page.getByRole('complementary', { name: 'AI 对话' })
  const ta = chat.getByRole('textbox', { name: '问 AI' })
  await ta.fill('跳到那几块')
  await ta.press('Enter')
  const msg = chat.getByTestId('ai-msg').last()
  await expect(msg).toContainText('长文', { timeout: 15_000 })
  return msg
}

const back = async (page: Page) => {
  await page.getByTestId('tab-list').locator(':scope > .tab').filter({ hasText: '链接' }).click()
  await expect(tabOn(page)).toHaveText('链接')
}

async function start() {
  const script = join(test.info().outputDir, 'script.json')
  require('node:fs').mkdirSync(test.info().outputDir, { recursive: true })
  writeFileSync(script, JSON.stringify([{ say: '跳到那几块', steps: [{ say: ANSWER }] }]))
  return launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script })
}

test('AI 回答里的链接：⌘点跳到表格、图片、公式、长文中间那一节，竖线贴着那一块；链到几行的也贴着', async () => {
  const run = await start()
  const { page } = run
  try {
    const msg = await askAi(run)
    const cite = (s: string | RegExp) => msg.locator('a.cite', { hasText: s }).first()
    await cite('读论文第一层').click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.table!, 'AI 链接 · 表格那节')
    await back(page)
    await cite('表那几行').click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.table!, 'AI 链接 · 表那几行')
    await back(page)
    await cite('实验装置').click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.img!, 'AI 链接 · 图片那节')
    await back(page)
    await cite('公式那节').click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.math!, 'AI 链接 · 公式那节')
    await back(page)
    await cite('中间这节').click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.long!, 'AI 链接 · 长文中间')
  } finally {
    await run.close()
  }
})

test('文档里的 [[双链]]：⌘点跳过去，竖线贴着那一块；闪完淡掉', async () => {
  const run = await start()
  const { page } = run
  try {
    await openNote(page, '链接')
    const wl = (s: string) => pane(page).locator('.cm-wikilink', { hasText: s }).first()
    for (const [k, s] of [['table', '进度与计划'], ['img', '图片一节'], ['math', '公式一节'], ['long', '长文']] as const) {
      await wl(s).click({ modifiers: ['Meta'] })
      await expectMark(page, CASES[k]!, `双链 · ${CASES[k]!.name}`)
      if (k === 'long') {
        // 闪完淡掉：1.6 秒后淡出，2 秒后竖线收起
        await expect(bar(page)).toHaveCount(0, { timeout: 3000 })
      }
      if (k !== 'long') await back(page)
    }
  } finally {
    await run.close()
  }
})

/** 菜单「显示 › 放大」：鼠标停在中间的文档上按 ⌘+ 走的就是它（pane-zoom.spec.ts 同一个点法） */
async function zoomCenter(run: Running, times: number) {
  const { page } = run
  const b = (await pane(page).locator('.cm-content').boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + 40)
  for (let i = 0; i < times; i++)
    await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!.submenu!.items.find((i) => i.label === '放大')!.click())
  const want = [1, 1.1, 1.25, 1.5][times]!
  await expect.poll(() => pane(page).locator('.cm-content').evaluate((e) => e.currentCSSZoom)).toBeCloseTo(want, 3)
  return want
}

test('中间栏放大到 125%（用户的样子）：AI 回答里的链接、[[双链]]、链到几行的跳过去，竖线照样贴着那一块；链接指着中间正开着的那篇，单点也一样', async () => {
  const run = await start()
  const { page } = run
  try {
    await openNote(page, '链接')
    const z = await zoomCenter(run, 2)
    const msg = await askAi(run)
    const cite = (s: string) => msg.locator('a.cite', { hasText: s }).first()
    await cite('读论文第一层').click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.table!, '125% · AI 链接 · 表格那节', z)
    await back(page)
    await cite('表那几行').click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.table!, '125% · AI 链接 · 表那几行', z)
    await back(page)
    await cite('公式那节').click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.math!, '125% · AI 链接 · 公式那节', z)
    await back(page)
    const wl = pane(page).locator('.cm-wikilink', { hasText: '长文' }).first()
    await wl.click({ modifiers: ['Meta'] })
    await expectMark(page, CASES.long!, '125% · 双链 · 长文中间', z)

    // 中间开着《进度与计划》、滚回顶上，AI 回答里单点指着它的链接：中间滚过去、闪（here.ts → openCite）
    await page.getByTestId('tab-list').locator(':scope > .tab').filter({ hasText: '进度与计划' }).click()
    await expect(tabOn(page)).toHaveText('进度与计划')
    await expect(bar(page)).toHaveCount(0, { timeout: 3000 })
    await pane(page).locator('.cm-editor').evaluate((ed) => ed.closest('.body')!.scrollTo({ top: 0 }))
    await cite('读论文第一层').click()
    await expectMark(page, CASES.table!, '125% · 中间正开着 · 单点', z)
  } finally {
    await run.close()
  }
})

// 交付截图（CN_SHOTS=<目录> 才跑；CN_SHOT_TONE=dark 深色；CN_E2E_MAIN 指着修前那份就是修前）：中间栏放大一档（110%），表格、图片、公式三篇，跳过去正闪着时截中间栏
test('截图：表格、图片、公式三篇跳过去时的竖线', async () => {
  test.skip(!process.env.CN_SHOTS, '只在截交付图时跑')
  const run = await start()
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await shotTone(page)
    await openNote(page, '链接')
    await zoomCenter(run, 1)
    const msg = await askAi(run)
    for (const [k, s] of [['table', '读论文第一层'], ['img', '实验装置'], ['math', '公式那节']] as const) {
      await msg.locator('a.cite', { hasText: s }).first().click({ modifiers: ['Meta'] })
      await expect(tabOn(page)).toHaveText(CASES[k]!.note)
      await page.waitForTimeout(500)
      await shotPart(page.locator('main.center'), `jump-${k}`)
      if (k === 'table') await shotWindow(run, 'window-table')
      await back(page)
    }
  } finally {
    await run.close()
  }
})
