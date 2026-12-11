// 「最近删掉的」，只列 30 天（task-5yp97，2026-11-22 task-iq2ow 从文件树最底下一行挪到左图标栏底部一格，列表在左栏，删掉前的样子在中间；用户看了 /private/tmp/canvas-notes-visual/06-文件管理/2-30天-浅.png
// 说「这个最近删除倒是可以加上」，偏好「最近删掉的列 30 天」）。从 Git 历史读、不另存一份：
// 一行写名字、原来在哪、什么时候删的；指着出「看一看」「放回」；点一条右边是删掉前的样子（只能看）；「放回」回到原来的文件夹，
// 一次提交，底栏能撤回；挪动、改名不算删；31 天前删的不列；刚删的（还没提交）也在，写「刚才」。
// 一律无头（CN_E2E=1），「废纸篓」是测试的临时文件夹。
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, tabOn } from './app'
import { armMenus, pickMenu } from './menu'
import { solidPng } from './fixtures/png'

const DAY = 86400_000
const git = (vault: string, args: string[], at?: number) =>
  execFileSync('git', ['-C', vault, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...(at ? { GIT_AUTHOR_DATE: new Date(at).toISOString(), GIT_COMMITTER_DATE: new Date(at).toISOString() } : {}) },
  }).trim()
const put = (vault: string, path: string, text: string) => {
  mkdirSync(dirname(join(vault, path)), { recursive: true })
  writeFileSync(join(vault, path), text)
}

const PLAN = '# 旧的读书计划\n\n今年想读完的书：\n\n1. 《巴菲特传》，每周两章，周日写一段读后感。\n2. 《杀死一只知更鸟》，配着电影一起看。\n'
const ICE = '---\ntype: board\ncolor: "#C9853A"\n---\n# 冰岛行程 第一版\n\n## 第一天\n\n雷克雅未克。\n'

