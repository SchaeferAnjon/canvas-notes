/**
 * Chrome 插件验收台（task-d0gek 第二步）：把用户 Chrome 里那批插件的真包照用户的路径装进来，一个个量，出一张表。
 *
 * 跑法（先 `pnpm -C apps/notes build`，量的是 out/ 里那一版）：
 *   CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures/all CN_EXT_BENCH_OUT=<放结果的文件夹> npx playwright test e2e/ext-bench.spec.ts
 * 没有 CN_EXT_FIXTURES（或文件夹不在）就跳过。真包只在本机，不进仓库。
 *
 * 怎么装：造一个临时的假 Chrome 资料夹（CN_CHROME_ROOT，只有 Local State、空的 Preferences 和 Extensions/<id>/<版本>_0），
 * 插件文件夹用 APFS 克隆（cp -c，不占地方）；软件里点「⋯ › 插件 › 从Chrome导入」（只有一个 Chrome 用户时直接导它），和用户一样。不读用户真的 Chrome 资料。
 * 网络：网页分区的 http、https 全由本机假网页回答（不对外连）；插件后台连外网也拿到假网页，所以要联网的功能（翻译、登录后的）这里量不出来。
 *
 * 每个插件记：导没导进来、加载成没成、后台（service worker / 后台页）起没起来、插件面板那一行写的、
 * 探针（ext-bench/probe-preload.js，只在这里注册）记下它碰了哪些我们没有的 chrome.* 接口、electron-chrome-extensions 里只占位的接口、
 * 小窗 / 设置页 / 侧边栏的页面在隐藏窗口里打不打得开（有没有内容、截图）、内容脚本在右栏网页的本机假网页上跑没跑（看网页里有没有这个插件的隔离环境）、
 * 后台和页面的报错。判定（能用 / 部分能用 / 不能用）和人知道的事（ext-bench/notes.ts）合起来算。
 * 出：bench.json（全部）、表.md、表.html（给人看，带截图）。
 */
import { expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { localizedName, type Manifest, readManifest } from '../src/main/web/chrome-data'
import { launch, rail, webMore } from './app'
import { pickImport } from './fake-chrome-data'
import { type Measured, NEEDS_APP, USER_EXTENSIONS, verdictOf } from './ext-bench/notes'

const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const OUT = process.env.CN_EXT_BENCH_OUT?.replace(/^~(?=\/)/, homedir()) ?? join(tmpdir(), `cn-ext-bench-${Date.now()}`)
const PROBE = join(__dirname, 'ext-bench', 'probe-preload.js')
/** 要在 manifest 里要权限才有的 chrome.xxx（没要就没有，和 Chrome 一样） */
const PERMISSION_APIS = new Set(['alarms', 'bookmarks', 'contentSettings', 'debugger', 'declarativeContent', 'declarativeNetRequest', 'downloads', 'fontSettings', 'gcm', 'history', 'identity', 'idle', 'offscreen', 'pageCapture', 'power', 'privacy', 'proxy', 'search', 'sessions', 'sidePanel', 'tabCapture', 'tabGroups', 'topSites', 'tts', 'userScripts', 'webRequest', 'webNavigation', 'cookies', 'scripting', 'storage', 'contextMenus', 'notifications', 'nativeMessaging'])
/**
 * 连网拿数据失败（验收台不联网）、Chrome 里也一样会有的：「对面没人接」、MV3 插件要后台页、
 * 插件自己的页面用自己写的 CSP（default-src 'none'）挡掉自己加的内联样式（Zotero 的 translateHost，报错来源是它自己的 translateHost.js）、
 * MV3 插件页面挡掉页面里写的 onmouseover 这类内联事件（NotebookLM 的 welcome.html 自己写的，Chrome 一样挡）、
 * AdBlock 第一次起来时远程配置还没下回来就去读（[ipm]: No remote configuration，联网也一样报一次）
 */
const NET_ERR = /fetch|JSON|HTTP|status|<!doctype|NetworkError|net::|Receiving end does not exist|message port closed|Cancelled|remote rules|You do not have a background page|Applying inline style violates|Executing inline event handler violates|\[ipm\]: No remote configuration/i

test.skip(!FIX || !existsSync(FIX), '没有 CN_EXT_FIXTURES 指的插件真包文件夹：验收台跳过')
test.setTimeout(40 * 60_000)

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })

