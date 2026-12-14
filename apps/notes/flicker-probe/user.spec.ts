/**
 * 「滚网页和 AI 对话时屏闪、卡」（task-b1xpz）照用户 12-14 那天摆：中间一份 PDF，右栏 AI 对话（PDF 那段，长回答带图卡、公式）、
 * 右栏上半一个长网页；AI 答着的时候滚 AI 那一栏、滚网页。量：React #185 / ResizeObserver loop 报了几次、是哪几个观察器（ro-spy.js）、
 * 答着时和空闲时界面进程的 CPU、页面里超过 16.7 / 50 毫秒的帧数。
 * FLK_AX=1 开 Chromium 无障碍树（用户那台开着），FLK_THROTTLE=4 把界面进程 CPU 放慢 4 倍（近似用户那台 M1 Pro 在负载 134 时），
 * FLK_SHOW=1 窗口上屏（showInactive、最上层、不抢焦点，只在录屏那几分钟）。
 * 不在 pnpm test:e2e 里：npx playwright test -c flicker-probe/pw.config.ts user
 */
import { expect, type Page, test } from '@playwright/test'
import { type ChildProcess, spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { launch, openAi, sendButton, widenRight } from '../e2e/app'
import { LECTURE } from '../e2e/fixtures/pdf'
import { FIG_ANSWER, MATH_ANSWER, TEX_ANSWER } from '../e2e/fixtures/svm-answer'

const OUT = process.env.FLK_OUT ?? join(__dirname, 'out-user')
const ROUNDS = Number(process.env.FLK_ROUNDS ?? 3)
const chat = (page: Page) => page.getByRole('complementary', { name: /^(AI 对话|边读边问 AI)$/ })
const log = (what: string, extra: Record<string, unknown> = {}) => appendFileSync(join(OUT, 'actions.jsonl'), JSON.stringify({ t: Date.now(), what, ...extra }) + '\n')

const files = {
  '项目/论文/Emo-14.pdf': LECTURE,
  '项目/论文/Emo-14 笔记.md': '# Emo-14 笔记\n\n读这篇的时候记的。\n',
  '周记.md': '# 周记\n\n这周读完了第 3 讲。\n',
}

/** 长网页：一页很多段字、几张大图（纯色块）、一条贴在顶上的条 */
function longPage(): string {
  const para = (i: number) =>
    `<p>第 ${i} 段。过度捕捞是指捕捞强度超过了鱼类种群的自然补充能力，使得种群数量持续下降。随着食物链上端的大鱼被消耗殆尽，渔业的捕获开始趋向食物网底层物种。</p>`
  const fig = (i: number) => `<div style="height:260px;margin:16px 0;border-radius:8px;background:linear-gradient(${i * 37}deg,#2b6cb0,#38a169,#d69e2e)"></div>`
  const body = Array.from({ length: 160 }, (_, i) => para(i + 1) + (i % 8 === 0 ? fig(i) : '')).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>过度捕捞 - 长网页</title><style>body{font:16px/1.7 -apple-system,sans-serif;margin:0 24px;color:#222}header{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:10px 0;font-weight:600}</style></head><body><header>过度捕捞</header>${body}</body></html>`
}

function script(): string {
  const f = join(OUT, 'fake-script.json')
  const long = [FIG_ANSWER, MATH_ANSWER, TEX_ANSWER].join('\n\n')
  writeFileSync(f, JSON.stringify([{ say: '讲讲', steps: [{ say: long }] }]))
  return f
}

/** 页面里每一帧的间隔（rAF），返回清空前的统计 */
const frameStats = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { cnFrames?: number[] }
    const d = (w.cnFrames ?? []).splice(0)
    const n = d.length
    return { n, over17: d.filter((x) => x > 17.5).length, over50: d.filter((x) => x > 50).length, max: Math.round(Math.max(0, ...d)) }
  })

