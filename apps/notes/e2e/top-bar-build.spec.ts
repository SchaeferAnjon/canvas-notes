// 「顶栏新建菜单、标签列表、右侧图标栏、弹框主题色」施工（2026-11-27 用户在设计页 179 选定）：
// ① 标题栏「+ 新建 | ⌄」两颗分得开，小箭头菜单里「新建文件夹」照左栏「文件」头上那颗的规矩建、树里原地改名；菜单底下临时挑了地方就建在那里
// ② 「N 个标签 ⌄」一直在，标签放不下时动作只留图标；点开能搜、按文件夹 / 按最近看、↑↓↵、× 关一个、「关闭 3 天没看的」「关闭其他」能撤回；⇧⌘A 也开
// ③ 右键右侧图标栏：加粗的「右侧图标栏」勾选菜单，勾掉就藏、「隐藏「X」」、「恢复默认」；按住一格拖着换位置；设置 › 外观同一张表，两边改的是同一份
// ④ 弹层、菜单底色掺一点主题色（浅色 6%、深色 5%）
import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView, openNote, rail, railItems, tabOn } from './app'

const files: Record<string, string> = {
  '收件箱/冰岛.md': '# 冰岛\n',
  '课程/线性代数/第1讲 向量空间.md': '# 第1讲 向量空间\n\n## 定义\n',
  '课程/线性代数/第2讲 线性无关.md': '# 第2讲 线性无关\n',
  '课程/线性代数/第3讲 线性映射.md': '# 第3讲 线性映射\n',
  '课程/机器学习/梯度下降.md': '# 梯度下降\n',
  '阅读/巴菲特传.md': '# 巴菲特传\n',
  '写作/小论文计划.md': '# 小论文计划\n',
}
const chev = (page: Page) => page.locator('.titlebar').getByRole('button', { name: '新建白板、数据库、文件夹' })
const menu = (page: Page) => page.getByRole('dialog', { name: '新建', exact: true })
const tabsPop = (page: Page) => page.getByRole('dialog', { name: '打开的标签页' })
const rows = (page: Page) => tabsPop(page).getByRole('option')
const settingsOf = (run: { userData: string }) => JSON.parse(readFileSync(join(run.userData, 'settings.json'), 'utf8')) as { appearance: { rightBar?: { order: string[]; hidden: string[] } } }

test('① 「+ 新建」带字、和小箭头分开；菜单里「新建文件夹」照左栏规矩建在开着的文件所在的文件夹，树里原地改名；挑了地方就建在那里', async () => {
  const run = await launch(files)
  const { page, vault } = run
  try {
    // 「+ 新建」写着字，点它新建文档（和以前点「+」一样）
    const plus = page.locator('.titlebar').getByRole('button', { name: '新建文档', exact: true })
    await expect(plus).toHaveText('新建')
    await expect(chev(page)).toBeVisible()
    const pb = (await plus.boundingBox())!
    const cb = (await chev(page).boundingBox())!
    // 两颗挨着、中间一道竖线（小箭头左边框）
    expect(Math.abs(cb.x - (pb.x + pb.width))).toBeLessThan(1.5)
    expect(await chev(page).evaluate((e) => getComputedStyle(e).borderLeftWidth)).toBe('1px')
    await plus.click()
    await expect(tabOn(page)).toHaveText('未命名')
    await expect.poll(() => existsSync(join(vault, '收件箱/未命名.md'))).toBe(true)

    // 开着「第3讲」：新建文件夹建在它所在的「线性代数」里（左栏「文件」头上那颗同一个规矩），右边灰字写着
    await openNote(page, '第3讲 线性映射')
    await chev(page).click()
    const folderItem = menu(page).getByRole('menuitem', { name: /新建文件夹/ })
    await expect(folderItem).toHaveText(/新建文件夹\s*线性代数/)
    await folderItem.click()
    await expect(menu(page)).toHaveCount(0)
    const input = page.locator('aside.side .ft-new input')
    await expect(input).toBeFocused()
    await page.keyboard.type('习题')
    await page.keyboard.press('Enter')
    await expect.poll(() => existsSync(join(vault, '课程/线性代数/习题'))).toBe(true)

    // 菜单底下「放进」临时挑了「写作」：文件夹建在写作里
    await chev(page).click()
    await menu(page).locator('.ne-chip').click()
    const picker = page.getByRole('dialog', { name: '移到' })
    await expect(picker).toBeVisible()
    await picker.getByRole('menuitem', { name: '写作' }).click()
    await expect(menu(page).locator('.ne-chip')).toHaveText('写作')
    await expect(menu(page).getByRole('menuitem', { name: /新建文件夹/ })).toHaveText(/新建文件夹\s*写作/)
    await menu(page).getByRole('menuitem', { name: /新建文件夹/ }).click()
    await expect(page.locator('aside.side .ft-new input')).toBeFocused()
    await page.keyboard.type('草稿')
    await page.keyboard.press('Enter')
    await expect.poll(() => existsSync(join(vault, '写作/草稿'))).toBe(true)
  } finally {
    await run.close()
  }
})

