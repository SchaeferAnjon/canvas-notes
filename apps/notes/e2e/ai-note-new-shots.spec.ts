/**
 * AI 记笔记「新建笔记…」（task-ger8k）的交付截图：关联文件夹 study project 2 的对话、中间开着《进度与计划》、记进《进度与计划》，
 * 打开「《进度与计划》▾」的菜单；修后另截展开的「新建笔记…」、「位置」弹的选文件夹小框、建好后记进新的那篇。窗口 1440×900，右栏 AI 380 宽。
 * 平时跳过：CN_SHOTS_DIR=<目录> [CN_SHOT_TONE=dark] [CN_SHOT_PHASE=before] npx playwright test e2e/ai-note-new-shots.spec.ts
 * 修前那一份拿开发版编好的 out 跑（CN_E2E_MAIN），只截菜单。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, type Running, sendButton, tabOn } from './app'

const SHOTS = process.env.CN_SHOTS_DIR
const TONE = process.env.CN_SHOT_TONE === 'dark' ? 'dark' : 'light'
const BEFORE = process.env.CN_SHOT_PHASE === 'before'
test.skip(!SHOTS, '截图才跑：CN_SHOTS_DIR=<目录>')

const PROJ = '项目/study project 2'
const PLAN = `${PROJ}/计划与调研/进度与计划.md`
const files = {
  [PLAN]: '# 进度与计划\n\n## 本周\n\n- [ ] 读 ASCERTAIN 第一层\n- [ ] 拉 FEEL 代码看格式\n\n第一组结果预计 12/18 到 12/20 出来，之后找导师开会。\n',
  [`${PROJ}/计划与调研/能跑的数据集.md`]: '# 能跑的数据集\n\nFER2013、RAF-DB 两个能直接跑。\n',
  [`${PROJ}/计划与调研/情绪识别调研.md`]: '# 情绪识别调研\n',
  [`${PROJ}/论文/情绪识别 Emo/Emo-01.md`]: '# Emo-01\n',
  '写作/去冰岛之前.md': '# 去冰岛之前\n',
  '课程/机器学习/梯度下降.md': '# 梯度下降\n',
  '收件箱/冰岛.md': '# 冰岛\n',
}
const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: TONE === 'dark' ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
}
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const noteMenu = (page: Page) => page.getByTestId('ai-note-menu')
const openUrl = (run: Running, file: string) => run.app.evaluate(({ app }, u) => app.emit('open-url', { preventDefault: () => undefined }, u), 'canvas-notes://open?file=' + encodeURIComponent(file))
async function shot(run: Running, name: string) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS!, `${name}-${TONE}.png`), Buffer.from(b64, 'base64'))
}
async function ask(page: Page, q: string) {
  const msgs = chat(page).getByTestId('ai-msg')
  const n = await msgs.count()
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(q)
  await box.press('Enter')
  await expect(msgs.nth(n).locator('.txt')).toContainText('这是测试回答', { timeout: 15_000 })
  await expect(sendButton(chat(page))).toBeVisible()
}

test(`截图（${TONE}${BEFORE ? '，修前' : ''}）：记录到笔记菜单、新建笔记…、选文件夹、记进新的那篇`, async () => {
  test.setTimeout(240_000)
  mkdirSync(SHOTS!, { recursive: true })
  const run = await launch(files, { CN_AI_FAKE: '1' }, look)
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openUrl(run, PROJ)
    await expect(tabOn(page)).toHaveText('study project 2')
    await page.keyboard.press('Meta+j')
    // 文件夹首页先问一句：这段对话关联 study project 2，换到里面一篇也还是它
    await ask(page, '这周先做哪一步？')
    await openUrl(run, PLAN)
    await expect(tabOn(page)).toHaveText('进度与计划')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('study project 2')
    // 和用户截图一样：记进《进度与计划》（搜索笔记选的）
    await chat(page).getByTestId('ai-note-main').click()
    await noteMenu(page).getByTestId('ai-note-to-find').click()
    await noteMenu(page).getByRole('textbox', { name: '搜索笔记' }).fill('进度与计划')
    await page.keyboard.press('Enter')
    await expect(noteMenu(page)).toHaveCount(0)
    const tip = chat(page).getByTestId('ai-note-tip')
    await tip.getByRole('button', { name: '仅记录新回答' }).click()
    expect(Math.round((await chat(page).boundingBox())!.width)).toBe(380)

    await chat(page).getByTestId('ai-note-target').click()
    await expect(noteMenu(page)).toBeVisible()
    await shot(run, BEFORE ? '1-菜单-修前' : '1-菜单-修后')
    if (BEFORE) return

    await noteMenu(page).getByTestId('ai-note-to-new').click()
    await expect(noteMenu(page).getByTestId('ai-note-new')).toBeVisible()
    await shot(run, '2-新建笔记展开')
    await noteMenu(page).locator('.fchip').click()
    await expect(page.getByRole('dialog', { name: '移到' })).toBeVisible()
    await shot(run, '3-选文件夹')
    await page.getByRole('dialog', { name: '移到' }).getByRole('menuitem', { name: '计划与调研' }).click()
    await noteMenu(page).getByRole('textbox', { name: '名称' }).fill('组会提纲')
    await noteMenu(page).getByRole('button', { name: '新建' }).click()
    await ask(page, '组会先讲哪几页？')
    await expect(chat(page).getByTestId('ai-msg').last().getByTestId('ai-noted')).toHaveAttribute('data-state', 'done', { timeout: 15_000 })
    await shot(run, '4-记进新的那篇')
  } finally {
    await run.close()
  }
})
