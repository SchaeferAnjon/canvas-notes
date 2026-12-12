/**
 * 交付图（task-rl73y 悬停预览：HTML 能预览、指向中间正开着的那篇时中间闪那一段、看不了的文件不再弹空卡）。
 * 只在截图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深湖（不给是天青）。修前图拿开发版跑同一个脚本（CN_E2E_MAIN 指到开发版编好的 main）。
 * 只等时间、不断言新行为：修前那一版也能跑完。每张图要标的框（截图像素，窗口 2 倍）写进 boxes-<tone>.json。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, openAi, openNote, pane, type Running } from './app'
import { LECTURE } from './fixtures/pdf'
import { GD_HTML, SVM_HTML } from './fixtures/peek-html'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
const tone = DARK ? 'dark' : 'light'

const TARGET_MD = ['# 目标', '', ...Array.from({ length: 12 }, (_, i) => `开头第 ${i + 1} 段：先把问题写清楚。`), '', '## 方法', '', '方法这一段：先读再写，读完一节写三句自己的话。', '', ...Array.from({ length: 30 }, (_, i) => `后面第 ${i + 1} 段。`), ''].join('\n')
const FILES: Record<string, string | Uint8Array> = {
  '收件箱/随手.md': '# 随手\n\n问问 AI。\n',
  '可视化/SVM 大白话讲解.html': SVM_HTML,
  '可视化/梯度下降.html': GD_HTML,
  '课程/目标.md': TARGET_MD,
  '课程/线代/第3讲.pdf': LECTURE,
  '附件/讲解.mp4': new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
  '附件/数据.zip': new Uint8Array([80, 75, 5, 6, 0, 0, 0, 0]),
}

function prepare(vault: string) {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
  execFileSync('git', ['-C', vault, 'add', '-A'])
}

async function size(run: Running) {
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
  await expect.poll(() => run.page.evaluate(() => innerHeight)).toBe(887)
}

/** 截一张；marks：要在交付页上标的框（没出来的跳过） */
type Box = { x: number; y: number; width: number; height: number }
async function shot(run: Running, name: string, marks: (Locator | (() => Promise<Box | null>))[] = [], wait = 450) {
  await run.page.waitForTimeout(wait)
  const f = join(DIR!, `boxes-${tone}.json`)
  const all = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}
  all[name] = []
  for (const m of marks) {
    const b = typeof m === 'function' ? await m() : (await m.count()) ? await m.first().boundingBox() : null
    if (b) all[name].push([b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2)))
  }
  writeFileSync(f, JSON.stringify(all))
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}-${tone}.png`), Buffer.from(b64, 'base64'))
}

/** 动图用的一串帧：每 gap 毫秒截一张，存进 frames-<tone>/<name>-NN.png */
async function frames(run: Running, name: string, n: number, gap: number) {
  const dir = join(DIR!, `frames-${tone}`)
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < n; i++) {
    const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    writeFileSync(join(dir, `${name}-${String(i).padStart(2, '0')}.png`), Buffer.from(b64, 'base64'))
    await run.page.waitForTimeout(gap)
  }
}

/** 中间 HTML 里闪着的那一块（页面里的 #cn-nav-mark，换算到窗口坐标）；修前没有 */
const navMark = (frame: Locator) => async (): Promise<Box | null> => {
  const at = await frame.boundingBox()
  const f = await (await frame.elementHandle())!.contentFrame()
  const r = await f!.evaluate(() => {
    const m = document.getElementById('cn-nav-mark')?.getBoundingClientRect()
    return m ? { x: m.x, y: m.y, width: m.width, height: m.height } : null
  })
  return at && r ? { x: at.x + r.x, y: at.y + r.y, width: r.width, height: r.height } : null
}

const peek = (page: Page) => page.locator('.pk[data-depth="0"]')
async function close(page: Page) {
  await page.keyboard.up('Meta')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
}

test('交付图：五种链接 ⌘ 悬停、单点', async () => {
  test.setTimeout(240_000)
  mkdirSync(DIR!, { recursive: true })
  const run = await launch(FILES, { CN_AI_FAKE: '1' }, prepare)
  const { page } = run
  try {
    await size(run)
    await openNote(page, '随手')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const ta = chat.getByRole('textbox', { name: '问 AI' })
    await ta.fill('列出五种链接')
    await ta.press('Enter')
    const msg = chat.getByTestId('ai-msg').last()
    await expect(msg).toContainText('看不了的', { timeout: 15_000 })
    const link = (t: string) => msg.locator('a.cite', { hasText: t })
    const hover = async (t: string) => {
      await link(t).hover()
      await page.keyboard.down('Meta')
    }

    // 看不了的文件
    await hover('讲解视频')
    await shot(run, '6看不了的文件', [link('讲解视频'), peek(page)], 900)
    await close(page)
    // 别的 HTML（#slider）
    await hover('滑块那段')
    await shot(run, '3别的HTML', [link('滑块那段'), peek(page)], 1500)
    await close(page)
    // 别的笔记
    await hover('方法那节')
    await shot(run, '4别的笔记', [link('方法那节'), peek(page)], 900)
    await close(page)
    // PDF
    const pdf = msg.locator('a.cite', { hasText: '第 4 页' })
    await pdf.hover()
    await page.keyboard.down('Meta')
    await shot(run, '5PDF', [pdf, peek(page)], 2500)
    await close(page)

    // 中间开着《SVM 大白话讲解》：⌘ 悬停「第 3 步」、单点「第 3 步」
    await link('上一屏的笔记').click({ modifiers: ['Meta'] })
    await page.keyboard.up('Meta')
    const center = pane(page).getByTestId('html-frame')
    await expect(center).toBeVisible()
    await page.waitForTimeout(1200)
    const cf = (await (await center.elementHandle())!.contentFrame())!
    // 中间先翻到第 3 步那张卡露出来（同用户截图里那样），再 ⌘ 悬停
    await cf.evaluate(() => {
      const b = [...document.querySelectorAll('.badge')].find((x) => x.textContent === '第 3 步')!
      scrollTo(0, b.closest('.card')!.getBoundingClientRect().top + scrollY - 260)
    })
    await page.waitForTimeout(300)
    // 动图：鼠标移到「第 3 步」、按住 ⌘ → 中间那张卡闪一下 → 松开
    await link('第 3 步').hover()
    await frames(run, 'a', 3, 150)
    await page.keyboard.down('Meta')
    await frames(run, 'b', 10, 120)
    await page.keyboard.up('Meta')
    await page.waitForTimeout(1200)
    await page.mouse.move(10, 10)
    await page.waitForTimeout(500)
    await hover('第 3 步')
    await shot(run, '1当前HTML-悬停', [link('第 3 步'), peek(page), navMark(pane(page).getByTestId('html-frame'))], 500)
    await close(page)
    await page.waitForTimeout(2200)
    // 中间回到顶上，再单点：滚到第 3 步那张卡
    await cf.evaluate(() => scrollTo(0, 0))
    // 中间在顶上（第 3 步那张卡不在屏上）时 ⌘ 悬停：要你定的事用
    await hover('第 3 步')
    await shot(run, '9当前HTML-悬停-不在屏上', [link('第 3 步'), peek(page)], 500)
    await close(page)
    await page.waitForTimeout(2200)
    await cf.evaluate(() => scrollTo(0, 0))
    // 动图：中间在顶上，单点「第 3 步」→ 滚过去、闪一下
    await link('第 3 步').hover()
    await frames(run, 'c', 3, 150)
    await link('第 3 步').click()
    await frames(run, 'd', 12, 100)
    await page.waitForTimeout(1500)
    await cf.evaluate(() => scrollTo(0, 0))
    await link('第 3 步').click()
    await shot(run, '2当前HTML-单点', [link('第 3 步'), peek(page), navMark(pane(page).getByTestId('html-frame'))], 700)
    await close(page)

    // 中间开着《目标》：⌘ 悬停「方法那节」
    await link('方法那节').click({ modifiers: ['Meta'] })
    await page.keyboard.up('Meta')
    await page.waitForTimeout(2500)
    await hover('方法那节')
    await shot(run, '7当前笔记-悬停', [link('方法那节'), peek(page), pane(page).locator('.cm-flashbar:not([hidden])')], 500)
    await close(page)

    // 中间开着第3讲.pdf：⌘ 悬停「第 4 页」
    await pdf.click({ modifiers: ['Meta'] })
    await page.keyboard.up('Meta')
    await page.waitForTimeout(3000)
    await pdf.hover()
    await page.keyboard.down('Meta')
    await shot(run, '8当前PDF-悬停', [pdf, peek(page), pane(page).getByTestId('pdf-flash')], 600)
    await close(page)
  } finally {
    await run.close()
  }
})
