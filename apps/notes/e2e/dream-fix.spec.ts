/**
 * 梦游预览和失效链接（0.5.15 补丁）。用户：「梦游里面的悬停预览感觉和其他地方的不一样……你能很明显地看到紫色的背景，它的位置很奇怪；
 * 他没有完整地选中文字……超链接，你鼠标左键，这里你是不能够展示出来格式的，我觉得鼠标左键这里和悬停预览用同一套吧」；
 * 「像这里这种失效链接，按理说应该会被找到，但是你发现这里没有被找到」（截图里「!Geography of Iceland」）。
 * - 浮窗里引到那段的淡底条：和那几行严丝合缝（以前目标那篇带属性表时整条往上错 26，盖着标题上面的空、漏掉最后一行）；
 * - 左键点链接：弹的就是 ⌘ 悬停那个浮窗（整篇有格式、那段亮着、头上只有「打开」），同一个链接再点一下收起；梦游对照、白板卡都一样；
 * - 梦游报告里有「失效链接」一组：![[x]]、[[x|别名]]、[[x#段]]、[[x^块]]、NFD 写法的名字都报，点了中间开那篇、那几行铺淡底。
 * 都是真点、真按键，窗口不上屏（CN_E2E=1），假 AI（CN_AI_FAKE=1），自造的临时库。
 */
import { expect, type Locator, type Page, test } from '@playwright/test'
import { acts, launch, openNote, pane } from './app'
import { AURORA, AURORA_MD, DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'

const NOTE_NAME = 'YitingWei_2026_C72_BST-GATNet_driver_stress_EMBC 笔记'
const ANCHOR = `[[${NOTE_NAME}#第 3 页 · 每一步的数据形状|数据形状]]`
const PLAN_MD = ['# 小论文计划', '', '先看 SAGE 那篇。', ''].join('\n')
const BOARD_MD = ['# 读论文白板', '', '## 方法', '', '<!-- card id=c7 -->', '**LOSO 评估**', '另见 [[小论文计划]]。', ''].join('\n')
/** 失效链接：每种写法各一处，外加库里有的几处（不该报） */
const BROKEN_MD = [
  '# 冰岛地理',
  '',
  '![[Geography of Iceland]]',
  '',
  '看 [[没写的那篇|别名]]，再看 [[也没有#某一段]] 和 [[还是没有^b8]]。',
  '',
  `韩文名字：[[${'없는 노트'.normalize('NFD')}]]`,
  '',
  '库里有的：[[极光预报]]、[[冰岛行程#记下的时刻]]、![[附件/视频/极光/封面.png]]、[[极光预报.md|大写]]。',
  '',
  '`[[行内代码里的不算]]`',
  '',
].join('\n')

const VAULT = {
  ...DREAM2_VAULT,
  [AURORA]: AURORA_MD + `\n相关：${ANCHOR}\n`,
  '写作/读书计划.md': `# 读书计划\n\n先读 ${ANCHOR}，再动手。\n`,
  '课程/小论文计划.md': PLAN_MD,
  '课程/读论文白板.md': BOARD_MD,
  '课程/冰岛地理.md': BROKEN_MD,
}

const layer = (page: Page, depth: number) => page.locator(`.pk[data-depth="${depth}"]`)
const dtab = (page: Page) => page.locator('[data-testid="dream-tab"]:not([hidden])')
const oldCard = (page: Page) => page.getByRole('dialog', { name: '引用' })

/** 浮窗里引到那段的淡底条：上下沿和亮着的第一行、最后一行对齐（差不过 1 像素），那几行是标题和下面那一行 */
async function barFits(page: Page, depth: number) {
  const l = layer(page, depth)
  const hit = l.locator('.cm-line.pk-hit')
  // 框整节（2026-11-27 用户看对比图选的）：从标题到下一个同级标题「第 4 页 · 结果」前，最后一行是这一节的小结
  await expect(hit.first()).toContainText('第 3 页 · 每一步的数据形状')
  await expect(hit.last()).toContainText('第 3 页的小结')
  await expect(hit.filter({ hasText: '第 3 页第 1 问的回答' })).toHaveCount(1)
  await expect(hit.filter({ hasText: '第 4 页' })).toHaveCount(0)
  await expect
    .poll(async () => {
      const bar = (await l.locator('.pk-hitbar').boundingBox())!
      const a = (await hit.first().boundingBox())!
      const z = (await hit.last().boundingBox())!
      // 上沿差、下沿差（像素，四舍五入）
      return [Math.round(bar.y - a.y) || 0, Math.round(bar.y + bar.height - (z.y + z.height)) || 0]
    })
    .toEqual([0, 0])
}

/** 浮窗贴着链接：在它下面（顶离链接底 6）或上面（底离链接顶 6） */
async function nextTo(page: Page, depth: number, link: Locator) {
  const p = (await layer(page, depth).boundingBox())!
  const r = (await link.boundingBox())!
  const below = Math.abs(p.y - (r.y + r.height + 6)) <= 1
  const above = Math.abs(p.y + p.height - (r.y - 6)) <= 1
  expect(below || above, `浮窗 ${JSON.stringify(p)} 没贴着链接 ${JSON.stringify(r)}`).toBe(true)
}

/** 左键点开的：就是 ⌘ 悬停那个浮窗，整篇有格式（标题、提示块照文档画），头上只有「打开」一颗按钮，旧的纯字小卡不出 */
async function samePeek(page: Page, title: string) {
  const l = layer(page, 0)
  await expect(l).toBeVisible()
  await expect(l.locator('.pk-t')).toHaveText(title)
  await expect(l.locator('.pk-head button')).toHaveCount(1)
  await expect(l.locator('.pk-open')).toContainText('打开')
  await expect(oldCard(page)).toHaveCount(0)
}

async function blank(page: Page) {
  const b = (await pane(page).boundingBox())!
  for (const [x, y] of [
    [b.x + 12, b.y + b.height - 12],
    [b.x + b.width - 12, b.y + b.height - 12],
  ] as const) {
    const free = await page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y)
      return !!el && !el.closest('.pk, .lk-card-host, a, .cm-wikilink, .cm-link')
    }, [x, y] as const)
    if (free) return page.mouse.click(x, y)
  }
  throw new Error('中间栏找不到空白处')
}

