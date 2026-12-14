/**
 * 词条页（task-h7oy8 C1「只建议，点了才建」；task-k0v8u 梦游界面重新设计改成「只摘原话」）：
 * 梦游建议「库里几篇提到地表温度、没有讲它的一篇」，AI 照库里提到它的那几句起一页：开头一句导语（[!ai] 块，20 字以内，带模型名），
 * 下面每篇一节（节头是那篇的标题，后面小字是在哪「§4 地表温度和气温」「12:06 · 13:05」），节里是那篇讲它的几句原话，逐字，
 * 每句末尾挂出处号码（按全页出现顺序 1 起），原话软件逐字核对过才写进去（对不上作废）。
 * 问 AI 的话、读回答、拼 md、读回 md、查「已过时」、加一节都在这里（不依赖 Electron 和 Node）；找段、写文件在 main/wiki-entry-main.ts、main/dream-entry.ts。
 *
 * md 的写法（cite-md 的出处号码、<small> 小字、（已过时）、<!-- cn:new 日期 --> 在编辑器里怎么画见 renderer/live-preview.ts）：
 *
 *   ---
 *   类型: 词条
 *   来源: 梦游建议
 *   ---
 *   # 地表温度
 *
 *   > [!ai] 卫星量的地表温度 ≠ 气温 · Claude Code · Sonnet
 *
 *   ## 城市热岛综述 笔记 <small>§4 地表温度和气温</small>
 *
 *   > 卫星看到的是地表温度，不等于两米高的气温。[1](../阅读/城市热岛综述%20笔记.md#L9)
 *
 *   > 想先用卫星地表温度做全市的图，站点数据只拿来校验。[3](../项目/热岛论文/组会%2011.24.md#L5) （已过时）
 *
 *   ## 2026-11-23 <small>日记</small> <!-- cn:new 2026-11-27 -->
 */
import { linkFrom, linkTo, readProps } from '@cn/format'
import type { DreamLine, EntrySection, Timeline } from './api'
import { titleOf } from './layout'
import { shortSay } from './dream-say'
import { plainLine, squash } from './dream-line'

export const ENTRY_SYSTEM = '你替一个人整理笔记库，给库里反复提到的一个东西起一页词条。只摘给你的原话，不编造、不改字。只输出 JSON。'

// ---------- 出处号码、小字、已过时、新（词条页、周记共用的写法） ----------

