/**
 * 「吃资源低 / 中 / 高」的估法（shared/ext-weight.ts）拿真包核一遍（task-hvl0d）：每个插件单独装进一个新开的软件，
 * 照用户的路子开几个网页（文章、带 4 个 iframe 的网页、另一个网站），量整个软件（所有进程）的 CPU 和内存，减去不装插件时量的。
 * 这是粗量：同一台 Mac 上别的东西也在跑，数字只拿来看估的高、中、低排得对不对，不当真实占用（真实占用是 ext:usage）。
 *
 * 跑法（先 `pnpm -C apps/notes build`）：
 *   CN_EXT_FIXTURES=~/.dispatch/run/cn-dispatcher/ext-fixtures/all CN_EXT_WEIGHT_OUT=<放结果的文件夹> npx playwright test e2e/ext-weight-bench.spec.ts
 * 没有 CN_EXT_FIXTURES 或 CN_EXT_WEIGHT_OUT 就跳过。插件文件用 APFS 克隆（cp -c）直接放进设置目录（和导入后一样的样子），不读用户的 Chrome 资料；
 * 网页全由本机假网页回答（不对外连）。
 */
import { expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { localizedName, readManifest } from '../src/main/web/chrome-data'
import { cpuBetween, cpuStamps } from '../src/main/cpu-usage'
import { weightOfDir } from '../src/main/web/ext-weight-files'
import { launch, rail } from './app'

const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const OUT = process.env.CN_EXT_WEIGHT_OUT?.replace(/^~(?=\/)/, homedir())

test.skip(!FIX || !existsSync(FIX) || !OUT, '没有 CN_EXT_FIXTURES / CN_EXT_WEIGHT_OUT：粗量跳过')
test.setTimeout(60 * 60_000)

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = (page: Page, code: string) =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

const ARTICLE = (host: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Notes from ${host}</title></head>
<body style="font:16px/1.5 -apple-system,sans-serif;max-width:720px;margin:24px auto;padding:0 16px">
<h1>Field notes: walking the black sand beach</h1>
${Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i + 1}. The black sand beach stretches for almost two kilometres, and the basalt columns at its western end look like a staircase built for giants. Waves here arrive in sets of seven.</p>`).join('\n')}
<ul><li><a href="/a">Next</a></li><li><a href="/b">Previous</a></li></ul></body></html>`
const FRAMES = `<!doctype html><meta charset="utf-8"><title>Frames</title><body style="margin:0">
${['ads.example.net', 'video.example.org', 'comments.example.com', 'share.example.io'].map((h) => `<iframe src="https://${h}/embed" style="width:45%;height:200px;border:0"></iframe>`).join('')}</body>`

const URLS = ['https://example.com/article', 'https://news.example.org/story', 'https://blog.example.net/frames', 'https://example.com/b']

interface Row {
  id: string
  name: string
  weight: string
  why: string[]
  /** 开网页那一段，所有进程 CPU 加起来的平均（占一个核的百分比，同 Chrome 任务管理器） */
  browseCpu: number
  /** 停在网页上 10 秒的平均 */
  idleCpu: number
  /** 最后所有进程的内存（MB） */
  memMB: number
}

async function measure(id: string | null): Promise<Omit<Row, 'id' | 'name' | 'weight' | 'why'>> {
  const run = await launch({ 'a.md': '# a\n' }, {}, (vault) => {
    if (!id) return
    const dir = join(dirname(vault), 'user-data', 'web', 'extensions')
    mkdirSync(dir, { recursive: true })
    const src = readdirSync(FIX!).find((d) => d.startsWith(id + '-'))!
    execFileSync('cp', ['-cR', join(FIX!, src), join(dir, id)])
    writeFileSync(join(dir, '..', 'extensions.json'), JSON.stringify([{ id, name: id, version: src.slice(33), enabled: true }]))
  })
  const { page, app } = run
  try {
    await app.evaluate(
      ({ session }, [article, frames]) => {
        const ses = session.fromPartition('persist:web')
        const reply = (req: Request) => {
          const u = new URL(req.url)
          if (/\.(js|mjs|css|png|jpe?g|gif|webp|svg|ico|json|woff2?|ttf|map|wasm|xml)$/i.test(u.pathname)) return new Response('', { status: 404 })
          const body = u.pathname === '/frames' ? frames! : u.pathname === '/embed' ? `<!doctype html><body><p>embed ${u.host}</p></body>` : article!.replaceAll('__HOST__', u.host)
          return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
        }
        ses.protocol.handle('https', reply)
        ses.protocol.handle('http', reply)
      },
      [ARTICLE('__HOST__'), FRAMES] as const,
    )
    // 插件后台起来
    await page.waitForTimeout(5000)
    // 所有进程这一刻累计用了几秒 CPU、占多少内存；两刻之间占一个核的百分比用 main/cpu-usage.ts（和插件面板那一列同一种算法）
    const sample = async () => {
      const ms = await app.evaluate(({ app: a }) =>
        a.getAppMetrics().map((m) => ({ pid: m.pid, creationTime: m.creationTime, memKB: m.memory.workingSetSize, cpu: { cumulativeCPUUsage: m.cpu.cumulativeCPUUsage, percentCPUUsage: m.cpu.percentCPUUsage } })),
      )
      return { ms, at: Date.now(), mem: ms.reduce((s, p) => s + p.memKB, 0) }
    }
    const pct = (a: Awaited<ReturnType<typeof sample>>, b: Awaited<ReturnType<typeof sample>>) =>
      Math.round([...cpuBetween(cpuStamps(a.ms), a.at, b.ms, b.at).values()].reduce((x, y) => x + y, 0) * 10) / 10
    // 插件装好后自己开了欢迎页（网页栏已经开着）时不再点：再点一下是收起；正好在点的时候插件开了网页、右栏被收起来的，再开一次
    for (let i = 0; i < 4 && !(await web(page).isVisible()); i++) {
      const btn = rail(page).getByRole('button', { name: '网页', exact: true })
      if (await btn.isVisible()) await btn.click()
      else await page.getByRole('banner').getByRole('button', { name: '显示右栏' }).click()
      await page.waitForTimeout(1500)
    }
    await expect(web(page)).toBeVisible()
    const s0 = await sample()
    for (const u of URLS) {
      const addr = web(page).getByRole('textbox', { name: '网址' })
      await addr.fill(u)
      await addr.press('Enter')
      await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 20_000 }).toBe(`complete|${u}`)
      await page.waitForTimeout(2500)
    }
    const s1 = await sample()
    await page.waitForTimeout(10_000)
    const end = await sample()
    return { browseCpu: pct(s0, s1), idleCpu: pct(s1, end), memMB: Math.round(end.mem / 1024) }
  } finally {
    await run.close()
  }
}

