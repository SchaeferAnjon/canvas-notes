/**
 * 梦游对照复审（2026-11-24，设计复审没过的 6 条），都是真点：
 * task-k0v8u 起报告照收件箱排：词条那条中间是「预览」（建好的样子），补双链那条正文是改前改后、「完整差异」点开是历史那一套；
 * 下面 ②③⑥ 的对比在「完整差异」和历史里点收下的那次提交上测。
 * ① 「可以建的词条页」只是提醒、没有提交：（旧）中间两篇整篇并排 →（新）预览里提到它的几篇各一节，不按字比、不写「改了 N 处」；
 * ② 合一里删掉的行画成文档样子（不露「## 」「**」），历史「文档」看法也一样；
 * ③ 并排两栏同一行两边顶差 ≤ 1px（长文的在 dream-scroll-perf）；
 * ④ 左栏小卡里没有空格的长文件名不撑出横向滚动条；
 * ⑤ 词条页那条中间和小卡都是「不要 · 建词条页」（和别的条目同一套收不收），小卡里不再写「为什么」；中间点「不要」两边一起变成已丢掉，撤回回来；
 * 设计复审第二轮：提到它的三篇都看得到（中间一排、小卡一篇一行，点了右边换成那篇），淡底的说明在抬头下面第一行；
 * ⑥ 两列抬头的字和文件条的图标左边齐。
 * 给了 CN_SHOTS（目录）时顺便截交付图：薄荷、深湖（CN_SHOT_SKIN 只截一套），宽窗口并排 / 合一，窄窗口（中间窄于 900）合一。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { acts, launch, type Running } from './app'
import { BOOK, LIST, prepareReview, REVIEW_VAULT } from './fixtures/dream-review'

const DIR = process.env.CN_SHOTS
const SKINS = (['mint', 'petrol'] as const).filter((s) => !process.env.CN_SHOT_SKIN || process.env.CN_SHOT_SKIN === s)

async function shot(run: Running, name: string) {
  if (!DIR) return
  await run.page.waitForTimeout(450)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR, `${name}.png`), Buffer.from(b64, 'base64'))
}

/** 并排时两边都有、都没改、只出现一次的行，两边顶差最大多少 px */
async function alignGap(page: Page): Promise<{ worst: number; pairs: number }> {
  return page.evaluate(() => {
    const sc = document.querySelector('[data-testid="dream-tab"]:not([hidden]) [data-testid="dream-scroll"]')!
    const lines = (s: 'a' | 'b') => {
      const m = new Map<string, HTMLElement | null>()
      for (const l of sc.querySelectorAll<HTMLElement>(`.cm-merge-${s} .cm-content > .cm-line:not(.cm-changedLine)`)) {
        const t = l.textContent ?? ''
        if (t.trim().length >= 4) m.set(t, m.has(t) ? null : l)
      }
      return m
    }
    const b = lines('b')
    let worst = 0
    let pairs = 0
    for (const [t, la] of lines('a')) {
      const lb = b.get(t)
      if (!la || !lb) continue
      pairs++
      worst = Math.max(worst, Math.abs(la.getBoundingClientRect().top - lb.getBoundingClientRect().top))
    }
    return { worst, pairs }
  })
}

/** 两列抬头第一个字的左边、文件条图标的左边（屏幕上的 x） */
async function headLefts(page: Page): Promise<{ cols: number; icon: number; name: number }> {
  return page.evaluate(() => {
    const t = document.querySelector('[data-testid="dream-tab"]:not([hidden])')!
    const textLeft = (el: Element) => {
      const r = document.createRange()
      const n = [...el.childNodes].find((c) => c.nodeType === 3 && c.nodeValue!.trim()) ?? el.firstChild!
      r.setStart(n, 0)
      r.setEnd(n, 1)
      return r.getBoundingClientRect().left
    }
    const fbar = t.querySelector('[data-testid="dream-fbar"]')!
    return {
      cols: textLeft(t.querySelector('.dv-cols > span')!),
      icon: fbar.querySelector('svg, .ci')!.getBoundingClientRect().left,
      name: textLeft(fbar.querySelector('.nm')!),
    }
  })
}

