// 用本机真的 Claude Code 验改动卡默认收起（task-k7jiu，2026-11-28 用户「这里这个对比不用默认展开」）。要联网、花一点额度，平时跳过：
//   env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" CN_REAL_AI=1 CN_SHOTS=<目录> npx playwright test e2e/real-k7jiu-change-card.spec.ts
// 让 AI 一轮改两篇：两个文件都收起、各露一句改了什么；点开一个就地出带行号的对比，再点收起。给了 CN_SHOTS 时截收起、点开两张。
// 测试模式（窗口不上屏幕）、临时库、临时设置目录；CN_AI_MODEL=sonnet。跑完只删这次产生的 Claude 会话记录。
import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, type Running } from './app'

test.skip(!process.env.CN_REAL_AI, '真 AI 才跑：CN_REAL_AI=1')
test.setTimeout(10 * 60_000)

const SHOTS = process.env.CN_SHOTS ?? ''
const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const files = {
  '写作/组会准备.md': '# 组会准备\n\n## 上周做了什么\n\n读完了残差网络那篇。\n\n## 要问导师的\n\n数据集要不要换。\n\n## 这周要讲的\n\n补一句。\n',
  '旅行.md': '# 旅行\n\n## 行程\n\n第一天到雷克雅未克。\n\n## 要带的\n\n冲锋衣。\n',
}

function forgetSessions(run: Running) {
  const claude = join(homedir(), '.claude')
  const projects = join(claude, 'projects')
  const stamp = dirname(run.vault).split('/').pop()!
  const mine = existsSync(projects) ? readdirSync(projects).filter((d) => d.includes(stamp)) : []
  const ids = mine.flatMap((d) => readdirSync(join(projects, d)).filter((f) => f.endsWith('.jsonl')).map((f) => f.slice(0, -6)))
  for (const d of mine) rmSync(join(projects, d), { recursive: true, force: true })
  for (const sub of ['session-env', 'file-history', 'todos', 'tasks']) {
    const dir = join(claude, sub)
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir)) if (ids.some((id) => f.startsWith(id))) rmSync(join(dir, f), { recursive: true, force: true })
  }
}

test('真 Claude Code：一轮改两篇，改动卡两个文件都收起，点开一个就地出对比、再点收起', async () => {
  const run = await launch(files, { CN_AI_MODEL: 'sonnet' })
  const { page, app } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '组会准备')
    await openAi(page)
    const box = chat(page).getByRole('textbox', { name: '问 AI' })
    await box.fill('把「写作/组会准备.md」里「这周要讲的」下面的「补一句。」换成「先讲残差连接为什么能训得深。」；再在「旅行.md」的「要带的」在下方插入行「转换插头。」。只改这两处。')
    await box.press('Enter')
    await expect(chat(page).getByRole('button', { name: '停止' })).toBeVisible()
    await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 5 * 60_000 })
    const card = chat(page).getByTestId('ai-msg').last().getByTestId('ai-change')
    await expect(card.locator('.hd')).toContainText('改了2个文件')
    // 两个都收起：没有对比，各露一句
    await expect(card.getByTestId('ai-change-diff')).toHaveCount(0)
    await expect(card.locator('.fr button[aria-expanded="false"]')).toHaveCount(2)
    await expect(card.locator('.fs')).toHaveCount(2)
    console.log(`文件行下面那两句：${(await card.locator('.fs').allTextContents()).join(' / ')}`)
    await card.scrollIntoViewIfNeeded()
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      await page.waitForTimeout(400)
      await chat(page).screenshot({ path: join(SHOTS, 'real-default.png') })
    }
    // 点开组会准备那行：就地出带行号的对比
    await card.getByRole('button', { name: '展开改动：写作/组会准备.md' }).click()
    const diff = card.getByTestId('ai-change-diff')
    await expect(diff.locator('.cm-changedLine', { hasText: '先讲残差连接为什么能训得深。' })).toHaveCount(1)
    await expect(diff.locator('.cm-lineNumbers .cm-gutterElement', { hasText: /^13$/ })).toBeVisible()
    await expect(card.locator('.fi').filter({ hasText: '组会准备.md' }).getByTestId('ai-change-diff')).toHaveCount(1)
    if (SHOTS) {
      await card.scrollIntoViewIfNeeded()
      await page.waitForTimeout(400)
      await chat(page).screenshot({ path: join(SHOTS, 'real-open.png') })
    }
    // 再点收起
    await card.getByRole('button', { name: '收起改动：写作/组会准备.md' }).click()
    await expect(diff).toHaveCount(0)
    await expect(card.locator('.fs')).toHaveCount(2)
  } finally {
    forgetSessions(run)
    await run.close()
  }
})
