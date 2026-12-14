/**
 * 起一页词条（task-h7oy8 C1；task-k0v8u 改成只摘原话）：在全库找提到它的段、切成一句一句交给 AI，AI 挑每篇讲它的几句、写一句导语，
 * 软件逐字核对（shared/wiki-entry.ts），拼成词条页。词条页放进库最外层的「词条/」（库里已经有词条 / MOC / Wiki 一类的文件夹就用它，
 * .canvas-notes/梦游.md 里定过的先）。原文一个字都不改（以前嵌段要在原文行尾加块编号，现在不用了）。
 * 两条路用它：梦游（main/dream-entry.ts：报告里先给预览，收下才建）和右栏「相关」顶上的「建词条页…」（related-main.ts：点了就建，提到它的字顺手链过来）。
 * 纯计算，不碰 Electron、不写文件。
 */
import { frontLines, outline } from '@cn/format'
import type { EntrySection } from '../shared/api'
import { LINK_ASK, LINK_PASS } from '../shared/dream-judge'
import { entryHome, roleByName, type RoleRow, topFoldersOf } from '../shared/vault-roles'
import { titleOf } from '../shared/layout'
import { entryLinkPrompt, entryMarkdown, type EntryNoteSrc, entryPrompt, ENTRY_SYSTEM, isDreamPage, parseEntry, parseEntryLinks, sectionsOf } from '../shared/wiki-entry'
import { sentencesOf } from '../shared/dream-line'
import { busyRanges } from './related'
import { clausePlain, DATED, headingOfPassage, passagePlain } from './wiki-find'

/** 一页最多收几段（问 AI 的话不太长） */
const MAX_SOURCES = 14

export interface EntryDraftPlan {
  /** 词条页放哪 */
  path: string
  text: string
  lead: string
  sections: EntrySection[]
  /** AI 判成无关的那几篇（链回时不问） */
  skip: string[]
  /** 对不上原话、作废的几句；导语超长截短了 */
  voided: number
  cut: boolean
}

export interface EntryPlan extends EntryDraftPlan {
  /** 提到它的字链过来的那几篇：改前、改后 */
  edits: { path: string; before: string; after: string }[]
  /** 链过来的那几处（哪篇、哪几个字、那一句） */
  linked: EntryMention[]
  /** AI 拿不准的那几处：不改，列给你定 */
  unsure: EntryMention[]
}

export interface EntryMention {
  path: string
  words: string
  quote: string
}

/** 一次最多问几句 */
const MAX_MENTIONS = 40

/**
 * 词条页放哪：给了这个库的分法（.canvas-notes/梦游.md 加推断，dream-roles.ts rolesAt）就照它的词条角色；
 * 没给就看最外层文件夹的名字（词条、MOC、Wiki……）；都没有是「词条」（第一次建时建）
 */
export function entryFolder(paths: readonly string[], roles?: { rows: readonly RoleRow[]; guessed?: readonly string[] }): string {
  return entryHome(roles ?? { rows: topFoldersOf(paths).flatMap((f) => (roleByName(f) === 'wiki' ? [{ folder: f, role: 'wiki' as const, why: '', sure: 'high' as const }] : [])) })
}

/**
 * 提到 name 的几篇：prefer 里的那几篇先（梦游记下的），每篇最多两段，讲得多的（名字出现次数多、段长）先，一共最多 MAX_SOURCES 段；
 * 每段切成一句一句（看得见的字，带行号、在哪一节），按篇编号。skip 里的（词条页自己）不算
 */
export function entrySources(texts: ReadonlyMap<string, string>, name: string, prefer: string[] = [], skip: readonly string[] = []): EntryNoteSrc[] {
  const low = name.toLowerCase()
  const found: { path: string; line: number; end: number; heading: string; score: number }[] = []
  for (const [p, t] of texts) {
    // 梦游写的页（别的词条页、本周小结）里是摘来的原话，不当来源
    if (!p.toLowerCase().endsWith('.md') || skip.includes(p) || !t.toLowerCase().includes(low) || isDreamPage(t)) continue
    const o = outline(t)
    let n = 0
    for (const ps of o.passages) {
      if (n >= 2 || ps.kind === 'table') continue
      const plain = passagePlain(ps.text).replace(/\s+/g, ' ').trim()
      const hits = plain.toLowerCase().split(low).length - 1
      if (!hits) continue
      n++
      found.push({ path: p, line: ps.line, end: ps.end, heading: headingOfPassage(o, ps), score: hits * 2 + Math.min(plain.length, 400) / 100 + (prefer.includes(p) ? 5 : 0) + (DATED.test(titleOf(p)) ? 0 : 1) })
    }
  }
  const notes: EntryNoteSrc[] = []
  let s = 0
  for (const f of found.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, MAX_SOURCES)) {
    let nt = notes.find((x) => x.path === f.path)
    if (!nt) notes.push((nt = { n: notes.length + 1, path: f.path, title: titleOf(f.path), sentences: [] }))
    const lines = texts.get(f.path)!.replace(/\r\n/g, '\n').split('\n')
    for (let i = f.line; i <= f.end; i++)
      for (const text of sentencesOf(lines[i] ?? '')) nt.sentences.push({ s: ++s, note: nt.n, path: f.path, line: i + 1, heading: f.heading, text: text.length > 240 ? text.slice(0, 240) : text })
  }
  // 同一篇两段按行号排
  for (const nt of notes) nt.sentences.sort((a, b) => a.line - b.line || a.s - b.s)
  return notes
}