test('② 「N 个标签」一直在；放不下时动作只留图标；列表能搜、↑↓↵、× 关一个、按最近看；「关闭其他」可撤销；⇧⌘A 也开', async () => {
  const run = await launch(files)
  const { page } = run
  try {
    const more = page.getByTestId('tab-more')
    await expect(more).toHaveText('1 个标签页')
    // 动作带字（放得下）
    await openNote(page, '冰岛')
    const lb = page.locator('.tabs[data-strip="0"] .acts .lb').first()
    await expect(lb).toBeVisible()
    for (const n of ['第1讲 向量空间', '第2讲 线性无关', '第3讲 线性映射', '梯度下降', '巴菲特传', '小论文计划']) await openNote(page, n)
    await expect(more).toHaveText('8 个标签页')
    // 开很多、窗口窄：标签放不下，动作只留图标
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1100, 800))
    await expect(page.locator('main.center')).toHaveClass(/\btight\b/)
    await expect(lb).toBeHidden()

    // 点开：搜索框拿到焦点，打「线性」：名字里有的两篇、文件夹名里有的「第1讲」，命中数「3 / 8」，按文件夹分组
    await more.click()
    await expect(tabsPop(page)).toBeVisible()
    await expect(tabsPop(page).getByRole('textbox', { name: '搜索标签页' })).toBeFocused()
    await page.keyboard.type('线性')
    await expect(rows(page)).toHaveText(['第1讲 向量空间', '第2讲 线性无关', '第3讲 线性映射'])
    await expect(tabsPop(page).locator('.tl-find .n')).toHaveText('3 / 8')
    await expect(tabsPop(page).locator('.tl-gh')).toHaveText([/课程\/线性代数\s*3/])
    await expect(tabsPop(page).locator('mark').first()).toHaveText('线性')
    // ↓↓ 再 ↵：打开第三行，列表收起
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(tabsPop(page)).toHaveCount(0)
    await expect(tabOn(page)).toHaveText('第3讲 线性映射')

    // ⇧⌘A 也开；× 关一个，列表不收
    await page.keyboard.press('Meta+Shift+a')
    await expect(tabsPop(page)).toBeVisible()
    await expect(rows(page)).toHaveCount(8)
    await expect(rows(page).filter({ hasText: '第3讲 线性映射' })).toHaveAttribute('aria-selected', 'true')
    await expect(rows(page).filter({ hasText: '第3讲 线性映射' })).toContainText('当前查看')
    await rows(page).filter({ hasText: '冰岛' }).hover()
    await tabsPop(page).getByRole('button', { name: '关闭「冰岛」' }).click()
    await expect(rows(page)).toHaveCount(7)
    await expect(more).toHaveText('7 个标签页')
    // 按最近看：正在看的第一个，上一个在前面的「小论文计划」第二（↓ 走过的不算看）
    await tabsPop(page).getByRole('radio', { name: '按最近查看' }).click()
    await expect(rows(page).first()).toContainText('第3讲 线性映射')
    await expect(rows(page).nth(1)).toContainText('小论文计划')
    // 关闭其他：只剩正在看的；底栏撤回放回原来的位置
    await tabsPop(page).getByRole('button', { name: '关闭其他' }).click()
    await expect(tabsPop(page)).toHaveCount(0)
    await expect(more).toHaveText('1 个标签页')
    await expect(page.getByTestId('toast')).toContainText('已关闭 6 个标签页')
    await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click()
    await expect(more).toHaveText('7 个标签页')
    await expect(page.locator('.tabs[data-strip="0"] .tlist .tab .truncate')).toHaveText(['首页', '第1讲 向量空间', '第2讲 线性无关', '第3讲 线性映射', '梯度下降', '巴菲特传', '小论文计划'])
    await expect(tabOn(page)).toHaveText('第3讲 线性映射')
  } finally {
    await run.close()
  }
})

