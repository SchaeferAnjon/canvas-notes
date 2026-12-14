// 文档和白板播本地视频（task-va5o6，用户：「首先可以做成支持播放视频」）。真点：
// 1. 文档里 ![](x.mp4) 和 ![[x.mp4]] 画成播放器：没声音的 3 秒短片自己循环放、静音、平时没有控制条、鼠标停上去才出；
//    有声音的 6 秒视频不自己放、露控制条，点画面真在放（paused 变 false、currentTime 往前走），两种写法都试；点没声音那段进看大图，看大图里也在放。
// 2. 白板看法里同样两种卡：短片自己循环、有声的点了放。
// 3. 笔记重命名（附件文件夹跟着挪）、再移动到别的文件夹以后，视频还在、还能放。
import { expect, test, type Locator, type Page } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acts, launch, leftView, openNote, pane, type Running } from './app'
import { armMenus, pickMenu } from './menu'

const FIX = join(__dirname, 'fixtures')
const SILENT = readFileSync(join(FIX, 'clip-silent.mp4'))
const SOUND = readFileSync(join(FIX, 'clip-sound.mp4'))
const NOTE = '# 视频笔记\n\n一段没有声音的短片。\n\n![短片](附件/视频笔记/短片.mp4)\n\n一段有声音的讲解。\n\n![讲解](附件/视频笔记/讲解.mp4)\n\n同一段，Obsidian 写法。\n\n![[讲解.mp4]]\n\n结尾。\n'
const VAULT: Record<string, string | Buffer> = {
  '视频笔记.md': NOTE,
  '附件/视频笔记/短片.mp4': SILENT,
  '附件/视频笔记/讲解.mp4': SOUND,
}

const SHOTS = process.env.CN_SHOTS
async function shot(run: Running, name: string) {
  if (!SHOTS) return
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(b64, 'base64'))
}

const state = (v: Locator) =>
  v.evaluate((e: HTMLVideoElement) => ({ mode: e.dataset.mode, paused: e.paused, t: e.currentTime, loop: e.loop, muted: e.muted, controls: e.controls, ready: e.readyState }))

/** 在放：没停、时间往前走 */
async function playing(v: Locator) {
  await expect.poll(async () => (await state(v)).paused).toBe(false)
  const t0 = (await state(v)).t
  await expect.poll(async () => (await state(v)).t, { timeout: 5000 }).toBeGreaterThan(t0 + 0.2)
}

async function checkLoop(v: Locator) {
  await expect(v).toHaveAttribute('data-mode', 'loop')
  await playing(v)
  const s = await state(v)
  expect([s.loop, s.muted]).toEqual([true, true])
}

async function checkVideo(page: Page, v: Locator) {
  await expect(v).toHaveAttribute('data-mode', 'video')
  const s = await state(v)
  expect([s.paused, s.controls, s.loop]).toEqual([true, true, false])
  // 点画面中间（不是控制条）：真在放，有声音
  await v.scrollIntoViewIfNeeded()
  const b = (await v.boundingBox())!
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 3)
  await playing(v)
  expect((await state(v)).muted).toBe(false)
  // 再点一下停
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 3)
  await expect.poll(async () => (await state(v)).paused).toBe(true)
}

test('文档里：无声短片自己循环放、悬停才出控制条；有声视频 ![](…) 和 ![[…]] 都露控制条、点了才放；点短片看大图也在放；文件不变', async () => {
  const run = await launch(VAULT)
  const { page, vault } = run
  try {
    await openNote(page, '视频笔记')
    const vids = pane(page).locator('.cm-content .cm-image video')
    await expect(vids).toHaveCount(3)
    await expect(pane(page).locator('.cm-content .cm-image img')).toHaveCount(0)
    await expect(pane(page).locator('.cm-content .cm-image.broken')).toHaveCount(0)
    const loop = vids.nth(0)
    await checkLoop(loop)
    expect((await state(loop)).controls).toBe(false)
    // 当动图放的和图一样（偏好「图片原比例最高400」）：原比例、不放大、不宽过这一栏、最高 400、圆角 10
    const box = await loop.evaluate((e) => { const v = e as HTMLVideoElement; const r = v.getBoundingClientRect(); return { w: r.width, h: r.height, vw: v.videoWidth, vh: v.videoHeight, r: getComputedStyle(v).borderRadius, col: v.closest('.cm-content')!.getBoundingClientRect().width } })
    expect(Math.abs(box.w / box.h / (box.vw / box.vh) - 1)).toBeLessThan(0.02)
    expect(box.w).toBeLessThanOrEqual(Math.min(box.vw, box.col) + 0.5)
    expect(box.h).toBeLessThanOrEqual(400.5)
    expect(box.r).toBe('10px')
    await shot(run, 'doc-1-短片在放')
    // 鼠标停上去出控制条，移开收起
    await loop.hover()
    await expect.poll(async () => (await state(loop)).controls).toBe(true)
    await shot(run, 'doc-2-悬停出控制条')
    await page.mouse.move(5, 5)
    await expect.poll(async () => (await state(loop)).controls).toBe(false)

    await checkVideo(page, vids.nth(1))
    await shot(run, 'doc-3-有声视频')
    // ![[讲解.mp4]]：一样的播放器
    await checkVideo(page, vids.nth(2))
    // 有声视频按原比例，320×180 的不放大
    const vb = await vids.nth(1).evaluate((e) => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height }))
    expect(Math.abs(vb.w / vb.h - 16 / 9)).toBeLessThan(0.05)
    expect(vb.w).toBeLessThanOrEqual(321)

    // 点短片画面：看大图，里面也在放（静音、循环），Esc 关
    await loop.scrollIntoViewIfNeeded()
    const lb = (await loop.boundingBox())!
    await page.mouse.click(lb.x + lb.width / 2, lb.y + 30)
    const big = page.getByRole('dialog', { name: '查看大图' })
    await expect(big.locator('video')).toBeVisible()
    await expect(big.locator('p')).toHaveText('短片.mp4 · 第 1 个，共 3 个')
    // 看大图里也照规则：没声音的短片静音循环
    const bv = big.locator('video')
    await playing(bv)
    expect(await bv.evaluate((e: HTMLVideoElement) => [e.loop, e.muted])).toEqual([true, true])
    await shot(run, 'doc-4-看大图')
    await page.keyboard.press('Escape')
    await expect(big).toHaveCount(0)
    expect(readFileSync(join(vault, '视频笔记.md'), 'utf8')).toBe(NOTE)
  } finally {
    await run.close()
  }
})

