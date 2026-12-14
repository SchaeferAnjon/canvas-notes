/**
 * 链接预览浮窗里引到那一段的竖线（peek.tsx 的 pk-hitbar）和打开文档时跳到那一块闪的那道（insert-flash.ts）同一处换算（doc-zoom.ts 的 rangeBox，task-oc3qr），
 * 左沿同在正文左边外 8。中间栏放大到 125% 时弹预览：竖线上下沿和被链接那一节差 2 像素以内，竖线贴着正文（离正文 4 到 8）。
 * 浮窗挂在 body 上，没有自己的缩放，也不跟着中间栏放大（中间栏 125% 时浮窗里还是 100%）；鼠标停在浮窗上按「放大」也不缩它、不缩中间栏。
 * 文档里的链接 ⌘ 悬停、AI 回答里的链接单点各走一遍。真按键，CN_E2E=1 窗口不上屏，假 AI。
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, openAi, openNote, pane, type Running } from './app'

const para = (s: string, n: number) => Array.from({ length: n }, (_, i) => `${s}（第 ${i + 1} 段）：先把材料读一遍，再按问题去原文里找对应的地方，找到了就记下页码和原话。`)
const TARGET = [
  '# 目标',
  '',
  ...para('开头', 6).flatMap((p) => [p, '']),
  '## 方法',
  '',
  '方法这一段：先读再写。',
  '',
  '| 步骤 | 做什么 |',
  '| --- | --- |',
  '| 读 | 读完<br>记下页码 |',
  '| 写 | 写成一段 |',
  '',
  '方法小结：表上两步走完再动笔。',
  '',
  '## 结果',
  '',
  ...para('结果', 4).flatMap((p) => [p, '']),
].join('\n')
const START = ['# 起点', '', '看 [方法那段](../课程/目标.md#方法)。', ''].join('\n')
const ASK = '方法那段在哪'
const SCRIPT = [{ say: ASK, steps: [{ say: '在 [方法那段](课程/目标.md#方法)。' }] }]

const layer = (page: Page, d: number) => page.locator(`.pk[data-depth="${d}"]`)

/** 菜单「显示 › 放大」：鼠标停在 where 上按 ⌘+ 走的就是它（同 oc3qr-jump-mark.spec.ts） */
async function zoomAt(run: Running, where: Locator, times: number) {
  const b = (await where.boundingBox())!
  await run.page.mouse.move(b.x + b.width / 2, b.y + 40)
  for (let i = 0; i < times; i++) await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!.submenu!.items.find((i) => i.label === '放大')!.click())
}

/** 浮窗里被链接的那一节（从「方法」到「方法小结」，表格那块也算）和竖线：上下沿差 2 以内，竖线（左边那 2px）在正文左边外侧、离正文 4 到 8 */
async function barFits(l: Locator, label: string) {
  await expect(l.locator('.pk-hitbar')).toBeVisible()
  await l.page().waitForTimeout(400)
  const got = await l.evaluate((pk) => {
    const content = pk.querySelector('.cm-content')!
    const kids = [...content.children] as HTMLElement[]
    const a = kids.findIndex((k) => (k.textContent ?? '').startsWith('方法') && k.classList.contains('cm-line'))
    const z = kids.findIndex((k) => (k.textContent ?? '').includes('方法小结'))
    const rs = kids.slice(a, z + 1).map((k) => k.getBoundingClientRect())
    const bar = pk.querySelector('.pk-hitbar')!.getBoundingClientRect()
    const line = parseFloat(getComputedStyle(pk.querySelector('.pk-hitbar')!).borderLeftWidth)
    return {
      target: { top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)), left: content.getBoundingClientRect().left },
      bar: { top: bar.top, bottom: bar.bottom, left: bar.left, lineRight: bar.left + line },
      zoom: content.currentCSSZoom,
      found: a >= 0 && z >= a,
    }
  })
  console.log(label, JSON.stringify(got))
  expect(got.found, label).toBe(true)
  // 浮窗没有自己的缩放，也不跟着中间栏
  expect(got.zoom, `${label} 浮窗不缩放`).toBe(1)
  expect.soft(Math.abs(got.bar.top - got.target.top), `${label} 上沿`).toBeLessThanOrEqual(2)
  expect.soft(Math.abs(got.bar.bottom - got.target.bottom), `${label} 下沿`).toBeLessThanOrEqual(2)
  expect.soft(got.bar.lineRight, `${label} 竖线在正文左边外侧`).toBeLessThanOrEqual(got.target.left)
  expect.soft(got.target.left - got.bar.lineRight, `${label} 竖线贴着正文`).toBeLessThanOrEqual(8)
  expect.soft(got.target.left - got.bar.lineRight, `${label} 竖线不压字`).toBeGreaterThanOrEqual(4)
  return got
}