test('「吃资源」估法拿真包粗量核一遍', async () => {
  mkdirSync(OUT!, { recursive: true })
  const rows: Row[] = []
  const base1 = await measure(null)
  for (const d of readdirSync(FIX!).sort()) {
    const m = /^([a-p]{32})-/.exec(d)
    if (!m) continue
    const dir = join(FIX!, d)
    const manifest = await readManifest(dir)
    if (manifest.theme || manifest.app) continue
    const w = await weightOfDir(dir, manifest)
    rows.push({ id: m[1]!, name: (await localizedName(dir, manifest, 'zh')) || m[1]!, ...w, ...(await measure(m[1]!)) })
    writeFileSync(join(OUT!, 'weight-bench.json'), JSON.stringify({ base: [base1], rows }, null, 1))
  }
  const base2 = await measure(null)
  const base = { browseCpu: (base1.browseCpu + base2.browseCpu) / 2, idleCpu: (base1.idleCpu + base2.idleCpu) / 2, memMB: (base1.memMB + base2.memMB) / 2 }
  writeFileSync(join(OUT!, 'weight-bench.json'), JSON.stringify({ base: [base1, base2], rows }, null, 1))
  const lines = [
    `| 插件 | 估的 | 理由 | 开网页时 CPU（比不装多） | 停着 CPU（比不装多） | 内存 MB（比不装多） |`,
    `|---|---|---|---|---|---|`,
    ...rows.map((r) => `| ${r.name} | ${r.weight} | ${r.why.join('；') || '—'} | ${(r.browseCpu - base.browseCpu).toFixed(1)} | ${(r.idleCpu - base.idleCpu).toFixed(1)} | ${Math.round(r.memMB - base.memMB)} |`),
    '',
    `不装插件：开网页时 CPU ${base.browseCpu.toFixed(1)}%，停着 ${base.idleCpu.toFixed(1)}%，内存 ${Math.round(base.memMB)} MB`,
  ]
  writeFileSync(join(OUT!, '对照.md'), lines.join('\n'))
  console.log(lines.join('\n'))
})
