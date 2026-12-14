/**
 * 交付页截图（task-qxcub 点「AI 正在编辑此笔记」跳到改处）：浅色、深色各一套，假 AI 一次改《进度与计划》两处。
 * 修后：改的时候「1/2」、点了竖线亮起那一刻、↓ 第 2 处、改完「已修改 2 处 · 查看改动 · 撤销」、查看改动开的对比、
 * 步骤行「修改《进度与计划》」悬停、改别的篇时「AI 正在编辑《另一篇》」。
 * 修前（CN_E2E_MAIN 指向开发版编好的那份）：同样的几步，只截那时有的样子。
 * 中间栏开着首页、白板、PDF 时 AI 改另一篇：这一格顶上「AI 正在编辑《能跑的数据集》」（第二个测试）。
 */
// 平时跳过：CN_SHOTS=<目录> [CN_SHOT_TAG=修前|修后] [CN_E2E_MAIN=<开发版 out/main/index.js>] npx playwright test e2e/qxcub-shots.spec.ts
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, pane, type Running, sendButton, tabOn, openNote } from './app'
import { LECTURE } from './fixtures/pdf'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
const BEFORE = TAG === '修前'
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(5 * 60_000)

const WEEKS = ['补两个模型', '读 ASCERTAIN 第一层', '跑通 EmoWear 切窗', '算特征', '留一验证', '写方法一节', '和导师对一遍', '画结果图', '改第二稿', '准备组会', '读相关工作', '补实验']
const para = (i: number) => `第 ${i} 周：${WEEKS[(i - 1) % WEEKS.length]}。先读论文再动手，周末写一页小结，记下哪里没读懂、下周要问谁。`
const doc = (swap: Record<number, string> = {}) => `# 进度与计划\n\n${Array.from({ length: 30 }, (_, k) => swap[k + 1] ?? para(k + 1)).join('\n\n')}\n`
const P1 = '第 9 周：先补朴素贝叶斯和 SVM 两个模型，再读 ASCERTAIN 的第一层，只回答四个问题。'
const P2 = '第 24 周：留一验证改成每人留一个视频做测试，用 F1 打分，0.5 是瞎猜。'
const PLAN = doc()
const PLAN_NEW = doc({ 9: P1, 24: P2 })
const OTHER = '# 能跑的数据集\n\n## EmoWear\n\n可穿戴，49 人。\n\n## ASCERTAIN\n\n58 人，看视频。\n'
const OTHER_NEW = '# 能跑的数据集\n\n## EmoWear\n\n可穿戴，49 人，先用它跑通。\n\n## ASCERTAIN\n\n58 人，看视频，留一验证。\n'

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function skin(name: string) {
  return (v: string) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: name, frame: 'b' } }))
  }
}

async function send(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
}

async function shot(run: Running, file: string, wait = 500, clip?: { x: number; y: number; width: number; height: number }) {
  if (wait) await run.page.waitForTimeout(wait)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c ?? undefined)).toPNG().toString('base64'), clip ?? null)
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

/** 中间栏顶上那一块（小条和标题那几行），放大看小条 */
async function barClip(page: Page) {
  const b = (await pane(page).boundingBox())!
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: 150 }
}

async function scrollBottom(page: Page) {
  await pane(page)
    .locator('.body')
    .evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
  await page.waitForTimeout(200)
}

