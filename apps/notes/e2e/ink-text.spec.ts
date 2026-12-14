/**
 * 白板手写转成文字（task-276m4，2026-12-14 用户选方向 A「选中就转」）。假 AI（CN_AI_FAKE=1）认字，照用户的路走四个入口：
 * - 选中笔迹的操作条「颜色 · 转成文字 ｜ 删除」（不压着左边工具板）：手写右边先出「正在转换…」转圈的卡，× 取消；出错留在这张卡上（重试、换一家、移除），
 *   重试转好原地换成一张普通的卡（位置行记 ink-from，公式排版），闪一圈、不出提示；笔迹文件一个字节不动；卡右上的笔形标记点了选中原笔迹、闪一下；⌘Z 一步撤掉；
 * - 手写上右键「转成文字 · 颜色 › ｜ 删除」；空白处右键「手写转成文字」（都转过了灰掉）；⌘K「手写转成文字」。
 */
import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acts, launch, openAi, openNote, pane, type Running, sendButton } from './app'
import { armMenus, enabledOf, menuLabels, openedMenu, pickMenu } from './menu'
import { encodePoints } from '@cn/format'
import { BOARD, BOARD_PATH, GROUP, INK_PATH, inkFile, strokes } from './ink-text-samples'

const INK = inkFile()

const mint = (vault: string) => {
  const ud = join(vault, '..', 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'mint', frame: 'b' } }))
}

/** 手写上有墨的一点（窗口坐标）：笔迹画布上最左上那个深的像素 */
const inkPoint = (page: Page) =>
  page.evaluate(() => {
    const cv = document.querySelector<HTMLCanvasElement>('[data-testid="db-ink"]')!
    const r = cv.getBoundingClientRect()
    const k = cv.width / r.width
    const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data
    for (let y = 0; y < cv.height; y += 2) for (let x = 0; x < cv.width; x += 2) if (d[(y * cv.width + x) * 4 + 3]! > 220) return { x: r.left + x / k, y: r.top + y / k }
    return null
  })

/** 手写在窗口里的右边、顶（白板坐标换算，加上笔宽的一半） */
const inkRect = (page: Page) =>
  page.evaluate(
    ([gx, gy, pts]) => {
      const plane = document.querySelector<HTMLElement>('.db-plane')!
      const r = plane.getBoundingClientRect()
      const z = Number(getComputedStyle(plane).zoom) || 1
      const xs = pts.map((p) => p[0]!)
      const ys = pts.map((p) => p[1]!)
      return { left: r.left + (gx + Math.min(...xs)) * z, right: r.left + (gx + Math.max(...xs)) * z, top: r.top + (gy + Math.min(...ys)) * z, z }
    },
    [GROUP.x, GROUP.y, strokes().flat().map((p) => [p.x, p.y])] as const,
  )

async function openBoard(run: Running) {
  const { page } = run
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(887)
  await openNote(page, '物理复习')
  await acts(page).getByRole('tab', { name: '白板' }).click()
  const board = pane(page).getByTestId('doc-board')
  await expect(board.getByTestId('db-ink')).toHaveAttribute('data-strokes', String(strokes().length))
  await page.waitForTimeout(400)
  return board
}

async function selectInk(page: Page) {
  const p = (await inkPoint(page))!
  await page.mouse.click(p.x, p.y)
  await expect(page.getByTestId('ink-selbar')).toBeVisible()
}

