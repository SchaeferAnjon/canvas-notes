/**
 * 梦游用的假 AI（CN_AI_FAKE=1 和单元测试）：不碰 Electron，ai.ts 和单元测试都从这里拿。
 * 梦游界面重新设计（task-k0v8u）的样本库 e2e/fixtures/dream205.ts 上照 demo 出：归类两条、冲突两件、两件事的时间线。
 */
import { fakeJudge, isJudgePrompt } from './dream-judge'
import { isWikiPrompt } from '../shared/wiki-judge'
import { fakeWiki } from './wiki-fake'
import { isClashPrompt } from '../shared/clash'
import { isTimelinePrompt } from '../shared/timeline'
import { fakeEntry, fakeEntryLinks, isEntryLinkPrompt, isEntryPrompt } from '../shared/wiki-entry'
import { fakeWeek, isWeekPrompt } from '../shared/dream-week'

/**
 * 测试用的归类和改名（梦游和 /整理收件箱 都问这个）：有课程属性的、内容里写着已有那门课的进那门课（导图改名「第 N 讲 … 导图」），
 * 旅行的进 剪藏/旅行，要写进周记的进 周记，琐事进 生活，别的拿不准
 */
export function fakeFiling(prompt: string) {
  const out: { path: string; folder: string | null; name: string | null; why: string; say?: string }[] = []
  // 去处清单「- 文件夹｜角色｜…」（task-h7oy8：照这个库的分法，别人的库里课程叫 30-Courses）
  const places = [...prompt.matchAll(/^- (.+?)｜(\S+?)｜/gm)].map((m) => ({ folder: m[1]!, role: m[2]! }))
  const top = (role: string) => places.find((p) => p.role === role && !p.folder.includes('/'))?.folder ?? places.find((p) => p.role === role)?.folder
  const courseTop = top('课程') ?? '课程'
  const courses = places.filter((p) => p.role === '课程' && p.folder.startsWith(courseTop + '/') && p.folder.split('/').length === courseTop.split('/').length + 1).map((p) => p.folder.slice(courseTop.length + 1))
  for (const block of prompt.split(/\n\n(?=路径：)/)) {
    const path = /^路径：(.+)$/m.exec(block)?.[1]
    if (!path) continue
    const props = /^属性：(.+)$/m.exec(block)?.[1] ?? ''
    const text = /^内容：([\s\S]*)$/m.exec(block)?.[1] ?? ''
    const course = /课程: ([^；]+)/.exec(props)?.[1]
    const lecture = /第几讲: (\d+)/.exec(props)?.[1]
    // 导入的旧笔记：按原文件夹（学习/xx → 课程/xx，工作/xx → 项目/xx，生活 → 生活），「杂」里的拿不准
    const orig = /原文件夹: ([^；]+)/.exec(props)?.[1]
    if (orig && !/杂/.test(orig)) {
      const last = orig.split('/').pop()!
      const folder = /^学习/.test(orig) ? `${courseTop}/${last}` : /^工作/.test(orig) ? `${top('项目') ?? '项目'}/${last}` : (top('生活') ?? '生活')
      out.push({ path, folder, name: null, why: `旧笔记在「${orig}」中，移到 ${folder}。` })
    } else if (course) {
      const map = /类型: 导图/.test(props)
      out.push({ path, folder: `${courseTop}/${course}`, name: map ? `第${lecture ?? '?'}讲 ${course} 导图` : null, why: `属性里写着课程「${course}」${lecture ? `、第${lecture}讲` : ''}，移到这门课。` })
    } else if (courses.some((c) => text.includes(c))) {
      const c = courses.find((x) => text.includes(x))!
      out.push({ path, folder: `${courseTop}/${c}`, name: null, why: `讲的是「${c}」这门课，移到这门课。` })
    // ui-text-keep-start：测试用假 AI 的回答（样本库，task-k0v8u），不是界面字
    } else if (/酵种|面包/.test(text) && places.some((p) => p.folder.endsWith('/烘焙'))) {
      // 梦游界面重新设计的样本库（e2e/fixtures/dream205.ts）照 demo 出：酵种进 生活/烘焙，ser 和 estar 进 学习/西班牙语、名字补全
      out.push({ path, folder: places.find((p) => p.folder.endsWith('/烘焙'))!.folder, name: null, why: '讲喂酵种，和酸面包配方、法棍失败记录是一类，放进烘焙。', say: '和《酸面包配方》同类' })
    } else if (/\bestar\b/.test(text) && places.some((p) => p.folder.endsWith('/西班牙语'))) {
      out.push({ path, folder: places.find((p) => p.folder.endsWith('/西班牙语'))!.folder, name: 'ser 和 estar 的区别', why: '讲西语两个「是」的区别，放进西班牙语；名字补全成一看就懂的。', say: '西语语法 · 名字补全' })
    // ui-text-keep-end
    } else if (/极光|冰洞|巴黎/.test(text)) out.push({ path, folder: `${top('剪藏') ?? '剪藏'}/旅行`, name: null, why: '都是旅行的事' })
    else if (/周记/.test(text) && top('周记')) out.push({ path, folder: top('周记')!, name: null, why: '要写进周记的' })
    else if (/花市|周末|买菜|房租/.test(text) && top('生活')) out.push({ path, folder: top('生活')!, name: text.replace(/\s+/g, '').slice(0, 6), why: '日常的事，放生活' })
    else out.push({ path, folder: null, name: null, why: '看不出是哪一类' })
  }
  return out
}


