/**
 * 表格照 Obsidian 补的五件（task-84e7a，用户 2026-12-09「这里开始做」）：照用户的路径真点、真按键。
 * - 鼠标挨着表格右边框、下边框出细条「+」，点了加一列、一行，进新的那一格打字；再往外点还是进这一行最后一格；
 * - 右键一格：表格那几项（和把手菜单同一份）加上文档右键菜单的剪切、复制、粘贴，每一项点了改文件、⌘Z 一下撤回；
 * - 按一列排序：数字按数、字按拼音、空格子最后，只换行的先后，表头、第二行、每一行的字一字不动；
 * - 点行把手、列把手选中整行、整列（菜单跟着出来），选中后复制、退格清空、菜单里删掉；
 * - 格子里连点三下选中整张表：复制得到整张表，退格删掉，⌘Z 回来。
 * 窄栏（右栏开着）里 + 和右键照样能用。一律无头、临时库、编的内容。
 */
import { expect, type Page, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitStatus, launch, openAi, openNote, pane, type Running, waitSaved } from './app'
import { FILES, NOTE, TABLE } from './84e7a-sample'
import { armMenus, openedMenu, pickMenu } from './menu'

test.setTimeout(180_000)

/** 表格在文件里从第几行起（0 数）：表头 4、第二行 5、第一行 6 */
const T0 = 4

const table = (page: Page) => pane(page).locator('[data-part="表格"]').first()
const cell = (page: Page, row: number, col: number) => table(page).locator(`[data-row="${row}"][data-col="${col}"]`)
const file = (run: Running) => readFileSync(join(run.vault, '阅读清单.md'), 'utf8')
const L = NOTE.split('\n')
/** 等文件改了（每一步都从原文起）、存好，再读文件 */
const saved = async (run: Running) => {
  await expect.poll(() => file(run), { timeout: 10_000 }).not.toBe(NOTE)
  await waitSaved(run.page)
  return file(run)
}
/** ⌘Z 一下回到原文（存好、git 干净） */
async function undoToStart(run: Running) {
  await run.page.keyboard.press('Meta+z')
  await expect.poll(() => file(run), { timeout: 10_000 }).toBe(NOTE)
  await expect.poll(() => gitStatus(run.vault), { timeout: 10_000 }).toBe('')
}
/** 焦点在哪一格：[行, 列, 'edit' | 'sel']；不在格子里给 null */
const focus = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null
    const td = a?.closest('td,th') as HTMLElement | null
    return td?.closest('[data-part="表格"]') ? [Number(td.dataset.row), Number(td.dataset.col), a!.classList.contains('cm-cellin') ? 'edit' : 'sel'] : null
  })
/** 选中的整行 / 整列有哪几格 */
const spanned = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.pane:not([hidden]) [data-part="表格"] .tbl-sel'), (e) => [Number(e.dataset.row), Number(e.dataset.col)]))
/** 往焦点上发一个 copy 事件，读出软件放进去的字（不碰系统剪贴板） */
const copy = (page: Page) =>
  page.evaluate(() => {
    const dt = new DataTransfer()
    ;(document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }))
    return dt.getData('text/plain')
  })
/** 文档的选区 */
const docSel = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('.pane:not([hidden]) .cm-content') as HTMLElement & { cmTile: { view: { state: { selection: { main: { from: number; to: number } } } } } }
    const s = el.cmTile.view.state.selection.main
    return [s.from, s.to]
  })

async function open(size: [number, number] = [1440, 900]) {
  const run = await launch(FILES)
  await run.app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setSize(w!, h!), size)
  await openNote(run.page, '阅读清单')
  await expect(table(run.page).locator('tbody tr')).toHaveCount(5)
  return run
}

