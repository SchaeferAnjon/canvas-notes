// 读 PDF 里的网址能点（task-blobz，和 ParaRead 同一层 @cn/pdf-view 的 links）：PDF 自带的网址链接和字里认出来的都标出来；
// 停上去指针变手形、出完整网址的悬停提示；点了和文档里的网址一样在内置浏览器（右栏网页）开完整网址；从网址上开始拖照样选字、不开网页。
// 网页那边的请求都拦掉（只看开的是哪个网址，不真上网）
import { expect, type Page, test } from '@playwright/test'
import { launch, tabOn } from './app'
// @ts-expect-error @cn/pdf-view 的测试样本是 .mjs（ParaRead 的端到端也用它）
import { LINKS, linksPdf } from '../../../packages/pdf-view/test/fixtures/links-pdf.mjs'

const NAME = '网址样本'
const pdfPage = (page: Page, n: number) => page.locator(`.pdfpane:not([hidden]) .pdfpage[data-page="${n}"]`)
/** 一个网址第 i 块的正中（先滚到眼前） */
async function boxOf(page: Page, n: number, url: string, i = 0) {
  await pdfPage(page, n).evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(300)
  return pdfPage(page, n).evaluate(
    (el, [url, i]) => {
      const r = [...el.querySelectorAll<HTMLElement>('.pdf-url')].filter((e) => e.dataset.url === url)[i as number]?.getBoundingClientRect()
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, right: r.right } : null
    },
    [url, i] as const,
  )
}
const webSrc = (page: Page) => page.evaluate(() => document.querySelector('.right.web webview.on')?.getAttribute('src') ?? null)

test('读 PDF：网址标出来、悬停出完整网址、点了在右栏网页开完整网址；从网址上拖照样选字', async () => {
  const run = await launch({ [`资料/${NAME}.pdf`]: linksPdf({ links: true }) })
  const { app, page } = run
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    // 网页那边不真上网
    await app.evaluate(({ app }) =>
      app.on('web-contents-created', (_e, wc) => {
        if (wc.getType() === 'webview') wc.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => cb({ cancel: !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(d.url) }))
      }),
    )
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill(NAME)
    await page.locator('.pal-row', { hasText: NAME }).first().click()
    await expect(tabOn(page)).toHaveText(`${NAME}.pdf`)

    // 第 1 页：自带链接 + 括号里的网址；邮箱、文件名不标。第 2 页：www.、doi:、arXiv、跨行的（两块）
    const urls = (n: number) => pdfPage(page, n).locator('.pdf-url').evaluateAll((els) => [...new Set(els.map((e) => `${(e as HTMLElement).dataset.from} ${(e as HTMLElement).dataset.url}`))])
    await expect.poll(() => urls(1), { timeout: 15_000 }).toEqual([`pdf ${LINKS.site}`, `text ${LINKS.psych}`])
    await pdfPage(page, 2).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await expect.poll(() => urls(2), { timeout: 15_000 }).toEqual([`text ${LINKS.www}`, `text ${LINKS.doi}`, `text ${LINKS.arxiv}`, `text ${LINKS.wrapped}`])
    await expect(pdfPage(page, 2).locator(`.pdf-url[data-url="${LINKS.wrapped}"]`)).toHaveCount(2)

    // 悬停：手形、提示写完整网址（用画布笔记自己的悬停提示样子）
    const w = (await boxOf(page, 2, LINKS.wrapped, 1))!
    await page.mouse.move(w.x, w.y, { steps: 4 })
    const tip = page.getByTestId('pdf-url-tip')
    await expect(tip).toHaveText(LINKS.wrapped)
    await expect(tip).toHaveClass(/shell-tip/)
    expect(await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x!, y!)!).cursor, [w.x, w.y])).toBe('pointer')
    await expect(pdfPage(page, 2).locator('.pdf-url.on')).toHaveCount(2)
    await page.screenshot({ path: test.info().outputPath('hover.png') })

    // 点跨行网址的第二行：右栏网页开拼好的完整网址
    await page.mouse.click(w.x, w.y)
    await expect.poll(() => webSrc(page)).toBe(LINKS.wrapped)
    await expect(tip).toHaveCount(0)

    // 点自带链接：开它的网址
    const s = (await boxOf(page, 1, LINKS.site))!
    await page.mouse.click(s.x, s.y)
    await expect.poll(() => webSrc(page)).toBe(LINKS.site)

    // 从网址上开始拖：选中字，不开新的网页
    const p = (await boxOf(page, 1, LINKS.psych))!
    const before = await page.evaluate(() => document.querySelectorAll('.right.web webview').length)
    await page.mouse.move(p.left + 6, p.y)
    await page.mouse.down()
    await page.mouse.move(p.right + 80, p.y, { steps: 12 })
    await page.mouse.up()
    expect((await page.evaluate(() => window.getSelection()?.toString() ?? '')).replace(/\s+/g, ' ')).toMatch(/ychtoolbox\.org\/\)\s*on/)
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => document.querySelectorAll('.right.web webview').length)).toBe(before)
    expect(await webSrc(page)).toBe(LINKS.site)
  } finally {
    await run.close()
  }
})