/** 梦游各步问 AI 的假回答（单元测试用；ai.ts 里的假 AI 一样分派）：认不出的给 null */
export function fakeDreamAsk(prompt: string): string | null {
  if (isJudgePrompt(prompt)) return fakeJudge(prompt)
  if (isWikiPrompt(prompt)) return fakeWiki(prompt)
  if (isClashPrompt(prompt)) return fakeClash(prompt)
  if (isTimelinePrompt(prompt)) return fakeTimeline(prompt)
  // ui-text-keep-start：认提示词里的命令名
  if (prompt.startsWith('命令：归类和改名')) return '```json\n' + JSON.stringify(fakeFiling(prompt)) + '\n```'
  // ui-text-keep-end
  // 词条页起草、链回、本周小结（task-k0v8u 底层 B）
  if (isEntryPrompt(prompt)) return fakeEntry(prompt)
  if (isEntryLinkPrompt(prompt)) return fakeEntryLinks(prompt)
  if (isWeekPrompt(prompt)) return fakeWeek(prompt)
  return null
}

/**
 * 测试用的「检查冲突」：dream205 样本库上照 demo 出两件（几句都在这一问里才出）：
 * 「基线用哪套数据」卫星 → 地面站，小论文计划第 4 行未更新；「酸面包水量」75% → 72%，酸面包配方第 3 行未更新。别的库一件都不出
 */
// ui-text-keep-start：样本库笔记的原话
const DEMO_CLASH = [
  { topic: '基线用哪套数据', change: '卫星 → 地面站', say: '已改为地面站，小论文计划第 4 行未更新', lines: ['想先用卫星地表温度做全市的图', '再定用卫星还是站点', '先用地面气象站的数据跑基线'], stale: 1 },
// ui-text-keep-end
  { topic: '酸面包水量', change: '75% → 72%', say: '日记已降到 72%，配方仍是 75%', lines: ['水 375 克', '水量降到 72%'], stale: 0 },
]

export function fakeClash(prompt: string): string {
  const lines = [...prompt.matchAll(/^L(\d+)＊?《(.+?)》第 (\d+) 行(?:（[^）]*）)?：(.*)$/gm)].map((m) => ({ l: Number(m[1]), text: m[4]! }))
  const out: unknown[] = []
  for (const d of DEMO_CLASH) {
    const hit = d.lines.map((q) => lines.find((x) => x.text.includes(q)))
    if (hit.some((x) => !x)) continue
    out.push({ topic: d.topic, change: d.change, lines: hit.map((x, i) => ({ l: x!.l, quote: d.lines[i] })), stale: hit[d.stale]!.l, say: d.say })
  }
  return '```json\n' + JSON.stringify(out) + '\n```'
}

