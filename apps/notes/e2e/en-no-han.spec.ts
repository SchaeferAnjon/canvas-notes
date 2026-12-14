/**
 * 英文界面里不露中文（task-99etn）：CN_LANG=en、英文库，两种界面风格各把主界面走一遍：首页、左栏每一格、打开一篇笔记、
 * 右栏每一格（网页开一个本机网页）、AI 对话、⌘K、设置每一页。每一处画面上看得见的字、输入框的提示字、悬停提示和无障碍名字
 * 里有汉字的都列出来，应该一处都没有。
 * 为什么要它：界面文字的静态守门（scripts/i18n.mjs --strays）只查登记抽完了的文件（DONE），没登记的文件里写死的中文查不到，
 * 右栏「网页」标签、问框下面的「↵ 发送」、网址框的提示字就这样在英文界面里露了中文。这一条从画面上查，不管字写在哪个文件。
 * 库名（launch 固定叫「测试库」）是用户的字，不算。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { aiEntry, launch, leftView, type Running } from './app'
import { visibleHan } from './visible-han'
import { enVault } from './zojmg-lib'

const LIB: Record<string, string> = {
  '收件箱/Call the landlord.md': '# Call the landlord\n\nAsk about the heating before Friday.\n',
  '课程/Machine Learning/Lecture 5 Attention.md': '# Lecture 5 Attention\n\n## Queries and keys\n\nHow one word "looks at" the other words.\n\n## Softmax\n\nTurns scores into weights.\n',
  '阅读/Thinking, Fast and Slow.md': '# Thinking, Fast and Slow\n\nSystem 1 is fast; System 2 is slow.\n',
  '项目/Iceland trip/Trip board.md': '---\ntype: board\n---\n# Trip board\n\n## Before we go\n\nBook the ice cave tour.\n',
}
/**
 * 不是界面文字的，去掉以后再看还有没有汉字：库名（launch 固定叫「测试库」，路径里也有）、样本库那次提交的说明「样本」、
 * 软件建在库里的文件和文件夹名（每个文件夹那篇「待办」、.canvas-notes/书桌/：DESIGN.md「语言」写明照磁盘上的名字，跟库语言是以后的一批）、
 * 划线种类的名字（存在设置里、用户能改，默认名字跟库语言也是以后的一批）、运行自动化的链接（名字是认它用的，不能翻）
 */
const DATA = ['测试库', '样本', '待办', '.canvas-notes/书桌/', '定义', '想引用', '重点']
const DATA_RE = /canvas-notes:\/\/\S+/g
const HAN = /\p{Script=Han}/u
const isUi = (s: string) => HAN.test(DATA.reduce((x, d) => x.split(d).join(''), s.replace(DATA_RE, '')))

