/**
 * 梦游预览和失效链接：交付页的改前改后截图（自造的样本库，同 dream-fix.spec.ts）。改前那一版和改后这一版跑同一个文件：
 * CN_SHOTS_DIR=<放图的文件夹> CN_SHOTS_TAG=修前|修后（图的左上角标出来，用户 2026-11-26「以后给我的图上都要加上修前和修后」）。
 * 没给 CN_SHOTS_DIR 不跑。窗口不上屏（CN_E2E=1），假 AI（CN_AI_FAKE=1）。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { acts, launch, leftView, openNote, pane } from './app'
import { AURORA, AURORA_MD, DREAM2_VAULT, prepareDream2 } from './fixtures/dream2'

const DIR = process.env.CN_SHOTS_DIR
const TAG = process.env.CN_SHOTS_TAG ?? '修后'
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
  '库里有的：[[极光预报]]、[[冰岛行程#记下的时刻]]。',
  '',
].join('\n')
const VAULT = {
  ...DREAM2_VAULT,
  [AURORA]: AURORA_MD + `\n相关：${ANCHOR}\n`,
  '课程/小论文计划.md': '# 小论文计划\n\n## 先读哪几篇\n\n先看 **SAGE** 那篇，再看 C72。\n\n> [!note] 提示\n> 留一被试比随机划分低 11 个点。\n',
  '课程/读论文白板.md': ['# 读论文白板', '', '## 方法', '', '<!-- card id=c7 -->', '**LOSO 评估**', '另见 [[小论文计划]]。', ''].join('\n'),
  '课程/冰岛地理.md': BROKEN_MD,
}

/** 交付页上画框用：这几样东西在窗口里的位置（CSS 像素，没有的不写） */
const MARKS: Record<string, string> = {
  peek: '.pk',
  bar: '.pk-hitbar',
  hit: '.pk .cm-line.pk-hit',
  card: '[role="dialog"][aria-label="引用"]',
  link: '[data-testid="dream-tab"]:not([hidden]) .cm-merge-b .cm-wikilink[data-target^="YitingWei"]',
  broken: '[data-testid="dream-detail"]',
  brokenView: '[data-testid="dream-broken"]',
  panel: 'aside[aria-label="梦游报告"]',
  boardLink: '[data-testid="doc-board"] a.cite',
}

/** 图的左上角标「修前」「修后」，再截整个窗口；框的位置另存一份 json */
async function shot(page: Page, name: string) {
  const rects = await page.evaluate((marks) => {
    const out: Record<string, number[]> = {}
    for (const [k, sel] of Object.entries(marks)) {
      const els = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length)
      if (!els.length) continue
      const rs = els.map((e) => e.getBoundingClientRect())
      const x = Math.min(...rs.map((r) => r.left))
      const y = Math.min(...rs.map((r) => r.top))
      out[k] = [x, y, Math.max(...rs.map((r) => r.right)) - x, Math.max(...rs.map((r) => r.bottom)) - y].map(Math.round)
    }
    return out
  }, MARKS)
  writeFileSync(join(DIR!, `${name}.json`), JSON.stringify(rects))
  await page.evaluate((tag) => {
    document.getElementById('cn-shot-tag')?.remove()
    const el = document.createElement('div')
    el.id = 'cn-shot-tag'
    el.textContent = tag
    el.style.cssText = `position:fixed;left:84px;top:8px;z-index:99999;padding:4px 14px;border-radius:8px;font:600 20px/28px -apple-system,sans-serif;color:#fff;background:${tag === '修前' ? '#c2410c' : '#15803d'};box-shadow:0 2px 8px rgba(0,0,0,.25);pointer-events:none`
    document.body.appendChild(el)
  }, TAG)
  await page.screenshot({ path: join(DIR!, `${name}.png`) })
  await page.evaluate(() => document.getElementById('cn-shot-tag')?.remove())
}

async function blank(page: Page) {
  const b = (await pane(page).boundingBox())!
  await page.mouse.click(b.x + 12, b.y + b.height - 12)
}

test('改前改后截图', async () => {
  test.skip(!DIR, '没给 CN_SHOTS_DIR')
  test.setTimeout(180_000)
  mkdirSync(DIR!, { recursive: true })
  const run = await launch(VAULT, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page } = run
  try {
    const card = page.getByTestId('dream-card')
    await card.getByRole('button', { name: '立即梦游' }).click()
    await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
    await card.getByRole('button', { name: '查看报告' }).click()
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    await panel.getByTestId('dream-item').filter({ hasText: '↔ [[极光预报]]' }).click()
    const dtab = page.locator('[data-testid="dream-tab"]:not([hidden])')
    const link = dtab.locator('.cm-merge-b .cm-wikilink', { hasText: '数据形状' })
    await expect(link).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(1200)

    // 1. 按住 ⌘ 悬停
    await link.hover()
    await page.keyboard.down('Meta')
    await expect(page.locator('.pk').first()).toBeVisible()
    await page.waitForTimeout(800)
    await page.keyboard.up('Meta')
    await page.mouse.move(5, 5)
    await page.waitForTimeout(300)
    await shot(page, '1-悬停预览')
    await blank(page)

    // 2. 左键点同一个链接
    await link.click()
    await page.waitForTimeout(1000)
    await shot(page, '2-左键点开')
    await page.keyboard.press('Escape')
    await blank(page)

    // 3. 梦游报告里的失效链接：左栏滚到底下几组，有这一条就点开
    const broken = panel.getByTestId('dream-item').filter({ hasText: '冰岛地理' })
    if (await broken.count()) {
      await broken.click()
      await expect(dtab.getByTestId('dream-broken')).toBeVisible()
      await page.waitForTimeout(800)
    } else {
      // 改前没有这一组：左栏滚到最底下（可能重复、本周小结那几组），中间开同一篇笔记，链接照样指着库里没有的
      await panel.locator('.dlist, [data-testid="dream-list"]').first().evaluate((el) => (el.scrollTop = el.scrollHeight)).catch(() => {})
      await panel.getByTestId('dream-item').last().scrollIntoViewIfNeeded()
      await page.waitForTimeout(500)
    }
    await shot(page, '3-失效链接')

    // 4. 白板卡里左键点链接
    await leftView(page, '最近')
    await openNote(page, '读论文白板')
    await acts(page).getByRole('tab', { name: '白板' }).click()
    const board = pane(page).getByTestId('doc-board')
    await expect(board).toBeVisible()
    await board.locator('a.cite', { hasText: '小论文计划' }).click()
    await page.waitForTimeout(1000)
    await shot(page, '4-白板卡左键点开')
  } finally {
    await run.close()
  }
})