function guest<T = unknown>(page: Page, code: string): Promise<T> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code) as Promise<T>
}
const wcId = (page: Page) => page.evaluate(() => (document.querySelector('.right.web webview.on') as unknown as { getWebContentsId(): number }).getWebContentsId())

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.click()
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
}

interface Fixture {
  id: string
  version: string
  dir: string
  manifest: Manifest
  name: string
}

/** match pattern → 一个具体的网址（拿来在本机假网页上看内容脚本） */
export function urlFor(pattern: string): string | null {
  if (pattern === '<all_urls>') return 'https://example.com/article'
  const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(pattern)
  if (!m) return null
  const host = m[2] === '*' ? 'example.com' : m[2]!.replace(/^\*\./, 'www.')
  if (host.includes('*')) return null
  const path = m[3]!.replace(/\*/g, 'x').replace(/^\/x$/, '/article')
  return `https://${host}${path === '/' ? '/article' : path}`
}

/** 插件的内容脚本该在哪个网址上跑（manifest 里第一条 http(s) 的；都在网页主世界里跑的算看不出） */
function contentTarget(m: Manifest): { url: string; main: boolean } | null {
  const cs = (m.content_scripts as { matches?: string[]; world?: string; js?: string[] }[] | undefined) ?? []
  for (const c of cs) {
    if (!c.js?.length) continue
    for (const p of c.matches ?? []) {
      const u = urlFor(p)
      if (u) return { url: u, main: c.world === 'MAIN' }
    }
  }
  return null
}

const popupOf = (m: Manifest) => ((m.action ?? m.browser_action ?? m.page_action) as { default_popup?: string } | undefined)?.default_popup
const optionsOf = (m: Manifest) => (m.options_ui as { page?: string } | undefined)?.page ?? (m.options_page as string | undefined)
const sidePanelOf = (m: Manifest) => (m.side_panel as { default_path?: string } | undefined)?.default_path

