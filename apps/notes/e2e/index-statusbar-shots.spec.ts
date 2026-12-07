// 交付截图：导入一个样本 Obsidian 库以后底栏建搜索索引那一项（2026-11-26 用户：「这个新建索引的时候呢，可以放在我们底部的导航栏里面，这样你可以看到进度。」）。
// 只在给了 CN_SHOTS 时跑；A 照 VS Code、B 浮岛书桌各截一张整窗、一张底栏，点开的详情再截一张（改以前的版本点了是到设置，截到的是设置页）。
// CN_SHOTS=<目录> npx playwright test e2e/index-statusbar-shots.spec.ts（CN_SHOT_TONE=dark 换深色松林）
import { expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch } from './app'
import { makeObsidianBig } from './fixtures/obsidian-big'
import { shotPart, shotWindow } from './shots'

test.skip(!process.env.CN_SHOTS, '只在截交付图时跑')

for (const f of ['a', 'b'] as const) {
  test(`导入样本库以后底栏的建索引那一项（${f.toUpperCase()}）`, async () => {
    test.setTimeout(15 * 60_000)
    const src = join(mkdtempSync(join(tmpdir(), 'cn-idx-shots-')), '样本Obsidian库')
    makeObsidianBig(src, { notes: 900, images: 120, pdfs: 60 })
    const run = await launch({ '收件箱/欢迎.md': '# 欢迎\n\n新建的库。\n' }, { CN_IMPORT_DIR: src, CN_AI_FAKE: '1' }, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: process.env.CN_SHOT_TONE === 'dark' ? 'pine' : 'mint', frame: f, winBg: 'aurora' }, editor: { semantic: true } }))
    })
    const { page } = run
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      // 等打开库那一阵的索引建完，再导入
      await expect.poll(() => page.evaluate(() => window.cnSearch.status().then((s) => s.phase)), { timeout: 120_000 }).toBe('ready')
      await page.keyboard.press('Meta+k')
      await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('导入旧笔记')
      await page.getByRole('option', { name: /导入旧笔记…/ }).click()
      const sheet = page.getByRole('dialog', { name: '导入旧笔记' })
      await sheet.getByRole('button', { name: /^Markdown文件夹/ }).click()
      await sheet.getByRole('button', { name: /^导入\d+篇$/ }).click()
      await expect(sheet.getByTestId('import-result')).toBeVisible({ timeout: 10 * 60_000 })
      await page.keyboard.press('Escape')
      const job = page.locator('footer.status .bi.job').first()
      await expect(job).toBeVisible({ timeout: 60_000 })
      // 数字走一阵再截
      await page.waitForTimeout(6000)
      await shotWindow(run, `index-${f}-window`)
      await shotPart(page.locator('footer.status'), `index-${f}-bar`)
      await job.click()
      await page.waitForTimeout(600)
      await shotWindow(run, `index-${f}-clicked`)
    } finally {
      await run.close()
    }
  })
}