/** 鼠标挪到表格右边框外 dx、下边框外 dy（相对表格本身，不是横滑那一层） */
async function nearEdge(page: Page, edge: 'right' | 'bottom', d: number) {
  const tb = (await table(page).locator('table').boundingBox())!
  const vis = (await table(page).boundingBox())!
  const right = Math.min(tb.x + tb.width, vis.x + vis.width)
  if (edge === 'right') await page.mouse.move(right + d, tb.y + tb.height / 2, { steps: 4 })
  else await page.mouse.move(vis.x + Math.min(tb.width, vis.width) / 2, tb.y + tb.height + d, { steps: 4 })
}

test('表格右边、下边的「+」：挨着边框才露，点了加一列、一行，进新格子打字；再往外点还是进这一行最后一格；⌘Z 一步一步撤销', async () => {
  const run = await open()
  const { page } = run
  try {
    const addCol = pane(page).locator('.tbl-add-col')
    const addRow = pane(page).locator('.tbl-add-row')
    await expect(addCol).toBeHidden()
    // 挨着右边框（外面 8 像素）：右边的「+」露出来，下边的不露
    await nearEdge(page, 'right', 8)
    await expect(addCol).toBeVisible()
    await expect(addRow).toBeHidden()
    // 离远了（外面 30 像素）收起
    await nearEdge(page, 'right', 30)
    await expect(addCol).toBeHidden()
    // 挨着下边框：下边的露
    await nearEdge(page, 'bottom', 8)
    await expect(addRow).toBeVisible()
    await expect(addCol).toBeHidden()

    // 点右边的「+」：每一行在最后多一格，表头新的那一格在改字
    await nearEdge(page, 'right', 8)
    await addCol.click()
    await expect(table(page).locator('thead th')).toHaveCount(5)
    expect(await focus(page)).toEqual([-1, 4, 'edit'])
    await page.keyboard.type('评分')
    await page.keyboard.press('Escape')
    const withCol = await saved(run)
    expect(withCol.split('\n').slice(T0, T0 + 7)).toEqual([
      '| 书名 | 作者 | 页数 | 状态 | 评分 |',
      '|---|---|---|---|---|',
      '| 统计学习方法 | [[李航]] | 228 | 在读 |  |',
      '| 深度学习 | 古德费洛 | 787 | 没读 |  |',
      '| 机器学习 | 周志华 | 425 | 读完 |  |',
      '| 模式识别 | 毕晓普 | 738 |  |  |',
      '| 数据挖掘导论 | 陈封能 | 96 | 没读 |  |',
    ])
    // 表格外面的行一字不动
    expect(withCol.split('\n').filter((_, i) => i < T0 || i >= T0 + 7)).toEqual(L.filter((_, i) => i < T0 || i >= T0 + 7))
    // ⌘Z：先撤打的字，再撤加的那一列
    await page.keyboard.press('Meta+z')
    await expect.poll(() => file(run).split('\n')[T0]).toBe('| 书名 | 作者 | 页数 | 状态 |  |')
    await undoToStart(run)

    // 点下边的「+」：最后多一行，进它第一格打字
    await nearEdge(page, 'bottom', 8)
    await addRow.click()
    await expect(table(page).locator('tbody tr')).toHaveCount(6)
    expect(await focus(page)).toEqual([5, 0, 'edit'])
    await page.keyboard.type('线性代数')
    await page.keyboard.press('Escape')
    expect((await saved(run)).split('\n')[T0 + 7]).toBe('| 线性代数 |  |  |  |')
    await page.keyboard.press('Meta+z')
    await expect.poll(() => file(run).split('\n')[T0 + 7]).toBe('|  |  |  |  |')
    await undoToStart(run)

    // 「+」只占挨着边框那一窄条：再往外点正文的空白，照旧进这一行最后一格（task-xickf 定的，不改）
    const row = (await cell(page, 2, 3).boundingBox())!
    const tb = (await table(page).boundingBox())!
    await page.mouse.click(tb.x + tb.width + 30, row.y + row.height / 2)
    expect(await focus(page)).toEqual([2, 3, 'edit'])
    await expect(addCol).toBeHidden()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(800)
    expect(file(run)).toBe(NOTE)
  } finally {
    await run.close()
  }
})

