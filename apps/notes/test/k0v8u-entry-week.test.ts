/**
 * 梦游界面重新设计（task-k0v8u）底层 B：词条页只摘原话、周记只摘原话、出处号码、已过时、后来多一节「新」、旧词条迁过去。
 * 都是 shared 里的纯函数（拼 md、读回 md、读 AI 的回答、逐字核对、查已过时、加一节），加上 main 里看 git 历史判「你改过没有」。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runDream, takeItem } from '../src/main/dream'
import { DREAM205_NOW, DREAM205_SETTINGS, dream205Ask, makeDream205 } from './dream205-lib'
import type { Timeline } from '../src/shared/api'
import { editedSinceMade } from '../src/main/dream-entry'
import { entrySources } from '../src/main/wiki-entry-main'
import { plainLine } from '../src/shared/dream-line'
import { dayLabel, fakeWeek, parseWeek, type WeekLine, weekMarkdown, weekPrompt } from '../src/shared/dream-week'
import {
  addSection,
  checkEntryPage,
  citeNumberOf,
  entryMarkdown,
  entryPrompt,
  fakeEntry,
  isFresh,
  isReplaced,
  markStale,
  replacedLines,
  isOldEntry,
  isQuoteEntry,
  leadOf,
  parseEntry,
  parseEntryPage,
  sectionsOf,
} from '../src/shared/wiki-entry'

const REVIEW = '阅读/城市热岛综述 笔记.md'
const MEET = '项目/热岛论文/组会 11.24.md'
const DAY23 = '日记/2026-11-23.md'
const PAGE = '词条/地表温度.md'
/** demo 那份库里提到「地表温度」的几篇（e2e/fixtures/dream205.ts） */
const TEXTS = new Map<string, string>([
  [REVIEW, '# 城市热岛综述 笔记\n\n## §3.2 留一站点验证\n\n每次留出一个气象站做测试，其余站点训练，看模型能不能推广到没见过的街区。\n\n## §4 地表温度和气温\n\n卫星看到的是地表温度，不等于两米高的气温。\n夜里两者差得最多。\n\n参考 [[遥感入门 笔记]]、[[气候学讲义 笔记]]。\n'],
  [MEET, '# 组会 11.24\n\n## 12:06\n\n想先用卫星地表温度做全市的图，站点数据只拿来校验。\n\n## 13:05\n\n周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。\n'],
  [DAY23, '# 2026-11-23\n\n读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。\n'],
  ['阅读/遥感入门 笔记.md', '# 遥感入门 笔记\n\n卫星的热红外波段能反演地表温度。\n'],
])

/** demo 里那一页（ENTRY）：两篇、四句 */
const DEMO_PAGE = `---
类型: 词条
来源: 梦游建议
---
# 地表温度

> [!ai] 卫星量的地表温度 ≠ 气温 · Claude Code · Sonnet

## 城市热岛综述 笔记 <small>§4 地表温度和气温</small>

> 卫星看到的是地表温度，不等于两米高的气温。[1](../阅读/城市热岛综述%20笔记.md#L9)

> 夜里两者差得最多。[2](../阅读/城市热岛综述%20笔记.md#L10)

## 组会 11.24 <small>12:06 · 13:05</small>

> 想先用卫星地表温度做全市的图，站点数据只拿来校验。[3](../项目/热岛论文/组会%2011.24.md#L5)

> 周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。[4](../项目/热岛论文/组会%2011.24.md#L9)
`

