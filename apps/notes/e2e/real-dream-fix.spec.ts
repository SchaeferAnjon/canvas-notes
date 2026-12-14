/**
 * 梦游预览和失效链接：用本机登录的真 AI 梦游一次（自造的样本库，同 dream-fix.spec.ts），在真跑出来的报告里像用户那样走一遍：
 * 失效链接那组有没有报出来、点开看那篇；报告里的链接按住 ⌘ 悬停、左键点，弹的是不是同一个浮窗、淡底条框没框住那一段。
 * 要联网、花一点额度，平时跳过：
 *   env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" CN_REAL_AI=1 npx playwright test e2e/real-dream-fix.spec.ts
 * （在 Claude Code 的终端里跑要像上面这样去掉父会话的 CLAUDE_* 环境变量）。梦游用 Claude Code · Sonnet · Low；截图在 CN_SHOTS（给了的话）。
 * 测试模式（窗口不上屏）、临时库、临时设置目录；不设 CN_AI_FAKE。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, type Running } from './app'
import { AURORA, AURORA_MD, DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'

test.skip(!process.env.CN_REAL_AI, '真 AI 才跑：CN_REAL_AI=1')
test.setTimeout(20 * 60_000)

const SHOTS = process.env.CN_SHOTS
const NOTE_NAME = 'YitingWei_2026_C72_BST-GATNet_driver_stress_EMBC 笔记'
const ANCHOR = `[[${NOTE_NAME}#第 3 页 · 每一步的数据形状|数据形状]]`
const BROKEN_MD = [
  '# 冰岛地理',
  '',
  '![[Geography of Iceland]]',
  '',
  '看 [[没写的那篇|别名]]，再看 [[也没有#某一段]] 和 [[还是没有^b8]]。',
  '',
  `韩文名字：[[${'없는 노트'.normalize('NFD')}]]`,
  '',
  `库里有的：[[极光预报]]、${ANCHOR}。`,
  '',
].join('\n')
const VAULT = { ...DREAM2_VAULT, [AURORA]: AURORA_MD + `\n相关：${ANCHOR}\n`, '课程/冰岛地理.md': BROKEN_MD }

async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(b64, 'base64'))
}

const layer = (page: Page, depth: number) => page.locator(`.pk[data-depth="${depth}"]`)

/** 淡底条上下沿和亮着的第一行、最后一行对齐 */
async function barFits(page: Page) {
  const l = layer(page, 0)
  const hit = l.locator('.cm-line.pk-hit')
  await expect(hit.first()).toContainText('第 3 页 · 每一步的数据形状')
  await expect
    .poll(async () => {
      const bar = (await l.locator('.pk-hitbar').boundingBox())!
      const a = (await hit.first().boundingBox())!
      const z = (await hit.last().boundingBox())!
      return [Math.round(bar.y - a.y) || 0, Math.round(bar.y + bar.height - (z.y + z.height)) || 0]
    })
    .toEqual([0, 0])
}

/** 按住 ⌘ 悬停、再左键点同一个链接：弹的是同一个浮窗（标题 title）；anchor：链到一节的，淡底条要框住那一段 */
async function hoverAndClick(run: Running, link: Locator, tag: string, title = NOTE_NAME, anchor = true) {
  const { page } = run
  await link.scrollIntoViewIfNeeded()
  await link.hover()
  await page.keyboard.down('Meta')
  await expect(layer(page, 0).locator('.pk-t')).toHaveText(title, { timeout: 10_000 })
  if (anchor) await barFits(page)
  await page.keyboard.up('Meta')
  await shot(run, `${tag}-悬停`)
  await page.keyboard.press('Escape')
  await expect(layer(page, 0)).toHaveCount(0)
  await link.click()
  await expect(layer(page, 0).locator('.pk-t')).toHaveText(title)
  await expect(layer(page, 0).locator('.pk-head button')).toHaveText(['打开 ⌘点'])
  await expect(page.getByRole('dialog', { name: '引用' })).toHaveCount(0)
  if (anchor) await barFits(page)
  await shot(run, `${tag}-左键点`)
  await link.click()
  await expect(layer(page, 0)).toHaveCount(0)
}

