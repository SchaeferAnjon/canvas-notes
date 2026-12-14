/**
 * 手写转成文字用真的 Claude（Sonnet）走一遍（task-276m4）：测试库的白板上一块设计稿的手写「牛二 F=ma / 力大→a大」，再加识别评估 41mg 的三块样本
 * （中文一行、英文一行、一个公式，公开数据集里真人写的笔画），一块块选中、点「转成文字」，看转出来的卡、点笔形标记回到原笔迹。要联网、花额度，平时跳过：
 *   CN_REAL_AI=1 CN_INK_SAMPLES=<评估目录>/samples.json CN_SHOTS=<截图文件夹> npx playwright test e2e/ink-text-real.spec.ts
 * 测试模式（窗口不上屏幕）、临时库。识别出的字和用时打在输出里
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encodePoints } from '@cn/format'
import { acts, launch, openNote, pane, type Running } from './app'
import { BOARD, BOARD_PATH, INK_PATH, inkFile, strokes } from './ink-text-samples'

test.skip(!process.env.CN_REAL_AI || !process.env.CN_INK_SAMPLES, '真 AI 才跑：CN_REAL_AI=1 CN_INK_SAMPLES=…')
test.setTimeout(15 * 60_000)

type Sample = { id: string; truth: string; strokes: [number, number][][] }
/** 评估的样本放到白板上的哪（白板坐标） */
const PLACES: [string, number, number][] = [
  ['zh-07', 24, 520],
  ['en-00', 24, 610],
  ['math-06', 24, 720],
]

function boardInk(): string {
  const all = JSON.parse(readFileSync(process.env.CN_INK_SAMPLES!, 'utf8')) as Sample[]
  const lines = inkFile().trimEnd().split('\n')
  for (const [id, x, y] of PLACES) {
    const s = all.find((v) => v.id === id)!
    const g = id.replace(/-/g, '')
    lines.push(`{"g":"${g}","x":${x},"y":${y}}`)
    s.strokes.forEach((pts, i) => {
      if (!pts.length) return
      const p = encodePoints(pts.map(([px, py], k) => ({ x: px, y: py, w: 3.4, f: 0.8, t: k * 8, az: 0, al: Math.PI / 2, h: 3.4, o: 1 })))
      lines.push(`{"id":"${g}s${i}","g":"${g}","pen":"pen","c":"#1d2421","p":"${p}"}`)
    })
  }
  return lines.join('\n') + '\n'
}

async function shot(run: Running, name: string) {
  const out = process.env.CN_SHOTS
  if (!out) return
  await run.page.waitForTimeout(400)
  const r = await run.page.evaluate(() => {
    let el = document.querySelector<HTMLElement>('.pane:not([hidden])')!
    while (el.parentElement && !el.querySelector('[data-testid="tab-acts"]')) el = el.parentElement
    const b = el.getBoundingClientRect()
    return { x: b.left, y: b.top, width: b.width, height: b.height }
  })
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })).toPNG().toString('base64'), r)
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, `${name}.png`), Buffer.from(b64, 'base64'))
}

/** 点一组手写：白板坐标 (x, y) 起、w × h 那一块里第一个有墨的点 */
const inkPointIn = (page: Page, x: number, y: number, w: number, h: number) =>
  page.evaluate(
    ([x, y, w, h]) => {
      const plane = document.querySelector<HTMLElement>('.db-plane')!
      const pr = plane.getBoundingClientRect()
      const z = Number(getComputedStyle(plane).zoom) || 1
      const cv = document.querySelector<HTMLCanvasElement>('[data-testid="db-ink"]')!
      const r = cv.getBoundingClientRect()
      const k = cv.width / r.width
      const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data
      const x0 = Math.round((pr.left + x * z - r.left) * k)
      const y0 = Math.round((pr.top + y * z - r.top) * k)
      for (let yy = y0; yy < y0 + h * z * k; yy += 2) for (let xx = x0; xx < x0 + w * z * k; xx += 2) if (d[(yy * cv.width + xx) * 4 + 3]! > 200) return { x: r.left + xx / k, y: r.top + yy / k }
      return null
    },
    [x, y, w, h] as const,
  )

test('真 Sonnet：设计稿的手写、中文一行、英文一行、一个公式，一块块转成文字', async () => {
  const run = await launch({ [BOARD_PATH]: BOARD, [INK_PATH]: boardInk() }, {}, (vault) => {
    const ud = join(vault, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: process.env.CN_SKIN ?? 'mint', frame: 'b' } }))
  })
  const { page, vault } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(887)
    await openNote(page, '物理复习')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board.getByTestId('db-ink')).toHaveAttribute('data-strokes', /\d+/)
    const hint = board.locator('.db-hint-x').first()
    if (await hint.isVisible().catch(() => false)) await hint.click()
    await page.mouse.click(5, 880)
    await shot(run, '真Sonnet-0-白板')
    const blocks: [string, number, number, number, number][] = [
      ['设计稿手写', 24, 330, 300, 110],
      ['zh-07', 24, 520, 300, 45],
      ['en-00', 24, 610, 420, 62],
      ['math-06', 24, 720, 150, 82],
    ]
    const cards = board.locator('.db-card.placed.hw')
    for (const [name, x, y, w, h] of blocks) {
      const p = (await inkPointIn(page, x, y, w, h))!
      expect(p, `${name} 找不到有墨的点`).not.toBeNull()
      await page.mouse.click(p.x, p.y)
      const bar = page.getByTestId('ink-selbar')
      await expect(bar).toBeVisible()
      const n = await cards.count()
      const t0 = Date.now()
      await bar.getByRole('button', { name: '转成文字' }).click()
      await expect(board.getByTestId('ink-job')).toHaveCount(1)
      await expect(cards).toHaveCount(n + 1, { timeout: 180_000 })
      const secs = ((Date.now() - t0) / 1000).toFixed(1)
      const md = readFileSync(join(vault, BOARD_PATH), 'utf8')
      const last = md.trimEnd().split('\n<!-- card').pop()
      console.log(`\n【${name} · ${secs} 秒】<!-- card${last}`)
      await page.mouse.click(5, 880)
    }
    await page.waitForTimeout(2500)
    await shot(run, '真Sonnet-1-四块转好')
    // 点公式那张卡的笔形标记：回到原笔迹
    await cards.last().getByTestId('hw-mark').click()
    await expect(page.getByTestId('ink-selbar')).toBeVisible()
    await page.mouse.move(1300, 860)
    await page.waitForTimeout(300)
    await shot(run, '真Sonnet-2-点标记回到公式')
    console.log(`\n笔迹文件一个字节没动：${readFileSync(join(vault, INK_PATH), 'utf8') === boardInk()}；手写一共 ${strokes().length} 笔（设计稿那块）`)
  } finally {
    await run.close()
  }
})
