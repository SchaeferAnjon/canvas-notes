/**
 * task-rl73y：悬停预览里 HTML 能预览、指向中间正开着的那篇时中间闪那一段、看不了的文件不再弹空卡。
 * 用户报：中间开着《SVM 大白话讲解.html》，右栏 AI 回答里「第 3 步」「上一屏的笔记」指着它，⌘ 悬停弹出一张空卡
 * 「此类文件无法在浮窗中预览，请打开后查看」，空着一大块，盖住了回答。
 * AI 回答里五种链接（假 AI「列出五种链接」）：指着中间那篇 / 别的 HTML / 别的笔记 / PDF / 看不了的文件，⌘ 悬停和单点各走一遍。
 * 都是真按键、真点：窗口不上屏（CN_E2E=1），临时库，浮窗只读（测完文件一个字没变）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Frame, type Locator, type Page, test } from '@playwright/test'
import { launch, openAi, openNote, pane, type Running, tabOn } from './app'
import { LECTURE } from './fixtures/pdf'
import { GD_HTML, SVM_HTML } from './fixtures/peek-html'

const TARGET_MD = ['# 目标', '', ...Array.from({ length: 60 }, (_, i) => `填充第 ${i + 1} 段。`), '', '## 方法', '', '方法这一段：先读再写。', '', ...Array.from({ length: 30 }, (_, i) => `后面第 ${i + 1} 段。`), ''].join('\n')
const FILES: Record<string, string | Uint8Array> = {
  '收件箱/随手.md': '# 随手\n\n问问 AI。\n',
  '可视化/SVM 大白话讲解.html': SVM_HTML,
  '可视化/梯度下降.html': GD_HTML,
  '课程/目标.md': TARGET_MD,
  '课程/线代/第3讲.pdf': LECTURE,
  '附件/讲解.mp4': new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
  '附件/数据.zip': new Uint8Array([80, 75, 5, 6, 0, 0, 0, 0]),
}

const peeks = (page: Page) => page.getByTestId('peek')
const layer = (page: Page, depth: number) => page.locator(`.pk[data-depth="${depth}"]`)
const tabs = (page: Page) => page.getByTestId('tab-list').locator(':scope > .tab')
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const snapshot = (vault: string) => Object.fromEntries(Object.keys(FILES).map((p) => [p, readFileSync(join(vault, p)).toString('base64')]))

async function ask(run: Running): Promise<Locator> {
  const { page } = run
  await openNote(page, '随手')
  await openAi(page)
  const ta = chat(page).getByRole('textbox', { name: '问 AI' })
  await ta.fill('列出五种链接')
  await ta.press('Enter')
  const msg = chat(page).getByTestId('ai-msg').last()
  await expect(msg).toContainText('看不了的', { timeout: 15_000 })
  return msg
}

/** 按着 ⌘ 停到链接上（先停再按） */
async function metaHover(page: Page, link: Locator) {
  await link.hover()
  await page.keyboard.down('Meta')
}
/** 松开 ⌘、点空白（中间栏左下角）收掉浮窗 */
async function dismiss(page: Page) {
  await page.keyboard.up('Meta')
  await page.keyboard.press('Escape')
  await expect(peeks(page)).toHaveCount(0)
}

/** iframe 里那一页（Playwright 能进没有来源的沙箱页） */
async function frameOf(el: Locator): Promise<Frame> {
  const h = await el.elementHandle()
  const f = await h!.contentFrame()
  return f!
}
type Nav = { text?: string; miss?: boolean; hold?: boolean }
const navOf = (f: Frame) => f.evaluate(() => (window as unknown as { __cnNav?: Nav }).__cnNav ?? null)
const markOf = (f: Frame) => f.evaluate(() => !!document.getElementById('cn-nav-mark'))
const scrollOf = (f: Frame) => f.evaluate(() => Math.round(scrollY))
/** 第 n 步那张卡（小牌所在的卡）的顶离 iframe 可视区顶多少 */
const cardTop = (f: Frame, n: number) =>
  f.evaluate((n) => {
    const b = [...document.querySelectorAll('.badge')].find((x) => x.textContent === `第 ${n} 步`)!
    return Math.round(b.closest('.card')!.getBoundingClientRect().top)
  }, n)

