/**
 * 梦游界面重新设计（task-k0v8u）底层：在 demo 那份样本库（e2e/fixtures/dream205.ts）上用假 AI 梦游一次，
 * 查报告里的数据：你的原句（own）、链到的那一句（target）、AI 的一句（say）、重复的逐句比（dup）、冲突、时间线、统计。
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Ask, runDream, undo } from '../src/main/dream'
import { fixLine, replaceInLine } from '../src/main/dream-fix'
import { purposeOf, resultCount } from '../src/main/dream-log'
import { dream205Ask, DREAM205_NOW, DREAM205_SETTINGS, makeDream205 } from './dream205-lib'
import type { DreamReport } from '../src/shared/api'
import { BCN, BCN_CLIP, DAY24, DAY25, MEET20, MEET24, PLAN, RECIPE, REVIEW, SER, STARTER } from '../e2e/fixtures/dream205'
import { rememberChoice } from '../src/main/dream-links'
import { loadTimelines } from '../src/main/dream-timeline-store'

const g = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8' })
import { isClashPrompt, parseClash } from '../src/shared/clash'
import { isTimelinePrompt, parseTimeline } from '../src/shared/timeline'

const fmt = (x: number | undefined) => {
  if (x === undefined) return '?'
  const d = new Date(x)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

describe('dream205 样本库上梦游一次（假 AI）', { timeout: 120_000 }, () => {
  let base: string
  let root: string
  let r: DreamReport
  beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'cn-d205-'))
    root = makeDream205(base)
    r = await runDream({ root, scratch: join(base, 'scratch'), ask: dream205Ask, trigger: 'manual', now: DREAM205_NOW, settings: DREAM205_SETTINGS, by: 'Claude Code · Sonnet', logFile: join(base, 'logs', '2026-11-25.log') })
  })
  afterAll(() => rmSync(base, { recursive: true, force: true }))

  it('检查冲突：两件，几句按写的先后，没跟着改的那句标出来，AI 一句照 demo', () => {
    const c = r.items.filter((i) => i.group === 'clash')
    expect(c.map((i) => i.title)).toEqual(['基线用哪套数据', '酸面包水量'])
    expect(r.items[0]!.group).toBe('clash')
    const c1 = c[0]!
    expect(c1.commit).toBeNull()
    expect(c1.sub).toBe('卫星 → 地面站')
    expect(c1.say).toBe('已改为地面站，小论文计划第 4 行未更新')
    expect(c1.clash!.quotes.map((q) => `${q.path}:${q.line}${q.stale ? ' 未更新' : ''} ${fmt(q.when)}`)).toEqual([`${MEET24}:5 11-24 12:06`, `${PLAN}:4 未更新 11-24 12:30`, `${MEET24}:9 11-24 13:05`])
    expect(c1.files.sort()).toEqual([MEET24, PLAN].sort())
    const c2 = c[1]!
    expect(c2.clash!.change).toBe('75% → 72%')
    expect(c2.clash!.quotes.map((q) => `${q.path}:${q.line}${q.stale ? ' 未更新' : ''}`)).toEqual([`${RECIPE}:3 未更新`, `${DAY24}:3`])
    expect(c2.clash!.quotes[0]!.text).toBe('高筋粉 500 克，水 375 克，盐 10 克，酵种 100 克。')
  })

  it('时间线：冲突两件、词条一件各排一条，存进库里一次提交；冲突那条记下时间线的 id', async () => {
    const list = await loadTimelines(root)
    expect(list.map((t) => t.name)).toEqual(['基线用哪套数据', '酸面包水量', '地表温度'])
    const t1 = list[0]!
    expect(t1.now).toBe('地面站（11-24 组会） · 小论文计划 第 4 行未更新')
    expect(t1.nodes.map((n) => `${n.id} ${fmt(n.when)} ${n.who} ${n.path}:${n.line} ${n.step} ${n.replaces ?? ''} ${n.says}`)).toEqual([
      `1 11-20 15:10 周老师 ${MEET20}:7 raise  卫星、站点都行`,
      `2 11-24 12:06  ${MEET24}:5 change 1 先用卫星`,
      `3 11-24 12:30  ${PLAN}:4 open  读完综述再定`,
      `4 11-24 13:05 周老师 ${MEET24}:9 change 2 先用地面站`,
      `5 11-25 09:40  ${DAY25}:3 keep  站点数据下好`,
      `6 11-25 22:10  ${PLAN}:3 change 3 用站点跑基线`,
    ])
    expect(t1.nodes[2]!.quote).toBe('先读完城市热岛综述再定用卫星还是站点。')
    expect(list[2]!.nodes).toHaveLength(4)
    const c1 = r.items.find((i) => i.group === 'clash')!
    expect(c1.clash!.timeline).toBe(t1.id)
    expect(g(root, 'log', '-1', '--format=%s', '--', '.canvas-notes/梦游/时间线.json').trim()).toBe('梦游：排好时间线（基线用哪套数据、酸面包水量、地表温度）')
    expect(g(root, 'status', '--porcelain').trim()).toBe('')
  })

  it('统计：问 AI 几次（按模型）、用时、已排除、引用校验失败、跳过几篇、截短几条；日志每问一行，不记问的话', () => {
    const st = r.stats!
    expect(st.calls).toBeGreaterThan(5)
    expect(st.byModel).toEqual([{ by: 'Claude Code · Sonnet', n: st.calls }])
    expect(st.ms).toBe(r.finished - r.started)
    expect(st.voided).toBe(0)
    expect(st.cut).toBe(0)
    // 学习/西班牙语 那三篇不在能整理的文件夹里
    expect(st.skipped).toBe(3)
    expect(st.excluded).toBeGreaterThanOrEqual(0)
    const log = readFileSync(join(base, 'logs', '2026-11-25.log'), 'utf8').trim().split('\n')
    expect(log).toHaveLength(st.calls)
    expect(log.every((l) => /^\d\d:\d\d:\d\d\t\S.*\tClaude Code · Sonnet\t\d+\.\d 秒\t\d+ 条$/.test(l))).toBe(true)
    expect(log.some((l) => l.includes('\t检查冲突\t'))).toBe(true)
    expect(log.some((l) => l.includes('\t排时间线\t'))).toBe(true)
    expect(log.join('\n')).not.toContain('下面是')
  })

  it('照 demo 出：双链 3（日记两处、小论文计划第 3 行）、待定 1、归类 2、重复 1；补双链那一路不多提', () => {
    const g = (x: string) => r.items.filter((i) => i.group === x)
    expect(g('link').map((i) => `${i.own?.path}:${i.own?.line}`)).toEqual([`${DAY24}:2`, `${DAY24}:3`, `${PLAN}:3`])
    expect(g('unsure').map((i) => `${i.own?.path}:${i.own?.line}`)).toEqual([`${DAY24}:4`])
    expect(g('file').map((i) => i.move?.from).sort()).toEqual([SER, STARTER].sort())
    expect(g('dup')).toHaveLength(1)
  })

  it('双链：你的原句（改前、改后、变成链接的字）、链到的那一句（哪篇、哪一节、第几行、原话）、AI 的一句', () => {
    const l3 = r.items.find((i) => i.group === 'link' && i.own?.path === PLAN)!
    expect(l3.own).toEqual({ path: PLAN, line: 3, text: '用站点数据跑基线：按留一站点验证划分，结果写进笔记。', after: '用站点数据跑基线：按留一站点验证划分，结果写进笔记。', words: ['留一站点验证'] })
    expect(l3.target).toEqual({ path: REVIEW, heading: '§3.2 留一站点验证', line: 5, quote: '每次留出一个气象站做测试，其余站点训练，看模型能不能推广到没见过的街区。' })
    expect(l3.say).toBe('这一节专讲它')
    const l1 = r.items.find((i) => i.group === 'link' && i.own?.line === 2)!
    expect(l1.say).toBe('就是这篇')
    expect(l1.target).toEqual({ path: PLAN, line: 3, quote: '用站点数据跑基线：按留一站点验证划分，结果写进笔记。' })
    expect(r.items.find((i) => i.group === 'unsure')!.say).toBe('可能只是随口一提')
  })

  it('归类：原句是开头第一行正文，AI 的一句照 demo', () => {
    const f1 = r.items.find((i) => i.move?.from === STARTER)!
    expect(f1.own).toEqual({ path: STARTER, line: 3, text: '冬天室温低，酵种一天喂一次，面粉和水一比一，放在烤箱里开着灯保温。' })
    expect(f1.say).toBe('和《酸面包配方》同类')
    expect(r.items.find((i) => i.move?.from === SER)!.say).toBe('西语语法 · 名字补全')
  })

  it('重复：收件箱那篇在前；一样的两句、攻略多出来的一句（本机逐句比，不问 AI）', () => {
    const d = r.items.find((i) => i.group === 'dup')!
    expect(d.files).toEqual([BCN, BCN_CLIP])
    expect(d.dup).toEqual({ same: ['第一天去圣家堂，要提前在官网订票。', '第二天走哥特区和兰布拉大道。'], onlyA: [], onlyB: ['第三天去奎尔公园。'] })
    expect(d.say).toBe('2 句相同 · 1 句不同')
    expect(d.by).toBe('本机比对')
  })
})

describe('检查冲突：问过的不再问，点了「忽略」的几句以后不再提', { timeout: 120_000 }, () => {
  it('第二晚字没变不问 AI（检查冲突、排时间线都是）；忽略「基线用哪套数据」以后只剩「酸面包水量」；撤回忽略又出来', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-d205c-'))
    try {
      const root = makeDream205(base)
      const ledgerFile = join(base, 'ledger.json')
      let clashAsks = 0
      let timelineAsks = 0
      const ask: Ask = async (s, p) => {
        if (isClashPrompt(p)) clashAsks++
        if (isTimelinePrompt(p)) timelineAsks++
        return dream205Ask(s, p)
      }
      const run = () => runDream({ root, scratch: join(base, 'scratch'), ask, trigger: 'manual', now: DREAM205_NOW, settings: { ...DREAM205_SETTINGS, steps: { ...DREAM205_SETTINGS.steps, file: false, rename: false, week: false } }, ledgerFile })
      const r1 = await run()
      expect(clashAsks).toBeGreaterThan(0)
      expect(timelineAsks).toBe(3)
      const c1 = r1.items.find((i) => i.group === 'clash')!
      await rememberChoice(ledgerFile, { ...c1, state: 'dropped' }, 'drop')
      clashAsks = 0
      timelineAsks = 0
      const r2 = await run()
      expect(clashAsks).toBe(0)
      // 时间线：几句都没改，问的话一样，库里已有：不再问；冲突那条照样记着时间线
      expect(timelineAsks).toBe(0)
      expect(r2.items.find((i) => i.group === 'clash')!.clash!.timeline).toBeTruthy()
      expect(r2.items.filter((i) => i.group === 'clash').map((i) => i.title)).toEqual(['酸面包水量'])
      await rememberChoice(ledgerFile, c1, 'undo')
      const r3 = await run()
      expect(r3.items.filter((i) => i.group === 'clash').map((i) => i.title)).toEqual(['基线用哪套数据', '酸面包水量'])
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('读回答：编号不对、少于两句、没跟着改的那句不在里面的不要；话题截到 10 个字', () => {
    const r = parseClash('```json\n[{"topic":"基线用哪套数据呀呀呀呀呀","change":"卫星 → 地面站","lines":[{"l":1,"quote":"a"},{"l":"L3","quote":"b"},{"l":9}],"stale":3,"say":"x"},{"topic":"t","lines":[{"l":1}],"stale":1},{"topic":"u","lines":[{"l":1},{"l":2}],"stale":3}]\n```', 3)
    expect(r).toEqual([{ topic: '基线用哪套数据呀呀呀', change: '卫星 → 地面站', lines: [{ l: 0, quote: 'a' }, { l: 2, quote: 'b' }], stale: 2, say: 'x' }])
    expect(parseClash('没有', 2)).toBeNull()
  })

  it('读时间线的回答：编号不对、step 不认识的去掉；replaces 不在里面的去掉；回 [] 是没有', () => {
    const r = parseTimeline('```json\n{"now":"地面站（11-24 组会）。","nodes":[{"l":1,"step":"首次","who":"周老师","says":"卫星、站点都行呀呀"},{"l":"L2","step":"更改","replaces":1,"says":"先用卫星"},{"l":3,"step":"别的"},{"l":4,"step":"更改","replaces":9}]}\n```', 4)
    expect(r).toEqual({ now: '地面站（11-24 组会）', nodes: [{ l: 0, step: 'raise', who: '周老师', says: '卫星、站点都行…' }, { l: 1, step: 'change', replaces: 0, who: '', says: '先用卫星' }, { l: 3, step: 'change', who: '', says: '' }] })
    expect(parseTimeline('```json\n[]\n```', 3)).toEqual({ now: '', nodes: [] })
    expect(parseTimeline('不知道', 3)).toBeNull()
  })
})

describe('冲突里编辑没跟着改的那句', { timeout: 120_000 }, () => {
  const FIXED = '先用地面气象站的数据跑基线，站点数据已下好。'
  it('改那一行、一次提交「梦游：更新 小论文计划 第 4 行」，时间线多一个点（第 7 处），撤回后文件和时间线都回去', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-d205f-'))
    try {
      const root = makeDream205(base)
      const r = await runDream({ root, scratch: join(base, 'scratch'), ask: dream205Ask, trigger: 'manual', now: DREAM205_NOW, settings: DREAM205_SETTINGS })
      const c1 = r.items.find((i) => i.group === 'clash' && i.title === '基线用哪套数据')!
      const before = readFileSync(join(root, PLAN), 'utf8')
      const commit = await fixLine(root, r, c1.id, FIXED)
      expect(readFileSync(join(root, PLAN), 'utf8').split('\n')[3]).toBe('- ' + FIXED)
      expect(g(root, 'log', '-1', '--format=%s').trim()).toBe('梦游：更新 小论文计划 第 4 行')
      expect(g(root, 'show', '--name-only', '--format=', commit).trim().split('\n').sort()).toEqual(['.canvas-notes/梦游/时间线.json', PLAN].sort())
      expect(g(root, 'status', '--porcelain').trim()).toBe('')
      expect(c1.state).toBe('taken')
      expect(c1.taken).toBe(commit)
      expect(c1.clash!.fixed).toBe(FIXED)
      const t1 = (await loadTimelines(root)).find((t) => t.id === c1.clash!.timeline)!
      expect(t1.nodes).toHaveLength(7)
      expect(t1.nodes[6]).toMatchObject({ id: 7, path: PLAN, line: 4, quote: FIXED, step: 'change', replaces: 3, fresh: true })
      expect(t1.now).toBe('地面站（11-24 组会）')
      // 撤回：git revert 那次提交，笔记和时间线都回去，这条回到待看
      const back = await undo(root, r, [c1.id], commit)
      expect(back).toBeTruthy()
      expect(readFileSync(join(root, PLAN), 'utf8')).toBe(before)
      expect((await loadTimelines(root)).find((t) => t.id === c1.clash!.timeline)!.nodes).toHaveLength(6)
      expect(c1.state).toBe('pending')
      expect(c1.clash!.fixed).toBeUndefined()
      expect(g(root, 'log', '-1', '--format=%s').trim()).toBe('撤销梦游：更新 小论文计划 第 4 行')
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('行号变了按原句找；原句找不到报错、一个字不写', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-d205f2-'))
    try {
      const root = makeDream205(base)
      const r = await runDream({ root, scratch: join(base, 'scratch'), ask: dream205Ask, trigger: 'manual', now: DREAM205_NOW, settings: DREAM205_SETTINGS })
      const [c1, c2] = r.items.filter((i) => i.group === 'clash')
      // 小论文计划开头加了一行：那句挪到第 5 行
      writeFileSync(join(root, PLAN), readFileSync(join(root, PLAN), 'utf8').replace('# 小论文计划\n', '# 小论文计划\n\n新加的一行。\n'))
      await fixLine(root, r, c1!.id, FIXED)
      expect(readFileSync(join(root, PLAN), 'utf8').split('\n')[5]).toBe('- ' + FIXED)
      expect(g(root, 'log', '-1', '--format=%s').trim()).toBe('梦游：更新 小论文计划 第 6 行')
      // 酸面包配方那句后来自己改过了：报错，文件不动、没有提交
      writeFileSync(join(root, RECIPE), readFileSync(join(root, RECIPE), 'utf8').replace('水 375 克', '水 360 克'))
      const head = g(root, 'rev-parse', 'HEAD').trim()
      const disk = readFileSync(join(root, RECIPE), 'utf8')
      await expect(fixLine(root, r, c2!.id, '高筋粉 500 克，水 360 克，盐 10 克，酵种 100 克。')).rejects.toThrow('找不到那一句了')
      expect(readFileSync(join(root, RECIPE), 'utf8')).toBe(disk)
      expect(c2!.state).toBe('pending')
      // 什么都没提交
      expect(g(root, 'rev-parse', 'HEAD').trim()).toBe(head)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('一行里换那一句：整行没有记号时整行换（列表、任务框、块编号留着）；有链接的只换原句那一截', () => {
    expect(replaceInLine('- [ ] 旧的一句。 ^abc123', '旧的一句。', '新的一句。')).toBe('- [ ] 新的一句。 ^abc123')
    expect(replaceInLine('前面 [[甲]] 旧的一句。', '旧的一句。', '新的一句。')).toBe('前面 [[甲]] 新的一句。')
    expect(replaceInLine('前面 [[甲|乙]]旧的', '乙旧的', '新')).toBeNull()
  })
})

describe('检查冲突：原话对不上整件作废', { timeout: 120_000 }, () => {
  it('AI 抄的原话不在那一行里：这件不列，记进统计「引用校验失败」', async () => {
    const base = mkdtempSync(join(tmpdir(), 'cn-d205v-'))
    try {
      const root = makeDream205(base)
      const ask: Ask = async (s, p) => {
        const out = await dream205Ask(s, p)
        return isClashPrompt(p) ? out.replace('再定用卫星还是站点', '再定用飞机还是火箭') : out
      }
      const r = await runDream({ root, scratch: join(base, 'scratch'), ask, trigger: 'manual', now: DREAM205_NOW, settings: { ...DREAM205_SETTINGS, steps: { ...DREAM205_SETTINGS.steps, file: false, rename: false, week: false } } })
      expect(r.items.filter((i) => i.group === 'clash').map((i) => i.title)).toEqual(['酸面包水量'])
      expect(r.stats!.voided).toBeGreaterThanOrEqual(1)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('日志：用途照提示词开头认，回了几条照 JSON 数', () => {
    expect(purposeOf('命令：检查冲突\n…')).toBe('检查冲突')
    expect(purposeOf('命令：归类和改名\n…')).toBe('归类和改名')
    expect(resultCount('```json\n[{"a":1},{"a":2}]\n```')).toBe(2)
    expect(resultCount('```json\n{"now":"x","nodes":[{"l":1},{"l":2},{"l":3}]}\n```')).toBe(3)
    expect(resultCount('这周在读书。')).toBe(1)
  })
})
