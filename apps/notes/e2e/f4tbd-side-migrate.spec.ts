// 旧「#### 旁支：…」改成新写法，打开时问一次（task-f4tbd，12-12 用户定）：
// - 打开含 3 节旧旁支的那篇：标题下问「把 3 条旧旁支改成新写法？」，只是打开、⌘S 不点，文件一个字节不变、不提交；
// - 点「改成新写法」：文件里只剩 [!side]、一次提交、显示成旁支卡片；底部「撤销」回到原样一个字节不差（再一次提交），以后不再问；
// - 点 ×「不改」：不改、不提交，关了再开不再问；之后从「⋯」里「旧旁支改成新写法」照样能改、能撤销（改完菜单里没有这一项）；
// - 改完以后点回答里那句后面的小标「1」：就在被问那句下面开出能接着问的那一块，问一句写进这篇。
// 编的样本库、假 AI（CN_AI_FAKE=1），窗口不上屏（CN_E2E=1）。
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { acts, gitStatus, launch, openNote, pane, waitSaved } from './app'
import { armMenus, menuLabels, openedMenu, pickMenu } from './menu'
import { NOTE, OLD } from './fixtures/side-migrate'

const read = (vault: string) => readFileSync(join(vault, NOTE), 'utf8')
const git = (vault: string, ...a: string[]) => execFileSync('git', ['-C', vault, ...a], { encoding: 'utf8' }).trim()
const commits = (vault: string) => Number(git(vault, 'rev-list', '--count', 'HEAD'))
const hint = (page: Page) => pane(page).locator('[data-part="旧旁支提示"]')
const toast = (page: Page) => page.getByTestId('toast-stack')

test('打开时问一次：不点文件不变；改成新写法一次提交、显示成卡片；撤销回到原样、以后不再问', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [NOTE]: OLD }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    const n0 = commits(vault)
    await openNote(page, '线代笔记')
    await expect(hint(page)).toBeVisible()
    await expect(hint(page)).toContainText('把 3 条旧旁支改成新写法')
    // 只是打开、⌘S：一个字节不变、不提交
    await pane(page).locator('.cm-content').click()
    await page.keyboard.press('Meta+S')
    await page.waitForTimeout(800)
    expect(read(vault)).toBe(OLD)
    expect(commits(vault)).toBe(n0)
    expect(gitStatus(vault)).toBe('')
    // 旧的照旧显示（「旁支：…」一节），没有卡片
    await expect(pane(page).locator('[data-sidecard]')).toHaveCount(0)

    await hint(page).getByRole('button', { name: '改成新写法' }).click()
    await expect.poll(() => read(vault)).not.toBe(OLD)
    const now = read(vault)
    expect(now).not.toContain('#### 旁支')
    expect(now.match(/^> \[!side\]/gm)).toHaveLength(3)
    expect(now).toContain('> [!side] 为什么垂直时是 0\n> > 所以两者垂直时为 0\n>\n> 因为夹角是 90 度，余弦为 0。')
    expect(now.endsWith('我自己补的一句。\n')).toBe(true)
    await expect.poll(() => commits(vault)).toBe(n0 + 1)
    expect(git(vault, 'log', '-1', '--format=%s')).toBe('旧旁支改成新写法：线代笔记（3 条）')
    expect(git(vault, 'log', '-1', '--format=%b')).toContain('3 节「#### 旁支：…」改成挂在被问那条回答下面的旁支块')
    await expect.poll(() => gitStatus(vault)).toBe('')
    await expect(hint(page)).toHaveCount(0)
    // 显示成旁支卡片：接着问的那一轮在同一张里
    const cards = pane(page).locator('[data-sidecard]')
    await expect(cards).toHaveCount(2)
    await expect(cards.first().locator('.sq')).toHaveText(['为什么垂直时是 0', '那平行呢'])
    await expect(cards.nth(1).locator('.sq')).toHaveText(['基向量是什么'])
    await expect(pane(page).locator('.badge')).toHaveCount(2)

    // 撤销：回到原样一个字节不差，再一次提交
    await expect(toast(page).getByText('已将《线代笔记》中 3 条旧旁支改成新写法')).toBeVisible()
    await toast(page).getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => read(vault)).toBe(OLD)
    await expect.poll(() => git(vault, 'log', '-1', '--format=%s')).toBe('撤销：旧旁支改成新写法：线代笔记')
    expect(commits(vault)).toBe(n0 + 2)
    await expect.poll(() => gitStatus(vault)).toBe('')
    await expect(toast(page).getByText('已撤销：《线代笔记》中的旁支已恢复原写法，之后打开不再询问')).toBeVisible()
    await expect(pane(page).locator('[data-sidecard]')).toHaveCount(0)
    // 关了再开：不再问
    await page.locator('.tab.on .x').click()
    await openNote(page, '线代笔记')
    await page.waitForTimeout(600)
    await expect(hint(page)).toHaveCount(0)
    expect(read(vault)).toBe(OLD)
  } finally {
    await run.close()
  }
})

test('点「不改」：不改不提交，关了再开不再问', async () => {
  const run = await launch({ [NOTE]: OLD }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    const n0 = commits(vault)
    await openNote(page, '线代笔记')
    await expect(hint(page)).toBeVisible()
    await hint(page).getByRole('button', { name: '不改' }).click()
    await expect(hint(page)).toHaveCount(0)
    await page.waitForTimeout(600)
    expect(read(vault)).toBe(OLD)
    expect(commits(vault)).toBe(n0)
    await page.locator('.tab.on .x').click()
    await openNote(page, '线代笔记')
    await page.waitForTimeout(600)
    await expect(hint(page)).toHaveCount(0)
    expect(read(vault)).toBe(OLD)
    expect(gitStatus(vault)).toBe('')
  } finally {
    await run.close()
  }
})