test('选中手写「转成文字」：转圈的卡、取消、出错重试、转好成卡（ink-from、笔迹文件不动）、笔形标记回到原笔迹、⌘Z 撤掉', async () => {
  test.setTimeout(300_000)
  const gates = mkdtempSync(join(tmpdir(), 'cn-ink-gates-'))
  const hold = join(gates, 'hold')
  const fail = join(gates, 'ok')
  const log = join(gates, 'turns.jsonl')
  const run = await launch({ [BOARD_PATH]: BOARD, [INK_PATH]: INK }, { CN_AI_FAKE: '1', CN_FAKE_INK_HOLD: hold, CN_FAKE_INK_FAIL: fail, CN_FAKE_TURN_LOG: log }, mint)
  const { page, vault } = run
  const md = () => readFileSync(join(vault, BOARD_PATH), 'utf8')
  const ink = () => readFileSync(join(vault, INK_PATH), 'utf8')
  try {
    const board = await openBoard(run)
    await selectInk(page)
    const bar = page.getByTestId('ink-selbar')
    // 操作条：已选 N 笔 · 颜色 · 转成文字 ｜ 删除；转成文字在颜色后面、删除前面
    await expect(bar.locator('button')).toHaveText(['颜色', '转成文字', '删除'])
    await expect(bar).toContainText(`已选 ${strokes().length} 笔`)
    // 不压着左边工具板（设计稿浅色那张压住了「子白板」）
    const pal = (await board.locator('.bpal').boundingBox())!
    const bb = (await bar.boundingBox())!
    expect(bb.x).toBeGreaterThanOrEqual(pal.x + pal.width)

    // ---- 点「转成文字」：选中取消、操作条收起，手写右边空 24 出一张「正在转换…」的卡；× 取消，文件一个字节不动 ----
    await bar.getByRole('button', { name: '转成文字' }).click()
    await expect(bar).toBeHidden()
    const job = board.getByTestId('ink-job')
    await expect(job).toHaveAttribute('data-state', 'wait')
    await expect(job).toContainText('正在转换…')
    await expect(job.locator('svg.ci.spin')).toBeVisible()
    const r0 = await inkRect(page)
    const jb = (await job.boundingBox())!
    expect(jb.x - r0.right).toBeGreaterThan(20 * r0.z)
    expect(jb.x - r0.right).toBeLessThan(34 * r0.z)
    expect(Math.abs(jb.y - r0.top)).toBeLessThan(8)
    await job.getByRole('button', { name: '取消' }).click()
    await expect(job).toHaveCount(0)
    expect(md()).toBe(BOARD)
    expect(ink()).toBe(INK)

    // ---- 再转一次：这一次认不出来（假 AI 答不出），卡上是 AI 出错那一块：一句原因、重试、换一家、移除 ----
    await selectInk(page)
    await bar.getByRole('button', { name: '转成文字' }).click()
    await expect(job).toHaveAttribute('data-state', 'wait')
    writeFileSync(hold, '')
    await expect(job).toHaveAttribute('data-state', 'err', { timeout: 30_000 })
    await expect(job.getByTestId('ai-error')).toContainText('长时间无响应')
    await expect(job.locator('.acts button')).toHaveText(['重试', '换一家', '移除'])
    expect(md()).toBe(BOARD)
    // 重试：这一回认出来了，原地换成一张卡
    writeFileSync(fail, '')
    await job.getByRole('button', { name: '重试' }).click()
    const card = board.locator('.db-card.placed.hw')
    await expect(card).toHaveCount(1, { timeout: 30_000 })
    await expect(job).toHaveCount(0)
    await expect(card).toContainText('牛二')
    await expect(card.locator('.katex')).toHaveCount(2)
    await expect(card).toHaveClass(/\bflash\b/)
    // 不弹「已转换」提示；顶上也不出「1 张卡已离开所属节」：这张卡生来就在空白处，不是从哪一节拖出来的
    await expect(board.locator('.db-toast, [role="status"].toast')).toHaveCount(0)
    await page.waitForTimeout(800)
    await expect(board.locator('.db-hint', { hasText: '离开所属节' })).toHaveCount(0)
    // 文件：文末一张空白处的卡，位置行记 ink-from；前面一个字节不动；笔迹文件一个字节不动
    await expect.poll(md).not.toBe(BOARD)
    const after = md()
    expect(after.startsWith(BOARD)).toBe(true)
    expect(after.slice(BOARD.length)).toMatch(/^\n<!-- card id=d1 x=\d+ y=\d+ free=1 ink-from=hw01 ink-sig=[0-9a-f]{8} -->\n牛二 \$F = ma\$\n力大 → \$a\$ 大\n$/)
    expect(ink()).toBe(INK)
    // 交给 AI 的：Sonnet，一张图
    const turns = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { ink?: boolean; model?: string; png?: number })
    const inkTurns = turns.filter((x) => x.ink)
    expect(inkTurns.length).toBeGreaterThanOrEqual(2)
    expect(new Set(inkTurns.map((x) => x.model))).toEqual(new Set(['sonnet']))
    // 卡就在刚才转圈那张的位置
    const cb = (await card.boundingBox())!
    expect(Math.abs(cb.x - jb.x)).toBeLessThan(2)
    expect(Math.abs(cb.y - jb.y)).toBeLessThan(2)

    // ---- 卡右上的笔形标记：提示「显示笔迹」；点了选中原来那几笔、选中框闪一下 ----
    const mark = card.getByTestId('hw-mark')
    await expect(mark).toHaveAttribute('data-tip', '显示笔迹')
    await expect(mark).toHaveAttribute('aria-label', '来自手写 · 显示笔迹')
    const mb = (await mark.boundingBox())!
    expect(Math.round(cb.x + cb.width - (mb.x + mb.width))).toBe(9)
    expect(Math.round(mb.y - cb.y)).toBe(9)
    await page.mouse.click(5, 880)
    await expect(bar).toBeHidden()
    await mark.click()
    await expect(bar).toBeVisible()
    await expect(bar).toContainText(`已选 ${strokes().length} 笔`)
    await expect(page.getByTestId('ink-flash')).toBeVisible()
    // 手写整块都在画面里：不挪白板
    const r1 = await inkRect(page)
    expect(Math.abs(r1.left - r0.left)).toBeLessThan(1)
    // 白板往右挪到手写出了画面左边（卡还看得到）：点标记，白板平滑地移过来，手写回到画面里
    await page.keyboard.press('Escape')
    await board.evaluate((el) => {
      const w = el.querySelector<HTMLElement>('.board-wrap')!
      w.scrollLeft += 380
    })
    await expect.poll(async () => (await inkRect(page)).right).toBeLessThan((await board.locator('.bpal').boundingBox())!.x + 100)
    await mark.click()
    await expect.poll(async () => (await inkRect(page)).left, { timeout: 10_000 }).toBeGreaterThan(pal.x + pal.width)
    await expect(bar).toContainText(`已选 ${strokes().length} 笔`)

    // ---- ⌘Z：一步撤掉这张卡（文件回到原样），笔迹不动 ----
    await page.keyboard.press('Escape')
    await page.mouse.click(1300, 820)
    await page.keyboard.press('Meta+z')
    await expect.poll(md).toBe(BOARD)
    await expect(card).toHaveCount(0)
    expect(ink()).toBe(INK)
    expect(existsSync(join(vault, '附件/物理复习/笔迹.ink'))).toBe(true)
  } finally {
    await run.close()
  }
})