test('真 AI 梦游一次：失效链接报出来；报告里的链接悬停、左键点是同一个浮窗、淡底条框住那一段', async () => {
  const run = await launch(VAULT, { CN_AI_MODEL: 'sonnet' }, (vault) => {
    prepareDream2(vault)
    const ai = join(dirname(vault), 'user-data', 'ai')
    mkdirSync(ai, { recursive: true })
    const pick = { engine: 'claude', model: 'sonnet', effort: 'low' }
    writeFileSync(join(ai, 'settings.json'), JSON.stringify({ engine: 'claude', prefs: { default: pick, features: { dream: pick, chat: pick, quick: pick } } }))
  })
  const { page } = run
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
    const card = page.getByTestId('dream-card')
    await card.getByRole('button', { name: '立即梦游' }).click()
    await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 15 * 60_000 })
    const report = (await page.evaluate(() => window.cn.dreamReport()))!
    console.log('梦游出来的：\n' + report.items.map((i) => `${i.group}|${i.title}|${i.sub}|${i.by ?? ''}`).join('\n'))
    console.log('说明：' + report.notes.join('；'))
    expect(report.notes.filter((n) => /没答完|没登录|出错/.test(n)), 'AI 没答完').toEqual([])
    await card.getByRole('button', { name: '查看报告' }).click()
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    const dt = page.locator('[data-testid="dream-tab"]:not([hidden])')

    // 失效链接：报出来了，五处都在，库里有的没报
    const broken = report.items.filter((i) => i.group === 'broken')
    console.log('失效链接：' + JSON.stringify(broken.map((b) => ({ title: b.title, links: b.broken }))))
    expect(broken.map((b) => b.title)).toEqual(['冰岛地理'])
    expect(broken[0]!.broken!.map((b) => b.name)).toEqual(['Geography of Iceland', '没写的那篇', '也没有', '还是没有', '없는 노트'.normalize('NFC')])
    const it = panel.getByTestId('dream-item').filter({ hasText: '冰岛地理' }).filter({ hasText: 'Geography of Iceland' })
    await it.click()
    await expect(dt.getByTestId('dream-broken')).toBeVisible()
    await shot(run, 'real-1-失效链接')
    // 那篇里库里有的那个链接：悬停、左键点
    await hoverAndClick(run, dt.getByTestId('dream-broken').locator('.cm-wikilink', { hasText: '数据形状' }), 'real-2-失效链接那篇里')
    // 库里没有的那个：左键点，浮窗照实说
    await dt.getByTestId('dream-broken').locator('.cm-wikilink[data-target="没写的那篇"]').click()
    await expect(layer(page, 0)).toContainText('库中未找到此笔记')
    await page.keyboard.press('Escape')

    // 真 AI 这次报告里露出「相关：…数据形状」那一行的条目（复查旧「相关：」、归类挪动「极光」……），在对照里悬停、左键点
    let done = false
    for (const i of report.items.filter((x) => x.files.some((f) => /极光/.test(f)) && x.group !== 'broken')) {
      await panel.getByTestId('dream-item').filter({ hasText: i.title }).filter({ hasText: i.sub.slice(0, 12) }).first().click()
      await page.waitForTimeout(1500)
      const link = dt.locator('.cm-merge-a .cm-wikilink, .cm-merge-b .cm-wikilink').filter({ hasText: '数据形状' })
      if (!(await link.count())) continue
      console.log(`对照里走一遍：${i.group}|${i.title}|${i.sub}`)
      await hoverAndClick(run, link.first(), 'real-3-对照里')
      done = true
      break
    }
    if (!done) console.log('这次报告的对照里没露出「数据形状」那一行')
    // 真 AI 自己补的双链（补上的 / 拿不准的）：对照里悬停、左键点
    const ai = report.items.find((x) => (x.group === 'link' || x.group === 'unsure') && /↔ \[\[/.test(x.sub))
    if (ai) {
      const target = /↔ \[\[([^\]]+)\]\]/.exec(ai.sub)![1]!
      await panel.getByTestId('dream-item').filter({ hasText: ai.title }).filter({ hasText: ai.sub.slice(0, 12) }).first().click()
      await page.waitForTimeout(1500)
      const l = dt.locator('.cm-merge-b .cm-wikilink').filter({ hasText: target })
      console.log(`AI 补的双链：${ai.group}|${ai.title}|${ai.sub}`)
      await hoverAndClick(run, l.first(), 'real-4-AI补的双链', target, false)
    }
  } finally {
    await run.close()
  }
})