test('点过「不改」以后：「⋯」里「旧旁支改成新写法」一次提交改完，左下角撤销回到原样；没有旧旁支时菜单里没有这一项', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [NOTE]: OLD, '别的笔记.md': '# 别的笔记\n\n没有旁支。\n' }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    const n0 = commits(vault)
    await openNote(page, '线代笔记')
    await hint(page).getByRole('button', { name: '不改' }).click()
    await expect(hint(page)).toHaveCount(0)
    await page.locator('.tab.on .x').click()
    await openNote(page, '线代笔记')
    await page.waitForTimeout(600)
    await expect(hint(page)).toHaveCount(0)
    expect(read(vault)).toBe(OLD)

    await armMenus(run)
    await acts(page).getByRole('button', { name: '更多' }).click()
    expect(menuLabels(await openedMenu(run))).toContain('旧旁支改成新写法')
    await pickMenu(run, '旧旁支改成新写法')
    await expect.poll(() => read(vault)).not.toBe(OLD)
    expect(read(vault)).not.toContain('#### 旁支')
    expect(read(vault).match(/^> \[!side\]/gm)).toHaveLength(3)
    await expect.poll(() => commits(vault)).toBe(n0 + 1)
    expect(git(vault, 'log', '-1', '--format=%s')).toBe('旧旁支改成新写法：线代笔记（3 条）')
    await expect(pane(page).locator('[data-sidecard]')).toHaveCount(2)
    // 改完了：菜单里不再有这一项
    await acts(page).getByRole('button', { name: '更多' }).click()
    expect(menuLabels(await openedMenu(run))).not.toContain('旧旁支改成新写法')
    await page.keyboard.press('Escape')
    await run.app.evaluate(() => ((globalThis as unknown as { cnMenu: unknown }).cnMenu = null))

    await expect(toast(page).getByText('已将《线代笔记》中 3 条旧旁支改成新写法')).toBeVisible()
    await toast(page).getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => read(vault)).toBe(OLD)
    await expect.poll(() => git(vault, 'log', '-1', '--format=%s')).toBe('撤销：旧旁支改成新写法：线代笔记')
    expect(commits(vault)).toBe(n0 + 2)
    await expect.poll(() => gitStatus(vault)).toBe('')
    await expect(pane(page).locator('[data-sidecard]')).toHaveCount(0)
    await expect(hint(page)).toHaveCount(0)
    // 撤销过的：菜单里照样能再改
    await acts(page).getByRole('button', { name: '更多' }).click()
    expect(menuLabels(await openedMenu(run))).toContain('旧旁支改成新写法')
    await run.app.evaluate(() => ((globalThis as unknown as { cnMenu: unknown }).cnMenu = null))

    // 没有旧旁支的那篇：没有这一项
    await openNote(page, '别的笔记')
    await acts(page).getByRole('button', { name: '更多' }).click()
    expect(menuLabels(await openedMenu(run))).not.toContain('旧旁支改成新写法')
  } finally {
    await run.close()
  }
})

test('改完点小标「1」：就在被问那句下面开出能接着问的那一块，问一句写进这篇', async () => {
  test.setTimeout(120_000)
  const run = await launch({ [NOTE]: OLD }, { CN_AI_FAKE: '1' })
  const { page, vault } = run
  try {
    await openNote(page, '线代笔记')
    await hint(page).getByRole('button', { name: '改成新写法' }).click()
    await expect(pane(page).locator('[data-sidecard]')).toHaveCount(2)
    const doc = pane(page)
    const badge = doc.locator('.badge').first()
    await expect(badge).toHaveText('1')
    const asked = doc.locator('.asked').first()
    await expect(asked).toContainText('所以两者垂直时为 0')
    await badge.click()
    const side = doc.getByRole('region', { name: '旁支' })
    await expect(side).toBeVisible()
    // 就地：在被问那句（第一段）下面、第二段上面；那一条的卡片这时不再另画一遍
    const a = (await asked.boundingBox())!
    const s = (await side.boundingBox())!
    const second = (await doc.locator('.cm-line', { hasText: '第二段：矩阵的列' }).boundingBox())!
    expect(s.y).toBeGreaterThan(a.y)
    expect(s.y).toBeLessThan(second.y)
    await expect(doc.locator('[data-sidecard]')).toHaveCount(1)
    // 以前的两轮在里面，接着问
    await expect(side.locator('.sq')).toHaveText(['为什么垂直时是 0', '那平行呢'])
    const box = side.locator('textarea')
    await expect(box).toBeFocused()
    await box.fill('那负数呢')
    await box.press('Enter')
    await expect(side.getByTestId('side-msg').last()).toContainText('问的是「那负数呢」', { timeout: 20_000 })
    await expect.poll(() => read(vault)).toContain('> [!side] 那负数呢')
    // 写在同一条旁支最后一块后面（不带被问那一句）
    const md = read(vault)
    expect(md.indexOf('> [!side] 那负数呢')).toBeGreaterThan(md.indexOf('> [!side] 那平行呢'))
    expect(md.indexOf('> [!side] 那负数呢')).toBeLessThan(md.indexOf('> [!side] 基向量是什么'))
    await waitSaved(page)
  } finally {
    await run.close()
  }
})
