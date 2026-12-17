/**
 * 梦游重新设计（task-m552v，用户点过的 demo /private/tmp/canvas-notes-dream/v2/proto.html）：
 * 现状交付页（/private/tmp/canvas-notes-dream/now/index.html）里标「有问题」的那几样，每样一条，编号对得上：
 * 5 点归类的条目中间不换 · 6「预览」只换树 · 8 默认折起来 · 9 展开要点三下 · 10「打开这篇」不写哪篇 · 11 新建、挪走的灰掉 ·
 * 12 点另一个文件中间不换 · 13「预览可视化」和对比里的「预览」 · 15 收下后跳回第一条 · 18 笔记里的可视化是一行链接 ·
 * 19 PDF 和笔记一行、HTML 和 PDF 平级 · 20 剪藏筛选里有 PDF、HTML · 23 没有整篇和小地图；
 * 另外：J / K / ⌘↵ / ⌘⌫ 只在梦游报告和对照里算、走命令表；历史里看同一个样子；梦游对照里没有「源码」。
 * 2026-11-24 用户定（梦游对比滚动）：对照就用历史那一套（两列行号、没改的折成「展开没改的 N 行」、并排 / 合一），
 * 梦游自己那套整篇并排、收下后的样子、小地图、闪一下去掉；8、9、13、17、23、24 跟着改。
 * 22（「第 3 页」开出空白页）另有 task-j2vv8 在修，这里不测。
 * 样本库照录屏里那份库造（e2e/fixtures/dream2.ts），假 AI 梦游一次 7 条。都是真点，窗口不上屏。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { acts, gitStatus, launch, leftView, tabOn, type Running } from './app'
import { AURORA, DREAM2_VAULT, NOTE, PDF, prepareDream2 } from './fixtures/dream2'

const VIZ = '课程/study project 2/旋转矩阵.html'
const VIZ_TITLE = '旋转矩阵 · 拖动角度看基向量'

/** 跑一次梦游、打开报告 */
async function dreamed(): Promise<{ run: Running; page: Page; panel: Locator }> {
  // 下面单是等梦游跑完就给了 60 秒（假 AI，7 条改动、建分支、一条条提交），和整条测试默认的 60 秒一样长：
  // 机器忙时梦游一慢，后面的步骤就没时间了。整条给梦游那 60 秒再加 60 秒
  test.setTimeout(120_000)
  const run = await launch(DREAM2_VAULT, { CN_AI_FAKE: '1' }, prepareDream2)
  const { page } = run
  const card = page.getByTestId('dream-card')
  await card.getByRole('button', { name: '立即梦游' }).click()
  await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
  await card.getByRole('button', { name: '查看报告' }).click()
  const panel = page.getByRole('complementary', { name: '梦游报告' })
  await expect(panel.getByTestId('dream-item')).toHaveCount(7)
  return { run, page, panel }
}

const item = (panel: Locator, text: string | RegExp) => panel.getByTestId('dream-item').filter({ hasText: text })
/** 归类那几条（task-k0v8u 照收件箱：一行的标题是挪好以后的名字，第二行「收件箱 → 剪藏/旅行」） */
const filed = (panel: Locator, name: string) => panel.locator('[data-testid="dream-item"][data-group="file"]').filter({ has: panel.page().locator('.r1 .t', { hasText: new RegExp(`^${name}$`) }) })
/** 补双链那一条（一行：极光 → 极光预报） */
const linkRow = (panel: Locator) => panel.locator('[data-testid="dream-item"][data-group="link"]').filter({ hasText: '极光预报' })
/** 中间头上那颗收下（@cn/ai-chat 的 ChangeBar） */
const takeBtn = (page: Page) => page.getByTestId('dream-head').getByRole('button', { name: '收下', exact: true })
/** 中间开着的这一条（梦游对照） */
const dtab = (page: Page) => page.locator('[data-testid="dream-tab"]:not([hidden])')
/** 中间的对照，新旧都认：旧的是对比标签（diff-tab），新的是梦游对照（dream-tab）：先在旧代码上红，红在要改的那一处 */
const center = (page: Page) => page.locator('[data-testid="dream-tab"]:not([hidden]), [data-testid="diff-tab"]:not([hidden])')
/** 点报告里的一条，中间开它；file 给了再点中间「这条改的文件」那一排里那个文件（task-k0v8u 起左栏没有展开小卡） */
async function openItem(page: Page, row: Locator, file?: string) {
  await row.click()
  await expect(center(page)).toBeVisible()
  if (file) await dtab(page).getByTestId('dream-file').filter({ hasText: file }).click()
}
/** 双链那条点开「完整差异」：历史那一套对比（合一） */
async function openWhole(page: Page, panel: Locator) {
  await openItem(page, linkRow(panel))
  await dtab(page).getByTestId('dream-whole').click()
  const w = dtab(page).getByTestId('dream-whole-diff')
  await expect(w.locator('.dv-diff')).toBeVisible()
  return w
}
const git = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8' })

