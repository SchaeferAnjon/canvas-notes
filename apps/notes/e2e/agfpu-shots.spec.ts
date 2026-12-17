// 清单第 63 条（task-agfpu）交付页的 Mac 对照图：设置 › 个性化里记忆为空时那一行和记忆页（「尚无记忆」），改「记住敏感话题」以后底下那一句
// （iPad 照它做），AI 对话的发送键。窗口 1440 × 900，主题和 iPad 截图同一套（浅色天青、深色深湖）。窗口不上屏（CN_E2E=1）。
// 平时跳过：CN_SHOTS=<目录> npx playwright test e2e/agfpu-shots.spec.ts；修前截图用开发版编好的那份：CN_E2E_MAIN=<那份 out/main/index.js>
import { expect, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running } from './app'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOTS_TAG ?? '修后'
test.skip(!SHOTS, '截交付图才跑：CN_SHOTS=<目录>')
test.setTimeout(4 * 60_000)

async function winShot(run: Running, file: string) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

for (const [tone, skin] of [
  ['light', 'sky'],
  ['dark', 'petrol'],
] as const) {
  test(`个性化记忆为空、改开关以后那一句、发送键（${tone}）`, async () => {
    const run = await launch({ '冰岛旅游.md': '# 冰岛旅游\n\n冬天去看极光。\n' }, {}, (v) => {
      const ud = join(v, '..', 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page, app } = run
    try {
      mkdirSync(SHOTS!, { recursive: true })
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await page.waitForTimeout(300)
      const dlg = page.getByRole('dialog', { name: '设置' })
      await page.keyboard.press('Meta+,')
      await dlg.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
      await expect(dlg.getByTestId('personal-page')).toBeVisible()
      await dlg.locator('[data-row="memSens"]').scrollIntoViewIfNeeded()
      await dlg.locator('[data-row="memSens"]').getByRole('switch').click()
      await expect(page.getByTestId('settings-toast')).toBeVisible()
      await winShot(run, `mac-${TAG}-63-3-toggled-${tone}.png`)
      await dlg.getByTestId('pz-mem-manage').click()
      await expect(dlg.getByTestId('pz-memory-page')).toBeVisible()
      await winShot(run, `mac-${TAG}-63-4-empty-list-${tone}.png`)
      await page.keyboard.press('Escape')
      await expect(dlg).toBeHidden()
      await openNote(page, '冰岛旅游')
      await openAi(page)
      const box = page.getByRole('complementary', { name: 'AI 对话' }).getByRole('textbox', { name: '问 AI' })
      await box.fill('冰岛几月去好？')
      await winShot(run, `mac-${TAG}-63-1-send-${tone}.png`)
    } finally {
      await run.close()
    }
  })
}