test('手写上右键「转成文字 · 颜色 › ｜ 删除」、空白处右键「手写转成文字」（转过了灰掉）、⌘K「手写转成文字」', async () => {
  test.setTimeout(300_000)
  const run = await launch({ [BOARD_PATH]: BOARD, [INK_PATH]: INK }, { CN_AI_FAKE: '1', CN_FAKE_INK_TEXT: '力大 → a 大' }, mint)
  const { page, vault } = run
  const md = () => readFileSync(join(vault, BOARD_PATH), 'utf8')
  try {
    const board = await openBoard(run)
    await armMenus(run)

    // ---- 手写上右键：选中那一组，菜单三项 ----
    const p = (await inkPoint(page))!
    await page.mouse.click(p.x, p.y, { button: 'right' })
    const m = await openedMenu(run)
    expect(menuLabels(m)).toEqual(['转成文字', '颜色', '删除'])
    expect(menuLabels(m.find((x) => x.label === '颜色')!.submenu!)).toEqual(['黑', '蓝', '红', '绿', '橙'])
    expect(m.find((x) => x.label === '颜色')!.submenu!.find((x) => x.label === '黑')!.checked).toBe(true)
    await expect(page.getByTestId('ink-selbar')).toBeVisible()
    await pickMenu(run, '转成文字')
    const card = board.locator('.db-card.placed.hw')
    await expect(card).toHaveCount(1, { timeout: 30_000 })
    await expect(card).toContainText('力大 → a 大')
    await expect.poll(md).toMatch(/free=1 ink-from=hw01 ink-sig=[0-9a-f]{8} -->\n力大 → a 大\n/)

    // ---- 空白处右键：「拍导图」下面「手写转成文字」，都转过了灰掉 ----
    await page.mouse.click(1300, 820, { button: 'right' })
    let em = await openedMenu(run)
    expect(menuLabels(em)).toContain('手写转成文字')
    expect(menuLabels(em).indexOf('手写转成文字')).toBe(menuLabels(em).indexOf('拍导图') + 1)
    expect(enabledOf(em, '手写转成文字')).toBe(false)
    await run.app.evaluate(() => {
      const g = globalThis as unknown as { cnMenu: { cb?: () => void } | null }
      const cb = g.cnMenu?.cb
      g.cnMenu = null
      cb?.()
    })

    // ⌘Z 撤掉卡：手写又是没转过的，空白处右键那一项能点；点了整块白板转（一块一张卡）
    await page.mouse.click(1300, 820)
    await page.keyboard.press('Meta+z')
    await expect(card).toHaveCount(0)
    await expect.poll(md).toBe(BOARD)
    await page.mouse.click(1300, 820, { button: 'right' })
    em = await openedMenu(run)
    expect(enabledOf(em, '手写转成文字')).toBe(true)
    await pickMenu(run, '手写转成文字')
    await expect(card).toHaveCount(1, { timeout: 30_000 })
    await page.mouse.click(1300, 820)
    await page.keyboard.press('Meta+z')
    await expect.poll(md).toBe(BOARD)

    // ---- ⌘K「手写转成文字」：同空白处那一项 ----
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('手写转成文字')
    await page.locator('.pal-row', { hasText: '手写转成文字' }).first().click()
    await expect(card).toHaveCount(1, { timeout: 30_000 })
    await expect.poll(md).toMatch(/ink-from=hw01 ink-sig=[0-9a-f]{8} -->\n力大 → a 大\n$/)
  } finally {
    await run.close()
  }
})

