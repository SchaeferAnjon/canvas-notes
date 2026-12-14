/**
 * 点「AI 正在编辑此笔记」跳到改处（task-qxcub，用户：「能不能做到点圈住的这个地方，就能看到他具体在改这篇文章的哪」）：
 * - 全能模式下 AI 一次改了同一篇的两处：顶上那条写「1/2」，点字那一半中间栏滚到第 1 处、左边 AI 那道竖线亮起来（光在走）；
 *   再按 ↓ 到第 2 处，再点绕回第 1 处，↑ 上一处；
 * - 改完那条写「已修改 2 处 · +N −M · 查看改动 · 撤销」，点字照样跳，「查看改动」开这次提交的对比标签（和历史里点这次提交同一个）；
 * - 右栏步骤行「修改《进度与计划》」点了跳到同一处；
 * - 改的是没开着的一篇：中间栏当前这一格顶上「AI 正在编辑《另一篇》」，点了先打开那篇再跳；开着的是文档、首页、白板、PDF 都一样；
 * - 点「停止」只停，不跳。
 * 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1，「自己改文件」照 Claude Code 用 Edit 直接写盘），真点、真按键。
 */
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { editorText, launch, openNote, pane, sendButton, tabOn } from './app'
import { LECTURE } from './fixtures/pdf'

const para = (i: number, name: string) => `第 ${i} 段：${name}这一周先读论文再动手做实验，周末写一页小结，记下哪里没读懂、下周要问谁。`
const doc = (name: string, swap: Record<number, string> = {}) => `# ${name}\n\n${Array.from({ length: 40 }, (_, k) => swap[k + 1] ?? para(k + 1, name)).join('\n\n')}\n`
const P1 = '第一处改动：这周先补朴素贝叶斯和 SVM 两个模型，再读 ASCERTAIN 的第一层。'
const P2 = '第二处改动：留一验证改成每人留一个视频做测试，用 F1 打分。'
const O1 = '另一篇的第一处：数据集换成 EmoWear，先跑通切窗和算特征。'
const O2 = '另一篇的第二处：分类器先用线性 SVM，参数用网格搜索挑。'
const PLAN = doc('进度与计划')
const PLAN_NEW = doc('进度与计划', { 12: P1, 34: P2 })
const OTHER = doc('另一篇')
const OTHER_NEW = doc('另一篇', { 10: O1, 30: O2 })

const ai = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const gitOut = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, ...args], { encoding: 'utf8' }).trim()
/** 中间栏当前那一格（文档顶上那条在编辑器那一层里，「AI 正在编辑《…》」挂在这一格上） */
const slot = (page: Page) => page.locator('main.center > .cslot:not([hidden])')
const bar = (page: Page) => slot(page).getByTestId('ai-actbar')
const jump = (page: Page) => slot(page).getByTestId('ai-actbar-jump')

