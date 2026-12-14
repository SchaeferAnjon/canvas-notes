// 读 PDF 问过的地方：纸里右边的小框（task-xcm5z，用户 12-14「能不能恢复以前这样 但是呢 … 放到 PDF 里面」，偏好「PDF 问答小框放纸内」）。
// 真鼠标问四处（问整页、选一行字、框两块）：问整页的小框在页顶，别的和框上沿齐；超过 3 处第 3 个合成「+N」、点开出列表；
// 指着小框页上显出问过的虚线框；点小框右栏切到笔记那一节；50% 85% 100% 150% 四档，正常边距和窄边距两种论文，小框都不压正文，
// 窄的缩成小圆点、再窄挂到纸外，放大时跟着纸走（不贴这一栏的边）；纸左右留白相等。
import { expect, type Page, test } from '@playwright/test'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launch, watchShown } from './app'

test.setTimeout(300_000)

const PDF = '论文/demo-paper.pdf'
const pane = (page: Page) => page.locator('.pdfpane:not([hidden])')
const pdfPage = (page: Page, n: number) => pane(page).locator(`.pdfpage[data-page="${n}"]`)
const ai = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const notes = (page: Page) => page.getByRole('complementary', { name: '笔记', exact: true })
const marks = (page: Page) => pane(page).locator('.pdfslot').first().locator('.mk')

/** 仓库自带的样本论文（apps/pararead 的 make.mjs），页边距 54 点（正常）或 24 点（像 IEEE 下载版那么窄） */
async function paper(margin: number): Promise<Uint8Array> {
  const url = pathToFileURL(join(__dirname, '../../pararead/scripts/e2e/sample/make.mjs')).href
  const { makeA } = (await import(url)) as { makeA(o?: { margin?: number }): Uint8Array }
  return makeA({ margin })
}

async function openPdf(page: Page) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('demo-paper')
  await page.locator('.pal-row', { hasText: 'demo-paper' }).first().click()
  await expect(pdfPage(page, 1).locator('canvas[data-ready="1"]')).toBeAttached({ timeout: 30_000 })
  await expect(pdfPage(page, 1).locator('.textLayer span').first()).toBeAttached()
}

async function settle(page: Page, n: number) {
  await expect(ai(page).getByTestId('reading-msg')).toHaveCount(n + 1)
  await expect(ai(page).getByTestId('reading-msg').last().getByTestId('ai-noted')).toHaveAttribute('data-state', 'done', { timeout: 30_000 })
}

async function toTop(page: Page) {
  await pane(page).getByTestId('pdf-view').evaluate((el) => (el.scrollTop = 0))
}

async function askPage(page: Page) {
  const n = await ai(page).getByTestId('reading-msg').count()
  await toTop(page)
  await pane(page).getByTestId('pdf-view').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Meta+Enter')
  await settle(page, n)
}

/** 选右栏 y 以下第一行整行字，小条上「讲解一下」 */
async function askText(page: Page, y: number) {
  const n = await ai(page).getByTestId('reading-msg').count()
  const pb = (await pdfPage(page, 1).boundingBox())!
  const spans = pdfPage(page, 1).locator('.textLayer span:not(.tf)')
  let sb: { x: number; y: number; width: number; height: number } | null = null
  for (let i = 0, c = await spans.count(); i < c && !sb; i++) {
    const b = await spans.nth(i).boundingBox()
    if (b && b.x > pb.x + pb.width * 0.5 && b.y > pb.y + pb.height * y && b.width > pb.width * 0.3) sb = b
  }
  await page.mouse.move(sb!.x + 2, sb!.y + sb!.height / 2)
  await page.mouse.down()
  await page.mouse.move(sb!.x + sb!.width - 2, sb!.y + sb!.height / 2, { steps: 8 })
  await page.mouse.up()
  const bar = pane(page).getByRole('toolbar', { name: '框好的这块' })
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: /^讲解/ }).click()
  await settle(page, n)
}

