// 并排对照图（task-k0v8u 梦游界面重新设计，界面 C2 线：生长、时间线）：窗口 1440×900、界面风格 A，浅色薄荷、深色松林各一套，
// 左 demo（/private/tmp/canvas-notes-visual/205-梦游界面重新设计/proto.html#dir=b&view=growth…）右软件，同一屏：生长图、点开一晚、时间线、时间线点一处。
// 平时跳过：CN_SHOTS=<目录> npx playwright test e2e/k0v8u-growth-shots.spec.ts（demo 那边用 CN_CHROMIUM 指的 Chromium，没给用 Playwright 自带的）
import { chromium, expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView, type Running } from './app'
import { DREAM205_LAST } from './fixtures/dream205'
import { NOW205, prepareGrowth205 } from './fixtures/growth205'

const SHOTS = process.env.CN_SHOTS
test.skip(!SHOTS, '截对照图才跑：CN_SHOTS=<目录>')
test.setTimeout(10 * 60_000)

const PROTO = 'file:///private/tmp/canvas-notes-visual/205-%E6%A2%A6%E6%B8%B8%E7%95%8C%E9%9D%A2%E9%87%8D%E6%96%B0%E8%AE%BE%E8%AE%A1/proto.html'
const CHROMIUM = { ...(process.env.CN_CHROMIUM ? { executablePath: process.env.CN_CHROMIUM } : {}) }
const W = 1440
const H = 900

async function winShot(run: Running): Promise<Buffer> {
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  return Buffer.from(b64, 'base64')
}

/** 左右拼成一张，上面一行写哪边是哪边 */
async function pair(name: string, left: Buffer, right: Buffer) {
  const b = await chromium.launch(CHROMIUM)
  const p = await b.newPage({ viewport: { width: W * 2 + 24, height: H + 40 } })
  const img = (x: Buffer) => `data:image/png;base64,${x.toString('base64')}`
  const col = (t: string, x: Buffer) => `<div><div style="height:32px;line-height:32px;color:#fff;padding-left:8px">${t}</div><img src="${img(x)}" style="width:${W}px;display:block"></div>`
  await p.setContent(`<body style="margin:0;background:#888;font:14px -apple-system"><div style="display:flex;gap:24px;align-items:flex-start">${col('demo', left)}${col('软件', right)}</div></body>`)
  await p.waitForTimeout(200)
  writeFileSync(join(SHOTS!, `${name}.png`), await p.screenshot({ fullPage: true }))
  await b.close()
}

/** demo 那边：点到同样的几屏（动画停下来再截：#g 的 data-playing 变空） */
async function demoShots(theme: 'light' | 'dark'): Promise<Record<string, Buffer>> {
  const b = await chromium.launch(CHROMIUM)
  const p = await b.newPage({ viewport: { width: W, height: H } })
  const out: Record<string, Buffer> = {}
  const settle = async () => {
    await p.waitForTimeout(500)
    await p.waitForFunction(() => document.querySelector<HTMLElement>('#g')?.dataset.playing === '', null, { timeout: 30_000 })
    await p.waitForTimeout(1200)
  }
  await p.goto('about:blank')
  await p.goto(`${PROTO}#dir=b&theme=${theme}&ran=1&view=growth`)
  await settle()
  out['growth'] = await p.screenshot()
  await p.click('#side [data-night="21"]')
  await p.waitForTimeout(900)
  out['night'] = await p.screenshot()
  await p.click('#side [data-night="21"]')
  await p.evaluate(() => (window as unknown as { S?: { _grow?: { pick(id: string): void } } }).S?._grow?.pick('小论文计划'))
  await p.goto('about:blank')
  await p.goto(`${PROTO}#dir=b&theme=${theme}&ran=1&view=growth&gmode=thing&thing=t1`)
  await settle()
  out['things'] = await p.screenshot()
  await p.click('#side [data-thing="t1"]')
  await settle()
  out['timeline'] = await p.screenshot()
  await p.click('.tl-it[data-id="4"]')
  await p.waitForTimeout(600)
  out['timeline-card'] = await p.screenshot()
  await b.close()
  return out
}

const canvas = (page: Page) => page.getByTestId('growth-canvas')