/** 出处号码：[1](相对这篇的路径#L行)，Markdown 里就是一个指着那一行的链接 */
export const citeMd = (from: string, path: string, line: number, n: number) => `[${n}](${linkFrom(from, path)}#L${line})`
/** 一个链接是不是出处号码：字是 1 到 3 位数、指着库里的一篇（不是网址）；是的话交回号码、路径（还没解码）、#L 那截 */
export function citeNumberOf(link: string): { n: string; path: string; hash: string } | null {
  const m = /^\[(\d{1,3})\]\(<?([^)\s#>]+)(#[^)\s>]*)?>?\)$/.exec(link)
  if (!m || /^[a-z][a-z0-9+.-]*:/i.test(m[2]!)) return null
  return { n: m[1]!, path: m[2]!, hash: m[3] ?? '' }
}

/** 一句原话后面的出处号码（和后面跟着的「（已过时）」、小字、别处链过来时加的块编号） */
const CITE_TAIL = /\[(\d+)\]\(([^)\s]+)#L(\d+)\)((?:\s*（已过时）)?)((?:\s*<small>[^<]*<\/small>)?)((?:\s+\^[A-Za-z0-9-]+)?)\s*$/
/** 写进文件的字（库语言是中文时；英文库照写，编辑器认的就是这几个字） */
export const STALE_MARK = '（已过时）'
const NEW_MARK = /\s*<!--\s*cn:new\s+(\d{4}-\d{2}-\d{2})\s*-->\s*$/
/** 「新」挂几天（节头 <!-- cn:new 加的那天 -->，过了就不画；文件不用改） */
export const NEW_DAYS = 7
export const newMark = (day: string) => ` <!-- cn:new ${day} -->`
export function isFresh(day: string, now = Date.now()): boolean {
  const t = Date.parse(day + 'T00:00:00')
  return Number.isFinite(t) && now - t < NEW_DAYS * 86400_000 && now >= t - 86400_000
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** <small> 里不能有 < >（读回时按它切） */
const small = (s: string) => (s ? ` <small>${s.replace(/[<>]/g, '')}</small>` : '')

/** AI 抄的原话是不是那一句里一字不差的一截（够长，不是一两个字） */
export function quoteOk(sentence: string, text: string): boolean {
  const t = text.trim()
  const han = (t.match(/\p{Script=Han}/gu) ?? []).length
  return !!t && sentence.includes(t) && (han >= 4 || t.length >= 8)
}

// ---------- 起一页：问 AI、读回答 ----------

/** 能引的一句：编号（1 起）、哪篇（第几篇）、第几行（1 起）、在哪一节、那一句（看得见的字） */
export interface EntrySentence {
  s: number
  note: number
  path: string
  line: number
  heading: string
  text: string
}

/** 提到它的一篇：第几篇、标题、它那几句 */
export interface EntryNoteSrc {
  n: number
  path: string
  title: string
  sentences: EntrySentence[]
}

export function entryPrompt(name: string, notes: EntryNoteSrc[]): string {
  return `命令：起草词条页
库里好几篇笔记提到「${name}」，还没有专门讲它的一篇。下面是这几篇里提到它的段落，切成一句一句，每句前面是编号（S1、S2…）。照维基百科词条的样子起一页，但正文只摘原话：

- lead：一句导语，20 字以内，说「${name}」是什么、库里怎么说它；只用下面原话里有的事实。
- sections：每篇一节，n 是第几篇（[1]、[2]…），按讲得多少排先后；quotes 是这一篇里讲它的几句（1 到 4 句），s 写那一句的编号，text 一字不差从那一句里抄（可以只抄一截，不改字、不加字、不改标点）。只顺带提了个名字、没说它是什么的句子不摘。
- skip：和「${name}」这个东西其实无关的篇（同名的另一个东西、只是借这个字），不收。
一句只能摘一次。

只输出一个 JSON 代码块：
\`\`\`json
{"lead": "…", "sections": [{"n": 1, "quotes": [{"s": 3, "text": "…"}]}], "skip": [2]}
\`\`\`

${notes.map((nt) => `[${nt.n}]《${nt.title}》\n${nt.sentences.map((s) => `S${s.s}${s.heading ? `（${s.heading}）` : ''}：${s.text}`).join('\n')}`).join('\n\n')}`
}

export const isEntryPrompt = (prompt: string) => /^命令：起草词条页/.test(prompt)

export interface EntryDraft {
  lead: string
  /** 每篇一节：n 是第几篇，quotes 是核对过的那几句（s 是编号，text 是摘的那一截） */
  sections: { n: number; quotes: { s: number; text: string }[] }[]
  skip: number[]
  /** 对不上原话、作废的几句 */
  voided: number
  /** 导语超过 20 字、截短了 */
  cut: boolean
}

/** 导语：和报告里 AI 的一句同一个截法（shared/dream-say.ts 的 shortSay，20 字以内），「 · 」换成空格（块头用「 · 」隔开模型名） */
export function leadOf(s: string): { lead: string; cut: boolean } {
  const got = shortSay(typeof s === 'string' ? s.replace(/ · /g, ' ') : s)
  return got ? { lead: got.say, cut: got.cut } : { lead: '', cut: false }
}

function jsonBlocks(reply: string, open: string, close: string): unknown[] {
  const blocks = [...reply.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]!).reverse()
  const a = reply.indexOf(open)
  const b = reply.lastIndexOf(close)
  if (a >= 0 && b > a) blocks.push(reply.slice(a, b + 1))
  const out: unknown[] = []
  for (const t of blocks) {
    try {
      out.push(JSON.parse(t.trim()))
    } catch {
      continue
    }
  }
  return out
}

/** 读回答：编号不对的、抄的字在那一句里找不到的作废；同一句只留第一次；一节也没有时 null */
export function parseEntry(reply: string, notes: EntryNoteSrc[]): EntryDraft | null {
  const byS = new Map(notes.flatMap((nt) => nt.sentences.map((s) => [s.s, s] as const)))
  for (const x of jsonBlocks(reply, '{', '}')) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    let voided = 0
    const used = new Set<number>()
    const sections: EntryDraft['sections'] = []
    for (const g of Array.isArray(o.sections) ? o.sections : []) {
      if (!g || typeof g !== 'object') continue
      const r = g as Record<string, unknown>
      const quotes: { s: number; text: string }[] = []
      for (const q of Array.isArray(r.quotes) ? r.quotes : []) {
        const qq = (q ?? {}) as Record<string, unknown>
        const s = typeof qq.s === 'number' ? qq.s : typeof qq.s === 'string' ? Number(qq.s.replace(/^S/i, '')) : NaN
        const sen = byS.get(s)
        const text = String(qq.text ?? '').trim()
        if (!sen || used.has(s) || !quoteOk(sen.text, text)) {
          voided++
          continue
        }
        // 这一句在哪一篇以句子为准（AI 把 n 写错了也不挪到别篇）
        used.add(s)
        quotes.push({ s, text })
      }
      if (!quotes.length) continue
      const n = byS.get(quotes[0]!.s)!.note
      const same = sections.find((x) => x.n === n)
      if (same) same.quotes.push(...quotes)
      else sections.push({ n, quotes })
    }
    if (!sections.length) continue
    const { lead, cut } = leadOf(typeof o.lead === 'string' ? o.lead : '')
    const skip = (Array.isArray(o.skip) ? o.skip : []).filter((n): n is number => typeof n === 'number' && notes.some((nt) => nt.n === n) && !sections.some((x) => x.n === n))
    return { lead, sections: sections.slice(0, 8), skip, voided, cut }
  }
  return null
}

/** 一节在哪：这几句所在的节（去重，「 · 」隔开）；都不在哪一节下面时是文件夹名 */
export function whereOf(path: string, headings: string[]): string {
  const hs = [...new Set(headings.filter(Boolean))]
  if (hs.length) return hs.join(' · ')
  const parts = path.split('/')
  return parts.length > 1 ? parts[parts.length - 2]! : ''
}

/** 起草的结果 → 每篇一节（DreamItem.entry.sections 和写进文件的是同一份） */
export function sectionsOf(draft: EntryDraft, notes: EntryNoteSrc[]): EntrySection[] {
  const byS = new Map(notes.flatMap((nt) => nt.sentences.map((s) => [s.s, s] as const)))
  return draft.sections.map((g) => {
    const ss = g.quotes.map((q) => ({ q, sen: byS.get(q.s)! }))
    return { path: ss[0]!.sen.path, where: whereOf(ss[0]!.sen.path, ss.map((x) => x.sen.heading)), quotes: ss.map(({ q, sen }) => ({ path: sen.path, line: sen.line, text: q.text })) }
  })
}

// ---------- 拼 md、读回 md ----------

export interface EntryPage {
  name: string
  lead: string
  /** 哪家哪个模型（「Claude Code · Sonnet」） */
  by: string
  sections: EntrySection[]
}

/** 一节的头：标题、小字在哪、新（那天） */
const sectionHead = (s: EntrySection, fresh?: string) => `## ${titleOf(s.path)}${small(s.where)}${fresh ? newMark(fresh) : ''}`

/** 一句：原话、出处号码、已过时 */
const quoteLine = (page: string, q: DreamLine & { stale?: boolean }, n: number) => `> ${q.text}${citeMd(page, q.path, q.line, n)}${q.stale ? ' ' + STALE_MARK : ''}`

/** 拼成词条页的 md（page：词条页自己的路径，出处号码按它写相对路径）；fresh 是新的那几节加的那天 */
export function entryMarkdown(page: string, p: EntryPage, fresh: Map<EntrySection, string> = new Map()): string {
  const out = ['---', '类型: 词条', '来源: 梦游建议', '---', `# ${p.name}`, '']
  // 不翻：写进文件的格式
  out.push(`> [!ai] ${p.lead}${p.by ? ` · ${p.by}` : ''}`)
  let n = 0
  for (const s of p.sections) {
    out.push('', sectionHead(s, fresh.get(s)))
    for (const q of s.quotes) out.push('', quoteLine(page, q, ++n))
  }
  return out.join('\n') + '\n'
}

/** 新写法的词条页（读得回一节以上） */
export const isQuoteEntry = (text: string, page: string) => isEntryPage(text) && (parseEntryPage(text, page)?.sections.length ?? 0) > 0

/** 梦游以前建的旧写法（嵌段 ![[B#^块编号]]、[!ai] 块头写「梦游起草的词条」） */
export const isOldEntry = (text: string) => isEntryPage(text) && /^> \[!ai\] 梦游起草的词条/m.test(text)

/** 读回词条页（新写法）：导语、每一节（出处号码指着的那篇、第几行、原话、已过时、新） */
export function parseEntryPage(text: string, page: string, now = Date.now()): (EntryPage & { fresh: number }) | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let name = ''
  let lead = ''
  let by = ''
  let fresh = 0
  const sections: EntrySection[] = []
  let cur: EntrySection | null = null
  for (const l of lines) {
    if (!name && /^# /.test(l)) name = l.slice(2).trim()
    const ai = /^> \[!ai\] (.*)$/.exec(l)
    if (ai && !sections.length) {
      const cut = ai[1]!.indexOf(' · ')
      lead = cut >= 0 ? ai[1]!.slice(0, cut) : ai[1]!
      by = cut >= 0 ? ai[1]!.slice(cut + 3) : ''
      continue
    }
    const h = /^## (.*)$/.exec(l)
    if (h) {
      const nm = NEW_MARK.exec(h[1]!)
      const head = nm ? h[1]!.slice(0, nm.index) : h[1]!
      const w = /\s*<small>([^<]*)<\/small>\s*$/.exec(head)
      cur = { path: '', where: w ? w[1]! : '', quotes: [], ...(nm && isFresh(nm[1]!, now) ? { fresh: true } : {}) }
      if (cur.fresh) fresh++
      sections.push(cur)
      continue
    }
    const q = /^>\s?(.*)$/.exec(l)
    const c = q ? CITE_TAIL.exec(q[1]!) : null
    if (!q || !c || !cur) continue
    const path = linkTo(page, c[2]!)
    cur.path ||= path
    cur.quotes.push({ path, line: Number(c[3]), text: q[1]!.slice(0, c.index).trim(), ...(c[4]!.trim() ? { stale: true } : {}) })
  }
  const got = sections.filter((s) => s.quotes.length)
  return name ? { name, lead, by, sections: got, fresh } : null
}

/**
 * 后来链接上的一句（梦游把它链到这页、你收下了）：页末多一节（这一篇、这一句），节头带「新」（<!-- cn:new 那天 -->，挂 NEW_DAYS 天）。
 * 这一句已经在页里了不加（null）；号码接着页里最后一个
 */
export function addSection(text: string, page: string, s: EntrySection, day = ymd(new Date())): string | null {
  const p = parseEntryPage(text, page)
  if (!p) return null
  const have = new Set(p.sections.flatMap((x) => x.quotes.map((q) => `${q.path}\0${q.text}`)))
  const quotes = s.quotes.filter((q) => !have.has(`${q.path}\0${q.text}`))
  if (!quotes.length) return null
  let n = p.sections.reduce((k, x) => k + x.quotes.length, 0)
  const body = text.replace(/\s*$/, '')
  const add = ['', sectionHead({ ...s, quotes }, day), ...quotes.flatMap((q) => ['', quoteLine(page, q, ++n)])]
  return body + '\n' + add.join('\n') + '\n'
}

/**
 * 每晚查一遍（「已过时」）：每句原话照出处号码去那篇看，那一行逐字还在就不动；挪到别的行了（前面加了几行）改号码后面的行号；
 * 整篇都找不到这句了（改了、删了，那篇没了）标「（已过时）」，只标不删。read 给那篇现在的字（没有了给 undefined）。
 * 返回改后的字和几句过时、几句挪了行；都没有时 text 原样
 */
export function checkEntryPage(text: string, page: string, read: (path: string) => string | undefined): { text: string; stale: number; moved: number } {
  const lines = text.split('\n')
  let stale = 0
  let moved = 0
  const plainCache = new Map<string, string[] | null>()
  const plainOf = (p: string) => {
    if (!plainCache.has(p)) {
      const t = read(p)
      plainCache.set(p, t === undefined ? null : t.replace(/\r\n/g, '\n').split('\n').map(plainLine))
    }
    return plainCache.get(p)!
  }
  let inSection = false
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    if (/^## /.test(l)) inSection = true
    const q = inSection ? /^>\s?(.*)$/.exec(l) : null
    const c = q ? CITE_TAIL.exec(q[1]!) : null
    if (!q || !c || c[4]!.trim()) continue
    const quote = q[1]!.slice(0, c.index).trim()
    const src = plainOf(linkTo(page, c[2]!))
    const at = Number(c[3])
    if (src && src[at - 1]?.includes(quote)) continue
    const k = src ? src.findIndex((x) => x.includes(quote)) : -1
    const head = l.slice(0, l.length - q[1]!.length) + q[1]!.slice(0, c.index)
    if (k >= 0) {
      lines[i] = `${head}[${c[1]}](${c[2]}#L${k + 1})${c[5]}${c[6]}`
      moved++
    } else {
      lines[i] = `${head}[${c[1]}](${c[2]}#L${at}) ${STALE_MARK}${c[5]}${c[6]}`
      stale++
    }
  }
  return { text: stale || moved ? lines.join('\n') : text, stale, moved }
}

/**
 * 时间线里被后面的说法替代了的那几处（有别的一处 replaces 它，task-k0v8u「已过时」的第二种：原文那一行没改，是后来的一句把它的说法改了）。
 * 所有时间线都算（同一句可能排在「基线用哪套数据」里，也可能排在「地表温度」里）
 */
export function replacedLines(ts: readonly Timeline[]): { path: string; line: number; quote: string }[] {
  const out: { path: string; line: number; quote: string }[] = []
  for (const t of ts) {
    const gone = new Set(t.nodes.flatMap((n) => (n.replaces !== undefined ? [n.replaces] : [])))
    for (const n of t.nodes) if (gone.has(n.id)) out.push({ path: n.path, line: n.line, quote: n.quote })
  }
  return out
}

/** 词条页里的一句是不是被替代了的那一处：同一篇，同一行或者字对得上（一个包含另一个，不管标点空白） */
export function isReplaced(q: { path: string; line: number; text: string }, rs: readonly { path: string; line: number; quote: string }[]): boolean {
  const a = squash(q.text)
  return rs.some((r) => {
    if (r.path !== q.path) return false
    if (r.line === q.line) return true
    const b = squash(r.quote)
    return a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))
  })
}

