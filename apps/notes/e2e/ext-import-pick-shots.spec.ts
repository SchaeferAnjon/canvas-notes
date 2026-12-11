/**
 * 交付页的图（task-hvl0d「从 Chrome 导入」先勾选）：浅色薄荷、深色松林各一套，窗口 1440 × 900，插件都是编的（fixtures/fake-extensions.ts）。
 *   CN_SHOTS_DIR=<文件夹> npx playwright test e2e/ext-import-pick-shots.spec.ts
 * 没给 CN_SHOTS_DIR 就跳过。出：before（以前一点就全导进来）、dialog-3、dialog-20（悬停看理由）、reimport（已导入）、panel（开关）、hint（第一次打开的提示）、view（点「查看」标出来）。
 */
import { expect, type Page, test } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, rail, rmRoot, webMore } from './app'
import { importDialog } from './fake-chrome-data'
import { BLOCKER, type FakeExt, HIGHLIGHT, installFakes, TWENTY, WORDS } from './fixtures/fake-extensions'

const DIR = process.env.CN_SHOTS_DIR
test.skip(!DIR, '没有 CN_SHOTS_DIR：跳过')

let server: Server
let base: string
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(
      `<!doctype html><meta charset="utf-8"><title>黑沙滩散记</title><body style="font:16px/1.6 -apple-system,sans-serif;max-width:640px;margin:24px auto;padding:0 16px;color:#222"><h1 style="font-size:22px">黑沙滩散记</h1><p>海滩向西延伸将近两公里，尽头的玄武岩石柱像给巨人修的台阶。</p><p>这里的浪七个一组，当地人说第七个总是最大的。</p></body>`,
    )
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/notes`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })

function fakeChrome(exts: FakeExt[]) {
  const root = mkdtempSync(join(tmpdir(), 'cn-shot-chrome-'))
  writeFileSync(join(root, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
  mkdirSync(join(root, 'Default'), { recursive: true })
  const { ids, disabledIds } = installFakes(join(root, 'Default'), exts)
  writeFileSync(join(root, 'Default', 'Preferences'), JSON.stringify({ extensions: { settings: Object.fromEntries(disabledIds.map((id) => [id, { state: 0 }])) } }))
  return { root, ids }
}

/** 以前一股脑全导进来、全开着的样子 */
function oldImport(vault: string, chrome: string, exts: FakeExt[], ids: Record<string, string>) {
  const dir = join(dirname(vault), 'user-data', 'web', 'extensions')
  mkdirSync(dir, { recursive: true })
  const list = exts.map((e) => {
    const id = ids[e.key]!
    const src = join(chrome, 'Default', 'Extensions', id)
    cpSync(join(src, readdirSync(src)[0]!), join(dir, id), { recursive: true })
    return { id, name: e.name, version: '1.0.0', enabled: true, from: '工作' }
  })
  writeFileSync(join(dir, '..', 'extensions.json'), JSON.stringify(list))
}

const theme = (tone: 'light' | 'dark') => (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'light' ? 'mint' : 'pine', frame: 'b' } }))
}

async function start(tone: 'light' | 'dark', exts: FakeExt[], old: boolean) {
  const { root, ids } = fakeChrome(exts)
  const run = await launch({ '散记/黑沙滩.md': '# 黑沙滩\n\n海滩向西延伸将近两公里。\n' }, { CN_CHROME_ROOT: root }, (vault) => {
    theme(tone)(vault)
    if (old) oldImport(vault, root, exts, ids)
  })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
  return { run, root, ids }
}

async function openWeb(page: Page) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(base)
  await addr.press('Enter')
  // 网页画出来再截
  await expect
    .poll(() => page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> } | null)?.executeJavaScript('document.readyState + "|" + document.title')), { timeout: 20_000 })
    .toBe('complete|黑沙滩散记')
  await page.waitForTimeout(1500)
}

async function openDialog(page: Page) {
  await webMore(page, '插件')
  await page.getByRole('dialog', { name: '插件' }).getByRole('button', { name: '从 Chrome 导入' }).click()
  await expect(importDialog(page).getByRole('list', { name: 'Chrome 扩展程序' })).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(400)
}

const save = async (page: Page, name: string, el?: ReturnType<Page['locator']>) => writeFileSync(join(DIR!, name), el ? await el.screenshot() : await page.screenshot())

for (const tone of ['light', 'dark'] as const) {
  test(`清单（3 个、20 个、已导入）和插件面板（${tone}）`, async () => {
    test.setTimeout(240_000)
    mkdirSync(DIR!, { recursive: true })
    // 3 个
    {
      const { run, root } = await start(tone, [WORDS, HIGHLIGHT, BLOCKER], false)
      try {
        await openWeb(run.page)
        await openDialog(run.page)
        await save(run.page, `dialog-3-${tone}.png`)
      } finally {
        await run.close()
        rmRoot(root)
      }
    }
    // 20 个：悬停「高」看理由；导入默认勾的，面板；再导入看「已导入」
    const { run, root } = await start(tone, TWENTY, false)
    const { page } = run
    try {
      await openWeb(page)
      await openDialog(page)
      const hi = importDialog(page).getByRole('listitem').filter({ hasText: '广告拦截器' }).getByTestId('ext-weight')
      await hi.hover()
      await expect(page.getByTestId('tooltip')).toBeVisible()
      await page.waitForTimeout(300)
      await save(page, `dialog-20-${tone}.png`)
      // 默认勾的再加上页面高亮
      await importDialog(page).getByRole('checkbox', { name: '页面高亮', exact: true }).click()
      await importDialog(page).getByRole('button', { name: /^导入 \d+ 个$/ }).click()
      await expect(importDialog(page)).toBeHidden()
      const panel = page.getByRole('dialog', { name: '插件' })
      // 关一个，面板里开关有开有关
      await panel.getByRole('switch', { name: '启用 快速笔记' }).click()
      await page.mouse.move(10, 10)
      await page.waitForTimeout(800)
      await save(page, `panel-${tone}.png`)
      // 再导入：已导入的标出来，关掉的快速笔记不勾
      await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
      await expect(importDialog(page).getByRole('list', { name: 'Chrome 扩展程序' })).toBeVisible()
      await page.mouse.move(10, 10)
      await page.waitForTimeout(500)
      await save(page, `reimport-${tone}.png`)
    } finally {
      await run.close()
      rmRoot(root)
    }
  })

  test(`以前全导进来的库：插件面板、第一次打开的提示、点「查看」（${tone}）`, async () => {
    test.setTimeout(240_000)
    mkdirSync(DIR!, { recursive: true })
    const exts = TWENTY.filter((e) => !e.disabled)
    for (const step of ['hint', 'view'] as const) {
      const { run, root } = await start(tone, exts, true)
      const { page } = run
      try {
        await openWeb(page)
        await expect(page.getByTestId('ext-heavy-hint')).toBeVisible({ timeout: 20_000 })
        await page.mouse.move(700, 450)
        await page.waitForTimeout(600)
        if (step === 'hint') {
          await save(page, `hint-${tone}.png`)
          // 以前的样子：一点就全导进来、全开着
          await webMore(page, '插件')
          await page.mouse.move(10, 10)
          await page.waitForTimeout(800)
          await save(page, `before-${tone}.png`)
        } else {
          await page.getByTestId('ext-heavy-view').click()
          await expect(page.getByRole('dialog', { name: '插件' }).locator('.wextrow.mark').first()).toBeVisible()
          await page.mouse.move(10, 10)
          await page.waitForTimeout(800)
          await save(page, `view-${tone}.png`)
        }
      } finally {
        await run.close()
        rmRoot(root)
      }
    }
  })
}
