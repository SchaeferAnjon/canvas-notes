// 设置 › AI（CN-44 方向 A）：默认一行 + 各功能一个下拉，选了真的按它跑；回答上面写是哪家哪个模型答的（CN-54）
import { expect, test, type Page } from '@playwright/test'
import { launch, openAi, openNote, seenAct, tabOn } from './app'
import { LECTURE } from './fixtures/pdf'

const files = { '随手记.md': '# 随手记\n\n一段字。\n', '课程/线代/第3讲.pdf': LECTURE }
const dialog = (page: Page) => page.getByRole('dialog', { name: '设置' })
/** 设置方向 A：「各功能用哪个」每一行的 data-row */
const ROW: Record<string, string> = { chat: 'fChat', dream: 'fDream', vision: 'fVision', translate: 'fTrans', quick: 'fQuick' }
const row = (page: Page, f: string) => dialog(page).locator(`[data-row="${ROW[f]}"]`)

async function openAiSettings(page: Page) {
  await page.keyboard.press('Meta+,')
  await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: 'AI', exact: true }).click()
  await expect(dialog(page).getByTestId('ai-default')).toBeVisible()
}

/** 一行先选家（「跟默认」也在这一列），要换模型再点模型那一段（task-m55m7：先选家再选模型；菜单挂在 body 上） */
async function choose(page: Page, f: string, label: string, model?: string) {
  await dialog(page).getByTestId(`ai-pick-${f}`).click()
  const menu = page.getByRole('menu', { name: /(此列的 AI 引擎|使用的引擎)$/ })
  await menu.getByRole('menuitemradio').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${label}$`) }) }).click()
  await expect(menu).toHaveCount(0)
  if (!model) return
  await dialog(page).getByTestId(`ai-pick-${f}-model`).click()
  await page.getByRole('menu', { name: '模型' }).getByRole('menuitemradio').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${model}$`) }) }).click()
}

test('CN-44：设置 › AI 默认一行、六个功能各一个下拉；AI 对话换成 Sonnet 后浮窗和边读边问真的用 Sonnet，回答上面写着「Claude Code · Sonnet」', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await openAiSettings(page)
    // 默认那一行左边说这一行管什么，家和模型在右边的选择器里（task-m55m7）
    await expect(dialog(page).getByTestId('ai-default')).toContainText('默认 AI 引擎未单独设置的功能使用此引擎')
    await expect(dialog(page).getByTestId('ai-default-pick')).toHaveText('Claude Code')
    await expect(dialog(page).getByTestId('ai-default-pick-model')).toHaveText('Opus 5.5')
    // 六行：AI 对话、梦游、看图问、手写转成文字（task-276m4 加的）、翻译、快速任务
    await expect(dialog(page).locator('[role="group"][aria-label="按功能设置"] .sa-row')).toHaveCount(6)
    await expect(row(page, 'chat')).toContainText('默认Claude Code · Opus 5.5')
    await expect(row(page, 'dream')).toContainText('默认Claude Code · Opus 5.5')
    await expect(row(page, 'vision')).toContainText('Claude、GPT 支持图片')
    // r172：翻译默认只用 Claude Code · Opus 5.5 · High（以前是「按顺序」，用户没看懂）
    await expect(row(page, 'translate').getByTestId('ai-pick-translate')).toHaveText('Claude Code')
    await expect(row(page, 'translate').getByTestId('ai-pick-translate-model')).toHaveText('Opus 5.5')
    await expect(row(page, 'translate').getByTestId('ai-pick-translate-effort')).toContainText('High')
    await expect(row(page, 'translate').getByRole('button', { name: '排顺序' })).toBeVisible()
    await expect(row(page, 'quick')).toContainText('Claude CodeHaiku')

    // AI 对话单独指定 Claude Code · Sonnet
    await choose(page, 'chat', 'Claude Code', 'Sonnet')
    await expect(row(page, 'chat').getByTestId('ai-pick-chat')).toHaveText('Claude Code')
    await expect(row(page, 'chat').getByTestId('ai-pick-chat-model')).toHaveText('Sonnet')
    await page.keyboard.press('Escape')

    // 右栏 AI 那一格（别处的对话）：真的用 Sonnet 答，回答上面一行写着
    await openNote(page, '随手记')
    await openAi(page)
    const float = page.getByRole('complementary', { name: 'AI 对话' })
    await float.getByRole('textbox', { name: '问 AI' }).fill('你用的什么模型')
    await float.getByRole('textbox', { name: '问 AI' }).press('Enter')
    const msg = float.getByTestId('ai-msg').last()
    await expect(msg.locator('.txt')).toHaveText('模型：sonnet，effort：high（Claude Code）', { timeout: 15_000 })
    await expect(msg.locator('.read .by')).toHaveText('Claude Code · Sonnet · High')

    // 边读边问：同一个
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('第3讲')
    await page.locator('.pal-row', { hasText: '第3讲' }).first().click()
    await expect(tabOn(page)).toHaveText('第3讲.pdf')
    // AI 那一格开着就还开着；随手记那段问过，换页留着（AI 对话绑页面），点头上那颗换成读 PDF 的 AI
    await seenAct(float)
    const ai = page.getByRole('complementary', { name: '边读边问 AI' })
    await ai.getByRole('textbox', { name: '问 AI' }).fill('这一页你用的什么模型')
    await ai.getByRole('textbox', { name: '问 AI' }).press('Enter')
    const rm = ai.getByTestId('reading-msg').last()
    await expect(rm.locator('.txt')).toHaveText('模型：sonnet，effort：high', { timeout: 15_000 })
    await expect(rm.locator('.read')).toContainText('· Claude Code · Sonnet')

    // AI 对话改回跟默认，默认换成 Codex：浮窗换成 Codex（它自己的默认模型，不传模型）
    await openAiSettings(page)
    await choose(page, 'chat', '默认')
    await expect(row(page, 'chat')).toContainText('默认Claude Code · Opus 5.5')
    await dialog(page).getByTestId('ai-default-pick').click()
    await page.getByRole('menu', { name: '默认引擎' }).getByRole('menuitemradio').filter({ hasText: 'Codex' }).click()
    await expect(dialog(page).getByTestId('ai-default-pick')).toHaveText('Codex')
    await expect(dialog(page).getByTestId('ai-default-pick-model')).toHaveText('Codex 默认模型')
    await expect(row(page, 'chat')).toContainText('默认Codex')
    // 看图问只有 Claude Code 能做：默认换成 Codex 时它还是 Claude Code
    await expect(row(page, 'vision').getByTestId('ai-pick-vision')).toContainText('Claude Code')
    await page.keyboard.press('Escape')
    await openNote(page, '随手记')
    await openAi(page)
    // PDF 那段问过：换页留着，点头上那颗切回随手记的
    await seenAct(ai)
    await expect(float.getByTestId('ai-engine')).toHaveText('Codex')
    await float.getByRole('textbox', { name: '问 AI' }).fill('现在用的什么模型')
    await float.getByRole('textbox', { name: '问 AI' }).press('Enter')
    await expect(float.getByTestId('ai-msg').last().locator('.txt')).toHaveText('模型：没指定，effort：high（Codex）', { timeout: 15_000 })
    await expect(float.getByTestId('ai-msg').last().locator('.read .by')).toHaveText('Codex · High')
  } finally {
    await run.close()
  }
})