test('5 点「归类」的一条：中间开这一条（task-k0v8u：条目头、原句、移动到那一排、AI 一句）', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await expect(filed(panel, '极光 2').locator('.r2')).toHaveText('收件箱 → 剪藏/旅行 · 重命名')
    await filed(panel, '极光 2').click()
    await expect(tabOn(page)).toContainText('梦游 · 极光 2')
    const t = dtab(page)
    await expect(t.getByTestId('dream-k')).toHaveText(/归类 · 5\/7$/)
    await expect(t.locator('h1')).toHaveText('极光 2')
    await expect(t.getByTestId('dream-ai')).toContainText('都是旅行的事')
    // 原句：极光那篇的第一行正文
    await expect(t.getByTestId('dream-own')).not.toBeEmpty()
    // 移动到：收件箱/ → 剪藏/旅行/ 原名划掉 → 新名字
    const mv = t.getByTestId('dream-move')
    await expect(mv).toContainText('收件箱/')
    await expect(mv.locator('s')).toHaveText('极光')
    await expect(mv.getByTestId('dream-dest')).toHaveText('剪藏/旅行/')
    await expect(mv.getByTestId('dream-name')).toHaveText('极光 2')
    await page.screenshot({ path: test.info().outputPath('5-file-item.png') })
  } finally {
    await run.close()
  }
})

test('6 归类组头「在文件树中显示」（预览时叫「回到报告」）：左栏换成挪完以后的树，顶上一条「正在看梦游挪完的样子 · 回到报告」，点它或 esc 回到报告', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await panel.getByTestId('dream-group').filter({ hasText: '归类' }).getByRole('button', { name: '在文件树中显示' }).click()
    const strip = page.getByTestId('dream-tree-strip')
    await expect(strip).toHaveText(/正在预览梦游移动后的样子\s*回到报告/)
    await expect(page.getByRole('complementary', { name: '梦游报告' })).toHaveCount(0)
    await strip.getByRole('button', { name: '回到报告' }).click()
    await expect(page.getByRole('complementary', { name: '梦游报告' })).toBeVisible()
    await page.getByRole('complementary', { name: '梦游报告' }).getByRole('button', { name: '在文件树中显示' }).click()
    await expect(page.getByTestId('dream-tree-strip')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('complementary', { name: '梦游报告' })).toBeVisible()
  } finally {
    await run.close()
  }
})

test('8 对照就是历史那一套：双链那条「完整差异」点开是行号、没改的折成「展开没改的 N 行」、改的那一行；可视化那条标签条右端并排 / 合一（不露源码）', async () => {
  const { run, page, panel } = await dreamed()
  try {
    // 双链那条（task-k0v8u）：正文先是改前改后两行，「完整差异」折着，点开就是历史那一套（合一）
    const w = await openWhole(page, panel)
    const added = w.locator('.cm-changedLine', { hasText: '相关：' })
    await added.scrollIntoViewIfNeeded()
    await expect(added).toBeInViewport()
    await expect(w.locator('.cm-collapsedLines').first()).toHaveText(/^展开 \d+ 行未修改内容$/)
    await expect(w.locator('.cm-lineNumbers').first()).toBeVisible()
    await expect(w.locator('.dv-diff.doc-look')).toBeVisible()
    // demo 没画的组（可视化）中间照旧是对比：两列行号，标签条右端并排 / 合一
    await openItem(page, item(panel, VIZ_TITLE))
    const t = dtab(page)
    await expect(t.locator('.cm-merge-a .cm-lineNumbers').first()).toBeVisible()
    await expect(t.locator('.cm-merge-b .cm-lineNumbers').first()).toBeVisible()
    for (const name of ['并排', '合一']) await expect(acts(page).getByRole('tab', { name })).toBeVisible()
    // 梦游对照不露源码（偏好「只文档白板不露源码」）；梦游自己那套的看法都没了
    for (const name of ['源码', '整篇', '只看改动', '对照', '收下后的样子']) await expect(acts(page).getByRole('tab', { name })).toHaveCount(0)
    await expect(t.getByTestId('dream-minimap')).toHaveCount(0)
    await expect(t.locator('.dv-diff.doc-look')).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('8-history-look.png') })
  } finally {
    await run.close()
  }
})

