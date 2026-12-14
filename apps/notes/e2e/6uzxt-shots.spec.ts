/**
 * task-6uzxt 交付页的对照图（CN_SHOTS=<目录>；修前拿开发版编好的那份跑：CN_E2E_MAIN=<开发版>/apps/notes/out/main/index.js CN_SHOT_TAG=修前）：
 * 1 让 AI 把一份 HTML 挪进别的文件夹：修前步骤行报「不是笔记」，修后挪好、改动卡一行「旧 → 新」；
 * 2 一轮挪 6 样：步骤行「等你点头：移动 6 项」、回答下面「拒绝 · 允许移动」（修后才有）。
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { launch, openAi, sendButton } from './app'

const SHOTS = process.env.CN_SHOTS
const TAG = process.env.CN_SHOT_TAG ?? '修后'
const HTML = '项目/study project 2/SVM 大白话讲解.html'
const SIX = [1, 2, 3, 4, 5, 6].map((n) => ({ path: `收件箱/第${n}篇.md`, folder: '项目/已读' }))
const files: Record<string, string> = {
  [HTML]: '<html><body><h1>SVM 大白话</h1></body></html>\n',
  '项目/总览.md': '# 总览\n\n[讲解](study%20project%202/SVM%20大白话讲解.html)\n',
  '项目/已读/.gitkeep': '',
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`收件箱/第${n}篇.md`, `# 第${n}篇\n`])),
}
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function script() {
  const f = join(mkdtempSync(join(tmpdir(), 'cn-6uzxt-shots-')), 'script.json')
  writeFileSync(
    f,
    JSON.stringify([
      { say: '把 SVM 大白话讲解挪进已读', steps: [{ tool: 'note_move', args: { path: HTML, folder: '项目/已读' } }, { say: '好了。' }] },
      { say: '把收件箱六篇挪进已读', steps: [{ tool: 'note_move', args: { moves: SIX } }, { say: '要照这张清单移动吗？\n\n- 收件箱/第1篇.md → 项目/已读\n- …（共 6 项）' }] },
    ]),
  )
  return f
}

async function ask(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 20_000 })
  return chat(page).getByTestId('ai-msg').last()
}

test.skip(!SHOTS, '只在拍交付页对照图时跑（CN_SHOTS=<目录>）')

test('对照图：AI 挪 HTML、一轮挪 6 样先问', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script() })
  const { page } = run
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openAi(page)
    const msg = await ask(page, '把 SVM 大白话讲解挪进已读')
    await expect(msg.getByTestId('ai-step')).toHaveCount(1)
    await page.waitForTimeout(800)
    await chat(page).screenshot({ path: join(SHOTS!, `1-挪HTML-${TAG}.png`) })
    if (TAG === '修后') {
      await ask(page, '把收件箱六篇挪进已读')
      await expect(chat(page).getByTestId('ai-ask-bar')).toBeVisible()
      await chat(page).screenshot({ path: join(SHOTS!, `2-挪6样先问-${TAG}.png`) })
    }
  } finally {
    await run.close()
  }
})
