/**
 * 梦游界面重新设计（task-k0v8u）界面 C2 线：生长、时间线用的样本，在 dream205 那份库（demo 的热岛小论文、酸面包、西班牙语、巴塞罗那）上再加：
 * - 11-18、11-21 两晚梦游的提交（各补两条双链，demo 左栏「11-21 周六」「11-18 周三」两行）；
 * - 开着的那份梦游报告（11-26 01:30 跑的，算「11-25」那一晚，demo「当前」）：双链 3 条、待定 1 条都还没收下（图上画虚线）；
 * - .canvas-notes/梦游/时间线.json：demo TOPICS 的 t1 基线用哪套数据（6 处）、t2 酸面包水量（3 处）、t3 地表温度（4 处），行号按库里的真行算。
 * 报告、时间线不跑梦游，直接写（报告进测试实例的 user-data/dream/<库的键>.json，同 fixtures/related.ts）。
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { BAGUETTE, DAY23, DAY24, DAY25, dream205Settings, MEET20, MEET24, PLAN, prepareDream205, RECIPE, REVIEW, VERBS } from './dream205'

/** 梦游的「现在」：11-26 凌晨 1:30（生长图的「今天」也按它） */
export const NOW205 = '2026-11-26T01:30:00+01:00'
const ms = (s: string) => new Date(s).getTime()

/** 那一行是第几行（1 起）：按库里的真文件找含这句的那一行 */
function lineOf(vault: string, path: string, quote: string): number {
  const i = readFileSync(join(vault, path), 'utf8').split('\n').findIndex((l) => l.includes(quote))
  if (i < 0) throw new Error(`样本库里 ${path} 没有「${quote}」`)
  return i + 1
}

type N = { when: string; who?: string; path: string; quote: string; says: string; step: 'raise' | 'change' | 'keep' | 'open'; replaces?: number }

/** demo 的三件事（照 demo TOPICS 的字） */
const THINGS: { id: string; name: string; now: string; nodes: N[] }[] = [
  {
    id: 't1',
    name: '基线用哪套数据',
    now: '地面站（11-24 组会）· 小论文计划 第 4 行未更新',
    nodes: [
      { when: '2026-11-20T15:10:00+01:00', who: '周老师', path: MEET20, quote: '数据先看看能拿到什么，卫星和站点都可以。', says: '卫星、站点都行', step: 'raise' },
      { when: '2026-11-24T12:06:00+01:00', path: MEET24, quote: '想先用卫星地表温度做全市的图，站点数据只拿来校验。', says: '先用卫星', step: 'change', replaces: 1 },
      { when: '2026-11-24T12:30:00+01:00', path: PLAN, quote: '先读完城市热岛综述再定用卫星还是站点。', says: '读完综述再定', step: 'open' },
      { when: '2026-11-24T13:05:00+01:00', who: '周老师', path: MEET24, quote: '卫星地表温度不等于气温，先用地面气象站的数据跑基线。', says: '先用地面站', step: 'change', replaces: 2 },
      { when: '2026-11-25T09:40:00+01:00', path: DAY25, quote: '站点数据下好了，37 个站，缺 3 个站的夏天。', says: '站点数据下好', step: 'keep' },
      { when: '2026-11-25T22:10:00+01:00', path: PLAN, quote: '用站点数据跑基线：按留一站点验证划分，结果写进笔记。', says: '用站点跑基线', step: 'change', replaces: 3 },
    ],
  },
  {
    id: 't2',
    name: '酸面包水量',
    now: '72%（11-24 日记）· 酸面包配方 第 3 行未更新',
    nodes: [
      { when: '2026-11-02T18:00:00+01:00', path: RECIPE, quote: '高筋粉 500 克，水 375 克，盐 10 克，酵种 100 克。', says: '水 375 克', step: 'raise' },
      { when: '2026-11-15T20:30:00+01:00', path: BAGUETTE, quote: '水太多，面团摊开了，下次少放一点。', says: '水太多', step: 'open' },
      { when: '2026-11-24T16:20:00+01:00', path: DAY24, quote: '下午烤了一炉，照着酸面包配方把水量降到 72%。', says: '降到 72%', step: 'change', replaces: 1 },
    ],
  },
  {
    id: 't3',
    name: '地表温度',
    now: '地表温度 ≠ 气温 → 基线用地面站',
    nodes: [
      { when: '2026-11-19T21:00:00+01:00', path: REVIEW, quote: '卫星看到的是地表温度，不等于两米高的气温。', says: '地表温度≠气温', step: 'raise' },
      { when: '2026-11-23T22:40:00+01:00', path: DAY23, quote: '读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。', says: '才知道不是气温', step: 'keep' },
      { when: '2026-11-24T12:06:00+01:00', path: MEET24, quote: '想先用卫星地表温度做全市的图，站点数据只拿来校验。', says: '先用卫星', step: 'open' },
      { when: '2026-11-24T13:05:00+01:00', who: '周老师', path: MEET24, quote: '卫星地表温度不等于气温，先用地面气象站的数据跑基线。', says: '先用地面站', step: 'change', replaces: 3 },
    ],
  },
]