/** 按住 ⌘ 拖一块问 */
async function askBox(page: Page, a: [number, number], b: [number, number]) {
  const n = await ai(page).getByTestId('reading-msg').count()
  const p = (await pdfPage(page, 1).boundingBox())!
  await page.keyboard.down('Meta')
  await page.mouse.move(p.x + p.width * a[0], p.y + p.height * a[1])
  await page.mouse.down()
  await page.mouse.move(p.x + p.width * b[0], p.y + p.height * b[1], { steps: 8 })
  await page.mouse.up()
  await page.keyboard.up('Meta')
  const input = ai(page).getByRole('textbox', { name: '问 AI' })
  await expect(input).toBeFocused()
  await expect(ai(page).getByTestId('reading-att')).toHaveCount(1)
  await input.press('Enter')
  await settle(page, n)
}

/** 第 1 页每个小框：在纸的哪、和正文哪段字相交（字形本身，不算行尾空格）；纸和这一栏 */
async function layout(page: Page) {
  return pane(page).evaluate((root) => {
    const view = root.querySelector<HTMLElement>('[data-testid="pdf-view"]')!
    const v = view.getBoundingClientRect()
    const slot = root.querySelector('.pdfslot')!
    const s = slot.getBoundingClientRect()
    const glyphs: DOMRect[] = []
    const range = document.createRange()
    const walk = document.createTreeWalker(slot.querySelector('.textLayer')!, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      const end = n.data.trimEnd().length
      const start = n.data.length - n.data.trimStart().length
      if (end <= start) continue
      range.setStart(n, start)
      range.setEnd(n, end)
      glyphs.push(...range.getClientRects())
    }
    const mks = [...slot.querySelectorAll<HTMLElement>('.mk')].map((m) => {
      const r = m.getBoundingClientRect()
      const hits = glyphs.filter((g) => g.right > r.left && g.left < r.right && g.bottom > r.top && g.top < r.bottom).length
      const near = Math.min(...glyphs.filter((g) => g.bottom > r.top && g.top < r.bottom).map((g) => r.left - g.right).filter((d) => d > -1e3), 1e3)
      return { label: m.getAttribute('aria-label'), cls: m.className, left: r.left - s.left, right: r.right - s.left, top: r.top - s.top, h: r.height, hits, gap: near }
    })
    return { mks, paperW: s.width, paperTop: s.top, gapL: s.left - v.left, gapR: v.right - s.right, visibleRight: v.left + view.clientWidth - s.left }
  })
}

