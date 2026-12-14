/**
 * 梦游可视化提示（task-o45xb）修前修后并排图：同一个编的库（一份 PDF、它的读 PDF 笔记今天问了第 5、7 页）、假 AI 梦游一晚只做可视化，
 * 窗口 1440×900、界面风格 A，浅色「薄荷」、深色「松林」。每一屏都是真点出来的：
 * - report：首页「立即梦游」→ 图标栏「梦游报告」，左栏报告、底栏；
 * - pdf：图标栏「文件」→ 点那份 PDF，中间开 PDF、左栏文件树；
 * - status：报告那一屏点底栏「梦游可视化 · 2」（修前没有这一项，截同一屏）。
 * CN_SHOTS=<目录> 才跑；CN_SHOT_SIDE=old 配 CN_E2E_MAIN=<修前那一份>/out/main/index.js 截修前，图名前缀 old-，否则 new-。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView, type Running } from './app'
import { dreamNight, openPdfInTree, prepareVizNight, VIZ_FILES } from './fixtures/o45xb-viz'

const OUT = process.env.CN_SHOTS ?? ''
const SIDE = process.env.CN_SHOT_SIDE === 'old' ? 'old' : 'new'
test.skip(!OUT, '只在 CN_SHOTS=<目录> 时截')

async function size(run: Running) {
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await expect.poll(() => run.page.evaluate(() => innerHeight)).toBe(900)
}
const shot = async (page: Page, name: string, theme: string, mouse = true) => {
  if (mouse) await page.mouse.move(1, 1)
  await page.waitForTimeout(900)
  await page.screenshot({ path: join(OUT, `${SIDE}-${name}-${theme}.png`) })
}

/** 交付页上的编号框（<图>.boxes.json）：每个编号框住这几个元素合起来的那一块，按屏幕像素（乘 devicePixelRatio） */
async function boxes(page: Page, name: string, theme: string, items: { n: number; sel: string; what: string; pad?: number }[]) {
  const dpr = await page.evaluate(() => devicePixelRatio)
  const out: { n: number; box: number[]; what: string }[] = []
  for (const it of items) {
    const bs = (await page.locator(it.sel).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => [r.left, r.top, r.right, r.bottom]))) as number[][]
    if (!bs.length) continue
    const p = it.pad ?? 4
    const x0 = Math.min(...bs.map((b) => b[0]!)) - p
    const y0 = Math.min(...bs.map((b) => b[1]!)) - p
    const x1 = Math.max(...bs.map((b) => b[2]!)) + p
    const y1 = Math.max(...bs.map((b) => b[3]!)) + p
    out.push({ n: it.n, box: [x0, y0, x1 - x0, y1 - y0].map((v) => Math.round(v * dpr)), what: it.what })
  }
  writeFileSync(join(OUT, `${SIDE}-${name}-${theme}.boxes.json`), JSON.stringify({ size: [1440 * dpr, 900 * dpr], items: out }, null, 2))
}

for (const theme of ['light', 'dark'] as const) {
  const appearance = { followSystem: false, skin: theme === 'light' ? 'mint' : 'pine', frame: 'a' }
  test(`梦游可视化提示 · ${SIDE} · ${theme}`, async () => {
    test.setTimeout(240_000)
    mkdirSync(OUT, { recursive: true })
    const run = await launch(VIZ_FILES, { CN_AI_FAKE: '1' }, (v) => prepareVizNight(v, appearance))
    const { page } = run
    try {
      await size(run)
      await dreamNight(page)
      await leftView(page, '梦游报告')
      await expect(page.getByRole('complementary', { name: '梦游报告' }).getByTestId('dream-group').first()).toBeVisible()
      await shot(page, 'report', theme)
      await boxes(page, 'report', theme, [
        { n: 1, sel: SIDE === 'new' ? '[data-testid="dream-viz-cards"]' : '.dream-panel [data-testid="dream-group"]:has-text("可视化"), .dream-panel [data-testid="dream-item"][data-group="viz"]', what: SIDE === 'new' ? '可视化排在报告最上面，一张一张卡：缩略图、哪一页问了几轮、打开 · 丢掉 · 收下' : '可视化在收件箱里只是两行字，和别的条目一个样子' },
        { n: 2, sel: '[data-testid="dream-viz-status"]', what: '底栏「梦游可视化 · 2」，冲突后面、同一个样子' },
        { n: 3, sel: '[data-testid="dream-dot"]', what: SIDE === 'new' ? '图标栏「梦游报告」的小圆点：有没看过的才亮' : '图标栏「梦游报告」的小圆点：有没处理的就一直亮', pad: 14 },
      ])
      // 底栏那一项和它的列表（修前没有这一项，截同一屏）
      if (SIDE === 'new') {
        await page.getByTestId('dream-viz-status').click()
        await expect(page.getByTestId('dream-viz-row')).toHaveCount(2)
      }
      await shot(page, 'status', theme, false)
      await boxes(page, 'status', theme, [
        { n: 1, sel: '.vz-pop', what: '点开是列表：每张一行、哪一页问了几轮、「打开」，最下面「查看报告」' },
        { n: 2, sel: '[data-testid="dream-viz-status"]', what: '底栏「梦游可视化 · 2」' },
      ])
      await page.keyboard.press('Escape')
      await leftView(page, '文件')
      await openPdfInTree(page)
      await page.waitForTimeout(2500)
      await shot(page, 'pdf', theme)
      await boxes(page, 'pdf', theme, [
        { n: 1, sel: '.cslot:not([hidden]) [data-testid="dream-viz-bar"]', what: '回到那份 PDF：顶上一行细条，打开 · ×' },
        { n: 2, sel: SIDE === 'new' ? '.ft-row:has([data-testid="ft-viz-new"])' : '.ft-row.ghost', what: SIDE === 'new' ? '文件树里那两张图后面一个小圆点，打开过就没有' : '文件树里那两张图只写「没收下」' },
      ])
    } finally {
      await run.close()
    }
  })
}
