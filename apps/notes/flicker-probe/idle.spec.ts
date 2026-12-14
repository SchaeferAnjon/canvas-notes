/**
 * 「滚网页、滚 AI 对话时屏闪、卡」（task-b1xpz）：主窗口界面进程空闲时 JS 跑满（用户那台 1 小时后 100%）在这里复现、抓 CPU 画像。
 * 照用户那天的样子摆：中间一篇笔记、右栏 AI 一段长对话（图卡、公式）、网页一栏；然后什么都不做，量界面进程的 CPU，抓 10 秒 CPU 画像。
 * FLK_AX=1 打开 Chromium 的无障碍树（用户那台开着：采样里一大半在 AXObjectCacheImpl）。FLK_SHOW=1 窗口上屏（只在录屏那几分钟），否则无头。
 * 不在 pnpm test:e2e 里跑：npx playwright test -c flicker-probe/pw.config.ts idle
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAi, openNote, sendButton } from '../e2e/app'
import { FIG_ANSWER, MATH_ANSWER, TEX_ANSWER } from '../e2e/fixtures/svm-answer'

const OUT = process.env.FLK_OUT ?? join(__dirname, 'out-idle')
const IDLE_S = Number(process.env.FLK_IDLE_S ?? 20)
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

const NOTE = 'SVM 复习.md'
const BODY = `# SVM 复习\n\n${Array.from({ length: 30 }, (_, i) => `${i + 1}. 间隔是 $\\frac{2}{\\|w\\|}$，支持向量落在路沿上。\n`).join('\n')}`

function script(): string {
  const f = join(OUT, 'fake-script.json')
  writeFileSync(
    f,
    JSON.stringify([
      { say: '图', steps: [{ say: FIG_ANSWER }] },
      { say: '公式', steps: [{ say: MATH_ANSWER }] },
      { say: '滑块', steps: [{ say: TEX_ANSWER }] },
    ]),
  )
  return f
}

async function ask(page: Page, q: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' }).first()
  await box.fill(q)
  await box.press('Enter')
  // FLK_BLOCK=毫秒：答着的时候主线程隔一会儿被占住这么久（同用户那台忙的时候：网页、PDF、样式重算一帧几百毫秒），
  // 占之前先来一次窗口 resize（几处 ResizeObserver、resize 监听里 setState，排一个非同步的更新）
  const block = Number(process.env.FLK_BLOCK ?? 0)
  const t0 = Date.now()
  while (block && Date.now() - t0 < 60_000 && !(await sendButton(chat(page)).first().isVisible()))
    await page.evaluate((ms) => {
      window.dispatchEvent(new Event('resize'))
      setTimeout(() => {
        const t = performance.now()
        while (performance.now() - t < ms);
      }, 0)
    }, block).then(() => page.waitForTimeout(300))
  await expect(sendButton(chat(page)).first()).toBeVisible({ timeout: 60_000 })
}

test('空闲时主窗口界面进程的 CPU', async () => {
  test.setTimeout(15 * 60_000)
  mkdirSync(OUT, { recursive: true })
  const run = await launch({ [NOTE]: BODY }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: process.env.FLK_SAY_MS ?? '0', CN_E2E_LOOPS_OK: '1' })
  const { app, page } = run
  const loops: string[] = []
  page.on('console', (m) => /Maximum update|#185|ResizeObserver loop/.test(m.text()) && loops.push(`${new Date().toISOString().slice(11, 23)} ${m.text().slice(0, 160)}`))
  page.on('pageerror', (e) => /Maximum update|#185|ResizeObserver loop/.test(e.message) && loops.push(`${new Date().toISOString().slice(11, 23)} pageerror ${e.message.slice(0, 160)}`))
  try {
    if (process.env.FLK_AX === '1') await app.evaluate(({ app }) => app.setAccessibilitySupportEnabled(true))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1512, 900))
    await openNote(page, 'SVM 复习')
    await openAi(page)
    const rafPerSec = await page.evaluate(
      () =>
        new Promise<number>((r) => {
          let n = 0
          const t0 = performance.now()
          const f = () => (performance.now() - t0 < 1000 ? (n++, requestAnimationFrame(f)) : r(n))
          requestAnimationFrame(f)
          setTimeout(() => r(n), 1500)
        }),
    )
    console.log('rAF 每秒', rafPerSec)
    if (process.env.FLK_THROTTLE) {
      const c = await page.context().newCDPSession(page)
      await c.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.FLK_THROTTLE) })
    }
    const t0 = Date.now()
    for (let i = 0; i < Number(process.env.FLK_ROUNDS ?? 2); i++) for (const q of ['画个图', '写公式', '拖滑块']) await ask(page, `${q} ${i}`)
    console.log(`问完 ${((Date.now() - t0) / 1000).toFixed(1)} 秒；死循环报错 ${loops.length} 条`)
    for (const l of loops.slice(0, 8)) console.log('  ', l)
    const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId())
    const cpu = async () => {
      await app.evaluate(({ app }) => app.getAppMetrics())
      await page.waitForTimeout(IDLE_S * 1000)
      return app.evaluate(({ app }, p) => app.getAppMetrics().find((m) => m.pid === p)?.cpu.percentCPUUsage ?? -1, pid)
    }
    await page.mouse.move(5, 500)
    console.log(`空闲 ${IDLE_S} 秒，界面进程 CPU %`, (await cpu()).toFixed(1))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
    await cdp.send('Profiler.start')
    await page.waitForTimeout(10_000)
    const { profile } = await cdp.send('Profiler.stop')
    writeFileSync(join(OUT, 'idle.cpuprofile'), JSON.stringify(profile))
    console.log(`再空闲 ${IDLE_S} 秒，界面进程 CPU %`, (await cpu()).toFixed(1))
  } finally {
    await run.close()
  }
})