test('9「展开没改的 N 行」点击后开（以前要连点三下）', async () => {
  const { run, page, panel } = await dreamed()
  try {
    // 对照是历史那一套：双链那条「完整差异」打开就折着
    const t = await openWhole(page, panel)
    // 合一（并排时两栏各有一条，点一下两条一起开）
    await dtab(page).getByTestId('dream-diff-tools').getByRole('tab', { name: '合一' }).click()
    const folds = t.locator('.cm-collapsedLines')
    await dtab(page).getByTestId('dream-whole-diff').evaluate((el) => (el.scrollTop = 0))
    await expect(folds.first()).toBeVisible()
    const n = await folds.count()
    await expect(folds.first()).toHaveText(/^展开 \d+ 行未修改内容$/)
    // 真点一下（隔 0.4 秒再看）：那一条就没了，里面的字露出来
    await folds.first().click()
    await page.waitForTimeout(400)
    await expect(folds).toHaveCount(n - 1, { timeout: 600 })
    await expect(t.locator('.cm-line', { hasText: '视频 · youtube.com' }).first()).toBeVisible()
  } finally {
    await run.close()
  }
})

test('9b 历史里的对比标签：「展开没改的 N 行」也是点击后开（同一个原因：文首的属性表盖住了折叠那段的开头）', async () => {
  const long = '---\nsource: https://example.com/a\n---\n# 长笔记\n\n' + Array.from({ length: 40 }, (_, i) => `第 ${i + 1} 段。`).join('\n\n') + '\n'
  const run = await launch({ '收件箱/长笔记.md': long + '\n末尾加的一句。\n' }, {}, (vault) => {
    writeFileSync(join(vault, '收件箱/长笔记.md'), long)
    execFileSync('git', ['-C', vault, 'add', '-A'])
    execFileSync('git', ['-C', vault, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', '第一版'])
    writeFileSync(join(vault, '收件箱/长笔记.md'), long + '\n末尾加的一句。\n')
  })
  const { page } = run
  try {
    await page.keyboard.press('Meta+y')
    const hist = page.getByRole('complementary', { name: '历史' })
    await hist.getByText('收件箱/长笔记.md').first().click()
    const folds = page.locator('[data-testid="diff-tab"]:not([hidden]) .cm-merge-b .cm-collapsedLines')
    await expect(folds.first()).toBeVisible()
    const n = await folds.count()
    // 真点一下，隔 0.4 秒再看：文首那一段展开了
    await folds.first().click()
    await page.waitForTimeout(400)
    await expect(folds).toHaveCount(n - 1, { timeout: 600 })
    await expect(page.locator('[data-testid="diff-tab"]:not([hidden]) .cm-merge-b .cm-line', { hasText: '第 3 段。' })).toBeVisible()
  } finally {
    await run.close()
  }
})

test('10 写明是哪篇：双链那条原句上方「极光 · 第 N 行」；对比里「打开「文件名」」，白板加「· 白板」', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await openItem(page, linkRow(panel))
    await expect(dtab(page).locator('.dlbl').first()).toHaveText(/^极光\s*· 第 \d+ 行$/)
    await openItem(page, item(panel, VIZ_TITLE))
    await expect(dtab(page).getByTestId('dream-open')).toHaveText(/^打开「YitingWei_2026_C72_BST-GATNet_driver_stress_EMBC 笔记」$/)
  } finally {
    await run.close()
  }
})