export const TIMELINE_FILE = '.canvas-notes/梦游/时间线.json'

/**
 * 真 AI 梦游那种数据量里的一件事（调度 real2 截图「先用卫星还是站点」）：8 处，小论文计划第 4、5 行是同一刻（11-24 12:30），
 * 最后一处是报告里编辑出来的（fresh），几处的字是原话开头截下来的
 */
const MANY_THING: (typeof THINGS)[number] = {
  id: 'm1',
  name: '先用卫星还是站点',
  now: '先用站点数据跑基线（11-24 组会）',
  nodes: [
    { when: '2026-11-20T15:10:00+01:00', path: MEET20, quote: '数据先看看能拿到什么，卫星和站点都可以。', says: '卫星站点都可以', step: 'raise' },
    { when: '2026-11-24T12:06:00+01:00', path: MEET24, quote: '想先用卫星地表温度做全市的图，站点数据只拿来校验。', says: '想先用卫星地表温度', step: 'change', replaces: 1 },
    { when: '2026-11-24T12:30:00+01:00', path: PLAN, quote: '先读完城市热岛综述再定用卫星还是站点。', says: '读完综述再定', step: 'open' },
    { when: '2026-11-24T12:30:00+01:00', path: PLAN, quote: '等周老师看完数据清单再定先跑哪一套。', says: '等周老师看完再定', step: 'open' },
    { when: '2026-11-24T13:05:00+01:00', who: '周老师', path: MEET24, quote: '卫星地表温度不等于气温，先用地面气象站的数据跑基线。', says: '先用站点跑基线', step: 'change', replaces: 2 },
    { when: '2026-11-25T09:40:00+01:00', path: DAY25, quote: '站点数据下好了，37 个站，缺 3 个站的夏天。', says: '站点数据已下好', step: 'keep' },
    { when: '2026-11-25T22:10:00+01:00', path: PLAN, quote: '用站点数据跑基线：按留一站点验证划分，结果写进笔记。', says: '用站点数据跑基线', step: 'change', replaces: 3 },
    { when: '2026-11-26T09:20:00+01:00', path: PLAN, quote: '等周老师看完数据清单再定先跑哪一套。', says: '等周老师看完数据', step: 'change', replaces: 4 },
  ],
}

/** 时间线文件（{ version: 1, timelines }），行号照库里的真文件；many 时多一件 8 处的 */
export function timelinesOf(vault: string, many = false) {
  return {
    version: 1,
    timelines: [...(many ? [MANY_THING] : []), ...THINGS].map((x, k) => ({
      id: x.id,
      name: x.name,
      now: x.now,
      updated: ms(NOW205) - k * 1000,
      nodes: x.nodes.map((n, i) => ({ id: i + 1, when: ms(n.when), who: n.who ?? '', path: n.path, line: lineOf(vault, n.path, n.quote), quote: n.quote, says: n.says, step: n.step, ...(n.replaces ? { replaces: n.replaces } : {}), ...(x.id === 'm1' && i === 7 ? { fresh: true } : {}) })),
    })),
  }
}

/** 开着的那份报告（11-26 01:30 跑的）：双链 3、待定 1，都还没收下 */
/** 库里几篇（多数据的报告在它们之间连线） */
const MANY = [DAY23, DAY24, DAY25, PLAN, MEET20, MEET24, REVIEW, RECIPE, BAGUETTE, VERBS, '项目/热岛论文/数据清单.md', '项目/热岛论文/站点列表.md', '项目/热岛论文/基线结果.md', '阅读/遥感入门 笔记.md', '阅读/气候学讲义 笔记.md', '阅读/空间交叉验证 笔记.md', '阅读/随机森林 笔记.md', '生活/烘焙/烤箱温度.md', '日记/2026-11-19.md', '日记/2026-11-22.md']