test('梦游对照里：⌘ 悬停和左键点同一个链接弹的是同一个浮窗，淡底条框住那一段；梦游报告报出失效链接', async () => {
  test.setTimeout(180_000)
  const run = await launch(VAULT, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page } = run
  try {
    const card = page.getByTestId('dream-card')
    await card.getByRole('button', { name: '立即梦游' }).click()
    await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
    await card.getByRole('button', { name: '查看报告' }).click()
    const panel = page.getByRole('complementary', { name: '梦游报告' })

    // ---- 一、悬停：浮窗贴着链接，淡底条和标题、下面那一行严丝合缝 ----
    // 双链一条（你那篇 → 极光预报）：中间「完整差异」点开是历史那一套对比，链接照样能点
    await panel.locator('[data-testid="dream-item"][data-group="link"]').filter({ has: page.locator('.to', { hasText: /^极光预报$/ }) }).first().click()
    await dtab(page).getByTestId('dream-whole').click()
    const link = dtab(page).getByTestId('dream-whole-diff').locator('.cm-wikilink', { hasText: '数据形状' }).first()
    await expect(link).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(1200)
    await link.hover()
    await page.keyboard.down('Meta')
    await expect(layer(page, 0).locator('.pk-t')).toHaveText(NOTE_NAME)
    await nextTo(page, 0, link)
    await barFits(page, 0)
    await page.keyboard.up('Meta')
    await blank(page)
    await expect(layer(page, 0)).toHaveCount(0)

    // ---- 二、左键点同一个链接：同一个浮窗，有格式、那段亮着、只有「打开」；再点一下收起 ----
    await link.click()
    await samePeek(page, NOTE_NAME)
    await expect(layer(page, 0).locator('.cm-line.cm-h2').first()).toBeVisible()
    await expect(layer(page, 0).locator('.cm-callout').first()).toBeVisible()
    await nextTo(page, 0, link)
    await barFits(page, 0)
    await link.click()
    await expect(layer(page, 0)).toHaveCount(0)
    // 点开以后点「打开」：中间开那一篇
    await link.click()
    await layer(page, 0).locator('.pk-open').click()
    await expect(page.getByTestId('tab-list').locator('.tab.on')).toContainText(NOTE_NAME.slice(0, 20))
    await expect(layer(page, 0)).toHaveCount(0)

    // ---- 三、失效链接一组：五种写法都报，库里有的、行内代码里的不报 ----
    await page.keyboard.press('Escape')
    const broken = panel.locator('[data-testid="dream-item"][data-group="broken"]').filter({ hasText: '冰岛地理' })
    await expect(broken).toHaveCount(1)
    await expect(panel.getByTestId('dream-group').filter({ hasText: '失效链接' })).toContainText('· 1')
    // 每一处（第几行、链接原样、名字）记在报告里：五种写法都报，库里有的、行内代码里的不报
    const links = (await page.evaluate(() => window.cn.dreamReport()))!.items.find((i) => i.group === 'broken')!.broken!
    expect(links.map((l) => l.name)).toEqual(['Geography of Iceland', '没写的那篇', '也没有', '还是没有', '없는 노트'.normalize('NFC')])
    expect(links[0]).toMatchObject({ line: 3, text: '![[Geography of Iceland]]' })
    expect(JSON.stringify(links)).not.toContain('极光预报')
    expect(JSON.stringify(links)).not.toContain('行内代码里的不算')
    await broken.click()
    // 中间：整篇，失效链接那几行铺淡底，只是提醒（只有「确认」）；AI 那一句说几处找不到
    const view = dtab(page).getByTestId('dream-broken')
    await expect(view).toBeVisible()
    await expect(view.locator('.cm-line.dv-mark')).toHaveCount(3)
    await expect(dtab(page).getByTestId('dream-head').getByTestId('dream-k')).toContainText('失效链接 · ')
    await expect(dtab(page).getByTestId('dream-ai')).toContainText('5 处链接找不到对应的笔记或附件')
    // 失效链接左键点开：同一个浮窗，写「库里没找到这一篇」
    await view.locator('.cm-wikilink[data-target="没写的那篇"]').first().click()
    await expect(layer(page, 0)).toContainText('库中未找到此笔记')
    await expect(oldCard(page)).toHaveCount(0)
    await blank(page)
    await expect(dtab(page).getByTestId('dream-change-bar').locator('[data-act="reject"]')).toHaveCount(0)
    await dtab(page).getByTestId('dream-head').getByRole('button', { name: '确认' }).click()
    await expect(broken).toHaveCount(0)
    await expect(panel.getByTestId('dream-done-head')).toContainText('已处理')
  } finally {
    await run.close()
  }
})

