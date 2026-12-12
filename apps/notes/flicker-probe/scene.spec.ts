/**
 * 「软件偶尔闪一下」（task-47ku6）在测试机上照用户的布局摆好、一直动，给逐帧录屏（flkrec）录：
 * 中间一篇带公式的笔记、AI 一栏答题（假引擎照 FLK_SCRIPT 慢慢吐长回答、记笔记写进中间那篇、一问一次提交）、旁支、全能模式开着，
 * 右边一栏网页放本机假视频（循环播），竖排标签条。中间穿插：悬停竖排标签条、点进网页又点回来、⌘ 悬停链接预览、开关菜单、插件小窗、
 * 自动提交（每分钟）。每做一件记一行进 actions.jsonl（墙钟毫秒），和录屏的候选帧、main.log 的 [flicker] 对时间。
 * 窗口要真上屏（FLK_SHOW=1 时不设 CN_E2E），只在测试机上这样跑；本机跑会无头（CN_E2E=1）。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch } from '../e2e/app'
import { FAKE_VIDEO_ID, startFakeVideoSite } from '../e2e/fixtures/fake-video'

const OUT = process.env.FLK_OUT ?? join(__dirname, 'out')
const MINUTES = Number(process.env.FLK_MINUTES ?? 12)
const LOOK = JSON.parse(process.env.FLK_LOOK ?? '{"skin":"lilac","frame":"b","winBg":"wall","wallMix":"mid","wallMove":true,"wallSpeed":"slow"}')

const NOTE = '【数之道】支持向量机SVM是什么.md'
const LINKED = '点积的几何意义.md'
const formulaPara = (i: number) =>
  `${i}. 在正超平面上取一点 $\\vec{x}_m$，在负超平面上取一点 $\\vec{x}_n$，两式相减：$w_1(x_{1m}-x_{1n}) + w_2(x_{2m}-x_{2n}) = 2$。\n\n$$\\|\\vec{x}_m - \\vec{x}_n\\| \\cos\\theta \\cdot \\|\\vec{w}\\| = 2$$\n\n这里的 $\\vec{x}_m$、$\\vec{x}_n$ 在两条线上随便取，参见 [[点积的几何意义]]。\n`
const files = {
  [NOTE]: `# 【数之道】支持向量机SVM是什么\n\n${Array.from({ length: 8 }, (_, i) => formulaPara(i + 1)).join('\n')}`,
  [LINKED]: '# 点积的几何意义\n\n$\\vec a \\cdot \\vec b = \\|\\vec a\\|\\|\\vec b\\|\\cos\\theta$，是 a 在 b 上的投影长度乘以 b 的长度。\n',
}

/** 假引擎的长回答：一段一段说、中间歇一下（同真 AI 想一会儿再写），一问大概 25 秒 */
function script(): string {
  const body = (k: number) =>
    `### ${k}. 把点积拆成“长度×长度×夹角”\n\n点积的几何意义是 $\\vec a\\cdot\\vec b = \\|\\vec a\\|\\|\\vec b\\|\\cos\\theta$，所以\n\n$$\\|\\vec{x}_m - \\vec{x}_n\\| \\cos\\theta \\cdot \\|\\vec{w}\\| = 2$$\n\n关键在 $\\|\\vec x_m-\\vec x_n\\|\\cos\\theta$ 这一项：它是红箭头在 $\\vec w$ 方向上的投影长度。$\\vec w$ 垂直于两条虚线，所以这个投影就是两条虚线之间的垂直距离，也就是间隔 $L$。\n\n- 用 $\\frac12\\|\\vec w\\|^2$ 不用 $\\|\\vec w\\|$，是因为平方以后是光滑的二次函数，求导更方便。\n- 约束条件的意思是：每个点都必须落在自己那一侧的虚线之外。\n\n$$\\min_{\\vec w,b} \\frac12\\|\\vec w\\|^2 \\quad s.t.\\quad y_i(\\vec w\\cdot\\vec x_i+b)\\ge 1$$\n\n`
  const steps = [{ say: body(1) }, { wait: 1500 }, { say: body(2) }, { wait: 1200 }, { say: body(3) }, { say: '一句话总结：两个方程一减就消掉了 $b$，再用“$\\vec w$ 是法向量”把点积变成垂直距离，最大化间隔就变成了最小化 $\\|\\vec w\\|$。' }]
  const f = join(OUT, 'fake-script.json')
  writeFileSync(f, JSON.stringify([{ say: 'SVM', steps }]))
  return f
}