describe('词条页只摘原话（task-k0v8u）', () => {
  it('起草：找提到它的句子（带行号、在哪一节），假 AI 照 demo 摘两篇四句，拼出来就是 demo 那一页；读回来再拼一字不差', () => {
    const notes = entrySources(TEXTS, '地表温度')
    expect(notes.flatMap((n) => n.sentences.map((s) => `${s.path}:${s.line}:${s.heading}:${s.text}`))).toEqual(
      expect.arrayContaining([`${REVIEW}:9:§4 地表温度和气温:卫星看到的是地表温度，不等于两米高的气温。`, `${REVIEW}:10:§4 地表温度和气温:夜里两者差得最多。`, `${MEET}:5:12:06:想先用卫星地表温度做全市的图，站点数据只拿来校验。`, `${DAY23}:3::读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。`]),
    )
    const prompt = entryPrompt('地表温度', notes)
    const draft = parseEntry(fakeEntry(prompt), notes)!
    expect(draft).toMatchObject({ lead: '卫星量的地表温度 ≠ 气温', voided: 0, cut: false, skip: [] })
    const sections = sectionsOf(draft, notes)
    expect(sections.map((s) => [s.path, s.where, s.quotes.map((q) => q.line)])).toEqual([
      [REVIEW, '§4 地表温度和气温', [9, 10]],
      [MEET, '12:06 · 13:05', [5, 9]],
    ])
    const md = entryMarkdown(PAGE, { name: '地表温度', lead: draft.lead, by: 'Claude Code · Sonnet', sections })
    expect(md).toBe(DEMO_PAGE)
    // 读回来：导语、模型、每节每句（路径解开）一样；再拼一次一字不差（打开再保存文件不变）
    const back = parseEntryPage(md, PAGE)!
    expect(back).toMatchObject({ name: '地表温度', lead: '卫星量的地表温度 ≠ 气温', by: 'Claude Code · Sonnet', fresh: 0 })
    expect(back.sections).toEqual(sections)
    expect(entryMarkdown(PAGE, back)).toBe(md)
    expect(isQuoteEntry(md, PAGE)).toBe(true)
    expect(isOldEntry(md)).toBe(false)
  })

  it('读 AI 的回答：抄的字在那一句里找不到的、编号不对的、同一句两次的作废；导语超过 20 字截掉', () => {
    const notes = entrySources(TEXTS, '地表温度')
    const s = (path: string, line: number) => notes.flatMap((n) => n.sentences).find((x) => x.path === path && x.line === line)!.s
    const reply = JSON.stringify({
      lead: '卫星量的是地表温度，和两米高的气温不是一回事，夜里差得最多',
      sections: [
        { n: 1, quotes: [{ s: s(REVIEW, 9), text: '卫星看到的是地表温度' }, { s: s(REVIEW, 9), text: '卫星看到的是地表温度' }, { s: s(REVIEW, 10), text: '夜里两者差得很多。' }, { s: 999, text: '编的' }] },
        { n: 2, quotes: [{ s: s(MEET, 9), text: '先用地面气象站的数据跑基线。' }] },
      ],
      skip: [],
    })
    const d = parseEntry(reply, notes)!
    expect(d.voided).toBe(3)
    expect(d.sections.map((x) => x.quotes.map((q) => q.text))).toEqual([['卫星看到的是地表温度'], ['先用地面气象站的数据跑基线。']])
    expect(d.cut).toBe(true)
    // 超过 20 字截在标点前，不截半个词（task-k0v8u 真 AI 那一晚的截字问题）
    expect(d.lead).toBe('卫星量的是地表温度…')
    expect(leadOf('A · B').lead).toBe('A B')
    expect(parseEntry('不给 JSON', notes)).toBeNull()
  })

  it('已过时：原文那句改了标「（已过时）」，只标不删；前面加了几行的改行号；都没变原样；已经标过的不再动', () => {
    const now = new Map(TEXTS)
    now.set(MEET, TEXTS.get(MEET)!.replace('想先用卫星地表温度做全市的图，站点数据只拿来校验。', '先用地面站的数据，卫星的只拿来画图。'))
    now.set(REVIEW, TEXTS.get(REVIEW)!.replace('# 城市热岛综述 笔记\n', '# 城市热岛综述 笔记\n\n前面加了一行。\n'))
    const got = checkEntryPage(DEMO_PAGE, PAGE, (p) => now.get(p))
    expect(got).toMatchObject({ stale: 1, moved: 2 })
    expect(got.text).toContain('> 想先用卫星地表温度做全市的图，站点数据只拿来校验。[3](../项目/热岛论文/组会%2011.24.md#L5) （已过时）\n')
    expect(got.text).toContain('> 卫星看到的是地表温度，不等于两米高的气温。[1](../阅读/城市热岛综述%20笔记.md#L11)\n')
    expect(got.text).toContain('> 夜里两者差得最多。[2](../阅读/城市热岛综述%20笔记.md#L12)\n')
    // 别的行一个字不变
    expect(got.text.split('\n').length).toBe(DEMO_PAGE.split('\n').length)
    const p = parseEntryPage(got.text, PAGE)!
    expect(p.sections[1]!.quotes[0]).toMatchObject({ line: 5, stale: true })
    expect(entryMarkdown(PAGE, p)).toBe(got.text)
    // 再查一遍：没有新变化，原样
    expect(checkEntryPage(got.text, PAGE, (x) => now.get(x))).toEqual({ text: got.text, stale: 0, moved: 0 })
    expect(checkEntryPage(DEMO_PAGE, PAGE, (x) => TEXTS.get(x))).toEqual({ text: DEMO_PAGE, stale: 0, moved: 0 })
    // 那篇没了也算过时
    expect(checkEntryPage(DEMO_PAGE, PAGE, (x) => (x === MEET ? undefined : TEXTS.get(x))).stale).toBe(2)
  })

  it('后来链接上的一句：页末多一节（这一篇、这一句），号码接着排，节头 <!-- cn:new 那天 -->，七天里算「新」；页里已经有这一句不加', () => {
    const s = { path: DAY23, where: '日记', quotes: [{ path: DAY23, line: 3, text: '读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。' }] }
    const next = addSection(DEMO_PAGE, PAGE, s, '2026-11-26')!
    expect(next).toBe(DEMO_PAGE + '\n## 2026-11-23 <small>日记</small> <!-- cn:new 2026-11-26 -->\n\n> 读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。[5](../日记/2026-11-23.md#L3)\n')
    expect(parseEntryPage(next, PAGE, Date.parse('2026-11-27T10:00:00'))!.sections[2]).toMatchObject({ path: DAY23, where: '日记', fresh: true })
    expect(parseEntryPage(next, PAGE, Date.parse('2026-12-10T10:00:00'))!.sections[2]!.fresh).toBeUndefined()
    expect(isFresh('2026-11-26', Date.parse('2026-11-26T08:00:00'))).toBe(true)
    expect(isFresh('2026-11-26', Date.parse('2026-12-03T08:00:00'))).toBe(false)
    expect(addSection(next, PAGE, s, '2026-11-27')).toBeNull()
  })

  it('旧写法（嵌段的）认得出；新写法不算旧的；出处号码的链接认得出、网址和别的链接不算', () => {
    expect(isOldEntry('---\n类型: 词条\n来源: 梦游建议\n---\n# 莱茵河\n\n> [!ai] 梦游起草的词条 · 测试\n> 从阿尔卑斯山流到北海。\n\n![[Day-001#^abc123]]\n')).toBe(true)
    expect(isOldEntry('# 莱茵河\n\n> [!ai] 梦游起草的词条 · 测试\n')).toBe(false)
    expect(citeNumberOf('[3](../项目/热岛论文/组会%2011.24.md#L5)')).toEqual({ n: '3', path: '../项目/热岛论文/组会%2011.24.md', hash: '#L5' })
    expect(citeNumberOf('[12](笔记.md)')).toEqual({ n: '12', path: '笔记.md', hash: '' })
    expect(citeNumberOf('[1](https://example.com)')).toBeNull()
    expect(citeNumberOf('[第 4 页](x.pdf#page=4)')).toBeNull()
    expect(plainLine('- [ ] 用[[站点列表|站点]]数据跑**基线** ^abc123')).toBe('用站点数据跑基线')
    expect(plainLine('> 见 [小论文计划](项目/小论文计划.md#L3) 和 [[组会 11.24#13:05]]')).toBe('见 小论文计划 和 组会 11.24')
  })
})