/** 本机假网页：一篇英文文章、一个视频位、几个链接（插件的内容脚本在这上面跑） */
const FAKE_PAGE = (host: string, path: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Field notes from ${host}</title>
<link rel="alternate" type="application/rss+xml" title="Field notes feed" href="/feed.xml"></head>
<body style="font:16px/1.5 -apple-system,sans-serif;max-width:720px;margin:24px auto;padding:0 16px">
<h1>Field notes: walking the black sand beach</h1>
<p id="p1">The black sand beach stretches for almost two kilometres, and the basalt columns at its western end look like a staircase built for giants.</p>
<p id="p2">Waves here arrive in sets of seven. Locals say the seventh is always the largest, so visitors are asked to stay well back from the waterline.</p>
<p id="p3">In winter the light lasts only four hours, which makes every clear afternoon feel like a small festival for the photographers who wait by the cliffs.</p>
<video id="v" width="480" height="270" muted controls src="data:video/mp4;base64,"></video>
<ul><li><a href="/a">Next: the glacier lagoon</a></li><li><a href="/b">Previous: the golden waterfall</a></li></ul>
<pre>${path}</pre></body></html>`

test('Chrome 插件验收台：用户的插件逐个装进来、逐个量', async () => {
  mkdirSync(OUT, { recursive: true })
  const shotsDir = join(OUT, 'img')
  mkdirSync(shotsDir, { recursive: true })

  // ---------- 真包 → 假 Chrome 资料夹
  const fixtures: Fixture[] = []
  for (const d of readdirSync(FIX!).sort()) {
    const m = /^([a-p]{32})-(.+)$/.exec(d)
    if (!m) continue
    const dir = join(FIX!, d)
    const manifest = await readManifest(dir)
    fixtures.push({ id: m[1]!, version: m[2]!, dir, manifest, name: (await localizedName(dir, manifest)) || m[1]! })
  }
  const chrome = mkdtempSync(join(tmpdir(), 'cn-bench-chrome-'))
  mkdirSync(join(chrome, 'Default', 'Extensions'), { recursive: true })
  writeFileSync(join(chrome, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '工作' } }, profiles_order: ['Default'] } }))
  writeFileSync(join(chrome, 'Default', 'Preferences'), '{}')
  for (const f of fixtures) {
    mkdirSync(join(chrome, 'Default', 'Extensions', f.id), { recursive: true })
    execFileSync('cp', ['-cR', f.dir, join(chrome, 'Default', 'Extensions', f.id, `${f.version}_0`)])
  }

  const run = await launch({ 'a.md': '# a\n' }, { CN_CHROME_ROOT: chrome })
  const { page, app } = run
  try {
    // ---------- 主进程里：探针、收控制台、本机假网页
    await app.evaluate(
      ({ app: eapp, session }, [probe, fake]) => {
        const ses = session.fromPartition('persist:web')
        const g = globalThis as unknown as { __bench: { logs: { where: string; url: string; level: string; msg: string }[] } }
        g.__bench = { logs: [] }
        const logs = g.__bench.logs
        // 最后注册：跑在软件和 electron-chrome-extensions 的预加载之后
        ses.registerPreloadScript({ id: 'cn-bench-probe-frame', type: 'frame', filePath: probe! })
        ses.registerPreloadScript({ id: 'cn-bench-probe-sw', type: 'service-worker', filePath: probe! })
        const lv = (l: unknown) => (typeof l === 'number' ? (['verbose', 'info', 'warning', 'error'][l] ?? String(l)) : String(l))
        // 后台的话按它是哪个插件的后台记（electron-chrome-extensions 的预加载打的那些，来源是预加载文件，不是插件的）
        ses.serviceWorkers.on('console-message', (_e: unknown, d: { message: string; level: unknown; sourceUrl: string; versionId: number }) => {
          const scope = ses.serviceWorkers.getWorkerFromVersionID(d.versionId)?.scope ?? ''
          logs.push({ where: `sw ${scope}`, url: d.sourceUrl, level: lv(d.level), msg: d.message })
        })
        eapp.on('web-contents-created', (_e, wc) => {
          wc.on('console-message', (e) => {
            const ev = e as unknown as { message: string; level: unknown; sourceId: string }
            let page = ''
            try {
              page = wc.getURL()
            } catch {
              // 已经关了
            }
            logs.push({ where: `${wc.getType()} ${page}`, url: ev.sourceId, level: lv(ev.level), msg: ev.message })
          })
        })
        const html = (host: string, path: string) => fake!.replaceAll('__HOST__', host).replaceAll('__PATH__', path.replace(/</g, '&lt;'))
        const reply = (req: Request) => {
          const u = new URL(req.url)
          if (u.pathname.endsWith('.xml')) return new Response('<?xml version="1.0"?><rss version="2.0"><channel><title>Field notes</title></channel></rss>', { headers: { 'content-type': 'application/rss+xml' } })
          // 图、脚本、接口这些回空；别的当网页
          if (/\.(js|mjs|css|png|jpe?g|gif|webp|svg|ico|json|woff2?|ttf|map|wasm)$/i.test(u.pathname) || req.headers.get('accept')?.startsWith('application/json')) return new Response('', { status: 404 })
          return new Response(html(u.host, u.pathname), { headers: { 'content-type': 'text/html; charset=utf-8' } })
        }
        ses.protocol.handle('https', reply)
        ses.protocol.handle('http', reply)
      },
      [PROBE, FAKE_PAGE('__HOST__', '__PATH__')] as const,
    )

    // ---------- 和用户一样：右栏开网页，⋯ › 插件 › 从Chrome导入
    await rail(page).getByRole('button', { name: '网页', exact: true }).click()
    await expect(web(page)).toBeVisible()
    await go(page, 'https://example.com/article')
    await webMore(page, '插件')
    const panel = page.getByRole('dialog', { name: '插件' })
    await panel.getByRole('button', { name: '从 Chrome 导入' }).click()
    // 假 Chrome 只有一个用户「工作」：软件直接用它，不弹选用户的菜单；清单里全选
    await pickImport(page)
    await expect(page.locator('.toast-cn')).toContainText('导入了', { timeout: 180_000 })
    const toast = await page.locator('.toast-cn').innerText()
    const list = panel.getByRole('list', { name: '插件列表' })
    await expect(list.getByRole('listitem').first()).toBeVisible()
    // 插件面板的样子（修前修后对比用）
    writeFileSync(join(shotsDir, 'panel.png'), await page.screenshot())
    const panelRows = await list.getByRole('listitem').evaluateAll((els) =>
      els.map((e) => ({ name: e.getAttribute('aria-label') ?? '', verdict: (e.querySelector('[data-testid="verdict"]') as HTMLElement | null)?.innerText ?? '' })),
    )
    const infos = (await page.evaluate(() => (window as unknown as { cnWeb: { extensions(): Promise<unknown> } }).cnWeb.extensions())) as { id: string; runtimeId?: string; name: string; error?: string; enabled: boolean }[]
    await page.keyboard.press('Escape')
    // 后台起来要一会
    await page.waitForTimeout(8000)

    const bg = (await app.evaluate(async ({ session, webContents }, ids) => {
      const ses = session.fromPartition('persist:web')
      const running = Object.values(ses.serviceWorkers.getAllRunning()).map((w) => w.scope)
      const bgPages = webContents.getAllWebContents().filter((w) => w.getType() === 'backgroundPage').map((w) => w.getURL())
      const out: Record<string, { loaded: boolean; sw: boolean; woke: boolean; bgPage: boolean; error?: string }> = {}
      for (const id of ids as string[]) {
        const ext = ses.extensions.getExtension(id)
        const scope = `chrome-extension://${id}/`
        let sw = running.includes(scope)
        let woke = false
        let error: string | undefined
        if (ext && !sw && (ext.manifest as { background?: { service_worker?: string } }).background?.service_worker) {
          try {
            await ses.serviceWorkers.startWorkerForScope(scope)
            sw = woke = true
          } catch (e) {
            error = String((e as Error).message ?? e)
          }
        }
        out[id] = { loaded: !!ext, sw, woke, bgPage: bgPages.some((u) => u.startsWith(scope)), ...(error ? { error } : {}) }
      }
      return out
    }, fixtures.map((f) => f.id))) as Record<string, { loaded: boolean; sw: boolean; woke: boolean; bgPage: boolean; error?: string }>
    await page.waitForTimeout(2000)

    // ---------- 插件页面：小窗、设置页、侧边栏，在隐藏窗口里打开
    const pages: Record<string, Measured['pages']> = {}
    for (const f of fixtures) {
      pages[f.id] = []
      if (!bg[f.id]?.loaded) continue
      const want: [Measured['pages'][number]['kind'], string | undefined, number, number][] = [
        ['popup', popupOf(f.manifest), 400, 600],
        ['options', optionsOf(f.manifest), 1000, 760],
        ['sidePanel', sidePanelOf(f.manifest), 400, 760],
      ]
      for (const [kind, path, w, h] of want) {
        if (!path) continue
        const url = `chrome-extension://${f.id}/${path.replace(/^\//, '')}`
        const r = (await app.evaluate(
          async ({ BrowserWindow, session }, [u, ww, hh]) => {
            const win = new BrowserWindow({ show: false, width: ww as number, height: hh as number, webPreferences: { session: session.fromPartition('persist:web') } })
            try {
              let failed = ''
              win.webContents.once('did-fail-load', (_e, code, desc) => (failed = `${code} ${desc}`))
              await win.loadURL(u as string).catch((e: Error) => (failed ||= e.message))
              await new Promise((r) => setTimeout(r, 3500))
              // 每个框架、每个 shadow DOM 都量：侧边栏常把内容放在一个占满的 iframe（滴答清单）或 shadow DOM（YouTube 字幕）里，只量最外一层会当成空页
              const probe = `(() => { let vis = 0, nodes = 0; const walk = (root) => { for (const e of root.querySelectorAll('*')) { nodes++; const r = e.getBoundingClientRect(); if (r.width > 4 && r.height > 4 && e.tagName !== 'IFRAME' && !e.shadowRoot) vis++; if (e.shadowRoot) walk(e.shadowRoot) } }; if (document.body) walk(document.body); const shadowText = [...document.querySelectorAll('*')].filter((e) => e.shadowRoot).map((e) => e.shadowRoot.textContent).join(' '); const text = ((document.body?.innerText ?? '').trim() || shadowText.replace(/\\s+/g, ' ').trim()).slice(0, 160); return { text, nodes, vis } })()`
              const parts = (await Promise.all(
                win.webContents.mainFrame.framesInSubtree.map((fr) => fr.executeJavaScript(probe).catch(() => ({ text: '', nodes: 0, vis: 0 }))),
              )) as { text: string; nodes: number; vis: number }[]
              const info = { text: parts.map((x) => x.text).filter(Boolean).join(' ').slice(0, 160), nodes: parts.reduce((n, x) => n + x.nodes, 0), vis: parts.reduce((n, x) => n + x.vis, 0) }
              const png = (await win.webContents.capturePage()).toPNG().toString('base64')
              return { failed, ...info, png }
            } finally {
              win.destroy()
            }
          },
          [url, w, h] as const,
        )) as { failed: string; text: string; nodes: number; vis: number; png: string }
        writeFileSync(join(shotsDir, `${f.id}-${kind}.png`), Buffer.from(r.png, 'base64'))
        const ok = !r.failed && r.vis > 2
        pages[f.id]!.push({ kind, ok, ...(ok ? {} : { why: r.failed || `页面是空的（${r.vis} 个看得见的元素）` }) })
      }
    }

    // ---------- 内容脚本：右栏网页开到它该跑的网址，看网页里有没有这个插件的隔离环境
    const content: Record<string, Measured['content']> = {}
    const byUrl = new Map<string, Fixture[]>()
    for (const f of fixtures) {
      const t = contentTarget(f.manifest)
      content[f.id] = t ? { url: t.url, ran: null } : null
      if (t && !t.main && bg[f.id]?.loaded) byUrl.set(t.url, [...(byUrl.get(t.url) ?? []), f])
      if (t?.main) content[f.id] = { url: t.url, ran: null, why: '内容脚本在网页主世界里跑，验收台看不出' }
    }
    for (const [url, fs] of byUrl) {
      let ctx: string[] = []
      let why = ''
      try {
        await go(page, url)
        await page.waitForTimeout(3000)
        // 插件第一次装好时照 Chrome 开自己的欢迎页（runtime.onInstalled），新标签抢到前面：回到要量的那一页再量
        if ((await guest(page, 'location.href')) !== url) {
          await go(page, url)
          await page.waitForTimeout(3000)
        }
        const id = await wcId(page)
        ctx = (await app.evaluate(async ({ webContents }, wid) => {
          const wc = webContents.fromId(wid as number)!
          // 软件自己挂着调试接口（AI 动网页、视频字幕）就借用，和 agent/web.ts 一样；自己挂的用完摘掉
          const dbg = wc.debugger
          const mine = !dbg.isAttached()
          if (mine) dbg.attach('1.3')
          const origins: string[] = []
          const on = (_e: unknown, method: string, params: unknown) => {
            if (method === 'Runtime.executionContextCreated') origins.push((params as { context: { origin: string } }).context.origin)
          }
          dbg.on('message', on)
          try {
            await dbg.sendCommand('Runtime.enable')
            await new Promise((r) => setTimeout(r, 500))
            await dbg.sendCommand('Runtime.disable')
          } finally {
            dbg.off('message', on)
            if (mine) dbg.detach()
          }
          return origins.filter((o) => o.startsWith('chrome-extension://')).map((o) => o.slice('chrome-extension://'.length).replace(/\/$/, ''))
        }, id)) as string[]
      } catch (e) {
        why = String((e as Error).message ?? e).split('\n')[0]!
      }
      for (const f of fs) content[f.id] = { url, ran: why ? null : ctx.includes(f.id), ...(why ? { why } : {}) }
    }
    // 右栏网页的样子（假网页上各插件的内容脚本画出来的东西）
    await go(page, 'https://example.com/article')
    await page.waitForTimeout(2500)
    writeFileSync(join(shotsDir, 'web.png'), await page.screenshot())

    // ---------- 控制台 → 每个插件的报错、缺的接口、占位接口
    const logs = (await app.evaluate(() => (globalThis as unknown as { __bench: { logs: { where: string; url: string; level: string; msg: string }[] } }).__bench.logs)) as {
      where: string
      url: string
      level: string
      msg: string
    }[]
    const rows = []
    for (const f of fixtures) {
      const mine = logs.filter((l) => l.where.includes(`chrome-extension://${f.id}/`) || (!l.where.startsWith('sw') && l.url.startsWith(`chrome-extension://${f.id}/`)))
      // chrome.xxx 记成 xxx；browser.xxx 记成 browser:xxx
      const missingCalls = [...new Set(mine.flatMap((l) => {
        const m = /^\[cn-probe\] missing (chrome|browser)\.(.+)$/.exec(l.msg)
        return m ? [m[1] === 'chrome' ? m[2]! : `browser:${m[2]}`] : []
      }))]
      // 插件 manifest 里没要这个权限：Chrome 里 chrome.xxx 本来也没有，插件只是探一下（篡改猴探 declarativeContent 这类），不算缺
      const declared = new Set([...((f.manifest.permissions as unknown[]) ?? []), ...((f.manifest.optional_permissions as unknown[]) ?? [])].filter((p): p is string => typeof p === 'string'))
      // 只写在 optional_permissions 里的（PrintFriendly 的 webRequest）：用户在插件里点「允许」之前 Chrome 里也没有，验收不点，不算缺
      const required = new Set(((f.manifest.permissions as unknown[]) ?? []).filter((p): p is string => typeof p === 'string'))
      const gated = (x: string) => {
        const p = x.replace(/^browser:/, '').split('.')[0]!
        return PERMISSION_APIS.has(p) && (!declared.has(p) || !required.has(p))
      }
      missingCalls.splice(0, missingCalls.length, ...missingCalls.filter((x) => !gated(x)))
      const noopCalls = [...new Set(mine.flatMap((l) => /^(\w+\.\w+) is not yet implemented\.$/.exec(l.msg)?.slice(1, 2) ?? []))]
      const errs = [...new Set(mine.filter((l) => l.level === 'error' && !l.msg.startsWith('[cn-probe]')).map((l) => l.msg.split('\n')[0]!.slice(0, 220)))]
      // 验收台不联网（假网页回答一切）：连网拿数据的报错、Chrome 里也一样会有的不算插件坏了，单列
      const netty = (e: string) => NET_ERR.test(e)
      const errors = errs.filter((e) => !netty(e)).slice(0, 8)
      const netErrors = errs.filter(netty).slice(0, 8)
      const browserNs = mine.map((l) => /^\[cn-probe\] on; browser=(.*)$/.exec(l.msg)?.[1]).find(Boolean)
      const info = infos.find((x) => x.id === f.id)
      const b = bg[f.id]
      const hasBg = !!(f.manifest.background as object | undefined) || !!(f.manifest.app as { background?: unknown } | undefined)?.background
      const m: Measured = {
        imported: !!info,
        ...(info ? {} : { importNote: f.manifest.app ? '是 Chrome 的老式应用（manifest 里有 app），「从Chrome导入」不列它' : '从 Chrome 导入时没列出它' }),
        loaded: !!b?.loaded,
        ...(info?.error ? { loadError: info.error } : {}),
        background: hasBg ? !!(b?.sw || b?.bgPage) : null,
        missingCalls,
        noopCalls,
        panel: panelRows.find((r) => r.name === info?.name)?.verdict ?? '',
        errors,
        pages: pages[f.id] ?? [],
        content: content[f.id] ?? null,
      }
      // Chrome 老式应用（manifest 里有 app）：不是插件，单独一类，不算进「不能用」
      if (!info && f.manifest.app) {
        rows.push({ id: f.id, name: USER_EXTENSIONS[f.id]?.name ?? f.name, version: f.version, verdict: OLD_APP, reasons: [OLD_APP_WHY], notes: [], measured: m, woke: false, netErrors: [] })
        continue
      }
      const v = verdictOf(USER_EXTENSIONS[f.id], m, installedHosts(USER_EXTENSIONS[f.id]?.native?.hosts ?? []))
      rows.push({ id: f.id, name: USER_EXTENSIONS[f.id]?.name ?? f.name, version: f.version, ...v, measured: m, woke: !!b?.woke, netErrors, ...(browserNs ? { browserNs } : {}) })
    }
    // 用户有、这台 Mac 上没有包的
    for (const [id, n] of Object.entries(USER_EXTENSIONS)) {
      if (fixtures.some((f) => f.id === id)) continue
      rows.push({ id, name: n.name, version: '', netErrors: [] as string[], verdict: '没测', reasons: ['本机没有包，没测（这台 Mac 的 Chrome 里没装；Chrome 应用商店的公开下载地址回 204，拿不到）'], notes: [], measured: null, woke: false })
    }
    rows.sort((a, b) => Object.keys(USER_EXTENSIONS).indexOf(a.id) - Object.keys(USER_EXTENSIONS).indexOf(b.id))

    const build = execFileSync('git', ['-C', join(__dirname, '..'), 'rev-parse', '--short', 'HEAD']).toString().trim()
    const meta = { at: new Date().toISOString(), build, dirty: execFileSync('git', ['-C', join(__dirname, '..'), 'status', '--porcelain', '--', 'src']).toString().trim() !== '', toast, fixtures: FIX }
    writeFileSync(join(OUT, 'bench.json'), JSON.stringify({ meta, rows, logs: keptLogs(logs) }, null, 2))
    writeFileSync(join(OUT, '表.md'), tableMd(meta, rows))
    writeFileSync(join(OUT, '表.html'), tableHtml(meta, rows))
    console.log(`验收台：${counts(rows)} → ${OUT}`)
    expect(rows.length).toBeGreaterThan(0)
  } finally {
    await run.close()
    rmSync(chrome, { recursive: true, force: true })
  }
})

