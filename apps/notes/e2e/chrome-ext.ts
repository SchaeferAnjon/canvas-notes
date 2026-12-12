/**
 * 官方 Chrome 扩展程序的测试共用（task-katl3）：起一个自己的临时 Chromium（Playwright 下好的 Chrome for Testing，临时资料夹，
 * --load-extension 装扩展程序文件夹；不碰用户的 Chrome），开小窗（扩展程序的 popup.html 开在一个单独的弹出窗口里，网页那个标签页照样在前面，
 * 截图截得到它），本机假网页。
 */
import { type BrowserContext, chromium, expect, type Page, type Worker } from '@playwright/test'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { createServer as netServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { rmRoot } from './app'
import { solidPng } from './fixtures/png'

/** 下好的 Chrome for Testing（带完整界面的那种才装得上扩展程序；无头照样跑） */
export function chromiumPath(): string | undefined {
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1])) : []
  for (const d of dirs) {
    const exe = join(cache, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
    if (existsSync(exe)) return exe
  }
  return undefined
}

/** 一个现在没人用的本机端口（给测试实例的本机口，不用正式的 27491，免得撞上正在用的画布笔记） */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = netServer()
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port
      s.close(() => resolve(p))
    })
    s.on('error', reject)
  })
}

export interface Chrome {
  ctx: BrowserContext
  sw: Worker
  id: string
  close(): Promise<void>
}

/** 起 Chromium、装上 dir 里的扩展程序，告诉它软件在哪个口（正式版写死 27491，测试实例换了口） */
export async function startChrome(dir: string, port: number, o: { dark?: boolean; videoOrigin?: string } = {}): Promise<Chrome> {
  const exe = chromiumPath()
  // 没下：不交给 Playwright 去找它自己的无头壳（那个装不上扩展程序，报的错也看不出缺什么），直接说该跑什么
  if (!exe) throw new Error('没找到 Playwright 的 Chromium（~/Library/Caches/ms-playwright/chromium-*）：先在 apps/notes 里跑 pnpm exec playwright install chromium')
  const profile = mkdtempSync(join(tmpdir(), 'cn-chrome-'))
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: exe,
    headless: true,
    locale: 'zh-CN',
    viewport: { width: 1200, height: 800 },
    colorScheme: o.dark ? 'dark' : 'light',
    // 小窗和网页是两个窗口：被挡住、在后面的那个也照常画（不然 Playwright 点按钮时等不到它停稳）
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--lang=zh-CN', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
  })
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 20_000 }))
  const id = new URL(sw.url()).host
  await sw.evaluate(([p, v]) => (globalThis as unknown as { chrome: { storage: { local: { set(x: object): Promise<void> } } } }).chrome.storage.local.set({ port: p, ...(v ? { videoTestOrigin: v } : {}) }), [port, o.videoOrigin ?? ''] as const)
  return {
    ctx,
    sw,
    id,
    async close() {
      await ctx.close()
      rmRoot(profile)
    },
  }
}

/** 网页那个标签页在扩展程序眼里的编号 */
export const tabIdOf = (c: Chrome, url: string) =>
  c.sw.evaluate(async (u) => (await (globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<{ id: number; url: string }[]> } } }).chrome.tabs.query({})).find((t) => t.url === u)?.id, url)

/**
 * 点工具栏图标出的小窗：popup.html 开在一个单独的弹出窗口里（?tab= 指向网页那个标签页），等它画好。
 * 真点图标在无头 Chromium 里点不到，这样开出来的是同一个页面、同一份代码
 */
export async function openPopup(c: Chrome, page: Page, o: { dark?: boolean } = {}): Promise<Page> {
  // 网页刚载完时标签页的网址可能还没报上来：等它认得出
  let tab: number | undefined
  await expect.poll(async () => (tab = await tabIdOf(c, page.url())), { timeout: 10_000 }).toBeDefined()
  const url = `chrome-extension://${c.id}/popup.html?tab=${tab}`
  // 以前开的小窗（自己关掉的、测试没关的）先关掉，同一时刻只有一个小窗（真点图标也是这样）
  for (const old of c.ctx.pages()) if (old.url().startsWith(`chrome-extension://${c.id}/popup.html`)) await old.close()
  const [pop] = await Promise.all([
    c.ctx.waitForEvent('page', { predicate: (p) => p.url().startsWith(url) }),
    c.sw.evaluate((u) => (globalThis as unknown as { chrome: { windows: { create(o: object): Promise<unknown> } } }).chrome.windows.create({ url: u, type: 'popup', width: 360, height: 640, focused: true }), url),
  ])
  // 弹出窗口在前面（不在前面的窗口里网页不画动画帧，Playwright 点按钮时等不到它停稳）
  await pop.bringToFront()
  await pop.emulateMedia({ colorScheme: o.dark ? 'dark' : 'light' })
  await expect(pop.getByTestId('cx-state')).toBeVisible({ timeout: 15_000 })
  // 小窗的字跟着画布笔记的界面语言（中文）：头一次连上以前开的小窗照 Chrome 的语言，重新载入一次
  if (!/[已未画]/.test((await pop.getByTestId('cx-state').textContent()) ?? '')) {
    await pop.reload()
    await expect(pop.getByTestId('cx-state')).toBeVisible({ timeout: 15_000 })
  }
  return pop
}

/** 网页上选中 #id 那一段（从第一个字到最后一个字） */
export const selectPara = (page: Page, id: string) =>
  page.evaluate((i) => {
    const el = document.getElementById(i)!
    const r = document.createRange()
    r.selectNodeContents(el)
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(r)
  }, id)

export const ARTICLE_TITLE = '注意力机制入门'
export const PARAS = [
  '注意力机制让模型在处理一个词时，去看句子里和它最相关的那几个词，而不是一视同仁地看全部。',
  '查询、键和值是注意力的三样东西：查询和每个键算一个分数，分数经过 softmax 变成权重，再把值按权重加起来。',
  '多头注意力把这件事并排做几遍，每一头学到一种不同的关系，最后拼在一起。',
]

/** 本机假网站：/article 一篇文章（小标题、三段、一张图），/img.png 那张图 */
export async function startSite(): Promise<{ server: Server; base: string; close(): Promise<void> }> {
  const png = solidPng(120, 80, [180, 120, 200])
  const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>${ARTICLE_TITLE} - 编的博客</title>
<meta property="article:published_time" content="2026-11-30T08:00:00Z"></head>
<body style="font:16px/1.7 -apple-system,'PingFang SC',sans-serif;max-width:720px;margin:24px auto;padding:0 16px;color:#222">
<nav><a href="/">首页</a> · <a href="/about">关于</a></nav>
<article><h1>${ARTICLE_TITLE}</h1><p class="byline">作者：李编</p>
<h2>为什么要注意力</h2>
<p id="p1">${PARAS[0]}</p>
<p><img src="/img.png" alt="注意力权重示意"></p>
<h2>查询、键和值</h2>
<p id="p2">${PARAS[1]}</p>
<p id="p3">${PARAS[2]}</p>
<p>${'这一段让正文够长，Readability 才把它当成文章。'.repeat(8)}</p>
</article><footer>© 编的博客</footer></body></html>`
  const server = createServer((req, res) => {
    if (req.url?.startsWith('/img.png')) {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      return res.end(png)
    }
    if (req.url?.startsWith('/article')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(html)
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  return { server, base, close: () => new Promise<void>((r) => server.close(() => r())) }
}
