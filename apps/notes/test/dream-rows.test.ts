// 梦游报告照收件箱排（task-k0v8u）：左栏一行的标题和第二行、中间按钮叫法、统计弹层；底层字段还没写进报告时的回退
import { describe, expect, it } from 'vitest'
import type { DreamItem, DreamReport } from '../src/shared/api'
import { actNames, canUndo, counts, doneSay, kinds, markParts, newLinks, row2, rowTitle, rowTo, sayOf, statsOf, whoOf } from '../src/shared/dream-rows'

const it_ = (group: DreamItem['group'], over: Partial<DreamItem> = {}): DreamItem => ({ id: group, group, title: 't', sub: '', why: '', commit: 'c', files: [], state: 'pending', ...over })

describe('一行的字（demo row2）', () => {
  it('双链：标题是你那篇，后面「→ 链到哪 §节」，第二行是改后的原句，变成链接的字单独标出', () => {
    const l = it_('link', {
      own: { path: '项目/热岛论文/小论文计划.md', line: 3, text: '用站点数据跑基线：按留一站点验证划分，结果写进笔记。', after: '用站点数据跑基线：按留一站点验证划分，结果写进笔记。', words: ['留一站点验证'] },
      target: { path: '阅读/城市热岛综述 笔记.md', heading: '§3.2 留一站点验证', quote: '每次留出一个气象站做测试' },
    })
    expect(rowTitle(l)).toBe('小论文计划')
    expect(rowTo(l)).toBe('城市热岛综述 笔记 §3.2')
    const r = row2(l)
    expect(markParts(r.text, r.marks).filter((p) => p.on).map((p) => p.s)).toEqual(['留一站点验证'])
  })

  it('双链回退：没有 own / target 时用 AI 判的两边原话，sub 里的 [[x]] 也认', () => {
    const l = it_('link', { title: '烤箱温度', sub: '↔ [[2026-11-24]]', judged: { level: 'same-topic', confidence: 0.9, a: { path: '生活/烘焙/烤箱温度.md', quote: '家里烤箱比标的低 10 度' }, b: { path: '日记/2026-11-24.md', quote: '上午改了小论文计划' } } })
    expect(rowTitle(l)).toBe('烤箱温度')
    expect(rowTo(l)).toBe('2026-11-24')
    expect(row2(l).text).toBe('家里烤箱比标的低 10 度')
    expect(rowTo(it_('link', { sub: '↔ [[数据清单]]' }))).toBe('数据清单')
  })

  it('冲突、归类、重复、词条、周记的第二行是名词短语', () => {
    const c = it_('clash', { commit: null, clash: { topic: '基线用哪套数据', change: '卫星 → 地面站', quotes: [{ path: 'a.md', line: 1, text: 'x' }, { path: 'b.md', line: 4, text: 'y', stale: true }] } })
    expect(rowTitle(c)).toBe('基线用哪套数据')
    expect(row2(c).text).toBe('卫星 → 地面站 · 1 处未更新')
    const f = it_('file', { move: { from: '收件箱/ser 和 estar.md', to: '学习/西班牙语/ser 和 estar 的区别.md' } })
    expect(rowTitle(f)).toBe('ser 和 estar 的区别')
    expect(row2(f).text).toBe('收件箱 → 学习/西班牙语 · 重命名')
    const d = it_('dup', { commit: null, files: ['收件箱/巴塞罗那三日.md', '剪藏/旅行/巴塞罗那三日攻略.md'], sub: '相似度51%' })
    expect(rowTitle(d)).toBe('巴塞罗那三日 ≈ 巴塞罗那三日攻略')
    expect(row2(d).text).toBe('相似度51%')
    expect(row2({ ...d, dup: { same: ['a', 'b'], onlyA: [], onlyB: ['c'] } }).text).toBe('2 句相同')
    expect(rowTitle(it_('entry', { commit: null, entry: { name: '地表温度', count: 2, notes: [] } }))).toBe('「地表温度」')
    expect(row2(it_('entry', { commit: null, entry: { name: '地表温度', count: 2, notes: [] } })).text).toBe('2 篇提及')
    expect(rowTitle(it_('week', { title: '周记 2026-W48' }))).toBe('周记 W48')
  })
})

