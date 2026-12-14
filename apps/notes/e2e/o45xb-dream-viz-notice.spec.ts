/**
 * 梦游做好的可视化要让人知道（task-o45xb，用户：「其实我根本不知道它做出来了，也没提示」）。假 AI 梦游一晚，给同一份 PDF 的两处各做一张图，真点四处：
 * - 底栏「梦游可视化 · 2」：点开列表、点「打开」开那张图，看过的从列表里消失；
 * - 回到那份 PDF：顶上细条「梦游可视化 · 标题 · 第 N 页」，× 记成看过、「打开」开那张图；
 * - 图标栏「梦游报告」和文件树里那张图的小圆点：都看过就没有；
 * - 报告顶上的卡片：「打开」开图，「收下」= 留在原处、嵌进笔记那一页那一段，「丢掉」= HTML 移到废纸篓（Git 里一次删除，「最近删除」读得到）；
 * 收下后的笔记打开再保存文件不变。
 */
import { expect, type Page, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitStatus, launch, leftView, openNote, pane, tabOn } from './app'
import { dreamNight, git, HTML_A, HTML_B, NOTE, expandCourse, openPdfInTree, prepareVizNight, VIZ_FILES } from './fixtures/o45xb-viz'

const status = (page: Page) => page.getByTestId('dream-viz-status')
const dreamDot = (page: Page) => page.getByTestId('dream-dot')
const bar = (page: Page) => page.locator('.cslot:not([hidden]) [data-testid="dream-viz-bar"]')
const htmlTab = (page: Page) => page.frameLocator('.htmlpane:not([hidden]) [data-testid="html-frame"]').locator('h1')

