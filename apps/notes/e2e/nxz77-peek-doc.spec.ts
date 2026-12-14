/**
 * task-nxz77：链接预览浮窗和打开文档同一套显示（docLook，doc-editing.ts）。
 * 用户（0.5.23）：「预览看不到图片,和链接，他的显示不是和直接打开文档的，我觉得预览的时候就像看文档好像更好一点?」
 * 以前浮窗自己列了一份简化的扩展清单，少了视频卡、时刻块：<!-- video … --> 注释露成灰色等宽字，视频块里的封面、截图露成 ![…](…) 原文。
 * 三个地方各弹一次（AI 回答里单点、文档里 ⌘ 悬停、白板卡里 ⌘ 悬停），每次从头滚到尾看：没有 `<!--`、没有 `![` 原文，
 * 视频卡、时刻块、白板卡、提示块、公式、表格、双链都在，图都真的加载出来（naturalWidth > 0，../../../../附件/… 按这篇所在的位置认）。
 * 浮窗里点双链再套一层、⌘点打开；浮窗不盖右图标栏（以前盖住 AI 圆钮，右下角露出被裁掉一半的圆钮）。都是真按键，CN_E2E=1 窗口不上屏，假 AI。
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { acts, launch, openAi, openNote, pane, tabOn } from './app'
import { ASK, SCRIPT, svmFiles } from './fixtures/svm-note'

const layer = (page: Page, d: number) => page.locator(`.pk[data-depth="${d}"]`)
const peeks = (page: Page) => page.getByTestId('peek')

/** 浮窗从头滚到尾，一截一截看（浮窗里是 CodeMirror，只画看得见的那一截）：记下看到过的块、图、字 */
async function readThrough(l: Locator) {
  const body = l.locator('.pk-body')
  await body.evaluate((el) => (el.scrollTop = 0))
  const seen = { text: '', parts: new Set<string>(), imgs: new Map<string, number>(), katex: 0, tables: 0, callouts: 0, wikis: new Set<string>(), strong: new Set<string>() }
  for (let i = 0; i < 40; i++) {
    await l.page().waitForTimeout(150)
    // 图加载完再量
    await l.locator('img').evaluateAll((imgs) => Promise.all(imgs.map((im) => ((im as HTMLImageElement).complete ? null : new Promise((r) => (im.addEventListener('load', r, { once: true }), im.addEventListener('error', r, { once: true })))))))
    const got = await l.evaluate((el) => ({
      text: el.querySelector('.pk-body')!.textContent ?? '',
      parts: [...el.querySelectorAll<HTMLElement>('[data-part]')].map((p) => p.dataset.part!),
      imgs: [...el.querySelectorAll('img')].map((im) => [decodeURIComponent((im as HTMLImageElement).src), (im as HTMLImageElement).naturalWidth] as const),
      katex: el.querySelectorAll('.katex').length,
      tables: el.querySelectorAll('table').length,
      callouts: el.querySelectorAll('.cm-callout').length,
      wikis: [...el.querySelectorAll('.cm-wikilink')].map((w) => w.textContent ?? ''),
      strong: [...el.querySelectorAll('.cm-strong')].map((w) => w.textContent ?? ''),
    }))
    seen.text += got.text
    got.parts.forEach((p) => seen.parts.add(p))
    for (const [src, w] of got.imgs) seen.imgs.set(src, Math.max(seen.imgs.get(src) ?? 0, w))
    seen.katex += got.katex
    seen.tables += got.tables
    seen.callouts += got.callouts
    got.wikis.forEach((w) => seen.wikis.add(w))
    got.strong.forEach((w) => seen.strong.add(w))
    const end = await body.evaluate((el) => {
      const at = el.scrollTop + el.clientHeight >= el.scrollHeight - 2
      el.scrollTop += el.clientHeight - 40
      return at
    })
    if (end) break
  }
  await body.evaluate((el) => (el.scrollTop = 0))
  return seen
}

/** 和打开这篇时一样：注释不露、图片原文不露，视频卡、时刻块、白板卡（独占一行的 [[白板]]）、提示块、公式、表格、双链都在，三张图都加载出来（按这篇所在的位置认路径） */
async function looksLikeDoc(l: Locator) {
  const s = await readThrough(l)
  expect(s.text).not.toContain('<!--')
  expect(s.text).not.toContain('![')
  expect(s.text).not.toContain('附件/视频')
  expect([...s.parts]).toEqual(expect.arrayContaining(['视频卡', '时刻块', '白板链接']))
  expect(s.callouts).toBeGreaterThan(0)
  expect(s.katex).toBeGreaterThan(0)
  expect(s.tables).toBeGreaterThan(0)
  expect([...s.wikis]).toContain('核技巧')
  // 中文标点挨着 ** 也加粗（和打开时同一个认法 mdLang，task-87ztb），记号不露
  expect([...s.strong].join('')).toContain('下一步：')
  expect(s.text).not.toContain('**')
  const imgs = [...s.imgs]
  const want = ['附件/视频/bilibili-BV16T4y1y7qj/cover.jpg', '附件/视频/bilibili-BV16T4y1y7qj/02-38.jpg', '项目/study project 2/学习笔记/SVM/图/间隔示意.jpg']
  for (const w of want) {
    const hit = imgs.find(([src]) => src.endsWith('vault/' + w))
    expect(hit, `${w} 画出来了（看到的图：${imgs.map(([s]) => s).join('，')}）`).toBeTruthy()
    expect(hit![1], `${w} 加载出来了`).toBeGreaterThan(0)
  }
}