test('文档里 ⌘ 悬停、白板卡里左键点：淡底条对齐，点开的也是同一个浮窗', async () => {
  test.setTimeout(120_000)
  const run = await launch(VAULT, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page } = run
  try {
    // 文档（能改的那种）：⌘ 悬停，淡底条框住标题和下面那一行
    await openNote(page, '读书计划')
    const link = pane(page).locator('.cm-wikilink', { hasText: '数据形状' })
    await link.hover()
    await page.keyboard.down('Meta')
    await expect(layer(page, 0).locator('.pk-t')).toHaveText(NOTE_NAME)
    await barFits(page, 0)
    await page.keyboard.up('Meta')
    await blank(page)
    // 文档里左键点链接照旧是放光标，不弹浮窗（2026-11-27 用户看对比图选的）
    await link.click()
    await page.waitForTimeout(500)
    await expect(page.locator('.pk')).toHaveCount(0)

    // 文档切成的白板：卡里的 [[小论文计划]] 左键点 → 同一个浮窗；再点一下收起
    await openNote(page, '读论文白板')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board).toBeVisible()
    const cite = board.locator('a.cite', { hasText: '小论文计划' })
    await cite.click()
    await samePeek(page, '小论文计划')
    await expect(layer(page, 0).getByTestId('peek-doc')).toContainText('先看 SAGE 那篇。')
    await nextTo(page, 0, cite)
    await cite.click()
    await expect(layer(page, 0)).toHaveCount(0)
  } finally {
    await run.close()
  }
})
