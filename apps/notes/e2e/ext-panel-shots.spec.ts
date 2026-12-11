/**
 * 交付页的图（task-d0gek 丙线）：「⋯ › 插件」里几个用户插件那几行，浅色、深色各一张。修前修后同一个测试、同一个窗口大小：
 *   CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures/all CN_SHOTS_DIR=<文件夹> npx playwright test e2e/ext-panel-shots.spec.ts
 * 没给这两个就跳过。
 */
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, webMore } from './app'
import { pickImport } from './fake-chrome-data'

const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const DIR = process.env.CN_SHOTS_DIR
/** ChatGPT、Adobe Acrobat、Claude、PrintFriendly：要了下载、历史、书签这些的 */
const PICK = ['hehggadaopoacecdllhhajmbjkdcmajg', 'efaidnbmnnnibpcajpcglclefindmkaj', 'fcoeoabgfenejglbffodgkkbkcdhcgfn', 'ohlencieiipommannpdfcmfdpjjmeolj']

test.skip(!FIX || !existsSync(FIX) || !DIR, '没有 CN_EXT_FIXTURES / CN_SHOTS_DIR：跳过')

for (const tone of ['light', 'dark'] as const) {
  test(`插件面板里的几行（${tone}）`, async () => {
    mkdirSync(DIR!, { recursive: true })
    const chrome = mkdtempSync(join(tmpdir(), 'cn-shot-chrome-'))
    writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
    mkdirSync(join(chrome, 'Default', 'Extensions'), { recursive: true })
    for (const d of readdirSync(FIX!)) {
      const id = d.slice(0, 32)
      if (!PICK.includes(id)) continue
      mkdirSync(join(chrome, 'Default', 'Extensions', id), { recursive: true })
      execFileSync('cp', ['-cR', join(FIX!, d), join(chrome, 'Default', 'Extensions', id, d.slice(33) + '_0')])
    }
    // 浅色薄荷、深色松林（跟着系统换浅深时的那两套），B 浮岛书桌（默认）
    const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome }, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'light' ? 'mint' : 'pine', frame: 'b' } }))
    })
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      await webMore(page, '插件')
      const panel = page.getByRole('dialog', { name: '插件' })
      await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
      await pickImport(page)
      await expect(page.locator('.toast-cn')).toContainText('导入了', { timeout: 120_000 })
      const list = panel.getByRole('list', { name: '插件列表' })
      await expect(list.getByRole('listitem')).toHaveCount(PICK.length)
      await list.getByRole('listitem').first().scrollIntoViewIfNeeded()
      await list.evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.waitForTimeout(600)
      writeFileSync(join(DIR!, `panel-${tone}.png`), await panel.screenshot())
    } finally {
      await run.close()
      rmSync(chrome, { recursive: true, force: true })
    }
  })
}
