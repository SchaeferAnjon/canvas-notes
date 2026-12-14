/**
 * 白板新卡让开手写（task-03bb7，2026-12-14 用户定：放在当前画面里不压手写、也不压别的卡的空处；画面里找不到空处时放到手写外沿，并把画面挪过去）、
 * 编辑中的卡挡住底下的笔迹。规矩是 @cn/format 的 clearSpot（iPad 同一个，apps/apple/test/ink-clear-fixtures.test.ts 逐条对照）。
 * - 一块写了半屏手写的白板放大到 140%，依次用各个入口新建：工具板「卡片」「待办」「子白板」、右键空白处「新卡片」、双击空白处、从访达拖图、⌘V 贴图，
 *   本来要放的地方都压着手写；每一张都不压手写、不压别的卡、整张在画面里（每一张验完把白板还原，下一张照同一块白板放）；
 * - 画面写满时点「卡片」：新卡在那一行手写外沿，画面挪过去露出它（浅色、深色）；
 * - 改一张压在红笔上的卡（浅色、深色）：卡里看不到红笔。
 * CN_SHOTS=目录 时截图（交付页的修前修后）。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { freeInkBoxes, splitDoc } from '@cn/format'
import { acts, launch, openNote, pane, waitSaved, type Running } from './app'
import { armMenus, pickMenu } from './menu'
import { scribble } from './ink-samples'

const SHOTS = process.env.CN_SHOTS
const BOARD_PATH = '满板.md'
const INK_PATH = '附件/满板/笔迹.ink'
const RED = '#9f2323'
/** 画面左上角（让开工具板、顶上那条以后）对着白板上哪一点：东西都摆在白板坐标正的地方，四周都有白板 */
const V0 = { x: 400, y: 300 }

type Box = { x: number; y: number; w: number; h: number }
type Row = { x: number; y: number; len: number; c?: string }

const md = (cards: string[] = []) => `---\ntype: board\n---\n# 满板\n\n${cards.join('\n\n')}${cards.length ? '\n' : ''}`

/** 一行「字」一组：组原点 (x, y)、长 len、颜色 c；一组一块（freeInkBoxes），行和行之间分得开 */
function inkFile(rows: Row[]): string {
  const out = ['{"ink":1}']
  rows.forEach((r, i) => {
    const g = `row${String(i).padStart(5, '0')}`
    out.push(JSON.stringify({ g, x: r.x, y: r.y }))
    out.push(JSON.stringify({ id: `${g}a`, g, pen: 'pen', c: r.c ?? '#1d2421', seed: i, p: scribble(r.len, i + 1) }))
  })
  return out.join('\n') + '\n'
}

const skinPrep = (skin: string) => (vault: string) => {
  const ud = join(vault, '..', 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
}

async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(b64, 'base64'))
}

const board = (page: Page) => pane(page).getByTestId('doc-board')

/** 白板坐标 → 窗口坐标 */
const toScreen = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => {
    const p = document.querySelector<HTMLElement>('.db-plane')!
    const r = p.getBoundingClientRect()
    const z = Number(getComputedStyle(p).zoom) || 1
    return { x: r.left + x * z, y: r.top + y * z }
  }, [x, y] as const)

/** 画面里能放新卡的那一块（白板坐标，和 DocBoardView.openArea 同一个算法：左让工具板 92、上 64、右下 16） */
const openArea = (page: Page): Promise<Box> =>
  page.evaluate(() => {
    const w = document.querySelector<HTMLElement>('.db-board .board-wrap')!.getBoundingClientRect()
    const p = document.querySelector<HTMLElement>('.db-plane')!
    const r = p.getBoundingClientRect()
    const z = Number(getComputedStyle(p).zoom) || 1
    const x = Math.max(0, (w.left + 92 - r.left) / z)
    const y = Math.max(0, (w.top + 64 - r.top) / z)
    return { x, y, w: (w.right - 16 - r.left) / z - x, h: (w.bottom - 16 - r.top) / z - y }
  })

/** 白板上空白处的卡、列、草稿现在画在哪（白板坐标） */
const shownCards = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector<HTMLElement>('.db-plane')!
    const r = p.getBoundingClientRect()
    const z = Number(getComputedStyle(p).zoom) || 1
    // 开头那一组没有卡时是一个空的、不画底的列（外面改过文件以后会有）：不算
    return [...p.querySelectorAll<HTMLElement>('.db-card.placed, .db-col, .db-card.editing.draft')].filter((el) => !(el.matches('.db-col.bare') && !el.querySelector('.db-card'))).map((el) => {
      const b = el.getBoundingClientRect()
      return { x: (b.left - r.left) / z, y: (b.top - r.top) / z, w: b.width / z, h: b.height / z, text: el.innerText.slice(0, 40), draft: el.classList.contains('draft') }
    })
  })