/** bench.json 里留的控制台：插件的报错全留，别的（有的插件一分钟打几百行）留前 4000 行 */
function keptLogs(logs: { where: string; url: string; level: string; msg: string }[]) {
  const ext = logs.filter((l) => l.url.startsWith('chrome-extension://') || l.where.includes('chrome-extension://'))
  const errors = ext.filter((l) => l.level === 'error')
  return [...errors, ...ext.filter((l) => l.level !== 'error').slice(0, 4000)]
}

/**
 * 这台 Mac 上 Chrome 那两个位置（用户资料夹的 NativeMessagingHosts、/Library 的）有哪几个清单：只看文件在不在、指向哪个程序，
 * 不起程序（测试里软件只读 CN_CHROME_ROOT 下的假清单）
 */
function installedHosts(hosts: string[]): string[] {
  const dirs = [join(homedir(), 'Library/Application Support/Google/Chrome/NativeMessagingHosts'), '/Library/Google/Chrome/NativeMessagingHosts']
  return hosts.filter((h) => dirs.some((d) => existsSync(join(d, `${h}.json`))))
}

/** Chrome 老式应用（Chrome Apps）：不做，单独一类 */
const OLD_APP = '不支持的老式应用'
const OLD_APP_WHY =
  '是 Chrome 老式应用（Chrome Apps，manifest 里有 app 一项），不是插件：Google 已经停了 Windows、Mac、Linux 上的 Chrome 应用，Electron 也只加载插件、不加载这种应用，所以不做。这一个（Chrome 网上应用店付款系统）是给商店里收费插件付款用的，商店收费这件事 Google 也已经停了'