/** 样本库的历史：40 天前建好；31 天前删一篇（不该列）；5 天前删一块白板、3 天前删一篇（该列）；2 天前挪走一篇、改名一篇（不算删） */
function history(vault: string) {
  const now = Date.now()
  put(vault, '旧东西/很早删的.md', '# 很早删的\n\n一个多月前就删了。\n')
  put(vault, '写作/旧的读书计划.md', PLAN)
  put(vault, '项目/冰岛行程 第一版.md', ICE)
  put(vault, '收件箱/挪走的.md', '# 挪走的\n\n只是换了个文件夹。\n')
  put(vault, '写作/改名前.md', '# 改名前\n\n只是改了个名字，正文一个字没动。\n')
  git(vault, ['add', '旧东西', '写作', '项目', '收件箱/挪走的.md'])
  git(vault, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', '建好'], now - 40 * DAY)
  git(vault, ['rm', '-q', '旧东西/很早删的.md'])
  git(vault, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', '删除 很早删除'], now - 31 * DAY)
  git(vault, ['rm', '-q', '项目/冰岛行程 第一版.md'])
  git(vault, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', '删除 冰岛行程'], now - 5 * DAY)
  git(vault, ['rm', '-q', '写作/旧的读书计划.md'])
  git(vault, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', '删除 旧的读书计划'], now - 3 * DAY)
  git(vault, ['mv', '收件箱/挪走的.md', '写作/挪走的.md'])
  git(vault, ['mv', '写作/改名前.md', '写作/改名后.md'])
  git(vault, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', '挪动和改名'], now - 2 * DAY)
}

const tree = (page: Page) => page.getByRole('tree', { name: '全部文件' })
/** 左图标栏底部那一格，数字是 trash-count */
const trashRow = (page: Page) => page.getByRole('navigation', { name: '左栏' }).getByTestId('ab-trash')
const count$ = (page: Page) => trashRow(page).getByTestId('trash-count')
const page$ = (page: Page) => page.getByTestId('trash-page')
const panel = (page: Page) => page.getByTestId('trash-panel')
const rows = (page: Page) => panel(page).getByRole('list', { name: '最近删除' }).getByRole('listitem')
const toast = (page: Page) => page.getByTestId('toast-stack')

test('「最近删除」：图标栏底部一格带数；30 天里删的都列（刚删的写「刚才」），31 天前的、挪动改名的不列；看一看是删除前的内容（只能看）；放回回到原来的文件夹、一次提交、底栏撤销', async () => {
  test.setTimeout(150_000)
  const run = await launch({ '收件箱/草稿 2.md': '# 草稿 2\n\n还没想好写什么。\n', '写作/日记.md': '# 日记\n\n今天。\n' }, {}, history)
  const { page, vault } = run
  const count = () => Number(git(vault, ['rev-list', '--count', 'HEAD']))
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: '文件', exact: true }).click()
    // 图标栏底部那一格：30 天里删了 2 篇
    await expect(trashRow(page)).toBeVisible()
    await expect(count$(page)).toHaveText('2')

    // 在树里删一篇（右键「移到废纸篓」，还没提交）：马上算进来，写「刚才」
    await armMenus(run)
    const draft = tree(page).getByRole('treeitem', { name: /^草稿 2/ })
    if (!(await draft.isVisible())) await tree(page).getByRole('button', { name: '展开 收件箱' }).click()
    await draft.click({ button: 'right' })
    await pickMenu(run, '移到废纸篓')
    await expect.poll(() => existsSync(join(vault, '收件箱/草稿 2.md'))).toBe(false)
    await expect(count$(page)).toHaveText('3')

    // 点那一格：左栏换成「最近删掉的」，新的在前；挪动、改名、31 天前删的都不在
    await trashRow(page).click()
    await expect(panel(page).getByRole('heading', { name: '最近删除' })).toBeVisible()
    await expect(panel(page).locator('.del-sub')).toHaveText('30 天内删除的 3 篇笔记。恢复后位于原文件夹；更早删除的可在「历史」中查找。')
    await expect(rows(page).locator('.nm')).toHaveText(['草稿 2', '旧的读书计划', '冰岛行程 第一版'])
    await expect(rows(page).locator('.where')).toHaveText(['原来在「收件箱」', '原来在「写作」', '原来在「项目」'])
    await expect(rows(page).first().locator('.when')).toHaveText('刚才')
    await expect(rows(page).nth(1).locator('.when')).not.toHaveText('刚才')
    await expect(panel(page)).not.toContainText('很早删除')
    await expect(panel(page)).not.toContainText('挪走的')
    await expect(panel(page)).not.toContainText('改名前')
    // 白板画它自己的颜色方块
    await expect(rows(page).nth(2).locator('.sw')).toHaveCSS('background-color', 'rgb(201, 133, 58)')
    await expect(panel(page).locator('.del-foot')).toHaveText('30 天后自动从此处移除，文件仍保留在 Git 历史中。')

    // 指着一行：出「看一看」「放回」；看一看：中间开「最近删掉的」，是删掉前的样子，只能看
    const plan = rows(page).nth(1)
    await expect(plan.getByRole('button', { name: '查看' })).toBeHidden()
    await plan.hover()
    await expect(plan.getByRole('button', { name: '查看' })).toBeVisible()
    await expect(plan.getByRole('button', { name: '恢复' })).toBeVisible()
    await plan.getByRole('button', { name: '查看' }).click()
    await expect(tabOn(page)).toHaveText('最近删除')
    const prev = page$(page).getByRole('region', { name: '删除前的内容' })
    await expect(prev.locator('.tr-bar .t')).toContainText('「旧的读书计划」删除前的内容 ·')
    await expect(prev.locator('.tr-bar .t')).toContainText('删除 · 只能看，不能改')
    await expect(prev.getByRole('heading', { name: '旧的读书计划' })).toBeVisible()
    await expect(prev).toContainText('《巴菲特传》，每周两章，周日写一段读后感。')
    await expect(prev.locator('[contenteditable="true"], textarea, input')).toHaveCount(0)
    await expect(plan).toHaveClass(/\bon\b/)
    // 点一条（不用按钮）也一样
    await rows(page).nth(2).click()
    await expect(prev.locator('.tr-bar .t')).toContainText('「冰岛行程 第一版」删除前的内容')
    await rows(page).nth(1).click()

    // 放回「写作」：文件回到原来的文件夹、内容一个字不差，一次提交；这一行不在了，树里数字少一
    const before = count()
    await prev.getByRole('button', { name: '恢复到「写作」' }).click()
    await expect.poll(() => existsSync(join(vault, '写作/旧的读书计划.md'))).toBe(true)
    expect(readFileSync(join(vault, '写作/旧的读书计划.md'), 'utf8')).toBe(PLAN)
    await expect.poll(() => git(vault, ['log', '-1', '--format=%s'])).toBe('恢复：写作/旧的读书计划.md')
    expect(count()).toBe(before + 1)
    await expect(toast(page).getByText('「旧的读书计划」已恢复到「写作」')).toBeVisible()
    await expect(rows(page).locator('.nm')).toHaveText(['草稿 2', '冰岛行程 第一版'])
    await expect(count$(page)).toHaveText('2')
    // 底栏撤回：又回到删掉的样子，这一行回来
    await toast(page).getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => existsSync(join(vault, '写作/旧的读书计划.md'))).toBe(false)
    // 撤回是新的一次删除（反向提交），排到最前（删笔记当场就提交，「草稿 2」那次比它早，2026-11-23 附件跟着笔记走）
    await expect(rows(page).locator('.nm')).toHaveText(['旧的读书计划', '草稿 2', '冰岛行程 第一版'])

    // 刚删的那篇也能放回：照样一次「放回」提交
    const draftRow = rows(page).nth(1)
    await draftRow.hover()
    await draftRow.getByRole('button', { name: '恢复' }).click()
    await expect.poll(() => existsSync(join(vault, '收件箱/草稿 2.md'))).toBe(true)
    expect(readFileSync(join(vault, '收件箱/草稿 2.md'), 'utf8')).toBe('# 草稿 2\n\n还没想好写什么。\n')
    await expect.poll(() => git(vault, ['log', '-1', '--format=%s'])).toBe('恢复：收件箱/草稿 2.md')
    await expect(rows(page).locator('.nm')).toHaveText(['旧的读书计划', '冰岛行程 第一版'])
    await expect(count$(page)).toHaveText('2')
  } finally {
    await run.close()
  }
})

test('删笔记连着删掉的图不单列，跟着那一篇（「和1张图」）；放回时一起回来', async () => {
  test.setTimeout(120_000)
  const run = await launch({ '收件箱/有图的一篇.md': '# 有图的一篇\n\n看这张：\n\n![](../附件/收件箱/有图的一篇/截图 1.png)\n', '附件/收件箱/有图的一篇/截图 1.png': solidPng(60, 40, [200, 80, 40]) })
  const { page, vault } = run
  try {
    await page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: '文件', exact: true }).click()
    await armMenus(run)
    const note = tree(page).getByRole('treeitem', { name: /^有图的一篇/ })
    if (!(await note.isVisible())) await tree(page).getByRole('button', { name: '展开 收件箱' }).click()
    await note.click({ button: 'right' })
    await pickMenu(run, '移到废纸篓')
    const dlg = page.getByRole('dialog', { name: '将《有图的一篇》移到废纸篓？' })
    await expect(dlg.locator('.t1')).toHaveText('连同 1 张图一起移到废纸篓')
    await dlg.getByRole('button', { name: '移到废纸篓' }).click()
    await expect.poll(() => existsSync(join(vault, '附件/收件箱/有图的一篇/截图 1.png'))).toBe(false)
    await expect(count$(page)).toHaveText('1')
    await trashRow(page).click()
    await expect(rows(page).locator('.nm')).toHaveText(['有图的一篇'])
    await expect(rows(page).locator('.imgs')).toHaveText('和 1 张图')
    await rows(page).first().hover()
    await rows(page).first().getByRole('button', { name: '恢复' }).click()
    await expect.poll(() => existsSync(join(vault, '收件箱/有图的一篇.md'))).toBe(true)
    // 放回是一个一个文件写回去的：笔记先到、图紧跟着（机器忙时差一点），等它到
    await expect.poll(() => existsSync(join(vault, '附件/收件箱/有图的一篇/截图 1.png'))).toBe(true)
    await expect(toast(page).getByText('「有图的一篇」及 1 张图片已恢复到「收件箱」')).toBeVisible()
    await expect.poll(() => git(vault, ['log', '-1', '--format=%s'])).toMatch(/^恢复：/)
    expect(git(vault, ['show', '--name-only', '--format=', 'HEAD']).split('\n').sort()).toEqual(['收件箱/有图的一篇.md', '附件/收件箱/有图的一篇/截图 1.png'].sort())
    await expect(rows(page)).toHaveCount(0)
  } finally {
    await run.close()
  }
})