let site: Server
let base: string
test.beforeAll(async () => {
  site = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><html lang="en"><title>Attention, step by step</title><body><h1>Attention, step by step</h1><p>Queries meet keys.</p></body></html>')
  })
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(site.address() as { port: number }).port}`
})
test.afterAll(() => site.close())

/** 一处一处记下露着的中文：字 → 在哪几处看到的 */
class Found {
  readonly at = new Map<string, Set<string>>()
  constructor(private page: Page) {}
  async scan(where: string, guest = false) {
    await this.page.waitForTimeout(250)
    // guest：右栏网页里那一页（新标签页是书签管家画的，不在软件的界面树里），同一段找汉字的代码送进网页里跑
    const { items, tips } = guest
      ? await this.page.evaluate((code) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<ReturnType<typeof visibleHan>> }).executeJavaScript(code), `(${visibleHan.toString()})()`)
      : await this.page.evaluate(visibleHan)
    const all = [...items.map((i) => ({ s: i.text, tag: i.kind === 'placeholder' ? '[提示字] ' : '' })), ...tips.map((x) => ({ s: x, tag: '[提示] ' }))]
    for (const { s, tag } of all) if (isUi(s)) this.at.set(tag + s, (this.at.get(tag + s) ?? new Set()).add(where))
  }
  list() {
    return [...this.at].map(([s, w]) => `${s}　〔${[...w].join('、')}〕`).sort()
  }
}

const bar = (page: Page, side: 'Left sidebar' | 'Right sidebar') => page.getByRole('navigation', { name: side, exact: true })

async function walk(run: Running, frame: 'a' | 'b'): Promise<string[]> {
  const { page } = run
  const f = new Found(page)
  await f.scan('首页')

  // 左栏每一格（亮着的那格再点是收起：只点没亮的，最后回到「文件」）
  const left = bar(page, 'Left sidebar').locator('button.ab:not([data-testid="ab-more"])')
  const n = await left.count()
  for (let i = 0; i < n; i++) {
    const b = left.nth(i)
    const name = (await b.getAttribute('aria-label')) ?? `左栏第 ${i + 1} 格`
    if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click()
    await f.scan(`左栏 ${name}`)
  }
  // 打开一篇（有标题，右栏「大纲」有东西）：左栏「最近」里点
  await leftView(page, 'Recent')
  await page.locator('aside.side .nav .si').filter({ has: page.locator('.truncate', { hasText: /^Lecture 5 Attention$/ }) }).first().click()
  await expect(page.locator('.pane:not([hidden]) .cm-content')).toBeVisible()
  await f.scan('笔记')

  // 右栏每一格；「网页」那一格开一个本机网页。插件的格子（微信读书）点了会去外网，不点（它的名字在格子上，照样扫到）
  const right = bar(page, 'Right sidebar').locator('button.ab:not([data-testid="ab-more"]):not([data-bar-id^="plugin-"])')
  const m = await right.count()
  for (let i = 0; i < m; i++) {
    const b = right.nth(i)
    const name = (await b.getAttribute('aria-label')) ?? `右栏第 ${i + 1} 格`
    if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click()
    await f.scan(`右栏 ${name}`)
    if (/^Web\b/.test(name)) {
      // 新标签页（书签管家）：问候、日期、「书签」那一块都跟界面语言（task-99etn）
      await expect
        .poll(() => page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<boolean> } | null)?.executeJavaScript("document.readyState === 'complete' && !!document.getElementById('bkSection')").catch(() => false) ?? false), { timeout: 15_000 })
        .toBe(true)
      await f.scan(`右栏 ${name}（新标签页）`, true)
      // 书签管家另两页：整理书签（三个分页各看一眼）、设置；和新标签页一样跟界面语言
      const inWeb = (code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
      const openGuest = async (path: string, ready: string) => {
        await inWeb(`location.href = ${JSON.stringify(path)}`)
        await expect.poll(() => inWeb(`document.readyState === 'complete' && location.pathname.endsWith(${JSON.stringify(path.replace('..', ''))}) && !!document.querySelector(${JSON.stringify(ready)})`).catch(() => false), { timeout: 15_000 }).toBe(true)
      }
      await openGuest('../manager/manager.html', '#panel-all')
      for (const panel of ['panel-all', 'panel-dead', 'panel-ai']) {
        await inWeb(`document.querySelector('[data-panel="${panel}"]').click()`)
        await f.scan(`右栏 ${name}（整理书签 ${panel}）`, true)
      }
      await openGuest('../options/options.html', '#provider')
      await f.scan(`右栏 ${name}（书签管家设置）`, true)
      const addr = page.locator('.right.web .addr input').first()
      await addr.fill(`${base}/attention`)
      await addr.press('Enter')
      await expect(page.locator('.right.web .wtab, .right.web [role="tab"]').filter({ hasText: 'Attention, step by step' }).first()).toBeVisible({ timeout: 15_000 })
      await f.scan(`右栏 ${name}（打开网页）`)
    }
  }

  // AI 对话
  if ((await aiEntry(page).getAttribute('aria-pressed')) !== 'true') await aiEntry(page).click()
  await expect(aiEntry(page)).toHaveAttribute('aria-pressed', 'true')
  await f.scan('AI 对话')

  // ⌘K
  await page.locator('.pane:not([hidden]) .cm-content').click()
  await page.keyboard.press('Meta+k')
  await expect(page.locator('.pal')).toBeVisible()
  await f.scan('⌘K')
  await page.keyboard.press('Escape')

  // 设置每一页（风格 B 是弹窗，风格 A 是中间的标签）
  await page.keyboard.press('Meta+,')
  const nav = page.getByRole('navigation', { name: 'Settings pages', exact: true })
  await expect(nav).toBeVisible()
  const pages = nav.locator('button.si')
  const k = await pages.count()
  for (let i = 0; i < k; i++) {
    await pages.nth(i).click()
    await f.scan(`设置 ${(await pages.nth(i).innerText()).trim()}`)
  }
  void frame
  return f.list()
}

for (const frame of ['b', 'a'] as const)
  test(`英文界面主界面不露中文（界面风格 ${frame.toUpperCase()}）`, async () => {
    test.setTimeout(180_000)
    const run = await launch(enVault(LIB), { CN_LANG: 'en', CN_AI_FAKE: '1' }, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'sky', frame } }))
    })
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      const left = await walk(run, frame)
      if (left.length) console.error(`英文界面露着的中文（${frame.toUpperCase()}，${left.length} 处）：\n${left.join('\n')}`)
      expect(left).toEqual([])
    } finally {
      await run.close()
    }
  })
