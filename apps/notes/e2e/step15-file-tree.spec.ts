// 第 3 段：左栏「最近 / 全部文件」和目录树（设计 design/pdf/ 方向 A §1.8）。
// 全部文件 = 整个库的树（md、PDF、HTML），PDF 和课程文件夹旁边是进度；点课程文件夹的名字开它的首页，点箭头只展开；
// 梦游预览时树也画成改好以后的样子。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, pane, rail, tabOn, leftView } from './app'
import { LECTURE } from './fixtures/pdf'

const tree = (page: Page) => page.getByRole('tree', { name: '全部文件' })
const item = (page: Page, name: string) => tree(page).getByRole('treeitem').filter({ hasText: new RegExp(`^${name}`) })
/** 左图标栏的「最近」「文件」（原来左栏中部的「最近 / 全部文件」分段拆成两个图标） */
const sideTab = (page: Page, name: '最近' | '全部文件') => page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: name === '全部文件' ? '文件' : name, exact: true })

const FILES: Record<string, string | Uint8Array> = {
  '课程/线性代数/第2讲 向量空间.pdf': LECTURE,
  '课程/线性代数/第2讲 向量空间 笔记.md': '---\n类型: 笔记\n进度: 5/5\n---\n## 第 5 页\n',
  '课程/线性代数/第3讲 线性映射.pdf': LECTURE,
  '课程/线性代数/第3讲 线性映射 笔记.md': '---\n类型: 笔记\n进度: 3/5\n---\n## 第 3 页\n',
  '课程/线性代数/第10讲 二次型.pdf': LECTURE,
  '课程/线性代数/旋转矩阵.html': '<!doctype html><title>旋转矩阵</title><p>拖动角度</p>',
  '课程/线性代数/我的疑惑.md': '# 我的疑惑\n',
  '生活/周末.md': '# 周末\n',
  '收件箱/一条速记.md': '记得买相框。\n',
}

test('全部文件：整个库的树，PDF 和课程旁边是进度；点文件开标签，点课程名字开首页、点箭头只展开；新加的 PDF 自己出现；切回最近', async () => {
  const run = await launch(FILES)
  const { page, vault } = run
  try {
    // 默认是原来那套「最近」
    await expect(sideTab(page, '最近')).toHaveAttribute('aria-pressed', 'true')
    await expect(tree(page)).toHaveCount(0)
    await sideTab(page, '全部文件').click()
    // 第一行是库本身；最外层是八个分类，按分类表的先后（还没建的也在）；原来的分组都让开了
    await expect(tree(page).getByRole('treeitem', { level: 1 }).locator('.truncate')).toHaveText(['测试库'])
    await expect(tree(page).getByRole('treeitem', { level: 2 }).locator('.truncate')).toHaveText(['收件箱', '课程', '阅读', '剪藏', '周记', '写作', '项目', '生活'])
    await expect(page.locator('aside.side').getByRole('group', { name: '最近的白板' })).toBeHidden()
    await expect(page.locator('aside.side .sall')).toBeHidden()
    // 线性代数：3 份课件问完 1 份
    await expect(item(page, '线性代数').locator('.ft-meta')).toHaveText('1/3 讲')

    // 点箭头只展开（不开首页）：PDF 下面挂它的笔记写「笔记」（PDF › 笔记 › 可视化，task-m552v；以前是一行），第 10 讲排在第 3 讲后面；「我的疑惑」不再放最上；名字不带扩展名
    await item(page, '线性代数').getByRole('button', { name: '展开 线性代数' }).click()
    // PDF 一行右端是问到第几页（DESIGN.md 目录树「PDF 右端 11 等宽「3/5」」，task-m552v b997f1a2）：问完的是一个勾、不写字
    await expect(tree(page).getByRole('treeitem', { level: 4 })).toHaveText([/^第2讲 向量空间PDF$/, /^第3讲 线性映射PDF3\/5$/, /^第10讲 二次型/, /^我的疑惑/, /^旋转矩阵/])
    await expect(item(page, '第2讲 向量空间').first().locator('.ft-meta svg.done, .ft-meta .done')).toHaveCount(1)
    await expect(item(page, '第3讲 线性映射').first().locator('.ft-meta')).toHaveText('3/5')
    await expect(page.locator('.tab', { hasText: '线性代数' })).toHaveCount(0)
    // 挂着的笔记右端是问了几问（这两篇笔记还没问过：0）；没开始的什么都不写
    await expect(tree(page).getByRole('treeitem', { level: 5 })).toHaveText(['笔记0', '笔记0'])
    await expect(tree(page).getByRole('treeitem', { level: 5 }).first().getByTestId('ft-note')).toHaveText('0')
    await expect(item(page, '第10讲 二次型').locator('.ft-meta')).toHaveText('')

    // 点 PDF 开 PDF 标签，这一行变成当前
    await item(page, '第3讲 线性映射').first().click()
    await expect(tabOn(page)).toHaveText('第3讲 线性映射.pdf')
    await expect(item(page, '第3讲 线性映射').first()).toHaveAttribute('aria-current', 'page')
    // HTML 开 HTML 标签
    await item(page, '旋转矩阵').click()
    await expect(tabOn(page)).toHaveText('旋转矩阵')

    // 点课程文件夹的名字：开它的首页
    await item(page, '线性代数').locator('.truncate').click()
    await expect(page.getByTestId('folder-home').locator('.fh-title h2')).toHaveText('线性代数')
    await expect(item(page, '线性代数')).toHaveAttribute('aria-current', 'page')

    // 外面新加一份 PDF：树里自己出现
    mkdirSync(join(vault, '课程/线性代数'), { recursive: true })
    writeFileSync(join(vault, '课程/线性代数/第4讲 特征值.pdf'), LECTURE)
    await expect(item(page, '第4讲 特征值')).toBeVisible({ timeout: 10_000 })

    // 记住选的是全部文件；切回最近，原来那套回来
    await sideTab(page, '最近').click()
    await expect(tree(page)).toHaveCount(0)
    await expect(page.locator('aside.side').getByRole('group', { name: '今天' })).toBeVisible()
    // 文件页头是一排工具（新建笔记、新建文件夹、新建白板、定位当前文件、排序、全部收起）；按名字跳还是 ⌘O
    await sideTab(page, '全部文件').click()
    expect(await page.locator('aside.side .vh').getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['新建笔记', '新建文件夹', '新建白板', '定位当前文件', '排序', '全部收起'])
    await page.keyboard.press('Meta+o')
    await expect(page.getByRole('dialog', { name: '快速打开' })).toBeVisible()
  } finally {
    await run.close()
  }
})