for (const [name, margin] of [
  ['正常边距', 54],
  ['窄边距', 24],
] as const) {
  test(`问过的小框在纸里（${name}）：问整页在页顶、和框上沿齐、超过 3 处合成 +N、点了切到笔记那一节、四档缩放都不压正文`, async () => {
    const run = await launch({ [PDF]: await paper(margin) }, { CN_AI_FAKE: '1' })
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await openPdf(page)
      if (!(await ai(page).isVisible())) await page.getByRole('button', { name: '打开 AI' }).first().click()
      await expect(ai(page)).toBeVisible()

      // 问整页：小框在页顶（纸里，离纸顶 ≤ 6）
      await askPage(page)
      await expect(marks(page)).toHaveCount(1)
      const whole = (await layout(page)).mks[0]!
      expect(whole.top).toBeGreaterThanOrEqual(0)
      expect(whole.top).toBeLessThanOrEqual(6)
      await expect(pane(page).getByRole('button', { name: '第 1 页这里问过 1 轮' })).toBeVisible()

      // 选一行字问：小框和那一处的上沿齐（照 0.5.2 往上提 2，差 ≤ 3）
      await toTop(page)
      await askText(page, 0.5)
      await expect(marks(page)).toHaveCount(2)
      const frame = await pane(page).locator('.pdfslot').first().locator('.fr.asked').first().evaluate((f) => {
        const s = f.closest('.pdfslot')!.getBoundingClientRect()
        return f.getBoundingClientRect().top - s.top
      })
      const second = (await layout(page)).mks.sort((a, b) => a.top - b.top)[1]!
      expect(Math.abs(second.top - (frame - 2))).toBeLessThanOrEqual(3)

      // 指着小框：页上那一处显出问过的虚线框
      const pill = pane(page).locator('.pdfslot').first().locator('.mk').nth(1)
      await pill.hover()
      await expect(pane(page).locator('.fr.asked.show')).toHaveCount(1)
      await page.mouse.move(10, 450)
      await expect(pane(page).locator('.fr.asked.show')).toHaveCount(0)

      // 再框两块：一共 4 处，第 3 个起合成「+2」
      await toTop(page)
      await askBox(page, [0.06, 0.62], [0.48, 0.74])
      await expect(marks(page)).toHaveCount(3)
      await expect(pane(page).getByTestId('pdf-mark-more')).toHaveCount(0)
      await askBox(page, [0.06, 0.8], [0.48, 0.88])
      await expect(marks(page)).toHaveCount(3)
      const more = pane(page).getByTestId('pdf-mark-more')
      await expect(more).toHaveAccessibleName('还有 2 处')
      // 点「+2」出这一页问过的列表，4 条；点外面收
      await more.click()
      const menu = pane(page).getByRole('menu', { name: '第 1 页问过 4 处' })
      await expect(menu).toBeVisible()
      await expect(menu.getByRole('menuitem')).toHaveCount(4)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)

      // 点小框：右栏切到笔记，那一节外圈亮一下，小框变成「正看着」
      const ring = await watchShown(page, 'section.rnd.flash')
      await pane(page).getByRole('button', { name: '第 1 页这里问过 1 轮' }).first().click()
      await expect(notes(page)).toBeVisible()
      await expect.poll(ring.seen).toBe(true)
      await expect(pane(page).locator('.pdfslot').first().locator('.mk.cur')).toHaveCount(1)
      // 列表里点一条也一样
      await more.click()
      await menu.getByRole('menuitem').last().click()
      await expect(menu).toHaveCount(0)
      await expect(pane(page).getByTestId('pdf-flash')).toBeAttached()

      // 四档缩放：小框都不和正文字相交；在纸里的靠纸右边，放不下的挂纸外；放大时跟着纸走；纸左右留白相等
      const seen: Record<string, string[]> = {}
      for (const z of [0.5, 0.85, 1, 1.5]) {
        await page.evaluate(({ k, v }) => localStorage.setItem(k, v), { k: `cn.pdfScale:${PDF}`, v: String(z) })
        await pane(page).getByTestId('pdf-view').focus()
        await page.keyboard.press('Meta+w')
        await expect(pane(page)).toHaveCount(0)
        await openPdf(page)
        await toTop(page)
        await expect(marks(page)).toHaveCount(3)
        await expect.poll(async () => Math.round((await layout(page)).paperW)).toBe(Math.round(612 * z))
        const l = await layout(page)
        seen[z] = l.mks.map((m) => m.cls)
        // 交付页的数：CN_MEASURE=<目录> 时记下每个小框离正文多远
        if (process.env.CN_MEASURE) appendFileSync(join(process.env.CN_MEASURE, 'measure.jsonl'), JSON.stringify({ paper: name, zoom: z, mks: l.mks.map(({ label, cls, hits, gap }) => ({ label, cls, hits, gap: Math.round(gap * 10) / 10 })) }) + '\n')
        for (const m of l.mks) {
          expect(m.hits, `${z} ${m.label} 压到字`).toBe(0)
          if (m.cls.includes('out')) expect(m.left).toBeGreaterThanOrEqual(l.paperW)
          else {
            expect(m.right).toBeLessThanOrEqual(l.paperW)
            expect(m.right).toBeGreaterThanOrEqual(l.paperW - 6)
            expect(m.gap, `${z} ${m.label} 离字`).toBeGreaterThanOrEqual(2)
          }
        }
        // 放大到纸比栏宽：小框在纸自己的右边，不贴着看得到的右边
        if (z === 1.5) expect(l.paperW).toBeGreaterThan(l.visibleRight)
        if (l.paperW < l.visibleRight) expect(Math.abs(l.gapL - l.gapR)).toBeLessThanOrEqual(1)
      }
      // 正常边距：100% 是整个小框；窄边距：85% 缩成小圆点、50% 挂到纸外
      if (margin === 54) expect(seen[1]!.every((c) => !c.includes('dot'))).toBe(true)
      else {
        expect(seen[0.85]!.some((c) => c.includes('dot') && !c.includes('out'))).toBe(true)
        expect(seen[0.5]!.some((c) => c.includes('out'))).toBe(true)
      }
    } finally {
      await run.close()
    }
  })
}