test('11 新建的、挪走的「打开」不灰：新建的 HTML 开梦游分支上那份；先收下归类再看补双链，开现在那份、写「挪到了旅行」', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await openItem(page, item(panel, VIZ_TITLE), '旋转矩阵.html')
    // 旧的：HTML 那段文件条上的「打开这篇」灰着
    const open = center(page).locator(`[data-testid="dream-open"], [data-file="${VIZ}"] .dv-fh button:has-text("打开")`).first()
    await expect(open).toBeEnabled()
    await expect(open).toHaveText('打开「旋转矩阵.html」 · 梦游分支上的')
    await open.click()
    await expect(acts(page).getByTestId('page-note')).toContainText('梦游做的可视化')
    await expect(page.frameLocator('.htmlpane:not([hidden]) [data-testid="html-frame"]').locator('h1')).toHaveText('第 2 页 · 拖动角度')

    // 先收下归类（收件箱/极光 → 剪藏/旅行/极光 2），再看补双链那条：真挪了，补双链那条照样开得出来
    await filed(panel, '极光 2').click()
    await takeBtn(page).click()
    await expect(filed(panel, '极光 2')).toHaveCount(0)
    await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
    expect(git(run.vault, 'ls-files', '剪藏/旅行/极光 2.md').trim()).toBe('剪藏/旅行/极光 2.md')
    await linkRow(panel).click()
    await expect(page.getByTestId('dream-head').locator('h1')).toHaveText('极光')
    await dtab(page).getByTestId('dream-whole').click()
    await expect(dtab(page).getByTestId('dream-whole-diff').locator('.dv-diff')).toBeVisible()
  } finally {
    await run.close()
  }
})

test('12 一条改了两个文件：点左栏小卡里 HTML 那行、中间的文件条，中间换成那个文件', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await openItem(page, item(panel, VIZ_TITLE))
    // 中间「这条改的文件」那一排里 HTML 那一个（task-k0v8u 起左栏没有展开小卡）
    const t = dtab(page)
    await t.getByTestId('dream-file').filter({ hasText: '旋转矩阵.html' }).click()
    await expect(t.getByTestId('dream-fbar')).toContainText('旋转矩阵.html')
    await expect(t.getByTestId('dream-file').filter({ hasText: '旋转矩阵.html' })).toHaveAttribute('aria-selected', 'true')
    // 右边就是那张能拖的图；框跟着那一页的高（这一页很矮，取最矮的 140），不截掉一半
    await expect(t.frameLocator('[data-testid="viz-frame"]').locator('h1')).toHaveText('第 2 页 · 拖动角度')
    await expect(t.getByTestId('viz-frame')).toHaveCSS('height', '140px')
    await expect(t.getByTestId('dream-void')).toContainText('main 上还没有这个文件')
    // 中间的文件条：点回笔记
    await t.getByTestId('dream-file').first().click()
    await expect(t.getByTestId('dream-fbar')).toContainText('笔记')
  } finally {
    await run.close()
  }
})

test('13 没有「预览可视化」、没有「收下后的样子」：笔记那边收下后那栏里嵌着的可视化就能拖；HTML 那一格就是能拖的图', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await openItem(page, item(panel, VIZ_TITLE))
    await expect(page.getByRole('button', { name: '预览可视化' })).toHaveCount(0)
    await expect(center(page).getByRole('button', { name: '预览', exact: true })).toHaveCount(0)
    await expect(acts(page).getByRole('tab', { name: '收下后的样子' })).toHaveCount(0)
    const t = dtab(page)
    // 嵌进来的那一块：收下后那栏改的那几行里，就是梦游分支上那张图
    await expect(t.locator('.cm-merge-b .cm-changedLine').first()).toBeVisible()
    await expect(t.frameLocator('.cm-merge-b .cm-viz iframe').locator('h1')).toHaveText('第 2 页 · 拖动角度')
    await t.getByTestId('dream-file').filter({ hasText: '旋转矩阵.html' }).click()
    await expect(t.locator('[data-testid="viz-frame"]')).toBeVisible()
    await expect(t.frameLocator('[data-testid="viz-frame"]').locator('h1')).toHaveText('第 2 页 · 拖动角度')
  } finally {
    await run.close()
  }
})

