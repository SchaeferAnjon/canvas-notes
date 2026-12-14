// task-oc3qr 续（用户 41nj、41nk）：中间栏放大到 110% 时，鼠标放在表格两列交界，拖列宽那道线画在右边约 50 像素；
// 鼠标在表格下面那一段旁边，块把手却出在下面「时间线和待办」标题旁边。两样都是屏幕像素直接写进放大的那一层（doc-zoom.ts 修的）。
// 拖完列宽，表格底下冒出横向滚动条、右边框被截掉：拖过的表各列宽度单独取整，加起来比外框多一两像素（@cn/format colPixels 修的，不分倍数）。
// 照用户的路：窗口 2048×1127、右栏 AI 开着，菜单「显示 › 放大」一次到 110%，真悬停、真拖，用 getBoundingClientRect 量。
import { expect, type Locator, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAi, openNote, pane, type Running, waitSaved } from './app'
import { realMouse } from './lost-release'

const DOC = [
  '## 现在在哪',
  '',
  '更新于 2026-12-13。',
  '',
  '| 部分 | 进度 | 说明 |',
  '| --- | --- | --- |',
  '| 基础（「还缺什么」表 1–6 项：评估、神经网络、树模型、SVM、生理信号） | 大约 100% | 笔记在模型评估问答、支持向量机（SVM）学习笔记 |',
  '| 基础（7–11 项：LSTM、注意力、图网络、自监督） | 0% | 读 C72、05 时才用得上，第一个实验用不到 |',
  '| 实验准备（下载数据、看代码） | 0% | — |',
  '',
  '**离跑出第一组结果大概走了一半。**基础够了，剩下的是读论文和动手。',
  '',
  '**下一步：**读 14 ASCERTAIN 的第一层，只回答下面「读论文第一层」那四个问题。',
  '',
  '## 时间线和待办',
  '',
  '- [ ] 读 14 ASCERTAIN 第一层',
  '- [ ] 读 04 FEEL 第一层',
  '',
].join('\n')
const files = { '进度与计划.md': DOC }

type R = { top: number; bottom: number; left: number; right: number; height: number; width: number }
const rect = (l: Locator): Promise<R> => l.first().evaluate((e) => e.getBoundingClientRect().toJSON() as R)
const near = (a: number, b: number, what: string, tol = 2) => expect(Math.abs(a - b), `${what}：${a.toFixed(1)} 对 ${b.toFixed(1)}`).toBeLessThanOrEqual(tol)

async function setup(times: number): Promise<Running> {
  const run = await launch(files)
  const { page } = run
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(2048, 1127))
  await openAi(page)
  await openNote(page, '进度与计划')
  const b = (await pane(page).locator('.cm-content').boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + 40)
  for (let i = 0; i < times; i++)
    await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.find((i) => i.label === '显示')!.submenu!.items.find((i) => i.label === '放大')!.click())
  await expect.poll(() => pane(page).locator('.cm-content').evaluate((e) => e.currentCSSZoom)).toBeCloseTo([1, 1.1][times]!, 3)
  await page.waitForTimeout(300)
  return run
}

/** 拖列宽那道线（.cm-table::after，2 宽）正中在屏幕上的 x */
const lineX = (wrap: Locator) =>
  wrap.evaluate((e) => {
    const r = e.getBoundingClientRect()
    return r.left + (e.clientLeft + parseFloat(getComputedStyle(e, '::after').left) + 1 - e.scrollLeft) * e.currentCSSZoom
  })

