/**
 * 交付页的图（task-yd3nd「AI 回答里的图右边字被切」）：YD3ND_SHOTS=<目录> 才跑。假 AI 出三张写法不同的图（字出了画布的 SVG、写死宽高的 SVG、
 * 写死像素宽的 HTML）和一张很宽的整页 HTML，深浅两套主题、右栏 380 宽和拉宽各截每张图卡；很宽那张点「在中间打开」截中间；库里那张样例在中间打开截一张。
 * YD3ND_TAG=修前 / 修后 写进文件名（修前拿开发版编好的那份跑：CN_E2E_MAIN=<开发版 out/main/index.js>）。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running, sendButton, widenRight } from './app'
import { FIGS, VAULT_FIG, VAULT_PAGE } from './fixtures/yd3nd-figs'

const SHOTS = process.env.YD3ND_SHOTS
const TAG = process.env.YD3ND_TAG ?? '修后'
test.skip(!SHOTS, '只在做交付页时跑（YD3ND_SHOTS=<目录>）')
test.setTimeout(300_000)

const NOTE = '计划与调研/考核.md'
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function start(tone: 'light' | 'dark'): Promise<Running> {
  const dir = mkdtempSync(join(tmpdir(), 'cn-yd3nd-shots-'))
  const script = join(dir, 'script.json')
  writeFileSync(script, JSON.stringify(Object.values(FIGS).map((f) => ({ say: f.ask, steps: [{ say: f.answer }] }))))
  const run = await launch({ [NOTE]: '# 考核\n\n论文 emo-14。\n', [VAULT_FIG]: VAULT_PAGE }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '0' }, (v) => {
    const ud = join(v, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: tone === 'dark' ? 'pine' : 'mint', frame: 'b' } }))
  })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await openNote(run.page, '考核')
  await openAi(run.page)
  return run
}

async function ask(page: Page, q: string): Promise<Locator> {
  const box = chat(page).getByRole('textbox', { name: '问 AI' }).last()
  const msgs = chat(page).getByTestId('ai-msg')
  const n = await msgs.count()
  await box.fill(q)
  await box.press('Enter')
  await expect(msgs).toHaveCount(n + 1)
  await expect(sendButton(chat(page)).last()).toBeVisible({ timeout: 30_000 })
  return msgs.nth(n).getByTestId('ai-fig')
}

/** 窗口里一块截两倍像素（capturePage） */
async function grab(run: Running, file: string, r: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(700)
  const c = { x: Math.max(0, Math.round(r.x - 8)), y: Math.max(0, Math.round(r.y - 8)), width: Math.round(r.width + 16), height: Math.round(r.height + 16) }
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c)).toPNG().toString('base64'), c)
  writeFileSync(join(SHOTS!, file), Buffer.from(b64, 'base64'))
}

/** 一张图卡（不悬停，鼠标挪到输入框上） */
async function card(run: Running, fig: Locator, file: string) {
  await fig.scrollIntoViewIfNeeded()
  const b = (await chat(run.page).getByRole('textbox', { name: '问 AI' }).last().boundingBox())!
  await run.page.mouse.move(b.x + 10, b.y + 10)
  await grab(run, file, (await fig.boundingBox())!)
}

for (const tone of ['light', 'dark'] as const) {
  const toneName = tone === 'light' ? '浅色' : '深色'
  test(`三种写法的图和很宽的图（${toneName}，${TAG}）`, async () => {
    mkdirSync(SHOTS!, { recursive: true })
    const run = await start(tone)
    const { page } = run
    try {
      const figs: [string, Locator][] = []
      for (const [k, f] of Object.entries(FIGS)) figs.push([k, await ask(page, f.ask)])
      const names: Record<string, string> = { flow: '字出了画布的SVG', fixedSvg: '写死宽高的SVG', fixedHtml: '写死像素宽的HTML', wide: '很宽的整页HTML' }
      for (const [k, fig] of figs) await card(run, fig, `${TAG}-${names[k]}-窄右栏-${toneName}.png`)
      if (tone === 'light' && TAG === '修后') {
        // 很宽那张在 380 宽的右栏里缩到字太小：出「在中间打开」，点了在中间打开，截中间那一栏，再回到那篇笔记
        const wide = figs.find(([k]) => k === 'wide')![1]
        await wide.getByRole('button', { name: '在中间打开' }).click()
        await expect(page.getByTestId('html-frame')).toBeVisible()
        await grab(run, '修后-很宽的图在中间打开-浅色.png', (await page.getByTestId('html-frame').boundingBox())!)
        await page.locator('[role="tab"][data-path="计划与调研/考核.md"]').click()
      }
      await widenRight(page, 360)
      await page.waitForTimeout(600)
      for (const [k, fig] of figs) await card(run, fig, `${TAG}-${names[k]}-宽右栏-${toneName}.png`)
      if (tone === 'light') {
        // 库里那张样例在中间打开
        await page.keyboard.press('Meta+o')
        await page.getByRole('textbox', { name: '快速打开文件' }).fill('实验四步全流程')
        await page.keyboard.press('Enter')
        await expect(page.getByTestId('html-frame')).toBeVisible()
        await grab(run, `${TAG}-库里样例在中间打开-浅色.png`, (await page.getByTestId('html-frame').boundingBox())!)
      }
    } finally {
      await run.close()
    }
  })
}