test('15 收下后往下走一条（0.7 秒），不跳回第一条；这条收进「已处理」；顶上进度一格变绿', async () => {
  const { run, page, panel } = await dreamed()
  try {
    // 可视化排最上面、画成卡片（task-o45xb）：收下归类的最后一条（第 5 条），往下走到可能重复，不跳回第 1 条（可视化）
    await filed(panel, '极光 2').click()
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/归类 · 5\/7$/)
    await takeBtn(page).click()
    // 处理完的从列表收走，进底部「已处理 · 1」
    await expect(filed(panel, '极光 2')).toHaveCount(0)
    await expect(panel.getByTestId('dream-done-head')).toHaveText('已处理 · 1')
    // 下一条没处理的：可能重复（第 6 条），不是第 1 条可视化
    await expect(panel.locator('[data-testid="dream-item"].on')).toHaveAttribute('data-group', 'dup', { timeout: 3000 })
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/重复 · 6\/7$/)
    const cells = panel.getByTestId('dream-progress').locator('button')
    await expect(cells).toHaveCount(7)
    await expect(cells.nth(4)).toHaveClass(/taken/)
    await expect(panel.getByTestId('dream-count')).toHaveText(/^6 未处理\s*1\s*0$/)
  } finally {
    await run.close()
  }
})

test('15b 收下后 0.7 秒里点了别的（打开这一篇）：留在打开的那篇，不被拉去下一条（真 AI 走一遍时碰到的）', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await item(panel, VIZ_TITLE).click()
    const t = dtab(page)
    await takeBtn(page).click()
    // 收下以后马上点「打开「…笔记」」（不等那 0.7 秒）
    await expect(t.getByTestId('dream-state')).toContainText('已收下')
    await t.getByTestId('dream-open').click()
    await expect(tabOn(page)).toContainText('笔记')
    await page.waitForTimeout(1200)
    await expect(tabOn(page)).toContainText('笔记')
    // 没被拉去下一条：左栏没亮着别的那一条（收下的这条已收进「已处理」）
    await expect(panel.locator('[data-testid="dream-item"].on')).toHaveCount(0)
  } finally {
    await run.close()
  }
})

test('18 收下可视化后打开笔记：可视化是一块嵌着的图（不是一行链接），就地能拖、右上能放大；md 里写成嵌入', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await item(panel, VIZ_TITLE).click()
    await takeBtn(page).click()
    await expect(page.getByTestId('dream-head').getByTestId('dream-state')).toContainText('已收下')
    expect(readFileSync(join(run.vault, NOTE), 'utf8')).toContain(`![可视化 · ${VIZ_TITLE}](旋转矩阵.html)`)
    expect(gitStatus(run.vault)).toBe('')
    // 收下的在底部「已处理」里，点名字再开它
    await panel.getByTestId('dream-done-head').click()
    await panel.getByTestId('dream-done').filter({ hasText: VIZ_TITLE }).locator('.n').click()
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/可视化 · 1\/7$/)
    await dtab(page).getByTestId('dream-open').click()
    await expect(tabOn(page)).toContainText('YitingWei_2026_C72_BST-GATNet_driver_stress_EMBC 笔记')
    const viz = page.locator('.pane:not([hidden]) .cm-viz')
    await expect(viz).toBeVisible()
    await expect(viz.locator('.vz-h')).toContainText(`可视化 · ${VIZ_TITLE}`)
    await expect(viz.locator('.vz-badge')).toHaveText('能拖')
    // 框跟着那一页的高（这一页很矮，取最矮的 160）
    await expect(viz.locator('iframe')).toHaveCSS('height', '160px')
    const range = viz.frameLocator('iframe').locator('input[type=range]')
    await range.fill('120')
    await expect(range).toHaveValue('120')
    // 右上放大：中间整页开这个 HTML
    await viz.getByRole('button', { name: '在中间整页打开' }).click()
    await expect(tabOn(page)).toContainText('旋转矩阵')
    // 打开再保存：嵌入那一行原样
    expect(readFileSync(join(run.vault, NOTE), 'utf8')).toContain(`![可视化 · ${VIZ_TITLE}](旋转矩阵.html)`)
  } finally {
    await run.close()
  }
})

