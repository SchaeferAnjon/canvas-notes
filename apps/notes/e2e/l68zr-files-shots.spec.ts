/**
 * iPad 补齐第三批「文件」（task-l68zr）的 Mac 对照图：和 iPad Air 11 寸横放同尺寸（1180×820），B 浮岛书桌。
 * 文件树（排序菜单开着、AI 的图挂在笔记下）、最近删除（点开一条）、归档、找不到此文件、暂无笔记，各一张。
 * 只在截交付图时跑：CN_SHOTS=目录，CN_SHOT_TONE=dark 截深湖（不给是天青）。平时跳过。
 */
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, pane, type Running } from './app'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
test.setTimeout(180_000)

const tone = DARK ? 'dark' : 'light'
const put = (vault: string, p: string, s: string) => {
  mkdirSync(dirname(join(vault, p)), { recursive: true })
  writeFileSync(join(vault, p), s)
}
const look = (vault: string) => {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'petrol' : 'sky', frame: 'b', winBg: 'aurora' } }))
}
const FILES: Record<string, string> = {
  '写作/去冰岛之前.md': '# 去冰岛之前\n\n- 订环岛的车\n- 查极光预报\n',
  '写作/讲解.md': '# 讲解\n\n![可视化 · 马路](讲解的图.html)\n',
  '写作/讲解的图.html': '<!doctype html><title>马路</title><p>图</p>\n',
  '写作/读书计划.md': '# 读书计划\n\n今年想读完的书：\n\n1. 《巴菲特传》，每周两章，周日写一段读后感。\n2. 《杀死一只知更鸟》，配着电影一起看。\n',
  '写作/引用.md': '# 引用\n\n[没有](没有这篇.md)\n',
  '生活/冰岛旅游.md': '# 冰岛旅游\n\n第一天 雷克雅未克。\n',
  '阅读/思考，快与慢.md': '# 思考，快与慢\n\n系统 1 和系统 2。\n',
  '课程/线代/线性代数 第3讲.md': '# 线性代数 第3讲\n\n矩阵乘法。\n',
}

async function size(run: Running) {
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1180, 820))
  await expect.poll(() => run.page.evaluate(() => innerHeight)).toBe(820)
}
async function full(run: Running, name: string) {
  await run.page.mouse.move(600, 790)
  await run.page.waitForTimeout(700)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(DIR!, `mac-${name}-${tone}.png`), Buffer.from(b64, 'base64'))
}
const leftNav = (page: Page) => page.getByRole('navigation', { name: '左栏' })

test('Mac 对照：文件树、最近删除、归档', async () => {
  const run = await launch(FILES, {}, (v) => {
    look(v)
    // 90 天前改的那篇：归档
    const old = new Date('2025-08-01T10:00:00')
    utimesSync(join(v, '阅读/思考，快与慢.md'), old, old)
  })
  const { page, vault } = run
  try {
    await size(run)
    // 文件树：写作展开，图挂在笔记下面；排序菜单开着
    await leftNav(page).getByRole('button', { name: '文件', exact: true }).click()
    const tree = page.getByRole('tree', { name: '全部文件' })
    const open = tree.getByRole('button', { name: '展开 写作' })
    if (await open.isVisible()) await open.click()
    await expect(tree.getByRole('treeitem', { name: /^讲解/ }).first()).toBeVisible()
    await full(run, 'files')
    await page.getByRole('button', { name: '排序', exact: true }).click()
    await expect(page.locator('.sortpop')).toBeVisible()
    await full(run, 'files-sort')
    await page.keyboard.press('Escape')

    // 最近删除：删一篇提交掉，左图标栏底部那一格，点开那一条
    execFileSync('git', ['-C', vault, 'rm', '-q', '写作/读书计划.md'])
    execFileSync('git', ['-C', vault, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', '删除 读书计划'])
    const cell = leftNav(page).getByTestId('ab-trash')
    await expect(cell.getByTestId('trash-count')).toHaveText('1')
    await cell.click()
    const row = page.getByTestId('trash-panel').getByRole('list', { name: '最近删除' }).getByRole('listitem').first()
    await row.click()
    await expect(page.getByTestId('trash-page').getByRole('heading', { name: '读书计划' })).toBeVisible()
    await full(run, 'trash')

    // 归档：「最近」最下面「归档 1 篇」，点开
    await leftNav(page).getByRole('button', { name: '最近', exact: true }).click()
    await expect(page.getByTestId('archive-count')).toHaveText('1 篇')
    await page.getByTestId('archive-count').click()
    await expect(page.getByRole('list', { name: '归档的笔记' })).toBeVisible()
    await full(run, 'archive')
  } finally {
    await run.close()
  }
})

test('Mac 对照：找不到此文件、暂无笔记', async () => {
  const run = await launch({ ...FILES, '课程/线代/讲义.pdf': '%PDF-1.4\n%%EOF\n' }, {}, look)
  const { page } = run
  const openUrl = (u: string) => run.app.evaluate(({ app }, url) => app.emit('open-url', { preventDefault: () => undefined }, url), u)
  try {
    await size(run)
    await leftNav(page).getByRole('button', { name: '文件', exact: true }).click()
    await openUrl(`canvas-notes://open?file=${encodeURIComponent('写作/没有这篇.md')}`)
    await expect(pane(page).getByTestId('note-missing')).toContainText('找不到此文件')
    await full(run, 'missing')
    await openUrl(`canvas-notes://open?file=${encodeURIComponent('课程/线代/讲义 笔记.md')}`)
    await expect(pane(page).getByTestId('note-missing')).toContainText('暂无笔记')
    await full(run, 'missing-paired')
  } finally {
    await run.close()
  }
})