/**
 * 测试用的「排时间线」：dream205 样本库上照 demo 的 TOPICS 出（基线用哪套数据 6 处、酸面包水量 3 处、地表温度 4 处，句子在这一问里才列）；
 * 别的库：给的几句全列上，第一句首次、后面未变，压成开头 8 个字
 */
// ui-text-keep-start：样本库笔记的原话
const DEMO_TIMELINE: Record<string, { now: string; nodes: { q: string; step: string; rep?: string; who: string; says: string }[] }> = {
  基线用哪套数据: {
    now: '地面站（11-24 组会）',
    nodes: [
      { q: '数据先看看能拿到什么', step: '首次', who: '周老师', says: '卫星、站点都行' },
      { q: '想先用卫星地表温度做全市的图', step: '更改', rep: '数据先看看能拿到什么', who: '', says: '先用卫星' },
      { q: '再定用卫星还是站点', step: '待定', who: '', says: '读完综述再定' },
      { q: '先用地面气象站的数据跑基线', step: '更改', rep: '想先用卫星地表温度做全市的图', who: '周老师', says: '先用地面站' },
      { q: '站点数据下好了', step: '未变', who: '', says: '站点数据下好' },
      { q: '用站点数据跑基线：按留一站点验证划分', step: '更改', rep: '再定用卫星还是站点', who: '', says: '用站点跑基线' },
    ],
  },
  酸面包水量: {
    now: '72%（11-24 日记）',
    nodes: [
      { q: '水 375 克', step: '首次', who: '', says: '水 375 克' },
      { q: '水太多，面团摊开了', step: '待定', who: '', says: '水太多' },
      { q: '水量降到 72%', step: '更改', rep: '水 375 克', who: '', says: '降到 72%' },
    ],
  },
  地表温度: {
    now: '地表温度 ≠ 气温 → 基线用地面站',
    nodes: [
      { q: '卫星看到的是地表温度，不等于两米高的气温', step: '首次', who: '', says: '地表温度≠气温' },
      { q: '才知道卫星看到的不是气温', step: '未变', who: '', says: '才知道不是气温' },
      { q: '想先用卫星地表温度做全市的图', step: '待定', who: '', says: '先用卫星' },
      { q: '先用地面气象站的数据跑基线', step: '更改', rep: '想先用卫星地表温度做全市的图', who: '周老师', says: '先用地面站' },
    ],
  },
}
// ui-text-keep-end

export function fakeTimeline(prompt: string): string {
  const name = /可能讲到「(.+?)」这件事/.exec(prompt)?.[1] ?? ''
  const lines = [...prompt.matchAll(/^L(\d+)《(.+?)》第 (\d+) 行(?:（[^）]*）)?：(.*)$/gm)].map((m) => ({ l: Number(m[1]), text: m[4]! }))
  const demo = DEMO_TIMELINE[name]
  if (!demo) {
    const nodes = lines.map((x, i) => ({ l: x.l, step: i ? '未变' : '首次', replaces: null, who: '', says: [...x.text].slice(0, 8).join('') }))
    return '```json\n' + JSON.stringify({ now: [...(lines[lines.length - 1]?.text ?? '')].slice(0, 20).join(''), nodes }) + '\n```'
  }
  const at = (q: string) => lines.find((x) => x.text.includes(q))?.l
  const nodes = demo.nodes.filter((n) => at(n.q)).map((n) => ({ l: at(n.q)!, step: n.step, replaces: n.rep ? (at(n.rep) ?? null) : null, who: n.who, says: n.says }))
  return '```json\n' + JSON.stringify({ now: demo.now, nodes }) + '\n```'
}