test('中间栏放大到 125%：文档里 ⌘ 悬停、AI 回答里单点弹的预览，竖线贴着被链接的那一节（上下沿差 2 以内，离正文 4 到 8，和打开文档那道一样）；浮窗不跟着缩放，鼠标停在浮窗上按放大也不缩', async () => {
  test.setTimeout(120_000)
  const dir = mkdtempSync(join(tmpdir(), 'cn-peekzoom-'))
  const script = join(dir, 'script.json')
  writeFileSync(script, JSON.stringify(SCRIPT))
  const run = await launch({ '收件箱/起点.md': START, '课程/目标.md': TARGET }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '起点')
    const content = pane(page).locator('.cm-content')
    await zoomAt(run, content, 2)
    await expect.poll(() => content.evaluate((e) => e.currentCSSZoom)).toBeCloseTo(1.25, 3)

    // 1 文档里 ⌘ 悬停链到标题的链接
    const link = pane(page).locator('.cm-link', { hasText: '方法那段' })
    await link.hover()
    await page.keyboard.down('Meta')
    await expect(layer(page, 0).locator('.pk-t')).toHaveText('目标')
    await page.keyboard.up('Meta')
    const a = await barFits(layer(page, 0), '125% · 文档里 ⌘ 悬停')

    // 鼠标停在浮窗上按「放大」：浮窗不缩，中间栏也不跟着变
    await zoomAt(run, layer(page, 0).locator('.pk-body'), 1)
    await page.waitForTimeout(300)
    expect(await layer(page, 0).locator('.cm-content').evaluate((e) => e.currentCSSZoom)).toBe(1)
    expect(await content.evaluate((e) => e.currentCSSZoom)).toBeCloseTo(1.25, 3)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('peek')).toHaveCount(0)

    // 2 AI 回答里单点
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const ta = chat.getByRole('textbox', { name: '问 AI' })
    await ta.fill(ASK)
    await ta.press('Enter')
    const cite = chat.getByTestId('ai-msg').last().locator('a.cite', { hasText: '方法那段' })
    await expect(cite).toBeVisible({ timeout: 15_000 })
    await cite.click()
    await expect(layer(page, 0).locator('.pk-t')).toHaveText('目标')
    const b = await barFits(layer(page, 0), '125% · AI 回答里单点')
    await page.keyboard.press('Escape')

    // 和打开文档时跳到那一块闪的那道同一个位置：竖线离正文一样远
    await openNote(page, '起点')
    await page.keyboard.down('Meta')
    await pane(page).locator('.cm-link', { hasText: '方法那段' }).click()
    await page.keyboard.up('Meta')
    const flash = pane(page).locator('.cm-flashbar:not([hidden])')
    await expect(flash).toBeVisible()
    const f = await flash.evaluate((e) => e.getBoundingClientRect().right)
    const left = await pane(page).locator('.cm-content').evaluate((e) => e.getBoundingClientRect().left)
    const zoom = await pane(page).locator('.cm-content').evaluate((e) => e.currentCSSZoom)
    // 打开文档那道放大后离正文也放大（8 × 缩放）；浮窗里是 100%，换算回 100% 比
    expect(Math.abs((left - f) / zoom - (a.target.left - a.bar.lineRight))).toBeLessThanOrEqual(1)
    expect(Math.abs(a.target.left - a.bar.lineRight - (b.target.left - b.bar.lineRight))).toBeLessThanOrEqual(1)
  } finally {
    await run.close()
  }
})
