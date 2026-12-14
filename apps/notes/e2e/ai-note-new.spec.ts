// AI 记笔记「新建笔记…」（task-ger8k，用户「这里为什么是收件箱新建笔记呢 为什么不是新建笔记 然后你可以选目录」）：
// 右栏 AI 输入框下面「《…》▾」的菜单里，以前是「收件箱新建一篇」，改成「新建笔记…」：就地展开名称框（先填「和 AI 聊：…」，能改）、
// 「位置 [文件夹 ⌄]」（默认当前这篇旁边，中间不是文件就这段对话关联的文件夹）、「新建」。胶囊和标题栏「+ 新建 ⌄」菜单底下那颗是同一个 FolderChip，
// 弹同一个 MovePicker（最近使用、搜索文件夹、全部文件夹，收件箱是其中一个）。建好后这一问一答记进新的那篇。
// 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1）。
import { expect, test, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, type Running, sendButton, tabOn } from './app'

const PROJ = '项目/study project 2'
const PLAN = `${PROJ}/计划与调研/进度与计划.md`
const files = {
  [PLAN]: '# 进度与计划\n\n第一组结果预计 12/18 到 12/20 出来。\n',
  [`${PROJ}/计划与调研/能跑的数据集.md`]: '# 能跑的数据集\n\nFER2013、RAF-DB 两个能直接跑。\n',
  [`${PROJ}/论文/占位.md`]: '# 占位\n',
  '写作/去冰岛之前.md': '# 去冰岛之前\n',
  '收件箱/冰岛.md': '# 冰岛\n',
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const noteMenu = (page: Page) => page.getByTestId('ai-note-menu')
const picker = (page: Page) => page.getByRole('dialog', { name: '移到' })
const read = (run: Running, rel: string) => (existsSync(join(run.vault, rel)) ? readFileSync(join(run.vault, rel), 'utf8') : null)
/** 最近几次提交的说明（开关存进库的那次提交可能排在后面） */
const commits = (run: Running) => execFileSync('git', ['-C', run.vault, 'log', '-5', '--format=%s'], { encoding: 'utf8' }).trim().split('\n')
const openUrl = (run: Running, file: string) => run.app.evaluate(({ app }, u) => app.emit('open-url', { preventDefault: () => undefined }, u), 'canvas-notes://open?file=' + encodeURIComponent(file))

async function ask(page: Page, q: string): Promise<Locator> {
  const msgs = chat(page).getByTestId('ai-msg')
  const n = await msgs.count()
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(q)
  await box.press('Enter')
  await expect(msgs.nth(n).locator('.txt')).toContainText('这是测试回答', { timeout: 15_000 })
  await expect(sendButton(chat(page))).toBeVisible()
  return msgs.nth(n)
}

/** 「《…》▾」打开菜单，点「新建笔记…」，返回展开的那一块 */
async function openNew(page: Page): Promise<Locator> {
  await chat(page).getByTestId('ai-note-target').click()
  await noteMenu(page).getByTestId('ai-note-to-new').click()
  const box = noteMenu(page).getByTestId('ai-note-new')
  await expect(box).toBeVisible()
  return box
}

test('「新建笔记…」：默认当前这篇旁边、改标题；换最近使用、搜索、收件箱各建一篇，一问一答都记进新的那篇；和标题栏新建菜单同一颗胶囊、同一个选择器', async () => {
  test.setTimeout(240_000)
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page, app } = run
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))

    // 0. 标题栏「+ 新建 ⌄」菜单底下「位置」那颗：FolderChip，弹「选择文件夹…」的 MovePicker；挑了写作建一篇（写作进「最近使用」）
    await page.locator('.titlebar').getByRole('button', { name: '新建白板、数据库、文件夹' }).click()
    const newMenu = page.getByRole('dialog', { name: '新建', exact: true })
    await newMenu.locator('.fchip').click()
    await expect(picker(page)).toBeVisible()
    await expect(picker(page).locator('.mv-hd')).toHaveText('选择文件夹…')
    // 现在选着的（收件箱）打勾
    await expect(picker(page).getByRole('menuitem', { name: '收件箱' }).locator('.ck')).toBeVisible()
    const topPicker = await picker(page).evaluate((el) => el.className)
    await picker(page).getByRole('menuitem', { name: '写作' }).click()
    await expect(newMenu.locator('.fchip')).toHaveText('写作')
    await newMenu.getByRole('menuitem', { name: '新建文档' }).click()
    await expect.poll(() => existsSync(join(run.vault, '写作/未命名.md'))).toBe(true)

    // 1. 关联文件夹（项目/study project 2）的对话，中间开着《进度与计划》
    await openUrl(run, PROJ)
    await expect(tabOn(page)).toHaveText('study project 2')
    await page.keyboard.press('Meta+j')
    await expect(chat(page).getByTestId('ai-conv')).toHaveAttribute('data-link', 'folder')
    // 中间是文件夹首页：默认放进关联的这个文件夹
    await chat(page).getByTestId('ai-note-target').click()
    await expect(noteMenu(page)).not.toContainText('收件箱新建一篇')
    await expect(noteMenu(page).getByRole('menuitem')).toHaveText(['新建笔记…', '搜索笔记…'])
    await noteMenu(page).getByTestId('ai-note-to-new').click()
    await expect(noteMenu(page).locator('.fchip')).toHaveText('study project 2')
    await page.keyboard.press('Escape')
    await expect(noteMenu(page)).toHaveCount(0)
    // 问过一句的对话换到这个文件夹里的一篇也还是这段（AI 看得到跟着眼前文档）
    await ask(page, '这周先做哪一步？')
    await openUrl(run, PLAN)
    await expect(tabOn(page)).toHaveText('进度与计划')
    await expect(chat(page).getByTestId('ai-conv')).toHaveText('study project 2')

    // 2. 拨开「记笔记」：先问记进哪篇；「新建笔记…」默认放在《进度与计划》旁边，名字先填「和 AI 聊：…」整个选着
    await chat(page).getByTestId('ai-note-main').click()
    await expect(noteMenu(page)).toBeVisible()
    await noteMenu(page).getByTestId('ai-note-to-new').click()
    const box = noteMenu(page).getByTestId('ai-note-new')
    const name = box.getByRole('textbox', { name: '名称' })
    await expect(name).toBeFocused()
    await expect(name).toHaveValue('和 AI 聊：这周先做哪一步')
    expect(await name.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, '和 AI 聊：这周先做哪一步'.length])
    await expect(box.locator('.fchip')).toHaveText('计划与调研')
    await expect(box.locator('.fchip')).toHaveAttribute('title', /计划与调研$/)
    // 改标题：直接打字换掉；回车建
    await page.keyboard.type('组会提纲')
    await expect(name).toHaveValue('组会提纲')
    await name.press('Enter')
    await expect(noteMenu(page)).toHaveCount(0)
    await expect(chat(page).getByTestId('ai-note-target')).toHaveText('《组会提纲》')
    const tip = chat(page).getByTestId('ai-note-tip')
    await expect(tip).toContainText('前 1 问未记录')
    await tip.getByRole('button', { name: '补录' }).click()
    const NOTE1 = `${PROJ}/计划与调研/组会提纲.md`
    await expect.poll(() => read(run, NOTE1)).toContain('### 这周先做哪一步？')
    expect(read(run, NOTE1)!.startsWith('# 组会提纲\n')).toBe(true)
    await expect.poll(() => commits(run)).toContain('笔记：组会提纲 · 这周先做哪一步？')
    // 开着接着问：照样记进这篇
    const a2 = await ask(page, '数据集先用哪个？')
    await expect(a2.getByTestId('ai-noted')).toHaveAttribute('data-state', 'done', { timeout: 15_000 })
    expect(read(run, NOTE1)).toContain('### 数据集先用哪个？')

    // 3. 再新建一篇，换最近使用的文件夹：同一种选择器（同一个类名、同一句头），最近使用里有刚才在标题栏挑的写作
    let nb = await openNew(page)
    await nb.locator('.fchip').click()
    await expect(picker(page)).toBeVisible()
    expect(await picker(page).evaluate((el) => el.className)).toBe(topPicker)
    await expect(picker(page).locator('.mv-hd')).toHaveText('选择文件夹…')
    // 现在选着的（计划与调研）打勾、光标停在它上面
    await expect(picker(page).locator('.mi.kb')).toContainText('计划与调研')
    await expect(picker(page).locator('.mi.kb .ck')).toBeVisible()
    await expect(picker(page).locator('.mh').first()).toHaveText('最近使用')
    await expect(picker(page).getByRole('menuitem').first()).toHaveText('写作')
    await picker(page).getByRole('menuitem').first().click()
    await expect(picker(page)).toHaveCount(0)
    // 挑了文件夹菜单还开着，胶囊换成写作；点「新建」
    await expect(nb.locator('.fchip')).toHaveText('写作')
    await nb.getByRole('button', { name: '新建' }).click()
    await expect(noteMenu(page)).toHaveCount(0)
    await expect(chat(page).getByTestId('ai-note-target')).toContainText('和 AI 聊：')
    await ask(page, '游记开头怎么写？')
    const NOTE2 = '写作/和 AI 聊：这周先做哪一步.md'
    await expect.poll(() => read(run, NOTE2)).toContain('### 游记开头怎么写？')

    // 4. 搜一个文件夹：打「论文」回车
    nb = await openNew(page)
    await nb.getByRole('textbox', { name: '名称' }).fill('读论文的问题')
    await nb.locator('.fchip').click()
    await picker(page).getByRole('searchbox', { name: '搜索文件夹' }).fill('论文')
    await expect(picker(page).locator('.mh').first()).toHaveText('找到的')
    await page.keyboard.press('Enter')
    await expect(picker(page)).toHaveCount(0)
    await expect(nb.locator('.fchip')).toHaveText('论文')
    await nb.getByRole('button', { name: '新建' }).click()
    await ask(page, 'ASCERTAIN 用了哪些信号？')
    const NOTE3 = `${PROJ}/论文/读论文的问题.md`
    await expect.poll(() => read(run, NOTE3)).toContain('### ASCERTAIN 用了哪些信号？')

    // 5. 选收件箱；名字撞了加「 2」
    nb = await openNew(page)
    await nb.getByRole('textbox', { name: '名称' }).fill('冰岛')
    await nb.locator('.fchip').click()
    await picker(page).getByRole('menuitem', { name: '收件箱' }).click()
    await expect(nb.locator('.fchip')).toHaveText('收件箱')
    await nb.getByRole('button', { name: '新建' }).click()
    await expect(chat(page).getByTestId('ai-note-target')).toHaveText('《冰岛 2》')
    await ask(page, '冰岛几月去最好？')
    await expect.poll(() => read(run, '收件箱/冰岛 2.md')).toContain('### 冰岛几月去最好？')
    expect(read(run, '收件箱/冰岛.md')).toBe('# 冰岛\n')

    // 前面几篇各只有自己那一问
    expect(read(run, NOTE1)).not.toContain('游记开头怎么写')
    expect(read(run, NOTE2)).not.toContain('ASCERTAIN')
    // 名称空着不能建
    nb = await openNew(page)
    await nb.getByRole('textbox', { name: '名称' }).fill('  ')
    await expect(nb.getByRole('button', { name: '新建' })).toBeDisabled()
    // Esc 先收选文件夹的小框，菜单还在；再 Esc 收菜单
    await nb.locator('.fchip').click()
    await expect(picker(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    await expect(noteMenu(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(noteMenu(page)).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await run.close()
  }
})

test('看文档时菜单里也有「新建笔记…」：默认放在这篇旁边，选好后回答记进新的那篇、这篇本身不动', async () => {
  test.setTimeout(180_000)
  const run = await launch(files, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await openUrl(run, PLAN)
    await expect(tabOn(page)).toHaveText('进度与计划')
    await page.keyboard.press('Meta+j')
    await expect(chat(page).getByTestId('ai-conv')).toHaveAttribute('data-link', 'doc')
    await chat(page).getByTestId('ai-note-target').click()
    await expect(noteMenu(page).getByRole('menuitemradio')).toHaveText([/进度与计划/, '换一篇…', '新建笔记…'])
    await noteMenu(page).getByTestId('ai-note-to-new').click()
    const nb = noteMenu(page).getByTestId('ai-note-new')
    await expect(nb.locator('.fchip')).toHaveText('计划与调研')
    await nb.getByRole('textbox', { name: '名称' }).fill('进度问答')
    await nb.getByRole('button', { name: '新建' }).click()
    await expect(chat(page).getByTestId('ai-note-target')).toHaveText('《进度问答》')
    await chat(page).getByTestId('ai-note-main').click()
    await ask(page, '第一组结果什么时候出？')
    const NEW = `${PROJ}/计划与调研/进度问答.md`
    await expect.poll(() => read(run, NEW)).toContain('### 第一组结果什么时候出？')
    expect(read(run, PLAN)).toBe(files[PLAN])
  } finally {
    await run.close()
  }
})
