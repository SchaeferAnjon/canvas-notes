/**
 * 梦游界面重新设计（task-k0v8u）底层 B 真跑一遍：窗口不上屏（CN_E2E=1），假 AI（CN_AI_FAKE=1、CN_FAKE_WIKI=1），demo 那份样本库（e2e/fixtures/dream205.ts），
 * 梦游的「现在」定在 2026-11-26 01:30（CN_DREAM_NOW）。报告界面由界面线重画，这里收下、撤回走 IPC（和报告里点按钮同一条路），断言文件和编辑器：
 * - 词条「地表温度」那条：预览是两篇四句原话（城市热岛综述 笔记 §4 两句、组会 11.24 第 5、9 行），收下就建出一模一样的页；
 *   这时链回的一处待定（2026-11-23 那句）才出现，收下它那页多一节「新」；编辑器里号码画成圆角小号码，点一下出预览浮窗、亮着原文那一行；
 *   打开、打一个字再删、保存，文件一个字节不变；
 * - 周记 2026-W48：三天四句，每句带号码和哪篇；收下后文件里每句都带号码；
 * - 改了组会 11.24 第 5 行，再梦游一次：词条页那句标「已过时」（报告里一条，收下才进正文），编辑器里是黄色小标签；
 * - 库里一篇旧写法（嵌段的）词条页：报告里一条「更新」，没改过的 edited 是 false、你改过的 true；收下整页换成新写法。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import type { DreamItem, DreamReport } from '../src/shared/api'
import { gitStatus, launch, openNote, pane, type Running, waitSaved, acts } from './app'
import { DAY23, DREAM205_LAST, dream205Settings, MEET24, prepareDream205, REVIEW } from './fixtures/dream205'

const ENV = { CN_AI_FAKE: '1', CN_FAKE_WIKI: '1', CN_DREAM_NOW: '2026-11-26T01:30:00+01:00' }
/** 截深色那组对照图：CN_SHOT_TONE=dark（石墨蓝 petrol，和别的截图测试一样） */
const TONE = process.env.CN_SHOT_TONE === 'dark' ? { appearance: { followSystem: false, skin: 'petrol', frame: 'b', winBg: 'aurora' } } : {}
const PAGE = '词条/地表温度.md'
const WEEK = '周记/2026-W48.md'
const read = (vault: string, p: string) => readFileSync(join(vault, p), 'utf8')
const git = (vault: string, ...a: string[]) => execFileSync('git', ['-C', vault, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...a], { encoding: 'utf8' })
const dream = (page: Page) => page.evaluate(() => window.cn.dreamNow()) as Promise<DreamReport>
const take = (page: Page, id: string) => page.evaluate((x) => window.cn.dreamTake(x), id) as Promise<DreamReport>
const peek = (page: Page) => page.locator('.pk[data-depth="0"]')
const entryOf = (r: DreamReport, name: string) => r.items.find((i) => i.group === 'entry' && i.entry?.name === name)

let run: Running
test.afterEach(async () => run?.close())