async function send(page: Page, text: string) {
  const box = ai(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
}

/** 滚动那一层（编辑器外面的 .body）滚到 top：'bottom' 滚到底 */
async function scrollTo(page: Page, at: 0 | 'bottom') {
  await pane(page)
    .locator('.body')
    .evaluate((el, at) => {
      el.scrollTop = at === 'bottom' ? el.scrollHeight : 0
    }, at)
  await page.waitForTimeout(150)
}
const scrollTop = (page: Page) => pane(page).locator('.body').evaluate((el) => Math.round(el.scrollTop))

/** 含这句的那一行在不在可视区里，AI 那道竖线（跳过来的）挨着它没有 */
async function at(page: Page, text: string): Promise<{ seen: boolean; bar: boolean; comet: boolean }> {
  return pane(page).evaluate((root, text) => {
    const body = root.querySelector<HTMLElement>('.body')!.getBoundingClientRect()
    const line = [...root.querySelectorAll<HTMLElement>('.cm-line')].find((l) => (l.textContent ?? '').includes(text))
    if (!line) return { seen: false, bar: false, comet: false }
    const r = line.getBoundingClientRect()
    const jumps = [...root.querySelectorAll<HTMLElement>('.cm-ai-bar.jump')].filter((b) => b.style.display !== 'none')
    const near = jumps.find((b) => {
      const br = b.getBoundingClientRect()
      return br.top < r.bottom + 4 && br.bottom > r.top - 4 && br.height > 4
    })
    return { seen: r.top >= body.top && r.bottom <= body.bottom, bar: !!near && jumps.length === 1, comet: !!near?.querySelector('.comet') }
  }, text)
}

test('点顶上那条跳到 AI 改的那一处：1/2、↓ 下一处、点了绕回、↑ 上一处；改完「已修改 2 处 · +N −M · 查看改动」；步骤行「修改《…》」跳同一处；改没开着的一篇先打开再跳；点「停止」不跳', async () => {
  const gate = join(mkdtempSync(join(tmpdir(), 'cn-hold-')), '放行')
  const release = () => writeFileSync(gate, '')
  const hold = () => rmSync(gate, { force: true })
  const run = await launch({ '进度与计划.md': PLAN, '周报.md': '# 周报\n\n这周写了组会的稿子。\n', '另一篇.md': OTHER }, { CN_AI_FAKE: '1', CN_FAKE_HOLD: gate })
  const { page, vault } = run
  try {
    await openNote(page, '进度与计划')
    await page.keyboard.press('Meta+j')

    // AI 一次改了两处（第 12 段、第 34 段），写完还在答
    hold()
    await send(page, `自己改文件「进度与计划.md」「${PLAN_NEW}」`)
    await expect.poll(() => editorText(page), { timeout: 15_000 }).toBe(PLAN_NEW)
    // 第 1 处的字长完（第 2 处在屏幕下面，编辑器没画出来）
    await expect(pane(page).locator('.cm-content')).toContainText(P1, { timeout: 8000 })
    await expect(bar(page)).toContainText('AI 正在编辑此笔记')
    await expect(jump(page)).toHaveText('AI 正在编辑此笔记 · 1/2')

    // 点字那一半：滚到第 1 处，左边 AI 竖线亮起来、光在走
    await scrollTo(page, 'bottom')
    expect((await at(page, P1)).seen).toBe(false)
    await jump(page).click()
    await expect.poll(() => at(page, P1), { timeout: 3000 }).toEqual({ seen: true, bar: true, comet: true })
    await expect(jump(page)).toHaveText('AI 正在编辑此笔记 · 1/2')

    // ↓：第 2 处（焦点还在那条上，光标没被挪进正文）
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => at(page, P2), { timeout: 3000 }).toMatchObject({ seen: true, bar: true })
    await expect(jump(page)).toHaveText('AI 正在编辑此笔记 · 2/2')
    // 再点：绕回第 1 处
    await jump(page).click()
    await expect.poll(() => at(page, P1), { timeout: 3000 }).toMatchObject({ seen: true, bar: true })
    await expect(jump(page)).toHaveText('AI 正在编辑此笔记 · 1/2')
    // ↑：上一处（绕到第 2 处）
    await page.keyboard.press('ArrowUp')
    await expect.poll(() => at(page, P2), { timeout: 3000 }).toMatchObject({ seen: true, bar: true })
    await expect(jump(page)).toHaveText('AI 正在编辑此笔记 · 2/2')

    // 答完：「✓ 已修改 2 处 · 查看改动 · 撤销」，点字照样跳（接着下一处）
    release()
    await expect(sendButton(ai(page))).toBeVisible({ timeout: 20_000 })
    await expect(jump(page)).toContainText('已修改 2 处', { timeout: 5000 })
    await expect(bar(page).getByTestId('ai-actbar-diff')).toHaveText('查看改动')
    await expect(bar(page).getByRole('button', { name: '撤销' })).toBeVisible()
    await scrollTo(page, 'bottom')
    await jump(page).click()
    await expect.poll(() => at(page, P1), { timeout: 3000 }).toMatchObject({ seen: true, bar: true })
    // 几处后面跟这次提交的加减行数（和改动卡同一个数），跳过以后再跟第几处
    await expect(jump(page)).toHaveText(/^已修改 2 处 · \+\d+ −\d+ · 1\/2$/)
    // 查看改动：开这次提交的对比标签（标题「进度与计划 · 提交号」，和历史里点这次提交里这篇同一个）
    const hash = gitOut(vault, 'rev-parse', 'HEAD')
    expect(gitOut(vault, 'log', '-1', '--format=%s')).toMatch(/^AI：/)
    await bar(page).getByTestId('ai-actbar-diff').click()
    await expect(tabOn(page)).toHaveText(`进度与计划 · ${hash.slice(0, 7)}`)

    // 右栏步骤行「修改《进度与计划》」：点了回到这篇、跳到同一处（第 1 处）
    const step = ai(page).getByTestId('ai-step').filter({ hasText: '修改《进度与计划》' })
    await expect(step).toHaveAttribute('role', 'button')
    await step.click()
    await expect(tabOn(page)).toHaveText('进度与计划')
    await expect.poll(() => at(page, P1), { timeout: 4000 }).toMatchObject({ seen: true, bar: true })
    await scrollTo(page, 'bottom')
    await step.click()
    await expect.poll(() => at(page, P1), { timeout: 4000 }).toMatchObject({ seen: true, bar: true })

    // 改没开着的一篇：当前这篇（《周报》）顶上「AI 正在编辑《另一篇》」，点了先打开那篇再跳
    await openNote(page, '周报')
    hold()
    await send(page, `自己改文件「另一篇.md」「${OTHER_NEW}」`)
    await expect.poll(() => readFileSync(join(vault, '另一篇.md'), 'utf8'), { timeout: 15_000 }).toBe(OTHER_NEW)
    await expect(bar(page)).toContainText('AI 正在编辑《另一篇》', { timeout: 8000 })
    // 《周报》不是在改的那篇：四边不亮
    await expect(pane(page).getByTestId('ai-acting')).toHaveCount(0)
    await jump(page).click()
    await expect(tabOn(page)).toHaveText('另一篇')
    await expect.poll(() => at(page, O1), { timeout: 5000 }).toMatchObject({ seen: true, bar: true })
    await expect(jump(page)).toContainText('AI 正在编辑此笔记 · 1/2')
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => at(page, O2), { timeout: 3000 }).toMatchObject({ seen: true, bar: true })

    // 点「停止」：只停这一轮，不跳（不滚、不亮竖线）
    await expect(pane(page).locator('.cm-ai-bar.jump')).toHaveCount(0, { timeout: 6000 })
    await scrollTo(page, 0)
    await bar(page).getByRole('button', { name: /停止/ }).click()
    await expect(bar(page)).toContainText(/停止/)
    await page.waitForTimeout(800)
    expect(await scrollTop(page)).toBe(0)
    await expect(pane(page).locator('.cm-ai-bar.jump')).toHaveCount(0)
    release()
    await expect(sendButton(ai(page))).toBeVisible({ timeout: 20_000 })
    await expect(ai(page).getByTestId('ai-msg').last()).toContainText('已停止')
  } finally {
    await run.close()
  }
})