const hits = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const inside = (a: Box, v: Box) => a.x >= v.x - 1 && a.y >= v.y - 1 && a.x + a.w <= v.x + v.w + 1 && a.y + a.h <= v.y + v.h + 1

/** 新卡：不压手写、不压别的卡、整张在画面里（画面在挪就等它挪完） */
async function expectClear(page: Page, ink: Box[], card: Box, others: Box[], label: string) {
  const onInk = ink.filter((b) => hits(card, b))
  expect(onInk, `${label}：压着手写 ${JSON.stringify(onInk)}，卡 ${JSON.stringify(card)}`).toEqual([])
  const onCard = others.filter((b) => hits(card, b))
  expect(onCard, `${label}：压着别的卡 ${JSON.stringify(onCard)}，卡 ${JSON.stringify(card)}`).toEqual([])
  await expect.poll(async () => inside(card, await openArea(page)), { message: `${label}：卡 ${JSON.stringify(card)} 不在画面 ${JSON.stringify(await openArea(page))} 里`, timeout: 5000 }).toBe(true)
}

/** 文件里最后一张空白处的卡 */
const lastPlaced = (text: string) => {
  const b = splitDoc(text)
  const u = b.placed[b.placed.length - 1]
  return u ? { x: u.place!.x, y: u.place!.y, text: u.text.trim() } : null
}

/** 把画面挪到：画面左上角（让开工具板、顶上那条）对着白板上 V0 */
async function scrollTo(page: Page, at: { x: number; y: number }) {
  await page.evaluate(([x, y]) => {
    const w = document.querySelector<HTMLElement>('.db-board .board-wrap')!
    const p = document.querySelector<HTMLElement>('.db-plane')!
    const z = Number(getComputedStyle(p).zoom) || 1
    const wr = w.getBoundingClientRect()
    const r = p.getBoundingClientRect()
    w.scrollLeft += r.left + x * z - (wr.left + 92)
    w.scrollTop += r.top + y * z - (wr.top + 64)
  }, [at.x, at.y] as const)
  await expect
    .poll(async () => {
      const v = await openArea(page)
      return Math.abs(v.x - at.x) < 2 && Math.abs(v.y - at.y) < 2 ? 'ok' : JSON.stringify(v)
    })
    .toBe('ok')
}

/** 打开白板、放到 140%（比例记在本机 localStorage，先记好再切到白板），等笔迹画出来，画面挪到 V0 */
async function openAt140(run: Running, strokes: number) {
  const { page } = run
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1512, 888))
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(888)
  await page.evaluate((p) => localStorage.setItem('cn.boardZoom:' + p, '1.4'), BOARD_PATH)
  await openNote(page, '满板')
  await acts(page).getByRole('tab', { name: '白板' }).click()
  await expect(board(page)).toBeVisible()
  await expect.poll(() => page.locator('.db-plane').evaluate((el) => Number(getComputedStyle(el).zoom))).toBeCloseTo(1.4, 2)
  await expect(board(page).getByTestId('db-ink')).toHaveAttribute('data-strokes', String(strokes), { timeout: 20_000 })
  const hint = board(page).locator('.db-hint-x').first()
  if (await hint.isVisible().catch(() => false)) await hint.click()
  await scrollTo(page, V0)
  await page.waitForTimeout(300)
}

/** 白板上一张新的宽图（800 × 400，PNG 字节，base64）：拖图、贴图用 */
const widePng = (page: Page) =>
  page.evaluate(async () => {
    const c = new OffscreenCanvas(800, 400)
    const x = c.getContext('2d')!
    x.fillStyle = '#cfe8dc'
    x.fillRect(0, 0, 800, 400)
    x.fillStyle = '#12805a'
    x.fillRect(60, 60, 680, 280)
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    let s = ''
    for (const v of b) s += String.fromCharCode(v)
    return btoa(s)
  })

