// 文档里正打着字、外面改了同一段（task-rcmuf）：那句「外部版本已存为《副本》」带「打开」（go-to-file），点了开那份冲突副本；存副本失败的那句不带。
// 2026-12-14 起（偏好「提示按四类放」，task-vv9nd）这句是「出错挡住这一篇的」：在那一篇顶上一条（警告样子、长句折行不截），不自己消失，点 × 或「打开」才走。
import { expect, test } from '@playwright/test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { editorText, launch, openNote, pane, tabOn, waitSaved } from './app'

const BASE = '# 旅行\n\n第一段。\n\n第二段。\n\n第三段。\n'
const REMOTE = BASE.replace('第二段。', '第二段，同步过来的改动')

/** 一边慢慢打字（每个字 120ms，自动保存一直等不到空闲），一边让外面改文件（同 rule2-external） */
async function typeWhileExternalWrite(page: import('@playwright/test').Page, text: string, write: () => void) {
  const typing = page.keyboard.type(text, { delay: 120 })
  await page.waitForTimeout(400)
  write()
  await typing
}

test('文档里打字时外面改了同一段：这一篇顶上那句带「打开」（警告样子），点了开冲突副本，里面是外面那版', async () => {
  const run = await launch({ '写作/旅行.md': BASE })
  const { page, vault } = run
  const file = join(vault, '写作/旅行.md')
  const copies = () => readdirSync(join(vault, '写作')).filter((f) => f.startsWith('旅行（冲突 '))
  try {
    await openNote(page, '旅行')
    await pane(page).locator('.cm-line', { hasText: '第二段。' }).click()
    await page.keyboard.press('End')
    await typeWhileExternalWrite(page, '我正在改这一段', () => writeFileSync(file, REMOTE))
    await expect.poll(copies, { timeout: 10_000 }).toHaveLength(1)
    const copy = copies()[0]!.replace(/\.md$/, '')
    const toast = page.getByTestId('pane-alert')
    await expect(toast).toContainText(`《旅行》的同一段在外部被修改：已保留本地版本，外部版本已存为《${copy}》`)
    await expect(toast).toHaveAttribute('data-tone', 'warn')
    // 和白板那颗同一个词、同一个图标
    const open = toast.getByRole('button', { name: '打开', exact: true })
    await expect(open).toBeVisible()
    // go-to-file 的第一段路径以「M8.58594 1.00098」开头（@cn/design 的 codicons.gen.ts）
    expect(await open.locator('svg path').first().getAttribute('d')).toMatch(/^M8\.58594 1\.00098/)
    // 只在顶上这一条，不再弹提示
    await expect(page.locator('.cn-toast', { hasText: '同一段在外部被修改' })).toHaveCount(0)
    await waitSaved(page)
    expect(readFileSync(file, 'utf8')).toBe(BASE.replace('第二段。', '第二段。我正在改这一段'))
    await open.click()
    await expect(tabOn(page)).toHaveText(copy)
    await expect.poll(() => editorText(page)).toBe(REMOTE)
    // 点了「打开」那一条收起
    await expect(page.getByTestId('pane-alert')).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('文档里外面改了同一段、存副本失败：那句说失败原因（警告样子），不带「打开」', async () => {
  const run = await launch({ '写作/旅行.md': BASE }, { CN_CONFLICT_COPY_FAIL: '磁盘已满' })
  const { page, vault } = run
  const file = join(vault, '写作/旅行.md')
  try {
    await openNote(page, '旅行')
    await pane(page).locator('.cm-line', { hasText: '第二段。' }).click()
    await page.keyboard.press('End')
    await typeWhileExternalWrite(page, '我正在改这一段', () => writeFileSync(file, REMOTE))
    const toast = page.getByTestId('pane-alert')
    await expect(toast).toContainText('《旅行》的同一段在外部被修改：已保留本地版本，外部版本存为副本失败（磁盘已满）', { timeout: 10_000 })
    await expect(toast).toHaveAttribute('data-tone', 'warn')
    // 只有 ×，没有「打开」（没有副本可开）
    await expect(toast.getByRole('button')).toHaveCount(1)
    await expect(toast.getByRole('button', { name: '关闭' })).toBeVisible()
    expect(readdirSync(join(vault, '写作')).filter((f) => f.includes('冲突'))).toEqual([])
    // 编辑器里的字还在
    expect(await editorText(page)).toContain('第二段。我正在改这一段')
  } finally {
    await run.close()
  }
})

test('文档里冲突那句不自己消失（挡着这一篇的事要用户看见），点 × 才收起', async () => {
  const run = await launch({ '写作/旅行.md': BASE })
  const { page, vault } = run
  const file = join(vault, '写作/旅行.md')
  try {
    await openNote(page, '旅行')
    await pane(page).locator('.cm-line', { hasText: '第二段。' }).click()
    await page.keyboard.press('End')
    await typeWhileExternalWrite(page, '我正在改这一段', () => writeFileSync(file, REMOTE))
    const alert = page.getByTestId('pane-alert').filter({ hasText: '外部版本已存为' })
    await expect(alert).toBeVisible({ timeout: 10_000 })
    await page.mouse.move(700, 300)
    await page.waitForTimeout(12_000)
    await expect(alert).toBeVisible()
    await alert.getByRole('button', { name: '关闭' }).click()
    await expect(alert).toHaveCount(0)
  } finally {
    await run.close()
  }
})
