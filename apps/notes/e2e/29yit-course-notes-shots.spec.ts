// 课程笔记交付截图（task-29yit）：CN_SHOTS=<目录> 时才跑。编的库、本机假 Coursera（learn.example）、假 AI；
// 樱花（浅）、墨夜（深）各一套，窗口 1440 × 900，右栏 380 宽和网页占满。设置页竖折修前修后另截：CN_SHOTS_BEFORE=<0.5.21 编好的 main> 时截修前。
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail, type Running } from './app'
import { ORIGIN, routeCoursera, SLUG, startFakeCoursera } from './fixtures/fake-coursera'

const DIR = process.env.CN_SHOTS
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS）')

let server: Server
let base = ''
test.beforeAll(async () => {
  const s = await startFakeCoursera()
  server = s.server
  base = s.base
})
test.afterAll(() => server?.close())

const WEEK2 = `${ORIGIN}/learn/${SLUG}/home/week/2`
const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const icon = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="course-notes"]')
const pop = (page: Page) => web(page).getByRole('dialog', { name: '课程笔记', exact: true })

/** 点网页栏上课程笔记那一颗：暂排在自带插件最后，380 宽时收在拼图里，从拼图里点（同一个 runOwnAction） */
async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) return icon(page).click()
  await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '课程笔记', exact: true }).click()
}
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code)
const row = (page: Page, title: string) => pop(page).locator('.cnc-item', { has: page.getByText(title, { exact: true }) }).first()
const away = (page: Page) => page.mouse.move(700, 895)

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 15_000 }).toBe(`complete|${u}`)
}