/** 在手写那一组（hw01）末尾补写一笔（像 iPad 同步下来）：一横，在「力大→a大」下面 */
const oneMore = (ink: string) => {
  const pts = [0, 20, 40, 60, 80].map((x, k) => ({ x, y: 120, w: 3.4, f: 0.6, t: k / 240, az: 0, al: Math.PI / 2, h: 3.4, o: 1 }))
  return ink + `{"id":"zz000001","g":"hw01","pen":"pen","c":"#1d2421","p":"${encodePoints(pts)}"}\n`
}

test('转过以后同一组补写一笔：整块白板转时再转一张（原来那张不动），没变时灰着', async () => {
  test.setTimeout(300_000)
  const run = await launch({ [BOARD_PATH]: BOARD, [INK_PATH]: INK }, { CN_AI_FAKE: '1', CN_FAKE_INK_TEXT: '牛二 F=ma' }, mint)
  const { page, vault } = run
  const md = () => readFileSync(join(vault, BOARD_PATH), 'utf8')
  try {
    const board = await openBoard(run)
    await armMenus(run)
    await page.mouse.click(1300, 820, { button: 'right' })
    await pickMenu(run, '手写转成文字')
    const cards = board.locator('.db-card.placed.hw')
    await expect(cards).toHaveCount(1, { timeout: 30_000 })
    await expect.poll(md).toContain('ink-from=hw01')
    const first = md()
    // 笔没变：灰着
    await page.mouse.click(1300, 820, { button: 'right' })
    expect(enabledOf(await openedMenu(run), '手写转成文字')).toBe(false)
    await run.app.evaluate(() => {
      const g = globalThis as unknown as { cnMenu: { cb?: () => void } | null }
      const cb = g.cnMenu?.cb
      g.cnMenu = null
      cb?.()
    })
    // 同一组补写一笔（外面写进笔迹文件，像 iPad 同步下来）
    writeFileSync(join(vault, INK_PATH), oneMore(INK))
    await expect(board.getByTestId('db-ink')).toHaveAttribute('data-strokes', String(strokes().length + 1), { timeout: 30_000 })
    await page.mouse.click(1300, 820, { button: 'right' })
    const m = await openedMenu(run)
    expect(enabledOf(m, '手写转成文字')).toBe(true)
    await pickMenu(run, '手写转成文字')
    await expect(cards).toHaveCount(2, { timeout: 30_000 })
    await expect.poll(md).not.toBe(first)
    // 原来那张一个字节不动，新的一张记着新的指纹
    expect(md().startsWith(first)).toBe(true)
    const sigs = [...md().matchAll(/ink-sig=([0-9a-f]{8})/g)].map((x) => x[1])
    expect(sigs).toHaveLength(2)
    expect(sigs[0]).not.toBe(sigs[1])
  } finally {
    await run.close()
  }
})

