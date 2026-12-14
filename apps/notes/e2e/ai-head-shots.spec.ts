/**
 * 交付图（task-zd7g3「AI 右栏顶上标清关联在哪、当前在看哪、记到哪」）：同一遍走修前、修后各一次，右栏 380 宽和拉宽 140 的，浅色（sky）、深色（petrol）。
 * 只在截交付图时跑：CN_SHOTS=目录 [CN_SHOT_TONE=dark] [CN_SHOT_TAG=修前]，修前用 CN_E2E_MAIN=<754fa5cc5 编好的 out/main/index.js>。平时跳过。
 */
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, type Running, tabOn, widenRight } from './app'

const DIR = process.env.CN_SHOTS
const TONE = process.env.CN_SHOT_TONE === 'dark' ? 'dark' : 'light'
const TAG = process.env.CN_SHOT_TAG ?? '修后'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')

const FOLDER = '课程/study project 2'
const files = {
  [`${FOLDER}/能跑的数据集.md`]: '# 能跑的数据集\n\nFER2013、RAF-DB 两个能直接跑。\n',
  [`${FOLDER}/情绪识别调研.md`]: '# 情绪识别调研\n\n面部表情、语音、生理信号三条路。\n',
  '会议/11.26 会议纪要.md': '# 11.26 会议纪要\n\n下周交数据集清单。\n',
}

const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: TONE === 'dark' ? 'petrol' : 'sky' } }))
}
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `${name}-${TAG}-${TONE}.png`), Buffer.from(b64, 'base64'))
}

const openUrl = (run: Running, file: string) => run.app.evaluate(({ app }, u) => app.emit('open-url', { preventDefault: () => undefined }, u), 'canvas-notes://open?file=' + encodeURIComponent(file))

async function ask(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toHaveText('这是测试回答（Claude Code）。', { timeout: 15_000 })
}

test(`AI 顶上三行（${TAG}，${TONE}）`, async () => {
  test.setTimeout(240_000)
  mkdirSync(DIR!, { recursive: true })
  const run = await launch(files, { CN_AI_FAKE: '1' }, look)
  const { page, app } = run
  const menu = page.getByRole('menu', { name: '对话' })
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // 在文件夹首页问一句，记笔记开着、记进《11.26 会议纪要》
    await openUrl(run, FOLDER)
    await expect(tabOn(page)).toHaveText('study project 2')
    await page.keyboard.press('Meta+j')
    await chat(page).getByTestId('ai-note-main').click()
    await page.getByTestId('ai-note-menu').getByTestId('ai-note-to-find').click()
    await page.getByTestId('ai-note-menu').getByRole('textbox', { name: '搜索笔记' }).fill('11.26')
    await page.keyboard.press('Enter')
    await expect(chat(page).getByTestId('ai-note-target')).toContainText('11.26 会议纪要')
    await ask(page, '这个文件夹里哪些数据集能直接跑')
    // 换到文件夹里的一篇：对话留着（关联文件夹），「看得到」写这一篇
    await openUrl(run, `${FOLDER}/能跑的数据集.md`)
    await expect(tabOn(page)).toHaveText('能跑的数据集')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('study project 2')
    await page.mouse.move(700, 450)
    await shot(run, '1-关联文件夹-380')
    // 停在第一行上：全名和路径
    await chat(page).getByTestId('ai-conv').hover()
    await page.waitForTimeout(900)
    await shot(run, '2-停在第一行-380')
    // 停在「记笔记」那篇上
    await chat(page).getByTestId('ai-note-target').hover()
    await page.waitForTimeout(900)
    await shot(run, '3-停在记到哪-380')
    // 对话菜单
    await chat(page).getByTestId('ai-conv').click()
    await expect(menu).toBeVisible()
    await shot(run, '4-对话菜单-380')
    // 修后才有「在「文件」中显示」：点了左栏换到「文件」、定位到这个文件夹
    const reveal = menu.getByTestId('ai-show-in-files')
    if (await reveal.count()) {
      await reveal.click()
      await expect(page.locator('aside.side .ft-row.ring')).toHaveCount(1)
      await page.mouse.move(700, 450)
      await shot(run, '8-在文件中显示-380')
    } else await page.keyboard.press('Escape')
    // 切到这一篇自己的对话（关联文档），问一句
    await page.keyboard.press('Alt+Meta+j')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('能跑的数据集')
    await ask(page, '这两个数据集多大')
    await page.mouse.move(700, 450)
    await shot(run, '5-关联文档-380')
    // 拉宽：回到文件夹那段
    await widenRight(page, 140)
    await chat(page).getByTestId('ai-conv').click()
    await menu.getByTestId('ai-page').filter({ hasText: 'study project 2' }).click()
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('study project 2')
    await page.mouse.move(700, 450)
    await shot(run, '7-关联文件夹-520')
    // 窄回 380，文件夹那段不关联任何页面
    await widenRight(page, -140)
    await chat(page).getByTestId('ai-conv').click()
    await menu.getByRole('menuitem', { name: /^(取消关联|不挂任何页)$/ }).click()
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('未关联页面')
    await page.mouse.move(700, 450)
    await shot(run, '6-未关联页面-380')
  } finally {
    await run.close()
  }
})