const log = (what: string, extra: Record<string, unknown> = {}) => appendFileSync(join(OUT, 'actions.jsonl'), JSON.stringify({ t: Date.now(), what, ...extra }) + '\n')

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const guest = (page: Page, code: string): Promise<unknown> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

let shotPage: Page | null = null
let shotN = 0
async function step(what: string, f: () => Promise<unknown>) {
  log(what)
  if (process.env.FLK_SHOTS && shotPage) await shotPage.screenshot({ path: join(OUT, `s${String(++shotN).padStart(3, '0')}-${what.replace(/[\s/：]/g, '')}.png`) }).catch(() => {})
  try {
    await f()
  } catch (e) {
    log(`${what}：没做成`, { err: String(e).slice(0, 300) })
  }
}

/** 自测：故意让整个窗口白 0.1 秒（录屏那头要认出来；认出来的比例就是录屏能抓到 0.1 秒一闪的比例） */
const selfFlash = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((r) => {
        const d = document.createElement('div')
        d.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:2147483647'
        document.body.appendChild(d)
        setTimeout(() => (d.remove(), r()), 100)
      }),
  )

async function center(l: Locator) {
  const b = (await l.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

test('照用户布局一直动，给逐帧录屏录', async () => {
  test.setTimeout((MINUTES + 6) * 60_000)
  mkdirSync(OUT, { recursive: true })
  const { server, base } = await startFakeVideoSite()
  const show = process.env.FLK_SHOW === '1'
  const run = await launch(
    files,
    {
      CN_AI_FAKE: '1',
      CN_FAKE_SCRIPT: script(),
      CN_FAKE_SAY_MS: '40',
      CN_VIDEO_TEST_ORIGIN: base,
      CN_LOG_DIR: OUT,
      ...(show ? { CN_E2E: '' } : {}),
    },
    (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, ...LOOK }, autoCommitMinutes: 1, autoUpdate: false, familyFetch: false }))
    },
  )
  const { page, app } = run
  shotPage = page
  try {
    writeFileSync(join(OUT, 'pid'), String(app.process().pid))
    log('启动好了', { pid: app.process().pid, look: LOOK })
    // 用户那台：全屏宽的窗口，左中笔记、中间 AI 一栏、右边网页一栏
    await app.evaluate(({ BrowserWindow, screen }) => {
      const a = screen.getPrimaryDisplay().workArea
      BrowserWindow.getAllWindows()[0]!.setBounds({ x: a.x, y: a.y, width: Math.min(a.width, 2048), height: Math.min(a.height, 1130) })
    })
    const dock = { v: 1, cols: [{ id: 'center' }, { id: 'c1', w: 900, groups: [{ id: 'g1', views: ['ai'], active: 'ai', f: 1 }] }, { id: 'c2', w: 480, groups: [{ id: 'g2', views: ['web'], active: 'web', f: 1 }] }], floats: [], hidden: null }
    await page.evaluate((d) => {
      localStorage.setItem('cn.dock', JSON.stringify(d))
      localStorage.setItem('cn.aiOpen', '1')
    }, dock)
    await page.reload()
    await expect(page.locator('.vault b')).toHaveText('测试库', { timeout: 30_000 })
    log('布局摆好')
    // 中间那篇
    await page.locator('.nav .si').filter({ hasText: '支持向量机' }).first().click()
    await expect(page.locator('.pane:not([hidden]) .cm-content')).toBeVisible()
    // 网页：假视频，循环播
    await step('网页打开视频', async () => {
      await page.keyboard.press('Meta+k')
      await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill(`${base}/watch?v=${FAKE_VIDEO_ID}`)
      await page.keyboard.press('Enter')
      await expect(web(page).locator('webview.on')).toBeVisible({ timeout: 15_000 })
      await page.waitForTimeout(2500)
      await guest(page, `(() => { const v = document.querySelector('video'); v.loop = true; v.muted = true; return v.play().then(() => 'play') })()`)
    })
    // 记笔记、旁支、全能模式都开着（全能默认开）
    await step('记笔记和旁支开关', async () => {
      const main = chat(page).getByTestId('ai-note-main')
      if ((await main.getAttribute('aria-checked')) !== 'true') await main.click()
      const tip = chat(page).getByTestId('ai-note-tip').getByRole('button').first()
      if (await tip.count()) await tip.click()
      const side = chat(page).getByTestId('ai-note-side')
      if ((await side.getAttribute('aria-checked')) !== 'true') await side.click()
    })
    // 页面里一直记：一帧画太久（>100 毫秒）的时刻（对时间用）
    await page.evaluate(() => {
      const w = window as unknown as { cnJank: { t: number; ms: number }[] }
      w.cnJank = []
      let last = performance.now()
      const f = (now: number) => {
        if (now - last > 100) w.cnJank.push({ t: Date.now(), ms: Math.round(now - last) })
        last = now
        requestAnimationFrame(f)
      }
      requestAnimationFrame(f)
    })
    log('开始录')
    writeFileSync(join(OUT, 'READY'), String(Date.now()))
    const end = Date.now() + MINUTES * 60_000
    let round = 0
    while (Date.now() < end) {
      round++
      // 1 问一句（长回答、记进中间那篇、一问一次提交）
      await step(`第 ${round} 轮：问 AI`, async () => {
        const box = chat(page).getByRole('textbox', { name: '问 AI' }).first()
        await box.click()
        await box.fill(`第 ${round} 问：SVM 这一步我不太懂，能不能用大白话讲清楚？`)
        await box.press('Enter')
      })
      await page.waitForTimeout(3000)
      // 2 答着的时候：悬停竖排标签条（弹出来盖在网页上）、再移开
      await step('悬停竖排标签条', async () => {
        const strip = web(page).getByTestId('vtabs')
        const c = await center(strip)
        const b = (await strip.boundingBox())!
        await page.mouse.move(b.x + Math.min(12, b.width / 2), c.y, { steps: 6 })
        await page.waitForTimeout(1200)
        await page.mouse.move(b.x + b.width + 200, c.y, { steps: 6 })
        await page.waitForTimeout(800)
      })
      // 2b 答着的时候在 AI 输入框里打字、滚 AI 那一栏
      await step('答着时打字、滚 AI 栏', async () => {
        const box = chat(page).getByRole('textbox', { name: '问 AI' }).first()
        await box.click()
        await page.keyboard.type('这一步还是不太懂', { delay: 60 })
        await box.fill('')
        const c = await center(chat(page))
        await page.mouse.move(c.x, c.y)
        for (let i = 0; i < 4; i++) {
          await page.mouse.wheel(0, i < 2 ? -500 : 500)
          await page.waitForTimeout(200)
        }
      })
      // 2c 切到别的软件再切回来（窗口变成不在前面：主题渐变停住、红绿灯变灰）
      if (process.env.FLK_SHOW === '1')
        await step('切到访达再切回来', async () => {
          execFileSync('open', ['-a', 'Finder'])
          await page.waitForTimeout(1500)
          await app.evaluate(({ app }) => app.focus({ steal: true }))
          await page.waitForTimeout(1000)
        })
      // 3 点进网页（焦点到网页里：主窗口 blur）、再点回 AI 输入框
      await step('点进网页再点回来', async () => {
        const v = web(page).locator('webview.on')
        const b = (await v.boundingBox())!
        await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.7)
        await page.waitForTimeout(1500)
        await chat(page).getByRole('textbox', { name: '问 AI' }).first().click()
      })
      // 4 ⌘ 悬停中间那篇里的链接：弹出那一篇
      await step('⌘ 悬停链接预览', async () => {
        await page.evaluate(() => document.querySelectorAll('main.center .cm-scroller').forEach((el) => (el.scrollTop = 0)))
        await page.waitForTimeout(300)
        const link = page.locator('main.center .cm-content').getByText('点积的几何意义').first()
        const c = await center(link)
        await page.keyboard.down('Meta')
        await page.mouse.move(c.x, c.y, { steps: 5 })
        await page.waitForTimeout(1500)
        await page.keyboard.up('Meta')
        await page.mouse.move(c.x + 300, c.y + 200, { steps: 5 })
        await page.waitForTimeout(800)
      })
      // 5 网页栏的 ⋯ 菜单开了又关
      await step('网页栏菜单开关', async () => {
        const more = web(page).getByRole('button', { name: '更多' }).first()
        await more.click()
        await page.waitForTimeout(1000)
        await page.keyboard.press('Escape')
      })
      // 6 插件小窗（拼图）开了又关
      await step('插件小窗开关', async () => {
        const btn = web(page).locator('.wactions button').first()
        await btn.click()
        await page.waitForTimeout(1500)
        await page.keyboard.press('Escape')
      })
      // 7 等这一问答完（最多 60 秒）
      await step('等答完', async () => {
        await expect(chat(page).getByRole('button', { name: '发送' }).first()).toBeVisible({ timeout: 60_000 })
      })
      // 8 旁支：在最新回答里选一句问
      if (round % 2 === 0)
        await step('开旁支问一句', async () => {
          const ans = chat(page).getByTestId('ai-msg').last().locator('.txt')
          const p = ans.locator('p').filter({ hasText: '关键在' }).first()
          await p.scrollIntoViewIfNeeded()
          const b = (await p.boundingBox())!
          await page.mouse.move(b.x + 4, b.y + 8)
          await page.mouse.down()
          await page.mouse.move(b.x + Math.min(240, b.width - 4), b.y + 8, { steps: 8 })
          await page.mouse.up()
          await page.getByRole('toolbar', { name: '选中内容' }).getByRole('button', { name: '询问 AI' }).click()
          await page.keyboard.insertText('这里我不太懂，能再详细解释一下吗')
          await page.keyboard.press('Enter')
          await page.waitForTimeout(6000)
          await page.keyboard.press('Escape')
        })
      // 9 中间那篇滚一滚（记笔记写进来以后）
      await step('中间那篇滚动', async () => {
        const c = await center(page.locator('main.center'))
        await page.mouse.move(c.x, c.y)
        for (let i = 0; i < 6; i++) {
          await page.mouse.wheel(0, i < 3 ? 400 : -400)
          await page.waitForTimeout(250)
        }
      })
      await step('自测：故意整窗白 0.1 秒', () => selfFlash(page))
      await page.waitForTimeout(1500)
      // 内存紧（用户那台交换区满了）：叫 Chromium 所有进程照「内存告急」收拾一次（丢缓存、丢合成层的图块），看窗口闪不闪
      if (process.env.FLK_PRESSURE !== '0' && round % 2 === 1)
        await step('模拟内存告急', async () => {
          const cdp = await page.context().newCDPSession(page)
          await cdp.send('Memory.simulatePressureNotification', { level: 'critical' })
          await page.waitForTimeout(3000)
          await cdp.detach()
        })
      const gpu = await app.evaluate(({ app }) => app.getAppMetrics().filter((m) => m.type === 'GPU').map((m) => ({ ws: Math.round(m.memory.workingSetSize / 1024), priv: Math.round((m.memory.privateBytes ?? 0) / 1024) })))
      log('GPU 进程内存（MB）', { gpu })
      const jank = await page.evaluate(() => (window as unknown as { cnJank: unknown[] }).cnJank.splice(0))
      if (jank.length) log('卡帧', { jank })
      await page.waitForTimeout(2000)
    }
    log('录完')
  } finally {
    writeFileSync(join(OUT, 'STOP'), String(Date.now()))
    await run.close({ keep: true }).catch((e) => log('关软件出错', { err: String(e) }))
    server.close()
  }
})