const MENU = ['在上方插入行', '在下方插入行', '在左侧插入列', '在右侧插入列', '—', '上移行', '下移行', '左移列', '右移列', '—', '升序', '降序', '—', '靠左', '居中', '靠右', '—', '删除行', '删除列']

test('右键一格：表格那几项（和把手菜单同一份）、剪切复制粘贴照留；每一项点了改文件只动该动的行，⌘Z 一下撤销', async () => {
  const run = await open()
  const { page } = run
  try {
    await armMenus(run)
    const ctx = async (row: number, col: number, item: string) => {
      await cell(page, row, col).click({ button: 'right' })
      await pickMenu(run, item)
    }
    // 菜单里有什么：表格几项在最上面，下面是文档右键菜单原来的几项
    await cell(page, 1, 2).click({ button: 'right' })
    const m = await openedMenu(run)
    const labels = m.map((i) => (i.type === 'separator' ? '—' : i.label))
    expect(labels.slice(0, MENU.length)).toEqual(MENU)
    for (const want of ['剪切', '拷贝', '粘贴', '撤销', '全选', '问 AI 这一块']) expect(labels).toContain(want)
    expect(m.find((i) => i.label === '剪切')!.enabled).toBe(true)
    expect(m.find((i) => i.label === '拷贝')!.enabled).toBe(true)
    // 对齐：现在是哪一种打勾
    expect(m.find((i) => i.label === '靠左')!.checked).toBe(true)
    await pickMenu(run, '居中')
    expect((await saved(run)).split('\n')[T0 + 1]).toBe('|---|---|:---:|---|')
    await undoToStart(run)
    // 右键时这一格被选中（菜单里的剪切、复制对着它）
    await ctx(1, 2, '靠右')
    expect((await saved(run)).split('\n')[T0 + 1]).toBe('|---|---|---:|---|')
    expect(await focus(page)).toEqual([1, 2, 'sel'])
    expect(await copy(page)).toBe('787')
    await undoToStart(run)

    // 加行、加列：多一行 / 每行多一格，新的那一格在改字
    await ctx(1, 0, '在上方插入行')
    expect((await saved(run)).split('\n')).toEqual([...L.slice(0, T0 + 3), '|  |  |  |  |', ...L.slice(T0 + 3)])
    expect(await focus(page)).toEqual([1, 0, 'edit'])
    await undoToStart(run)
    await ctx(1, 0, '在下方插入行')
    expect((await saved(run)).split('\n')).toEqual([...L.slice(0, T0 + 4), '|  |  |  |  |', ...L.slice(T0 + 4)])
    await undoToStart(run)
    await ctx(1, 1, '在左侧插入列')
    expect((await saved(run)).split('\n')[T0 + 3]).toBe('| 深度学习 |  | 古德费洛 | 787 | 没读 |')
    expect(await focus(page)).toEqual([-1, 1, 'edit'])
    await undoToStart(run)
    await ctx(1, 1, '在右侧插入列')
    expect((await saved(run)).split('\n')[T0]).toBe('| 书名 | 作者 |  | 页数 | 状态 |')
    await undoToStart(run)

    // 挪行、挪列：只换那两行 / 每行那两格，字原样；选中跟着挪到的那一格
    await ctx(1, 1, '上移行')
    expect((await saved(run)).split('\n')).toEqual([...L.slice(0, T0 + 2), L[T0 + 3], L[T0 + 2], ...L.slice(T0 + 4)])
    expect(await focus(page)).toEqual([0, 1, 'sel'])
    await undoToStart(run)
    await ctx(1, 1, '下移行')
    expect((await saved(run)).split('\n')).toEqual([...L.slice(0, T0 + 3), L[T0 + 4], L[T0 + 3], ...L.slice(T0 + 5)])
    await undoToStart(run)
    await ctx(2, 2, '左移列')
    expect((await saved(run)).split('\n')[T0 + 4]).toBe('| 机器学习 | 425 | 周志华 | 读完 |')
    expect(await focus(page)).toEqual([2, 1, 'sel'])
    await undoToStart(run)
    await ctx(2, 2, '右移列')
    expect((await saved(run)).split('\n')[T0]).toBe('| 书名 | 作者 | 状态 | 页数 |')
    await undoToStart(run)

    // 排序：只换表头下面几行的先后；数字按数（96 在 228 前面）、字按拼音、空格子在最后
    await ctx(0, 2, '升序')
    expect((await saved(run)).split('\n')).toEqual([
      ...L.slice(0, T0 + 2),
      '| 数据挖掘导论 | 陈封能 | 96 | 没读 |',
      '| 统计学习方法 | [[李航]] | 228 | 在读 |',
      '| 机器学习 | 周志华 | 425 | 读完 |',
      '| 模式识别 | 毕晓普 | 738 |  |',
      '| 深度学习 | 古德费洛 | 787 | 没读 |',
      ...L.slice(T0 + 7),
    ])
    await undoToStart(run)
    await ctx(0, 0, '降序')
    expect((await saved(run)).split('\n').slice(T0 + 2, T0 + 7).map((l) => l.split('|')[1]!.trim())).toEqual(['统计学习方法', '数据挖掘导论', '深度学习', '模式识别', '机器学习'])
    await undoToStart(run)
    await ctx(0, 3, '升序')
    expect((await saved(run)).split('\n').slice(T0 + 2, T0 + 7).map((l) => l.split('|')[4]!.trim())).toEqual(['读完', '没读', '没读', '在读', ''])
    await undoToStart(run)

    // 删行、删列
    await ctx(3, 1, '删除行')
    expect((await saved(run)).split('\n')).toEqual([...L.slice(0, T0 + 5), ...L.slice(T0 + 6)])
    await undoToStart(run)
    await ctx(3, 1, '删除列')
    expect((await saved(run)).split('\n')[T0 + 5]).toBe('| 模式识别 | 738 |  |')
    await undoToStart(run)

    // 表头：上面加一行、上移、下移灰着（Markdown 第一行就是表头）
    await cell(page, -1, 1).click({ button: 'right' })
    const h = await openedMenu(run)
    for (const off of ['在上方插入行', '上移行', '下移行']) expect(h.find((i) => i.label === off)!.enabled).toBe(false)
    await pickMenu(run, '在下方插入行')
    expect((await saved(run)).split('\n')).toEqual([...L.slice(0, T0 + 2), '|  |  |  |  |', ...L.slice(T0 + 2)])
    await undoToStart(run)

    // 格子里的双链：右键有打开、拷贝双链（按这一格的字认，不按表格第一行）
    await cell(page, 0, 1).click({ button: 'right' })
    const links = (await openedMenu(run)).map((i) => i.label)
    expect(links.slice(0, 3)).toEqual(['打开', '在新标签页中打开', '拷贝双链'])
    await pickMenu(run, '打开')
    await expect(page.getByTestId('tab-on')).toContainText('李航')
  } finally {
    await run.close()
  }
})