test('② 「关闭 3 天没看的」：只关 3 天以上没在前面的，正在看的不关；记住按什么排', async () => {
  const run = await launch(files)
  const { page, vault } = run
  try {
    for (const n of ['冰岛', '第1讲 向量空间', '梯度下降', '巴菲特传']) await openNote(page, n)
    // 把「冰岛」「梯度下降」上次在前面的时间改成 4 天前，重开窗口（标签照旧恢复）
    await page.evaluate((v) => {
      const k = `cn.tabSeen:${v}`
      const seen = JSON.parse(localStorage.getItem(k) ?? '{}') as Record<string, number>
      const ids = [...document.querySelectorAll<HTMLElement>('.tabs[data-strip="0"] .tlist .tab')].filter((t) => /冰岛|梯度下降/.test(t.textContent ?? '')).map((t) => t.dataset.tab!)
      for (const id of ids) seen[id] = Date.now() - 4 * 24 * 3600 * 1000
      localStorage.setItem(k, JSON.stringify(seen))
    }, vault)
    await page.reload()
    await expect(tabOn(page)).toHaveText('巴菲特传')
    await page.getByTestId('tab-more').click()
    const old = tabsPop(page).getByRole('button', { name: '关闭 3 天未查看的（2）' })
    await expect(old).toBeEnabled()
    await tabsPop(page).getByRole('radio', { name: '按最近查看' }).click()
    await old.click()
    await expect(page.locator('.tabs[data-strip="0"] .tlist .tab .truncate')).toHaveText(['首页', '第1讲 向量空间', '巴菲特传'])
    await expect(page.getByTestId('toast')).toContainText('已关闭 2 个标签页')
    // 再开：记着「按最近看」，没有 3 天没看的了，那颗灰着
    await page.getByTestId('tab-more').click()
    await expect(tabsPop(page).getByRole('radio', { name: '按最近查看' })).toHaveAttribute('aria-checked', 'true')
    await expect(tabsPop(page).getByRole('button', { name: '关闭 3 天未查看的' })).toBeDisabled()
  } finally {
    await run.close()
  }
})

