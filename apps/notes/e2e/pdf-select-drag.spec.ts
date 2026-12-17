// 读 PDF 拖选字只选拖过的那一段（task-j23fj，ParaRead 用户「动不动直接选了全文了」；文字层和 ParaRead 同一份 @cn/pdf-view）。
// 两栏论文（ParaRead 自带的样本 A）第 2 页：从段中拖到段尾那一行右边的空白、拖到小节标题上方的空白、拖出页面右边，
// 选中的字和文字层里从起点到该到的那个字一样（去掉空白逐字比）。改前一到空白处就选成大半页。
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, type Running } from './app'

const PDF = readFileSync(join(__dirname, '../../pararead/scripts/e2e/sample/paper-a.pdf'))
const openUrl = (run: Running, url: string) => run.app.evaluate(({ app }, u) => app.emit('open-url', { preventDefault: () => undefined }, u), url)
const page2 = (page: Page) => page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="2"]')

/** 文字层去掉空白后的字串，和一段字第一个 / 最后一个字的方框、页面方框 */
function geo(page: Page, from: string, end: string) {
  return page2(page).evaluate(
    (el, { from, end }) => {
      const layer = el.querySelector('.textLayer')!
      const nodes: Text[] = []
      const w = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
      for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) nodes.push(n)
      let flat = ''
      const map: [Text, number][] = []
      for (const t of nodes) for (let i = 0; i < t.data.length; i++) if (!/\s/.test(t.data[i]!)) ((flat += t.data[i]), map.push([t, i]))
      const box = (j: number) => {
        const r = document.createRange()
        r.setStart(map[j]![0], map[j]![1])
        r.setEnd(map[j]![0], map[j]![1] + 1)
        return r.getBoundingClientRect().toJSON() as DOMRect
      }
      const a = flat.indexOf(from.replace(/\s/g, ''))
      const e = end.replace(/\s/g, '')
      const b = flat.indexOf(e, a) + e.length - 1
      return { flat, want: flat.slice(a, b + 1), from: box(a), end: box(b), page: el.getBoundingClientRect().toJSON() as DOMRect }
    },
    { from, end },
  )
}

test('读 PDF 拖选：拖到段尾空白、标题上方空白、页面外，只选拖过的那段', async () => {
  const run = await launch({ '论文/样本.pdf': PDF })
  const { page } = run
  try {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openUrl(run, `canvas-notes://open?file=${encodeURIComponent('论文/样本.pdf')}&page=2`)
    await expect(page2(page).locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await expect.poll(() => page2(page).locator('.textLayer').textContent(), { timeout: 15_000 }).toContain('Between two refreshes')
    // 带 page=2 打开：软件平滑滚到第 2 页（页面上沿停在离视口顶 80 处，约半秒）。等它滚到再动手，不然字层先画好时，
    // 下面 scrollIntoView 刚滚好的位置被这段还没滚完的动画接着滚走，按下去的地方落到窗口外，一个字也没选上（task-v48ke）
    await expect
      .poll(() => page2(page).evaluate((el) => Math.round(el.getBoundingClientRect().top - el.closest('.pdfv')!.getBoundingClientRect().top)))
      .toBe(80)

    const cases: { name: string; from: string; end: string; to: (g: Awaited<ReturnType<typeof geo>>) => { x: number; y: number } }[] = [
      // 段尾那一行「and raise when it runs low.」右边 60 像素（还在左栏里）
      { name: '段中拖到段尾的空白', from: 'Between two refreshes', end: 'it runs low.', to: (g) => ({ x: g.end.right + 60, y: g.end.top + g.end.height / 2 }) },
      // 「5 DISCUSSION」上方的空白（PDF 点 450, 487）
      { name: '拖到小节标题上方的空白', from: 'We also varied', end: 'use two heads.', to: (g) => ({ x: g.page.left + (450 / 612) * g.page.width, y: g.page.top + (487 / 792) * g.page.height }) },
      { name: '拖出页面右边', from: 'Energy was measured', end: 'board with a', to: (g) => ({ x: g.page.right + 12, y: g.from.top + g.from.height / 2 }) },
    ]
    for (const c of cases) {
      // 起点那一行滚到看得见的地方（竖着居中）
      await page2(page).locator('.textLayer > span', { hasText: c.from }).first().evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }))
      await page.waitForTimeout(400)
      const g = await geo(page, c.from, c.end)
      const b = c.to(g)
      await page.mouse.move(g.from.left + 1, g.from.top + g.from.height / 2)
      await page.mouse.down()
      await page.mouse.move(b.x, b.y, { steps: 14 })
      await page.mouse.up()
      const got = await page.evaluate(() => window.getSelection()!.toString().replace(/\s/g, ''))
      expect(got, c.name).toBe(g.want)
      await page.keyboard.press('Escape')
      await page.evaluate(() => window.getSelection()!.removeAllRanges())
    }
  } finally {
    await run.close()
  }
})
