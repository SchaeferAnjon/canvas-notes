// AI 回答里的加粗是 600（2026-12-14 用户定「卡里加粗用 600」，task-8nwdq，家族一致）：画布笔记右栏 AI 回答正文的加粗是 <b>，
// 字重来自 @cn/design/notes.css 的 `b, strong { font-weight: 600 }`（本来就是 600，这条守着别回到浏览器默认的 700）；ParaRead 的 styles/base.css 写同一条。
// 截交付图：CN_SHOTS=<目录> [CN_SHOT_TAG=修前|修后] npx playwright test e2e/answer-bold.spec.ts（不给 CN_SHOTS 只量字重）
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, sendButton } from './app'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
const ANSWER = '**一句话**：这里说的是 **深度网络**，要看好几分钟的信号。\n\n- **窗口**：一次看完整段\n- 参数多，放不进手环'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function skin(name: string) {
  return (v: string) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: name, frame: 'b' } }))
  }
}

for (const [tone, skinName] of [
  ['light', 'mint'],
  ['dark', 'pine'],
] as const) {
  test(`AI 回答里的加粗是 600（${tone}）`, async () => {
    const script = join(mkdtempSync(join(tmpdir(), 'cn-bold-')), 'script.json')
    writeFileSync(script, JSON.stringify([{ say: '讲讲加粗', steps: [{ say: ANSWER }] }]))
    const run = await launch({ '随手记.md': '# 随手记\n\n一段字。\n' }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, skin(skinName))
    try {
      const { page, app } = run
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await openAi(page)
      const box = chat(page).getByRole('textbox', { name: '问 AI' })
      await box.fill('讲讲加粗')
      await box.press('Enter')
      await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
      const msg = chat(page).getByTestId('ai-msg').last()
      const bold = msg.locator('.txt b, .txt strong').first()
      await expect(bold).toHaveText('一句话')
      expect(await bold.evaluate((e) => getComputedStyle(e).fontWeight)).toBe('600')
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true })
        await page.waitForTimeout(500)
        const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
        writeFileSync(join(SHOTS, `cn-chat-${TAG}-${tone}.png`), Buffer.from(b64, 'base64'))
      }
    } finally {
      await run.close()
    }
  })
}
