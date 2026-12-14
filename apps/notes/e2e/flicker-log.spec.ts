/**
 * 闪烁记录（task-47ku6，用户「软件有时候会突然闪烁一下」）：会让窗口里一整块重画的几种「来回」各在 main.log 记一行
 * `[时间] [flicker] <哪一种> <说明>`，平常用一行都没有。这里真做一遍每一种，看 main.log 里各有一行、说的是哪一块；
 * 同一处连着来 20 次只记一行；平常点来点去（切标签、开菜单、问 AI）一行都不记。
 * 一律无头（CN_E2E=1）。
 */
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running } from './app'

let server: Server
let base: string
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end('<!doctype html><title>闪烁测试页</title><body style="background:#fff"><h1>一页</h1><p>网页里的一段字。</p></body>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => server.close())

const flickerLines = (run: Running) => {
  const f = join(run.userData, 'logs', 'main.log')
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter((l) => l.includes('[flicker]')) : []
}
const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()

async function openWeb(page: Page, url: string) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill(url)
  await page.keyboard.press('Enter')
  await expect(web(page).locator('webview.on')).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { getURL(): string }).getURL())).toContain('127.0.0.1')
}

test('闪烁记录：0 宽来回、主题来回、整块重挂、网页挪动重挂、网页重载、网页进程没了，各记一行带时间；连着 20 次只记一行；平常操作不记', async () => {
  test.setTimeout(120_000)
  // 下面故意让中间栏 0 宽，标签条的观察器会报一次 ResizeObserver loop（要它记进闪烁记录），launch 的死循环守门不管
  const run = await launch({ '小论文计划.md': '# 小论文计划\n\n第一节写背景。\n' }, { CN_AI_FAKE: '1', CN_E2E_LOOPS_OK: '1' })
  const { page, app } = run
  try {
    // 平常用：打开笔记、开 AI 问一句、开网页、开关菜单：一行都没有
    await openNote(page, '小论文计划')
    await openAi(page)
    const box = page.getByRole('complementary', { name: 'AI 对话' }).getByRole('textbox', { name: '问 AI' })
    await box.fill('第一节怎么写？')
    await box.press('Enter')
    await expect(page.getByRole('complementary', { name: 'AI 对话' }).getByTestId('ai-msg').last().locator('.txt')).toContainText('这是测试回答', { timeout: 15_000 })
    await openWeb(page, `${base}/a`)
    await web(page).getByRole('button', { name: '更多' }).first().click()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1500)
    expect(flickerLines(run)).toEqual([])

    // 1 中间栏宽度读到 0、0.1 秒后回来（盯着它的 ResizeObserver 看到 0 宽）：连来 20 次只记一行
    for (let i = 0; i < 20; i++)
      await page.evaluate(
        () =>
          new Promise<void>((r) => {
            const c = document.querySelector<HTMLElement>('main.center')!
            c.style.display = 'none'
            requestAnimationFrame(() => setTimeout(() => ((c.style.display = ''), requestAnimationFrame(() => requestAnimationFrame(() => r()))), 60))
          }),
      )
    await expect.poll(() => flickerLines(run).filter((l) => l.includes('zero-width')).length).toBe(1)
    expect(flickerLines(run).find((l) => l.includes('zero-width'))).toMatch(/^\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}\] \[flicker\] zero-width main\.center.* 宽度读到 0、[\d.]+ 秒后回来$/)

    // 2 主题换成别的、马上换回来
    await page.evaluate(() => {
      const r = document.documentElement
      const was = r.dataset.skin!
      r.dataset.skin = was === 'pine' ? 'mint' : 'pine'
      setTimeout(() => (r.dataset.skin = was), 50)
    })
    await expect.poll(() => flickerLines(run).find((l) => l.includes('theme-flip'))).toMatch(/\[flicker\] theme-flip <html data-skin> mint → pine → mint，[\d.]+ 秒$/)

    // 3 网页整页重载（同一个网址再载一遍）
    await expect(web(page).locator('webview.on')).toBeVisible()
    await page.waitForTimeout(1000)
    await web(page).getByRole('button', { name: '重新载入' }).first().click()
    await expect.poll(() => flickerLines(run).find((l) => l.includes(' reload '))).toMatch(/\[flicker\] reload 网页 127\.0\.0\.1:\d+ 整页重新载入$/)

    // 4 网页进程没了
    await app.evaluate(({ webContents }) => {
      const g = webContents.getAllWebContents().find((w) => w.getType() === 'webview' && w.getURL().includes('127.0.0.1'))!
      g.forcefullyCrashRenderer()
    })
    await expect.poll(() => flickerLines(run).find((l) => l.includes('render-gone'))).toMatch(/\[flicker\] render-gone 网页 127\.0\.0\.1:\d+ 进程没了 reason=\S+ exitCode=-?\d+$/)

    // 5 右栏网页那一块（.dview）被拿下又放回去：整块重挂一行；里面的网页被挪动，Chromium 重新挂上（从头载入）一行
    await page.evaluate(() => {
      const v = document.querySelector<HTMLElement>('.win > .dview[data-view="web"]')!
      const p = v.parentNode!
      const next = v.nextSibling
      p.removeChild(v)
      p.insertBefore(v, next)
    })
    await expect.poll(() => flickerLines(run).find((l) => l.includes(' remount '))).toMatch(/\[flicker\] remount div\.dview（web 栏） 整块卸下又挂上$/)
    await expect.poll(() => flickerLines(run).find((l) => l.includes('webview-reattach')), { timeout: 15_000 }).toMatch(/\[flicker\] webview-reattach 网页 127\.0\.0\.1:\d+ 在页面里被移动，网页被拆掉，要从头载入$/)

    // 中间栏一下 0 宽：标签条的观察器量完切「动作只留图标」，标签那一截又变宽，Chromium 报 ResizeObserver loop，记一行是哪个观察器（task-b1xpz）
    expect(flickerLines(run).find((l) => l.includes('ro-loop'))).toMatch(/\[flicker\] ro-loop \S+@index-[\w-]+\.js:\d+ ×\d+/)
    // 一共就这几行，没有别的
    expect(flickerLines(run).map((l) => l.split(' ')[3])).toEqual(['ro-loop', 'zero-width', 'theme-flip', 'reload', 'render-gone', 'remount', 'webview-reattach'])
  } finally {
    await run.close()
  }
})
