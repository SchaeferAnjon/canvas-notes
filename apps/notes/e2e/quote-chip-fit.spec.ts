/**
 * 提问气泡下面的引用条不超出气泡和栏（task-33jam，偏好「引用条不超出气泡」，用户原话「这里超出去了」）：
 * 照用户那一次走：右栏网页（和这篇笔记配对着；照 scikit-learn 交叉验证那页的 Sphinx 写法：图没有图注、alt 是「../_images/…png」长路径，
 * 小标题带「#」锚点）在上、AI 在下；网页图右键「问 AI 这张图」、选一段点「引用」，打字发出去。
 * 右栏拉到最窄（300）和拉宽各量一次：每条引用的右边不超过气泡右边，气泡右边不超过 AI 这一栏的右边；
 * 窄的时候原文和来源各自省略号、原文不被来源挤没；指着一条悬停提示写全文。
 * 无头（CN_E2E=1）、假 AI。CN_SHOTS=<目录> 时截交付图（CN_SHOT_TONE=dark 换深色）。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { launch, openAi, openNote, rail, webAboveAi, widenRight } from './app'
import { armMenus, pickMenu } from './menu'
import { solidPng } from './fixtures/png'
import { shotPart, shotTone, shotWindow } from './shots'

const PNG = solidPng(480, 300, [70, 110, 200])
const IMG_ALT = '../_images/sphx_glr_plot_cv_indices_007.png'
const HEAD = '3.1.2.4.3. Leave One Group Out'
const PARA = 'LeaveOneGroupOut is a cross-validation scheme where each split holds out samples belonging to one specific group.'
let server: Server
let base: string

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.endsWith('.png')) {
      res.setHeader('content-type', 'image/png')
      return res.end(PNG)
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    // 照 scikit-learn 文档（Sphinx + pydata 主题）：小标题后面一个「#」锚点，图包在 a 里、没有图注，alt 就是图的相对路径
    res.end(`<title>3.1. Cross-validation: evaluating estimator performance — scikit-learn 1.7.2 documentation</title>
      <body style="font:15px sans-serif;padding:12px">
      <section id="leave-one-group-out"><h4>${HEAD}<a class="headerlink" href="#leave-one-group-out" title="Link to this heading">#</a></h4>
      <p id="p1">${PARA}</p>
      <p>Group information is provided via an array that encodes the group of each sample.</p>
      <a class="reference external image-reference" href="../auto_examples/model_selection/plot_cv_indices.html"><img id="fig" alt="${IMG_ALT}" src="../_images/sphx_glr_plot_cv_indices_007.png" style="width: 240px; height: 150px; display: block" /></a>
      <p>${'Each training set is thus constituted by all the samples except the ones related to a specific group. '.repeat(4)}</p>
      </section></body>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('aside webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>

async function openWeb(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(url)
  await addr.press('Enter')
  await expect(web(page).locator('webview.on')).toBeVisible()
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${url}`)
}

/** 网页那一格挪到上半以后等它停稳（位置两次量一样、网页载完），再按坐标点 */
async function settled(page: Page) {
  let last = ''
  await expect
    .poll(async () => {
      const b = JSON.stringify(await web(page).locator('webview.on').boundingBox())
      const same = b === last
      last = b
      return same && (await guest(page, 'document.readyState')) === 'complete'
    })
    .toBe(true)
}

