/**
 * 课程笔记一篇怎么写、怎么查（task-29yit；规范见 shared/course-notes-spec.ts，设计页「一集的笔记长什么样」「写作规范和自动核对」）：
 * 给 AI 的提示词、把 AI 写的清单读成一段一段、写完的自动核对（第一层脚本，第二层另一个模型逐段对字幕）、写进库里的样子。
 * 只有字符串进出，不碰 Electron、不碰文件，单元测试 test/course-notes-note.test.ts。
 */
import { type Cue, fmtTime } from '@cn/plugin-api'
import type { CourseItem } from '../shared'
import { CLICHES } from '../spec'

export interface Seg {
  t: number
  title: string
  say: string
  terms: string[]
}
export interface ParsedNote {
  summary: string
  title: string
  segs: Seg[]
}
/** 核对没过的一处：t 是那一段的时间（跳过去），没有段的（整篇的）是 null */
export interface Problem {
  t: number | null
  what: string
}

const sec = (s: string) => s.split(':').reduce((n, x) => n * 60 + Number(x), 0)

/** AI 照规范第 3 节写的清单 → 开头一句、标题、一段一段；读不出来是 null */
export function parseNote(md: string): ParsedNote | null {
  const text = md.replace(/^```\w*\n|\n```\s*$/g, '').trim()
  const summary = /^这一集讲[：:]\s*(.+)$/m.exec(text)?.[1]?.trim() ?? ''
  const title = /^- (?!\[)(.+)$/m.exec(text)?.[1]?.trim() ?? ''
  const segs: Seg[] = []
  let cur: Seg | null = null
  for (const line of text.split('\n')) {
    const head = /^\s{1,4}- \[(\d{1,2}(?::\d{2}){1,2})\]\s*(.+)$/.exec(line)
    if (head) {
      cur = { t: sec(head[1]!), title: head[2]!.trim(), say: '', terms: [] }
      segs.push(cur)
      continue
    }
    if (!cur) continue
    const term = /^\s{4,}- (.+)$/.exec(line)
    if (term) cur.terms.push(term[1]!.trim())
    else if (line.trim() && !cur.say) cur.say = line.trim()
    else if (line.trim() && !cur.terms.length) cur.say += line.trim()
  }
  return segs.length ? { summary, title, segs } : null
}

/** 一段字幕的时间范围里说了什么 */
const spoken = (cues: Cue[], from: number, to: number) =>
  cues
    .filter((c) => c.start >= from - 1 && c.start < to)
    .map((c) => c.text)
    .join(' ')

const LATIN = /[A-Za-z]/
/** 字幕里念式子、写代码的说法：对应的段里要有 $…$ 或 `代码` */
const MATH_SAID = /\b(equals?|times|plus|minus|squared|divided by|sum of)\b|Dense\(|model\.(compile|fit)|np\.\w+|tf\.\w+/i
/** 一句话的长短：公式、代码不算字 */
const plain = (s: string) => s.replace(/\$[^$]*\$/g, 'x').replace(/`[^`]*`/g, 'x')

/**
 * 第一层核对（不问 AI，规范第 4 节前六行）：没漏、顺序和时间点、术语照抄、公式和代码在、没有 AI 腔、格式。
 * glossary：这门课的术语表（这门课已有的笔记里写过的英文术语，加上这一篇自己列的），字幕里出现过的笔记里要有原词
 */
export function checkNote(p: ParsedNote, o: { cues: Cue[]; duration: number; glossary: string[] }): Problem[] {
  const out: Problem[] = []
  const ts = p.segs.map((s) => s.t)
  const end = o.duration || (o.cues.at(-1)?.end ?? 0)
  if (!p.summary) out.push({ t: null, what: '开头没有「这一集讲：」那一句' })
  // 没漏
  if (ts[0]! > 30) out.push({ t: ts[0]!, what: `第一段从 ${fmtTime(ts[0]!)} 开始，开头 30 秒没有分进段里` })
  ts.forEach((t, i) => {
    if (i && t - ts[i - 1]! > 240) out.push({ t: ts[i - 1]!, what: `${fmtTime(ts[i - 1]!)} 到 ${fmtTime(t)} 之间超过 4 分钟没有分段` })
  })
  if (end && end - ts.at(-1)! > 180) out.push({ t: ts.at(-1)!, what: `最后一段之后还有 ${Math.round((end - ts.at(-1)!) / 60)} 分钟没有分进段里` })
  // 顺序和时间点：从小到大、在这一集里、那一秒字幕里有话
  ts.forEach((t, i) => {
    if (i && t <= ts[i - 1]!) out.push({ t, what: `${fmtTime(t)} 这一段的时间没有排在上一段后面` })
    if (end && t > end) out.push({ t, what: `${fmtTime(t)} 超出了这一集的时长` })
    else if (o.cues.length && !o.cues.some((c) => c.start <= t + 5 && c.end >= t - 5)) out.push({ t, what: `${fmtTime(t)} 这一秒字幕里没有话` })
  })
  // 术语照抄：术语表里字幕说过的，笔记里要有原词；只写了中文的术语
  const all = [p.summary, ...p.segs.flatMap((s) => [s.title, s.say, ...s.terms])].join('\n').toLowerCase()
  const said = o.cues.map((c) => c.text).join(' ').toLowerCase()
  const missing = [...new Set(o.glossary.map((g) => g.trim()).filter((g) => g.length > 2 && said.includes(g.toLowerCase()) && !all.includes(g.toLowerCase())))]
  if (missing.length) out.push({ t: null, what: `字幕里说了、笔记里没有原词：${missing.slice(0, 5).join('、')}` })
  const english = LATIN.test(said)
  for (const s of p.segs) {
    const zhOnly = s.terms.filter((x) => english && !LATIN.test(x) && !/\$|`/.test(x))
    if (zhOnly.length) out.push({ t: s.t, what: `${fmtTime(s.t)} 这一段的术语只写了中文：${zhOnly.join('、')}` })
  }
  // 公式和代码在：这一段字幕里念了式子、写了代码，段里要有
  p.segs.forEach((s, i) => {
    const words = spoken(o.cues, s.t, p.segs[i + 1]?.t ?? Infinity)
    if (MATH_SAID.test(words) && !/\$|`/.test([s.say, ...s.terms].join(' '))) out.push({ t: s.t, what: `${fmtTime(s.t)} 这一段老师念了式子或代码，笔记里没有` })
  })
  // 没有 AI 腔
  const body = [p.summary, ...p.segs.flatMap((s) => [s.title, s.say])].join('\n')
  const cliche = [...CLICHES.filter((c) => body.toLowerCase().includes(c.toLowerCase())), ...(/不仅.{0,24}更/.test(body) ? ['不仅……更……'] : [])]
  if (cliche.length) out.push({ t: null, what: `有 AI 腔的说法：${cliche.join('、')}` })
  // 格式：每段有短标题、一句话；一句话不超过 2 句、80 个字；中文和数字之间有空格
  for (const s of p.segs) {
    if (!s.title || !s.say) out.push({ t: s.t, what: `${fmtTime(s.t)} 这一段缺短标题或一句话` })
    const say = plain(s.say)
    if ([...say].length > 80 || (say.match(/[。！？]/g)?.length ?? 0) > 2) out.push({ t: s.t, what: `${fmtTime(s.t)} 这一段的一句话超过 2 句或 80 个字` })
    if (/\p{Script=Han}\d|\d\p{Script=Han}/u.test(plain(`${s.title} ${s.say}`))) out.push({ t: s.t, what: `${fmtTime(s.t)} 这一段中文和数字之间没有空格` })
  }
  return out
}

/** 给 AI 看的字幕：一行一句，前面是 [分:秒] */
export const transcript = (cues: Cue[]) => cues.map((c) => `[${fmtTime(c.start)}] ${c.text}`).join('\n')

// ui-text-keep-start：写给 AI 的话（不翻）
/** 写课程笔记的系统提示；spec 是空串（设置 › 个性化里关了写作规范）时不带规范 */
export const systemPrompt = (spec: string) => `你在给一门视频课的一集写课程笔记。课程笔记是快速查阅和复习用的索引。${spec ? `严格照下面这份《课程笔记写作规范》写。\n\n${spec}` : ''}`

export function videoPrompt(course: string, item: CourseItem, cues: Cue[]): string {
  return `课程：${course}\n这一集：${item.title}（${fmtTime(item.min * 60)}）\n\n字幕（每行前面是这一句开始的时间）：\n${transcript(cues)}`
}

export function rewritePrompt(first: string, problems: Problem[]): string {
  return `上面这一版没有通过核对，照规范改一次，只输出改好的整篇：\n${problems.map((p) => `- ${p.what}`).join('\n')}\n\n上一版：\n${first}`
}

/** 第二层：另一个模型拿字幕逐段对（这句话字幕里有吗、定义说错没有、老师的例子在不在、有没有课上没讲的） */
export function judgePrompt(note: ParsedNote, cues: Cue[]): string {
  const segs = note.segs.map((s, i) => `${i + 1}. [${fmtTime(s.t)}] ${s.title}：${s.say}`).join('\n')
  return `下面是一集课的字幕和照字幕写的笔记。逐段核对笔记里那一句话：字幕里有依据吗、定义有没有说错、有没有加了课上没讲的。\n只输出 JSON 数组，每段一项：{"n": 段号, "ok": true 或 false, "why": "没过时一句原因，附字幕原句"}。\n\n字幕：\n${transcript(cues)}\n\n笔记：\n${segs}`
}
// ui-text-keep-end

/** 第二层的回答 → 没过的那几段 */
export function parseJudge(out: string, note: ParsedNote): Problem[] {
  const m = /\[[\s\S]*\]/.exec(out)
  if (!m) return []
  let arr: { n?: number; ok?: boolean; why?: string }[]
  try {
    arr = JSON.parse(m[0]) as typeof arr
  } catch {
    return []
  }
  return arr
    .filter((x) => x.ok === false && typeof x.n === 'number' && note.segs[x.n - 1])
    .map((x) => {
      const s = note.segs[x.n! - 1]!
      return { t: s.t, what: `${fmtTime(s.t)} 这一段字幕里找不到依据${x.why ? `：${x.why}` : ''}` }
    })
}

/** 这一篇里的英文术语（下一篇核对时进术语表）：术语行里括号前的英文原词 */
export const termsOf = (p: ParsedNote) =>
  p.segs
    .flatMap((s) => s.terms)
    .filter((x) => !/^\$|`/.test(x))
    .map((x) => x.replace(/[（(].*$/, '').trim())
    .filter((x) => LATIN.test(x) && x.length <= 40)

export interface NoteMeta {
  course: string
  courseUrl: string
  week: number
  item: CourseItem
  /** 课程笔记认这一篇是哪一项：「coursera:slug:itemId」 */
  id: string
  duration?: number
  model: string
}

const fm = (m: NoteMeta, review: number) =>
  // ui-text-keep-start：写进文件的格式（不翻）
  [
    '---',
    'type: course-note',
    `course: ${JSON.stringify(m.course)}`,
    `course-item: ${m.id}`,
    `week: ${m.week}`,
    `kind: ${m.item.kind}`,
    `source: ${m.item.url}`,
    ...(m.duration ? [`duration: ${Math.round(m.duration)}`] : []),
    `model: ${JSON.stringify(m.model)}`,
    ...(review ? [`review: ${review}`] : []),
    '---',
  ]
// ui-text-keep-end

/** 待核对那一块：标题下面，「待核对 · 2 处」，点开是哪几处，每处能跳到视频那一秒 */
function reviewBlock(problems: Problem[], at: (t: number) => string): string[] {
  if (!problems.length) return []
  // ui-text-keep-start：写进笔记的提示块（库语言）
  return [`> [!warning]- 待核对 · ${problems.length} 处`, ...problems.map((p) => `> - ${p.t === null ? p.what : `[${fmtTime(p.t)}](${at(p.t)}) ${p.what.replace(/^\d{2}:\d{2}(?::\d{2})? /, '')}`}`), '']
  // ui-text-keep-end
}

/**
 * 一集的笔记（视频）：开头一句这一集讲什么；下面一段一个标题，标题最前面是时间（点了回到视频那一秒）；
 * 每段一张关键画面、一句话、这一段的术语和公式
 */
export function renderVideoNote(m: NoteMeta, p: ParsedNote, o: { at(t: number): string; frame(t: number): string | null; problems: Problem[]; card?: string }): string {
  // card：这一集的视频卡（shared/video.ts 的 videoCardMd，块头记着是哪个视频）：点卡片、点下面每段的时间都在右栏开到那一秒
  const out = [...fm(m, o.problems.length), `# ${m.item.title}`, '', ...(o.card ? [o.card, ''] : []), ...reviewBlock(o.problems, o.at)]
  if (p.summary) out.push(`这一集讲：${p.summary}`, '')
  for (const s of p.segs) {
    out.push(`## [${fmtTime(s.t)}](${o.at(s.t)}) ${s.title}`, '')
    const img = o.frame(s.t)
    if (img) out.push(`![${fmtTime(s.t)}](${img})`, '')
    if (s.say) out.push(s.say, '')
    if (s.terms.length) out.push(...s.terms.map((x) => `- ${x}`), '')
  }
  return out.join('\n').replace(/\n+$/, '\n')
}

/** 阅读、Notebook 的一节（按它自己的小标题分） */
export interface Section {
  title: string
  say: string
  /** 这一节关键的那几行代码（照原样） */
  code?: string
  /** 运行出来的图（库里的附件）；没运行过的代码块标「未运行」 */
  images?: string[]
  ran?: boolean
  terms: string[]
}

/** 阅读、Notebook 那一篇：开头一句，下面按它自己的小节分段，代码照原样放在代码块里，没运行过的标「未运行」，最后留「我的改动」 */
export function renderDocNote(m: NoteMeta, summary: string, secs: Section[], o: { problems: Problem[]; lang?: string }): string {
  const out = [...fm(m, o.problems.length), `# ${m.item.title}`, '', ...reviewBlock(o.problems, () => m.item.url)]
  // ui-text-keep-start：写进笔记的固定字（库语言）
  if (summary) out.push(`${m.item.kind === 'lab' ? '这一个 Notebook 讲' : '这一篇讲'}：${summary}`, '')
  secs.forEach((s, i) => {
    out.push(`## ${m.item.kind === 'lab' ? `第 ${i + 1} 节 · ` : ''}${s.title}`, '')
    if (s.say) out.push(s.say, '')
    if (s.code) {
      out.push(`\`\`\`${o.lang ?? 'python'}`, s.code.replace(/\n+$/, ''), '```', '')
      if (s.ran === false) out.push('*未运行*', '')
    }
    for (const img of s.images ?? []) out.push(`![](${img})`, '')
    if (s.terms.length) out.push(...s.terms.map((x) => `- ${x}`), '')
  })
  if (m.item.kind === 'lab') out.push('## 我的改动', '')
  // ui-text-keep-end
  return out.join('\n').replace(/\n+$/, '\n')
}
