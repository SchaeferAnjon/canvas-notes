/**
 * AI 问框边上那一道光（task-3pz4m）：AI 在想时一条彩带沿着整个问框一圈圈走。
 * 以前是一个大方块上的锥形渐变绕问框中心转：宽栏里的问框（约 1000×80）上光扫过长边一下就过去、上下两条长边同时各露一截，
 * 用户看到「两条彩带、不绕框走」。现在和整块的流光同一套：四条边各一截光，只平移。
 * - 一圈里任何时候亮着的只有一段（四条边上亮的部分沿着框连成一段），一圈下来四条边都走到；
 * - 问框变高（打了几行字）、变宽（拖宽右栏）后按新的大小重算，照样一段沿整个框；
 * - 一秒挪 30 下（steps），不是每一帧都挪；窗口不在前面、问框不在屏幕上时停，回来接着走；
 * - 不在想时没有正在跑的动画；减少动态时不画。
 * 假 AI 用「〔等放行 甲〕」停在「还在想」（fake-engine.ts 的 CN_FAKE_GATES），量完建出放行文件让它答完。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote } from './app'

const ai = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const NOTE = { '小论文计划.md': '# 小论文计划\n\n截稿前把实验和初稿弄完。\n' }

async function think(page: Page, gates: string) {
  const ta = ai(page).getByRole('textbox', { name: '问 AI' })
  await ta.fill('残差网络为什么能训练得更深？〔等放行 甲〕')
  await ta.press('Enter')
  const glow = ai(page).getByTestId('ai-input-glow')
  await expect(glow).toHaveAttribute('data-mode', 'loop')
  return { glow, done: () => writeFileSync(join(gates, '甲'), '') }
}

/**
 * 一圈里拨到 n 个时刻，每个时刻量四条边上光露出来的部分（光那一截和它那条边相交的一段），换成沿框一圈的路程（上边从左到右、右边从上到下、
 * 下边从右到左、左边从下到上），合并相邻的（角上两条边接着，差 2 以内算连着）。返回每个时刻有几段、一圈里每条边亮过几次、框多大
 */
const walk = (glow: Locator, n = 40) =>
  glow.evaluate((el, n) => {
    const anims = el.getAnimations({ subtree: true }).filter((a) => !(a instanceof CSSTransition) && !(a instanceof CSSAnimation))
    const box = el.getBoundingClientRect()
    const w = box.width
    const h = box.height
    const P = 2 * (w + h)
    const was = anims.map((a) => a.playState)
    for (const a of anims) a.pause()
    const duration = Number(anims[0]!.effect!.getComputedTiming().duration)
    const pieces: number[] = []
    const heads: number[] = []
    const lit = { t: 0, r: 0, b: 0, l: 0 }
    for (let i = 0; i < n; i++) {
      for (const a of anims) a.currentTime = (duration * i) / n
      const iv: [number, number][] = []
      for (const k of ['t', 'r', 'b', 'l'] as const) {
        const side = el.querySelector(`.s-${k}`)!.getBoundingClientRect()
        const beam = el.querySelector(`.s-${k} .beam`)!.getBoundingClientRect()
        const horiz = k === 't' || k === 'b'
        const a0 = horiz ? Math.max(beam.left, side.left) - box.left : Math.max(beam.top, side.top) - box.top
        const a1 = horiz ? Math.min(beam.right, side.right) - box.left : Math.min(beam.bottom, side.bottom) - box.top
        if (a1 - a0 < 1) continue
        lit[k]++
        if (k === 't') iv.push([a0, a1])
        if (k === 'r') iv.push([w + a0, w + a1])
        if (k === 'b') iv.push([w + h + (w - a1), w + h + (w - a0)])
        if (k === 'l') iv.push([2 * w + h + (h - a1), 2 * w + h + (h - a0)])
      }
      // 沿一圈合并：排好、首尾相接的并成一段；最后一段走到一圈末尾、第一段从 0 开始的也是一段（跨过左上角）
      iv.sort((a, b) => a[0] - b[0])
      const m: [number, number][] = []
      for (const x of iv) {
        const last = m[m.length - 1]
        if (last && x[0] <= last[1] + 2) last[1] = Math.max(last[1], x[1])
        else m.push([...x])
      }
      if (m.length > 1 && m[0]![0] <= 2 && m[m.length - 1]![1] >= P - 2) m.pop()
      pieces.push(m.length)
      // 光头在哪：亮的那一段的末端（跨过左上角时是第一段的末端）
      heads.push(m[0]![1])
    }
    anims.forEach((a, i) => (was[i] === 'running' ? a.play() : a.pause()))
    // 相邻两个时刻光头走了多远（一圈 P，跨过起点的补上 P）
    const steps = heads.slice(1).map((x, i) => (x - heads[i]! + P) % P)
    return { pieces, lit, steps, P, w: Math.round(w), h: Math.round(h), n: anims.length, easing: anims.map((a) => a.effect!.getTiming().easing) }
  }, n)