for (const skin of SKINS) {
  test(`梦游对照复审 6 条（${skin === 'mint' ? '薄荷' : '深湖'}）`, async () => {
    test.skip(!DIR && skin !== 'mint', '不截图时只跑一套')
    test.setTimeout(240_000)
    if (DIR) mkdirSync(DIR, { recursive: true })
    const run = await launch(REVIEW_VAULT, {}, (vault) => {
      prepareReview(vault)
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b', winBg: 'aurora' } }))
    })
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1600, 900))
      await page.getByTestId('dream-card').getByRole('button', { name: '查看报告' }).click()
      const panel = page.getByRole('complementary', { name: '梦游报告' })
      const item = (s: string) => panel.getByTestId('dream-item').filter({ hasText: s })
      const t = page.locator('[data-testid="dream-tab"]:not([hidden])')

      // ① 词条页那条（task-k0v8u 照收件箱）：中间是「预览」，建好的样子：标题、AI 一句、提到它的三篇各一节；没有文件条、没有「改了 N 处」、没有红绿
      await item('《动手学深度学习》').click()
      const pv = t.getByTestId('dream-entry-preview')
      await expect(pv.locator('.pt')).toHaveText('《动手学深度学习》')
      await expect(pv.locator('h2')).toHaveText([/^YitingWei_2026_J52_SAGE_stress_workload_JBHI_reading_notes_v3_final/, /^学习笔记：动手学深度学习/, /^深度学习入门书单/])
      await expect(t.getByTestId('dream-fbar')).toHaveCount(0)
      await expect(t).not.toContainText(/改了\s*\d+\s*处/)
      await expect(t.locator('.cm-changedLine, .cm-changedText, .cm-deletedChunk')).toHaveCount(0)
      // ⑤ 和别的条目同一套收不收：丢掉（无边框）在左、创建词条在右，实心；没有「知道了」；左栏没有展开小卡；AI 一句在正文里
      const head = t.getByTestId('dream-head')
      await expect(head.getByTestId('dream-change-bar').getByRole('button')).toHaveText(['丢掉', '创建词条'])
      await expect(head.getByTestId('dream-change-bar').locator('[data-act="accept"]')).toHaveClass(/solid/)
      await expect(head.getByRole('button', { name: '知道了' })).toHaveCount(0)
      await expect(panel.getByTestId('dream-detail')).toHaveCount(0)
      await expect(t.getByTestId('dream-ai').first()).toContainText('点「建词条页」才建')
      // ④ 左栏长名字不撑出横向滚动条
      const over = await panel.locator('.dlist').evaluate((el) => el.scrollWidth - el.clientWidth)
      expect(over).toBeLessThanOrEqual(0)
      await shot(run, `01-词条预览-${skin}`)

      // 补双链那条（真有提交）：正文是改前改后，「完整差异」点开是历史那一套（合一）
      await item('卷积神经网络').click()
      await expect(t.getByTestId('dream-own')).toBeVisible()
      await expect(t.getByTestId('dream-own').locator('.new u').first()).toBeVisible()
      await t.getByTestId('dream-whole').click()
      const whole = t.getByTestId('dream-whole-diff')
      // 「完整差异」照历史那一套记着的看法（默认并排）；差异头上换成合一
      await t.getByTestId('dream-diff-tools').getByRole('tab', { name: '合一' }).click()
      // ② 合一：删掉的标题、整段画成文档样子（标题是标题，不露「## 」「**」），删掉的字照旧深红
      await expect(whole.locator('.cm-deletedChunk').first()).toBeVisible()
      await expect(whole.locator('.cm-deletedChunk .dv-deldoc').first()).toBeVisible()
      await expect(whole.locator('.cm-deletedChunk .cm-h2').filter({ hasText: '读到哪了' })).toBeVisible()
      for (const s of await whole.locator('.cm-deletedChunk').allInnerTexts()) {
        expect(s).not.toMatch(/^#+ /m)
        expect(s).not.toContain('**')
      }
      await shot(run, `02-补双链完整差异-${skin}`)
      // 换回并排（看法记着，下面历史里那一次照并排看）
      await t.getByTestId('dream-diff-tools').getByRole('tab', { name: '并排' }).click()

      // 收下它，历史里点这次提交：照旧是对比（文件条、两列），⑥ 两列抬头的字和文件条图标左边齐；③ 并排两栏对齐
      await head.getByRole('button', { name: '收下', exact: true }).click()
      await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
      await page.keyboard.press('Meta+y')
      const hist0 = page.getByRole('complementary', { name: '历史' })
      await hist0.locator('.commit, [data-testid="commit"]').first().click()
      await hist0.getByText(BOOK.split('/').pop()!.replace(/\.md$/, '')).first().click()
      await expect(t.getByTestId('dream-hist')).toBeVisible()
      // 收起历史栏：中间宽回 900 以上，照旧并排
      await page.keyboard.press('Meta+y')
      await expect(hist0).toHaveCount(0)
      await expect(t.getByTestId('dream-fbar')).toContainText('学习笔记：动手学深度学习')
      await expect(acts(page).getByRole('tab', { name: '并排' })).toHaveAttribute('aria-selected', 'true')
      await expect(t.locator('.cm-merge-b .cm-changedLine').first()).toBeVisible()
      await page.waitForTimeout(300)
      const x = await headLefts(page)
      expect(Math.abs(x.cols - x.icon), JSON.stringify(x)).toBeLessThanOrEqual(1)
      const gap = await alignGap(page)
      expect(gap.pairs).toBeGreaterThan(3)
      expect(gap.worst).toBeLessThanOrEqual(1)
      await shot(run, `03-历史里收下那次并排-${skin}`)

      // ② 合一：删掉的那几行一样是文档样子
      await acts(page).getByRole('tab', { name: '合一' }).click()
      await expect(t.locator('.cm-deletedChunk .dv-deldoc').first()).toBeVisible()
      await expect(t.locator('.cm-deletedChunk .cm-h2').filter({ hasText: '第 6 章 · 卷积' })).toBeVisible()
      await expect(t.locator('.cm-deletedChunk .cm-deletedText').first()).toBeVisible()

      // 中间窄于 900：自动合一，删掉的那几行一样是文档样子
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1180, 900))
      await expect(t).toHaveClass(/narrow/)
      await expect(t.locator('.dv-diff.dv-unified .cm-deletedChunk .dv-deldoc').first()).toBeVisible()
      await shot(run, `04-窄于900合一-${skin}`)
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1600, 900))
      await expect(t).not.toHaveClass(/narrow/)

      // ② 历史「文档」看法合一：书单那次提交，删掉的一级标题、整行也是文档样子
      await page.keyboard.press('Meta+y')
      const hist = hist0
      await expect(hist).toBeVisible()
      await hist.locator('.commit, [data-testid="commit"]').filter({ hasText: '书单换成 2026 版' }).first().click()
      await hist.getByText(LIST.split('/').pop()!.replace(/\.md$/, '')).first().click()
      const dv = page.locator('[data-testid="diff-tab"]:not([hidden])')
      await expect(dv).toBeVisible()
      await expect(acts(page).getByRole('tab', { name: '文档' })).toHaveAttribute('aria-selected', 'true')
      await acts(page).getByRole('tab', { name: '合一' }).click()
      await expect(dv.locator('.cm-deletedChunk .dv-deldoc').first()).toBeVisible()
      await expect(dv.locator('.cm-deletedChunk .cm-h1').filter({ hasText: '深度学习入门书单' })).toBeVisible()
      for (const s of await dv.locator('.cm-deletedChunk').allInnerTexts()) expect(s).not.toMatch(/^# /m)
      // 源码看法照旧露源码
      await acts(page).getByRole('tab', { name: '源码' }).click()
      await expect(dv.locator('.cm-deletedChunk').first()).toContainText('# 深度学习入门书单')
      await expect(dv.locator('.cm-deletedChunk .dv-deldoc')).toHaveCount(0)
      await acts(page).getByRole('tab', { name: '文档' }).click()
      await shot(run, `05-历史文档合一-${skin}`)

      // ⑤ 回到词条页那条，中间点「丢掉」：头上变成已丢掉，左栏收进「已处理」；撤回回来（放最后：底栏的提示不进上面的图）
      await item('《动手学深度学习》').click()
      await head.getByRole('button', { name: '丢掉' }).click()
      await expect(head.getByTestId('dream-state')).toContainText('已丢掉')
      await expect(item('《动手学深度学习》')).toHaveCount(0)
      await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 2')
      await head.getByRole('button', { name: '撤销' }).click()
      await expect(head.getByTestId('dream-change-bar')).toBeVisible()
      await expect(item('《动手学深度学习》')).toHaveCount(1)
    } finally {
      await run.close()
    }
  })
}
