/**
 * 交付图（task-f4tbd 旧旁支改成新写法）。只在截图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深湖（不给是天青）。平时跳过。
 * migrate-before：打开含 3 节旧旁支的那篇，标题下问一次；migrate-after：点了「改成新写法」，旁支卡片和底部「撤销」；
 * migrate-badge：点回答里那句后面的小标，就地开出能接着问的那一块。
 */
import { expect, test, type Locator } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, openNote, pane, type Running } from './app'
import { NOTE, OLD } from './fixtures/side-migrate'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
const tone = DARK ? 'dark' : 'light'
const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
}

async function shot(run: Running, name: string, marks: Locator[] = []) {
  await run.page.waitForTimeout(500)
  const f = join(DIR!, `boxes-${tone}.json`)
  const all = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
  all[name] = []
  for (const m of marks) {
    const b = (await m.first().boundingBox())!
    all[name].push([b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2)))
  }
  writeFileSync(f, JSON.stringify(all))
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}-${tone}.png`), Buffer.from(b64, 'base64'))
}

test('旧旁支改成新写法的交付图', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [NOTE]: OLD }, { CN_AI_FAKE: '1' }, look)
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1280, 820))
    await openNote(page, '线代笔记')
    const doc = pane(page)
    const hint = doc.locator('[data-part="旧旁支提示"]')
    await expect(hint).toBeVisible()
    await shot(run, 'migrate-before', [hint, doc.locator('.cm-line', { hasText: '旁支：为什么垂直时是 0' })])
    // 窄窗口：一句话折行，按钮和 × 不挤掉
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(900, 820))
    await shot(run, 'migrate-narrow', [hint])
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1280, 820))
    await hint.getByRole('button', { name: '改成新写法' }).click()
    const cards = doc.locator('[data-sidecard]')
    await expect(cards).toHaveCount(2)
    await shot(run, 'migrate-after', [cards.first(), page.getByTestId('toast-stack')])
    await doc.locator('.badge').first().click()
    const side = doc.getByRole('region', { name: '旁支' })
    await expect(side).toBeVisible()
    await side.scrollIntoViewIfNeeded()
    await shot(run, 'migrate-badge', [doc.locator('.asked').first(), side])
  } finally {
    await run.close()
  }
})
