// 用本机真的 Claude Code 走一遍（task-rl73y 交付前像用户一样用）：问 AI 一句，让它在回答里链到库里的 HTML 和视频；
// 中间打开那篇 HTML 以后，⌘ 悬停、单点回答里指着它的链接：那一段看得见只闪不弹、不在屏上照旧弹浮窗，单点不开新标签、中间滚过去；指着别的 HTML 的弹浮窗、里面真显示；视频只一行小条。
// 要联网、花额度，平时跳过：
//   CN_REAL_AI=1 npx playwright test e2e/rl73y-real.spec.ts
// 测试模式（窗口不上屏幕）、临时库、临时设置目录；跑完删掉这次产生的 Claude 会话记录。每一步看到了什么打在输出里。
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, type Frame, type Locator, type Page, test } from '@playwright/test'
import { launch, openAi, openNote, pane, type Running, tabOn } from './app'
import { GD_HTML, SVM_HTML } from './fixtures/peek-html'

test.skip(!process.env.CN_REAL_AI, '真 AI 才跑：CN_REAL_AI=1')
test.setTimeout(10 * 60_000)

const FILES: Record<string, string | Uint8Array> = {
  '收件箱/随手.md': '# 随手\n\n问问 AI。\n',
  '可视化/SVM 大白话讲解.html': SVM_HTML,
  '可视化/梯度下降.html': GD_HTML,
  '附件/讲解.mp4': new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
}
const QUESTION =
  '读一下库里的「可视化/SVM 大白话讲解.html」和「可视化/梯度下降.html」。用两三句话告诉我：SVM 那篇第 3 步讲什么（回答里用 markdown 链接指到那篇的第 3 步），梯度下降那篇的学习率滑块在哪一节（也给链接），再顺手给一个链接指向「附件/讲解.mp4」。'

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const peeks = (page: Page) => page.getByTestId('peek')
const tabs = (page: Page) => page.getByTestId('tab-list').locator(':scope > .tab')

function forgetSessions(run: Running) {
  const claude = process.env.CLAUDE_CONFIG_DIR?.replace(/\/+$/, '') || join(homedir(), '.claude')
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

const frameOf = async (el: Locator): Promise<Frame> => (await (await el.elementHandle())!.contentFrame())!
const navOf = (f: Frame) => f.evaluate(() => (window as unknown as { __cnNav?: unknown }).__cnNav ?? null)

test('真 AI：回答里的链接指着中间开着的 HTML、别的 HTML、视频', async () => {
  const run = await launch(FILES)
  const { page } = run
  try {
    await openNote(page, '随手')
    await openAi(page)
    const ta = chat(page).getByRole('textbox', { name: '问 AI' })
    await ta.fill(QUESTION)
    await ta.press('Enter')
    const msg = chat(page).getByTestId('ai-msg').last()
    await expect(msg.locator('a.cite').first()).toBeVisible({ timeout: 6 * 60_000 })
    // 等答完（回答下面那排出来）
    await expect(chat(page).getByRole('button', { name: '停止' })).toHaveCount(0, { timeout: 6 * 60_000 })
    const cites = await msg.locator('a.cite').evaluateAll((els) => els.map((e) => ({ text: e.textContent, href: (e as HTMLElement).dataset.href ?? (e as HTMLElement).dataset.wiki })))
    console.log('回答里的链接：', JSON.stringify(cites))
    const svmLinks = msg.locator('a.cite[data-href*="SVM"], a.cite[data-wiki*="SVM"]')
    const gdLinks = msg.locator('a.cite[data-href*="梯度"], a.cite[data-wiki*="梯度"]')
    const mp4 = msg.locator('a.cite[data-href*="mp4"], a.cite[data-wiki*="mp4"]')
    expect(await svmLinks.count()).toBeGreaterThan(0)

    // 别的 HTML：⌘ 悬停弹浮窗，里面真显示
    if (await gdLinks.count()) {
      await gdLinks.first().hover()
      await page.keyboard.down('Meta')
      const f = await frameOf(page.locator('.pk[data-depth="0"]').getByTestId('peek-html'))
      await expect.poll(() => f.evaluate(() => document.title)).toBe('梯度下降')
      await page.waitForTimeout(1200)
      console.log('别的 HTML 浮窗里找到：', JSON.stringify(await navOf(f)), '滚了', await f.evaluate(() => Math.round(scrollY)))
      await page.keyboard.up('Meta')
      await page.keyboard.press('Escape')
      await expect(peeks(page)).toHaveCount(0)
    } else console.log('回答里没有链到梯度下降那篇')

    // 视频：一行小条
    if (await mp4.count()) {
      await mp4.first().hover()
      await page.keyboard.down('Meta')
      await expect(page.locator('.pk-line')).toHaveCount(1)
      console.log('视频：一行小条，高', Math.round((await page.locator('.pk[data-depth="0"]').boundingBox())!.height))
      await page.keyboard.up('Meta')
      await page.keyboard.press('Escape')
    } else console.log('回答里没有链到视频')

    // 打开 SVM 那篇（⌘点），再 ⌘ 悬停、单点每一个指着它的链接
    await svmLinks.first().click({ modifiers: ['Meta'] })
    await page.keyboard.up('Meta')
    await expect(tabOn(page)).toHaveText('SVM 大白话讲解')
    const cf = await frameOf(pane(page).getByTestId('html-frame'))
    await expect.poll(() => cf.evaluate(() => document.getElementById('ran')?.textContent)).toBe('脚本跑了')
    const n = await tabs(page).count()
    for (let i = 0; i < (await svmLinks.count()); i++) {
      const l = svmLinks.nth(i)
      await cf.evaluate(() => ((window as unknown as { __cnNav?: unknown }).__cnNav = null))
      await l.hover()
      await page.keyboard.down('Meta')
      await page.waitForTimeout(700)
      // 中间那一段看得见：只闪不弹；不在屏上：照旧弹浮窗、中间不动
      const popped = await peeks(page).count()
      const hov = await navOf(cf)
      await page.keyboard.up('Meta')
      await page.keyboard.press('Escape')
      await expect(peeks(page)).toHaveCount(0)
      await cf.evaluate(() => scrollTo(0, 0))
      await l.click()
      await page.waitForTimeout(900)
      await expect(peeks(page)).toHaveCount(0)
      await expect(tabs(page)).toHaveCount(n)
      console.log(`指着中间这篇的第 ${i + 1} 个链接「${await l.textContent()}」：悬停${popped ? '弹了浮窗（那一段不在屏上）' : '没弹'}，中间闪 ${JSON.stringify(hov)}；单点后滚到 ${await cf.evaluate(() => Math.round(scrollY))}`)
    }
  } finally {
    forgetSessions(run)
    await run.close()
  }
})
