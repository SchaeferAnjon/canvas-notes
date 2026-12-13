// 插件商店和设计稿（插件商店设计页方向 A 的 proto-a.html）同尺寸、同主题并排比的整窗截图：只在给了 CN_SHOTS 时跑，图存 CN_SHOTS/。
// 窗口 1440 × 900、网页占满（同设计稿）；浅色樱花、深色墨夜。微信读书先移除（同设计稿的「发现」那一张写「安装」）。
// 截：发现、我的插件、详情（微信读书，从发现进来）、装插件那一张、移除前问的那一张、移除后左栏底下那一句；右栏 380 宽的发现和详情。
import { type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail, webMore } from './app'

test.skip(!process.env.CN_SHOTS, '只在截图时跑')
test.setTimeout(240_000)

let server: Server
let base: string
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end('<!doctype html><html lang="en"><title>Ice caves</title><body style="font:16px/1.6 Georgia,serif;padding:22px"><h1>Ice caves</h1><p>Meltwater carves tunnels.</p></body></html>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

let app: ElectronApplication
async function shot(name: string) {
  mkdirSync(process.env.CN_SHOTS!, { recursive: true })
  await new Promise((r) => setTimeout(r, 500))
  const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(process.env.CN_SHOTS!, `${name}.png`), Buffer.from(b64, 'base64'))
}
const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()

for (const skin of ['sakura', 'ink'] as const) {
  test(`插件商店 · ${skin}`, async () => {
    const tone = skin === 'ink' ? 'dark' : 'light'
    const run = await launch({ '冰岛自驾计划.md': '# 冰岛自驾计划\n' }, {}, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page } = run
    app = run.app
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      const addr = web(page).getByRole('textbox', { name: '网址' })
      await addr.fill(`${base}/`)
      await addr.press('Enter')
      await expect(web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="clip"]')).toBeVisible()
      await page.keyboard.press('Control+Meta+Backslash')
      await webMore(page, '插件')
      const pg = page.getByRole('dialog', { name: '插件' })
      await page.mouse.move(5, 895)
      await shot(`${tone}-mine-before-remove`)
      // 移除微信读书：问的那一张、移除后那一句
      const own = pg.getByRole('list', { name: '内置插件' })
      await own.getByRole('button', { name: '移除 微信读书' }).click()
      const ask = page.getByRole('dialog', { name: '移除「微信读书」？' })
      await expect(ask).toBeVisible()
      await shot(`${tone}-remove`)
      await ask.getByRole('button', { name: '移除', exact: true }).click()
      await expect(page.getByTestId('plugin-removed')).toBeVisible()
      await page.mouse.move(5, 895)
      await shot(`${tone}-mine`)
      await pg.getByRole('navigation', { name: '插件分页' }).getByRole('button', { name: '发现' }).click()
      await page.waitForTimeout(8500)
      await shot(`${tone}-discover`)
      // 装插件那一张
      const shelf = pg.getByRole('list', { name: '插件目录' })
      await shelf.getByRole('button', { name: '安装 微信读书' }).click()
      await expect(page.getByRole('dialog', { name: '添加「微信读书」？' })).toBeVisible()
      await shot(`${tone}-sheet`)
      if (tone === 'light') {
        // 动图那几帧：点「添加插件」装好、卡片换成已安装
        await page.getByRole('dialog', { name: '添加「微信读书」？' }).getByRole('button', { name: '添加插件' }).click()
        await expect(shelf.getByRole('listitem', { name: '微信读书' })).toContainText('已安装')
        await page.mouse.move(5, 895)
        await shot(`${tone}-installed`)
        await pg.getByRole('navigation', { name: '插件分页' }).getByRole('button', { name: /我的插件/ }).click()
        await shot(`${tone}-mine-after-install`)
        await own.getByRole('button', { name: '移除 微信读书' }).click()
        await page.getByRole('dialog', { name: '移除「微信读书」？' }).getByRole('button', { name: '移除', exact: true }).click()
        await pg.getByRole('navigation', { name: '插件分页' }).getByRole('button', { name: '发现' }).click()
      } else await page.keyboard.press('Escape')
      // 详情
      await shelf.getByRole('button', { name: '微信读书 详情' }).click()
      await expect(pg.getByRole('region', { name: '微信读书 详情' })).toBeVisible()
      await shot(`${tone}-detail`)
      await pg.getByRole('button', { name: '发现', exact: true }).first().click()
      // 右栏 380 宽
      await page.keyboard.press('Control+Meta+Backslash')
      await webMore(page, '插件')
      await pg.getByRole('tablist', { name: '插件分页' }).getByRole('tab', { name: '发现' }).click()
      await expect(shelf).toBeVisible()
      await shot(`${tone}-discover-380`)
      await shelf.getByRole('button', { name: '微信读书 详情' }).click()
      await shot(`${tone}-detail-380`)
    } finally {
      await run.close()
    }
  })
}