test('AI 回答里五种链接：⌘ 悬停、单点；HTML 在浮窗里跑、滚到那一段；指着中间那篇的：那一段看得见只闪不弹、不在屏上照旧弹浮窗，单点滚过去；看不了的只一行', async () => {
  test.setTimeout(180_000)
  const run = await launch(FILES, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  const before = snapshot(vault)
  try {
    const msg = await ask(run)
    const link = (t: string) => msg.locator('a.cite', { hasText: t })

    // ---------- 看不了的文件：只一行小条（文件名 · 文件夹 · 打开 ⌘点），没有下面那块 ----------
    for (const [label, name] of [['讲解视频', '讲解.mp4'], ['数据包', '数据.zip']] as const) {
      await metaHover(page, link(label))
      const p = layer(page, 0)
      await expect(p.locator('.pk-t')).toHaveText(name)
      await expect(p.locator('.pk-open')).toHaveText('打开 ⌘点')
      await expect(p.locator('.pk-line')).toHaveCount(1)
      await expect(p.locator('.pk-body, .pk-msg')).toHaveCount(0)
      const b = (await p.boundingBox())!
      expect(b.height).toBeLessThanOrEqual(40)
      expect(b.width).toBeLessThan(400)
      // 贴着链接（下面 6 或上面 6）
      const lb = (await link(label).boundingBox())!
      expect(Math.min(Math.abs(b.y - (lb.y + lb.height)), Math.abs(lb.y - (b.y + b.height)))).toBeLessThanOrEqual(10)
      await dismiss(page)
      // 单点：同一个小条
      await link(label).click()
      await expect(layer(page, 0).locator('.pk-line')).toHaveCount(1)
      await expect(layer(page, 0).locator('.pk-t')).toHaveText(name)
      await page.keyboard.press('Escape')
      await expect(peeks(page)).toHaveCount(0)
    }

    // ---------- 别的 HTML：浮窗里真显示、脚本照常跑（滑块能拖）、滚到 #slider 那一段、那一段亮着 ----------
    await metaHover(page, link('滑块那段'))
    const p0 = layer(page, 0)
    await expect(p0.locator('.pk-t')).toHaveText('梯度下降.html')
    const iframe = p0.getByTestId('peek-html')
    await expect(iframe).toBeVisible()
    await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts')
    expect((await p0.boundingBox())!.height).toBeGreaterThan(300)
    let f = await frameOf(iframe)
    await expect.poll(() => navOf(f)).toMatchObject({ text: expect.stringContaining('学习率滑块'), hold: true })
    expect(await markOf(f)).toBe(true)
    expect(await scrollOf(f)).toBeGreaterThan(200)
    // 那一段的顶在浮窗顶上附近
    expect(await f.evaluate(() => Math.round(document.getElementById('slider')!.getBoundingClientRect().top))).toBeLessThan(40)
    await page.keyboard.up('Meta')
    // 真拖滑块：点在滑块右端，旁边的数跟着变（脚本在浮窗里跑）
    const slider = page.frameLocator('[data-testid="peek-html"]').getByRole('slider', { name: '学习率' })
    const sb = (await slider.boundingBox())!
    await page.mouse.click(sb.x + sb.width * 0.9, sb.y + sb.height / 2)
    await expect.poll(() => f.evaluate(() => Number(document.querySelector('output')!.textContent))).toBeGreaterThan(70)
    // 点进页面里以后按 Esc：浮窗收（页面报来的 Esc）
    await page.keyboard.press('Escape')
    await expect(peeks(page)).toHaveCount(0)

    // 按链接文字「第 4 步」找到那张卡
    await metaHover(page, link('第 4 步'))
    f = await frameOf(layer(page, 0).getByTestId('peek-html'))
    await expect.poll(() => navOf(f)).toMatchObject({ text: expect.stringContaining('第4步') })
    expect(Math.abs(await cardTop(f, 4))).toBeLessThan(30)
    await dismiss(page)
    // 单点也是这个浮窗
    await link('第 4 步').click()
    f = await frameOf(layer(page, 0).getByTestId('peek-html'))
    await expect.poll(() => navOf(f)).toMatchObject({ text: expect.stringContaining('第4步') })
    await page.keyboard.press('Escape')
    await expect(peeks(page)).toHaveCount(0)

    // ---------- 别的笔记、PDF：照旧弹（整篇滚到那节、那一页） ----------
    await metaHover(page, link('方法那节'))
    await expect(layer(page, 0).locator('.pk-t')).toHaveText('目标')
    await expect(layer(page, 0).locator('.cm-line.pk-hit').first()).toContainText('方法')
    await dismiss(page)
    await link('方法那节').click()
    await expect(layer(page, 0).locator('.pk-t')).toHaveText('目标')
    await page.keyboard.press('Escape')
    const pdfLink = msg.locator('a.cite', { hasText: '第 4 页' })
    await metaHover(page, pdfLink)
    await expect(layer(page, 0).getByTestId('peek-pdf').locator('img')).toBeVisible({ timeout: 15_000 })
    await dismiss(page)
    await pdfLink.click()
    await expect(layer(page, 0).getByTestId('peek-pdf')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(peeks(page)).toHaveCount(0)

    // ---------- 指着中间正开着的那篇 HTML ----------
    // ⌘点「上一屏的笔记」打开那篇（右栏 AI 不跟着换）
    await link('上一屏的笔记').click({ modifiers: ['Meta'] })
    await page.keyboard.up('Meta')
    await expect(tabOn(page)).toHaveText('SVM 大白话讲解')
    const center = pane(page).getByTestId('html-frame')
    await expect(center).toBeVisible()
    const cf = await frameOf(center)
    await expect.poll(() => cf.evaluate(() => document.getElementById('ran')?.textContent)).toBe('脚本跑了')
    const nTabs = await tabs(page).count()
    // 中间停在顶上，第 3 步那张卡不在屏上：⌘ 悬停「第 3 步」照旧弹浮窗（浮窗里滚到第 3 步），中间不动、不闪
    const y0 = await scrollOf(cf)
    await metaHover(page, link('第 3 步'))
    const pf = await frameOf(layer(page, 0).getByTestId('peek-html'))
    await expect.poll(() => navOf(pf)).toMatchObject({ text: expect.stringContaining('第3步'), hold: true })
    expect(Math.abs(await cardTop(pf, 3))).toBeLessThan(30)
    expect(await markOf(cf)).toBe(false)
    expect(await scrollOf(cf)).toBe(y0)
    await dismiss(page)
    // 中间翻到第 3 步那张卡露出来：⌘ 悬停只闪不弹（不滚）
    await cf.evaluate(() => {
      const b = [...document.querySelectorAll('.badge')].find((x) => x.textContent === '第 3 步')!
      scrollTo(0, b.closest('.card')!.getBoundingClientRect().top + scrollY - 200)
    })
    const y1 = await scrollOf(cf)
    await metaHover(page, link('第 3 步'))
    await expect.poll(() => navOf(cf)).toMatchObject({ text: expect.stringContaining('第3步'), hold: false })
    expect(await markOf(cf)).toBe(true)
    await page.waitForTimeout(400)
    await expect(peeks(page)).toHaveCount(0)
    expect(await scrollOf(cf)).toBe(y1)
    // 闪完自己收
    await expect.poll(() => markOf(cf), { timeout: 4000 }).toBe(false)
    // 还停着不动：不再闪
    await page.mouse.move((await link('第 3 步').boundingBox())!.x + 4, (await link('第 3 步').boundingBox())!.y + 4)
    await page.waitForTimeout(400)
    expect(await markOf(cf)).toBe(false)
    await page.keyboard.up('Meta')
    await cf.evaluate(() => scrollTo(0, 0))
    // 单点「第 3 步」：不弹、不开新标签，中间滚到第 3 步那张卡（顶停在上方三分之一）、闪一下
    await link('第 3 步').click()
    await page.waitForTimeout(300)
    await expect(peeks(page)).toHaveCount(0)
    await expect(tabs(page)).toHaveCount(nTabs)
    await expect(tabOn(page)).toHaveText('SVM 大白话讲解')
    const vh = await cf.evaluate(() => innerHeight)
    await expect.poll(async () => Math.abs((await cardTop(cf, 3)) - vh / 3)).toBeLessThan(12)
    expect(await markOf(cf)).toBe(true)
    // 光一个文件名的「上一屏的笔记」：不弹，也不动
    const y2 = await scrollOf(cf)
    await metaHover(page, link('上一屏的笔记'))
    await page.waitForTimeout(500)
    await expect(peeks(page)).toHaveCount(0)
    await page.keyboard.up('Meta')
    await link('上一屏的笔记').click()
    await page.waitForTimeout(500)
    await expect(peeks(page)).toHaveCount(0)
    expect(await scrollOf(cf)).toBe(y2)
    await expect(tabs(page)).toHaveCount(nTabs)

    // ---------- 指着中间正开着的那篇笔记 ----------
    await link('方法那节').click({ modifiers: ['Meta'] })
    await page.keyboard.up('Meta')
    await expect(tabOn(page)).toHaveText('目标')
    const bar = pane(page).locator('.cm-flashbar')
    await expect(bar).toBeHidden({ timeout: 4000 })
    const nTabs2 = await tabs(page).count()
    await metaHover(page, link('方法那节'))
    await expect(bar).toBeVisible()
    await page.waitForTimeout(300)
    await expect(peeks(page)).toHaveCount(0)
    await page.keyboard.up('Meta')
    await expect(bar).toBeHidden({ timeout: 4000 })
    // 中间滚回顶上，再单点：滚到「方法」（标题停在最上方）、闪一下，不弹、不开新标签
    await pane(page).locator('.cm-scroller, .body').first().evaluate((el) => el.scrollTo(0, 0))
    await pane(page).evaluate((el) => el.querySelectorAll<HTMLElement>('*').forEach((x) => x.scrollTop > 0 && (x.scrollTop = 0)))
    await link('方法那节').click()
    await expect(bar).toBeVisible()
    await expect(peeks(page)).toHaveCount(0)
    await expect(tabs(page)).toHaveCount(nTabs2)
    const head = pane(page).locator('.cm-line', { hasText: /^方法$/ })
    await expect(head).toBeInViewport()

    // ---------- 指着中间正开着的那份 PDF ----------
    await pdfLink.click({ modifiers: ['Meta'] })
    await page.keyboard.up('Meta')
    await expect(tabOn(page)).toHaveText(/第3讲/)
    const flash = pane(page).getByTestId('pdf-flash')
    // 打开时翻到第 4 页那一块、闪一下（等它闪完、停稳）
    await expect(flash).toHaveCount(1, { timeout: 5000 })
    await expect(flash).toHaveCount(0, { timeout: 5000 })
    const nTabs3 = await tabs(page).count()
    await metaHover(page, pdfLink)
    await expect(flash).toHaveCount(1)
    await page.waitForTimeout(300)
    await expect(peeks(page)).toHaveCount(0)
    await page.keyboard.up('Meta')
    await expect(flash).toHaveCount(0, { timeout: 5000 })
    await pdfLink.click()
    await expect(flash).toHaveCount(1)
    await expect(flash).toBeInViewport()
    await expect(peeks(page)).toHaveCount(0)
    await expect(tabs(page)).toHaveCount(nTabs3)

    // 浮窗只读：一个字没变
    expect(snapshot(vault)).toEqual(before)
  } finally {
    await run.close()
  }
})