test('AI 调「手写转成文字」：白板上也先出「正在转换…」的卡，转好原地换成卡', async () => {
  test.setTimeout(300_000)
  const gates = mkdtempSync(join(tmpdir(), 'cn-ink-ai-'))
  const hold = join(gates, 'hold')
  const run = await launch({ [BOARD_PATH]: BOARD, [INK_PATH]: INK }, { CN_AI_FAKE: '1', CN_FAKE_INK_HOLD: hold }, mint)
  const { page, vault } = run
  const md = () => readFileSync(join(vault, BOARD_PATH), 'utf8')
  try {
    const board = await openBoard(run)
    await openAi(page)
    const box = page.getByRole('complementary', { name: 'AI 对话' }).getByRole('textbox', { name: '问 AI' })
    await box.fill('把手写转成文字')
    await box.press('Enter')
    const job = board.getByTestId('ink-job')
    await expect(job).toHaveAttribute('data-state', 'wait', { timeout: 60_000 })
    await expect(job).toContainText('正在转换…')
    const r0 = await inkRect(page)
    const jb = (await job.boundingBox())!
    expect(jb.x).toBeGreaterThan(r0.right)
    expect(md()).toBe(BOARD)
    writeFileSync(hold, '')
    const card = board.locator('.db-card.placed.hw')
    await expect(card).toHaveCount(1, { timeout: 60_000 })
    await expect(job).toHaveCount(0)
    await expect.poll(md).toMatch(/free=1 ink-from=hw01 ink-sig=[0-9a-f]{8} -->\n牛二 \$F = ma\$/)
    // 卡落在转圈那张的位置
    const cb = (await card.boundingBox())!
    expect(Math.abs(cb.x - jb.x)).toBeLessThan(2)
    expect(Math.abs(cb.y - jb.y)).toBeLessThan(2)
    await expect(board.locator('.db-hint', { hasText: '离开所属节' })).toHaveCount(0)
    // 这一轮答完：转出来的卡是用户自己写的字，不包成「AI 写的」块（设计稿 A），卡上照旧是笔形标记
    await expect(sendButton(page.getByRole('complementary', { name: 'AI 对话' }))).toBeVisible({ timeout: 60_000 })
    await page.waitForTimeout(1500)
    expect(md()).not.toContain('[!ai')
    await expect(card.locator('.ai-head, [data-testid="ai-head"]')).toHaveCount(0)
    await expect(card.getByTestId('hw-mark')).toBeVisible()
  } finally {
    await run.close()
  }
})
