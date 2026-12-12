/**
 * 交付对照图（看得到区精简，task-a5oyc）：同一串操作在改前（开发版）、改后两个版本上各跑一遍。
 * 只在截交付图时跑：CN_SHOTS=目录，CN_SHOT_SKIN=sky|petrol（天青 / 深湖，B 浮岛书桌），CN_SHOT_TAG=before|after（文件名前缀）。平时跳过。
 * 读一份长名字的 PDF、问一句（假 AI，记笔记默认开）→ 右栏 AI 顶上那一块；拉到最窄；文档里开记笔记、@ 两篇、右栏开网页、拉到最窄（放不下收「+N」）。
 * 改后多截：悬停小图标出全称、点那一行就地展开、文档里悬停「选中」、点眼睛展开。每张另存右栏 AI 头上那一截（-strip），交付页并排用。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, leftView, openAi, openNote, type Running, seenAct, tabOn, webAboveAi, widenRight } from './app'
import { LECTURE } from './fixtures/pdf'

const DIR = process.env.CN_SHOTS
const SKIN = process.env.CN_SHOT_SKIN ?? 'sky'
const TAG = process.env.CN_SHOT_TAG ?? 'after'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')

const PDF = '论文/情绪识别/Emo-10_Schmidt_2018_WESAD_dataset_ICMI.pdf'
const files = {
  [PDF]: LECTURE,
  '课程/认知心理学/第 3 讲 记忆的三个阶段.md': '# 第 3 讲 记忆的三个阶段\n\n感觉记忆、短时记忆、长时记忆。\n',
  '课程/认知心理学/间隔效应.md': '# 间隔效应\n\n分散学习比集中学习记得久。\n',
  '课程/认知心理学/遗忘曲线.md': '# 遗忘曲线\n\n一天后忘掉三分之二。\n',
  '读书清单.md': '# 读书清单\n\n《记忆》。\n',
  '组会准备.md': '# 组会准备\n\n下周讲间隔效应。\n',
  '周计划.md': '# 周计划\n\n周三交作业。\n',
}
const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: SKIN, frame: 'b' } }))
}
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const isAfter = TAG === 'after'

/** 整窗一张，再截右栏 AI 头上那一截（从 AI 那一格顶上到「看得到」下面 h 高） */
async function shot(run: Running, name: string, aside: () => ReturnType<Page['locator']>, h = 300) {
  await run.page.waitForTimeout(600)
  const win = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${TAG}-${name}-${SKIN}.png`), Buffer.from(win, 'base64'))
  const b = (await aside().boundingBox())!
  const rect = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.min(h, Math.round(b.height)) }
  const part = await run.app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toPNG().toString('base64'), rect)
  writeFileSync(join(DIR!, `${TAG}-${name}-${SKIN}-strip.png`), Buffer.from(part, 'base64'))
  // 这一块有几行高（交付页写数）
  const sees = await run.page.evaluate(() => {
    const hs = [...document.querySelectorAll('[data-testid="reading-sees"], [data-testid="ai-sees"]')].map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h > 0)
    return hs[0] ?? 0
  })
  writeFileSync(join(DIR!, `${TAG}-${name}-${SKIN}.json`), JSON.stringify({ seesHeight: sees, asideWidth: rect.width }))
}

test('改前改后：读 PDF 问一句、拉窄；文档 @ 两篇、开网页、拉窄', async () => {
  test.setTimeout(300_000)
  mkdirSync(DIR!, { recursive: true })
  const server = createServer((_q, res) => res.end('<!doctype html><title>间隔效应 - 维基百科</title><h1>间隔效应</h1>')).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SAY_MS: '20' }, look)
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // 读 PDF：⌘K 打开、开 AI、等全文读完，问一句
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('Emo-10')
    await page.locator('.pal-row', { hasText: 'Emo-10' }).first().click()
    await expect(tabOn(page)).toContainText('Emo-10')
    await openAi(page)
    const sees = reading(page).getByTestId('reading-sees')
    await expect(sees).toContainText('全文', { timeout: 30_000 })
    await expect(sees).not.toContainText('正在读', { timeout: 30_000 })
    const box = reading(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('这一页的表怎么读？')
    await box.press('Enter')
    await expect(reading(page).locator('.am').last()).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(2500)
    await page.mouse.move(700, 880)
    await shot(run, '1-pdf', () => reading(page))
    if (isAfter) {
      // 悬停「全文」那颗：出全称
      await sees.locator('.seen-row [data-seen="read"]').hover()
      await page.waitForTimeout(900)
      await shot(run, '2-pdf-hover', () => reading(page))
      // 点那一句：就地展开整张单子
      await sees.locator('[data-seen="page"]').click()
      await page.mouse.move(700, 880)
      await shot(run, '3-pdf-open', () => reading(page), 360)
      await sees.locator('.seen-chev').click()
    }
    // 拉到最窄
    await widenRight(page, -600)
    await page.mouse.move(700, 880)
    await shot(run, '4-pdf-narrow', () => reading(page))

    // 文档：左栏 ⌘ 点三篇「问AI」、开记笔记、@ 两篇、右栏开网页（AI 在下半格），拉到最窄
    await widenRight(page, 80)
    await openNote(page, '第 3 讲 记忆的三个阶段')
    await leftView(page, '文件')
    const row = (n: string) => page.locator('aside.side').getByRole('tree').getByRole('treeitem').filter({ has: page.locator('.truncate', { hasText: new RegExp(`^${n}$`) }) })
    for (const n of ['读书清单', '组会准备', '周计划']) await row(n).click({ modifiers: ['Meta'] })
    await page.locator('aside.side').getByRole('toolbar', { name: '选中的' }).getByRole('button', { name: '问AI' }).click()
    await page.waitForTimeout(800)
    // AI 还停在 PDF 那段对话（「看得到」⌄ 单子里「切换到《…》的 AI」）：切过来
    const cell = page.locator('aside.aicell:not([hidden])').first()
    if (await cell.getByTestId('ai-follow').count()) await seenAct(cell)
    const ai = chat(page)
    await ai.getByTestId('ai-note-main').click()
    const input = ai.getByRole('textbox', { name: '问 AI' })
    for (const name of ['间隔效应', '遗忘曲线']) {
      await input.pressSequentially(`@${name.slice(0, 2)}`)
      await expect(page.getByTestId('at-menu')).toBeVisible()
      await input.press('Tab')
    }
    await page.getByRole('navigation', { name: '右栏' }).getByRole('button', { name: '网页' }).click()
    const addr = page.getByRole('complementary', { name: '网页' }).getByRole('textbox', { name: '网址' })
    await addr.fill(url)
    await addr.press('Enter')
    await webAboveAi(page)
    await page.mouse.move(700, 880)
    await shot(run, '5-doc', () => chat(page), 260)
    await widenRight(page, -600)
    await page.mouse.move(700, 880)
    await shot(run, '6-doc-narrow', () => chat(page), 260)
    if (isAfter) {
      // 最窄 300 宽时五颗小图标（选中、网页、@、记入、操作）照样一行，名字截到四个字左右；没收成「+N」（要第六颗才收，见 ParaRead 那几张和 e2e/seen-strip.spec.ts）
      const strip = chat(page).getByTestId('ai-sees')
      await expect(strip.getByTestId('seen-more')).toHaveCount(0)
      await strip.locator('.seen-row [data-seen="picked"]').hover()
      await page.waitForTimeout(900)
      await shot(run, '7-doc-hover', () => chat(page), 200)
      await strip.locator('.seen-eye').click()
      await page.mouse.move(700, 880)
      await shot(run, '8-doc-open', () => chat(page), 330)
    }
  } catch (e) {
    const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    writeFileSync(join(DIR!, `${TAG}-失败时-${SKIN}.png`), Buffer.from(b64, 'base64'))
    throw e
  } finally {
    await run.close()
    server.close()
  }
})

test('原型（design/seen-strip/proto.html 方案 2）同宽同主题截一张', async () => {
  test.skip(!isAfter, '只截一次')
  const run = await launch({ 'a.md': '# a\n' }, {}, look)
  try {
    const proto = join(__dirname, '../../../design/seen-strip/proto.html')
    for (const [name, q] of [
      ['pdf', `place=pdf&w=380&long=1&only=b&bare=1&t=rec,reading,-sel,-at,-web&theme=${SKIN}`],
      ['pdf-narrow', `place=pdf&w=300&long=1&only=b&bare=1&t=rec,reading,-sel,-at,-web&theme=${SKIN}`],
      ['doc-narrow', `place=doc&w=300&long=1&only=b&bare=1&t=rec,at,web,-sel,-reading&theme=${SKIN}`],
    ] as const) {
      const b64 = await run.app.evaluate(async ({ BrowserWindow }, [file, query]) => {
        const w = new BrowserWindow({ show: false, width: 760, height: 520, webPreferences: { offscreen: false } })
        await w.loadFile(file, { search: query })
        await new Promise((r) => setTimeout(r, 800))
        const png = (await w.webContents.capturePage()).toPNG().toString('base64')
        w.destroy()
        return png
      }, [proto, q] as const)
      writeFileSync(join(DIR!, `proto-${name}-${SKIN}.png`), Buffer.from(b64, 'base64'))
    }
  } finally {
    await run.close()
  }
})
