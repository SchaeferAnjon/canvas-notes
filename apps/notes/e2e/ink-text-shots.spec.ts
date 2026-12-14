/**
 * 手写转成文字（task-276m4）交付页的截图：和设计稿 手写转文字 方向 A 同一块白板、同一个窗口（1440 × 887）、同两套主题（薄荷、深湖），
 * 只截中间这一栏（设计稿也只截这一栏，2 倍像素 2212 × 1180）。平时跳过：
 *   CN_SHOTS=<文件夹> npx playwright test e2e/ink-text-shots.spec.ts
 * CN_SHOTS_TAG：文件名前缀（修后 / 修前）；拿开发版跑修前：CN_E2E_MAIN=<开发版的 out/main/index.js>，开发版没有「转成文字」，只截选中那一张
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acts, launch, openAi, openNote, pane, type Running } from './app'
import { encodePoints } from '@cn/format'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { BOARD, BOARD_PATH, INK_PATH, inkFile, strokes } from './ink-text-samples'

const OUT = process.env.CN_SHOTS ?? ''
const TAG = process.env.CN_SHOTS_TAG ?? '修后'
test.skip(!OUT, '截图才跑：CN_SHOTS=<文件夹>')

const SKINS: [string, string][] = [
  ['mint', '浅色'],
  ['petrol', '深色'],
]

/** 中间这一栏（带标签页那一行），设计稿截的也是这一块：宽是这一栏的宽，高 590 */
const centerRect = (page: Page) =>
  page.evaluate(() => {
    let el = document.querySelector<HTMLElement>('.pane:not([hidden])')!
    while (el.parentElement && !el.querySelector('[data-testid="tab-acts"]')) el = el.parentElement
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: 590 }
  })

async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(500)
  const r = await centerRect(run.page)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })).toPNG().toString('base64'), r)
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(b64, 'base64'))
}

const inkPoint = (page: Page) =>
  page.evaluate(() => {
    const cv = document.querySelector<HTMLCanvasElement>('[data-testid="db-ink"]')!
    const r = cv.getBoundingClientRect()
    const k = cv.width / r.width
    const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data
    for (let y = 0; y < cv.height; y += 2) for (let x = 0; x < cv.width; x += 2) if (d[(y * cv.width + x) * 4 + 3]! > 220) return { x: r.left + x / k, y: r.top + y / k }
    return null
  })