test('点行把手、列把手：选中整行、整列，菜单跟着出来；Esc 关菜单选中留着，复制、退格清空、菜单里删掉、排序；⌘Z 撤销', async () => {
  const run = await open()
  const { page } = run
  try {
    const grip = async (kind: 'row' | 'col', row: number, col: number) => {
      await cell(page, row, col).hover()
      const g = pane(page).locator(kind === 'row' ? '.tbl-rgrip' : '.tbl-cgrip')
      await expect(g).toBeVisible()
      await g.click()
    }
    // 行把手：这一行四格选中，行菜单开着、焦点在菜单上
    await grip('row', 2, 1)
    const menu = page.getByRole('menu', { name: '行菜单' })
    await expect(menu).toBeVisible()
    expect(await spanned(page)).toEqual([[2, 0], [2, 1], [2, 2], [2, 3]])
    await expect(pane(page).locator('.tbl-selbox')).toBeVisible()
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="menu"]'))).toBe(true)
    expect(await menu.getByRole('menuitem').allTextContents()).toEqual(['在上方插入行', '在下方插入行', '上移行', '下移行', '删除行'])
    // Esc：菜单关了，这一行还选着，焦点回到这一行
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    expect(await spanned(page)).toHaveLength(4)
    expect(await focus(page)).toEqual([2, 0, 'sel'])
    // 复制：一行，格子之间制表符
    expect(await copy(page)).toBe('机器学习\t周志华\t425\t读完')
    // 退格：清空这一行四格，只动这一行
    await page.keyboard.press('Backspace')
    expect((await saved(run)).split('\n')).toEqual([...L.slice(0, T0 + 4), '|  |  |  |  |', ...L.slice(T0 + 5)])
    expect(await spanned(page)).toHaveLength(4)
    await undoToStart(run)
    // 菜单里删掉这一行
    await grip('row', 2, 1)
    await menu.getByRole('menuitem', { name: '删除行' }).click()
    expect((await saved(run)).split('\n')).toEqual([...L.slice(0, T0 + 4), ...L.slice(T0 + 5)])
    await undoToStart(run)
    // 菜单里下移：选中跟着这一行走
    await grip('row', 0, 0)
    await menu.getByRole('menuitem', { name: '下移行' }).click()
    expect((await saved(run)).split('\n').slice(T0 + 2, T0 + 4)).toEqual([L[T0 + 3], L[T0 + 2]])
    expect(await spanned(page)).toEqual([[1, 0], [1, 1], [1, 2], [1, 3]])
    await undoToStart(run)
    // Esc 再按一下：收成这一行第一格
    await grip('row', 1, 1)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    expect(await spanned(page)).toEqual([])
    expect(await focus(page)).toEqual([1, 0, 'sel'])

    // 列把手：这一列连表头六格选中
    await grip('col', 1, 2)
    const cmenu = page.getByRole('menu', { name: '列菜单' })
    await expect(cmenu).toBeVisible()
    expect(await spanned(page)).toEqual([[-1, 2], [0, 2], [1, 2], [2, 2], [3, 2], [4, 2]])
    expect(await cmenu.getByRole('menuitem').allTextContents()).toEqual(['在左侧插入列', '在右侧插入列', '左移列', '右移列', '升序', '降序', '删除列'])
    // 菜单里降序：按这一列的数排，这一列还选着
    await cmenu.getByRole('menuitem', { name: '降序' }).click()
    expect((await saved(run)).split('\n').slice(T0 + 2, T0 + 7).map((l) => l.split('|')[3]!.trim())).toEqual(['787', '738', '425', '228', '96'])
    expect(await spanned(page)).toHaveLength(6)
    expect(await focus(page)).toEqual([-1, 2, 'sel'])
    await undoToStart(run)
    // 复制整列：一格一行
    await grip('col', 1, 2)
    await page.keyboard.press('Escape')
    expect(await copy(page)).toBe('页数\n228\n787\n425\n738\n96')
    // Delete 清空这一列（表头也清）
    await page.keyboard.press('Delete')
    expect((await saved(run)).split('\n').slice(T0, T0 + 7).map((l) => l.split('|')[3])).toEqual(['  ', '---', '  ', '  ', '  ', '  ', '  '])
    await undoToStart(run)
    // 菜单里删掉这一列
    await grip('col', 1, 2)
    await cmenu.getByRole('menuitem', { name: '删除列' }).click()
    expect((await saved(run)).split('\n')[T0]).toBe('| 书名 | 作者 | 状态 |')
    await undoToStart(run)
    // 点一格：选中整列收掉，进这一格
    await grip('col', 1, 2)
    await page.keyboard.press('Escape')
    await cell(page, 3, 0).click()
    expect(await spanned(page)).toEqual([])
    expect(await focus(page)).toEqual([3, 0, 'edit'])
  } finally {
    await run.close()
  }
})

