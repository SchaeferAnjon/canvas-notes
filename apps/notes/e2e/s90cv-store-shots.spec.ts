// 插件详情页里的截图（task-s90cv，插件目录 shared/plugin-catalog.json 的 shots）：在测试模式里截真软件，只在给了 CN_STORE_SHOTS 时跑。
//   CN_STORE_SHOTS=<存 PNG 的文件夹> npx playwright test s90cv-store-shots
// 再用 sips 缩成 960 宽的 JPEG 放进 src/renderer/plugins/store/shots/<编号>-<第几张>.jpg（e2e 外面做，见交付说明）。
// 每个自带插件：小窗（连着下面的网页，截成 16:10）、设置整页第一页；翻译多一张顶栏小窗，书签管家的小窗换成星标小卡。浅色樱花，1440 × 900，本机网页、假 AI。
import { type ElectronApplication, expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { clickWebPlugin, launch, openPluginPage, rail } from './app'

test.skip(!process.env.CN_STORE_SHOTS, '只在截图时跑')
test.setTimeout(300_000)

let server: Server
let base: string
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(
      '<!doctype html><html lang="en"><title>Glacier walks</title><body style="font:17px/1.7 Georgia,serif;padding:24px 28px;max-width:720px"><h1>Glacier walks</h1><p>The ice is older than the valley it fills. Every winter, meltwater carves tunnels under Vatnajökull, and guides lead small groups into the blue caves.</p><p>Walk with a guide and stay on the marked route. Crampons and helmets are provided at the hut.</p><p>Bring layers: the wind on the glacier is colder than the car park suggests.</p></body></html>',
    )
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

let app: ElectronApplication
/** 截 l 那一块；wide：往左右、往下补成 16:10（小窗连着下面的网页） */
async function shot(l: Locator, name: string, wide = false) {
  const dir = process.env.CN_STORE_SHOTS!
  mkdirSync(dir, { recursive: true })
  await l.page().waitForTimeout(500)
  const b = (await l.boundingBox())!
  let r = { x: b.x, y: b.y, width: b.width, height: b.height }
  if (wide) {
    const h = Math.max(b.height + 24, 420)
    const w = Math.round((h * 16) / 10)
    const right = Math.min(1440, b.x + b.width + 24)
    r = { x: Math.max(0, right - w), y: Math.max(0, b.y - 12), width: w, height: Math.min(900 - Math.max(0, b.y - 12), h) }
  }
  const rect = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
  const b64 = await app.evaluate(async ({ BrowserWindow }, x) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(x)).toPNG().toString('base64'), rect)
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const top = (page: Page) => page.getByRole('toolbar', { name: '顶栏插件' })

test('详情页截图', async () => {
  const run = await launch({ '冰岛自驾计划.md': '# 冰岛自驾计划\n\n第一天从雷克雅未克出发，沿一号公路往东。\n\n第二天看冰川。\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50' }, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    // 书签管家的小窗默认隐藏；放到网页栏才截得到它那一颗
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'sakura', frame: 'b' } }))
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
    await page.mouse.move(700, 600)

    for (const [id, name] of [
      ['clip', '剪藏'],
      ['video', '视频'],
      ['translate', '翻译'],
      ['adblock', '拦广告'],
      ['weread', '微信读书'],
      ['course-notes', '课程笔记'],
    ] as const) {
      await clickWebPlugin(page, id, name)
      const pop = web(page).getByRole('dialog', { name, exact: true })
      await expect(pop).toBeVisible()
      await shot(pop, `${id}-1`, true)
      await page.keyboard.press('Escape')
    }
    // 书签管家：星标小卡
    await web(page).locator('.addr .star').click()
    const card = web(page).getByRole('dialog', { name: '书签管家' })
    await expect(card).toBeVisible()
    await shot(card, 'bookmarks-1', true)
    await page.keyboard.press('Escape')

    // 翻译：顶栏那一颗
    await page.keyboard.press('Control+Meta+Backslash')
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('冰岛自驾')
    await page.locator('.pal-row', { hasText: '冰岛自驾计划' }).first().click()
    await top(page).locator('[data-plugin="translate"]').click()
    const trPop = page.locator('.bar-pop[data-plugin-popup="translate"]')
    await expect(trPop).toContainText('冰岛自驾计划')
    await shot(trPop, 'translate-2', true)
    await page.keyboard.press('Escape')

    // 设置整页第一页
    for (const [id, name, file] of [
      ['clip', '剪藏', 'clip-2'],
      ['video', '视频', 'video-2'],
      ['translate', '翻译', 'translate-3'],
      ['adblock', '拦广告', 'adblock-2'],
      ['weread', '微信读书', 'weread-2'],
      ['bookmarks', '书签管家', 'bookmarks-2'],
      ['course-notes', '课程笔记', 'course-notes-2'],
    ] as const) {
      void id
      const set = await openPluginPage(page, name)
      await shot(set, file)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    }
  } finally {
    await run.close()
  }
})