/** 照给的判法给几句标「（已过时）」（已经标了的不动，只标不删）；返回改后的字和新标了几句 */
export function markStale(text: string, page: string, hit: (q: { path: string; line: number; text: string }) => boolean): { text: string; n: number } {
  const lines = text.split('\n')
  let n = 0
  let inSection = false
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    if (/^## /.test(l)) inSection = true
    const q = inSection ? /^>\s?(.*)$/.exec(l) : null
    const c = q ? CITE_TAIL.exec(q[1]!) : null
    if (!q || !c || c[4]!.trim()) continue
    if (!hit({ path: linkTo(page, c[2]!), line: Number(c[3]), text: q[1]!.slice(0, c.index).trim() })) continue
    const head = l.slice(0, l.length - q[1]!.length) + q[1]!.slice(0, c.index)
    lines[i] = `${head}[${c[1]}](${c[2]}#L${c[3]}) ${STALE_MARK}${c[5]}${c[6]}`
    n++
  }
  return { text: n ? lines.join('\n') : text, n }
}

/** 梦游建的词条页（属性「类型: 词条」，entryMarkdown 写的）：梦游把收件箱里以前建的挪进「词条/」 */
export const isEntryPage = (text: string | undefined) => !!text && readProps(text).some((p) => p.key === '类型' && p.value.trim() === '词条')

