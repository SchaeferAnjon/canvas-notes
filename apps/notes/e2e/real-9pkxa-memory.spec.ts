// 真的 Claude Code（task-9pkxa）：对它说「记住……」，它真的调软件的 memory_add 记进库里的记忆文件，回答下面出「已记住」；
// 下一问它带着这条记忆答。在本机跑（去掉父会话的 CLAUDE_* 环境变量，像从访达打开的软件一样）：
//   env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" CN_REAL_AI=1 npx playwright test e2e/real-9pkxa-memory.spec.ts
// 测试模式（窗口不上屏）、临时库、临时设置目录；CN_AI_MODEL=sonnet，effort 选 Low。跑完删掉这次的 Claude 会话记录。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, openAi, type Running } from './app'

test.skip(!process.env.CN_REAL_AI, '真 AI 才跑：CN_REAL_AI=1')
test.setTimeout(300_000)

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

function forgetSessions(run: Running) {
  const projects = join(homedir(), '.claude', 'projects')
  const stamp = dirname(run.vault).split('/').pop()!
  for (const d of existsSync(projects) ? readdirSync(projects).filter((x) => x.includes(stamp)) : []) rmSync(join(projects, d), { recursive: true, force: true })
}

test('真 Claude Code：说「记住」真记进库里、回答下面「已记住」；下一问用上这条；Claude Code 自己的记忆目录没生成', async () => {
  const run = await launch({ '随手记.md': '# 随手记\n\n一段字。\n' }, { CN_AI_MODEL: 'sonnet' })
  const { page } = run
  try {
    await openAi(page)
    await chat(page).getByTestId('ai-effort').click()
    await page.getByRole('menu', { name: '推理强度' }).getByRole('menuitemradio', { name: /^Low/ }).click()
    const input = chat(page).getByRole('textbox', { name: '问 AI' })
    await input.fill('记住：我的机器学习编程作业周五交。')
    await input.press('Enter')
    await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 200_000 })
    await expect(chat(page).getByTestId('ai-remembered').last()).toContainText('周五')
    const mem = readFileSync(join(run.vault, '.canvas-notes/AI/记忆.md'), 'utf8')
    console.log('记忆文件：', mem)
    expect(mem).toMatch(/周五/)
    await input.fill('我的机器学习作业哪天交？只回答一个词。')
    await input.press('Enter')
    await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 200_000 })
    const answer = (await chat(page).getByTestId('ai-msg').last().innerText()).trim()
    console.log('回答：', answer)
    expect(answer).toMatch(/周五|星期五|Friday/)
    await expect(chat(page).getByTestId('ai-used').last()).toContainText('记忆 1')
    const stamp = dirname(run.vault).split('/').pop()!
    const projects = join(homedir(), '.claude', 'projects')
    const own = existsSync(projects) ? readdirSync(projects).filter((x) => x.includes(stamp) && existsSync(join(projects, x, 'memory'))) : []
    expect(own).toEqual([])
  } finally {
    await run.close()
    forgetSessions(run)
  }
})