test('格子里连点三下：选中整张表（和退格选中整块同一种），复制是整张表的原文，退格删掉，⌘Z 回来；再点一格回到格子', async () => {
  const run = await open()
  const { page } = run
  try {
    await cell(page, 1, 1).click({ clickCount: 3 })
    await expect(pane(page).locator('.cm-blk-selbg')).toHaveCount(1)
    const from = NOTE.indexOf(TABLE)
    expect(await docSel(page)).toEqual([from, from + TABLE.length])
    expect(await focus(page)).toBe(null)
    // 只是选中：文件一字节不变
    await page.waitForTimeout(800)
    expect(file(run)).toBe(NOTE)
    // 复制：整张表的原文
    expect(await page.evaluate(() => {
      const dt = new DataTransfer()
      document.querySelector('.pane:not([hidden]) .cm-content')!.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }))
      return dt.getData('text/plain')
    })).toBe(TABLE)
    // 退格：整张表删掉，上下两段之间留一个空行
    await page.keyboard.press('Backspace')
    expect(await saved(run)).toBe('# 阅读清单\n\n这学期要读的几本书，读完一本改一下状态。\n\n读完的写一段笔记，挂在这篇下面。\n')
    await undoToStart(run)
    // 再连点三下、再点一格：整张表的选中收掉，进这一格
    await cell(page, 2, 0).click({ clickCount: 3 })
    await expect(pane(page).locator('.cm-blk-selbg')).toHaveCount(1)
    await cell(page, 4, 1).click()
    await expect(pane(page).locator('.cm-blk-selbg')).toHaveCount(0)
    expect(await focus(page)).toEqual([4, 1, 'edit'])
    // 双击还是选格子里的一个词，不选整张表
    await cell(page, 0, 0).dblclick()
    await expect(pane(page).locator('.cm-blk-selbg')).toHaveCount(0)
    expect(await focus(page)).toEqual([0, 0, 'edit'])
  } finally {
    await run.close()
  }
})

