// 梦游对照里的图（task-1wlgb）：CN_SHOTS=<目录> CN_IMG_DIR=<测试图> 时才跑，CN_TAG=before|after 写进文件名，改前用 CN_E2E_MAIN 那一份。
// 样本库照 x7mk6（e2e/fixtures/dream2.ts），「极光」那篇的封面换成一张 1:4 的手机长截图；薄荷（浅）、墨夜（深），窗口 1440 × 900。
// 打开「极光 · 极光预报」那条（补双链）、点开「完整差异」、展开没改的几段，封面那张停在眼前截一张；改后另截点一下看大图。
import { expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, type Running } from './app'
import { AURORA, AURORA_MD, DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'

const DIR = process.env.CN_SHOTS
const TAG = process.env.CN_TAG ?? 'after'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS）')

const VAULT = { ...DREAM2_VAULT, [AURORA]: AURORA_MD.replace('视频 · youtube.com · 剪于', '[视频 · youtube.com](https://www.youtube.com/watch?v=aurora) · 剪于'), '附件/视频/极光/封面.png': process.env.CN_IMG_DIR ? readFileSync(join(process.env.CN_IMG_DIR, 'long-1x4.png')) : '' }
const dtab = (page: Page) => page.locator('[data-testid="dream-tab"]:not([hidden])')
const whole = (page: Page) => dtab(page).getByTestId('dream-whole-diff')

async function shot(run: Running, name: string, img?: Locator) {
  mkdirSync(DIR!, { recursive: true })
  await run.page.waitForTimeout(600)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
  if (img) {
    const box = await img.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * devicePixelRatio)) })
    writeFileSync(join(DIR!, `${name}.boxes.json`), JSON.stringify({ size: [2880, 1800], items: [{ n: 1, box, what: '「极光」那篇的封面（1:4 的手机长截图）' }] }, null, 1))
  }
}

for (const tone of ['light', 'dark'] as const)
  test(`梦游对照里的图 · ${TAG} · ${tone}`, async () => {
    test.setTimeout(300_000)
    const run = await launch(VAULT, { CN_AI_FAKE: '1' }, (vault) => {
      prepareDream2(vault)
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      const f = join(ud, 'settings.json')
      let s: Record<string, unknown> = {}
      try {
        s = JSON.parse(readFileSync(f, 'utf8'))
      } catch {}
      writeFileSync(f, JSON.stringify({ ...s, appearance: { followSystem: false, skin: tone === 'light' ? 'mint' : 'ink' } }))
    })
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      const card = page.getByTestId('dream-card')
      await card.getByRole('button', { name: '立即梦游' }).click()
      await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 120_000 })
      await card.getByRole('button', { name: '查看报告' }).click()
      const panel = page.getByRole('complementary', { name: '梦游报告' })
      await panel.getByTestId('dream-item').filter({ hasText: '极光预报' }).click()
      await expect(dtab(page)).toBeVisible()
      await dtab(page).getByTestId('dream-whole').click()
      await expect(whole(page).locator('.dv-diff')).toBeVisible()
      // 没改的几段折着：一路展开，找到封面那张
      const sc = dtab(page).getByTestId('dream-view')
      const folds = dtab(page).locator('.cm-collapsedLines')
      for (let i = 0; i < 100; i++) {
        if (await folds.count()) {
          await folds.first().click()
          continue
        }
        if (await sc.evaluate((el) => (el.scrollTop + el.clientHeight >= el.scrollHeight - 1 ? true : ((el.scrollTop += el.clientHeight), false)))) break
      }
      const img = whole(page).locator('.cm-image img').first()
      await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth)).toBeTruthy()
      // 回到顶上再只滚到刚好看得见封面
      await sc.evaluate((el) => (el.scrollTop = 0))
      await img.evaluate((e) => e.scrollIntoView({ block: 'nearest' }))
      await shot(run, `dream-${TAG}-${tone}`, img)
      if (TAG === 'after') {
        await img.click()
        await expect(page.getByRole('dialog', { name: '查看大图' }).locator('img')).toBeVisible()
        await shot(run, `dream-bigview-${TAG}-${tone}`)
        await page.keyboard.press('Escape')
      }
    } finally {
      await run.close()
    }
  })
