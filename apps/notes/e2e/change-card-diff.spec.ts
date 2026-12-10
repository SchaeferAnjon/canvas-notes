// 2026-11-24 用户（改动卡展开）：AI 回答下「改了 N 个文件」那张卡「这里点不开」「能不能做成图二这种」（Orca 的改动卡）。
// - 文件行能点：就地展开这次的改动，新建的整篇淡绿、改的用历史那套（行号、淡绿淡红、没改的折起），限高能滚，再点收起；
// - 卡片头「改了 N 个文件 +a −b」；展开时行右边「打开这篇」「拷贝」。
// 2026-11-28 用户（改动卡默认收起）：「这里这个对比不用默认展开」：每个文件默认收起（只改一个文件也收起），
// 只露文件行和下面一句改了什么，点文件行（或 ↵、空格）就地展开带行号的对比，再点收起。
// 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）、临时库。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, tabOn } from './app'

const SHOTS = process.env.CN_SHOTS ?? ''
const LONG = ['# 随手记', '', ...Array.from({ length: 40 }, (_, i) => `第${i + 1}行：没改的字。`)].join('\n') + '\n'
const files = {
  '随手记.md': LONG,
  '旅行.md': '# 旅行\n\n见 [[冰岛]]。\n',
  '冰岛.md': '# 冰岛\n\n极光。\n',
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function send(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
}

async function answered(page: Page) {
  await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 20_000 })
  return chat(page).getByTestId('ai-msg').last()
}

let scratch: string
test.beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), 'cn-chgdiff-'))
})
test.afterAll(() => rmSync(scratch, { recursive: true, force: true }))

