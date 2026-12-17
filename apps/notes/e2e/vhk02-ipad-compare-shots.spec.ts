// iPad 补齐第三批 PDF 和网页栏（task-vhk02）的电脑版对照截图：和 iPad 的 PDFDecorUITests、WebChipsUITests 同一份 PDF、同一篇笔记、同一个网页，
// 天青（浅色）、深湖（深色）各一套：纸上的划线、网址、问过的小框；点一道线的笔记卡；选中一段字的小条；打不开的「框选截图」和「重新截图」；
// 网页在右栏时地址框里的配对小牌和「适合宽度」。
// 平时跳过：CN_SHOTS=<目录> CN_DECOR=<iPad 测试留下 decor-demo.pdf、decor-demo.md 的目录> npx playwright test e2e/vhk02-ipad-compare-shots.spec.ts
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, openNote, rail, type Running } from './app'

const SHOTS = process.env.CN_SHOTS
const DECOR = process.env.CN_DECOR
test.skip(!SHOTS || !DECOR, '截图才跑：CN_SHOTS=<目录> CN_DECOR=<目录>')
test.setTimeout(5 * 60_000)

const PDF = '装饰测试/Decor Demo.pdf'
const NOTE = '装饰测试/Decor Demo 笔记.md'
const pane = (page: Page) => page.locator('.pdfpane:not([hidden])')
const pdfPage = (page: Page, n: number) => pane(page).locator(`.pdfpage[data-page="${n}"]`)

let server: Server
let port = 0
test.beforeAll(async () => {
  mkdirSync(SHOTS!, { recursive: true })
  // 同 web-fit-width.spec.ts 的「最小宽度 1000」网页
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    const wide = (req.url ?? '/').startsWith('/wide')
    res.end(
      `<!doctype html><title>${wide ? '湖边的冬天 · 评论' : '冬季自驾路线'}</title>` +
        `<body style="margin:0;font:15px/1.7 -apple-system,sans-serif;color:#222;background:#fff;${wide ? 'min-width:1000px' : ''}">` +
        `<header style="display:flex;gap:24px;padding:14px 20px;background:#eef3f8;font-weight:600"><span>深学笔记</span><span>首页</span><span>课程</span><span>直播</span><span>游戏中心</span><span>会员购</span></header>` +
        `<h1 style="margin:16px 20px 8px;font-size:22px">冬季自驾路线：七天环湖</h1>` +
        `<section style="margin:0 20px"><h2 style="font-size:18px">评论 86</h2>` +
        Array.from({ length: 6 }, (_, i) => `<p style="margin:0 0 14px;padding-left:56px">编的评论 ${i + 1}：湖面结冰以后，清晨的雾会贴着冰面慢慢散开，远处的雪山一点点露出来，第三天的路最好走。</p>`).join('') +
        `</section></body>`,
    )
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})
test.afterAll(() => server.close())

async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(400)
  const png = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS!, name + '.png'), Buffer.from(png, 'base64'))
}

for (const skin of ['sky', 'petrol'] as const)
  test(`对照截图 · ${skin}`, async () => {
    const files = {
      [PDF]: readFileSync(join(DECOR!, 'decor-demo.pdf')),
      [NOTE]: readFileSync(join(DECOR!, 'decor-demo.md'), 'utf8'),
      '课程/冬季自驾.md': `---\nread-along: http://127.0.0.1:${port}/wide\n---\n# 冬季自驾\n\n边读边记。\n`,
    }
    const run = await launch(files, {}, (v) => {
      const ud = join(dirname(v), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page } = run
    try {
      // 纸上：划线、网址、问过的小框
      await page.keyboard.press('Meta+k')
      await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('Decor Demo')
      await page.locator('.pal-row', { hasText: 'Decor Demo.pdf' }).first().click()
      await expect(pdfPage(page, 1).locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 30_000 })
      await expect(pane(page).locator('[data-testid="pdf-hl"]').first()).toBeVisible({ timeout: 30_000 })
      await expect(pdfPage(page, 1).locator('.pdf-url').first()).toBeAttached()
      await shot(run, `mac-decor-page1-${skin}`)
      // 点一道线：笔记卡
      const hb = (await pane(page).locator('[data-testid="pdf-hl"]').first().boundingBox())!
      await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2)
      await expect(page.getByTestId('note-card')).toBeVisible()
      await shot(run, `mac-decor-hl-card-${skin}`)
      await page.keyboard.press('Escape')
      // 选中一段字：小条上划线那几颗
      const span = pdfPage(page, 1).locator('.textLayer span', { hasText: 'Code and data' }).first()
      const b = (await span.boundingBox())!
      await page.mouse.move(b.x + 2, b.y + b.height / 2)
      await page.mouse.down()
      await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2, { steps: 8 })
      await page.mouse.up()
      await expect(page.getByTestId('hl-pick').first()).toBeVisible()
      await shot(run, `mac-decor-picks-${skin}`)
      await page.keyboard.press('Escape')
      // 第 2 页问过的小框
      await pdfPage(page, 2).scrollIntoViewIfNeeded()
      await expect(pane(page).locator('.mk').first()).toBeVisible({ timeout: 15_000 })
      await pane(page).locator('.mk').first().scrollIntoViewIfNeeded()
      await shot(run, `mac-decor-mark-${skin}`)
      // 打不开的框选截图
      await openNote(page, 'Decor Demo 笔记')
      await expect(page.locator('.cm-image.broken', { hasText: '图片打不开：框选截图' })).toBeVisible({ timeout: 15_000 })
      await page.locator('.cm-image.broken').scrollIntoViewIfNeeded()
      await shot(run, `mac-decor-lost-${skin}`)
      // 网页在右栏：配对小牌、适合宽度
      await openNote(page, '冬季自驾')
      const web = page.getByRole('complementary', { name: '网页' }).first()
      if (!(await web.isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      await expect(web.getByTestId('pair-chip')).toBeVisible({ timeout: 20_000 })
      await expect(web.getByTestId('web-fit')).toBeVisible({ timeout: 15_000 })
      await shot(run, `mac-web-chips-${skin}`)
    } finally {
      await run.close()
    }
  })
