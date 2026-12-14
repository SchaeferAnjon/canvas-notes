/**
 * 梦游界面重新设计（task-k0v8u）界面 C2 线：生长单独一格、左栏「梦游记录 / 时间线」、中间生长图和时间线。都是真点，窗口不上屏（CN_E2E=1）。
 * 样本：dream205 那份库 + 11-18、11-21 两晚梦游的提交（fixtures/growth205.ts）。第一条真梦游一次（假 AI），报告、时间线都是梦游写的；
 * 后两条用手写的报告（11-26 01:30 跑的，算 11-25 那晚，4 条没收下）和时间线文件（照 demo 的 TOPICS），补充用例。
 */
import { expect, test, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, leftView, tabOn } from './app'
import { DREAM205_LAST, PLAN, REVIEW } from './fixtures/dream205'
import { NOW205, prepareGrowth205, TIMELINE_FILE } from './fixtures/growth205'

/** 本地日历的第几天（和软件里 dayOf 一样数） */
const dayNo = (s: string) => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86_400_000)
/** 某一刻算哪一晚（早上 6 点前算前一天，和软件里 nightOf 一样数） */
const nightNo = (ms: number) => {
  const t = ms - 6 * 3_600_000
  return Math.floor((t - new Date(t).getTimezoneOffset() * 60_000) / 86_400_000)
}
const mmdd = (day: number) => new Date(day * 86_400_000).toISOString().slice(5, 10)
const canvas = (page: Page) => page.getByTestId('growth-canvas')
const side = (page: Page) => page.getByTestId('growth-side')

test('真梦游一晚（假 AI）→ 图标栏「生长」→ 这晚没收下的画虚线 → 时间线是梦游排好的 6 处 → 卡片、出处号码预览 → 冲突里编辑那句，再打开 7 处、新的带「＋」', async () => {
  test.setTimeout(240_000)
  const run = await launch(DREAM205_LAST, { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: NOW205 }, prepareGrowth205(undefined, false))
  const { page, vault } = run
  try {
    // 梦游一次（首页「现在梦游」调的就是它）：11-26 01:30 跑的，算 11-25 那一晚
    const r = await page.evaluate(() => window.cn.dreamNow())
    const c1 = r.items.find((i) => i.group === 'clash' && i.title === '基线用哪套数据')!
    expect(c1.clash!.timeline).toBeTruthy()
    const pend = r.items.filter((i) => (i.group === 'link' || i.group === 'unsure') && i.state === 'pending').length
    // 这一晚：测试模式报告开始的时间就是 CN_DREAM_NOW（11-26 01:30），早上 6 点前算前一天：11-25，和 demo 一样
    expect(r.started).toBe(new Date(NOW205).getTime())
    const night = nightNo(r.started)
    expect(night).toBe(dayNo('2026-11-25'))
    const label = mmdd(night)
    await leftView(page, '生长')
    const nights = side(page).getByTestId('growth-night')
    await expect(nights).toHaveCount(3, { timeout: 30_000 })
    await expect(nights.nth(0)).toContainText(`${label} 周三`)
    await expect(nights.nth(0)).toContainText('当前')
    await expect(canvas(page)).toHaveAttribute('data-playing', '1', { timeout: 30_000 })
    await expect(canvas(page)).toHaveAttribute('data-playing', '', { timeout: 30_000 })
    // 报告里还没收下的双链、待定：图上画虚线，左栏那晚下面一条条列着（·）
    await expect(canvas(page)).toHaveAttribute('data-night', String(night))
    await expect(canvas(page)).toHaveAttribute('data-pending', String(pend))
    expect(pend).toBeGreaterThanOrEqual(3)
    await expect(side(page).getByTestId('growth-night-detail').getByRole('button')).toHaveCount(pend)
    await expect(page.getByTestId('growth-info-night')).toHaveText(new RegExp(`${label} 梦游\\s*${pend}\\s*0`))

    // 时间线：梦游排好的三件事，「基线用哪套数据」6 处（不问 AI、点开就有）
    await side(page).getByTestId('growth-seg-thing').click()
    const things = side(page).getByTestId('growth-thing')
    await expect(things).toHaveCount(3)
    const row = things.filter({ hasText: '基线用哪套数据' })
    await expect(row).toContainText('6')
    await row.click()
    await expect(tabOn(page)).toContainText('时间线 · 基线用哪套数据')
    const tl = page.getByTestId('timeline-canvas')
    await expect(tl).toHaveAttribute('data-count', '6')
    await expect(tl).toHaveAttribute('data-shown', '6', { timeout: 20_000 })
    const rows = page.getByTestId('timeline-row')
    await expect(rows).toHaveCount(6)
    await expect(page.getByTestId('timeline-head')).toContainText('当前：')
    // 第 4 处：组会 11.24 第 9 行（周老师那句），更改；点了出卡片，原话还在那一行
    await expect(rows.nth(3)).toContainText('组会 11.24 · 第 9 行')
    await expect(rows.nth(3)).toContainText('更改')
    await rows.nth(3).click()
    const card = page.getByTestId('timeline-card')
    await expect(page.getByTestId('timeline-quote')).toContainText('先用地面气象站的数据跑基线')
    await expect(card).toContainText('组会 11.24 · 第 9 行')
    await expect(card).toContainText('已核对')
    await card.locator('a.cite.cite-n').click()
    await expect(page.locator('.pk[data-depth="0"] .pk-t')).toHaveText('组会 11.24')
    await page.keyboard.press('Escape')
    await expect(page.locator('.pk')).toHaveCount(0, { timeout: 5000 })

    // 冲突里编辑没跟着改的那句（报告「编辑」调的就是它）：一次提交，时间线多一处；左栏再点这件事，7 处，新的那处强调色、带「＋」
    const FIXED = '先用地面气象站的数据跑基线，站点数据已下好。'
    await page.evaluate(([id, text]) => window.cn.dreamFixLine(id, text), [c1.id, FIXED] as const)
    expect(readFileSync(join(vault, PLAN), 'utf8').split('\n')[3]).toBe('- ' + FIXED)
    await row.click()
    await expect(tl).toHaveAttribute('data-count', '7')
    await expect(rows).toHaveCount(7)
    await expect(page.getByTestId('timeline-list')).toContainText('7 处')
    const fresh = rows.nth(6)
    await expect(fresh).toHaveClass(/\bnew\b/)
    await expect(fresh).toContainText('＋')
    await expect(fresh).toContainText('小论文计划 · 第 4 行')
    await expect(tl).toHaveAttribute('data-shown', '7', { timeout: 20_000 })
    await fresh.click()
    await expect(page.getByTestId('timeline-quote')).toContainText(FIXED)
    await expect(card).toContainText('已核对')
    await expect(row).toContainText('7')
    await page.screenshot({ path: test.info().outputPath('timeline-real.png') })
  } finally {
    await run.close()
  }
})