test('③ 右键右侧图标栏：加粗的标题、勾掉就藏、隐藏这一格、拖着换位置、恢复默认；设置 › 外观里同一张表', async () => {
  const run = await launch(files)
  const { page } = run
  try {
    await openNote(page, '第1讲 向量空间')
    const all = ['笔记', '大纲', '相关', '网页', '微信读书', '记录', '自动化', '历史']
    expect(await railItems(page)).toEqual(all)
    // 右键「大纲」：菜单头上加粗的「右侧图标栏」，每格一行，都打着勾；淡着的几格写什么时候能用
    await rail(page).getByRole('button', { name: '大纲', exact: true }).click({ button: 'right' })
    const m = page.getByRole('dialog', { name: '右侧图标栏' })
    await expect(m).toBeVisible()
    const title = m.locator('.mh').first()
    await expect(title).toHaveText('右侧图标栏')
    expect(await title.evaluate((e) => getComputedStyle(e).fontWeight)).toBe('600')
    await expect(m.getByRole('menuitemcheckbox')).toHaveText([/笔记\s*读 PDF · 配对网页/, '大纲', '相关', '网页', /微信读书\s*插件/, /记录\s*数据库记录/, /自动化\s*数据库块/, '历史'])
    for (const c of await m.getByRole('menuitemcheckbox').all()) await expect(c).toHaveAttribute('aria-checked', 'true')
    await expect(m.getByRole('menuitem', { name: '恢复默认' })).toBeDisabled()
    // 勾掉「记录」：图标栏上没了，存进设置
    await m.getByRole('menuitemcheckbox', { name: /记录/ }).click()
    await expect(m).toHaveCount(0)
    expect(await railItems(page)).toEqual(all.filter((x) => x !== '记录'))
    await expect.poll(() => settingsOf(run).appearance.rightBar?.hidden).toEqual(['record'])
    // 右键「大纲」→「隐藏「大纲」」
    await rail(page).getByRole('button', { name: '大纲', exact: true }).click({ button: 'right' })
    await m.getByRole('menuitem', { name: '隐藏「大纲」' }).click()
    expect(await railItems(page)).toEqual(['笔记', '相关', '网页', '微信读书', '自动化', '历史'])

    // 按住「历史」拖到「网页」上半：放到它前面
    const h = (await rail(page).getByRole('button', { name: '历史', exact: true }).boundingBox())!
    const w = (await rail(page).getByRole('button', { name: '网页', exact: true }).boundingBox())!
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    await page.mouse.down()
    await page.mouse.move(h.x + h.width / 2 + 4, h.y + h.height / 2 - 4, { steps: 3 })
    await page.mouse.move(w.x + w.width / 2, w.y + 6, { steps: 8 })
    await page.mouse.move(w.x + w.width / 2 + 1, w.y + 6)
    await page.mouse.move(w.x + w.width / 2, w.y + 6)
    await expect(page.getByTestId('bar-drop-line')).toBeVisible()
    // 落点只有一道线，不写「松手：挪到这里」（2026-11-27 用户定拿掉）
    await expect(page.getByTestId('bar-drop-say')).toHaveCount(0)
    await page.mouse.up()
    expect(await railItems(page)).toEqual(['笔记', '相关', '历史', '网页', '微信读书', '自动化'])

    // 设置 › 外观：同一张表，开关和图标栏一样；把「记录」开回来，图标栏上马上有
    await page.keyboard.press('Meta+,')
    const set = page.getByRole('dialog').first()
    await set.getByRole('button', { name: '外观', exact: true }).first().click()
    const table = set.getByRole('list', { name: '右侧图标栏' })
    await table.scrollIntoViewIfNeeded()
    // 藏起来的格子留在原来的位置（开回来不跳）
    await expect(table.getByRole('listitem')).toHaveText([/笔记/, /大纲/, /相关/, /历史/, /网页/, /微信读书/, /记录/, /自动化/])
    await expect(table.getByRole('switch', { name: '显示「大纲」' })).toHaveAttribute('aria-checked', 'false')
    await table.getByRole('switch', { name: '显示「记录」' }).click()
    await expect.poll(async () => (await railItems(page)).includes('记录')).toBe(true)
    // 表里按住「自动化」拖到「相关」上半：图标栏跟着换
    const from = (await table.getByRole('listitem').filter({ hasText: '自动化' }).boundingBox())!
    const to = (await table.getByRole('listitem').filter({ hasText: '相关' }).boundingBox())!
    await page.mouse.move(from.x + 40, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + 44, from.y + from.height / 2 - 4, { steps: 3 })
    await page.mouse.move(to.x + 40, to.y + 6, { steps: 8 })
    await page.mouse.move(to.x + 41, to.y + 6)
    await page.mouse.move(to.x + 40, to.y + 6)
    await expect(table.locator('.rb-row.over')).toHaveCount(1)
    await page.mouse.up()
    await expect(table.getByRole('listitem')).toHaveText([/笔记/, /大纲/, /自动化/, /相关/, /历史/, /网页/, /微信读书/, /记录/])
    await expect.poll(() => railItems(page)).toEqual(['笔记', '自动化', '相关', '历史', '网页', '微信读书', '记录'])
    await page.keyboard.press('Escape')

    // 恢复默认：回到原来那 8 格
    await rail(page).getByRole('button', { name: '相关', exact: true }).click({ button: 'right' })
    await m.getByRole('menuitem', { name: '恢复默认' }).click()
    expect(await railItems(page)).toEqual(all)
    await expect.poll(() => settingsOf(run).appearance.rightBar).toEqual({ order: [], hidden: [] })
  } finally {
    await run.close()
  }
})