describe('周记只摘原话（task-k0v8u）', () => {
  const lines: WeekLine[] = [
    { n: 1, day: '2026-11-23', path: DAY23, line: 3, text: '读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。', when: Date.parse('2026-11-23T22:40:00') },
    { n: 2, day: '2026-11-24', path: MEET, line: 9, text: '周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。', when: Date.parse('2026-11-24T13:05:00') },
    { n: 3, day: '2026-11-24', path: '日记/2026-11-24.md', line: 3, text: '下午烤了一炉，照着酸面包配方把水量降到 72%。', when: Date.parse('2026-11-24T16:20:00') },
    { n: 4, day: '2026-11-25', path: '日记/2026-11-25.md', line: 3, text: '站点数据下好了，37 个站，缺 3 个站的夏天。', when: Date.parse('2026-11-25T09:40:00') },
    { n: 5, day: '2026-11-25', path: '收件箱/ser 和 estar.md', line: 3, text: 'ser 说本来是什么，estar 说现在怎么样：estoy cansado。', when: Date.parse('2026-11-25T10:00:00') },
  ]

  it('假 AI 照 demo 挑四句、按天分好；拼出来每句带号码和哪篇；和 DreamItem.week 一致', () => {
    const prompt = weekPrompt('2026-W48', lines)
    expect(prompt).toContain('L2 11-24 周二《组会 11.24》周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。')
    const d = parseWeek(fakeWeek(prompt), lines)!
    expect(d.say).toBe('热岛论文 → 地面站；酸面包 → 72%')
    expect(d.days.map((x) => [x.day, x.quotes.map((q) => q.text)])).toEqual([
      ['11-23 周一', ['读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。']],
      ['11-24 周二', ['先用地面气象站的数据跑基线。', '照着酸面包配方把水量降到 72%。']],
      ['11-25 周三', ['站点数据下好了，37 个站，缺 3 个站的夏天。']],
    ])
    const md = weekMarkdown('周记/2026-W48.md', { week: '2026-W48', created: '2026-11-26', say: d.say, by: 'Claude Code · Sonnet', days: d.days })
    expect(md).toBe(`---
by: 梦游
created: 2026-11-26
---
# 2026-W48 小结

> [!ai] 热岛论文 → 地面站；酸面包 → 72% · Claude Code · Sonnet

## 11-23 周一

> 读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。[1](../日记/2026-11-23.md#L3) <small>2026-11-23</small>

## 11-24 周二

> 先用地面气象站的数据跑基线。[2](../项目/热岛论文/组会%2011.24.md#L9) <small>组会 11.24</small>

> 照着酸面包配方把水量降到 72%。[3](../日记/2026-11-24.md#L3) <small>2026-11-24</small>

## 11-25 周三

> 站点数据下好了，37 个站，缺 3 个站的夏天。[4](../日记/2026-11-25.md#L3) <small>2026-11-25</small>
`)
  })

  it('读回答：抄的字对不上的、编号不对的作废；一句也没有时 null；按时间排', () => {
    const d = parseWeek(JSON.stringify({ say: 's', quotes: [{ n: 4, text: '站点数据下好了' }, { n: 1, text: '读城市热岛综述' }, { n: 2, text: '周老师说的' }, { n: 9, text: 'x' }] }), lines)!
    expect(d.voided).toBe(2)
    expect(d.days.map((x) => x.day)).toEqual(['11-23 周一', '11-25 周三'])
    expect(parseWeek('{"say":"s","quotes":[]}', lines)).toBeNull()
    expect(dayLabel('2026-11-29')).toBe('11-29 周日')
  })
})

