// 课程笔记用真 AI 走一遍（task-29yit）：CN_REAL_AI=1 才跑，用这台 Mac 上登录的 Claude Code（Sonnet，省用量）。
// 本机假 Coursera（learn.example），不上网站、不登录。生成一集视频、一个 Notebook，看写出来的照规范分段、自检跑完；CN_SHOTS 给了把两篇存下来。
import { expect, type Page, test } from '@playwright/test'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, rail } from './app'
import { COURSE_NAME, ORIGIN, routeCoursera, SLUG, startFakeCoursera } from './fixtures/fake-coursera'

test.skip(process.env.CN_REAL_AI !== '1', '用真 AI：CN_REAL_AI=1 才跑')

let server: Server
let base = ''
test.beforeAll(async () => {
  const s = await startFakeCoursera()
  server = s.server
  base = s.base
})
test.afterAll(() => server?.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const pop = (page: Page) => web(page).getByRole('dialog', { name: '课程笔记', exact: true })
const icon = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="course-notes"]')
/** 点网页栏上课程笔记那一颗：暂排在自带插件最后，380 宽时收在拼图里，从拼图里点（同一个 runOwnAction） */
async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) return icon(page).click()
  await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '课程笔记', exact: true }).click()
}

const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code)

test('真 AI：一集视频、一个 Notebook 照规范写出来，自检跑完', async () => {
  test.setTimeout(900_000)
  const run = await launch({ 'a.md': '# a\n' }, { CN_COURSERA_TEST_ORIGIN: ORIGIN })
  const { page, vault } = run
  try {
    await routeCoursera(run.app, base)
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    const u = `${ORIGIN}/learn/${SLUG}/home/week/2`
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(u)
    await addr.press('Enter')
    await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 15_000 }).toBe(`complete|${u}`)
    await clickIcon(page)
    await pop(page).getByRole('checkbox', { name: '全选', exact: true }).click()
    await pop(page).getByRole('checkbox', { name: '全选', exact: true }).click()
    for (const t of ['Why do we need activation functions?', 'ReLU activation']) await pop(page).locator('.cnc-item', { has: page.getByText(t, { exact: true }) }).first().getByRole('checkbox').click()
    await pop(page).getByTestId('course-model').click()
    await pop(page).getByRole('radiogroup', { name: '写笔记的模型' }).getByRole('radio', { name: /Sonnet/ }).first().click()
    await pop(page).getByRole('button', { name: '生成 2 项' }).click()
    await expect(pop(page).getByRole('status')).toContainText('已生成 2 项', { timeout: 840_000 })
    const dir = join(vault, '课程', COURSE_NAME, 'Week 2')
    const md = readFileSync(join(dir, '05 Why do we need activation functions.md'), 'utf8')
    const nb = readFileSync(join(dir, '06 ReLU activation.md'), 'utf8')
    console.log(md, '\n=====\n', nb)
    expect(md).toMatch(/^这一集讲：/m)
    expect([...md.matchAll(/^## \[\d\d:\d\d\]\(/gm)].length).toBeGreaterThanOrEqual(2)
    expect(nb).toContain('```python')
    if (process.env.CN_SHOTS) {
      mkdirSync(process.env.CN_SHOTS, { recursive: true })
      copyFileSync(join(dir, '05 Why do we need activation functions.md'), join(process.env.CN_SHOTS, 'real-video-note.md'))
      copyFileSync(join(dir, '06 ReLU activation.md'), join(process.env.CN_SHOTS, 'real-lab-note.md'))
    }
  } finally {
    await run.close()
  }
})
