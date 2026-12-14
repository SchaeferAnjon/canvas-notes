// 提示按四类放（2026-12-14 用户看设计页说「提示放哪 按照建议」，偏好「提示按四类放」，task-vv9nd）。真点、无头、临时库、假 AI：
// - 刚做完的结果：弹在刚点的那一栏底部。中间栏「更多 › 导出 PDF…」、关标签页在中间栏底部正中；右栏 AI「插进文档」在右栏 AI 输入框上面；
//   左栏「从图标栏移除」照旧在左栏最下面，带「撤销」停 10 秒。
// - 后台在跑的：底栏那一格一行字，几秒后消失，不弹在哪一栏里（同步没有远程仓库）；点「提交」不弹，底栏那一格当场写「已提交」。
// - 出错挡住某处的：文档里打字时外面改了同一段，那一篇顶上一条带「打开」，不自己消失，点 × 才走。
// - 等你处理的（手机请求全能模式）在 phone-full-mode.spec.ts。
import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acts, gitAct, launch, leftView, openAi, openNote, pane, sendButton } from './app'
import { armMenus, pickMenu } from './menu'

const NOTES = {
  '周记/2026-W47.md': '# 2026-W47\n\n这周把冰岛的行程定下来了。\n',
  '写作/旅行.md': '# 旅行\n\n第一段。\n\n第二段。\n\n第三段。\n',
  '收件箱/随手记.md': '# 随手记\n\n一行。\n',
}

type Box = { left: number; top: number; right: number; bottom: number; width: number }
const rect = (page: Page, sel: string) =>
  page.evaluate((sel) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width > 0)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width } as Box
  }, sel)
/** 这一句在哪一叠里（data-at）：left、center、右栏一组的名字 */
const stackOf = (page: Page, text: string) => page.locator('[data-testid="toast-stack"]', { has: page.locator('.cn-toast', { hasText: text }) })

test('刚做完的结果弹在刚点的那一栏：中间栏的在中间栏底部正中，右栏 AI 的在输入框上面，左栏的照旧在左栏最下面', async () => {
  const run = await launch(NOTES, { CN_AI_FAKE: '1' })
  const { page } = run
  const out = mkdtempSync(join(tmpdir(), 'cn-vv9nd-'))
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await run.app.evaluate(({ dialog }, out) => {
      dialog.showSaveDialog = (async (...args: unknown[]) => {
        const opts = args.find((a): a is Electron.SaveDialogOptions => !!a && typeof a === 'object' && 'defaultPath' in a)!
        return { canceled: false, filePath: `${out}/${opts.defaultPath!.split('/').pop()}` }
      }) as typeof dialog.showSaveDialog
    }, out)
    await armMenus(run)
    await openNote(page, '2026-W47')

    // 1 中间栏：更多 › 导出 PDF…
    await pane(page).locator('.cm-content').click()
    await acts(page).getByRole('button', { name: '更多' }).click()
    await pickMenu(run, '导出 PDF…')
    const exported = stackOf(page, '已导出 PDF：2026-W47.pdf')
    await expect(exported).toHaveAttribute('data-at', 'center', { timeout: 60_000 })
    await expect(page.locator('aside.side .cn-toast')).toHaveCount(0)
    await page.waitForTimeout(400) // 进场动画（往上 6 淡入）走完再量
    const center = (await rect(page, '.win > main.center'))!
    const card = (await rect(page, '[data-at="center"] .cn-toast'))!
    // 底部正中：左右留的一样宽（差 2 以内），下沿离中间这一块的底 12
    expect(Math.abs(card.left - center.left - (center.right - card.right))).toBeLessThan(2)
    expect(Math.abs(center.bottom - card.bottom - 12)).toBeLessThan(2)
    // 没按钮的 6 秒收起
    await page.waitForTimeout(4000)
    await expect(exported).toHaveCount(1)
    await expect(exported).toHaveCount(0, { timeout: 4000 })

    // 2 右栏 AI：回答下面「插进文档」
    await pane(page).locator('.cm-content').getByText('这周把冰岛的行程定下来了').click()
    await page.keyboard.press('End')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const box = chat.getByRole('textbox', { name: '问 AI' })
    await box.fill('把这周总结成三句话')
    await box.press('Enter')
    await expect(sendButton(chat)).toBeVisible({ timeout: 30_000 })
    const msg = chat.getByTestId('ai-msg').last()
    await msg.hover()
    await msg.getByTestId('ai-ans-acts').getByRole('button', { name: '插进文档' }).click()
    const inserted = stackOf(page, '已插入《2026-W47》')
    await expect(inserted).toHaveCount(1)
    const at = (await inserted.getAttribute('data-at'))!
    expect(at).not.toBe('left')
    expect(at).not.toBe('center')
    await page.waitForTimeout(400) // 进场动画（往上 6 淡入）走完再量
    const group = (await rect(page, `.win section[data-group="${at}"]`))!
    const input = (await rect(page, '.dview[data-view="ai"] .aiin'))!
    const aiCard = (await rect(page, `[data-at="${at}"] .cn-toast`))!
    // 在右栏这一组里，左右各让 8；下沿在输入框上面 8
    expect(Math.abs(aiCard.left - group.left - 8)).toBeLessThan(2)
    expect(Math.abs(group.right - aiCard.right - 8)).toBeLessThan(2)
    expect(Math.abs(input.top - aiCard.bottom - 8)).toBeLessThan(2)
    await expect(page.locator('aside.side .cn-toast')).toHaveCount(0)

    // 3 中间栏关标签页（「已关闭「…」 · 撤销」）：在中间栏；带撤销的停 10 秒
    await openNote(page, '随手记')
    await page.locator('main.center').getByRole('tab').filter({ hasText: /^随手记$/ }).hover()
    await page.locator('main.center').getByRole('tab').filter({ hasText: /^随手记$/ }).getByRole('button', { name: '关闭标签页' }).click()
    const closed = stackOf(page, '已关闭「随手记」')
    await expect(closed).toHaveAttribute('data-at', 'center')
    await expect(closed.getByRole('button', { name: '撤销' })).toBeVisible()
    await page.mouse.move(5, 450)
    await page.waitForTimeout(8000)
    await expect(closed).toHaveCount(1)
    await expect(closed).toHaveCount(0, { timeout: 5000 })

    // 4 左栏：文件树右键「从图标栏移除」（左栏自己的操作）：照旧在左栏最下面，撤销真撤销
    await leftView(page, '文件')
    const tree = page.locator('aside.side').getByRole('tree')
    await tree.getByRole('treeitem').filter({ has: page.locator('.truncate', { hasText: /^周记$/ }) }).first().click({ button: 'right' })
    await pickMenu(run, '从图标栏移除')
    const removed = stackOf(page, '已将「周记」从图标栏移除')
    await expect(removed).toHaveAttribute('data-at', 'left')
    await page.waitForTimeout(400) // 进场动画（往上 6 淡入）走完再量
    const side = (await rect(page, 'aside.side'))!
    const leftCard = (await rect(page, '[data-at="left"] .cn-toast'))!
    expect(leftCard.left).toBeGreaterThanOrEqual(side.left)
    expect(leftCard.right).toBeLessThanOrEqual(side.right)
    const bar = page.getByRole('navigation', { name: '左栏' })
    await expect(bar.getByRole('button', { name: '周记', exact: true })).toHaveCount(0)
    await removed.getByRole('button', { name: '撤销' }).click()
    await expect(bar.getByRole('button', { name: '周记', exact: true })).toHaveCount(1)
  } finally {
    await run.close()
  }
})