/**
 * 起草一页（只起草，不链回）：找提到它的几句、问 AI、核对、拼 md。page 给了是给已有的那一页换新写法（旧词条迁过去）：
 * 路径照旧、它自己不当来源。起草不成（AI 没给出能读的）报错
 */
export async function draftEntry(o: {
  texts: ReadonlyMap<string, string>
  name: string
  prefer?: string[]
  ask(system: string, prompt: string): Promise<string>
  by: string
  roles?: { rows: readonly RoleRow[]; guessed?: readonly string[] }
  page?: string
}): Promise<EntryDraftPlan> {
  const name = o.name.trim()
  if (!name) throw new Error('词条名不对')
  const all = [...o.texts.keys()]
  if (!o.page && all.some((p) => titleOf(p).toLowerCase() === name.toLowerCase())) throw new Error(`库里已经有一篇叫「${name}」了`)
  const notes = entrySources(o.texts, name, o.prefer, o.page ? [o.page] : [])
  if (notes.reduce((k, n) => k + n.sentences.length, 0) < 2) throw new Error(`库里提到「${name}」的句子不到两句，先不建`)
  const draft = parseEntry(await o.ask(ENTRY_SYSTEM, entryPrompt(name, notes)), notes)
  if (!draft) throw new Error('AI 没给出能读的草稿，再点一次试试')
  let path = o.page
  if (!path) {
    const folder = entryFolder(all, o.roles)
    path = `${folder}/${name.replace(/[\\/:*?"<>|]/g, ' ').trim()}.md`
    for (let n = 2; o.texts.has(path); n++) path = `${folder}/${name} ${n}.md`
  }
  const sections = sectionsOf(draft, notes)
  const text = entryMarkdown(path, { name, lead: draft.lead, by: o.by, sections })
  return { path, text, lead: draft.lead, sections, skip: draft.skip.map((n) => notes.find((x) => x.n === n)!.path), voided: draft.voided, cut: draft.cut }
}

/**
 * 建好以后提到它的地方（照 A1：原句里那几个字变成 [[词条|字]]，每篇第一处）：先找，再交给 AI 消歧。
 * except：不问的那几篇（页里已经摘了它的、AI 判成无关的）。交回每处判成什么
 */
export async function judgeMentions(o: {
  texts: ReadonlyMap<string, string>
  name: string
  page: string
  lead: string
  sections: EntrySection[]
  except?: ReadonlySet<string>
  ask(system: string, prompt: string): Promise<string>
}): Promise<{ m: ReturnType<typeof mentionsOf>[number]; kind: '是' | '拿不准'; confidence: number }[]> {
  const found = mentionsOf(o.texts, o.name, o.page)
    .filter((m) => !o.except?.has(m.path))
    .slice(0, MAX_MENTIONS)
  if (!found.length) return []
  const about = [o.lead, ...o.sections.flatMap((s) => s.quotes.map((q) => `《${titleOf(s.path)}》${q.text}`))].join('\n')
  const ans = parseEntryLinks(await o.ask(ENTRY_SYSTEM, entryLinkPrompt(o.name, [], about, found.map((m) => ({ title: titleOf(m.path), text: m.quote })))), found.length)
  const out: { m: (typeof found)[number]; kind: '是' | '拿不准'; confidence: number }[] = []
  for (const a of ans) {
    const m = found[a.index]!
    // 那几个字要真是这个名字（AI 摘错了作废）
    if (a.kind === '不是' || a.confidence < LINK_ASK || a.words.toLowerCase() !== o.name.toLowerCase()) continue
    out.push({ m, kind: a.kind, confidence: a.confidence })
  }
  return out
}

/** 一行里 start..end 那几个字换成指着词条页的链接（[[地表温度]] 或 [[地表温度|字]]）；那几个字对不上时 null */
export function linkWords(line: string, start: number, end: number, name: string, target: string): string | null {
  const w = line.slice(start, end)
  if (w.toLowerCase() !== name.toLowerCase()) return null
  return line.slice(0, start) + (w === target ? `[[${target}]]` : `[[${target}|${w}]]`) + line.slice(end)
}

/** 去掉指着词条页的链接（[[t]]、[[t|字]] 只留字）：核对「只多了链接」用 */
export const unlinkEntry = (t: string, target: string) =>
  t
    .split(`[[${target}]]`)
    .join(target)
    .replace(new RegExp(`\\[\\[${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\|([^\\]\\n]*)\\]\\]`, 'g'), '$1')