/** 梦游写的页（词条页、本周小结 by: 梦游）：里面的句子是摘来的原话，不当别的词条的来源、链回时不改 */
export const isDreamPage = (text: string | undefined) => isEntryPage(text) || (!!text && readProps(text).some((p) => p.key === 'by' && p.value.trim() === '梦游'))

/**
 * 测试用的起草：有小节的那几篇（「§4 地表温度和气温」「12:06」）里提到它的句子，名字写在节标题里的那一节再带上紧跟着的下一句；
 * 名字写在节标题里的那篇排最先；一篇都没有小节时摘不是日记的几篇。只在「名字+大学」里提到的（同名的另一个东西）算无关（skip）。
 * 导语：样本库里的「地表温度」照 demo 写，别的写几篇
 */
export function fakeEntry(prompt: string): string {
  const name = /库里好几篇笔记提到「(.+?)」/.exec(prompt)?.[1] ?? ''
  const notes = prompt
    .split(/\n\n(?=\[\d+\]《)/)
    .slice(1)
    .map((b) => {
      const head = /^\[(\d+)\]《(.+?)》/.exec(b)!
      const ss = [...b.matchAll(/^S(\d+)(?:（(.*?)）)?：(.*)$/gm)].map((m) => ({ s: Number(m[1]), heading: m[2] ?? '', text: m[3]! }))
      return { n: Number(head[1]), title: head[2]!, ss }
    })
  const dated = (t: string) => /^\d{4}-\d{2}-\d{2}/.test(t)
  let pick = notes.filter((nt) => nt.ss.some((s) => s.heading))
  if (!pick.length) pick = notes.filter((nt) => !dated(nt.title))
  if (!pick.length) pick = notes
  pick = [...pick].sort((a, b) => Number(b.ss.some((s) => s.heading.includes(name))) - Number(a.ss.some((s) => s.heading.includes(name))) || a.n - b.n)
  const sections = pick.map((nt) => {
    const quotes: { s: number; text: string }[] = []
    nt.ss.forEach((s, i) => {
      const prev = nt.ss[i - 1]
      if (s.text.includes(name) || (prev && prev.text.includes(name) && prev.heading === s.heading && prev.heading.includes(name))) quotes.push({ s: s.s, text: s.text })
    })
    return { n: nt.n, quotes: quotes.slice(0, 4) }
  })
  // 同名的另一个东西（「海德堡大学」）算无关
  const skip = notes.filter((nt) => !pick.includes(nt) && nt.ss.every((s) => !s.text.includes(name) || s.text.includes(name + '大学'))).map((nt) => nt.n)
  const lead = name === '地表温度' ? '卫星量的地表温度 ≠ 气温' : `${name}：${pick.length} 篇原话`
  return '```json\n' + JSON.stringify({ lead, sections: sections.filter((s) => s.quotes.length), skip }) + '\n```'
}