test('后台的事在底栏那一格：点「提交」不弹提示，那一格当场写「已提交」再换回；同步没有远程仓库也只在底栏说', async () => {
  const run = await launch(NOTES)
  const { page } = run
  try {
    await openNote(page, '2026-W47')
    await pane(page).locator('.cm-content').getByText('这周把冰岛的行程定下来了').click()
    await page.keyboard.press('End')
    await page.keyboard.type('还差租车。')
    await gitAct(page, '提交')
    await page.keyboard.press('Escape')
    const cell = page.getByTestId('git-changed')
    await expect(cell.getByTestId('git-committed')).toHaveText('已提交')
    await expect(page.getByTestId('toast-stack')).toHaveCount(0)
    await expect(cell).toHaveText('已全部提交', { timeout: 6000 })

    // 同步（没有远程仓库）：底栏那一格一行字，不弹在哪一栏，6 秒后消失
    await page.keyboard.type('再加一句。')
    await gitAct(page, '同步')
    const said = page.locator('footer.status .toast-bar-slot').getByTestId('toast-bar')
    await expect(said).toContainText('此库没有远程仓库，无法同步')
    await expect(page.getByTestId('toast-stack')).toHaveCount(0)
    await page.mouse.move(700, 300)
    await expect(said).toHaveCount(0, { timeout: 8000 })
  } finally {
    await run.close()
  }
})

test('出错挡住某一篇的在那一篇顶上：外面改了正在改的同一段，顶上一条带「打开」，10 秒后还在，点 × 才走，不弹在角落', async () => {
  const BASE = NOTES['写作/旅行.md']
  const run = await launch({ '写作/旅行.md': BASE })
  const { page, vault } = run
  const file = join(vault, '写作/旅行.md')
  try {
    await openNote(page, '旅行')
    await pane(page).locator('.cm-line', { hasText: '第二段。' }).click()
    await page.keyboard.press('End')
    const typing = page.keyboard.type('我正在改这一段', { delay: 120 })
    await page.waitForTimeout(400)
    writeFileSync(file, BASE.replace('第二段。', '第二段，同步过来的改动'))
    await typing
    await expect(page.getByTestId('pane-alert')).toContainText('《旅行》的同一段在外部被修改：已保留本地版本，外部版本已存为《旅行（冲突 ', { timeout: 10_000 })
    await expect(page.getByTestId('pane-alert').getByRole('button', { name: '打开' })).toBeVisible()
    await expect(page.locator('.cn-toast', { hasText: '同一段在外部被修改' })).toHaveCount(0)
    // 在中间这一篇的顶上（中间栏里、正文上面）
    const a = (await rect(page, '[data-testid="pane-alert"]'))!
    const center = (await rect(page, '.win > main.center'))!
    expect(a.left).toBeGreaterThanOrEqual(center.left)
    expect(a.right).toBeLessThanOrEqual(center.right)
    await page.waitForTimeout(10_000)
    await expect(page.getByTestId('pane-alert')).toHaveCount(1)
    await page.getByTestId('pane-alert').getByRole('button', { name: '关闭' }).click()
    await expect(page.getByTestId('pane-alert')).toHaveCount(0)
  } finally {
    await run.close()
  }
})
