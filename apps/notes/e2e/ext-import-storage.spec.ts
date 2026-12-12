/**
 * 从 Chrome 导入就像 Chrome 重开一次（task-16jb3）：插件在 Chrome 里存的东西（chrome.storage）一起搬过来，插件不把自己当成刚装上。
 * 油猴看自己存的版本号、PrintFriendly 看自己存的「介绍页看过了」：以前导入后存储是空的，油猴开「已更新」页、PrintFriendly 开注册页。
 * 先在一个软件里导入一次（存储是空的，两页会开），把它们写下的存储放进假 Chrome 资料夹，当作「Chrome 里用过」；
 * 另开一个新软件（新的设置目录）从这个假 Chrome 导入：一页都不开，存储搬过来了。
 *
 * 跑法：CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures/all npx playwright test e2e/ext-import-storage.spec.ts（没有就跳过：真包只在本机）
 */
import { expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, rmRoot, webMore } from './app'

const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const IDS = ['dhdgffkkebhmkfjojejmpbldmpobfkfo', 'ohlencieiipommannpdfcmfdpjjmeolj'] // 油猴、PrintFriendly
test.skip(!FIX || !existsSync(FIX) || !IDS.every((id) => readdirSync(FIX).some((d) => d.startsWith(id + '-'))), '没有 CN_EXT_FIXTURES（油猴、PrintFriendly 真包）：跳过')
test.setTimeout(10 * 60_000)

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const tabs = (page: Page) => web(page).getByRole('tablist', { name: '标签页' }).getByRole('tab')

/** 照用户的路：⋯ › 插件 › 从 Chrome 导入（有勾选清单就全选） */
async function importAll(page: Page) {
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  await webMore(page, '插件')
  await page.getByRole('dialog', { name: '插件' }).getByRole('button', { name: '从 Chrome 导入' }).click()
  const dlg = page.getByRole('dialog', { name: '从 Chrome 导入扩展程序' })
  const done = page.locator('.toast-cn', { hasText: '导入了' })
  await expect(dlg.or(done).first()).toBeVisible({ timeout: 120_000 })
  if (await dlg.isVisible()) {
    const all = dlg.getByRole('checkbox', { name: '全选' })
    if (!(await all.isChecked())) await all.click()
    await dlg.getByRole('button', { name: /^导入 \d+ 个$/ }).click()
  }
  await expect(done).toBeVisible({ timeout: 120_000 })
  await page.keyboard.press('Escape')
}

test('从 Chrome 导入：插件存的设置一起搬过来，油猴、PrintFriendly 不再各开一页，油猴按钮图标取得到', async () => {
  const chrome = mkdtempSync(join(tmpdir(), 'cn-import-storage-'))
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
  mkdirSync(join(chrome, 'Default'), { recursive: true })
  writeFileSync(join(chrome, 'Default', 'Preferences'), '{}')
  for (const id of IDS) {
    const dir = readdirSync(FIX!).find((d) => d.startsWith(id + '-'))!
    mkdirSync(join(chrome, 'Default', 'Extensions', id), { recursive: true })
    execFileSync('cp', ['-cR', join(FIX!, dir), join(chrome, 'Default', 'Extensions', id, dir.slice(33) + '_0')])
  }
  const out: Record<string, unknown> = {}
  const runs: Awaited<ReturnType<typeof launch>>[] = []
  try {
    // 一：Chrome 里没有存储（像刚装上）：两个插件各开一页，在分区里写下自己的存储
    const a = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
    runs.push(a)
    await importAll(a.page)
    await expect.poll(() => tabs(a.page).count(), { timeout: 30_000 }).toBe(3)
    out['存储是空的·标签'] = await tabs(a.page).allTextContents()
    const sp = (await a.app.evaluate(({ session }) => session.fromPartition('persist:web').storagePath)) as string
    await a.page.waitForTimeout(3000)
    await a.close({ keep: true })
    // 把它们写下的存储当成「Chrome 里用过」的
    for (const id of IDS) cpSync(join(sp, 'Local Extension Settings', id), join(chrome, 'Default', 'Local Extension Settings', id), { recursive: true, filter: (f) => !f.endsWith('/LOCK') })

    // 二：新软件（新的设置目录）从这个 Chrome 导入：一页都不开，存储搬过来了
    const b = await launch({ 'b.md': '# b\n' }, { CN_CHROME_ROOT: chrome })
    runs.push(b)
    await importAll(b.page)
    await b.page.waitForTimeout(15_000)
    out['搬过来以后·标签'] = await tabs(b.page).allTextContents()
    // 油猴照搬过来的设置起来后用 chrome.runtime.getURL 给的整个网址换按钮图标：要取得到图（以前是裂图）
    // 地址栏那一排照 Chrome 以后（task-xk3cn），右栏 380 宽时 Chrome 插件收在拼图里：露着看按钮上的图，没露着打开拼图看那一行的图
    const bar = web(b.page).getByRole('toolbar', { name: '插件按钮' })
    let tm = bar.getByRole('button', { name: '篡改猴' }).locator('img')
    if (!(await tm.count())) {
      await bar.getByRole('button', { name: '插件', exact: true }).click()
      tm = b.page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '篡改猴' }).locator('img')
    }
    await expect.poll(() => tm.evaluate((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0), { timeout: 15_000 }).toBe(true)
    out['搬过来以后·油猴按钮图标'] = '取得到'
    out['搬过来以后·分区里的存储'] = await b.app.evaluate(({ session }) => {
      const fs = (process as unknown as { getBuiltinModule(n: string): typeof import('node:fs') }).getBuiltinModule('node:fs')
      return fs.readdirSync(session.fromPartition('persist:web').storagePath + '/Local Extension Settings')
    })
  } finally {
    console.log('IMPORT_STORAGE ' + JSON.stringify(out))
    for (const r of runs) {
      await r.close().catch(() => undefined)
      rmRoot(dirname(r.vault))
    }
    rmRoot(chrome)
  }
  // 标签名是网页标题，还没载完时是网址（tampermonkey.net）：不分大小写认
  expect((out['存储是空的·标签'] as string[]).join('|')).toMatch(/printfriendly/i)
  expect((out['存储是空的·标签'] as string[]).join('|')).toMatch(/tampermonkey/i)
  expect(out['搬过来以后·标签']).toHaveLength(1)
  expect(out['搬过来以后·分区里的存储']).toEqual(expect.arrayContaining(IDS))
})