test('④ 弹层、菜单的底色掺了主题色：薄荷浅色掺 6%、深湖深色掺 5%（「+ 新建」菜单、⌘K）', async () => {
  for (const [skin, want] of [
    ['mint', 'rgb(242, 247, 244)'],
    ['petrol', 'rgb(8, 59, 70)'],
  ] as const) {
    const run = await launch(files, {}, (vault) => {
      const ud = join(vault, '..', 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b', winBg: 'none' } }))
    })
    const { page } = run
    try {
      await chev(page).click()
      await expect(menu(page)).toBeVisible()
      expect(await menu(page).evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(want)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Meta+k')
      const k = page.getByRole('dialog').first()
      await expect(k).toBeVisible()
      // ⌘K 搜索框：底色是 --pop（B 风格的面板实底）
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--pop').trim())).toBe(skin === 'mint' ? '#f2f7f4' : '#083b46')
    } finally {
      await run.close()
    }
  }
})

test('左栏收起时也能新建文件夹：左栏打开到「文件」，没开着库里的文件就建在最外层', async () => {
  const run = await launch(files)
  const { page, vault } = run
  try {
    await page.keyboard.press('Meta+Backslash')
    await expect(page.locator('.win')).toHaveClass(/side-hidden/)
    await chev(page).click()
    await expect(menu(page).getByRole('menuitem', { name: /新建文件夹/ })).toHaveText(/新建文件夹\s*测试库/)
    await menu(page).getByRole('menuitem', { name: /新建文件夹/ }).click()
    await expect(page.locator('aside.side .ft-new input')).toBeFocused()
    await page.keyboard.type('最外层的')
    await page.keyboard.press('Enter')
    await expect.poll(() => existsSync(join(vault, '最外层的'))).toBe(true)
    await leftView(page, '文件')
  } finally {
    await run.close()
  }
})

test('弹层、菜单的标题全软件一样加粗（左栏「排序」、右侧图标栏）；新建文件夹不再弹「建好了」', async () => {
  const run = await launch(files)
  const { page } = run
  try {
    await leftView(page, '文件')
    const side = page.locator('aside.side')
    await side.getByRole('button', { name: '排序', exact: true }).click()
    const head = page.getByRole('dialog', { name: '排序' }).locator('.mh').first()
    await expect(head).toHaveText('排序')
    expect(await head.evaluate((e) => [getComputedStyle(e).fontWeight, getComputedStyle(e).fontSize])).toEqual(['600', '13px'])
    await page.keyboard.press('Escape')
    // 新建文件夹：树里原地出现，底栏不说「建好了」
    await side.locator('.vh').getByRole('button', { name: '新建文件夹' }).click()
    await page.keyboard.type('空的')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('tree', { name: '全部文件' }).getByRole('treeitem').filter({ hasText: '空的' })).toHaveCount(1)
    await page.waitForTimeout(500)
    await expect(page.getByTestId('toast')).toHaveCount(0)
  } finally {
    await run.close()
  }
})
