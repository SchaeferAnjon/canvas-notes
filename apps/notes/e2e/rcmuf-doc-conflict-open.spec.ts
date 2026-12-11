// 文档里正打着字、外面改了同一段（task-rcmuf）：底部那句「外部版本已存为《副本》」以前没有按钮，副本名在左栏底部常被省略号截掉，
// 只能点开看全文再去左栏找。现在和白板那句一样：警告样子、带「打开」（go-to-file），点了开那份冲突副本；存副本失败的那句不带。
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

test('文档里打字时外面改了同一段：底部那句带「打开」（警告样子），点了开冲突副本，里面是外面那版', async () => {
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
    const toast = page.getByTestId('toast')
    await expect(toast).toContainText(`《旅行》的同一段在外部被修改：已保留本地版本，外部版本已存为《${copy}》`)
    await expect(toast).toHaveAttribute('data-tone', 'warn')
    // 和白板那颗同一个词、同一个图标
    const open = toast.getByRole('button', { name: '打开', exact: true })
    await expect(open).toBeVisible()
    // go-to-file 的第一段路径以「M8.58594 1.00098」开头（@cn/design 的 codicons.gen.ts）
    expect(await open.locator('svg path').first().getAttribute('d')).toMatch(/^M8\.58594 1\.00098/)
    // 左栏底部只出这一条
    await expect(page.getByTestId('toast-stack').locator('.cn-toast', { hasText: '同一段在外部被修改' })).toHaveCount(1)
    await waitSaved(page)
    expect(readFileSync(file, 'utf8')).toBe(BASE.replace('第二段。', '第二段。我正在改这一段'))
    await open.click()
    await expect(tabOn(page)).toHaveText(copy)
    await expect.poll(() => editorText(page)).toBe(REMOTE)
    await expect(page.getByTestId('toast-stack').locator('.cn-toast', { hasText: '同一段在外部被修改' })).toHaveCount(0)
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
    const toast = page.getByTestId('toast')
    await expect(toast).toContainText('《旅行》的同一段在外部被修改：已保留本地版本，外部版本存为副本失败（磁盘已满）', { timeout: 10_000 })
    await expect(toast).toHaveAttribute('data-tone', 'warn')
    await expect(toast.getByRole('button')).toHaveCount(0)
    expect(readdirSync(join(vault, '写作')).filter((f) => f.includes('冲突'))).toEqual([])
    // 编辑器里的字还在
    expect(await editorText(page)).toContain('第二段。我正在改这一段')
  } finally {
    await run.close()
  }
})

test('文档里冲突那句停的时间照白板那条（8 秒，不是别的带按钮提示的 10 秒）', async () => {
  const run = await launch({ '写作/旅行.md': BASE })
  const { page, vault } = run
  const file = join(vault, '写作/旅行.md')
  try {
    await openNote(page, '旅行')
    await pane(page).locator('.cm-line', { hasText: '第二段。' }).click()
    await page.keyboard.press('End')
    await typeWhileExternalWrite(page, '我正在改这一段', () => writeFileSync(file, REMOTE))
    const toast = page.getByTestId('toast').filter({ hasText: '外部版本已存为' })
    await expect(toast).toBeVisible({ timeout: 10_000 })
    const shown = Date.now()
    // 鼠标不停在提示上（停着不计时）
    await page.mouse.move(700, 300)
    await page.waitForTimeout(7000 - (Date.now() - shown))
    await expect(toast).toBeVisible()
    await expect(toast).toHaveCount(0, { timeout: 10_000 - (Date.now() - shown) })
  } finally {
    await run.close()
  }
})