/** 窗口截图这一块（窗口坐标）里红笔的像素有几个（红比绿、蓝都高出 60 以上） */
async function redIn(page: Page, b: { x: number; y: number; width: number; height: number }) {
  const png = (await page.screenshot({ clip: b })).toString('base64')
  return page.evaluate(async (png) => {
    const bm = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }))
    const c = new OffscreenCanvas(bm.width, bm.height)
    const x = c.getContext('2d')!
    x.drawImage(bm, 0, 0)
    const d = x.getImageData(0, 0, bm.width, bm.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i]! - Math.max(d[i + 1]!, d[i + 2]!) > 60) n++
    return n
  }, png)
}

test('140% 写了半屏手写的白板：工具板卡片、待办、子白板，右键新卡片，双击空白处，拖图、贴图，新卡都在画面里的空处，不压手写、不压别的卡', async () => {
  test.setTimeout(400_000)
  // 画面 758 × 500（140% 时的白板坐标）：左边 600 宽写满一行一行的手写（行距 70，比一张新卡矮，塞不进去），右边空着一条；已有的一张卡在右下
  const rows: Row[] = []
  for (let y = V0.y - 300; y < V0.y + 900; y += 70) rows.push({ x: V0.x - 300, y, len: 600 })
  const ink = inkFile(rows)
  const inkBoxes = freeInkBoxes(ink)
  const base = md([`<!-- card id=a1 x=${V0.x + 340} y=${V0.y + 420} free=1 -->\n已有的一张卡`])
  const run = await launch({ [BOARD_PATH]: base, [INK_PATH]: ink }, {}, skinPrep('mint'))
  const { page } = run
  const file = () => readFileSync(join(run.vault, BOARD_PATH), 'utf8')
  try {
    await openAt140(run, rows.length)
    await expect(board(page).locator('.db-card.placed', { hasText: '已有的一张卡' })).toBeVisible()
    await shot(run, 'mint-1-半屏手写')
    const v = await openArea(page)
    const others = async () => (await shownCards(page)).filter((c) => !c.draft)
    const draft = board(page).getByTestId('db-draft')
    /** 把白板还原成只有已有那一张卡（外面改文件，白板跟着重读），画面回到 V0，下一张照同一块白板放 */
    const reset = async (label: string) => {
      await waitSaved(page)
      await page.waitForTimeout(500)
      writeFileSync(join(run.vault, BOARD_PATH), base)
      await expect.poll(async () => (await others()).map((c) => c.text).join(' | '), { message: `${label} 以后还原`, timeout: 10_000 }).toBe('已有的一张卡')
      await scrollTo(page, V0)
    }
    /** 本来要放的那一点压着手写（不然这一条测不到让开） */
    const nearOnInk = (p: { x: number; y: number }, h = 96) => expect(inkBoxes.some((b) => hits({ x: p.x, y: p.y, w: 400, h }, b)), `本来要放的 ${JSON.stringify(p)} 应压着手写`).toBe(true)
    /** 草稿出来了：在空处；写几个字放好，写进文件的也在空处 */
    const fill = async (label: string, body: string) => {
      await expect(draft).toBeVisible()
      if (label === '工具板卡片') await shot(run, 'mint-2-工具板卡片刚出来')
      const d = (await shownCards(page)).find((c) => c.draft)!
      await expectClear(page, inkBoxes, { x: d.x, y: d.y, w: d.w, h: 96 }, await others(), label + '（草稿）')
      await page.keyboard.type(body)
      await page.keyboard.press('Meta+Enter')
      await expect(draft).toHaveCount(0)
      await waitSaved(page)
      await expect.poll(() => lastPlaced(file())?.text).toContain(body)
      const p = lastPlaced(file())!
      const all = await others()
      const mine = all.find((c) => c.text.includes(body))!
      await expectClear(page, inkBoxes, { x: p.x, y: p.y, w: 400, h: mine.h }, all.filter((c) => c !== mine), label)
    }
    /** 空白处最后放的那一张（图、子白板卡）：画出来多大照实量 */
    const lastClear = async (label: string) => {
      const p = lastPlaced(file())!
      await expect.poll(async () => (await others()).some((c) => Math.abs(c.x - p.x) < 1 && Math.abs(c.y - p.y) < 1)).toBe(true)
      await page.waitForTimeout(300)
      const all = await others()
      const mine = all.find((c) => Math.abs(c.x - p.x) < 1 && Math.abs(c.y - p.y) < 1)!
      await expectClear(page, inkBoxes, { x: p.x, y: p.y, w: 400, h: mine.h }, all.filter((c) => c !== mine), label)
      return mine
    }
    // 工具板、贴图本来放的地方：画面正中往左 120（屏幕上的点）、画面三分之一高（DocBoardView.centerNear）
    const center = await page.evaluate(() => {
      const w = document.querySelector<HTMLElement>('.db-board .board-wrap')!.getBoundingClientRect()
      const p = document.querySelector<HTMLElement>('.db-plane')!
      const r = p.getBoundingClientRect()
      const z = Number(getComputedStyle(p).zoom) || 1
      return { x: Math.round((w.left + w.width / 2 - 120 * z - r.left) / z), y: Math.round((w.top + w.height / 3 - r.top) / z) }
    })
    // 已有一张空白处的卡：错开 24（board.placed.length % 6）
    nearOnInk({ x: center.x + 24, y: center.y + 24 })

    // 1. 工具板「卡片」
    await board(page).locator('.bpal button[data-kind="card"]').click()
    await fill('工具板卡片', '工具板的卡')
    await reset('工具板卡片')
    // 2. 工具板「待办」
    await board(page).locator('.bpal button[data-kind="todo"]').click()
    await fill('工具板待办', '一条待办')
    await reset('工具板待办')
    // 3. 工具板「子白板」：新白板开在新标签里，回到这块白板，子白板卡在空处
    await board(page).locator('.bpal button[data-kind="board"]').click()
    await expect(page.getByTestId('tab-on').locator('input.tab-rename')).toHaveValue(/^未命名白板/)
    await page.keyboard.press('Escape')
    await page.locator('.tab', { hasText: '满板' }).first().click()
    await expect(board(page)).toBeVisible()
    await expect.poll(() => lastPlaced(file())?.text).toMatch(/^\[\[未命名白板/)
    await lastClear('工具板子白板')
    await reset('工具板子白板')
    // 4. 右键空白处「新卡片」：右键的地方在两行手写中间（压着手写那一块）
    await armMenus(run)
    const r0 = rows.find((r) => r.y > v.y + 60)!
    const at = await toScreen(page, r0.x + 450, r0.y + 35)
    nearOnInk({ x: r0.x + 450 - 24, y: r0.y + 35 - 16 })
    await page.mouse.click(at.x, at.y, { button: 'right' })
    await pickMenu(run, '新卡片')
    await fill('右键新卡片', '右键的卡')
    await reset('右键新卡片')
    // 5. 双击空白处：点在两行手写中间
    const r1 = rows.find((r) => r.y > v.y + 200)!
    const at2 = await toScreen(page, r1.x + 400, r1.y + 35)
    nearOnInk({ x: r1.x + 400 - 24, y: r1.y + 35 - 16 })
    await page.mouse.dblclick(at2.x, at2.y)
    await fill('双击空白处', '双击的卡')
    await shot(run, 'mint-3-双击空白处')
    await reset('双击空白处')
    // 6. 从访达拖一张宽图（800 × 400）到手写上：图片卡按图的比例（400 × 200 加图注）让开
    const png = await widePng(page)
    const n0 = splitDoc(file()).placed.length
    await board(page).evaluate(
      (el, { b64, x, y }) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
        const dt = new DataTransfer()
        dt.items.add(new File([bytes], '一张图.png', { type: 'image/png' }))
        for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: x, clientY: y }))
      },
      { b64: png, x: at2.x, y: at2.y },
    )
    await expect.poll(() => splitDoc(file()).placed.length, { timeout: 20_000 }).toBe(n0 + 1)
    expect(lastPlaced(file())!.text).toMatch(/^!\[/)
    await expect(board(page).locator('.db-card.placed img').last()).toHaveJSProperty('complete', true, { timeout: 20_000 })
    const dropped = await lastClear('拖图')
    expect(dropped.h).toBeGreaterThan(180)
    await shot(run, 'mint-4-拖图')
    await reset('拖图')
    // 7. ⌘V 贴图（剪贴板里一张图）：放在画面正中偏上那一点附近的空处
    await board(page).focus()
    await board(page).evaluate((el, b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const dt = new DataTransfer()
      dt.items.add(new File([bytes], 'image.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    }, png)
    await expect.poll(() => splitDoc(file()).placed.length, { timeout: 20_000 }).toBe(n0 + 1)
    await expect(board(page).locator('.db-card.placed img').last()).toHaveJSProperty('complete', true, { timeout: 20_000 })
    await lastClear('贴图')
  } finally {
    await run.close()
  }
})

for (const skin of ['mint', 'pine'] as const) {
  test(`140% 画面里写满手写（${skin}）：点工具板「卡片」，新卡放在那一行手写外沿，画面挪过去露出它`, async () => {
    test.setTimeout(180_000)
    // 画面上下左右都写满：一行一行从画面左边外写到右边外很远（1800 宽）
    const rows: Row[] = []
    for (let y = V0.y - 300; y < V0.y + 900; y += 70) rows.push({ x: V0.x - 300, y, len: 1800 })
    const ink = inkFile(rows)
    const inkBoxes = freeInkBoxes(ink)
    const run = await launch({ [BOARD_PATH]: md(), [INK_PATH]: ink }, {}, skinPrep(skin))
    const { page } = run
    const file = () => readFileSync(join(run.vault, BOARD_PATH), 'utf8')
    try {
      await openAt140(run, rows.length)
      await shot(run, `${skin}-5-写满`)
      const v0 = await openArea(page)
      await board(page).locator('.bpal button[data-kind="card"]').click()
      const draft = board(page).getByTestId('db-draft')
      await expect(draft).toBeVisible()
      await shot(run, `${skin}-6-卡片刚出来`)
      // 新卡在手写右边外沿（所有手写右边再空 22），画面挪过去了
      const right = Math.max(...inkBoxes.map((b) => b.x + b.w))
      await expect.poll(async () => (await shownCards(page)).find((c) => c.draft)?.x ?? 0).toBeGreaterThanOrEqual(right + 22 - 1)
      const d = (await shownCards(page)).find((c) => c.draft)!
      await expectClear(page, inkBoxes, { x: d.x, y: d.y, w: d.w, h: 96 }, [], '写满时工具板卡片（草稿）')
      expect((await openArea(page)).x).toBeGreaterThan(v0.x + 300)
      await page.keyboard.type('写满时的卡')
      await page.keyboard.press('Meta+Enter')
      await waitSaved(page)
      await expect.poll(() => lastPlaced(file())?.text).toBe('写满时的卡')
      expect(lastPlaced(file())!.x).toBeGreaterThanOrEqual(right + 22 - 1)
    } finally {
      await run.close()
    }
  })

  test(`改一张压在红笔上的卡（${skin}）：卡盖住底下的笔迹，卡里看不到红笔`, async () => {
    test.setTimeout(180_000)
    // 卡在 V0 + (120, 120)，红笔一行一行横穿这张卡（行距 50），卡外也写着
    const card = { x: V0.x + 120, y: V0.y + 120 }
    const rows: Row[] = []
    for (let y = card.y - 60; y < card.y + 200; y += 50) rows.push({ x: card.x - 80, y, len: 560, c: RED })
    const ink = inkFile(rows)
    // 一段长字，卡有四五行高
    const body = '压在红笔上的卡：这一段字写得长一点，让卡在白板上占四五行的高度，红笔一行一行从卡上面横穿过去，改字的时候卡要盖住底下的手写。'
    const run = await launch({ [BOARD_PATH]: md([`<!-- card id=r1 x=${card.x} y=${card.y} free=1 -->\n${body}`]), [INK_PATH]: ink }, {}, skinPrep(skin))
    const { page } = run
    try {
      await openAt140(run, rows.length)
      const el = board(page).locator('.db-card.placed', { hasText: '压在红笔上的卡' })
      await expect(el).toBeVisible()
      const b0 = (await el.boundingBox())!
      const innerOf = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + 8, y: b.y + 8, width: b.width - 16, height: b.height - 16 })
      // 不改时笔迹画在卡上面（Mac 白板笔迹层的设计：手写可以写在卡上）
      expect(await redIn(page, innerOf(b0))).toBeGreaterThan(300)
      await shot(run, `${skin}-7-红笔压着卡`)
      // 双击卡上两行红笔中间的字：进就地改
      // 红笔那几行在卡顶上面 60、下面 -10、40、90……：点在 40 和 90 两行中间
      const at = await toScreen(page, card.x + 200, card.y + 65)
      await page.mouse.dblclick(at.x, at.y)
      const editing = board(page).locator('.db-card.editing')
      await expect(editing).toBeVisible()
      await page.waitForTimeout(400)
      const b1 = (await editing.boundingBox())!
      const red = await redIn(page, innerOf(b1))
      await shot(run, `${skin}-8-改卡`)
      expect(red, `改着的卡里还看得到 ${red} 个红笔的像素`).toBeLessThan(20)
      // 卡外的红笔照样画着
      expect(await redIn(page, { x: b1.x - 70, y: b1.y + 10, width: 50, height: b1.height - 20 })).toBeGreaterThan(50)
      await page.keyboard.press('Escape')
    } finally {
      await run.close()
    }
  })
}