const running = (glow: Locator) => glow.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running' && !(a instanceof CSSTransition)).length)

test('AI 在想：一条彩带沿整个问框走，任何时候只亮一段，一圈四条边都走到；一秒挪 30 下；问框变高、变宽后照样', async () => {
  const gates = mkdtempSync(join(tmpdir(), 'cn-gates-'))
  const run = await launch(NOTE, { CN_AI_FAKE: '1', CN_FAKE_GATES: gates })
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1800, 900))
    await openNote(page, '小论文计划')
    await openAi(page)
    const { glow, done } = await think(page, gates)
    // 四条边各一个动画，都在跑，7 秒一圈、一秒 30 下
    const a = await walk(glow)
    expect(a.n).toBe(4)
    expect(a.easing).toEqual(Array(4).fill('steps(210)'))
    expect(await running(glow)).toBe(4)
    expect(a.pieces.every((p) => p === 1)).toBe(true)
    expect(Object.values(a.lit).every((k) => k > 0)).toBe(true)

    // 输入框里打几行：问框变高，光按新的四边走
    const ta = ai(page).getByRole('textbox', { name: '问 AI' })
    await ta.fill('还在想的时候又打了几行\n第二行\n第三行\n第四行')
    await expect.poll(async () => (await walk(glow, 8)).h).toBeGreaterThan(a.h + 40)
    // 变高以后的下一帧按新的四边重算（ResizeObserver）：等一帧再量
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const tall = await walk(glow)
    expect(tall.pieces.every((p) => p === 1)).toBe(true)
    expect(Object.values(tall.lit).every((k) => k > 0)).toBe(true)

    // 拖宽右栏（用户截图里那样约 1000 宽的问框，以前在这种宽度上是上下两截）：拖分隔线，跟人一样
    const sep = (await page.getByRole('separator', { name: '拖动调整右栏宽度' }).boundingBox())!
    await page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
    await page.mouse.down()
    await page.mouse.move(sep.x + sep.width / 2 - 640, sep.y + 300, { steps: 10 })
    await page.mouse.up()
    await expect.poll(async () => (await walk(glow, 8)).w).toBeGreaterThan(900)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const wide = await walk(glow)
    expect(wide.pieces.every((p) => p === 1)).toBe(true)
    expect(Object.values(wide.lit).every((k) => k > 0)).toBe(true)
    // 光头沿框匀速走：每一小段时间走的路一样（以前锥形渐变在长边中间一扫而过、在两头慢慢挪）；一秒 30 下，差一下以内
    for (const d of wide.steps) expect(Math.abs(d - wide.P / 40)).toBeLessThan(wide.P / 210 + 2)
    await page.screenshot({ path: 'test-results/3pz4m-wide.png' })

    // 窗口不在前面：停住；回到前面接着走
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect.poll(() => running(glow)).toBe(0)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect.poll(() => running(glow)).toBe(4)
    // 问框不在屏幕上（这一栏藏起来）：停住；露出来接着走（藏起来以后按角色找不到这一栏，先拿住它和那一圈）
    const panel = await ai(page).elementHandle()
    const ring = await glow.elementHandle()
    const ringRunning = () => ring!.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)
    await panel!.evaluate((el) => ((el as HTMLElement).style.display = 'none'))
    await expect.poll(ringRunning).toBe(0)
    await panel!.evaluate((el) => ((el as HTMLElement).style.display = ''))
    await expect.poll(ringRunning).toBe(4)

    // 答完：停成一圈淡掉，之后问框上没有正在跑的动画
    done()
    await expect(glow).toHaveAttribute('data-mode', /settle|fade/, { timeout: 20_000 })
    await expect(ai(page).getByTestId('ai-input-glow')).toHaveCount(0, { timeout: 3000 })
    const left = await ai(page).getByTestId('ai-input').evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)
    expect(left).toBe(0)
  } finally {
    await run.close()
  }
})

test('减少动态：AI 在想时问框不画圈，没有动画', async () => {
  const gates = mkdtempSync(join(tmpdir(), 'cn-gates-'))
  const run = await launch(NOTE, { CN_AI_FAKE: '1', CN_FAKE_GATES: gates })
  const { page } = run
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openNote(page, '小论文计划')
    await openAi(page)
    const ta = ai(page).getByRole('textbox', { name: '问 AI' })
    await ta.fill('残差网络为什么能训练得更深？〔等放行 甲〕')
    await ta.press('Enter')
    await expect(ai(page).getByRole('button', { name: '停止' })).toBeVisible()
    await page.waitForTimeout(500)
    await expect(ai(page).getByTestId('ai-input-glow')).toHaveCount(0)
    const n = await ai(page).getByTestId('ai-input').evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => !(a instanceof CSSTransition)).length)
    expect(n).toBe(0)
    writeFileSync(join(gates, '甲'), '')
  } finally {
    await run.close()
  }
})