/**
 * 右栏「相关」顶上点「建词条页…」：起草，提到它的地方过线的顺手链过来（拿不准的列给你定）。
 * 返回每个文件改前改后的字，相关栏写盘、一次提交、撤销（一字节不差）都用它
 */
export async function planEntry(o: {
  texts: ReadonlyMap<string, string>
  name: string
  prefer?: string[]
  ask(system: string, prompt: string): Promise<string>
  by: string
  /** 自动链过去的把握线（梦游判断那一路的：Sonnet 0.8、Haiku 0.85） */
  pass?: number
  /** 这个库的分法（词条页放哪）；不给按文件夹名字认 */
  roles?: { rows: readonly RoleRow[]; guessed?: readonly string[] }
}): Promise<EntryPlan> {
  const d = await draftEntry(o)
  const name = o.name.trim()
  const target = titleOf(d.path)
  const now = new Map<string, string>()
  const linked: EntryMention[] = []
  const unsure: EntryMention[] = []
  const pass = o.pass ?? LINK_PASS
  // 你点了才建：提到它的每一处都问（梦游那一路才不问判成无关的，dream-entry.ts）
  for (const j of await judgeMentions({ texts: o.texts, name, page: d.path, lead: d.lead, sections: d.sections, ask: o.ask })) {
    const { m } = j
    if (j.kind === '是' && j.confidence >= pass) {
      const lines = (now.get(m.path) ?? o.texts.get(m.path)!).split('\n')
      const next = linkWords(lines[m.line]!, m.start, m.end, name, target)
      if (next === null) continue
      lines[m.line] = next
      now.set(m.path, lines.join('\n'))
      linked.push({ path: m.path, words: m.words, quote: m.quote })
    } else unsure.push({ path: m.path, words: m.words, quote: m.quote })
  }
  const edits: EntryPlan['edits'] = []
  for (const [p, after] of now) {
    const before = o.texts.get(p)!
    if (after === before) continue
    // 核对：去掉链过来的那几处，和原来一字不差
    if (unlinkEntry(after, target) !== before) throw new Error(`「${titleOf(p)}」改的时候别的字也变了，没建`)
    edits.push({ path: p, before, after })
  }
  return { ...d, edits, linked, unsure }
}

/** 一篇里第一处提到 name 的地方（不在属性、代码、标题、已有的链接、#标签里），每篇一处；那一句（到句号）当 AI 看的那句 */
export function mentionsOf(texts: ReadonlyMap<string, string>, name: string, self: string): (EntryMention & { line: number; start: number; end: number })[] {
  const low = name.toLowerCase()
  const han = /\p{Script=Han}/u.test(name)
  const out: (EntryMention & { line: number; start: number; end: number })[] = []
  for (const [p, t] of texts) {
    // 梦游写的页（别的词条页、本周小结）里是摘来的原话，不改
    if (p === self || !p.toLowerCase().endsWith('.md') || !t.toLowerCase().includes(low) || isDreamPage(t)) continue
    const lines = t.split('\n')
    let fence = false
    for (let i = frontLines(t); i < lines.length; i++) {
      const l = lines[i]!
      if (/^\s*(```|~~~)/.test(l)) fence = !fence
      if (fence || /^#{1,6}\s/.test(l) || /^\s*\|/.test(l) || !l.toLowerCase().includes(low)) continue
      const busy = busyRanges(l)
      for (const m of l.matchAll(/(?:^|\s)#[\p{L}\p{N}_/-]+/gu)) busy.push([m.index!, m.index! + m[0].length])
      let at = l.toLowerCase().indexOf(low)
      while (at >= 0) {
        const e = at + name.length
        const word = han || (!/[a-z0-9]/i.test(l[at - 1] ?? '') && !/[a-z0-9]/i.test(l[e] ?? ''))
        if (word && !busy.some(([x, y]) => at < y && e > x)) break
        at = l.toLowerCase().indexOf(low, at + 1)
      }
      if (at < 0) continue
      const a = Math.max(0, ...['。', '！', '？', '. '].map((c) => l.lastIndexOf(c, at) + 1))
      const ends = ['。', '！', '？'].map((c) => l.indexOf(c, at)).filter((x) => x >= 0)
      const b = ends.length ? Math.min(...ends) + 1 : l.length
      const quote = clausePlain(l.slice(a, b).replace(/^\s*(?:>\s*)*(?:[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+)?/, '')).slice(0, 200)
      out.push({ path: p, words: l.slice(at, at + name.length), quote, line: i, start: at, end: at + name.length })
      break
    }
  }
  // 自己写的、讲东西的笔记先，日记后；同类按路径
  return out.sort((x, y) => Number(DATED.test(titleOf(x.path))) - Number(DATED.test(titleOf(y.path))) || x.path.localeCompare(y.path))
}