test('改动卡：每个文件默认收起只露文件行和一句改了什么；点开就地出带行号的对比、再点收起，↵ 和空格也能开合；改一篇淡绿淡红、没改的折起；两个文件都收起、点开一个；打开这篇、拷贝', async () => {
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page, app } = run
  const saved = await app.evaluate(({ clipboard }) => clipboard.readText())
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await openAi(page)

    // 1. 新建一篇：只改了一个文件也默认收起，没有对比；新建的收起时不写那句（「新」小标和文件名已经说了）
    await send(page, '新建一篇「组会准备」放到「」写上「先讲三个方向。」')
    let msg = await answered(page)
    let card = msg.getByTestId('ai-change')
    await expect(card.locator('.hd')).toContainText('已修改 1 个文件')
    await expect(card.locator('.hd .tot')).toHaveText('+3')
    // 名字跟着开合换（展开改动 / 收起改动），按文件认这一颗
    const row = card.getByRole('button', { name: /^(展开|收起)改动：组会准备\.md$/ })
    await expect(row).toHaveAccessibleName('展开改动：组会准备.md')
    await expect(row).toHaveAttribute('aria-expanded', 'false')
    await expect(card.locator('.k')).toHaveText(['新建'])
    await expect(card.locator('.fs')).toHaveCount(0)
    let diff = card.getByTestId('ai-change-diff')
    await expect(diff).toHaveCount(0)
    // 点开：就地出对比，三行都是加上来的（淡绿），有行号；顶上一条左边写「新建「组会准备」」
    await row.click()
    await expect(row).toHaveAttribute('aria-expanded', 'true')
    await expect(diff.locator('.cm-content')).toContainText('先讲三个方向。')
    await expect(diff.locator('.cm-changedLine')).toHaveCount(3)
    await expect(diff.locator('.cm-lineNumbers .cm-gutterElement', { hasText: /^3$/ })).toHaveCount(1)
    await expect(diff.locator('.fx-bar')).toContainText('新建「组会准备」')
    await expect(card.locator('.fs')).toHaveCount(0)
    // 再点收起
    await row.click()
    await expect(diff).toHaveCount(0)
    await expect(row).toHaveAttribute('aria-expanded', 'false')
    // 键盘：↵ 展开、空格收起
    await row.focus()
    await page.keyboard.press('Enter')
    await expect(diff.locator('.cm-changedLine')).toHaveCount(3)
    await page.keyboard.press(' ')
    await expect(diff).toHaveCount(0)
    await row.click()
    await expect(diff.locator('.cm-changedLine')).toHaveCount(3)
    // 拷贝：这一版全文
    await card.getByRole('button', { name: '拷贝' }).click()
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('# 组会准备\n\n先讲三个方向。\n')
    // 打开这篇：中间开这篇
    await card.getByRole('button', { name: '打开这篇' }).click()
    await expect(tabOn(page)).toHaveText('组会准备')

    // 2. 改一篇：第 20 行改了、末尾加一行；默认收起，点开后改的淡绿淡红，没改的折起，限高里能滚
    const next = LONG.replace('第20行：没改的字。', '第20行：AI 改过的字。') + '最后加的一行。\n'
    const src = join(scratch, 'next.md')
    writeFileSync(src, next)
    await send(page, `整篇改写「随手记.md」照「${src}」`)
    msg = await answered(page)
    card = msg.getByTestId('ai-change')
    await expect(card.locator('.hd .tot')).toHaveText('+2−1')
    await expect(card.locator('.fs')).toHaveText(['修改「随手记」一节'])
    diff = card.getByTestId('ai-change-diff')
    await expect(diff).toHaveCount(0)
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      await card.scrollIntoViewIfNeeded()
      await chat(page).screenshot({ path: join(SHOTS, '改一篇-收起.png') })
    }
    // 点文件行下面那句也展开；展开后那句在顶上一条左边，同一句
    await card.locator('.fs').click()
    await expect(diff.locator('.fx-bar')).toContainText('修改「随手记」一节')
    await expect(diff.locator('.cm-changedLine', { hasText: '第20行：AI 改过的字。' })).toHaveCount(1)
    await expect(diff.locator('.cm-deletedChunk', { hasText: '第20行：没改的字。' })).toHaveCount(1)
    await expect(diff.locator('.cm-changedLine', { hasText: '最后加的一行。' })).toHaveCount(1)
    await expect(diff.locator('.cm-collapsedLines').first()).toContainText(/展开 \d+ 行未修改内容/)
    await expect(diff.locator('.cm-content')).not.toContainText('第5行：没改的字。')
    // 限高：卡片里的改动框不超过 280
    expect((await diff.locator('.fx-scroll').boundingBox())!.height).toBeLessThanOrEqual(281)
    if (SHOTS) {
      await diff.scrollIntoViewIfNeeded()
      await chat(page).screenshot({ path: join(SHOTS, '改一篇-展开.png') })
    }
    // 点「展开没改的 N 行」，第 5 行露出来
    await diff.locator('.cm-collapsedLines').first().click()
    await expect(diff.locator('.cm-content')).toContainText('第5行：没改的字。')

    // 3. 改名连带改了另一篇：两个文件都默认收起，各露一句；点「旅行.md」那行就地展开看到改的链接，再点收起
    await send(page, '把「冰岛.md」改名为「冰岛自驾」')
    msg = await answered(page)
    card = msg.getByTestId('ai-change')
    await expect(card.locator('.hd')).toContainText('已修改 2 个文件')
    await expect(card.getByTestId('ai-change-diff')).toHaveCount(0)
    await expect(card.locator('.fr button[aria-expanded="false"]')).toHaveCount(2)
    // 改名那篇写改名后标题怎么跟着改（同梦游那条的说法），跟着换了双链的那篇写哪段的 [[旧名]] 换成了什么
    await expect(card.locator('.fs')).toHaveText(['标题添加「自驾」', '「旅行」一节的 [[冰岛]] 改为 [[冰岛自驾]]'])
    if (SHOTS) await chat(page).screenshot({ path: join(SHOTS, '两个文件-收起.png') })
    const trip = card.getByRole('button', { name: '展开改动：旅行.md' })
    await trip.click()
    diff = card.getByTestId('ai-change-diff')
    await expect(diff.locator('.cm-changedLine', { hasText: '见 [[冰岛自驾]]。' })).toHaveCount(1)
    await expect(diff.locator('.cm-deletedChunk', { hasText: '见 [[冰岛]]。' })).toHaveCount(1)
    // 对比就在「旅行.md」这一行下面：另一行收着、它那句还在
    await expect(card.locator('.fi').filter({ hasText: '旅行.md' }).getByTestId('ai-change-diff')).toHaveCount(1)
    await expect(card.locator('.fs')).toHaveCount(1)
    if (SHOTS) await chat(page).screenshot({ path: join(SHOTS, '两个文件-点开一个.png') })
    await card.getByRole('button', { name: '收起改动：旅行.md' }).click()
    await expect(card.getByTestId('ai-change-diff')).toHaveCount(0)
    await expect(card.locator('.fs')).toHaveCount(2)
    // 改名那行也能点开：开头的「# 冰岛」跟着改成了「# 冰岛自驾」
    await card.getByRole('button', { name: '展开改动：冰岛自驾.md' }).click()
    await expect(card.getByTestId('ai-change-diff')).toHaveCount(1)
    await expect(card.getByTestId('ai-change-diff').locator('.cm-changedLine', { hasText: '# 冰岛自驾' })).toHaveCount(1)
  } finally {
    await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), saved)
    await run.close()
  }
})