test('task-o45xb 梦游做好的可视化：底栏、PDF 顶上细条、小圆点、报告卡片的打开 / 收下 / 丢掉', async () => {
  test.setTimeout(240_000)
  const run = await launch(VIZ_FILES, { CN_AI_FAKE: '1' }, (v) => prepareVizNight(v))
  const { page, vault, trash } = run
  try {
    await dreamNight(page)
    const report = (await page.evaluate(() => window.cn.dreamReport()))!
    const viz = report.items.filter((i) => i.group === 'viz')
    expect(viz.map((i) => i.files[0])).toEqual([HTML_A, HTML_B])
    expect(viz.map((i) => i.vizSrc?.page)).toEqual([5, 7])
    expect(report.items).toHaveLength(2)

    // ① 新的到处都看得到：底栏一项、图标栏小圆点、文件树里两张图的小圆点
    await expect(status(page)).toHaveText('梦游可视化 · 2')
    await expect(dreamDot(page)).toBeVisible()
    await leftView(page, '文件')
    const tree = page.locator('aside.side')
    await expandCourse(page)
    await expect(tree.getByTestId('ft-viz-new')).toHaveCount(2)

    // ② 底栏：点开列表，两行；打开第一张 → 中间开那张图（梦游分支上那份），列表少一行
    await status(page).click()
    const rows = page.getByTestId('dream-viz-row')
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toContainText('旋转矩阵 · 拖动角度看基向量')
    await expect(rows.first()).toContainText('第3讲 线性映射 · 第 5 页 · 问 4 轮')
    await rows.first().getByRole('button', { name: '打开' }).click()
    await expect(htmlTab(page)).toHaveText('第 5 页 · 拖动角度')
    await expect(status(page)).toHaveText('梦游可视化 · 1')
    await expect(tree.getByTestId('ft-viz-new')).toHaveCount(1)

    // ③ 回到那份 PDF：顶上细条写还没看的那张（第 7 页）；× 记成看过，几处一起消失
    await openPdfInTree(page)
    await expect(tabOn(page)).toContainText('第3讲 线性映射')
    await expect(bar(page)).toContainText('梦游可视化')
    await expect(bar(page)).toContainText('第 7 页')
    await bar(page).getByRole('button', { name: '关闭' }).click()
    await expect(bar(page)).toHaveCount(0)
    await expect(status(page)).toHaveCount(0)
    await expect(tree.getByTestId('ft-viz-new')).toHaveCount(0)
    await expect(dreamDot(page)).toHaveCount(0)

    // 本机记的「看过」清掉、重新载入：细条又出来（第 5 页那张在前），「打开」开那张图，细条换成下一张
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cn.dreamVizSeen.')).forEach((k) => localStorage.removeItem(k)))
    await page.reload()
    await expect(page.locator('.vault b')).toHaveText('测试库')
    await expect(status(page)).toHaveText('梦游可视化 · 2')
    await openPdfInTree(page)
    await expect(bar(page)).toContainText('第 5 页')
    await bar(page).getByRole('button', { name: '打开' }).click()
    await expect(htmlTab(page)).toHaveText('第 5 页 · 拖动角度')
    await expect(status(page)).toHaveText('梦游可视化 · 1')

    // ④ 报告顶上的卡片：两张，缩略图、为什么做、打开 · 丢掉 · 收下
    await leftView(page, '梦游报告')
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    const cards = panel.getByTestId('dream-viz-card')
    await expect(cards).toHaveCount(2)
    await expect(panel.getByTestId('dream-group').first()).toHaveText('＋可视化· 2')
    await expect(cards.nth(1)).toContainText('第3讲 线性映射 · 第 7 页 · 问 3 轮 · 仍未懂 1 次')
    await expect(cards.nth(1).getByTestId('dream-viz-new')).toBeVisible()
    await expect(cards.nth(0).getByTestId('dream-viz-new')).toHaveCount(0)
    await expect(cards.nth(1).locator('.vz-thumb iframe')).toHaveCount(1)
    await cards.nth(1).getByRole('button', { name: '打开' }).click()
    await expect(htmlTab(page)).toHaveText('第 7 页 · 拖动角度')
    await expect(status(page)).toHaveCount(0)
    await expect(cards.nth(1).getByTestId('dream-viz-new')).toHaveCount(0)

    // 收下第一张：留在课程文件夹，嵌进笔记第 5 页那一段末尾，一次提交
    await cards.nth(0).getByRole('button', { name: '收下' }).click()
    await expect.poll(() => existsSync(join(vault, HTML_A))).toBe(true)
    await expect(cards).toHaveCount(1)
    expect(readFileSync(join(vault, NOTE), 'utf8')).toContain('\n![可视化 · 旋转矩阵 · 拖动角度看基向量](旋转矩阵.html)\n')
    await expect.poll(() => gitStatus(vault)).toBe('')

    // 丢掉第二张：HTML 移到废纸篓（测试的废纸篓是临时文件夹），库里没有，Git 里一次删除（「最近删除」从这里读）
    await cards.nth(0).getByRole('button', { name: '丢掉' }).click()
    await expect(cards).toHaveCount(0)
    await expect.poll(() => readdirSync(trash).some((f) => f.endsWith('旋转矩阵 2.html'))).toBe(true)
    expect(existsSync(join(vault, HTML_B))).toBe(false)
    expect(git(vault, 'log', '--diff-filter=D', '--name-only', '--format=').trim()).toBe(HTML_B)
    await expect(page.getByTestId('toast')).toContainText('已移到废纸篓')
    await expect.poll(() => gitStatus(vault)).toBe('')
    const recent = (await page.evaluate(() => window.cn.trashRecent())).map((i) => i.path)
    expect(recent).toContain(HTML_B)
    // 「已处理」里两条：收下的、丢掉的
    await panel.getByTestId('dream-done-head').click()
    await expect(panel.getByTestId('dream-done')).toHaveCount(2)

    // 收下后的笔记：打开再保存文件不变（嵌着的图画成能拖的图，字一个不动）
    const before = readFileSync(join(vault, NOTE), 'utf8')
    await leftView(page, '最近')
    await openNote(page, '第3讲 线性映射 笔记')
    await expect(pane(page).locator('.cm-editor')).toBeVisible()
    // 嵌着的那张图画成能拖的图（不是一行链接）
    await expect(pane(page).locator('.cm-editor iframe').first()).toBeVisible()
    await page.keyboard.press('Meta+s')
    await page.waitForTimeout(1200)
    expect(readFileSync(join(vault, NOTE), 'utf8')).toBe(before)
    expect(gitStatus(vault)).toBe('')
  } finally {
    await run.close()
  }
})