test('（时间线文件手写的补充用例）图标栏「生长」→ 梦游记录、生长图长出来 → 点一晚 → 时间线 → 一处的卡片、出处号码预览 → 报告里编辑多一处，再打开是 7 处', async () => {
  test.setTimeout(150_000)
  const run = await launch(DREAM205_LAST, { CN_DREAM_NOW: NOW205 }, prepareGrowth205())
  const { page, vault } = run
  try {
    // 图标栏「梦游报告」正下方一格「生长」（悬停提示「生长」）
    const bar = page.getByRole('navigation', { name: '左栏' })
    const cells = await bar.getByRole('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')))
    expect(cells[cells.indexOf('梦游报告') + 1]).toBe('生长')
    await leftView(page, '生长')
    // 左栏：头上几篇几条链接，「梦游记录」那段，三晚（新的在上），开着的报告那晚写「当前」
    await expect(side(page)).toContainText('生长')
    await expect(side(page).getByTestId('growth-seg-night')).toHaveAttribute('aria-selected', 'true')
    const nights = side(page).getByTestId('growth-night')
    await expect(nights).toHaveCount(3, { timeout: 30_000 })
    await expect(nights.nth(0)).toContainText('11-25 周三')
    await expect(nights.nth(0)).toContainText('当前')
    await expect(nights.nth(1)).toContainText('11-21 周六')
    await expect(nights.nth(2)).toContainText('11-18 周三')
    // 中间开「生长」标签、从头长一遍：长的时候日子一路往后走，长完停在今天（11-26）
    await expect(tabOn(page)).toContainText('生长')
    await expect(canvas(page)).toHaveAttribute('data-playing', '1', { timeout: 30_000 })
    const d0 = Number(await canvas(page).getAttribute('data-day'))
    await expect.poll(async () => Number(await canvas(page).getAttribute('data-day'))).toBeGreaterThan(d0)
    await expect(canvas(page)).toHaveAttribute('data-playing', '', { timeout: 30_000 })
    await expect(canvas(page)).toHaveAttribute('data-day', String(dayNo('2026-11-26')))
    // 11-25 那晚亮着：4 条没收下（虚线），左上「11-25 梦游 4 0」，左栏那晚下面列着 4 条
    await expect(canvas(page)).toHaveAttribute('data-night', String(dayNo('2026-11-25')))
    await expect(canvas(page)).toHaveAttribute('data-pending', '4')
    await expect(page.getByTestId('growth-info')).toContainText('11-26')
    await expect(page.getByTestId('growth-info-night')).toHaveText(/11-25 梦游\s*4\s*0/)
    const detail = side(page).getByTestId('growth-night-detail')
    await expect(detail.getByRole('button')).toHaveCount(4)
    await expect(detail).toContainText('2026-11-24→小论文计划')
    await expect(page.getByTestId('growth-tick')).toHaveCount(3)

    // 点 11-21 那晚：图停到那天、那晚亮起来，下面列那晚连的两条（收下的）
    await nights.nth(1).click()
    await expect(canvas(page)).toHaveAttribute('data-night', String(dayNo('2026-11-21')))
    await expect(canvas(page)).toHaveAttribute('data-day', String(dayNo('2026-11-21')))
    await expect(nights.nth(1)).toHaveAttribute('aria-expanded', 'true')
    await expect(detail).toContainText('西语听力→动词变位')
    await expect(page.getByTestId('growth-info-night')).toHaveText(/11-21 梦游\s*2\s*2/)
    // 再点一下：回到现在，亮回开着的报告那一晚（11-25）
    await nights.nth(1).click()
    await expect(canvas(page)).toHaveAttribute('data-day', String(dayNo('2026-11-26')))
    await expect(canvas(page)).toHaveAttribute('data-night', String(dayNo('2026-11-25')))
    await expect(nights.nth(0)).toHaveAttribute('aria-expanded', 'true')

    // 换到「时间线」：三件事，点「基线用哪套数据」中间开它的时间线
    await side(page).getByTestId('growth-seg-thing').click()
    const things = side(page).getByTestId('growth-thing')
    await expect(things).toHaveCount(3)
    await expect(things.first()).toContainText('基线用哪套数据')
    await expect(things.first()).toContainText('6')
    await things.filter({ hasText: '基线用哪套数据' }).click()
    await expect(tabOn(page)).toContainText('时间线 · 基线用哪套数据')
    const tl = page.getByTestId('timeline-canvas')
    await expect(tl).toHaveAttribute('data-count', '6')
    // 一处处冒出来：画了几处从少到 6
    await expect(page.getByTestId('timeline-head')).toContainText('当前：地面站（11-24 组会）· 小论文计划 第 4 行未更新')
    await expect(tl).toHaveAttribute('data-shown', '6', { timeout: 20_000 })
    await expect(tl).toHaveAttribute('data-playing', '', { timeout: 20_000 })
    const rows = page.getByTestId('timeline-row')
    await expect(rows).toHaveCount(6)
    await expect(page.getByTestId('timeline-list')).toContainText('6 处')
    await expect(rows.nth(3)).toContainText('先用地面站')
    await expect(rows.nth(3)).toContainText('更改')
    await expect(rows.nth(2)).toContainText('待定')
    await expect(rows.nth(3)).toContainText('周老师 · 组会 11.24 · 第 9 行')

    // 点一处：出卡片，原话、替代哪一处、哪篇第几行，原话还在那一行（已核对）
    await rows.nth(3).click()
    const card = page.getByTestId('timeline-card')
    await expect(card).toContainText('周老师 · 11-24 13:05 · 更改')
    await expect(page.getByTestId('timeline-quote')).toContainText('卫星地表温度不等于气温，先用地面气象站的数据跑基线。')
    await expect(card).toContainText('替代 11-24 12:06「先用卫星」')
    await expect(card).toContainText('组会 11.24 · 第 9 行')
    await expect(card).toContainText('已核对')
    await expect(rows.nth(3)).toHaveClass(/\bon\b/)
    // 点出处号码：出预览浮窗（和链接点开同一个），整篇照文档的样子
    await card.locator('a.cite.cite-n').click()
    await expect(page.locator('.pk[data-depth="0"] .pk-t')).toHaveText('组会 11.24')
    await expect(page.locator('.pk[data-depth="0"]').getByTestId('peek-doc')).toContainText('先用地面气象站的数据跑基线')
    await page.keyboard.press('Escape')
    await expect(page.locator('.pk')).toHaveCount(0, { timeout: 5000 })
    await page.screenshot({ path: test.info().outputPath('timeline.png') })

    // 报告里编辑了小论文计划第 4 行（模拟：改那一行、时间线文件多一处 fresh）：左栏再点这件事，7 处，新的那处带「＋」
    const lines = readFileSync(join(vault, PLAN), 'utf8').split('\n')
    lines[3] = '- 基线用地面站，卫星地表温度只做对照。'
    writeFileSync(join(vault, PLAN), lines.join('\n'))
    const f = JSON.parse(readFileSync(join(vault, TIMELINE_FILE), 'utf8'))
    const t1 = f.timelines.find((x: { id: string }) => x.id === 't1')
    t1.nodes.push({ id: 7, when: new Date('2026-11-26T09:00:00+01:00').getTime(), who: '', path: PLAN, line: 4, quote: '基线用地面站，卫星地表温度只做对照。', says: '基线用地面站', step: 'change', replaces: 3, fresh: true })
    t1.now = '地面站（11-24 组会）'
    writeFileSync(join(vault, TIMELINE_FILE), JSON.stringify(f, null, 2))
    await things.filter({ hasText: '基线用哪套数据' }).click()
    await expect(tl).toHaveAttribute('data-count', '7')
    await expect(rows).toHaveCount(7)
    await expect(page.getByTestId('timeline-list')).toContainText('7 处')
    const fresh = rows.nth(6)
    await expect(fresh).toHaveClass(/\bnew\b/)
    await expect(fresh).toContainText('＋基线用地面站')
    await expect(page.getByTestId('timeline-head')).toContainText('当前：地面站（11-24 组会）')
    await expect(tl).toHaveAttribute('data-shown', '7', { timeout: 20_000 })
    await fresh.click()
    await expect(card).toContainText('替代 11-24 12:30「读完综述再定」')
    await expect(card).toContainText('已核对')
    // 左栏那一行也是 7
    await expect(things.filter({ hasText: '基线用哪套数据' })).toContainText('7')

    // 查不到日子的一处（when 是 0，梦游排时间线时那句的日子没查到）：排在最前，时间那格写「无日期」，照样画、点得开
    const t3 = f.timelines.find((x: { id: string }) => x.id === 't3')
    t3.nodes.push({ id: 9, when: 0, who: '', path: REVIEW, line: 9, quote: '卫星看到的是地表温度，不等于两米高的气温。', says: '地表温度≠气温', step: 'keep' })
    writeFileSync(join(vault, TIMELINE_FILE), JSON.stringify(f, null, 2))
    await side(page).locator('[data-testid="growth-thing"][data-id="t3"]').click()
    await expect(tl).toHaveAttribute('data-count', '5')
    await expect(tl).toHaveAttribute('data-shown', '5', { timeout: 20_000 })
    await expect(rows.first()).toContainText('地表温度≠气温')
    await expect(rows.first().locator('.w')).toHaveText('无日期')
    await rows.first().click()
    await expect(card).toContainText('我 · 无日期 · 未变')

    // 同一刻的两处（真 AI 梦游排出来过：11-24 12:30 小论文计划第 4、5 行）：照 demo 一处一处隔开排，字不压字；「当前：」长了换行、不截
    t3.nodes.push(
      { id: 10, when: new Date('2026-11-24T12:30:00+01:00').getTime(), who: '', path: PLAN, line: 4, quote: '先读完城市热岛综述再定用卫星还是站点。', says: '读完综述再定', step: 'open' },
      { id: 11, when: new Date('2026-11-24T12:30:00+01:00').getTime(), who: '', path: PLAN, line: 5, quote: '等周老师看完数据清单再定先跑哪一套。', says: '等周老师看清单再', step: 'open' },
    )
    t3.now = '先用站点数据跑基线（周老师，11-24 组会）· 小论文计划 第 4 行未更新'
    writeFileSync(join(vault, TIMELINE_FILE), JSON.stringify(f, null, 2))
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1440, 900))
    await side(page).locator('[data-testid="growth-thing"][data-id="t3"]').click()
    await expect(tl).toHaveAttribute('data-count', '7')
    await expect(tl).toHaveAttribute('data-shown', '7', { timeout: 20_000 })
    await expect(tl).toHaveAttribute('data-playing', '', { timeout: 20_000 })
    const lay = await page.evaluate(() => (window as unknown as { cnTimelineProbe: { layout: { id: number; lane: number; x: number; w: number }[] } }).cnTimelineProbe.layout)
    const a10 = lay.find((n) => n.id === 10)!
    const a11 = lay.find((n) => n.id === 11)!
    expect(a11.x - a10.x).toBeGreaterThanOrEqual((a10.w + a11.w) / 2)
    // 每条泳道上前后两处都不压字
    for (const l of new Set(lay.map((n) => n.lane))) {
      const ns = lay.filter((n) => n.lane === l).sort((p, q) => p.x - q.x)
      for (let i = 1; i < ns.length; i++) expect(ns[i]!.x - ns[i - 1]!.x).toBeGreaterThanOrEqual((ns[i]!.w + ns[i - 1]!.w) / 2)
    }
    const now = page.getByTestId('timeline-head').locator('.now')
    await expect(now).toHaveText('当前：先用站点数据跑基线（周老师，11-24 组会）· 小论文计划 第 4 行未更新')
    expect(await now.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= e.closest(".tl-head")!.getBoundingClientRect().right)).toBe(true)
    await page.waitForTimeout(400)
    await page.screenshot({ path: test.info().outputPath('timeline-fix.png') })
  } finally {
    await run.close()
  }
})

