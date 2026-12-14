/**
 * 梦游界面重新设计（task-k0v8u）交付页的动图：真软件在样本库（e2e/fixtures/dream205.ts）上假 AI 梦游一晚，像用户一样点，
 * 一边点一边每 120 毫秒截一帧（窗口 1440×900，16:10，界面风格 A、薄荷主题）。只在 CN_GIF=<目录> 时跑，帧存 <目录>/<场景>/，ffmpeg 在外面拼。
 * 每帧同时记下报告里会变的数（未处理几条、已处理几条），证明截到的是在动。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView, type Running } from './app'
import { DREAM205_LAST, prepareDream205 } from './fixtures/dream205'

const DIR = process.env.CN_GIF ?? ''
test.skip(!DIR, '录动图才跑：CN_GIF=<目录>')
test.setTimeout(6 * 60_000)

function recorder(run: Running, scene: string) {
  const dir = join(DIR, scene)
  mkdirSync(dir, { recursive: true })
  const log: { f: string; t: number; count: string | null; done: string | null }[] = []
  let on = true
  let k = 0
  const t0 = Date.now()
  const loop = (async () => {
    while (on) {
      const at = Date.now()
      const [jpg, count, done] = await Promise.all([
        run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).resize({ width: 1280 }).toJPEG(90).toString('base64')),
        run.page.getByTestId('dream-count').textContent({ timeout: 30 }).catch(() => null),
        run.page.getByTestId('dream-done-head').textContent({ timeout: 30 }).catch(() => null),
      ])
      const f = `f${String(k++).padStart(4, '0')}.jpg`
      writeFileSync(join(dir, f), Buffer.from(jpg, 'base64'))
      log.push({ f, t: Date.now() - t0, count, done })
      const wait = 120 - (Date.now() - at)
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    }
  })()
  return async () => {
    on = false
    await loop
    writeFileSync(join(dir, 'frames.json'), JSON.stringify(log, null, 1))
  }
}

const pause = (page: Page, ms: number) => page.waitForTimeout(ms)

test('交付页动图：收下收走、冲突编辑到时间线、创建词条、生长', async () => {
  const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }, (v) => {
    prepareDream205(v)
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'mint', frame: 'a' }, dream: { auto: false, folders: ['收件箱', '阅读', '剪藏', '周记', '项目', '生活', '写作'] } }))
  })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    const head = page.getByTestId('dream-head')

    // ---------- 1. 现在梦游 → 查看报告 → 双链 ⌘↵ 收下：收走、计数变、0.7 秒到下一条 ----------
    await page.getByRole('button', { name: '首页', exact: true }).first().click()
    const card = page.getByTestId('dream-card')
    let stop = recorder(run, 'g1-take')
    await pause(page, 600)
    await card.getByRole('button', { name: '立即梦游' }).click()
    await expect(card.getByRole('button', { name: '查看报告' })).toBeVisible({ timeout: 90_000 })
    await pause(page, 900)
    await card.getByRole('button', { name: '查看报告' }).click()
    await pause(page, 1200)
    await panel.locator('[data-testid="dream-item"][data-group="link"]').first().click()
    await pause(page, 1600)
    await page.keyboard.press('Meta+Enter')
    await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
    await pause(page, 2200)
    await panel.getByTestId('dream-done-head').click()
    await pause(page, 1500)
    await stop()

    // ---------- 2. 冲突：编辑没跟着改的那句、保存 → 提示条「时间线」 ----------
    stop = recorder(run, 'g2-clash')
    await panel.locator('[data-testid="dream-item"][data-group="clash"]').first().click()
    await pause(page, 1500)
    await page.getByTestId('dream-edit').click()
    await pause(page, 500)
    const input = page.getByTestId('dream-edit-input')
    await input.fill('')
    await input.pressSequentially('先用地面气象站的数据跑基线，站点数据已下好。', { delay: 40 })
    await pause(page, 600)
    await input.press('Enter')
    await expect(page.getByTestId('toast')).toContainText('已保存')
    await pause(page, 1200)
    await page.getByTestId('toast').getByRole('button', { name: '时间线' }).click()
    await pause(page, 5000)
    await stop()

    // ---------- 3. 词条：预览 → 创建词条 → 待定那条冒出来 ----------
    await leftView(page, '梦游报告')
    stop = recorder(run, 'g3-entry')
    await panel.locator('[data-testid="dream-item"][data-group="entry"]').first().click()
    await pause(page, 1800)
    await page.getByTestId('dream-entry-preview').getByTestId('dream-cite').first().click()
    await pause(page, 1600)
    await page.keyboard.press('Escape')
    await pause(page, 400)
    await head.getByTestId('dream-change-bar').locator('[data-act="accept"]').click()
    await pause(page, 2500)
    await panel.locator('[data-testid="dream-item"][data-group="unsure"]').last().scrollIntoViewIfNeeded()
    await pause(page, 1500)
    await stop()

    // ---------- 4. 生长：图从头长一遍 ----------
    stop = recorder(run, 'g4-growth')
    await leftView(page, '生长')
    await pause(page, 9000)
    await stop()
  } finally {
    await run.close()
  }
})
