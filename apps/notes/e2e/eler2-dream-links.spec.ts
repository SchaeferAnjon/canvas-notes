/**
 * 梦游补双链不再靠一个常见词乱连（task-eler2）：用户报的「中国用户怎么用上 Claude ↔ [[Geography of Iceland]]，两篇都讲到『the second』」。
 * 合成样本库（eval/dream-links/cases.ts）：真点「现在梦游」、打开报告，补上的双链只有讲同一件事的几对，理由写两篇共同的关键词；
 * 收下 Claude 那一条，文件末尾多一行；窗口不上屏，假 AI。
 */
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitStatus, launch } from './app'
import { P, VAULT } from '../eval/dream-links/cases'

test('标注该连的几对都补上，不连第三方、未命名；理由写 AI 说的共同点和两边原话，收下一条末尾多一行', async () => {
  const run = await launch(VAULT, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    // 间隔重复那一对靠向量那一路找得到：等搜索索引建好再梦游（以前没等，建得慢的那次就少这一对，看运气）
    await expect.poll(() => page.evaluate(() => (window as unknown as { cnSearch: { status(): Promise<{ phase: string }> } }).cnSearch.status().then((s) => s.phase)), { timeout: 30_000 }).toBe('ready')
    const card = page.getByTestId('dream-card')
    await card.getByRole('button', { name: '立即梦游' }).click()
    await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
    // task-h7oy8 起补双链要 AI 判：测试里是假 AI（按两篇共同的词判），连得准不准由真库评测（pnpm eval:dream-real）管；
    // 这里看的是软件自己的规矩：该连的都进得了候选、第三方和「未命名」不当候选、理由和两边原话写在条目上
    await card.getByRole('button', { name: '查看报告' }).click()
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    await expect(panel.getByTestId('dream-group').filter({ hasText: '双链' })).toBeVisible()

    // 「双链」这一组（一行：你那篇 → 链到哪；第二行你的原句）：标注该连的 5 对都在，一条也不连到第三方、未命名
    const items = panel.locator('[data-testid="dream-item"][data-group="link"]')
    const texts = (await items.allInnerTexts()).join('\n')
    expect(texts).not.toMatch(/第三方|未命名/)
    // 中文这几对假 AI 判得出（Feynman 那对是英文专名对英文专名，假 AI 只按字比，判不出，交给真库评测）
    for (const want of ['Claude', '关税战时间线', '间隔重复', '极光预报']) expect(texts).toContain(want)

    // 点 Claude 那一条：理由是 AI 说出的共同点（task-h7oy8 起补双链要 AI 判），带两边原话，不是「两篇都讲到『the second』」
    // 两篇讲 Claude 的那一对（向量那一路还会连出别的带 Claude 的几条）
    const claude = items.filter({ hasText: 'Claude 账号被封以后' }).filter({ hasText: '中国用户怎么用上 Claude' }).first()
    await claude.click()
    // AI 一句（task-k0v8u：报告里的 say，20 字以内）：说的是 AI 判的共同点，不是「两篇都讲到『the second』」
    const why = page.getByTestId('dream-ai')
    const ct = (await claude.locator('.r1 .t').innerText()).trim()
    const say = (await page.evaluate(() => window.cn.dreamReport()))!.items.find((i) => i.group === 'link' && i.title === ct && /Claude/.test(i.sub))?.say
    expect(say).toBeTruthy()
    await expect(why).toContainText(say!)
    await expect(why).not.toContainText('都讲到')
    // 两边原话：你的原句改前改后在上面，链到的那一句（软件核对过的原话）在下面
    await expect(page.getByTestId('dream-own')).toBeVisible()
    await expect(page.getByTestId('dream-target')).not.toHaveText('')
    await page.screenshot({ path: test.info().outputPath('eler2-claude-why.png') })

    // 收下：原句里那几个字变成 [[…]]，或末尾多一行「相关：[[…]]」；main 上干净
    const title = (await claude.locator('.r1 .t').innerText()).trim()
    const file = title === 'Claude 账号被封以后' ? P.claudeBan : P.claudeVideo
    const other = file === P.claudeBan ? '中国用户怎么用上 Claude' : 'Claude 账号被封以后'
    await page.getByTestId('dream-change-bar').getByRole('button', { name: '收下', exact: true }).click()
    await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
    await expect.poll(() => readFileSync(join(vault, file), 'utf8')).not.toBe(VAULT[file])
    const after = readFileSync(join(vault, file), 'utf8')
    expect(after === VAULT[file] + `\n相关：[[${other}]]\n` || after.replace(new RegExp(`\\[\\[${other}\\|([^\\]]+)\\]\\]|\\[\\[${other}\\]\\]`), (_m, w) => w ?? other) === VAULT[file]).toBe(true)
    expect(gitStatus(vault)).toBe('')
  } finally {
    await run.close()
  }
})
