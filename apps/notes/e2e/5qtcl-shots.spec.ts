// 回答头只显示用户自己的指令和记忆（task-5qtcl）交付页的截图：窗口 1440 × 900（两倍像素），浅色薄荷，窗口不上屏（CN_E2E=1）。
// 两个库：「只有内置」（没写自定义指令、没有记忆、提示词都没改）和「自己的」（自定义指令 1 段、记忆 1 条、改过的「讲解的写法」）；
// 每个库问一句，拍回答头收起和打开；再拍设置 › 个性化「内置提示词」那一组。
// 平时跳过：CN_SHOTS=<目录> CN_SHOT_TAG=修前|修后 npx playwright test e2e/5qtcl-shots.spec.ts
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running, sendButton } from './app'
import { EXPLAIN_RULE, textHash } from '../src/shared/prompts'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(3 * 60_000)

const NOTE = { '第 3 周 支持向量机.md': '# 第 3 周 支持向量机\n\n间隔最大化、支持向量、软间隔。\n' }
const OWN = {
  ...NOTE,
  '.canvas-notes/AI/自定义指令.md': '用中文回答，先说结论。\n',
  '.canvas-notes/AI/提示词/讲解的写法.md': EXPLAIN_RULE.replace('先用一个日常的比方讲清它在干什么，', '先用一个日常的比方讲清它在干什么，比方最好来自打篮球，'),
  '.canvas-notes/AI/设置.json': JSON.stringify({ prompts: { explain: { base: textHash(EXPLAIN_RULE), at: Date.now() } } }, null, 2) + '\n',
  '.canvas-notes/AI/记忆.md': '- 考试是 1月15日 <!-- 2026-12-01 · 对话《首页》 -->\n',
}
const ANSWER = '**结论：**间隔最大化就是在两类点之间修一条最宽的马路，路中间那条线就是分界线。'

const prep = (v: string) => {
  const ud = join(v, '..', 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'mint', frame: 'b' } }))
}

async function shot(run: Running, file: string, box?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(400)
  const clip = box ? { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) } : null
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c ?? undefined)).toPNG().toString('base64'), clip)
  writeFileSync(join(SHOTS!, `${TAG}-${file}.png`), Buffer.from(b64, 'base64'))
}

const dlg = (page: Page) => page.getByRole('dialog', { name: '设置' })
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = async (l: Locator) => (await l.boundingBox())!

for (const [name, files] of [
  ['只有内置', NOTE],
  ['自己的', OWN],
] as const) {
  test(`回答头、个性化内置提示词（${name}）`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cn-5qtcl-shots-'))
    const script = join(dir, 'script.json')
    writeFileSync(script, JSON.stringify([{ say: '用大白话讲讲间隔最大化', steps: [{ say: ANSWER }] }]))
    const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, prep)
    const { page, app } = run
    try {
      mkdirSync(SHOTS!, { recursive: true })
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await page.waitForTimeout(300)
      await openNote(page, '第 3 周 支持向量机')
      await openAi(page)
      const input = chat(page).getByRole('textbox', { name: '问 AI' })
      await input.fill('用大白话讲讲间隔最大化')
      await input.press('Enter')
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
      const col = page.locator('.win .dcol').filter({ has: page.getByTestId('dtab-ai') })
      await shot(run, `回答头收起-${name}`, await box(col))
      if (await chat(page).getByTestId('ai-used').count()) {
        await chat(page).getByTestId('ai-used').last().click()
        await expect(chat(page).getByTestId('ai-used-pop')).toBeVisible()
        await shot(run, `回答头打开-${name}`, await box(col))
        await page.keyboard.press('Escape')
      }
      if (name === '自己的') {
        await page.keyboard.press('Meta+,')
        await dlg(page).getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
        await expect(dlg(page).getByTestId('personal-page')).toBeVisible()
        await shot(run, '个性化')
        const grph = dlg(page).getByTestId('personal-page').locator('.sa-grph').filter({ hasText: '内置提示词' })
        await grph.evaluate((e) => {
          e.scrollIntoView({ block: 'start' })
          let s = e.parentElement
          while (s && s.scrollHeight <= s.clientHeight) s = s.parentElement
          if (s) s.scrollTop -= 40
        })
        const head = await box(grph)
        const card = await box(dlg(page).locator('[data-row="prompts"]'))
        await shot(run, '内置提示词', { x: card.x - 16, y: head.y - 12, width: card.width + 32, height: card.y + card.height - head.y + 24 })
      }
    } finally {
      await run.close()
    }
  })
}
