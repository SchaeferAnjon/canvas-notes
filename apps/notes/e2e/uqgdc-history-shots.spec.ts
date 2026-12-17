/**
 * 历史的交付对照图（task-uqgdc）：和 iPad 截图同一份样本库（apps/apple/scripts/make-history-vault.mjs，三天 9 次提交、留一处没提交的改动），
 * 软件的钟定在 2026-11-25 23:30，天青（浅）/ 深湖（深），B 浮岛书桌。截右栏历史、AI 那次的对比标签。
 * 只在截交付图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深色。平时跳过。改前的构建（488091f36）也能跑这一份（没有「恢复此版本」时那一张不截）。
 */
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, rail, type Running } from './app'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')

const MAKE = join(__dirname, '../../apple/scripts/make-history-vault.mjs')

async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `mac-${name}-${DARK ? 'dark' : 'light'}.png`), Buffer.from(b64, 'base64'))
}

test('历史和对比标签（对照 iPad）', async () => {
  const run = await launch({}, { CN_E2E_NOW: '2026-11-25T23:30:00' }, (vault) => {
    // 换成样本库（带三天的提交）；留一处没提交的改动，launch 提交的「样本」下面再撤掉
    execFileSync('node', [MAKE, vault, '--dirty'])
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
  })
  const { page, vault } = run
  try {
    execFileSync('git', ['-C', vault, 'reset', '-q', '--soft', 'HEAD~1'])
    execFileSync('git', ['-C', vault, 'reset', '-q'])
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await page.keyboard.press('Meta+o')
    await page.keyboard.type('Lecture05 笔记')
    await page.waitForTimeout(300)
    await page.keyboard.press('Enter')
    await rail(page).getByRole('button', { name: '历史' }).click()
    const hist = page.getByRole('complementary', { name: '历史' })
    await expect(hist.getByTestId('history-commit').first()).toBeVisible()
    await shot(run, 'history-list')
    const ai = hist.getByTestId('history-commit').filter({ hasText: '补了 3 处双链' })
    await ai.locator('.ch').click()
    await ai.getByRole('listitem').first().click()
    await expect(page.locator('[data-testid="diff-tab"]:not([hidden]) .dv-fh')).toBeVisible()
    await shot(run, 'history-diff')
  } finally {
    await run.close()
  }
})
