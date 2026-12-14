// AI 的图存到哪（task-009pm）交付页的截图：同一张图（SVM 的马路），三个场景，浅色薄荷、深色松林各一套。
// 1. 对话挂着《Emo-14 皮肤电 笔记》、开着记笔记：记进去以后左栏文件树里那张图在哪、右栏图头上写不写存到了哪；
// 2. 首页的对话（没挂笔记）点「保存到库」：存进哪个文件夹。
// 平时跳过：CN_SHOTS=<目录> [CN_SHOT_TAG=修前|修后] npx playwright test e2e/009pm-fig-place-shots.spec.ts
// 修前图拿开发版编好的那一份跑同一个脚本：CN_E2E_MAIN=<开发版>/out/main/index.js
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, leftView, openAi, openNote, type Running, sendButton } from './app'
import { FIG_ANSWER } from './fixtures/svm-answer'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(5 * 60_000)

const DIR = '情绪识别 Emo'
const NOTE = `${DIR}/Emo-14 皮肤电 笔记.md`
const FILES: Record<string, string> = {
  [`${DIR}/Emo-01 实验设计.md`]: '# Emo-01 实验设计\n\n被试 12 人。\n',
  [`${DIR}/Emo-02 数据预处理.md`]: '# Emo-02 数据预处理\n\n去基线。\n',
  [`${DIR}/Emo-13 加速度.md`]: '# Emo-13 加速度\n\n三轴加速度。\n',
  [NOTE]: '# Emo-14 皮肤电 笔记\n\n皮肤电全程和单段视频对比。\n',
  '收件箱/随手记.md': '# 随手记\n\n下周交报告。\n',
}
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function skin(name: string) {
  return (v: string) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: name, frame: 'b' } }))
  }
}

async function ask(page: Page, q: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  const n = await chat(page).getByTestId('ai-msg').count()
  await box.fill(q)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg')).toHaveCount(n + 1)
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
  return chat(page).getByTestId('ai-msg').last()
}

async function winShot(run: Running, file: string, clip?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c ?? undefined)).toPNG().toString('base64'), clip ?? null)
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

/** 左栏「文件」展开到 folder（点那一行的箭头） */
async function treeOpen(page: Page, folder: string) {
  await leftView(page, '文件')
  const row = page.locator(`aside.side [role="treeitem"][data-path="${folder}"]`)
  await expect(row).toBeVisible()
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
  await page.waitForTimeout(600)
}

const box = async (page: Page, sel: string) => {
  const b = (await page.locator(sel).first().boundingBox())!
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(Math.min(b.height, 900 - b.y)) }
}

for (const [tone, skinName] of [
  ['light', 'mint'],
  ['dark', 'pine'],
] as const) {
  test(`图存到哪截图（${tone}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const script = join(mkdtempSync(join(tmpdir(), 'cn-009pm-')), 'script.json')
    writeFileSync(script, JSON.stringify([{ say: '讲讲支持向量机', steps: [{ say: FIG_ANSWER }] }]))
    // 1. 挂着笔记、记笔记开着
    let run = await launch(FILES, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, skin(skinName))
    try {
      const { page, app } = run
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await openNote(page, 'Emo-14 皮肤电 笔记')
      await openAi(page)
      await chat(page).getByRole('switch', { name: '记笔记' }).click()
      const msg = await ask(page, '讲讲支持向量机')
      const fig = msg.getByTestId('ai-fig')
      await fig.scrollIntoViewIfNeeded()
      await page.waitForTimeout(2500)
      await treeOpen(page, DIR)
      await fig.hover({ position: { x: 4, y: 100 } })
      await winShot(run, `${TAG}-记笔记-整窗-${tone}.png`)
      await winShot(run, `${TAG}-记笔记-文件树-${tone}.png`, await box(page, 'aside.side'))
      // 图头：鼠标在图上（头上那条出来、不悬停在哪一颗上）；再悬停存在哪那一颗看提示
      const f = (await fig.boundingBox())!
      const clip = { x: Math.round(f.x) - 8, y: Math.round(f.y) - 8, width: Math.round(f.width) + 16, height: 120 }
      await fig.hover({ position: { x: 4, y: 100 } })
      await winShot(run, `${TAG}-记笔记-图头-${tone}.png`, clip)
      const where = fig.getByTestId('ai-fig-where')
      if (await where.count()) {
        await where.hover()
        await page.waitForTimeout(800)
        await winShot(run, `${TAG}-记笔记-图头悬停-${tone}.png`, { ...clip, height: 150 })
      }
    } finally {
      await run.close()
    }

    // 2. 首页的对话（没挂笔记）点「保存到库」
    run = await launch(FILES, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, skin(skinName))
    try {
      const { page, app } = run
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await openAi(page)
      const msg = await ask(page, '讲讲支持向量机')
      const fig = msg.getByTestId('ai-fig')
      await fig.hover({ position: { x: 120, y: 12 } })
      await fig.getByRole('button', { name: '保存到库' }).click()
      await expect(fig).toHaveAttribute('data-saved', /\.html$/)
      const saved = (await fig.getAttribute('data-saved'))!
      await treeOpen(page, saved.slice(0, saved.lastIndexOf('/')))
      await fig.hover({ position: { x: 4, y: 100 } })
      await winShot(run, `${TAG}-没挂笔记-整窗-${tone}.png`)
      await winShot(run, `${TAG}-没挂笔记-文件树-${tone}.png`, await box(page, 'aside.side'))
      const f = (await fig.boundingBox())!
      await fig.hover({ position: { x: 4, y: 100 } })
      await winShot(run, `${TAG}-没挂笔记-图头-${tone}.png`, { x: Math.round(f.x) - 8, y: Math.round(f.y) - 8, width: Math.round(f.width) + 16, height: 120 })
    } finally {
      await run.close()
    }
  })
}