// ---------- 建好以后：提到它的地方链过去（2026-11-23 用户定「自动链」） ----------

/** 要判的一句：哪篇、那一句（链接只留字） */
export interface MentionInfo {
  title: string
  text: string
}

/**
 * 问 AI：这几句里提到的「名字」指的是不是词条页讲的那个东西（同名的另一个东西、只是借这个字的都不算）。
 * 给它词条页的导语和收的那几句当依据；回每句一项：是 / 不是 / 拿不准、链哪几个字、把握
 */
export function entryLinkPrompt(name: string, aliases: string[], about: string, ms: MentionInfo[]): string {
  return `命令：词条页链回
库里刚建了一页词条「${name}」${aliases.length ? `（别名：${aliases.join('、')}）` : ''}。下面是这一页讲的东西（导语和收的原话）：
${about}

下面 ${ms.length} 句是库里别的笔记里提到「${name}」${aliases.length ? '或别名' : ''}的地方。对每一句判断：这里说的是不是这页讲的那个东西，要不要把那几个字链到这页。
- "是"：说的就是它。
- "不是"：同名的另一个东西（比如城市和同名的大学、人名和同名的地名），或者只是借这个字（文件夹名、课程名的一截）。
- "拿不准"：看这一句定不了。
words：这一句里要变成链接的那几个字，一字不差从这一句里抄，就是「${name}」或别名那几个字。confidence：0 到 1。

只输出一个 JSON 代码块，每句一项，按 S1、S2… 的顺序：
\`\`\`json
[{"s": 1, "kind": "是", "words": "${name}", "confidence": 0.9}]
\`\`\`

${ms.map((m, i) => `S${i + 1}《${m.title}》：${m.text}`).join('\n')}`
}