test('窄栏（右栏开着、表格横着滚）：右边的「+」贴着看得见的右边，点了加一列；右键菜单照样能用', async () => {
  const run = await open([1100, 800])
  const { page } = run
  try {
    await openAi(page)
    await armMenus(run)
    // 表格放不下、在自己那一块里横着滚
    const sizes = await table(page).evaluate((e) => [e.scrollWidth, e.clientWidth])
    expect(sizes[0]).toBeGreaterThan(sizes[1]!)
    const vis = (await table(page).boundingBox())!
    await nearEdge(page, 'right', 8)
    const addCol = pane(page).locator('.tbl-add-col')
    await expect(addCol).toBeVisible()
    const bar = (await addCol.boundingBox())!
    expect(bar.x).toBeGreaterThanOrEqual(vis.x + vis.width)
    expect(bar.x).toBeLessThan(vis.x + vis.width + 8)
    await addCol.click()
    await expect(table(page).locator('thead th')).toHaveCount(5)
    await page.keyboard.press('Escape')
    expect((await saved(run)).split('\n')[T0]).toBe('| 书名 | 作者 | 页数 | 状态 |  |')
    await undoToStart(run)
    await cell(page, 0, 0).click({ button: 'right' })
    await pickMenu(run, '下移行')
    expect((await saved(run)).split('\n').slice(T0 + 2, T0 + 4)).toEqual([L[T0 + 3], L[T0 + 2]])
    await undoToStart(run)
  } finally {
    await run.close()
  }
})