describe('旧词条你改过没有（看 git 历史）', () => {
  it('现在的字和梦游建它那次一样：没改过；挪了地方也不算；后来自己改了一个字：改过', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cn-entry-'))
    try {
      const g = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@e', ...a])
      g('init', '-q', '-b', 'main')
      const put = (p: string, t: string) => (mkdirSync(dirname(join(dir, p)), { recursive: true }), writeFileSync(join(dir, p), t))
      const OLD = '---\n类型: 词条\n来源: 梦游建议\n---\n# 莱茵河\n\n> [!ai] 梦游起草的词条 · 测试\n> 从阿尔卑斯山流到北海。\n'
      put('收件箱/莱茵河.md', OLD)
      g('add', '-A')
      g('commit', '-qm', '相关栏：建词条页「莱茵河」')
      mkdirSync(join(dir, '词条'))
      g('mv', '收件箱/莱茵河.md', '词条/莱茵河.md')
      g('commit', '-qm', '挪进词条')
      expect(await editedSinceMade(dir, '词条/莱茵河.md', OLD)).toBe(false)
      put('词条/莱茵河.md', OLD + '\n我加的一句。\n')
      g('commit', '-qam', '改')
      expect(await editedSinceMade(dir, '词条/莱茵河.md', OLD + '\n我加的一句。\n')).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('已过时的第二种：时间线里被后来的说法替代了（task-k0v8u 调度补）', () => {
  const T: Timeline = {
    id: 't-1',
    name: '基线用哪套数据',
    now: '地面站',
    updated: 0,
    nodes: [
      { id: 1, when: 0, who: '周老师', path: '项目/热岛论文/组会 11.20.md', line: 7, quote: '数据先看看能拿到什么，卫星和站点都可以。', says: '', step: 'raise' },
      { id: 2, when: 0, who: '', path: MEET, line: 5, quote: '想先用卫星地表温度做全市的图，站点数据只拿来校验。', says: '', step: 'change', replaces: 1 },
      { id: 4, when: 0, who: '周老师', path: MEET, line: 9, quote: '周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。', says: '', step: 'change', replaces: 2 },
    ],
  }

  it('被 replaces 的那几处才算；同一篇同一行，或者字对得上（行号挪了）；标的时候只标没标过的', () => {
    const rs = replacedLines([T])
    expect(rs.map((r) => `${r.path}:${r.line}`)).toEqual(['项目/热岛论文/组会 11.20.md:7', `${MEET}:5`])
    expect(isReplaced({ path: MEET, line: 5, text: '想先用卫星地表温度做全市的图，站点数据只拿来校验。' }, rs)).toBe(true)
    expect(isReplaced({ path: MEET, line: 7, text: '想先用卫星地表温度做全市的图' }, rs)).toBe(true)
    expect(isReplaced({ path: MEET, line: 9, text: '周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。' }, rs)).toBe(false)
    expect(isReplaced({ path: REVIEW, line: 5, text: '想先用卫星地表温度做全市的图' }, rs)).toBe(false)
    const got = markStale(DEMO_PAGE, PAGE, (q) => isReplaced(q, rs))
    expect(got.n).toBe(1)
    expect(got.text).toBe(DEMO_PAGE.replace('站点数据只拿来校验。[3](../项目/热岛论文/组会%2011.24.md#L5)', '站点数据只拿来校验。[3](../项目/热岛论文/组会%2011.24.md#L5) （已过时）'))
    expect(markStale(got.text, PAGE, (q) => isReplaced(q, rs))).toEqual({ text: got.text, n: 0 })
  })

  it('dream205 样本库梦游一次：词条「地表温度」的预览里组会 11.24 第 5 行标已过时（和 demo 一样），收下建出来的页也标着', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-k0v8u-stale-'))
    try {
      const root = makeDream205(base)
      const r = await runDream({ root, scratch: join(base, 'scratch'), ask: dream205Ask, trigger: 'manual', now: DREAM205_NOW, settings: DREAM205_SETTINGS, by: 'Claude Code · Sonnet' })
      const e = r.items.find((i) => i.group === 'entry' && i.entry?.name === '地表温度')!
      expect(e.entry!.sections!.map((s) => s.quotes.map((q) => `${q.line}${q.stale ? ' 已过时' : ''}`))).toEqual([['9', '10'], ['5 已过时', '9']])
      expect(e.entry!.stale).toBe(1)
      expect(e.redoCommits).toHaveLength(1)
      await takeItem(root, r, e.id)
      const page = readFileSync(join(root, PAGE), 'utf8')
      expect(page).toContain('> 想先用卫星地表温度做全市的图，站点数据只拿来校验。[3](../项目/热岛论文/组会%2011.24.md#L5) （已过时）\n')
      expect(page).toContain('> 周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。[4](../项目/热岛论文/组会%2011.24.md#L9)\n')
      // 收下是一次提交（起草那次和补标那次合在一起）
      expect(execFileSync('git', ['-C', root, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim()).toBe('收下梦游的整理：1 处')
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})
