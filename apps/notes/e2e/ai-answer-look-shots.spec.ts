// AI 回答排版和出图（task-5rk3i）交付页的截图：同一段 SVM 回答（照用户给的验收目标图打的那段，e2e/fixtures/svm-answer.ts），
// 右栏 AI（380 宽）、AI 占满整个窗口、插进文档以后三处，浅色薄荷、深色松林各一套。假 AI 照原样吐（CN_FAKE_SCRIPT），窗口不上屏（CN_E2E=1）。
// 平时跳过：CN_SHOTS=<目录> [CN_SHOT_TAG=修前|修后] npx playwright test e2e/ai-answer-look-shots.spec.ts
// 修前图拿开发版编好的那一份跑同一个脚本：CN_E2E_MAIN=<开发版>/out/main/index.js
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running } from './app'
import { FIG_ANSWER, MATH_ANSWER } from './fixtures/svm-answer'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(5 * 60_000)

const NOTE = '机器学习/SVM 复习.md'
const BODY = '# SVM 复习\n\n间隔、支持向量、软间隔、核函数。这一篇记上课没听懂的地方。\n\n上课说「路宽是 2/‖w‖」，没想明白为什么要最小化 ‖w‖。\n'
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
  await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
}

/** 窗口截一张（capturePage，两倍像素） */
async function winShot(run: Running, file: string, clip?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c ?? undefined)).toPNG().toString('base64'), clip ?? null)
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

for (const [tone, skinName] of [
  ['light', 'mint'],
  ['dark', 'pine'],
] as const) {
  test(`回答排版截图（${tone}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const tmp = mkdtempSync(join(tmpdir(), 'cn-5rk3i-'))
    const script = join(tmp, 'script.json')
    writeFileSync(
      script,
      JSON.stringify([
        { say: '讲讲软间隔', steps: [{ say: MATH_ANSWER }] },
        { say: '讲讲支持向量机', steps: [{ say: FIG_ANSWER }] },
      ]),
    )
    const run = await launch({ [NOTE]: BODY }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, skin(skinName))
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await page.waitForTimeout(300)
      await openNote(page, 'SVM 复习')
      await openAi(page)
      await ask(page, '讲讲软间隔')
      const col = page.locator('.win .dcol').filter({ has: page.getByTestId('dtab-ai') })
      const msgs = chat(page).locator('.msgs')
      // 右栏 380 宽：从回答开头、「第四步」那里各截一屏
      const shotCol = async (name: string, head: string) => {
        await msgs.evaluate((el, h) => {
          const t = [...el.querySelectorAll<HTMLElement>('.md-h, h2, h3')].find((x) => x.textContent?.includes(h))
          if (t) el.scrollTop += t.getBoundingClientRect().top - el.getBoundingClientRect().top - 12
        }, head)
        const b = (await col.boundingBox())!
        await winShot(run, name, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) })
      }
      const w = await col.evaluate((el) => el.getBoundingClientRect().width)
      console.log(`右栏宽 ${w}`)
      await shotCol(`右栏-上-${TAG}-${tone}.png`, '第三步')
      await shotCol(`右栏-下-${TAG}-${tone}.png`, '第四步')

      // AI 占满整个窗口
      await page.locator('.dhead:has([data-testid="dtab-ai"]) .maxbtn').click()
      await page.waitForTimeout(500)
      console.log('占满', JSON.stringify(await msgs.evaluate((el) => {
        const cs = getComputedStyle(el)
        const md = el.querySelector('.md')!.getBoundingClientRect()
        const p = el.querySelector<HTMLElement>('.md .md-p')!
        return { w: el.getBoundingClientRect().width, fs: cs.fontSize, pl: cs.paddingLeft, pr: cs.paddingRight, mdL: md.left, mdW: md.width, pFs: getComputedStyle(p).fontSize, pLh: getComputedStyle(p).lineHeight, parentW: el.parentElement!.getBoundingClientRect().width, elL: el.getBoundingClientRect().left }
      })))
      await shotCol(`占满-上-${TAG}-${tone}.png`, '第三步')
      await shotCol(`占满-下-${TAG}-${tone}.png`, '第四步')
      await page.locator('.dhead:has([data-testid="dtab-ai"]) .maxbtn').click()
      await page.waitForTimeout(500)

      // 插进文档：写成 AI 块
      const last = chat(page).getByTestId('ai-msg').last()
      await last.hover()
      await last.getByRole('button', { name: '插进文档' }).click()
      await page.waitForTimeout(800)
      const center = page.locator('main.center')
      const shotDoc = async (name: string, head: string) => {
        await center.locator('.cm-scroller').evaluate((el, h) => {
          const t = [...el.querySelectorAll<HTMLElement>('.cm-line')].find((x) => x.textContent?.includes(h))
          if (t) el.scrollTop += t.getBoundingClientRect().top - el.getBoundingClientRect().top - 40
        }, head)
        const b = (await center.boundingBox())!
        await winShot(run, name, { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) })
      }
      await shotDoc(`笔记-上-${TAG}-${tone}.png`, '第三步')
      await shotDoc(`笔记-下-${TAG}-${tone}.png`, '第四步')
    } finally {
      await run.close()
    }
  })
}
