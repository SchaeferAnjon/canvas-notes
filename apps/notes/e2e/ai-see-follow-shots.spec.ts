/**
 * 交付图（AI「看得到」跟着眼前文档、去掉「这是在《…》问的」横条，task-fhmnp）：用户截图那四个样子 + 对话名下拉菜单，修前修后同一套步骤。
 * 只在截交付图时跑：CN_SHOTS=目录，CN_SHOT_TAG=before|after，CN_SHOT_TONE=dark 截深色（深湖），不给是浅色（天青），B 浮岛书桌。
 * 修前拿开发版编好的那一份跑：CN_E2E_MAIN=<开发版工作副本>/apps/notes/out/main/index.js。编的样本库、假 AI。
 * CN_SHOT_GIF=1：另外每一步存一帧（gif-NN.png），交付页的动图用 ffmpeg 拼。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, type Running, tabOn } from './app'
import { LECTURE } from './fixtures/pdf'

const DIR = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? 'after'
const DARK = process.env.CN_SHOT_TONE === 'dark'
const GIF = process.env.CN_SHOT_GIF === '1'
let frame = 0
const SZD = '【数之道】支持向量机SVM是什么，八分钟直觉理解其本质'
const SVM = 'SVM 大白话讲解'
const files = {
  [`项目/study project 2/${SZD}.md`]: `# ${SZD}\n\n支持向量机在两堆点中间找一条最宽的路。路越宽，新来的点越不容易分错。\n\n## 支持向量\n\n贴着路边的那几个点就是支持向量。\n`,
  '课程/第3讲.pdf': LECTURE,
  [`项目/study project 2/${SVM}.html`]: `<!doctype html><html><head><meta charset="utf-8"><title>${SVM}</title><style>body{font:18px/1.8 -apple-system,sans-serif;max-width:720px;margin:40px auto;padding:0 24px;color:#222}h1{font-size:30px}</style></head><body><h1>SVM 到底在干嘛？</h1><p>一句话：在两堆点中间，修一条尽量宽的路。</p><p>桌上有一堆红豆和一堆绿豆。你要在中间画一条分界线，以后来一颗新豆子，看它落在线的哪一边，就知道它是什么豆。</p><p>能把两堆分开的线有很多条。SVM 的想法很朴素：别贴着谁画，要在中间留一条最宽的「马路」。</p></body></html>`,
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const reading = (page: Page) => page.getByRole('complementary', { name: '边读边问 AI' })
const menu = (page: Page) => page.getByRole('menu', { name: '对话' })

async function quickOpen(page: Page, name: string, tab = name) {
  await page.keyboard.press('Meta+o')
  await page.getByRole('textbox', { name: '快速打开文件' }).fill(name)
  await expect(page.locator('.pal-row.on .nm')).toContainText(name)
  await page.keyboard.press('Enter')
  await expect(tabOn(page)).toHaveText(tab)
}

async function shot(run: Running, name: string) {
  await run.page.mouse.move(700, 880)
  await run.page.waitForTimeout(700)
  await run.page.screenshot({ path: join(DIR!, `${name}-${DARK ? 'dark' : 'light'}-${TAG}.png`) })
}

/** 动图的一帧（CN_SHOT_GIF=1 才存）；wait：等多久再拍（名字淡入要拍到一半时给小的） */
async function gif(run: Running, wait = 500) {
  if (!GIF) return
  await run.page.waitForTimeout(wait)
  await run.page.screenshot({ path: join(DIR!, `gif-${String(++frame).padStart(2, '0')}.png`) })
}

test('截图：中间换篇、自己那篇、新对话、从菜单点回别处那段、对话名下拉菜单', async () => {
  test.skip(!DIR, '截交付图时才跑：CN_SHOTS=目录')
  test.setTimeout(180_000)
  mkdirSync(DIR!, { recursive: true })
  const run = await launch(files, { CN_AI_FAKE: '1' }, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b' } }))
  })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await quickOpen(page, SZD)
    await page.keyboard.press('Meta+j')
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('支持向量机到底在干嘛？能不能用大白话给我讲清楚')
    await box.press('Enter')
    await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toHaveText('这是测试回答（Claude Code）。', { timeout: 15_000 })

    await gif(run)
    // 1. 中间换成 SVM 大白话讲解，右栏还是数之道那段（用户截图 1）
    await quickOpen(page, SVM)
    await gif(run, 60)
    await gif(run, 400)
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
    await shot(run, '1-换篇')
    if (GIF) {
      await chat(page).locator('.seen .seen-chev').click()
      await gif(run)
      await chat(page).getByTestId('ai-follow').hover()
      await gif(run, 300)
      await chat(page).getByTestId('ai-follow').click()
      await gif(run)
      await reading(page).getByTestId('ai-conv').click()
      await gif(run)
      await menu(page).getByTestId('ai-page').filter({ hasText: '【数之道】' }).click()
      await gif(run)
      await chat(page).getByTestId('ai-new').hover()
      await gif(run, 900)
      await chat(page).getByTestId('ai-new').click()
      await gif(run)
      return
    }

    // 2. 回到数之道那篇：看得到写它自己（用户截图 2）
    await page.locator('[role="tab"]', { hasText: '【数之道】' }).first().click()
    await expect(tabOn(page)).toContainText('【数之道】')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
    await shot(run, '2-自己那篇')

    // 3. 回到 SVM 那篇，给它开新对话（用户截图 3）：修后按「+」，修前点横条上的「切换到…」
    await page.locator('[role="tab"]', { hasText: SVM }).first().click()
    await expect(tabOn(page)).toHaveText(SVM)
    if (TAG === 'after') await chat(page).getByTestId('ai-new').click()
    else await chat(page).getByTestId('ai-follow').click()
    await expect(reading(page)).toBeVisible()
    await expect(reading(page).getByTestId('ai-conv')).toHaveText(`${SVM}.html`)
    await shot(run, '3-新对话')

    // 4. 对话名下拉菜单里点回数之道那段（用户截图 4）：修前「这是在…问的 · 回到…」，修后看得到写 SVM，⌄ 单子展开看「切换到…」
    await reading(page).getByTestId('ai-conv').click()
    await shot(run, '5-下拉菜单')
    await menu(page).getByTestId('ai-page').filter({ hasText: '【数之道】' }).click()
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
    if (TAG === 'after') await chat(page).locator('.seen .seen-chev').click()
    await shot(run, '4-点回别处那段')

    // 5. 看着数之道那段时的下拉菜单：五项照旧，修后「这里」那一行标 ⌥⌘J
    if (TAG === 'after') await chat(page).locator('.seen .seen-chev').click()
    await chat(page).getByTestId('ai-conv').click()
    await expect(menu(page)).toBeVisible()
    await shot(run, '6-看着别处时的下拉菜单')
    await page.keyboard.press('Escape')

    // 6. 边角：看着数之道那段时中间换成 PDF：修后写「第3讲 · 第 1 / 5 页」
    await quickOpen(page, '第3讲', '第3讲.pdf')
    await expect(page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await expect(chat(page).getByTestId('ai-conv')).toHaveText(SZD)
    await shot(run, '7-中间是PDF')
  } finally {
    await run.close()
  }
})