test('19 文件树：PDF › 笔记 › 可视化一层挂一层；没收下的可视化淡着写「没收下」，点了开报告里那一条', async () => {
  const { run, page } = await dreamed()
  try {
    await leftView(page, '文件')
    const tree = page.getByRole('tree', { name: '全部文件' })
    const folder = tree.locator('[data-path="课程/study project 2"]')
    if ((await folder.getAttribute('aria-expanded')) !== 'true') await folder.getByRole('button', { name: '展开 study project 2' }).click()
    const pdfRow = tree.locator(`[data-path="${PDF}"]`)
    await expect(pdfRow).toBeVisible()
    const noteRow = tree.locator(`[data-path="${NOTE}"]`)
    await expect(noteRow).toBeVisible()
    await expect(noteRow.locator('.truncate')).toHaveText('笔记')
    await expect(noteRow).toHaveAttribute('title', /YitingWei_2026_C72_BST-GATNet_driver_stress_EMBC 笔记/)
    expect(Number(await noteRow.getAttribute('aria-level'))).toBe(Number(await pdfRow.getAttribute('aria-level')) + 1)
    const viz = tree.locator(`[data-path="${VIZ}"]`)
    await expect(viz).toHaveClass(/ghost/)
    await expect(viz).toContainText('没收下')
    expect(Number(await viz.getAttribute('aria-level'))).toBe(Number(await noteRow.getAttribute('aria-level')) + 1)
    await viz.click()
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/可视化 · 1\/7$/)
    await page.screenshot({ path: test.info().outputPath('19-tree.png') })
  } finally {
    await run.close()
  }
})

test('20「剪藏」筛选只列真剪下来的：剪藏/ 里的、收件箱里带来源的；PDF、HTML 跟着自己的笔记走，不在这里', async () => {
  const { run, page } = await dreamed()
  try {
    await leftView(page, '文件')
    await page.getByRole('tablist', { name: '类型' }).first().getByRole('tab', { name: '剪藏' }).click()
    const tree = page.getByRole('tree', { name: '全部文件' })
    await expect(tree.locator(`[data-path="${AURORA}"]`)).toBeVisible()
    await expect(tree.locator('[data-path="剪藏/巴黎/巴黎深度漫游指南.md"]')).toBeVisible()
    await expect(tree.locator(`[data-path="${PDF}"]`)).toHaveCount(0)
    await expect(tree.locator('[data-path$=".html"]')).toHaveCount(0)
    await expect(page.getByTestId('clip-rule')).toHaveText('剪藏只列出从网页、视频剪藏的内容；PDF 和梦游生成的可视化随各自的笔记存放，不在此处。')
  } finally {
    await run.close()
  }
})

test('23 上一处 / 下一处：点到最后一处再点，说「后面没有改动了」（长文里一处一处往下跳见 dream-scroll-perf）', async () => {
  const { run, page, panel } = await dreamed()
  try {
    // 中间照旧是对比的那几组（可视化）：上一处 / 下一处在标签条右端
    await openItem(page, item(panel, VIZ_TITLE))
    const t = dtab(page)
    await expect(t.locator('.cm-merge-b .cm-changedLine').first()).toBeVisible()
    for (let i = 0; i < 10 && !(await page.getByText('后面没有改动了').count()); i++) await acts(page).getByRole('button', { name: '下一处' }).click()
    await expect(page.getByText('后面没有改动了')).toBeVisible()
    await expect(t.locator('.cm-merge-b .cm-changedLine').last()).toBeInViewport()
  } finally {
    await run.close()
  }
})

