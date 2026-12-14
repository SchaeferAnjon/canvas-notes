/**
 * AI 对话出的图「新」的小圆点（task-009pm，大哥替用户定、挂在 task-o45xb 的决定下面）：不套梦游那四处提示，只做两样：
 * 1. 文件树里 AI 新出的图（存进库的、全能模式自己写的 .html）带同一个小圆点（梦游可视化那一套，dream/viz-new.ts），打开过就没了；
 * 2. 回答里的图卡、全能模式改动卡下面那张图，头上写存在哪个文件夹，点了在左栏「文件」里定位。
 * 一律无头（CN_E2E=1）、编的样本库、假 AI 照原样吐（CN_FAKE_SCRIPT）。截图：CN_SHOTS=<目录> [CN_SHOT_TAG=修前|修后]（修前拿开发版编好的那份：CN_E2E_MAIN）
 */
import { expect, type Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, leftView, openAi, openNote, type Running, sendButton, tabOn } from './app'
import { FIG_ANSWER } from './fixtures/svm-answer'

test.setTimeout(240_000)

const DIR = '情绪识别 Emo'
const NOTE = `${DIR}/Emo-14 皮肤电 笔记.md`
const QUIZ = '<!doctype html><html><head><meta charset=utf-8><title>皮肤电小测</title></head><body><p>皮肤电小测</p></body></html>'
const FILES: Record<string, string> = {
  [`${DIR}/Emo-01 实验设计.md`]: '# Emo-01 实验设计\n\n被试 12 人。\n',
  [NOTE]: '# Emo-14 皮肤电 笔记\n\n皮肤电全程和单段视频对比。\n',
}
const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
const AFTER = !process.env.CN_E2E_MAIN
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const row = (page: Page, path: string) => page.locator(`aside.side [role="treeitem"][data-path="${path}"]`)
const dot = (page: Page, path: string) => row(page, path).getByTestId('ft-viz-new')

function skin(name: string) {
  return (v: string) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: name, frame: 'b' } }))
  }
}

async function start(skinName?: string): Promise<Running> {
  const script = join(mkdtempSync(join(tmpdir(), 'cn-009pm-new-')), 'script.json')
  writeFileSync(
    script,
    JSON.stringify([
      { say: '讲讲支持向量机', steps: [{ say: FIG_ANSWER }] },
      { say: '做个小测', steps: [{ bash: `printf '%s' '${QUIZ}' > '${DIR}/皮肤电小测.html'` }, { say: '做好了，在《皮肤电小测》。' }] },
    ]),
  )
  const run = await launch(FILES, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, skinName ? skin(skinName) : undefined)
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(run.page, 'Emo-14 皮肤电 笔记')
  await openAi(run.page)
  return run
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

/** 左栏「文件」展开到这个文件夹 */
async function treeOpen(page: Page, folder: string) {
  await leftView(page, '文件')
  await expect(row(page, folder)).toBeVisible()
  if ((await row(page, folder).getAttribute('aria-expanded')) !== 'true') await row(page, folder).click()
}

async function winShot(run: Running, file: string, clip?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c ?? undefined)).toPNG().toString('base64'), clip ?? null)
  mkdirSync(SHOTS!, { recursive: true })
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}
const sideBox = async (page: Page) => {
  const b = (await page.locator('aside.side').first().boundingBox())!
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(Math.min(b.height, 900 - b.y)) }
}

test.describe('AI 出的图：文件树「新」的小圆点', () => {
  test.skip(!AFTER, '修前那份只拿来截图')

  test('存进库的图：文件树里带小圆点，打开过就没了', async () => {
    const run = await start()
    const { page, vault } = run
    try {
      const fig = (await ask(page, '讲讲支持向量机')).getByTestId('ai-fig')
      await fig.hover({ position: { x: 120, y: 12 } })
      await fig.getByRole('button', { name: '保存到库' }).click()
      const path = `${DIR}/SVM 的马路.html`
      await expect.poll(() => existsSync(join(vault, path))).toBe(true)
      await treeOpen(page, DIR)
      await expect(row(page, path)).toBeVisible()
      await expect(dot(page, path)).toHaveCount(1)
      await expect(dot(page, path)).toHaveAttribute('aria-label', '未读')
      // 旁边的笔记没有点
      await expect(dot(page, NOTE)).toHaveCount(0)
      // 打开：中间开这张图，小圆点没了
      await row(page, path).click()
      await expect(tabOn(page)).toHaveText('SVM 的马路')
      await expect(dot(page, path)).toHaveCount(0)
    } finally {
      await run.close()
    }
  })

  test('全能模式自己写进库的 .html：文件树里也带小圆点；改动卡下面那张图头上写存在哪、点了定位；在中间打开以后点没了', async () => {
    const run = await start()
    const { page, vault } = run
    try {
      const msg = await ask(page, '做个小测')
      const path = `${DIR}/皮肤电小测.html`
      expect(existsSync(join(vault, path))).toBe(true)
      await expect(msg.getByTestId('ai-change')).toContainText('皮肤电小测.html')
      const fig = msg.getByTestId('ai-fig')
      await fig.hover({ position: { x: 120, y: 12 } })
      const where = fig.getByTestId('ai-fig-where')
      await expect(where).toHaveText(DIR)
      await expect(where).toHaveAttribute('data-path', path)
      await leftView(page, '最近')
      await where.click()
      await expect(row(page, path)).toBeVisible()
      await expect(row(page, path)).toHaveClass(/\bring\b/)
      await expect(dot(page, path)).toHaveCount(1)
      // AI 改的那篇笔记不算图，没有点
      await expect(dot(page, NOTE)).toHaveCount(0)
      await fig.hover({ position: { x: 120, y: 12 } })
      await fig.getByRole('button', { name: '在中间打开' }).click()
      await expect(tabOn(page)).toHaveText('皮肤电小测')
      await expect(dot(page, path)).toHaveCount(0)
    } finally {
      await run.close()
    }
  })
})

test.describe('截图', () => {
  test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
  for (const [tone, skinName] of [
    ['light', 'mint'],
    ['dark', 'pine'],
  ] as const)
    test(`新的小圆点截图（${tone}）`, async () => {
      const run = await start(skinName)
      const { page, vault } = run
      try {
        const fig = (await ask(page, '讲讲支持向量机')).getByTestId('ai-fig')
        await fig.hover({ position: { x: 120, y: 12 } })
        await fig.getByRole('button', { name: '保存到库' }).click()
        await expect.poll(() => existsSync(join(vault, `${DIR}/SVM 的马路.html`))).toBe(true)
        await ask(page, '做个小测')
        await treeOpen(page, DIR)
        await page.waitForTimeout(800)
        await winShot(run, `${TAG}-文件树-${tone}.png`, await sideBox(page))
        await winShot(run, `${TAG}-整窗-${tone}.png`)
      } finally {
        await run.close()
      }
    })
})