type Row = { id: string; name: string; version: string; verdict: string; reasons: string[]; notes: string[]; measured: Measured | null; woke: boolean; netErrors: string[]; browserNs?: string }
type Meta = { at: string; build: string; dirty: boolean; toast: string }

const bgText = (r: Row) => (!r.measured ? '' : r.measured.background === null ? '没有后台' : r.measured.background ? (r.woke ? '起来了（叫醒的）' : '起来了') : '没起来')
const pageText = (r: Row) => (r.measured?.pages ?? []).map((p) => `${p.kind === 'popup' ? '小窗' : p.kind === 'options' ? '设置页' : '侧边栏'}${p.ok ? '✓' : '✗'}`).join(' ')
const csText = (r: Row) => (!r.measured?.content ? '没有' : r.measured.content.ran === null ? `看不出${r.measured.content.why ? `（${r.measured.content.why}）` : ''}` : r.measured.content.ran ? '跑了' : '没跑')

function tableMd(meta: Meta, rows: Row[]): string {
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const head = `# Chrome 插件验收表\n\n构建 ${meta.build}${meta.dirty ? '（有没提交的改动）' : ''}，${meta.at}。导入时的提示：${meta.toast}\n\n`
  const sum = `${counts(rows)}\n\n`
  const lines = ['| 插件 | 版本 | 判定 | 原因 | 说明 | 后台 | 页面 | 内容脚本 | 插件面板写的 | 碰了没有的接口 |', '|---|---|---|---|---|---|---|---|---|---|']
  for (const r of rows)
    lines.push(
      `| ${esc(r.name)} | ${r.version} | ${r.verdict} | ${esc(r.reasons.join('；'))} | ${esc(r.notes.join('；'))} | ${bgText(r)} | ${pageText(r)} | ${csText(r)} | ${esc(r.measured?.panel ?? '')} | ${esc((r.measured?.missingCalls ?? []).join('、'))} |`,
    )
  const errs = rows
    .filter((r) => r.measured?.errors.length || r.netErrors.length)
    .map((r) => `## ${r.name} 的报错\n\n${r.measured!.errors.map((e) => `- ${esc(e)}`).join('\n')}${r.netErrors.length ? `\n\n联网的、Chrome 里也一样的（不算）：\n\n${r.netErrors.map((e) => `- ${esc(e)}`).join('\n')}` : ''}\n`)
  return head + sum + lines.join('\n') + '\n\n' + errs.join('\n')
}

