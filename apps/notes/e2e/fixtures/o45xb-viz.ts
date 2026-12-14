/**
 * 梦游做可视化的样本库（task-o45xb）：一份 PDF 和它的读 PDF 笔记，今天问了第 5、7 页（记笔记那两次提交，都追问过），
 * 设置里梦游只做可视化，假 AI 一晚给这两处各做一张图（旋转矩阵.html、旋转矩阵 2.html）。提示的 e2e 和修前修后截图共用。
 */
import { expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { LECTURE } from './pdf'

export const PDF = '课程/线性代数/第3讲 线性映射.pdf'
export const NOTE = '课程/线性代数/第3讲 线性映射 笔记.md'
export const HTML_A = '课程/线性代数/旋转矩阵.html'
export const HTML_B = '课程/线性代数/旋转矩阵 2.html'
const section = (page: number, title: string, rounds: number) => `## 第 ${page} 页 · ${title}
[第 ${page} 页](第3讲%20线性映射.pdf#page=${page}) · 10:20

> [!question] 我的疑惑
> 整块没看懂：${title}
> 还是不懂

> [!success] 讲通的讲法（第 2 版）
> 先别看公式，看图。

<details><summary>没讲通 · 第 1 版：套公式</summary>

列就是基向量去哪。

</details>

[完整对话 · ${rounds} 轮](../../.canvas-notes/对话/第3讲%20线性映射-p${page}-1.md)
`
const NOTE_MD = `---
类型: 笔记
课程: 线性代数
第几讲: 3
来源: "[[第3讲 线性映射.pdf]]"
日期: 2026-11-16
---
# 第3讲 线性映射 笔记

${section(5, '旋转矩阵每个数从哪来', 4)}
${section(7, '行列式为什么是面积', 3)}`

export const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8' })

/** 今天问过第 5、7 页（记笔记那两次提交）；设置里梦游只做可视化，好数 */
export function prepareVizNight(vault: string, appearance?: Record<string, unknown>) {
  mkdirSync(join(vault, '课程/线性代数'), { recursive: true })
  writeFileSync(join(vault, NOTE), NOTE_MD)
  git(vault, 'add', '-A')
  git(vault, 'commit', '-qm', '笔记：第3讲 线性映射 第 5 页 · 旋转矩阵每个数从哪来')
  git(vault, 'commit', '--allow-empty', '-qm', '笔记：第3讲 线性映射 第 7 页 · 行列式为什么是面积')
  // 启动时那次「样本」提交要有东西可提交
  writeFileSync(join(vault, '随手记.md'), '# 随手记\n')
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  const off = { file: false, rename: false, link: false, week: false, attach: false, dup: false, video: false, broken: false, clash: false }
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ ...(appearance ? { appearance } : {}), editor: { semantic: false }, dream: { steps: { ...off, viz: true } } }))
}
export const VIZ_FILES = { [PDF]: LECTURE }

/** 首页「立即梦游」，等报告出来 */
export async function dreamNight(page: Page) {
  await page.getByRole('button', { name: '首页', exact: true }).first().click()
  const card = page.getByTestId('dream-card')
  await card.getByRole('button', { name: '立即梦游' }).click()
  await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
}


/** 文件树里一行（名字一字不差） */
export const treeRow = (page: Page, name: string) =>
  page.locator('aside.side').getByRole('treeitem').filter({ has: page.locator('.truncate', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) })

/** 左栏「文件」里展开课程 › 线性代数（PDF 下面挂着笔记、笔记下面挂着可视化，默认展开） */
export async function expandCourse(page: Page) {
  for (const f of ['课程', '线性代数']) {
    const row = treeRow(page, f).first()
    await expect(row).toBeVisible()
    if ((await row.getAttribute('aria-expanded')) !== 'true') await row.locator('.ft-tw').click()
    await expect(row).toHaveAttribute('aria-expanded', 'true')
  }
}

/** 点那份 PDF（中间开它） */
export async function openPdfInTree(page: Page) {
  await expandCourse(page)
  await treeRow(page, '第3讲 线性映射').filter({ hasText: 'PDF' }).first().click()
}