for (const [tone, skinName] of [
  ['浅色', 'mint'],
  ['深色', 'pine'],
] as const) {
  test(`AI 正在编辑跳到改处截图（${tone}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const gate = join(mkdtempSync(join(tmpdir(), 'cn-hold-')), '放行')
    const run = await launch({ '进度与计划.md': PLAN, '能跑的数据集.md': OTHER, '周报.md': '# 周报\n\n这周写了组会的稿子。\n' }, { CN_AI_FAKE: '1', CN_FAKE_HOLD: gate }, skin(skinName))
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await openNote(page, '进度与计划')
      await page.keyboard.press('Meta+j')
      await send(page, `自己改文件「进度与计划.md」「${PLAN_NEW}」`)
      await expect(page.locator('main.center > .cslot:not([hidden])').getByTestId('ai-actbar')).toContainText('AI 正在编辑此笔记', { timeout: 15_000 })
      await expect(pane(page).locator('.cm-content')).toContainText(P1, { timeout: 8000 })
      await page.waitForTimeout(1500)
      await shot(run, `${TAG}-1-正在改-${tone}.png`)
      await shot(run, `${TAG}-1-正在改-小条-${tone}.png`, 0, await barClip(page))
      if (!BEFORE) {
        const jump = page.locator('main.center > .cslot:not([hidden])').getByTestId('ai-actbar-jump')
        await scrollBottom(page)
        await jump.click()
        // 竖线亮起那一刻：从上往下长、光在走
        await shot(run, `${TAG}-2-竖线亮起-${tone}.png`, 250)
        await page.waitForTimeout(1500)
        await shot(run, `${TAG}-2b-第1处-${tone}.png`, 0)
        await page.keyboard.press('ArrowDown')
        await shot(run, `${TAG}-3-第2处-${tone}.png`, 350)
      }
      writeFileSync(gate, '')
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 20_000 })
      await expect(page.locator('main.center > .cslot:not([hidden])').getByTestId('ai-actbar')).toContainText(BEFORE ? '已修改' : '已修改 2 处', { timeout: 5000 })
      await page.mouse.move(10, 890)
      await shot(run, `${TAG}-4-改完-${tone}.png`, 700)
      await shot(run, `${TAG}-4-改完-小条-${tone}.png`, 0, await barClip(page))
      if (!BEFORE) {
        await page.locator('main.center > .cslot:not([hidden])').getByTestId('ai-actbar-diff').click()
        await expect(tabOn(page)).toContainText('进度与计划 · ')
        await page.mouse.move(10, 890)
        await shot(run, `${TAG}-6-查看改动-${tone}.png`, 1200)
      }
      // 右栏步骤行「修改《进度与计划》」：悬停
      const step = chat(page).getByTestId('ai-step').filter({ hasText: '修改《进度与计划》' })
      await step.hover()
      const sb = (await chat(page).boundingBox())!
      const st = (await step.boundingBox())!
      await shot(run, `${TAG}-5-步骤行悬停-${tone}.png`, 300, { x: Math.round(sb.x), y: Math.max(0, Math.round(st.y) - 120), width: Math.round(sb.width), height: 220 })
      if (!BEFORE) {
        // 对比标签在前面：点步骤行先回到这篇再跳
        await step.click()
        await expect(tabOn(page)).toHaveText('进度与计划')
        await shot(run, `${TAG}-5b-点步骤行跳到第1处-${tone}.png`, 400)
      }

      // 改别的篇：当前开着《周报》，AI 改《能跑的数据集》
      await openNote(page, '周报')
      rmSync(gate, { force: true })
      await send(page, `自己改文件「能跑的数据集.md」「${OTHER_NEW}」`)
      await page.waitForTimeout(BEFORE ? 2500 : 0)
      if (!BEFORE) await expect(page.locator('main.center > .cslot:not([hidden])').getByTestId('ai-actbar')).toContainText('AI 正在编辑《能跑的数据集》', { timeout: 15_000 })
      await shot(run, `${TAG}-7-改别的篇-${tone}.png`, 800)
      await shot(run, `${TAG}-7-改别的篇-小条-${tone}.png`, 0, await barClip(page))
      if (!BEFORE) {
        await page.locator('main.center > .cslot:not([hidden])').getByTestId('ai-actbar-jump').click()
        await expect(tabOn(page)).toHaveText('能跑的数据集')
        await shot(run, `${TAG}-8-打开再跳-${tone}.png`, 300)
      }
      writeFileSync(gate, '')
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 20_000 })
    } finally {
      await run.close()
    }
  })
}

/** 中间栏当前那一格顶上一块（小条） */
async function slotClip(page: Page) {
  const b = (await page.locator('main.center > .cslot:not([hidden])').boundingBox())!
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: 150 }
}

for (const [tone, skinName] of [
  ['浅色', 'mint'],
  ['深色', 'pine'],
] as const) {
  test(`首页、白板、PDF 上「AI 正在编辑《…》」截图（${tone}）`, async () => {
    test.skip(BEFORE, '修前没有')
    mkdirSync(SHOTS!, { recursive: true })
    const gate = join(mkdtempSync(join(tmpdir(), 'cn-hold-')), '放行')
    const BOARD = '---\ntype: board\n---\n# 组会白板\n\n## 这周\n\n读完 SAGE。\n\n## 下周\n\n跑通切窗。\n'
    const run = await launch({ '能跑的数据集.md': OTHER, '组会白板.md': BOARD, 'Lecture05.pdf': LECTURE }, { CN_AI_FAKE: '1', CN_FAKE_HOLD: gate }, skin(skinName))
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await page.keyboard.press('Meta+j')
      let n = 0
      for (const [where, open] of [
        ['首页', null],
        ['白板', '组会白板'],
        ['PDF', 'Lecture05'],
      ] as const) {
        if (open) {
          await page.keyboard.press('Meta+o')
          await page.keyboard.type(open)
          await page.waitForTimeout(200)
          await page.keyboard.press('Enter')
          await expect(tabOn(page)).toHaveText(new RegExp(`^${open}`))
          await page.waitForTimeout(1500)
        }
        rmSync(gate, { force: true })
        n++
        await send(page, `自己改文件「能跑的数据集.md」「${OTHER.replace('可穿戴，49 人。', `可穿戴，49 人，第 ${n} 回改。`)}」`)
        await expect(page.locator('main.center > .cslot:not([hidden])').getByTestId('ai-actbar')).toContainText('AI 正在编辑《能跑的数据集》', { timeout: 15_000 })
        await page.mouse.move(10, 890)
        await shot(run, `${TAG}-9-${where}上的小条-${tone}.png`, 800)
        await shot(run, `${TAG}-9-${where}上的小条-放大-${tone}.png`, 0, await slotClip(page))
        writeFileSync(gate, '')
        await expect(sendButton(chat(page))).toBeVisible({ timeout: 20_000 })
      }
    } finally {
      await run.close()
    }
  })
}

const LONG = '情绪识别论文第二轮实验的进度与计划和组会要讲的几件事情汇总'
for (const [tone, skinName] of [
  ['浅色', 'mint'],
  ['深色', 'pine'],
] as const) {
  test(`白板顶上那条和右上角按钮截图（${tone}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const gate = join(mkdtempSync(join(tmpdir(), 'cn-hold-')), '放行')
    const BOARD = '---\ntype: board\n---\n# 组会白板\n\n## 这周\n\n读完 SAGE。\n\n## 下周\n\n跑通切窗。\n'
    const run = await launch({ '组会白板.md': BOARD, [`${LONG}.md`]: `# ${LONG}\n\n第一段。\n` }, { CN_AI_FAKE: '1', CN_FAKE_HOLD: gate }, skin(skinName))
    const { page, app } = run
    const cslot = () => page.locator('main.center > .cslot:not([hidden])')
    try {
      await page.keyboard.press('Meta+o')
      await page.keyboard.type('组会白板')
      await page.waitForTimeout(200)
      await page.keyboard.press('Enter')
      await expect(tabOn(page)).toHaveText('组会白板')
      await page.keyboard.press('Meta+j')
      for (const [what, said, msg] of [
        ['白板自己的', 'AI 正在改这块白板', `自己改文件「组会白板.md」「${BOARD}\n## 再下周\n\n写方法一节。\n」`],
        ['改别的篇', 'AI 正在', `自己改文件「${LONG}.md」「# ${LONG}\n\n第一段，改了。\n」`],
      ] as const) {
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
        rmSync(gate, { force: true })
        await send(page, msg)
        await expect(cslot().getByTestId('ai-actbar')).toContainText(said, { timeout: 15_000 })
        for (const w of [1440, 1200, 960]) {
          await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 900), w)
          await page.mouse.move(5, 895)
          await page.waitForTimeout(900)
          const b = (await cslot().boundingBox())!
          await shot(run, `${TAG}-10-白板顶上-${what}-${w}-${tone}.png`, 0, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: 90 })
        }
        writeFileSync(gate, '')
        await expect(sendButton(chat(page))).toBeVisible({ timeout: 20_000 })
        // 这一轮收尾那条收掉再开下一轮
        await expect(cslot().getByTestId('ai-actbar')).toHaveCount(0, { timeout: 12_000 })
      }
    } finally {
      await run.close()
    }
  })
}