test('白板看法里：短片卡自己循环放，有声视频卡点了才放', async () => {
  const run = await launch(VAULT)
  const { page, vault } = run
  try {
    await openNote(page, '视频笔记')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board).toBeVisible()
    const vids = board.locator('.db-img video')
    await expect(vids).toHaveCount(3)
    await checkLoop(vids.nth(0))
    await shot(run, 'board-1-白板')
    await checkVideo(page, vids.nth(1))
    await checkVideo(page, vids.nth(2))
    expect(readFileSync(join(vault, '视频笔记.md'), 'utf8')).toBe(NOTE)
  } finally {
    await run.close()
  }
})

test('笔记重命名、移到别的文件夹以后：附件文件夹跟着走，视频还在、还能放', async () => {
  const run = await launch({ ...VAULT, '课程/.gitkeep': '' })
  const { page, vault } = run
  try {
    await openNote(page, '视频笔记')
    await expect(pane(page).locator('.cm-content .cm-image video')).toHaveCount(3)
    // 重命名：左栏「文件」里右键这一篇 › 重命名
    await armMenus(run)
    await leftView(page, '文件')
    const tree = page.getByRole('tree', { name: '全部文件' })
    await tree.getByRole('treeitem').filter({ has: page.locator('.truncate', { hasText: /^视频笔记$/ }) }).click({ button: 'right' })
    await pickMenu(run, '重命名')
    const input = tree.getByRole('textbox', { name: '新名字' })
    await input.fill('视频笔记二')
    await input.press('Enter')
    await expect.poll(() => existsSync(join(vault, '视频笔记二.md')), { timeout: 15_000 }).toBe(true)
    await expect.poll(() => existsSync(join(vault, '附件/视频笔记二/短片.mp4')), { timeout: 15_000 }).toBe(true)
    await expect.poll(() => readFileSync(join(vault, '视频笔记二.md'), 'utf8'), { timeout: 15_000 }).toContain('![短片](附件/视频笔记二/短片.mp4)')
    const vids = pane(page).locator('.cm-content .cm-image video')
    await expect(vids).toHaveCount(3)
    await checkLoop(vids.nth(0))
    await checkVideo(page, vids.nth(2))

    // 移到「课程」：标题下面的「所在文件夹 ▾」点开，菜单里点「课程」
    await pane(page).getByRole('button', { name: /^所在文件夹/ }).click()
    await pickMenu(run, '课程')
    await expect.poll(() => existsSync(join(vault, '课程/视频笔记二.md')), { timeout: 15_000 }).toBe(true)
    await expect.poll(() => existsSync(join(vault, '附件/课程/视频笔记二/讲解.mp4')), { timeout: 15_000 }).toBe(true)
    await expect(vids).toHaveCount(3)
    await checkLoop(vids.nth(0))
    await checkVideo(page, vids.nth(1))
    await checkVideo(page, vids.nth(2))
    await shot(run, 'doc-5-挪了以后')
  } finally {
    await run.close()
  }
})

test('当动图放的滚出屏幕就停，滚回来接着放', async () => {
  const long = '# 长笔记\n\n![短片](附件/长笔记/短片.mp4)\n\n' + Array.from({ length: 120 }, (_, i) => `第 ${i + 1} 段，凑长度的字。`).join('\n\n') + '\n'
  const run = await launch({ '长笔记.md': long, '附件/长笔记/短片.mp4': SILENT })
  const { page } = run
  try {
    await openNote(page, '长笔记')
    const v = pane(page).locator('.cm-content .cm-image video')
    await checkLoop(v)
    const el = await v.elementHandle()
    // 滚的是编辑器外面那层 .body
    const scroller = pane(page).locator('.body').filter({ has: page.locator('.cm-content') }).first()
    await scroller.evaluate((s) => (s.scrollTop = s.scrollHeight))
    // 滚走以后：停了（编辑器把那一块从页面上拿掉了也算停）
    await expect.poll(() => el!.evaluate((e: HTMLVideoElement) => e.paused || !e.isConnected)).toBe(true)
    await scroller.evaluate((s) => (s.scrollTop = 0))
    await checkLoop(pane(page).locator('.cm-content .cm-image video'))
  } finally {
    await run.close()
  }
})