for (const [skin, tone] of SKINS) {
  test(`手写转成文字截图 ${tone}`, async () => {
    test.setTimeout(240_000)
    const run = await launch({ [BOARD_PATH]: BOARD, [INK_PATH]: inkFile() }, { CN_AI_FAKE: '1', CN_FAKE_INK_MS: '1500' }, (vault) => {
      const ud = join(vault, '..', 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(887)
      await openNote(page, '物理复习')
      await acts(page).getByRole('tab', { name: '白板' }).click()
      const board = pane(page).getByTestId('doc-board')
      await expect(board.getByTestId('db-ink')).toHaveAttribute('data-strokes', String(strokes().length))
      const hint = board.locator('.db-hint-x').first()
      if (await hint.isVisible().catch(() => false)) await hint.click()
      await page.mouse.click(5, 880)
      await page.waitForTimeout(600)
      const p = (await inkPoint(page))!
      await page.mouse.click(p.x, p.y)
      const bar = page.getByTestId('ink-selbar')
      await expect(bar).toBeVisible()
      await page.mouse.move(1300, 860)
      await shot(run, `${TAG}-${tone}-1-选中`)
      const btn = bar.getByRole('button', { name: '转成文字' })
      if (!(await btn.count())) return
      // 停在「转成文字」上：提示
      await btn.hover()
      await expect(page.locator('.tip, [role="tooltip"]').filter({ hasText: '所选笔迹转成一张文字卡片' }).first()).toBeVisible({ timeout: 5000 }).catch(() => undefined)
      await shot(run, `${TAG}-${tone}-2-提示`)
      await btn.click()
      const job = board.getByTestId('ink-job')
      await expect(job).toHaveAttribute('data-state', 'wait')
      await page.mouse.move(1300, 860)
      await shot(run, `${TAG}-${tone}-3-转换中`)
      const card = board.locator('.db-card.placed.hw')
      await expect(card).toHaveCount(1, { timeout: 30_000 })
      await page.waitForTimeout(2400)
      await shot(run, `${TAG}-${tone}-4-转好`)
      // 顶上那条「1 张卡已离开所属节 · 摆回原样」（空白处多了一行位置，白板原有的提示）点 × 收起，再截和设计稿对照的那张
      const top = board.locator('.db-hint-x').first()
      if (await top.isVisible().catch(() => false)) await top.click()
      // 点卡上的笔形标记：回到原笔迹（设计稿修后那张就是这个样子）
      await page.mouse.click(5, 880)
      await card.getByTestId('hw-mark').click()
      await expect(bar).toBeVisible()
      await page.mouse.move(1300, 860)
      await page.waitForTimeout(300)
      await shot(run, `${TAG}-${tone}-5-回到原笔迹-闪`)
      await page.waitForTimeout(2400)
      await shot(run, `${TAG}-${tone}-6-回到原笔迹`)
      // 悬停标记：提示「显示笔迹」、底色深一档
      await card.getByTestId('hw-mark').hover()
      await shot(run, `${TAG}-${tone}-7-标记悬停`)
    } finally {
      await run.close()
    }
  })

  test(`手写转成文字出错截图 ${tone}`, async () => {
    test.skip(TAG !== '修后')
    test.setTimeout(240_000)
    const run = await launch({ [BOARD_PATH]: BOARD, [INK_PATH]: inkFile() }, { CN_AI_FAKE: '1', CN_FAKE_INK_FAIL: '/nonexistent/cn-ink-ok' }, (vault) => {
      const ud = join(vault, '..', 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(887)
      await openNote(page, '物理复习')
      await acts(page).getByRole('tab', { name: '白板' }).click()
      const board = pane(page).getByTestId('doc-board')
      await expect(board.getByTestId('db-ink')).toHaveAttribute('data-strokes', String(strokes().length))
      const hint = board.locator('.db-hint-x').first()
      if (await hint.isVisible().catch(() => false)) await hint.click()
      await page.mouse.click(5, 880)
      const p = (await inkPoint(page))!
      await page.mouse.click(p.x, p.y)
      await page.getByTestId('ink-selbar').getByRole('button', { name: '转成文字' }).click()
      const job = board.getByTestId('ink-job')
      await expect(job).toHaveAttribute('data-state', 'err', { timeout: 30_000 })
      await page.mouse.move(1300, 860)
      await shot(run, `${TAG}-${tone}-8-出错`)
    } finally {
      await run.close()
    }
  })
}

/** 手写那一组（hw01）末尾补写一笔（像 iPad 同步下来）：「力大→a大」下面一横 */
const oneMore = (ink: string) => {
  const pts = [0, 20, 40, 60, 80].map((x, k) => ({ x, y: 120, w: 3.4, f: 0.6, t: k / 240, az: 0, al: Math.PI / 2, h: 3.4, o: 1 }))
  return ink + `{"id":"zz000001","g":"hw01","pen":"pen","c":"#1d2421","p":"${encodePoints(pts)}"}\n`
}

for (const [skin, tone] of SKINS) {
  test(`三处修正截图 ${tone}`, async () => {
    test.skip(TAG !== '修后')
    test.setTimeout(300_000)
    const gates = mkdtempSync(join(tmpdir(), 'cn-ink-shots-'))
    const hold = join(gates, 'hold')
    const run = await launch({ [BOARD_PATH]: BOARD, [INK_PATH]: inkFile() }, { CN_AI_FAKE: '1', CN_FAKE_INK_HOLD: hold }, (vault) => {
      const ud = join(vault, '..', 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    })
    const { page, vault } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
      await expect.poll(() => page.evaluate(() => innerHeight)).toBe(887)
      await openNote(page, '物理复习')
      await acts(page).getByRole('tab', { name: '白板' }).click()
      const board = pane(page).getByTestId('doc-board')
      await expect(board.getByTestId('db-ink')).toHaveAttribute('data-strokes', String(strokes().length))
      const hint = board.locator('.db-hint-x').first()
      if (await hint.isVisible().catch(() => false)) await hint.click()
      // ---- AI 调「手写转成文字」：白板上先出「正在转换…」的卡 ----
      await openAi(page)
      const box = page.getByRole('complementary', { name: 'AI 对话' }).getByRole('textbox', { name: '问 AI' })
      await box.fill('把手写转成文字')
      await box.press('Enter')
      const job = board.getByTestId('ink-job')
      await expect(job).toHaveAttribute('data-state', 'wait', { timeout: 60_000 })
      await page.mouse.move(1000, 860)
      await shot(run, `修正-${tone}-1-AI转换中`)
      writeFileSync(hold, '')
      const cards = board.locator('.db-card.placed.hw')
      await expect(cards).toHaveCount(1, { timeout: 60_000 })
      await page.waitForTimeout(2600)
      // 转好：顶上不出「1 张卡已离开所属节」
      await shot(run, `修正-${tone}-2-AI转好没有提示`)
      // ---- 同一组补写一笔：整块白板转时再转一张，原来那张不动 ----
      writeFileSync(join(vault, INK_PATH), oneMore(inkFile()))
      await expect(board.getByTestId('db-ink')).toHaveAttribute('data-strokes', String(strokes().length + 1), { timeout: 30_000 })
      await page.keyboard.press('Meta+k')
      await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('手写转成文字')
      await page.locator('.pal-row', { hasText: '手写转成文字' }).first().click()
      await expect(cards).toHaveCount(2, { timeout: 60_000 })
      await page.waitForTimeout(2600)
      await page.mouse.move(1000, 860)
      await shot(run, `修正-${tone}-3-补写后再转一张`)
    } finally {
      await run.close()
    }
  })
}