export const isEntryLinkPrompt = (prompt: string) => /^命令：词条页链回/.test(prompt)

export interface EntryLinkAnswer {
  index: number
  kind: '是' | '不是' | '拿不准'
  words: string
  confidence: number
}

/** 读回答：编号不对、档不认识的不要 */
export function parseEntryLinks(reply: string, n: number): EntryLinkAnswer[] {
  for (const x of jsonBlocks(reply, '[', ']')) {
    if (!Array.isArray(x)) continue
    const out: EntryLinkAnswer[] = []
    x.forEach((y, k) => {
      if (!y || typeof y !== 'object') return
      const o = y as Record<string, unknown>
      const index = typeof o.s === 'number' ? o.s - 1 : typeof o.s === 'string' && /^S?\d+$/i.test(o.s) ? Number(o.s.replace(/^S/i, '')) - 1 : k
      const kind = (['是', '不是', '拿不准'] as const).find((v) => v === o.kind)
      if (index < 0 || index >= n || !kind || out.some((z) => z.index === index)) return
      const c = Number(o.confidence)
      out.push({ index, kind, words: String(o.words ?? '').trim(), confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0 })
    })
    return out
  }
  return []
}

/**
 * 测试用：「名字」后面紧跟「大学」的（同名的另一个东西）判拿不准；后面跟「那一章」的（说的是书里那一章，不一定是这个东西本身）拿不准 0.7；
 * 其余判是
 */
export function fakeEntryLinks(prompt: string): string {
  const name = /刚建了一页词条「(.+?)」/.exec(prompt)?.[1] ?? ''
  const out = [...prompt.matchAll(/^S(\d+)《.*?》：(.*)$/gm)].map((m) => {
    const uni = m[2]!.includes(name + '大学')
    const chapter = m[2]!.includes(name + '那一章')
    return { s: Number(m[1]), kind: uni || chapter ? '拿不准' : '是', words: name, confidence: uni ? 0.6 : chapter ? 0.7 : 0.9 }
  })
  return '```json\n' + JSON.stringify(out) + '\n```'
}