async function shot(run: Running, name: string) {
  mkdirSync(DIR!, { recursive: true })
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().startsWith('https://learn.example'))!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}.png`), Buffer.from(b64, 'base64'))
}

const seed = (skin: string) => (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
}

const toggleFull = async (page: Page) => {
  await page.locator('.dhead:has([data-testid="dtab-web"]) .maxbtn').click()
  await page.waitForTimeout(900)
}

for (const skin of ['sakura', 'ink'] as const)
  test(`课程笔记 · ${skin}`, async () => {
    test.setTimeout(300_000)
    const tone = skin === 'sakura' ? 'light' : 'dark'
    const run = await launch({ '首页.md': '# 首页\n' }, { CN_COURSERA_TEST_ORIGIN: ORIGIN, CN_AI_FAKE: '1' }, seed(skin))
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await routeCoursera(app, base)
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      await go(page, WEEK2)
      await away(page)
      // 先生成第 2 周前 5 集（设计页演示里「以前生成过」的那几项）
      await clickIcon(page)
      await pop(page).getByRole('checkbox', { name: '全选', exact: true }).click()
      await pop(page).getByRole('checkbox', { name: '全选', exact: true }).click()
      for (const t of ['TensorFlow implementation', 'Training Details', 'Alternatives to the sigmoid activation', 'Choosing activation functions', 'Why do we need activation functions?']) await row(page, t).getByRole('checkbox').click()
      await pop(page).getByRole('button', { name: '生成 5 项' }).click()
      await expect(pop(page).getByRole('status')).toContainText('已生成 5 项', { timeout: 120_000 })
      await page.keyboard.press('Escape')
      // 1. 点图标出来的小窗（380 宽）：第 2 周展开，前 5 集已生成，别的勾着
      await go(page, WEEK2)
      await clickIcon(page)
      await expect(pop(page).getByTestId('course-count')).toHaveText('已选 16 项')
      await away(page)
      await shot(run, `pop-380-${tone}`)
      // 2. 写笔记的模型点开
      await pop(page).getByTestId('course-model').click()
      await shot(run, `model-380-${tone}`)
      await pop(page).getByTestId('course-model').click()
      // 3. 网页占满
      await page.keyboard.press('Escape')
      await toggleFull(page)
      await clickIcon(page)
      await away(page)
      await shot(run, `pop-full-${tone}`)
      await page.keyboard.press('Escape')
      await toggleFull(page)
      // 4. 生成中：小窗和底栏；点底栏那一件
      await clickIcon(page)
      await pop(page).getByRole('button', { name: '生成 16 项' }).click()
      await expect(pop(page).getByTestId('course-run')).toContainText(/正在生成 [1-9]/, { timeout: 60_000 })
      await away(page)
      await shot(run, `run-380-${tone}`)
      await pop(page).getByRole('button', { name: '暂停' }).click()
      await expect(pop(page).getByTestId('course-run')).toContainText('已暂停', { timeout: 60_000 })
      await shot(run, `paused-380-${tone}`)
      await pop(page).getByRole('button', { name: '继续' }).click()
      await page.keyboard.press('Escape')
      await page.locator('.status').getByText(/^课程笔记 \d+ \/ 16/).click()
      await expect(page.getByTestId('course-job-detail')).toBeVisible()
      await shot(run, `job-${tone}`)
      // 5. 停止以后再开小窗：继续生成 N 项
      await page.getByTestId('course-job-detail').getByRole('button', { name: '停止' }).click()
      await page.keyboard.press('Escape')
      await clickIcon(page)
      await away(page)
      await shot(run, `stopped-380-${tone}`)
      // 6. 做完：Softmax 那一集待核对
      await pop(page).getByRole('button', { name: /^继续生成/ }).click()
      await expect(pop(page).getByRole('status')).toContainText('已生成', { timeout: 180_000 })
      // 一项都没失败（失败的写「未生成」，悬停看原因）
      const failed = await page.evaluate(() => (window as unknown as { cnPlugins: { call(i: string, m: string): Promise<{ failed: Record<string, string> }> } }).cnPlugins.call('course-notes', 'job').then((j) => j.failed))
      expect(failed).toEqual({})
      await pop(page).locator('.cnc-week[data-week="2"] .cnc-item.made').last().scrollIntoViewIfNeeded()
      await away(page)
      await shot(run, `done-380-${tone}`)
      // 7. 不是课程的网页
      await page.keyboard.press('Escape')
      await go(page, `${ORIGIN}/blog/not-a-course`)
      await clickIcon(page)
      await away(page)
      await shot(run, `none-380-${tone}`)
      await page.keyboard.press('Escape')
      // 8. 一集的笔记，右边是那一集的网页
      await go(page, WEEK2)
      await clickIcon(page)
      await row(page, 'Why do we need activation functions?').getByRole('button').last().click()
      await go(page, `${ORIGIN}/learn/${SLUG}/lecture/w2i05/why-do-we-need-activation-functions`)
      await away(page)
      await shot(run, `note-${tone}`)
      // 9. 设置整页每一页
      await clickIcon(page)
      await pop(page).getByRole('button', { name: '课程笔记 设置' }).click()
      const set = page.getByRole('dialog', { name: '课程笔记', exact: true })
      for (const [id, name] of [
        ['general', '常规'],
        ['note', '笔记'],
        ['spec', '写作规范'],
        ['estimate', '估计'],
        ['about', '关于'],
      ] as const) {
        await set.getByRole('navigation').getByRole('button', { name, exact: true }).click()
        await away(page)
        await shot(run, `set-${id}-${tone}`)
      }
    } finally {
      await run.close()
    }
  })

// 设置页竖折：A 里设置是中间的标签，右栏网页开着，窗口 1000 × 700（CN_SHOTS_BEFORE 给了就用 0.5.21 那一份截修前）
for (const tone of ['light', 'dark'] as const)
  test(`设置页竖折 · ${tone}`, async () => {
    const before = process.env.CN_SHOTS_BEFORE
    const prev = process.env.CN_E2E_MAIN
    if (before) process.env.CN_E2E_MAIN = before
    const run = await launch({ 'a.md': '# a\n' }, {}, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'light' ? 'sakura' : 'ink', frame: 'a' } }))
    })
    if (before) process.env.CN_E2E_MAIN = prev
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1000, 700))
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      await page.keyboard.press('Meta+,')
      const set = page.locator('.set')
      await set.getByRole('navigation').getByRole('button', { name: '插件', exact: true }).click()
      await set.getByRole('button', { name: '剪藏 设置', exact: true }).click()
      await away(page)
      await shot(run, `narrow-${before ? 'before' : 'after'}-${tone}`)
    } finally {
      await run.close()
    }
  })