/** 浮窗不盖右图标栏和底栏（AI 圆钮在右图标栏最下面） */
async function clearOfChrome(page: Page, l: Locator) {
  const pk = (await l.boundingBox())!
  const rail = await page.locator('nav.abar.right').boundingBox()
  if (rail) expect(pk.x + pk.width).toBeLessThanOrEqual(rail.x + 1)
  const fab = await page.locator('.ai-fab').boundingBox()
  if (fab) expect(fab.x >= pk.x + pk.width || fab.y >= pk.y + pk.height).toBe(true)
  const bar = (await page.locator('footer.status').boundingBox())!
  expect(pk.y + pk.height).toBeLessThanOrEqual(bar.y + 1)
}

test('三处弹的预览都和打开文档一样：视频卡、时刻块、图、公式、表格、提示块、双链都在，没有露出注释和图片原文；浮窗里点双链套一层、⌘点打开；不盖 AI 圆钮；文件不变', async () => {
  test.setTimeout(150_000)
  const dir = mkdtempSync(join(tmpdir(), 'cn-nxz77-'))
  const script = join(dir, 'script.json')
  writeFileSync(script, JSON.stringify(SCRIPT))
  const files = svmFiles()
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' })
  const { page, vault } = run
  const before = Object.fromEntries(Object.keys(files).map((p) => [p, readFileSync(join(vault, p))]))
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 760))
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(760)

    // 1 AI 回答里的链接：单点弹预览
    await openNote(page, '随手')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const ta = chat.getByRole('textbox', { name: '问 AI' })
    await ta.fill(ASK)
    await ta.press('Enter')
    const link = chat.getByTestId('ai-msg').last().locator('a.cite', { hasText: 'SVM 问答' })
    await expect(link).toBeVisible({ timeout: 15_000 })
    await link.click()
    await expect(layer(page, 0).locator('.pk-t')).toHaveText('SVM 问答')
    await looksLikeDoc(layer(page, 0))
    await clearOfChrome(page, layer(page, 0))

    // 浮窗里的双链：单点在上面再套一层；Esc 收上面那层
    await layer(page, 0).locator('.pk-body').evaluate((el) => (el.scrollTop = el.scrollHeight))
    const inner = layer(page, 0).locator('.cm-wikilink', { hasText: '核技巧' })
    await expect(inner).toBeVisible()
    expect(await inner.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer')
    await inner.click()
    await expect(layer(page, 1).locator('.pk-t')).toHaveText('核技巧')
    await expect(peeks(page)).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(peeks(page)).toHaveCount(1)
    // ⌘点：打开那一篇，浮窗收起
    await inner.click({ modifiers: ['Meta'] })
    await expect(tabOn(page)).toHaveText('核技巧')
    await expect(peeks(page)).toHaveCount(0)

    // 2 文档里 ⌘ 悬停双链
    await openNote(page, '机器学习目录')
    const wiki = pane(page).locator('.cm-wikilink', { hasText: /^SVM 问答$/ })
    await wiki.hover()
    await page.keyboard.down('Meta')
    await expect(layer(page, 0).locator('.pk-t')).toHaveText('SVM 问答')
    await page.keyboard.up('Meta')
    await looksLikeDoc(layer(page, 0))
    await clearOfChrome(page, layer(page, 0))
    await page.keyboard.press('Escape')
    await expect(peeks(page)).toHaveCount(0)

    // 3 白板卡里的双链
    await openNote(page, '复习白板')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const bl = pane(page).getByTestId('doc-board').locator('a.cite', { hasText: 'SVM 问答' })
    await bl.hover()
    await page.keyboard.down('Meta')
    await expect(layer(page, 0).locator('.pk-t')).toHaveText('SVM 问答')
    await page.keyboard.up('Meta')
    await looksLikeDoc(layer(page, 0))
    await page.keyboard.press('Escape')
    await expect(peeks(page)).toHaveCount(0)

    // 浮窗只读：库里的文件一个字节没变、git 干净
    for (const [p, b] of Object.entries(before)) expect(readFileSync(join(vault, p)).equals(b), p).toBe(true)
    expect(execFileSync('git', ['-C', vault, 'status', '--porcelain'], { encoding: 'utf8' }).trim()).toBe('')
  } finally {
    await run.close()
  }
})