/** 表头那一句：能用 / 部分能用 / 不能用 / 要电脑上的程序（真程序没试）/ 没测，老式应用另算 */
function counts(rows: Row[]): string {
  const n = (v: string) => rows.filter((r) => r.verdict === v).length
  return `能用 ${n('能用')}、部分能用 ${n('部分能用')}、不能用 ${n('不能用')}、${NEEDS_APP} ${n(NEEDS_APP)}（真程序没试）、没测 ${n('没测')}${n(OLD_APP) ? `；${OLD_APP} ${n(OLD_APP)}（不算插件）` : ''}`
}

function tableHtml(meta: Meta, rows: Row[]): string {
  const h = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const tone: Record<string, string> = { 能用: 'ok', 部分能用: 'part', 不能用: 'bad', 没测: 'none', [OLD_APP]: 'none', [NEEDS_APP]: 'app' }
  const tr = rows
    .map((r) => {
      const imgs = (r.measured?.pages ?? []).map((p) => `<a href="img/${r.id}-${p.kind}.png"><img src="img/${r.id}-${p.kind}.png" alt="${h(r.name)} ${p.kind}" loading="lazy"></a>`).join('')
      return `<tr><td><b>${h(r.name)}</b><br><small>${r.version}</small></td><td><span class="v ${tone[r.verdict]}">${r.verdict}</span></td><td>${r.reasons.map((x) => `<div>${h(x)}</div>`).join('')}${r.notes.map((x) => `<div class="n">${h(x)}</div>`).join('')}</td><td>${h(bgText(r))}</td><td>${h(pageText(r))}<div class="shots">${imgs}</div></td><td>${h(csText(r))}</td><td>${h(r.measured?.panel ?? '')}</td><td>${(r.measured?.errors ?? []).map((e) => `<div class="e">${h(e)}</div>`).join('')}</td></tr>`
    })
    .join('\n')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chrome 插件验收表</title>
<style>:root{--bg:#fff;--fg:#1d1d1f;--mut:#6e6e73;--line:#e5e5ea;--ok:#1a7f37;--part:#9a6700;--bad:#cf222e;--app:#0969da}
@media (prefers-color-scheme:dark){:root{--bg:#1c1c1e;--fg:#f2f2f7;--mut:#98989d;--line:#3a3a3c;--ok:#3fb950;--part:#d29922;--bad:#f85149;--app:#58a6ff}}
body{background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,"PingFang SC",sans-serif;margin:16px}
.wrap{overflow-x:auto}table{border-collapse:collapse;min-width:1100px}td,th{border-bottom:1px solid var(--line);padding:8px;vertical-align:top;text-align:left}
th{color:var(--mut);font-weight:500}.v{font-weight:600}.v.ok{color:var(--ok)}.v.part{color:var(--part)}.v.bad{color:var(--bad)}.v.none{color:var(--mut)}.v.app{color:var(--app)}
.n{color:var(--mut)}.e{font:12px ui-monospace,monospace;color:var(--mut);word-break:break-all;max-width:320px}.shots img{height:90px;border:1px solid var(--line);margin:4px 4px 0 0;border-radius:4px}
small{color:var(--mut)}</style></head><body>
<h1>Chrome 插件验收表</h1><p>构建 ${h(meta.build)}${meta.dirty ? '（有没提交的改动）' : ''}，${h(meta.at)}。${counts(rows)}。</p>
<div class="wrap"><table><thead><tr><th>插件</th><th>判定</th><th>原因</th><th>后台</th><th>页面</th><th>内容脚本</th><th>插件面板写的</th><th>报错</th></tr></thead><tbody>
${tr}
</tbody></table></div></body></html>`
}