/** ⌘O 打开一个文件（白板以白板看法开、PDF 开阅读页） */
async function quickOpen(page: Page, name: string) {
  await page.keyboard.press('Meta+o')
  await page.keyboard.type(name)
  await page.waitForTimeout(200)
  await page.keyboard.press('Enter')
  await expect(tabOn(page)).toHaveText(new RegExp(`^${name}`))
}

test('中间栏开着首页、白板、PDF 时 AI 改另一篇：这一格顶上照样「AI 正在编辑《另一篇》」，点了打开那篇、跳到第 1 处', async () => {
  const gate = join(mkdtempSync(join(tmpdir(), 'cn-hold-')), '放行')
  const BOARD = '---\ntype: board\n---\n# 组会白板\n\n## 这周\n\n读完 SAGE。\n\n## 下周\n\n跑通切窗。\n'
  const run = await launch({ '另一篇.md': OTHER, '组会白板.md': BOARD, 'Lecture05.pdf': LECTURE }, { CN_AI_FAKE: '1', CN_FAKE_HOLD: gate })
  const { page, vault } = run
  try {
    let cur = OTHER
    // 每一回改另一篇的两段（第 n 段、第 n+20 段），这一回的第 1 处是第 n 段
    const round = async (where: string, n: number, before: () => Promise<void>) => {
      const first = `${where}时改的第一处：第 ${n} 段换了说法。`
      const next = cur.replace(para(n, '另一篇'), first).replace(para(n + 20, '另一篇'), `${where}时改的第二处：第 ${n + 20} 段也换了。`)
      expect(next).not.toBe(cur)
      await before()
      rmSync(gate, { force: true })
      await send(page, `自己改文件「另一篇.md」「${next}」`)
      await expect.poll(() => readFileSync(join(vault, '另一篇.md'), 'utf8'), { timeout: 15_000 }).toBe(next)
      // 这一格顶上照样出那条（和文档顶上同一个样子），四边不亮
      await expect(bar(page)).toContainText('AI 正在编辑《另一篇》', { timeout: 10_000 })
      await expect(slot(page).getByTestId('ai-acting')).toHaveCount(0)
      await jump(page).click()
      await expect(tabOn(page)).toHaveText('另一篇')
      await expect.poll(() => at(page, first), { timeout: 6000 }).toMatchObject({ seen: true, bar: true })
      await expect(jump(page)).toHaveText('AI 正在编辑此笔记 · 1/2')
      writeFileSync(gate, '')
      await expect(sendButton(ai(page))).toBeVisible({ timeout: 20_000 })
      cur = readFileSync(join(vault, '另一篇.md'), 'utf8')
    }
    // 首页（刚打开软件，中间只有首页）
    await expect(tabOn(page)).toHaveText('首页')
    await page.keyboard.press('Meta+j')
    await round('首页', 6, async () => {})
    // 白板
    await round('白板', 8, async () => {
      await quickOpen(page, '组会白板')
      await expect(slot(page).locator('[data-testid="doc-board"], [data-testid="board"]').first()).toBeVisible()
    })
    // PDF
    await round('PDF', 12, async () => {
      await quickOpen(page, 'Lecture05')
      await expect(slot(page).locator('section.pdfpane')).toBeVisible()
    })
  } finally {
    await run.close()
  }
})