describe('按钮和状态（demo names）', () => {
  it('各组的叫法', () => {
    expect(actNames(it_('clash', { commit: null }))).toEqual(['忽略', '确认'])
    expect(actNames(it_('dup', { commit: null }))).toEqual([null, '确认'])
    expect(actNames(it_('entry', { commit: null }))).toEqual(['丢掉', '创建词条'])
    expect(actNames(it_('unsure'))).toEqual(['丢掉', '链接'])
    expect(actNames(it_('link'))).toEqual(['丢掉', '收下'])
  })
  it('处理完的那句、能不能撤回', () => {
    expect(doneSay(it_('link', { state: 'taken', taken: 'abc' }))).toBe('已收下')
    expect(doneSay(it_('clash', { commit: null, state: 'dropped' }))).toBe('已忽略')
    expect(doneSay(it_('dup', { commit: null, state: 'taken' }))).toBe('已确认')
    expect(canUndo(it_('link', { state: 'taken' }))).toBe(false)
    expect(canUndo(it_('link', { state: 'taken', taken: 'abc' }))).toBe(true)
    expect(canUndo(it_('dup', { commit: null, state: 'taken' }))).toBe(true)
  })
  it('计数：未处理 ✓ ✕、修改 · 提醒、新链接', () => {
    const items = [it_('link'), it_('unsure', { state: 'taken' }), it_('dup', { commit: null, state: 'dropped' }), it_('clash', { commit: null })]
    expect(counts(items)).toEqual({ left: 2, taken: 1, dropped: 1 })
    expect(kinds(items)).toEqual({ body: 2, remind: 2 })
    expect(newLinks(items)).toBe(2)
  })
})

describe('AI 一句和统计', () => {
  it('say 没有时用 why 的第一句；谁写的只写模型，待定带把握', () => {
    expect(sayOf(it_('link', { why: '两篇都讲「组会」那件事。正文里没有单独讲它的字' }))).toBe('两篇都讲「组会」那件事')
    expect(sayOf(it_('link', { say: '就是这篇', why: '很长' }))).toBe('就是这篇')
    expect(whoOf(it_('link', { by: 'Claude Code · Sonnet · Medium' }))).toBe('Sonnet')
    expect(whoOf(it_('unsure', { by: 'Claude Code · Sonnet', judged: { level: 'unsure', confidence: 0.6, a: { path: '', quote: '' }, b: { path: '', quote: '' } } }))).toBe('Sonnet · 0.6')
    expect(whoOf(it_('dup', { commit: null }))).toBe('本机比对')
  })
  it('归类那条没写 by（以前的报告）：照这晚的账认梦游那一家的模型，认不出不写', () => {
    const stats = (by: string[]) => ({ calls: 9, byModel: by.map((b) => ({ by: b, n: 1 })), ms: 0, excluded: 0, voided: 0, skipped: 0, cut: 0 })
    const judge = { by: 'Claude Code · Haiku' } as DreamReport['judge']
    expect(whoOf(it_('file'), { stats: stats(['Claude Code · Haiku', 'Claude Code · Sonnet']), judge })).toBe('Sonnet')
    expect(whoOf(it_('file'), { stats: stats(['Claude Code · Sonnet']) })).toBe('Sonnet')
    expect(whoOf(it_('file'), { stats: stats(['Claude Code · Opus', 'Claude Code · Sonnet']) })).toBe('')
    expect(whoOf(it_('file'))).toBe('')
    expect(whoOf(it_('file', { by: 'Codex · GPT-6.1' }), { stats: stats(['Claude Code · Sonnet']) })).toBe('GPT-6.1')
  })
  it('旧报告没有 stats：照 judge、wiki 现算', () => {
    const r = { started: 0, finished: 4 * 60_000, items: [], notes: [], judge: { by: 'Claude Code · Sonnet · Medium', asked: 9, skipped: 14, voided: 2 }, wiki: { asked: 3, voided: 1, skipped: 3 } } as unknown as DreamReport
    expect(statsOf(r).map((x) => `${x.n} ${x.what}`)).toEqual(['12 AI 调用 · Sonnet 12', '4 分钟 用时', '14 对 已排除', '3 处 引用校验失败', '3 篇 已跳过'])
  })
  it('待定这晚没列的条数：有才写一行「12 条 待定排到下一晚」，0 或没有不写', () => {
    const base = { started: 0, finished: 60_000, items: [], notes: [] }
    const st = { calls: 1, byModel: [], ms: 60_000, excluded: 0, voided: 0, skipped: 0, cut: 0 }
    const rows = (unsureLeft?: number) => statsOf({ ...base, stats: { ...st, ...(unsureLeft !== undefined ? { unsureLeft } : {}) } } as unknown as DreamReport).map((x) => `${x.n} ${x.what}`)
    expect(rows(12)).toContain('12 条 待定排到下一晚')
    expect(rows(0).some((x) => x.includes('待定排到下一晚'))).toBe(false)
    expect(rows().some((x) => x.includes('待定排到下一晚'))).toBe(false)
  })
})