test('110%：拖列宽那道线贴着列交界，拖着时跟着鼠标、几列不跳；块把手在鼠标那一段旁边', async () => {
  const run = await setup(1)
  const { page } = run
  try {
    const m = await realMouse(page)
    const wrap = pane(page).locator('.cm-table').first()
    const table = wrap.locator('table')
    const ths = table.locator('th')
    const row = await rect(table.locator('tr').last())
    const y = (row.top + row.bottom) / 2
    for (const k of [0, 1]) {
      const bx = (await rect(ths.nth(k))).right
      await m.move(bx - 30, y)
      await m.move(bx, y, 3)
      await expect(wrap).toHaveClass(/tbl-rz-hot/)
      near(await lineX(wrap), bx, `鼠标在第 ${k + 1}、${k + 2} 列交界，线在交界上`)
    }
    // 拖「进度」「说明」交界往左 40：第一列不动，交界和线跟着鼠标
    const before = await Promise.all([0, 1, 2].map((i) => rect(ths.nth(i))))
    const bx = before[1]!.right
    await m.down(bx, y)
    await m.drag(bx - 40, y, 8)
    const mid = await Promise.all([0, 1, 2].map((i) => rect(ths.nth(i))))
    near(mid[0]!.width, before[0]!.width, '拖着时第一列不跳', 1)
    near(mid[1]!.right, bx - 40, '拖着时交界跟着鼠标')
    near(await lineX(wrap), mid[1]!.right, '拖着时线在交界上')
    near(mid[2]!.right, before[2]!.right, '拖着时整张表还是那么宽')
    await m.up()
    await waitSaved(page)

    // 块把手：鼠标停在这一段头一行左边（把手该出现的那一截），把手在这一段旁边
    const grip = pane(page).locator('.blk-bar:not([hidden]) .blk-grip')
    for (const head of ['离跑出第一组', '下一步：', '时间线和待办', '读 04 FEEL']) {
      const ln = pane(page).locator('.cm-line').filter({ hasText: head }).first()
      const l = await rect(ln)
      const fy = l.top + 14 * 1.1
      await m.move(l.left - 10, fy + 6)
      await m.move(l.left - 30, fy, 3)
      await expect(grip).toBeVisible()
      const g = await rect(grip)
      const gy = (g.top + g.bottom) / 2
      expect(gy, `「${head}」的把手在这一行上下之间`).toBeGreaterThanOrEqual(l.top)
      expect(gy, `「${head}」的把手在这一行上下之间`).toBeLessThanOrEqual(l.bottom)
    }
  } finally {
    await run.close()
  }
})

for (const [times, name] of [
  [0, '100%'],
  [1, '110%'],
] as const) {
  test(`${name}：拖完列宽，表格还是外框那么宽（不冒横向滚动条、右边框不被截），画出来的宽和文件里的一样`, async () => {
    const run = await setup(times)
    const { page } = run
    try {
      const m = await realMouse(page)
      const wrap = pane(page).locator('.cm-table').first()
      const table = wrap.locator('table')
      const ths = table.locator('th')
      const row = await rect(table.locator('tr').last())
      const y = (row.top + row.bottom) / 2
      const bx = (await rect(ths.nth(1))).right
      await m.move(bx - 30, y)
      await m.move(bx, y, 3)
      await expect(wrap).toHaveClass(/tbl-rz-hot/)
      await m.down(bx, y)
      await m.drag(bx - 40, y, 8)
      await m.up()
      await waitSaved(page)
      await expect.poll(() => readFileSync(join(run.vault, '进度与计划.md'), 'utf8').split('\n')[5]).not.toBe('| --- | --- | --- |')
      await page.waitForTimeout(300)
      // 三列 20、17、23 个「-」：各列单独取整是 227 + 193 + 261 = 681，版心 680
      const dashes = readFileSync(join(run.vault, '进度与计划.md'), 'utf8').split('\n')[5]!
      const counts = dashes.split('|').slice(1, -1).map((c) => (c.match(/-/g) ?? []).length)
      const sum = counts.reduce((a, b) => a + b, 0)
      const w = await wrap.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }))
      expect(w.scroll, '表格不比外框宽，不冒横向滚动条').toBeLessThanOrEqual(w.client)
      const t = await rect(table)
      const box = await rect(wrap)
      near(t.right, box.right, '表格右边框贴着外框右边，没被截', 1)
      const cols = await Promise.all([0, 1, 2].map((i) => rect(ths.nth(i))))
      cols.forEach((c, i) => near(c.width / t.width, counts[i]! / sum, `第 ${i + 1} 列画出来的宽和文件里的比例一样`, 0.01))
    } finally {
      await run.close()
    }
  })
}