async function rightClickImg(page: Page) {
  await settled(page)
  await guest(page, `document.getElementById('fig').scrollIntoView({ block: 'center' })`)
  const w = (await web(page).locator('webview.on').boundingBox())!
  const r = await guest<{ x: number; y: number; width: number; height: number }>(page, `(() => { const r = document.getElementById('fig').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
  await page.mouse.click(w.x + r.x + r.width / 2, w.y + r.y + r.height / 2, { button: 'right' })
}

const barShown = (page: Page) => guest(page, `document.getElementById('cn-clip-host')?.style.display`)

/** 真拖着选中 #p1 一整段，小条出来，点「引用」 */
async function quotePara(page: Page) {
  await settled(page)
  await guest(page, `document.getElementById('p1').scrollIntoView({ block: 'center' })`)
  let shown = false
  for (let i = 0; i < 3 && !shown; i++) {
    const w = (await web(page).locator('webview.on').boundingBox())!
    const p = await guest<number[]>(
      page,
      `(() => { const t = document.getElementById('p1').firstChild; const f = document.createRange(); f.setStart(t, 0); f.setEnd(t, 1);
        const l = document.createRange(); l.setStart(t, t.data.length - 1); l.setEnd(t, t.data.length);
        const a = f.getClientRects()[0], b = l.getClientRects()[0]; return [a.left + 1, a.top + a.height / 2, b.right - 1, b.top + b.height / 2] })()`,
    )
    await page.mouse.move(w.x + p[0]!, w.y + p[1]!)
    await page.mouse.down()
    await page.mouse.move(w.x + p[2]!, w.y + p[3]!, { steps: 10 })
    await page.mouse.up()
    shown = await expect
      .poll(() => barShown(page), { timeout: 1500 })
      .toBe('block')
      .then(
        () => true,
        () => false,
      )
  }
  expect(shown).toBe(true)
  const w = (await web(page).locator('webview.on').boundingBox())!
  const b = await guest<{ x: number; y: number }>(
    page,
    `(() => { const b = document.getElementById('cn-clip-host').shadowRoot.querySelector('button[data-k="quote"]'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`,
  )
  await page.mouse.click(w.x + b.x, w.y + b.y)
}

type Box = { left: number; right: number; width: number }
/** 气泡、每条引用、引用里每一块的左右边（界面坐标），和每条引用里的字有没有被裁（scrollWidth > clientWidth） */
const measure = (um: Locator) =>
  um.evaluate((el) => {
    const r = (e: Element): Box => {
      const b = e.getBoundingClientRect()
      return { left: b.left, right: b.right, width: b.width }
    }
    return {
      bubble: r(el),
      wrap: r(el.closest('.um-wrap')!),
      rows: [...el.querySelectorAll('.fnl .fni')].map((row) => ({
        row: r(row),
        overflow: row.scrollWidth - row.clientWidth,
        parts: [...row.children].map((c) => ({ cls: c.className, ...r(c), cut: (c as HTMLElement).scrollWidth > (c as HTMLElement).clientWidth })),
      })),
    }
  })

async function checkFits(page: Page, um: Locator, label: string) {
  const col = (await chat(page).boundingBox())!
  const m = await measure(um)
  // 气泡、外面那一层不超过 AI 这一栏
  expect.soft(m.wrap.right, `${label}：气泡外层右边 ${m.wrap.right} 超出栏右边 ${col.x + col.width}`).toBeLessThanOrEqual(col.x + col.width + 0.5)
  expect.soft(m.bubble.right, `${label}：气泡右边 ${m.bubble.right} 超出栏右边 ${col.x + col.width}`).toBeLessThanOrEqual(col.x + col.width + 0.5)
  expect.soft(m.rows).toHaveLength(2)
  for (const [i, row] of m.rows.entries()) {
    expect.soft(row.overflow, `${label}：第 ${i + 1} 条引用里的东西比它宽 ${row.overflow}px`).toBeLessThanOrEqual(0)
    expect.soft(row.row.right, `${label}：第 ${i + 1} 条引用右边 ${row.row.right} 超出气泡右边 ${m.bubble.right}`).toBeLessThanOrEqual(m.bubble.right + 0.5)
    for (const p of row.parts) expect.soft(p.right, `${label}：第 ${i + 1} 条引用的 ${p.cls} 右边 ${p.right} 超出气泡右边 ${m.bubble.right}`).toBeLessThanOrEqual(m.bubble.right + 0.5)
  }
  return m
}

test('提问气泡下面长路径的图、带锚点的长标题引用：右栏最窄和拉宽时都不超出气泡和栏，省略号、悬停看全文', async () => {
  test.setTimeout(180_000)
  const run = await launch({ '课程/机器学习/交叉验证.md': `---\nread-along: ${base}/\n---\n# 交叉验证\n\n留一组交叉验证（LeaveOneGroupOut）的笔记。\n` }, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await shotTone(page)
    await armMenus(run)
    await openNote(page, '交叉验证')
    await openWeb(page, `${base}/stable/modules/cross_validation.html`)
    await openAi(page)
    await webAboveAi(page)
    const ai = chat(page)
    const chips = ai.getByTestId('ai-mat')

    // 1. 网页图右键「问 AI 这张图」：来源是 alt 里的长路径
    await rightClickImg(page)
    await pickMenu(run, '问 AI 这张图')
    await expect(chips).toHaveCount(1)
    const imgSrc = (await chips.first().getAttribute('data-src'))!
    expect(imgSrc).toContain('../_images/sphx_')
    // 2. 选一段点「引用」：来源是那段上面的小标题（带锚点的长标题）
    await quotePara(page)
    await expect(chips).toHaveCount(2)
    const quoteSrc = (await chips.nth(1).getAttribute('data-src'))!
    expect(quoteSrc).toContain('Leave One Group Out')

    // 3. 打字发出去
    const q = ai.getByRole('textbox', { name: '问 AI' })
    await q.click()
    await page.keyboard.press('End')
    await page.keyboard.type('这个 class 和 group 是在说什么？')
    await q.press('Enter')
    const um = ai.locator('.um.mq').last()
    await expect(um.locator('.fnl .fni')).toHaveCount(2)
    await expect(ai.getByTestId('ai-msg').last().locator('.txt')).toContainText('这是测试回答', { timeout: 15_000 })

    // 网页那一格收起（点它的标签、⌘W），AI 占满右栏，整条提问看得全
    await page.getByTestId('dtab-web').click()
    await page.keyboard.press('Meta+w')
    await expect(web(page)).toBeHidden()
    await expect(page.locator('.dgrp')).toHaveCount(1)

    // 4. 右栏拉到最窄（300）：都在气泡和栏里面，原文和来源各自省略号，原文不被来源挤没
    await widenRight(page, -900)
    await expect.poll(async () => Math.round((await page.locator('aside.right').first().boundingBox())!.width)).toBeLessThanOrEqual(302)
    await um.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await shotWindow(run, '最窄-整窗')
    await shotPart(um, '最窄-气泡')
    const narrow = await checkFits(page, um, '最窄')
    const imgRow = narrow.rows[0]!
    const quoteRow = narrow.rows[1]!
    expect.soft(imgRow.parts.find((p) => p.cls.includes('fs'))!.cut, '最窄：图的来源该省略').toBe(true)
    const fq = quoteRow.parts.find((p) => p.cls.includes('fq'))!
    expect.soft(fq.width, '最窄：引用的原文被来源挤没了').toBeGreaterThan(40)
    expect.soft(fq.cut, '最窄：引用的原文该省略').toBe(true)

    // 悬停一条（指着原文那一截，编号后面 30）：提示写全文（来源和原文都在）
    const rows = um.locator('.fnl .fni')
    await rows.nth(1).hover({ position: { x: 30, y: 9 } })
    const tip = page.getByTestId('tooltip')
    await expect.soft(tip).toContainText(PARA)
    await expect.soft(tip).toContainText(quoteSrc)
    await shotWindow(run, '悬停全文')
    await page.mouse.move(5, 5)
    await expect(tip).toBeHidden()
    // 图那一条指着来源
    const fs = (await rows.nth(0).locator('.fs').boundingBox())!
    await page.mouse.move(fs.x + 20, fs.y + fs.height / 2)
    await expect.soft(tip).toContainText(imgSrc)
    await page.mouse.move(5, 5)

    // 5. 拉宽：照样在里面
    await widenRight(page, 500)
    await expect.poll(async () => (await page.locator('aside.right').first().boundingBox())!.width).toBeGreaterThan(600)
    await um.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await shotWindow(run, '拉宽-整窗')
    await shotPart(um, '拉宽-气泡')
    await checkFits(page, um, '拉宽')
  } finally {
    await run.close()
  }
})