test('24 设计复审改的几处：条目头第一行 26 高；还没收下的挪动写原名和收件箱；窄于 900 按钮不压标题、对比自动合一', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 887))
    await filed(panel, '极光 2').click()
    const t = dtab(page)
    await expect(t.getByTestId('dream-move')).toBeVisible()
    // 条目头第一行（组 · 第几条 + 上一条 / 下一条）26 高，标题紧跟着
    expect(Math.round((await t.locator('.dr-head .k').boundingBox())!.height)).toBe(26)
    // 还没收下的挪动：原名「极光」、收件箱
    await expect(t.locator('.dlbl').first()).toContainText('极光')
    await expect(t.getByTestId('dream-move').locator('s')).toHaveText('极光')
    await expect(t.getByTestId('dream-move')).toContainText('收件箱/')

    // 窄窗口（中间窄于 900）：按钮不压标题；对比那几组自动合一
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1024, 768))
    await item(panel, VIZ_TITLE).click()
    await expect(t).toHaveClass(/\bnarrow\b/)
    const h1 = (await t.locator('.dr-head h1').boundingBox())!
    const btns = (await t.locator('.dr-head .acts2').boundingBox())!
    expect(btns.x).toBeGreaterThanOrEqual(h1.x + h1.width - 1)
    await expect(acts(page).getByRole('tab', { name: '合一' })).toHaveAttribute('aria-selected', 'true')
    await expect(t.locator('.dv-diff.dv-unified')).toBeVisible()
  } finally {
    await run.close()
  }
})

for (const frame of ['b', 'a'] as const)
  test(`25 左栏选中的那一行（${frame.toUpperCase()}，task-k0v8u 起没有展开小卡）：和上下条目同宽、淡底不是白卡；1024 × 768 窄窗口点最下面那条，整行露着，收下 / 丢掉在中间头上露着`, async () => {
    const run = await launch(DREAM2_VAULT, { CN_AI_FAKE: '1' }, (vault) => {
      prepareDream2(vault)
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { frame } }))
    })
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1024, 768))
      const card = page.getByTestId('dream-card')
      await card.getByRole('button', { name: '立即梦游' }).click()
      await expect(card.getByTestId('dream-card-left')).toContainText('条待处理', { timeout: 60_000 })
      await card.getByRole('button', { name: '查看报告' }).click()
      const panel = page.getByRole('complementary', { name: '梦游报告' })
      // 最下面那条（周记）
      const last = panel.locator('[data-testid="dream-item"][data-group="week"]')
      await last.click()
      await expect(page.getByTestId('dream-head').getByRole('button', { name: '收下', exact: true })).toBeInViewport()
      await page.waitForTimeout(400)
      const m = await page.evaluate(() => {
        const box = (e: Element | null) => (e as HTMLElement).getBoundingClientRect()
        const on = document.querySelector('.dream-panel .srow.on')!
        const list = document.querySelector('.dream-panel .dlist')!
        const others = [...document.querySelectorAll('.dream-panel .srow:not(.on)')].map((x) => box(x))
        const o = box(on)
        const l = box(list)
        return {
          left: Math.round(o.left - others[0]!.left),
          right: Math.round(o.right - others[0]!.right),
          bg: getComputedStyle(on).backgroundColor,
          shadow: getComputedStyle(on).boxShadow,
          rowIn: o.top >= l.top - 0.5 && o.bottom <= l.bottom + 0.5,
        }
      })
      // 同宽：左右边和别的条目对齐，不缩进
      expect(m.left).toBe(0)
      expect(m.right).toBe(0)
      // 淡底，不是白卡、不浮起来
      expect(m.bg).not.toBe('rgb(255, 255, 255)')
      expect(m.bg).not.toBe('rgba(0, 0, 0, 0)')
      expect(m.shadow).toBe('none')
      // 选中那一行整个在列表看得见的范围里
      expect(m.rowIn).toBe(true)
      await page.screenshot({ path: test.info().outputPath(`25-card-${frame}.png`) })
    } finally {
      await run.close()
    }
  })