function report(vault: string, many = false) {
  const own = (path: string, quote: string) => ({ path, line: lineOf(vault, path, quote), text: quote })
  const link = (id: string, group: 'link' | 'unsure', from: string, quote: string, to: string, toQuote: string) => ({
    id,
    group,
    title: from.replace(/\.md$/, '').split('/').pop(),
    sub: `↔ [[${to.replace(/\.md$/, '').split('/').pop()}]]`,
    why: '',
    commit: null,
    files: [from],
    state: 'pending',
    own: own(from, quote),
    target: { path: to, quote: toQuote },
  })
  const started = ms(NOW205)
  return {
    branch: 'dream/11-26',
    base: 'main',
    baseCommit: '',
    started,
    finished: started + 240_000,
    trigger: 'idle',
    notes: [],
    closed: true,
    items: [
      link('l1', 'link', DAY24, '上午改了小论文计划，下午烤了一炉。', PLAN, '用站点数据跑基线：按留一站点验证划分，结果写进笔记。'),
      link('l2', 'link', DAY24, '下午烤了一炉，照着酸面包配方把水量降到 72%。', RECIPE, '高筋粉 500 克，水 375 克，盐 10 克，酵种 100 克。'),
      link('l3', 'link', PLAN, '用站点数据跑基线：按留一站点验证划分，结果写进笔记。', REVIEW, '每次留出一个气象站做测试，其余站点训练，看模型能不能推广到没见过的街区。'),
      link('u1', 'unsure', DAY24, '晚上复习了动词变位。', VERBS, 'hablar：hablo、hablas、habla。'),
      // 多数据（真 AI 那种量，调度 real2 的报告：一晚四十多条）：在库里 20 篇之间再连 40 条，没收下；第一行当原句
      ...(many
        ? Array.from({ length: 40 }, (_, k) => {
            const a = MANY[k % MANY.length]!
            const b = MANY[(k * 7 + 3) % MANY.length]!
            const first = (p: string) => readFileSync(join(vault, p), 'utf8').split('\n').find((l) => l.trim() && !l.startsWith('#') && !l.startsWith('---'))!.trim()
            return a === b ? null : link(`m${k}`, k % 9 === 4 ? 'unsure' : 'link', a, first(a), b, first(b))
          }).filter((x) => x !== null)
        : []),
    ],
  }
}

/**
 * launch 的 prepare：dream205 的库和设置（appearance 给并排截图用：界面风格 A、浅色薄荷 / 深色松林），加两晚梦游；
 * written（默认是）：再写上开着的报告和时间线文件（不跑梦游）；false 时只有库，测试自己真梦游一次（假 AI）
 */
export function prepareGrowth205(appearance?: Record<string, unknown>, written = true, many = false) {
  return (vault: string) => {
    dream205Settings(vault, appearance ? { appearance } : {})
    // 前两晚梦游补的双链（「梦游：」开头的提交，按时间插在样本库的历史里，后面的历史照常；写在正文末尾，不是「相关：」那种整理行）
    prepareDream205(vault, [
      ['2026-11-18 23:30', '梦游：补双链 2 处', { [BAGUETTE]: (t) => t + '\n另见 [[酸面包配方]]。\n', '阅读/随机森林 笔记.md': (t) => t + '\n另见 [[遥感入门 笔记]]。\n' }],
      ['2026-11-21 23:30', '梦游：补双链 2 处', { '学习/西班牙语/西语听力.md': (t) => t + '\n另见 [[动词变位]]。\n', '日记/2026-11-20.md': (t) => t + '\n另见 [[数据清单]]。\n' }],
    ])
    if (!written) return
    mkdirSync(dirname(join(vault, TIMELINE_FILE)), { recursive: true })
    writeFileSync(join(vault, TIMELINE_FILE), JSON.stringify(timelinesOf(vault, many), null, 2) + '\n')
    const ud = join(dirname(vault), 'user-data', 'dream')
    mkdirSync(ud, { recursive: true })
    const r = JSON.stringify(report(vault, many))
    // 软件认库用的路径可能是 /var/… 也可能是 /private/var/…：两个键都写
    for (const p of new Set([vault, realpathSync(vault)])) writeFileSync(join(ud, createHash('sha1').update(p).digest('hex').slice(0, 16) + '.json'), r)
  }
}