test('词条页只摘原话：预览就是建出来的页；收下后链回的待定才出现、收下那页多一节「新」；号码画成小圆号、点了出预览浮窗亮着那一行；打开再保存不变；周记每句带号码', async () => {
  test.setTimeout(240_000)
  run = await launch(DREAM205_LAST, ENV, (v) => (dream205Settings(v, TONE), prepareDream205(v)))
  const { page, vault } = run
  const r = await dream(page)

  // 词条那条：AI 一句导语、两篇四句原话（逐字、带行号），2 篇提及
  const e = entryOf(r, '地表温度')!
  expect(e.commit).toMatch(/^[0-9a-f]{40}$/)
  expect(e.say).toBe('卫星量的地表温度 ≠ 气温')
  expect(e.entry).toMatchObject({ lead: '卫星量的地表温度 ≠ 气温', count: 2 })
  expect(e.entry!.sections!.map((s) => [s.path, s.where, s.quotes.map((q) => `${q.line} ${q.text}`)])).toEqual([
    [REVIEW, '§4 地表温度和气温', ['9 卫星看到的是地表温度，不等于两米高的气温。', '10 夜里两者差得最多。']],
    [MEET24, '12:06 · 13:05', ['5 想先用卫星地表温度做全市的图，站点数据只拿来校验。', '9 周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。']],
  ])
  // 组会 11.24 第 5 行被 13:05 那句改掉了（时间线里 replaces 它）：预览里标已过时，和 demo 一样
  expect(e.entry!.sections![1]!.quotes.map((q) => !!q.stale)).toEqual([true, false])
  // 还没收下：库里没有这一页，2026-11-23 那句也还不在报告里
  expect(() => read(vault, PAGE)).toThrow()
  expect(r.items.some((i) => i.own?.path === DAY23 && i.target?.entry)).toBe(false)

  // 周记：三天四句，AI 一句
  const w = r.items.find((i) => i.group === 'week')!
  expect(w.say).toBe('热岛论文 → 地面站；酸面包 → 72%')
  expect(w.week!.days.map((d) => [d.day, d.quotes.map((q) => `${q.path}#L${q.line} ${q.text}`)])).toEqual([
    ['11-23 周一', [`${DAY23}#L3 读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。`]],
    ['11-24 周二', [`${MEET24}#L9 先用地面气象站的数据跑基线。`, '日记/2026-11-24.md#L3 照着酸面包配方把水量降到 72%。']],
    ['11-25 周三', ['日记/2026-11-25.md#L3 站点数据下好了，37 个站，缺 3 个站的夏天。']],
  ])

  // 收下（创建词条）：建出来的页就是预览那样
  const r2 = await take(page, e.id)
  const made = read(vault, PAGE)
  const by = e.by!
  expect(made).toBe(`---
类型: 词条
来源: 梦游建议
---
# 地表温度

> [!ai] 卫星量的地表温度 ≠ 气温 · ${by}

## 城市热岛综述 笔记 <small>§4 地表温度和气温</small>

> 卫星看到的是地表温度，不等于两米高的气温。[1](../阅读/城市热岛综述%20笔记.md#L9)

> 夜里两者差得最多。[2](../阅读/城市热岛综述%20笔记.md#L10)

## 组会 11.24 <small>12:06 · 13:05</small>

> 想先用卫星地表温度做全市的图，站点数据只拿来校验。[3](../项目/热岛论文/组会%2011.24.md#L5) （已过时）

> 周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。[4](../项目/热岛论文/组会%2011.24.md#L9)
`)
  // 链回的那一处待定（2026-11-23 那句，demo U2）这时才出现
  const u2 = r2.items.find((i) => i.own?.path === DAY23 && i.target?.entry) as DreamItem
  expect(u2).toMatchObject({ group: 'unsure', state: 'pending', target: { path: PAGE, entry: true }, own: { line: 3, words: ['地表温度'] } })
  expect(u2.judged!.confidence).toBe(0.7)
  // 收下它：日记里的字变成链接，词条页多一节（新）
  await take(page, u2.id)
  expect(read(vault, DAY23)).toBe('# 2026-11-23\n\n读城市热岛综述读到[[地表温度]]那一章，才知道卫星看到的不是气温。\n')
  const withNew = read(vault, PAGE)
  expect(withNew).toMatch(/\n## 2026-11-23 <small>日记<\/small> <!-- cn:new \d{4}-\d{2}-\d{2} -->\n\n> 读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。\[5\]\(\.\.\/日记\/2026-11-23\.md#L3\)\n$/)

  // 编辑器里：号码画成小圆号（不露链接的字），「新」小标签，节头的小字
  await openNote(page, '地表温度')
  const doc = pane(page)
  const cites = doc.getByTestId('doc-cite-n')
  await expect(cites).toHaveText(['1', '2', '3', '4', '5'])
  await expect(cites.first()).toHaveClass(/cite cite-n/)
  await expect(doc.locator('.cm-content')).not.toContainText('](')
  await expect(doc.locator('.cm-content')).not.toContainText('<small>')
  await expect(doc.getByTestId('doc-tag-new')).toHaveText('新')
  await expect(doc.getByTestId('doc-tag-stale')).toHaveText('已过时')
  await expect(doc.locator('.cm-small').first()).toHaveText('§4 地表温度和气温')
  await page.screenshot({ path: test.info().outputPath('01-entry-page.png') })
  // 点号码 1：出预览浮窗，是那一篇、亮着第 9 行
  await cites.first().click()
  await expect(peek(page).getByTestId('peek-doc')).toBeVisible()
  await expect(peek(page).locator('.cm-line.pk-hit')).toHaveText(['卫星看到的是地表温度，不等于两米高的气温。'])
  await page.screenshot({ path: test.info().outputPath('02-entry-peek.png') })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('peek')).toHaveCount(0, { timeout: 3000 })
  // 号码 3：组会 11.24 第 5 行
  await cites.nth(2).click()
  await expect(peek(page).locator('.cm-line.pk-hit')).toHaveText(['想先用卫星地表温度做全市的图，站点数据只拿来校验。'])
  await page.keyboard.press('Escape')

  // 打开、打一个字再删、保存：一个字节不变
  await doc.locator('.cm-content').focus()
  await page.keyboard.press('Meta+ArrowDown')
  await page.keyboard.type('x')
  await expect(acts(page).getByTestId('save-state')).toHaveAttribute('data-state', 'dirty')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Meta+s')
  await waitSaved(page)
  expect(read(vault, PAGE)).toBe(withNew)
  expect(gitStatus(vault)).toBe('')

  // 周记：收下后文件里每句带号码、后面小字是哪篇
  const r3 = await take(page, w.id)
  expect(r3.items.find((i) => i.id === w.id)!.state).toBe('taken')
  const week = read(vault, WEEK)
  expect(week).toContain('> [!ai] 热岛论文 → 地面站；酸面包 → 72%')
  const quoteLines = week.split('\n').filter((l) => l.startsWith('> ') && !l.startsWith('> [!ai]'))
  expect(quoteLines).toEqual([
    '> 读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。[1](../日记/2026-11-23.md#L3) <small>2026-11-23</small>',
    '> 先用地面气象站的数据跑基线。[2](../项目/热岛论文/组会%2011.24.md#L9) <small>组会 11.24</small>',
    '> 照着酸面包配方把水量降到 72%。[3](../日记/2026-11-24.md#L3) <small>2026-11-24</small>',
    '> 站点数据下好了，37 个站，缺 3 个站的夏天。[4](../日记/2026-11-25.md#L3) <small>2026-11-25</small>',
  ])
  expect(week).toMatch(/\n## 11-23 周一\n[\s\S]*\n## 11-24 周二\n[\s\S]*\n## 11-25 周三\n/)
  await openNote(page, '2026-W48')
  await expect(pane(page).getByTestId('doc-cite-n')).toHaveText(['1', '2', '3', '4'])
  await page.screenshot({ path: test.info().outputPath('03-week.png') })
  await pane(page).getByTestId('doc-cite-n').nth(1).click()
  await expect(peek(page).locator('.cm-line.pk-hit')).toHaveText(['周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。'])
  await page.screenshot({ path: test.info().outputPath('04-week-peek.png') })
})

test('原文那句后来改了：再梦游一次，词条页那句也标「已过时」（报告里一条，收下才进正文，只标不删），编辑器里黄色小标签', async () => {
  test.setTimeout(240_000)
  run = await launch(DREAM205_LAST, ENV, (v) => (dream205Settings(v, TONE), prepareDream205(v)))
  const { page, vault } = run
  const r = await dream(page)
  await take(page, entryOf(r, '地表温度')!.id)
  const made = read(vault, PAGE)
  // 第一晚：组会 11.24 第 5 行已经因为后来的说法标了已过时；这回城市热岛综述第 10 行自己改了
  expect(made).toContain('站点数据只拿来校验。[3](../项目/热岛论文/组会%2011.24.md#L5) （已过时）')
  writeFileSync(join(vault, REVIEW), read(vault, REVIEW).replace('夜里两者差得最多。', '白天两者差得少，夜里差得多。'))
  git(vault, 'commit', '-qam', '改综述笔记')

  const again = await dream(page)
  const chk = entryOf(again, '地表温度')!
  expect(chk).toMatchObject({ sub: '已过时 · 1', entry: { update: { path: PAGE, edited: false }, stale: 1 } })
  expect(chk.entry!.sections!.map((s) => s.quotes.map((q) => !!q.stale))).toEqual([[false, true], [true, false]])
  // 还没收下：正文的页没动
  expect(read(vault, PAGE)).toBe(made)
  await take(page, chk.id)
  const now = read(vault, PAGE)
  expect(now).toBe(made.replace('夜里两者差得最多。[2](../阅读/城市热岛综述%20笔记.md#L10)', '夜里两者差得最多。[2](../阅读/城市热岛综述%20笔记.md#L10) （已过时）'))
  await openNote(page, '地表温度')
  const tag = pane(page).getByTestId('doc-tag-stale')
  await expect(tag).toHaveText(['已过时', '已过时'])
  await expect(pane(page).locator('.cm-content')).not.toContainText('（已过时）')
  await page.screenshot({ path: test.info().outputPath('05-stale.png') })
})

/** 旧写法（h7oy8 那一版：[!ai] 块头写「梦游起草的词条」，下面嵌段） */
const OLD = (name: string, body: string) => `---\n类型: 词条\n来源: 梦游建议\n---\n# ${name}\n\n> [!ai] 梦游起草的词条 · 测试\n> ${body}\n\n## 提到它的\n\n![[城市热岛综述 笔记#^k0v8ua]]\n`

test('旧写法的词条页：报告里一条「更新」（没改过的 edited false、你改过的 true），收下整页换成逐字引用', async () => {
  test.setTimeout(240_000)
  run = await launch(DREAM205_LAST, ENV, (v) => {
    dream205Settings(v, TONE)
    prepareDream205(v)
    const put = (p: string, t: string) => (mkdirSync(dirname(join(v, p)), { recursive: true }), writeFileSync(join(v, p), t))
    put('词条/地表温度.md', OLD('地表温度', '卫星量的是地表温度。'))
    put('词条/气象站.md', OLD('气象站', '测气温的站。'))
    git(v, 'add', '-A', '--', '词条')
    git(v, 'commit', '-qm', '相关栏：建词条页「地表温度」「气象站」')
    // 气象站那页你后来自己加了一句
    put('词条/气象站.md', OLD('气象站', '测气温的站。') + '\n全市 40 个站。\n')
    git(v, 'commit', '-qam', '改气象站')
  })
  const { page, vault } = run
  const r = await dream(page)
  const a = entryOf(r, '地表温度')!
  const b = entryOf(r, '气象站')!
  expect(a).toMatchObject({ sub: '更新', entry: { update: { path: '词条/地表温度.md', edited: false } } })
  expect(b).toMatchObject({ sub: '更新', entry: { update: { path: '词条/气象站.md', edited: true } } })
  expect(a.entry!.sections!.length).toBe(2)
  // 没收下：两页都没动
  expect(read(vault, '词条/地表温度.md')).toBe(OLD('地表温度', '卫星量的是地表温度。'))
  await take(page, a.id)
  const now = read(vault, '词条/地表温度.md')
  expect(now).toMatch(/^---\n类型: 词条\n来源: 梦游建议\n---\n# 地表温度\n\n> \[!ai\] 卫星量的地表温度 ≠ 气温 · /)
  expect(now).toContain('> 卫星看到的是地表温度，不等于两米高的气温。[1](../阅读/城市热岛综述%20笔记.md#L9)')
  expect(now).not.toContain('![[')
  // 改过的那页：不收照旧
  expect(read(vault, '词条/气象站.md')).toContain('全市 40 个站。')
  await page.evaluate((x) => window.cn.dreamDrop(x), b.id)
  expect(read(vault, '词条/气象站.md')).toContain('全市 40 个站。')
})