test('梦游预览时目录树画成改好以后的样子：挪来的标「新」，收件箱里留划掉的影子；点挪来的那篇开的是它现在的位置', async () => {
  const run = await launch(
    {
      '课程/线性代数/第3讲 线性映射.md': '# 第3讲 线性映射\n\n课上讲了线性映射的定义。\n',
      '收件箱/一条速记.md': '---\ncreated: 2026-11-15 20:10\n---\n周末去花市买绣球，顺便看看多肉。\n',
      '收件箱/说不好的.md': '---\ncreated: 2026-11-15 20:30\n---\n一句说不好放哪的话。\n',
    },
    { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '300' },
  )
  const { page } = run
  try {
    await sideTab(page, '全部文件').click()
    await leftView(page, '梦游报告')
    const panel = page.getByRole('complementary', { name: '梦游报告' })
    await panel.getByRole('button', { name: '立即梦游' }).click()
    await expect(panel.getByTestId('dream-summary')).toContainText('修改', { timeout: 30_000 })
    await panel.getByTestId('dream-group').filter({ hasText: '归类' }).getByRole('button', { name: '在文件树中显示' }).click()
    await expect(page.getByTestId('preview-bar')).toBeVisible()

    // 树里：生活/周末去花市买 是挪来的（标「新」），收件箱里原来那篇留划掉的影子；预览时只画有东西的分类。
    // 有改动的文件夹进预览时自己展开（设计复审 2026-11-18：不展开就一处改动都看不到），不用点
    await expect(tree(page).getByRole('treeitem', { level: 2 }).locator('.truncate')).toHaveText(['收件箱', '课程', '生活'])
    await expect(item(page, '生活')).toHaveAttribute('aria-expanded', 'true')
    await expect(item(page, '收件箱')).toHaveAttribute('aria-expanded', 'true')
    const moved = item(page, '周末去花市买')
    await expect(moved.locator('.tag-new')).toHaveText('新')
    await expect(tree(page).locator('.pv-ghost')).toHaveText('一条速记移到生活')
    await expect(item(page, '说不好的')).toBeVisible()
    // 点挪来的那篇：开的是它现在（还在收件箱里）的那篇
    await moved.click()
    await expect(tabOn(page)).toHaveText('一条速记')
  } finally {
    await run.close()
  }
})