/** many：真 AI 那种数据量（这晚 40 多条、时间线一件 8 处、同一刻两处，fixtures/growth205.ts） */
async function appShots(theme: 'light' | 'dark', many = false): Promise<Record<string, Buffer>> {
  const skin = theme === 'light' ? 'mint' : 'pine'
  const run = await launch(DREAM205_LAST, { CN_DREAM_NOW: NOW205 }, prepareGrowth205({ followSystem: false, skin, frame: 'a' }, true, many))
  const { page } = run
  const out: Record<string, Buffer> = {}
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await page.waitForTimeout(300)
    await leftView(page, '生长')
    // 打开先从头长一遍：等它长起来、再等它长完
    await expect(canvas(page)).toHaveAttribute('data-playing', '1', { timeout: 30_000 })
    await expect(canvas(page)).toHaveAttribute('data-playing', '', { timeout: 30_000 })
    await page.waitForTimeout(1800)
    out['growth'] = await winShot(run)
    await page.getByTestId('growth-night').filter({ hasText: '11-21' }).click()
    await page.waitForTimeout(900)
    out['night'] = await winShot(run)
    await page.getByTestId('growth-night').filter({ hasText: '11-21' }).click()
    await page.getByTestId('growth-seg-thing').click()
    await expect(page.getByTestId('growth-thing')).toHaveCount(many ? 4 : 3)
    out['things'] = await winShot(run)
    await page.locator(`[data-testid="growth-thing"][data-id="${many ? 'm1' : 't1'}"]`).click()
    await expect(page.getByTestId('timeline-canvas')).toHaveAttribute('data-shown', many ? '8' : '6', { timeout: 20_000 })
    await expect(page.getByTestId('timeline-canvas')).toHaveAttribute('data-playing', '', { timeout: 20_000 })
    await page.waitForTimeout(800)
    out['timeline'] = await winShot(run)
    await page.getByTestId('timeline-row').nth(3).click()
    await page.waitForTimeout(600)
    out['timeline-card'] = await winShot(run)
  } finally {
    await run.close()
  }
  return out
}

/**
 * 生长图和时间线的动效录成帧（16:10，1440×900 的窗口）：每帧记下画布上会变的数（日子、篇数、时间线画了几处），
 * 证明截到的是在动；CN_GIF=<目录> 时才跑，帧和 frames.json 存进去，ffmpeg 拼 GIF 在外面做
 */
test('生长图、时间线动效录帧', async () => {
  test.skip(!process.env.CN_GIF, '录动效才跑：CN_GIF=<目录>')
  const dir = process.env.CN_GIF!
  mkdirSync(dir, { recursive: true })
  const run = await launch(DREAM205_LAST, { CN_DREAM_NOW: NOW205 }, prepareGrowth205({ followSystem: false, skin: 'mint', frame: 'a' }))
  const { page } = run
  const log: { f: string; day: string | null; notes: string | null; tl: string | null }[] = []
  let k = 0
  const grab = async () => {
    const f = `f${String(k++).padStart(4, '0')}.jpg`
    const [png, day, notes, tl] = await Promise.all([
      // 录帧要快：缩到 1152 宽、存 JPEG（截一帧几十毫秒）
      run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).resize({ width: 1152 }).toJPEG(88).toString('base64')).then((x) => Buffer.from(x, 'base64')),
      canvas(page).getAttribute('data-day', { timeout: 50 }).catch(() => null),
      canvas(page).getAttribute('data-notes', { timeout: 50 }).catch(() => null),
      page.getByTestId('timeline-canvas').getAttribute('data-shown', { timeout: 50 }).catch(() => null),
    ])
    writeFileSync(join(dir, f), png)
    log.push({ f, day, notes, tl })
  }
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await page.waitForTimeout(300)
    await leftView(page, '生长')
    await expect(canvas(page)).toHaveAttribute('data-playing', '1', { timeout: 30_000 })
    while ((await canvas(page).getAttribute('data-playing')) === '1') await grab()
    for (let i = 0; i < 8; i++) await grab()
    await page.getByTestId('growth-seg-thing').click()
    await page.getByTestId('growth-thing').filter({ hasText: '基线用哪套数据' }).click()
    await expect(page.getByTestId('timeline-canvas')).toHaveAttribute('data-playing', '1', { timeout: 20_000 })
    while ((await page.getByTestId('timeline-canvas').getAttribute('data-playing')) === '1') await grab()
    await page.getByTestId('timeline-row').nth(3).click()
    for (let i = 0; i < 10; i++) await grab()
    writeFileSync(join(dir, 'frames.json'), JSON.stringify(log, null, 1))
  } finally {
    await run.close()
  }
})

for (const theme of ['light', 'dark'] as const)
  for (const many of [false, true]) {
    const tag = many ? 'growth-many' : 'growth'
    test(`生长、时间线并排图（${theme === 'light' ? '浅色薄荷' : '深色松林'}${many ? '，真 AI 那种数据量' : ''}）`, async () => {
      mkdirSync(SHOTS!, { recursive: true })
      const app = await appShots(theme, many)
      const demo = process.env.CN_SHOTS_APP_ONLY ? null : await demoShots(theme)
      for (const [k, v] of Object.entries(app)) {
        writeFileSync(join(SHOTS!, `app-${tag}-${k}-${theme}.png`), v)
        if (demo?.[k]) await pair(`${tag}-${k}-${theme}`, demo[k]!, v)
      }
    })
  }
