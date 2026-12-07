/**
 * 改动卡默认收起（task-k7jiu）的截图：天青（浅）、深湖（深）两套，B 浮岛书桌，窗口内容 1440×900，假 AI。
 * 同一次改动截「默认」和「点开以后」：改一篇（组会准备「这周要讲的」那段）、改名连带改两篇；另截悬停、新建一篇、那句换 --t2 的样子。
 * 只在给了 CN_SHOTS（目录）时跑；文件名 <one|two>-<default|open>-<sky|petrol>.png、two-hover、two-default-t2、new-default，整窗 full-<skin>.png。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote } from './app'

const DIR = process.env.CN_SHOTS
test.skip(!DIR, '只在截图时跑（CN_SHOTS=目录）')
test.describe.configure({ mode: 'serial' })

const DOC = '# 组会准备\n\n## 上周做了什么\n\n读完了残差网络那篇。\n\n## 要问导师的\n\n数据集要不要换。\n\n## 这周要讲的\n\n补一句。\n'
const NEXT = DOC.replace('补一句。\n', '先讲残差连接为什么能训得深。\n\n再讲实验设置和下周计划。\n')
const files = {
  '写作/组会准备.md': DOC,
  '旅行.md': '# 旅行\n\n见 [[冰岛]]。\n',
  '冰岛.md': '# 冰岛\n\n极光。\n',
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function send(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
  await expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 20_000 })
  return chat(page).getByTestId('ai-msg').last().getByTestId('ai-change')
}

/** 截右栏 AI 对话；旁边存一份改动卡在图里的框（CSS 像素，交付页画红框用） */
async function shot(page: Page, name: string, card: Locator) {
  await page.waitForTimeout(500)
  await chat(page).screenshot({ path: join(DIR!, `${name}.png`) })
  const p = (await chat(page).boundingBox())!
  const c = (await card.boundingBox())!
  writeFileSync(join(DIR!, `${name}.json`), JSON.stringify({ w: p.width, h: p.height, card: { x: c.x - p.x, y: c.y - p.y, w: c.width, h: c.height } }))
}

let scratch: string
test.beforeAll(() => {
  mkdirSync(DIR!, { recursive: true })
  scratch = mkdtempSync(join(tmpdir(), 'cn-k7jiu-'))
})
test.afterAll(() => rmSync(scratch, { recursive: true, force: true }))

for (const skin of ['sky', 'petrol'] as const) {
  test(`改动卡默认和点开以后（${skin}）`, async () => {
    const run = await launch(files, { CN_AI_FAKE: '1' }, (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b', winBg: 'aurora' } }))
    })
    const { page, app } = run
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await openNote(page, '组会准备')
      await openAi(page)
      const src = join(scratch, `next-${skin}.md`)
      writeFileSync(src, NEXT)
      let card = await send(page, `整篇改写「写作/组会准备.md」照「${src}」`)
      await expect(card.locator('.hd')).toContainText('改了1个文件')
      await card.scrollIntoViewIfNeeded()
      await shot(page, `one-default-${skin}`, card)
      await page.screenshot({ path: join(DIR!, `full-${skin}.png`) })
      const row = card.getByRole('button', { name: /改动：写作\/组会准备\.md/ })
      if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
      await expect(card.getByTestId('ai-change-diff').locator('.cm-changedLine').first()).toBeVisible()
      await card.scrollIntoViewIfNeeded()
      await shot(page, `one-open-${skin}`, card)

      card = await send(page, '把「冰岛.md」改名为「冰岛自驾」')
      await expect(card.locator('.hd')).toContainText('改了2个文件')
      await card.scrollIntoViewIfNeeded()
      await shot(page, `two-default-${skin}`, card)
      // 要定的事：那句换成 --t2 是什么样（只在截图里临时换，软件里照旧 --t3）
      const t2 = await page.addStyleTag({ content: '.aichg .fs, .aichg .fx-bar { color: var(--t2) !important }' })
      await shot(page, `two-default-t2-${skin}`, card)
      await t2.evaluate((n) => (n as Element).remove())
      // 鼠标停在收起的「旅行.md」上：文件行和下面那句一起铺淡底
      await card.locator('.fi').filter({ hasText: '旅行.md' }).locator('.fs').hover()
      await shot(page, `two-hover-${skin}`, card)
      await page.mouse.move(5, 5)
      await card.getByRole('button', { name: '展开改动：旅行.md' }).click()
      await expect(card.getByTestId('ai-change-diff').locator('.cm-changedLine').first()).toBeVisible()
      await card.scrollIntoViewIfNeeded()
      await shot(page, `two-open-${skin}`, card)

      // 新建一篇：收起时只有文件行（「新」小标），不写那句
      card = await send(page, '新建一篇「周记」放到「」写上「本周读完两篇。」')
      await expect(card.locator('.hd')).toContainText('改了1个文件')
      await card.scrollIntoViewIfNeeded()
      await shot(page, `new-default-${skin}`, card)
    } finally {
      await run.close()
    }
  })
}
