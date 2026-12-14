/**
 * 梦游报告「糊」（task-k0v8u，真 AI 在 dream205 样本库上跑一晚出了 46 条，demo 是 11 条）：
 * ① 给补双链判断看的正文把「带链接的短句」当成链接列表整行去掉，日记、短笔记只剩标题，AI 只好答「A 没有内容，定不了」，拿不准一律进待定；
 * ② 冲突把同一篇里后面已经接着改了的那句（会议记录的先后）当成没跟着改；
 * ③ 时间线、AI 一句截字截在半个词。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Ask, runDream } from '../src/main/dream'
import { fakeDreamAsk } from '../src/main/dream-fake'
import { isJudgePrompt, judgeText, needsRejudge, verdictOf } from '../src/main/dream-judge'
import { isClashPrompt } from '../src/shared/clash'
import { cutAt, shortSay } from '../src/shared/dream-say'
import { parseTimeline } from '../src/shared/timeline'
import { DREAM205_NOW, DREAM205_SETTINGS, makeDream205 } from './dream205-lib'

describe('给补双链判断看的正文', () => {
  it('带链接的短句是正文，留着（链接换成名字）；只有链接的行、「相关：」行、「见 [[x]]」去掉', () => {
    expect(judgeText('# 2026-11-14\n\n照 [[酸面包配方]] 烤了第一炉，底有点糊。\n')).toBe('# 2026-11-14\n\n照 酸面包配方 烤了第一炉，底有点糊。')
    expect(judgeText('# 2026-11-21\n\n复习 [[动词变位]] 和 [[第 3 课生词]]。\n')).toContain('复习 动词变位 和 第 3 课生词。')
    expect(judgeText('# 甲\n\n正文一句话写在这里。\n\n相关：[[乙]]、[[丙]]\n- [[丁]]\n[[戊]] · [[己]]\n见 [[庚]]。\n')).toBe('# 甲\n\n正文一句话写在这里。')
  })

  it('AI 说看不出内容、原文太短定不了的「拿不准」不进待定（算判过没提）；有内容的拿不准照旧进待定', () => {
    const a = '# 2026-11-14\n\n照 [[酸面包配方]] 烤了第一炉，底有点糊。\n'
    const b = '# 酸面包配方\n\n高筋粉 500 克，水 375 克，盐 10 克，酵种 100 克。\n'
    const j = (why: string) => ({ a: 'a.md', b: 'b.md', level: 'unsure' as const, confidence: 0.5, why, quoteA: '', quoteB: '' })
    expect(verdictOf(j('A 没有内容，定不了'), a, b)).toBe('skip')
    expect(verdictOf(j('正文为空，没法判断'), a, b)).toBe('skip')
    expect(verdictOf(j('原文太短，定不了'), a, b)).toBe('skip')
    // B 真的只有标题：AI 说什么都不进待定
    expect(verdictOf(j('可能是同一件事'), a, '# 空的\n')).toBe('skip')
    expect(verdictOf(j('可能是同一件事，也可能只是顺带提到'), a, b)).toBe('unsure')
  })

  it('以前判过的一对：两篇里有带链接的短句（以前给 AI 看的少了这几行）、又是这一版之前判的，要重判；别的照旧用以前的结果', () => {
    const short = '# 2026-11-14\n\n照 [[酸面包配方]] 烤了第一炉，底有点糊。\n'
    const long = '# 酸面包配方\n\n高筋粉 500 克，水 375 克，盐 10 克，酵种 100 克。\n'
    const old = { a: 'a', b: 'b', level: 'unrelated' as const, confidence: 0.9, why: 'x', quoteA: '', quoteB: '', at: 1 }
    expect(needsRejudge(old, short, long)).toBe(true)
    expect(needsRejudge(old, long, long)).toBe(false)
    expect(needsRejudge({ ...old, jt: 2 }, short, long)).toBe(false)
  })
})

describe('dream205 上真 AI 那一晚的几种噪声（假 AI 照真 AI 的回答演）', { timeout: 180_000 }, () => {
  it('日记给 AI 看的正文有那句话；AI 一律答「A 没有内容，定不了」时补双链一条待定都不出、都算判过没提', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-noise-'))
    try {
      const root = makeDream205(base)
      const prompts: string[] = []
      const ask: Ask = async (s, p) => {
        if (isJudgePrompt(p)) {
          prompts.push(p)
          const n = (p.match(/^=== B\d+ ===$/gm) ?? []).length
          return '```json\n' + JSON.stringify(Array.from({ length: n }, (_x, i) => ({ b: i + 1, kind: '拿不准', reason: 'A 没有内容，定不了', quote_a: '', quote_b: '', confidence: 0.5, say: 'A 没有内容，定不了' }))) + '\n```'
        }
        return fakeDreamAsk(p) ?? '这周在读城市热岛综述。'
      }
      const r = await runDream({ root, scratch: join(base, 's'), ask, trigger: 'manual', now: DREAM205_NOW, settings: DREAM205_SETTINGS })
      // 2026-11-19（真 AI 说「A 没有内容」的那篇）当 A 或当候选 B 时，给 AI 看的正文都有那句话（以前只剩标题）
      const day19 = prompts.map((p) => /标题：2026-11-19\n正文：\n([^=]*)/.exec(p)?.[1]).filter(Boolean)
      expect(day19.length).toBeGreaterThan(0)
      for (const t of day19) expect(t).toContain('读完 城市热岛综述 笔记 前三章，翻了 气候学讲义 笔记。')
      expect(r.items.filter((i) => i.group === 'unsure' && /没有内容|定不了/.test(i.say ?? ''))).toEqual([])
      expect(r.stats!.excluded).toBeGreaterThan(0)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('冲突：没跟着改的那句和改后的那句在同一篇、在它前面（会议记录的先后），不成冲突；同一句没跟着改只出一件', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-noise2-'))
    try {
      const root = makeDream205(base)
      const ask: Ask = async (s, p) => {
        if (!isClashPrompt(p)) return fakeDreamAsk(p) ?? '这周在读城市热岛综述。'
        const at = (q: string) => [...p.matchAll(/^L(\d+)＊?《.+?》第 \d+ 行(?:（[^）]*）)?：(.*)$/gm)].find((m) => m[2]!.includes(q))?.[1]
        const l5 = at('想先用卫星地表温度做全市的图')
        const l9 = at('先用地面气象站的数据跑基线')
        const p4 = at('再定用卫星还是站点')
        if (!l5 || !l9 || !p4) return '```json\n[]\n```'
        return '```json\n' + JSON.stringify([
          { topic: '先用卫星还是站点', change: '卫星 → 站点', lines: [{ l: Number(l5) }, { l: Number(p4) }, { l: Number(l9) }], stale: Number(p4), say: '已定用站点数据，第 4 行仍写待定' },
          { topic: '基线用哪类数据', change: '卫星 → 站点', lines: [{ l: Number(l5) }, { l: Number(l9) }], stale: Number(l5), say: '第 5 行仍写先用卫星' },
          { topic: '基线数据', change: '卫星 → 站点', lines: [{ l: Number(p4) }, { l: Number(l9) }], stale: Number(p4), say: '重复的一件' },
        ]) + '\n```'
      }
      const r = await runDream({ root, scratch: join(base, 's'), ask, trigger: 'manual', now: DREAM205_NOW, settings: { ...DREAM205_SETTINGS, steps: { ...DREAM205_SETTINGS.steps, file: false, rename: false, week: false } } })
      expect(r.items.filter((i) => i.group === 'clash').map((i) => i.title)).toEqual(['先用卫星还是站点'])
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})

describe('截字截在标点或词边界', () => {
  it('8 个字的时间线短语：先在标点处截，没有标点按词截，不截半个词', () => {
    expect(cutAt('站点跑基线，留一验证', 8)).toBe('站点跑基线…')
    expect(cutAt('先读完城市热岛综述再定', 8)).toBe('先读完城市热岛…')
    expect(cutAt('先用地面站', 8)).toBe('先用地面站')
    expect(parseTimeline('```json\n{"now":"x","nodes":[{"l":1,"step":"首次","says":"站点跑基线，留一验证"},{"l":2,"step":"未变","says":"先读完城市热岛综述再定"}]}\n```', 2)!.nodes.map((n) => n.says)).toEqual(['站点跑基线…', '先读完城市热岛…'])
  })
  it('「当前：」长了换行不截，多给几个字；再长停在标点、括号成对', () => {
    const t = (now: string) => parseTimeline('```json\n{"now":' + JSON.stringify(now) + ',"nodes":[]}\n```', 1)!.now
    expect(t('地面站（11-24 组会）')).toBe('地面站（11-24 组会）')
    expect(t('先用站点数据跑基线（周老师，11-24 组会）')).toBe('先用站点数据跑基线（周老师，11-24 组会）')
    expect(t('先用站点数据跑基线（周老师，11-24 组会上说的，后来又在邮件里确认过一次）')).toBe('先用站点数据跑基线…')
  })
  it('没截的不加「…」；截了的连「…」一起不超过上限', () => {
    expect(cutAt('先用地面站', 8)).toBe('先用地面站')
    expect([...cutAt('一二三四五六七八九十', 8)].length).toBeLessThanOrEqual(8)
    expect(cutAt('一二三四五六七八九十', 8).endsWith('…')).toBe(true)
  })
  it('20 字的 AI 一句也一样', () => {
    expect(shortSay('已改用站点数据跑基线，组会第 5 行还写着先用卫星做全市的图')).toEqual({ say: '已改用站点数据跑基线…', cut: true })
  })
})