test('快捷键：焦点在梦游报告或对照里时 J / K 换条、⌘↵ 收下、⌘⌫ 丢掉；在命令表里能改', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await filed(panel, '冰洞').click()
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/归类 · 3\/7$/)
    await page.keyboard.press('j')
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/归类 · 4\/7$/)
    await page.keyboard.press('k')
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/归类 · 3\/7$/)
    await page.keyboard.press('Meta+Backspace')
    // 丢掉的从列表收走，进「已处理」
    await expect(filed(panel, '冰洞')).toHaveCount(0)
    await expect(panel.getByTestId('dream-count')).toHaveText(/^6 未处理\s*0\s*1$/)
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/归类 · 4\/7$/, { timeout: 3000 })
    // 焦点在中间这一条里也算（点标题，不点到去处胶囊上）
    await dtab(page).locator('.dr-head h1').click()
    await page.keyboard.press('Meta+Enter')
    await expect(filed(panel, '巴黎自由行全景指南')).toHaveCount(0)
    await expect(panel.getByTestId('dream-count')).toHaveText(/^5 未处理\s*1\s*1$/)
    // 设置 › 快捷键里有这几条，能改：「梦游：下一条」换成 ⌥⌘G（⌥⌘J 从 task-3e53q 起是「右栏切到这篇的 AI」），J 就不再换条
    await page.keyboard.press('Meta+Comma')
    const dlg = page.getByRole('dialog', { name: '设置' })
    await dlg.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '快捷键', exact: true }).click()
    const row = dlg.locator('[data-row="k-cmd-dream-next"]')
    await expect(row).toContainText('梦游：下一条')
    const keyb = row.getByRole('button', { name: '改 梦游：下一条 的快捷键' })
    // 先按一个撞了的 ⌥⌘J：键位上先写着（待定），Esc 只收撞键那一句、设置还开着，键位回到 J
    await keyb.click()
    await page.keyboard.press('Alt+Meta+j')
    await expect(keyb).toHaveText('⌥⌘J')
    await expect(keyb).toHaveClass(/\bpend\b/)
    await page.keyboard.press('Escape')
    await expect(keyb).not.toHaveClass(/\bpend\b/)
    await expect(keyb).toHaveText('J')
    await expect(dlg).toHaveCount(1)
    await keyb.click()
    await page.keyboard.press('Alt+Meta+g')
    await expect(row.getByRole('button', { name: '改 梦游：下一条 的快捷键' })).toHaveText('⌥⌘G')
    await page.keyboard.press('Escape')
    await expect(dlg).toHaveCount(0)
    await filed(panel, '极光 2').click()
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/归类 · 5\/7$/)
    await page.keyboard.press('j')
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/归类 · 5\/7$/)
    await page.keyboard.press('Alt+Meta+g')
    await expect(dtab(page).getByTestId('dream-k')).toHaveText(/重复 · 6\/7$/)
  } finally {
    await run.close()
  }
})

test('17 历史里看收下的那次：和梦游报告里同一个样子，顶上「历史 · …」带「在梦游报告里看这条」；梦游对照里没有「源码」', async () => {
  const { run, page, panel } = await dreamed()
  try {
    await item(panel, VIZ_TITLE).click()
    await expect(acts(page).getByRole('tab', { name: '源码' })).toHaveCount(0)
    await takeBtn(page).click()
    await expect(page.getByTestId('dream-head').getByTestId('dream-state')).toContainText('已收下')
    const head = git(run.vault, 'rev-parse', '--short=7', 'HEAD').trim()
    await page.keyboard.press('Meta+y')
    const hist = page.getByRole('complementary', { name: '历史' })
    // 历史那一行去掉「梦游：」前缀，谁改的写在第二行「梦游 · 本机」（task-uqgdc 设计稿第 3 件「Mac 一起改」）；悬停看全的还是 git 里的原话
    const row = hist.getByTestId('history-commit').filter({ has: page.locator('.when', { hasText: '梦游 · 本机' }) }).filter({ has: page.locator('.subj', { hasText: '做了可视化' }) }).first()
    await expect(row.locator('.subj')).toHaveText(new RegExp(`^做了可视化「${VIZ_TITLE}」（`))
    await expect(row.locator('.subj')).toHaveAttribute('title', new RegExp(`^梦游：做了可视化「${VIZ_TITLE}」（`))
    // 最新那次一打开历史就是展开的，再点一下是收起：没展开才点（同 step22-diff 的 commitFiles）
    if (!(await row.evaluate((el) => el.classList.contains('open')))) await row.locator('.ch').click()
    await hist.getByText('YitingWei_2026_C72_BST-GATNet_driver_stress_EMBC 笔记.md').first().click()
    const t = dtab(page)
    await expect(t.getByTestId('dream-hist')).toContainText(`历史 · 梦游：做了可视化「${VIZ_TITLE}」`)
    await expect(t.getByTestId('dream-hist').getByRole('button', { name: '在梦游报告中查看' })).toBeVisible()
    await expect(t.locator('.dv-cols')).toContainText(`这次提交后 · ${head}`)
  } finally {
    await run.close()
  }
})