test('照用户那天摆，答着时滚 AI 和网页', async () => {
  test.setTimeout(20 * 60_000)
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, 'actions.jsonl'), '')
  const server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(longPage()))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/wiki/overfishing`
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script(), CN_FAKE_SAY_MS: process.env.FLK_SAY_MS ?? '12', CN_E2E_LOOPS_OK: '1' }, (vault) => {
    const ud = join(vault, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'mint', frame: 'b', winBg: 'aurora' }, autoUpdate: false, familyFetch: false }))
  })
  const { app, page } = run
  let reader: ChildProcess | null = null
  const loops: string[] = []
  page.on('console', (m) => /Maximum update|#185|ResizeObserver loop|RO-LOOP/.test(m.text()) && loops.push(`${Date.now()} ${m.text().slice(0, 700)}`))
  page.on('pageerror', (e) => /Maximum update|#185|ResizeObserver loop/.test(e.message) && loops.push(`${Date.now()} pageerror ${e.message.slice(0, 200)}`))
  try {
    // 观察器间谍在页面最早装上（重载一次）
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Page.enable')
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(join(__dirname, 'ro-spy.js'), 'utf8') })
    // FLK_RSPY=1：每次提交后谁又排了更新（react-spy.js，开发版 React 才认这个钩子）
    if (process.env.FLK_RSPY === '1') await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(join(__dirname, 'react-spy.js'), 'utf8') })
    if (process.env.FLK_AX === '1') await app.evaluate(({ app }) => app.setAccessibilitySupportEnabled(true))
    // FLK_AXOFF=api：用 Electron 接口关掉无障碍树，外面的软件再开时（accessibility-support-changed）再关一次
    if (process.env.FLK_AXOFF === 'api')
      await app.evaluate(({ app }) => {
        app.setAccessibilitySupportEnabled(false)
        app.on('accessibility-support-changed', (_e, on) => on && app.setAccessibilitySupportEnabled(false))
      })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1512, 945))
    const dock = { v: 1, cols: [{ id: 'center' }, { id: 'c1', w: 560, groups: [{ id: 'g2', views: ['web'], active: 'web', f: 0.45 }, { id: 'g1', views: ['ai'], active: 'ai', f: 0.55 }] }], floats: [], hidden: null }
    await page.evaluate((d) => {
      localStorage.setItem('cn.dock', JSON.stringify(d))
      localStorage.setItem('cn.aiOpen', '1')
    }, dock)
    await page.reload()
    await expect(page.locator('.vault b')).toHaveText('测试库', { timeout: 30_000 })
    log('布局摆好')
    // 中间：PDF
    await page.keyboard.press('Meta+o')
    // FLK_CENTER=pdf：中间开 PDF（右栏是读 PDF 的 AI）；默认中间开那篇笔记（右栏是 AI 对话，用户日志里 #185 出在这一套）
    const pdf = process.env.FLK_CENTER === 'pdf'
    await page.getByRole('textbox', { name: '快速打开文件' }).fill(pdf ? 'Emo-14.pdf' : 'Emo-14 笔记')
    await expect(page.locator('.pal-row.on .nm')).toContainText('Emo-14')
    await page.keyboard.press('Enter')
    if (pdf) await expect(page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 20_000 })
    else await expect(page.locator('.pane:not([hidden]) .cm-content')).toBeVisible({ timeout: 20_000 })
    // 右栏网页
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill(site)
    await page.keyboard.press('Enter')
    await expect(page.locator('.right.web webview.on')).toBeVisible({ timeout: 20_000 })
    await openAi(page)
    await expect(chat(page)).toBeVisible()
    console.log('右栏 AI：', await chat(page).getAttribute('aria-label'), '；无障碍树', (await app.evaluate(({ app }) => app.isAccessibilitySupportEnabled())) ? '开着' : '关着')
    log('场景好了')
    // FLK_CSS：试一段样式（比如给对话那一格加 contain、content-visibility），看每帧开销掉多少
    if (process.env.FLK_CSS) await page.addStyleTag({ content: process.env.FLK_CSS })
    // FLK_AXREAD=<毫秒>：起一个像划词、读菜单那类软件的读界面程序（axreader），每隔这么久把这个窗口的无障碍树走一遍
    if (process.env.FLK_AXREAD) {
      reader = spawn(join(process.env.FLK_TOOLS!, 'axreader'), [String(app.process().pid), '900', process.env.FLK_AXREAD], { stdio: ['ignore', 'pipe', 'pipe'] })
      reader.stdout!.on('data', (d) => log('axreader', { said: String(d).trim() }))
      await page.waitForTimeout(3000)
    }
    if (process.env.FLK_SHOW === '1') {
      await app.evaluate(({ BrowserWindow, screen }) => {
        const w = BrowserWindow.getAllWindows()[0]!
        for (const ev of ['move', 'resize', 'show'] as const) w.removeAllListeners(ev)
        const a = screen.getPrimaryDisplay().workArea
        w.setOpacity(1)
        w.setBounds({ x: a.x, y: a.y, width: Math.min(a.width, 1512), height: Math.min(a.height, 945) })
        w.setAlwaysOnTop(true, 'floating')
        w.showInactive()
      })
      writeFileSync(join(OUT, 'pid'), String(app.process().pid))
      writeFileSync(join(OUT, 'READY'), String(Date.now()))
      await page.waitForTimeout(1500)
      // FLK_SHOW_ONLY=1：只上屏几秒给录屏那头拍一张静图（看窗口后面透出什么、有没有录屏权限），不做别的
      if (process.env.FLK_SHOW_ONLY === '1') {
        await page.waitForTimeout(4000)
        return
      }
    }
    if (process.env.FLK_THROTTLE) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.FLK_THROTTLE) })
    await page.evaluate(() => {
      const w = window as unknown as { cnFrames: number[]; cnLong: number[] }
      w.cnLong = []
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.cnLong.push(e.duration)
      }).observe({ type: 'longtask' })
      w.cnFrames = []
      // 对话那一格变了几回（一回一次重画提交）
      const ww = window as unknown as { cnMo: number }
      ww.cnMo = 0
      const list = [...document.querySelectorAll('aside .msgs')].pop()
      if (list) new MutationObserver(() => ww.cnMo++).observe(list, { childList: true, subtree: true, characterData: true })
      let last = performance.now()
      const f = (now: number) => {
        w.cnFrames.push(now - last)
        last = now
        requestAnimationFrame(f)
      }
      requestAnimationFrame(f)
    })
    const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId())
    // 界面进程从上一次量到这一次用了一个核的百分之几（累计 CPU 秒数 ÷ 墙钟秒数；一个核跑满是 100）
    let lastCpu = { s: 0, t: Date.now() }
    const cpuNow = async () => {
      const s = await app.evaluate(({ app }, p) => app.getAppMetrics().find((m) => m.pid === p)?.cpu.cumulativeCPUUsage ?? 0, pid)
      const t = Date.now()
      const pct = lastCpu.s ? ((s - lastCpu.s) / ((t - lastCpu.t) / 1000)) * 100 : 0
      lastCpu = { s, t }
      return pct
    }
    const wheel = async (sel: 'ai' | 'web', dy: number, n: number) => {
      const box = sel === 'ai' ? (await chat(page).locator('.msgs').first().boundingBox({ timeout: 120_000 }))! : (await page.locator('.right.web webview.on').boundingBox({ timeout: 120_000 }))!
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + box.width / 2, y: box.y + box.height / 2 })
      for (let i = 0; i < n; i++) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x + box.width / 2, y: box.y + box.height / 2, deltaX: 0, deltaY: dy })
        await page.waitForTimeout(16)
      }
    }
    /** 触控板那样的整段滑：手指滑 dy（往下为正）、速度 speed 像素每秒，松手后照惯性再滑一段 */
    const gesture = async (sel: 'ai' | 'web', dy: number, speed: number) => {
      const box = sel === 'ai' ? (await chat(page).locator('.msgs').first().boundingBox({ timeout: 120_000 }))! : (await page.locator('.right.web webview.on').boundingBox({ timeout: 120_000 }))!
      await cdp.send('Input.synthesizeScrollGesture', { x: box.x + box.width / 2, y: box.y + box.height / 2, yDistance: -dy, speed, gestureSourceType: 'touch', preventFling: false })
      await page.waitForTimeout(300)
    }
    /** 网页那个进程自己的帧：开始数 / 停下来报 */
    const webFrames = (start: boolean) =>
      page
        .evaluate(
          ([code]) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> } | null)?.executeJavaScript(code) ?? null,
          [
            start
              ? `(() => { const w = window; w.__g = []; w.__gOn = true; let last = performance.now(); const f = (now) => { if (!w.__gOn) return; w.__g.push(now - last); last = now; requestAnimationFrame(f) }; requestAnimationFrame(f); return 1 })()`
              : `(() => { const w = window; w.__gOn = false; const d = w.__g || []; return { n: d.length, over17: d.filter((x) => x > 17.5).length, over50: d.filter((x) => x > 50).length, max: Math.round(Math.max(0, ...d)) } })()`,
          ] as const,
        )
        .catch(() => null) as Promise<{ n: number; over17: number; over50: number; max: number } | null>
    await cpuNow()
    for (let round = 1; round <= ROUNDS; round++) {
      const box = chat(page).getByRole('textbox', { name: '问 AI' }).first()
      await box.fill(`讲讲第 ${round} 节`)
      await box.press('Enter')
      log(`第 ${round} 问`)
      const t0 = Date.now()
      // FLK_PROF=1：第 1 问答着的时候抓 8 秒 JS 画像（idle.cpuprofile 同格式），看 rAF 里是谁在量尺寸
      if (process.env.FLK_PROF === '1' && round === 1) {
        const len = () => chat(page).getByTestId(/^(ai-msg|reading-msg)$/).last().evaluate((el) => el.textContent?.length ?? 0)
        await page.waitForTimeout(1500)
        const a0 = await len()
        await cdp.send('Profiler.enable')
        await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
        await cdp.send('Profiler.start')
        await page.waitForTimeout(8000)
        const { profile } = await cdp.send('Profiler.stop')
        const a1 = await len()
        writeFileSync(join(OUT, 'stream.cpuprofile'), JSON.stringify(profile))
        // 这 8 秒里主线程忙了多久（画像里不是 idle 的），平摊到这几秒里来的每段字（假 AI 一段 4 个字）
        let busy = 0
        const idle = new Set(profile.nodes.filter((n) => n.callFrame.functionName === '(idle)').map((n) => n.id))
        profile.samples!.forEach((id, i) => !idle.has(id) && (busy += profile.timeDeltas![i] ?? 0))
        const segs = Math.max(1, Math.round((a1 - a0) / 4))
        console.log(`吐字 8 秒画像：主线程忙 ${Math.round(busy / 1000)} 毫秒，来了约 ${segs} 段字，每段 ${(busy / 1000 / segs).toFixed(1)} 毫秒`)
      }
      // 答着的时候：滚 AI 那一栏、滚网页
      // FLK_GESTURE=fast|slow：照触控板整段滑（CDP 合成的整段滚动手势，带惯性），第 1 问滑 AI 对话、第 2 问滑网页；不给照旧用滚轮
      const how = process.env.FLK_GESTURE
      const where = round % 2 === 1 ? 'ai' : 'web'
      if (how) await webFrames(true)
      while (!(await sendButton(chat(page)).first().isVisible()) && Date.now() - t0 < 120_000) {
        if (how) {
          log(`手势 ${how} ${where}`)
          await gesture(where, how === 'fast' ? 1400 : 360, how === 'fast' ? 3000 : 700)
          await gesture(where, how === 'fast' ? -1400 : -360, how === 'fast' ? 3000 : 700)
          continue
        }
        log('滚 AI')
        await wheel('ai', -120, 20)
        await wheel('ai', 120, 20)
        log('滚网页')
        await wheel('web', 120, 25)
        await wheel('web', -120, 10)
      }
      if (how) {
        const wf = await webFrames(false)
        if (wf) console.log(`第 ${round} 问网页里：帧 ${wf.n}，超 17ms ${wf.over17}，超 50ms ${wf.over50}，最长 ${wf.max}ms`)
        console.log(`第 ${round} 问是用手势（${how}）滑 ${where === 'ai' ? 'AI 对话' : '网页'}`)
      }
      const busy = await cpuNow()
      const fr = await frameStats(page)
      const lt = await page.evaluate(() => {
        const w = window as unknown as { cnLong: number[] }
        const d = w.cnLong.splice(0)
        const mo = (window as unknown as { cnMo: number }).cnMo
        ;(window as unknown as { cnMo: number }).cnMo = 0
        return { n: d.length, sum: Math.round(d.reduce((a, b) => a + b, 0)), max: Math.round(Math.max(0, ...d)), mo }
      })
      console.log(`第 ${round} 问长任务（超 50 毫秒）${lt.n} 个，共 ${lt.sum} 毫秒，最长 ${lt.max} 毫秒；对话那一格重画 ${lt.mo} 回`)
      log(`第 ${round} 问答完`, { secs: (Date.now() - t0) / 1000, cpu: busy, frames: fr, loops: loops.length })
      const rs = await page.evaluate(() => {
        const w = window as unknown as { __rspy?: { commits: number; leftover: number; who: Record<string, number> } }
        if (!w.__rspy) return null
        const out = { commits: w.__rspy.commits, leftover: w.__rspy.leftover, who: Object.entries(w.__rspy.who).sort((a, b) => b[1] - a[1]).slice(0, 12) }
        w.__rspy.commits = 0
        w.__rspy.leftover = 0
        w.__rspy.who = {}
        return out
      })
      if (rs) console.log('React 提交', JSON.stringify(rs))
      console.log(`第 ${round} 问：${((Date.now() - t0) / 1000).toFixed(1)} 秒，界面进程 CPU ${busy.toFixed(0)}%，帧 ${fr.n}，超 17ms ${fr.over17}，超 50ms ${fr.over50}，最长 ${fr.max}ms；报错累计 ${loops.length}`)
    }
    // 不答的时候单独滚：三种滚法各 4 秒（FLK_SCROLL=0 不滚）
    //   mos：一秒一百多个小步长、不带阶段的滚轮（Mos 平滑滚动重发的样子）；wheel：普通鼠标滚轮一格一格；gesture：Chromium 合成的整段滚动手势（近似触控板）
    if (process.env.FLK_SCROLL !== '0')
      for (const where of ['ai', 'web'] as const)
        for (const how of ['mos', 'wheel', 'gesture'] as const) {
          const box = where === 'ai' ? (await chat(page).locator('.msgs').first().boundingBox({ timeout: 120_000 }))! : (await page.locator('.right.web webview.on').boundingBox({ timeout: 120_000 }))!
          const x = box.x + box.width / 2
          const y = box.y + box.height / 2
          await frameStats(page)
          await cpuNow()
          log(`滚 ${where} ${how}`)
          const end = Date.now() + 4000
          let dir = -1
          while (Date.now() < end) {
            dir = -dir
            if (how === 'mos') for (let i = 0; i < 60; i++) {
              await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 4 * dir })
              await new Promise((r) => setTimeout(r, 7))
            }
            else if (how === 'wheel') for (let i = 0; i < 8; i++) {
              await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 100 * dir })
              await new Promise((r) => setTimeout(r, 50))
            }
            else await cdp.send('Input.synthesizeScrollGesture', { x, y, yDistance: 600 * dir, speed: 1600, gestureSourceType: 'mouse' })
          }
          const cpu = await cpuNow()
          const f = await frameStats(page)
          log(`滚完 ${where} ${how}`, { cpu, frames: f })
          console.log(`滚 ${where === 'ai' ? 'AI 对话' : '网页'}（${how}）4 秒：界面进程 CPU ${cpu.toFixed(0)}%，帧 ${f.n}，超 17ms ${f.over17}，超 50ms ${f.over50}，最长 ${f.max}ms`)
        }
    // FLK_RO=1：几样会让布局观察器来回的动作（拖右栏宽窄、改窗口大小、问框里打多行字、悬停竖排标签条），看 ResizeObserver loop 出在哪
    if (process.env.FLK_RO === '1') {
      const before = loops.length
      for (const dx of [160, -260, 120, -40, 300, -280]) {
        log(`拖右栏 ${dx}`)
        await widenRight(page, dx).catch((e) => log('拖右栏没做成', { err: String(e).slice(0, 200) }))
        await page.waitForTimeout(400)
      }
      for (const [w, h] of [[1200, 800], [1512, 945], [1000, 700], [1512, 945]]) {
        log(`窗口 ${w}×${h}`)
        await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [w, h])
        await page.waitForTimeout(600)
      }
      const box = chat(page).getByRole('textbox', { name: '问 AI' }).first()
      await box.click()
      log('问框打多行字')
      for (let i = 0; i < 8; i++) await page.keyboard.insertText(`第 ${i} 行，问框会跟着变高。\n`)
      await page.waitForTimeout(500)
      await box.fill('')
      const strip = page.getByTestId('vtabs')
      if (await strip.count()) {
        log('悬停竖排标签条')
        const b = (await strip.first().boundingBox())!
        await page.mouse.move(b.x + 6, b.y + b.height / 2, { steps: 4 })
        await page.waitForTimeout(1200)
        await page.mouse.move(b.x + 400, b.y + b.height / 2, { steps: 4 })
        await page.waitForTimeout(800)
      }
      console.log(`布局动作：ResizeObserver 报错多了 ${loops.length - before} 条`)
    }
    await page.mouse.move(5, 500)
    await cpuNow()
    await page.waitForTimeout(Number(process.env.FLK_IDLE_S ?? 20) * 1000)
    const idle = await cpuNow()
    const fr = await frameStats(page)
    console.log(`空闲 ${process.env.FLK_IDLE_S ?? 20} 秒：界面进程 CPU ${idle.toFixed(1)}%，帧 ${fr.n}`)
    log('空闲', { cpu: idle, frames: fr })
    console.log(`报错 ${loops.length} 条`)
    for (const l of loops.slice(0, 12)) console.log('  ', l)
    writeFileSync(join(OUT, 'loops.txt'), loops.join('\n'))
    console.log('无障碍树', (await app.evaluate(({ app }) => app.isAccessibilitySupportEnabled())) ? '开着' : '关着')
  } finally {
    reader?.kill()
    writeFileSync(join(OUT, 'STOP'), String(Date.now()))
    await run.close()
    server.close()
  }
})
