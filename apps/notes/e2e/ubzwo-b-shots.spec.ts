// 插件照规范改（task-ubzwo B 线：翻译、微信读书、书签管家）前后同尺寸、同主题并排比的截图：只在给了 CN_SHOTS 时跑。
// 修前拿另一份编好的包跑同一份（CN_E2E_MAIN=<修前的 out/main/index.js>、CN_SHOTS_TAG=before），图存 CN_SHOTS/<tag>/。
// 截：翻译网页栏那一颗的小窗、顶栏那一颗点开和「翻译这篇笔记」的译文卡、设置整页两页；微信读书的小窗、设置 › 账户、最右一列那一格；
// 书签管家的星标小卡、小窗、设置 › 常规。浅色樱花、深色墨夜，窗口 1440 × 900。假 AI、本机网页，不对外连。
import { type ElectronApplication, expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { clickWebPlugin, launch, openPluginPage, rail } from './app'

test.skip(!process.env.CN_SHOTS, '只在截图时跑')
test.setTimeout(240_000)

const TAG = process.env.CN_SHOTS_TAG ?? 'after'
const NOTE = '冰岛自驾计划.md'
let server: Server
let base: string
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end('<!doctype html><html lang="en"><title>Glacier walks</title><body style="font:17px/1.7 Georgia,serif;padding:24px 28px"><h1>Glacier walks</h1><p>The ice is older than the valley it fills.</p><p>Walk with a guide and stay on the marked route.</p></body></html>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

/** 编的书签：最近添加的在前 */
function seedBookmarks(ud: string) {
  mkdirSync(join(ud, 'web'), { recursive: true })
  const now = Date.now()
  const h = 3600_000
  const bm = (id: string, title: string, url: string, folder: string, ago: number, extra: Record<string, unknown> = {}) => ({ id, title, url, folder, addedMs: now - ago, ...extra })
  writeFileSync(
    join(ud, 'web', 'bookmarks.json'),
    JSON.stringify([
      bm('b1', 'Attention Is All You Need', 'https://papers.example/attention', '书签栏 / 论文', 2 * h, { tags: ['transformer'], note: '第 3 节的图' }),
      bm('b2', 'CS231n 课程笔记', 'https://cs231n.example/notes', '书签栏', 26 * h, { tags: ['课程'] }),
      bm('b3', '冰岛自驾路线', 'https://travel.example/iceland-ring-road', '其他书签 / 旅行', 3 * 24 * h),
    ]),
  )
}

let app: ElectronApplication
async function shot(l: Locator, name: string) {
  const dir = join(process.env.CN_SHOTS!, TAG)
  mkdirSync(dir, { recursive: true })
  await l.page().waitForTimeout(400)
  const b = (await l.boundingBox())!
  const rect = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
  const b64 = await app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toPNG().toString('base64'), rect)
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const top = (page: Page) => page.getByRole('toolbar', { name: '顶栏插件' })

for (const skin of ['sakura', 'ink'] as const) {
  test(`B 线三个插件 · ${skin} · ${TAG}`, async () => {
    const tone = skin === 'ink' ? 'dark' : 'light'
    const run = await launch({ [NOTE]: '# 冰岛自驾计划\n\n第一天从雷克雅未克出发，沿一号公路往东。\n\n第二天看冰川。\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50' }, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
      seedBookmarks(ud)
    })
    const { page } = run
    app = run.app
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      // 最右一列：微信读书那一格
      await shot(rail(page), `${tone}-rail`)

      // 网页栏：翻译小窗、微信读书小窗（不是微信读书的网页）
      if (!(await web(page).getByRole('textbox', { name: '网址' }).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      const addr = web(page).getByRole('textbox', { name: '网址' })
      await addr.fill(`${base}/`)
      await addr.press('Enter')
      await expect(web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="clip"]')).toBeVisible()
      await page.mouse.move(700, 600)
      await clickWebPlugin(page, 'translate', '翻译')
      const pop = web(page).getByRole('dialog', { name: '翻译', exact: true })
      await expect(pop).toBeVisible()
      await shot(web(page), `${tone}-tr-web-popup`)
      await page.keyboard.press('Escape')
      await clickWebPlugin(page, 'weread', '微信读书')
      await expect(web(page).getByRole('dialog', { name: '微信读书', exact: true })).toBeVisible()
      await shot(web(page), `${tone}-wr-popup`)
      await page.keyboard.press('Escape')

      // 书签管家：星标小卡、小窗（⌥⌘B）
      await web(page).locator('.addr .star').click()
      const card = web(page).getByRole('dialog', { name: '书签管家' })
      await expect(card).toBeVisible()
      await shot(web(page), `${tone}-bk-star`)
      await page.keyboard.press('Escape')
      await expect(card).toHaveCount(0)
      await page.keyboard.press('Alt+Meta+b')
      await expect(web(page).getByRole('dialog', { name: '书签管家', exact: true })).toBeVisible()
      await shot(web(page), `${tone}-bk-popup`)
      await page.keyboard.press('Escape')

      if (!(await web(page).getByRole('textbox', { name: '网址' }).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      // 顶栏的翻译：翻中间这篇笔记，译文卡挂在第一行下面
      await page.keyboard.press('Meta+k')
      await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('冰岛自驾')
      await page.locator('.pal-row', { hasText: '冰岛自驾计划' }).first().click()
      await top(page).locator('[data-plugin="translate"]').click()
      const trPop = page.locator('.bar-pop[data-plugin-popup="translate"]')
      await expect(trPop).toContainText('冰岛自驾计划')
      await shot(trPop, `${tone}-tr-top-popup`)
      await trPop.getByRole('button', { name: '翻译这篇笔记' }).click()
      await expect(page.locator('.trc-host')).toHaveCount(1)
      await expect(page.locator('.trc-host')).toContainText('译文：')
      await shot(page.locator('main.center'), `${tone}-tr-note-card`)
      await page.keyboard.press('Escape')

      // 设置整页：翻译常规、翻译服务；微信读书账户；书签管家常规
      for (const [name, pg, file] of [
        ['翻译', '常规', 'tr-set-general'],
        ['翻译', '翻译服务', 'tr-set-engine'],
        ['微信读书', '账户', 'wr-set-account'],
        ['书签管家', '常规', 'bk-set-general'],
      ] as const) {
        const set = await openPluginPage(page, name, pg)
        await shot(set, `${tone}-${file}`)
        await page.keyboard.press('Escape')
        await page.keyboard.press('Escape')
      }
    } finally {
      await run.close()
    }
  })
}