test('别处开生长、开时间线（openGrowth / openTimeline）：⌘K「生长」开左栏和标签；生长图上和一件事同名的那篇（词条）卡片「打开 / 时间线」开它的时间线', async () => {
  test.setTimeout(120_000)
  // 词条页「地表温度」（和时间线 t3 同名）
  const ENTRY = '词条/地表温度.md'
  const run = await launch({ ...DREAM205_LAST, [ENTRY]: '# 地表温度\n\n卫星看到的是地表温度，不等于两米高的气温。见 [[城市热岛综述 笔记]]。\n' }, { CN_DREAM_NOW: NOW205 }, prepareGrowth205())
  const { page } = run
  try {
    // ⌘K 跑「生长」：左栏换到生长、中间开生长
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('生长')
    await page.locator('.pal-row', { hasText: '生长' }).filter({ hasText: '左栏' }).first().click()
    await expect(side(page)).toBeVisible()
    await expect(tabOn(page)).toContainText('生长')
    await expect(canvas(page)).toHaveAttribute('data-playing', '1', { timeout: 30_000 })
    await expect(canvas(page)).toHaveAttribute('data-playing', '', { timeout: 30_000 })
    // 点图上「地表温度」那篇：卡片「打开 / 时间线」（和一件事同名），点「时间线」开那件事
    const p = (await page.evaluate((x) => (window as unknown as { cnGrowthPerf: { at(p: string): { x: number; y: number } | null } }).cnGrowthPerf.at(x), ENTRY))!
    await page.mouse.click(p.x, p.y)
    const card = page.getByTestId('growth-card')
    await expect(card.locator('h3')).toHaveText('地表温度')
    await expect(card.getByRole('button', { name: '打开' })).toBeVisible()
    await card.getByRole('button', { name: '时间线' }).click()
    await expect(tabOn(page)).toContainText('时间线 · 地表温度')
    await expect(side(page).getByTestId('growth-seg-thing')).toHaveAttribute('aria-selected', 'true')
    await expect(side(page).getByTestId('growth-thing').filter({ hasText: '地表温度' })).toHaveClass(/\bon\b/)
    await expect(page.getByTestId('timeline-canvas')).toHaveAttribute('data-count', '4')
    // 只开一个「时间线」标签：换一件事是同一个标签换内容
    await side(page).getByTestId('growth-thing').filter({ hasText: '酸面包水量' }).click()
    await expect(tabOn(page)).toContainText('时间线 · 酸面包水量')
    await expect(page.getByTestId('timeline-canvas')).toHaveAttribute('data-count', '3')
    await expect(page.getByTestId('tab-list').locator('.tab', { hasText: '时间线' })).toHaveCount(1)
    // 卡片「打开」：中间开那一篇
    await page.getByTestId('timeline-row').first().click()
    await page.getByTestId('timeline-card').getByRole('button', { name: '打开' }).click()
    await expect(tabOn(page)).toContainText('酸面包配方')
    // 回到梦游记录：开生长标签
    await side(page).getByTestId('growth-seg-night').click()
    await expect(tabOn(page)).toContainText('生长')
    // 图标栏「生长」亮着时再点：收起左栏
    await page.getByRole('navigation', { name: '左栏' }).getByRole('button', { name: '生长', exact: true }).click()
    await expect(side(page)).toHaveCount(0)
  } finally {
    await run.close()
  }
})
