/**
 * 梦游排时间线（task-k0v8u 梦游界面重新设计，设计页「底层要改什么」第 5 行；用户定「每晚梦游时排好存起来，点开马上有，不问 AI」）：
 * 每晚给当天动过的几件事各排一条：这晚的冲突、这晚建议的词条、已有时间线里的句子被改过的那几件。
 * ① 在全库找这件事的各处说法（和检查冲突同一套：Wiki 化找候选的三路 + 向量，连日记，wiki-find.ts / dream-wiki.ts）；
 * ② 交给 AI 排先后、标首次 / 更改 / 未变 / 待定、谁说的、压成 8 个字、写「当前：」（shared/timeline.ts）；
 * ③ 每句是哪天写的照 dream-when.ts（正文里自己写的时间优先，再查 git 历史）；
 * ④ 存进库里 .canvas-notes/梦游/时间线.json（dream-timeline-store.ts 的 saveTimelines，别处不另读写），一次提交。
 * 冲突里「编辑」没跟着改的那句以后，那件事多一个 fresh 点（addFresh）。不碰 Electron。
 */
import { createHash } from 'node:crypto'
import * as git from '@cn/git'
import { isAppFile, outline } from '@cn/format'
import type { DreamItem, DreamLine, Timeline, TimelineNode } from '../shared/api'
import { bodyStart, findLine, plainLine, squash } from '../shared/dream-line'
import { titleOf } from '../shared/layout'
import { parseTimeline, SAYS_MAX, TIMELINE_SYSTEM, type TimelineLine, timelinePrompt } from '../shared/timeline'
import { DreamInterrupted, type JudgeAsk } from './dream-links'
import { loadLedger, saveLedger } from './dream-ledger'
import { loadTimelines, saveTimelines, TIMELINE_FILE } from './dream-timeline-store'
import { findInProcess, type WikiFind, type WikiVec } from './dream-wiki'
import { bigramsOf } from './wiki-find'

/** 一晚最多排几件、一件最多给 AI 看几句、每句最多带几处候选 */
const THINGS_MAX = 10
const POOL_MAX = 24
const PER_QUERY = 4

/** 一件事的 id：照名字（同一件事每晚排的是同一条，换掉旧的） */
export const timelineId = (name: string) => 't-' + createHash('sha1').update(name.trim().toLowerCase()).digest('hex').slice(0, 12)

/** 要排的一件事：名字、从哪几句开始找、没跟着改的那句（冲突的；「当前：」后面接「 · 小论文计划 第 4 行未更新」） */
export interface TimelineThing {
  name: string
  seeds: DreamLine[]
  stale?: DreamLine
}

/** 冲突那条的「当前：」后面接的那一截 */
export const staleTail = (l: { path: string; line: number }) => ` · ${titleOf(l.path)} 第 ${l.line} 行未更新`

const pad = (n: number) => String(n).padStart(2, '0')
const whenText = (t: number | undefined) => {
  if (t === undefined) return ''
  const d = new Date(t)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const lineOk = (l: string) => !/^#{1,6}\s/.test(l) && !/^\s*(```|~~~|\||<!--|!\[)/.test(l) && !/^\s*相关[：:]/.test(l) && squash(plainLine(l)).length >= 6

/**
 * 这晚动过的几件事：这晚的冲突、建议的词条、已有时间线里的句子在出发的那次提交里已经不是那句了的。
 * existing 是库里已有的时间线，texts 是出发的那次提交里每篇的字
 */
export function thingsTonight(items: DreamItem[], existing: Timeline[], texts: Map<string, string>): TimelineThing[] {
  const out: TimelineThing[] = []
  const has = (name: string) => out.some((t) => timelineId(t.name) === timelineId(name))
  for (const it of items) {
    if (it.group !== 'clash' || !it.clash || has(it.clash.topic)) continue
    const stale = it.clash.quotes.find((q) => q.stale)
    out.push({ name: it.clash.topic, seeds: it.clash.quotes.map(({ stale: _s, ...q }) => q), ...(stale ? { stale: { path: stale.path, line: stale.line, text: stale.text } } : {}) })
  }
  for (const it of items) {
    const name = it.group === 'entry' ? it.entry?.name : undefined
    if (!name || has(name)) continue
    const seeds: DreamLine[] = []
    for (const p of it.entry!.notes) {
      const lines = (texts.get(p) ?? '').split('\n')
      const i = lines.findIndex((l, k) => k >= bodyStart(texts.get(p) ?? '') && lineOk(l) && plainLine(l).toLowerCase().includes(name.toLowerCase()))
      if (i >= 0) seeds.push({ path: p, line: i + 1, text: plainLine(lines[i]!) })
      if (seeds.length >= 6) break
    }
    if (seeds.length) out.push({ name, seeds })
  }
  for (const t of existing) {
    if (has(t.name)) continue
    const changed = t.nodes.some((n) => plainLine((texts.get(n.path) ?? '').split('\n')[n.line - 1] ?? '') !== n.quote)
    if (!changed) continue
    const seeds: DreamLine[] = []
    for (const n of t.nodes) {
      const lines = (texts.get(n.path) ?? '').split('\n')
      const i = findLine(lines, n.quote, n.line - 1)
      if (i >= 0) seeds.push({ path: n.path, line: i + 1, text: plainLine(lines[i]!) })
    }
    if (seeds.length) out.push({ name: t.name, seeds })
  }
  return out.slice(0, THINGS_MAX)
}

export interface RankOptions {
  wt: string
  /** 判断进度（问过的不再问）；库里已有的时间线（问的话一样时照留着） */
  ledgerFile?: string
  existing: Timeline[]
  texts: Map<string, string>
  now: Date
  ask: JudgeAsk
  find?: WikiFind
  vec?: WikiVec
  signal?: AbortSignal
  when(path: string, line: number): Promise<number | undefined>
  notes: string[]
}

/** 排这几件事；交回排好的（不足两处说法的不要）和问了几次 */
export async function rankTimelines(things: TimelineThing[], o: RankOptions): Promise<{ timelines: Timeline[]; asked: number; failed: number; cached: number }> {
  const out: Timeline[] = []
  let asked = 0
  let failed = 0
  let cached = 0
  if (!things.length) return { timelines: out, asked, failed, cached }
  const ledger = await loadLedger(o.ledgerFile)
  const md = [...o.texts].filter(([p]) => p.toLowerCase().endsWith('.md') && !isAppFile(p))
  const linesOf = new Map(md.map(([p, t]) => [p, t.split('\n')] as const))
  const passages = new Map<string, ReturnType<typeof outline>['passages']>()
  const passagesOf = (p: string) => passages.get(p) ?? passages.set(p, outline(o.texts.get(p) ?? '').passages).get(p)!
  const best = (path: string, from: number, to: number, q: string) => {
    const lines = linesOf.get(path)
    if (!lines) return -1
    const want = bigramsOf(q)
    let at = -1
    let n = -1
    for (let i = Math.max(from, bodyStart(o.texts.get(path) ?? '')); i <= to && i < lines.length; i++) {
      if (!lineOk(lines[i]!)) continue
      let k = 0
      for (const x of bigramsOf(plainLine(lines[i]!))) if (want.has(x)) k++
      if (k > n) {
        at = i
        n = k
      }
    }
    return at
  }

  // ① 每件事拿名字和开头那几句去全库找（一次找完）
  const queries = things.map((t) => [t.name, ...t.seeds.map((s) => s.text)])
  const hits = await (o.find ?? findInProcess)(md, queries.map((qs) => ['', qs] as [string, string[]]), true)
  let vec: Awaited<ReturnType<WikiVec>> = null
  if (o.vec) {
    try {
      vec = await o.vec(queries.flat(), 6)
    } catch (e) {
      o.notes.push(`排时间线的向量那一路没用上：${(e as Error).message}`)
    }
  }
  let vk = 0
  for (const [k, t] of things.entries()) {
    if (o.signal?.aborted) throw new DreamInterrupted()
    const pool: { path: string; i: number }[] = []
    const seen = new Set<string>()
    const put = (path: string, i: number) => {
      const key = `${path}\0${i}`
      if (i < 0 || seen.has(key) || pool.length >= POOL_MAX) return false
      seen.add(key)
      pool.push({ path, i })
      return true
    }
    for (const s of t.seeds) put(s.path, s.line - 1)
    queries[k]!.forEach((q, j) => {
      let n = 0
      const h = hits[k]![j]!
      for (const x of [...h.name, ...h.head, ...h.kw]) {
        if (n >= PER_QUERY) break
        const pa = x.i >= 0 ? passagesOf(x.path)[x.i] : undefined
        const i = pa ? best(x.path, pa.line, pa.end, q) : best(x.path, 0, Number.MAX_SAFE_INTEGER, q)
        if (put(x.path, i)) n++
      }
      for (const v of vec?.hits[vk + j] ?? []) {
        if (n >= PER_QUERY) break
        const i = best(v.path, 0, Number.MAX_SAFE_INTEGER, q)
        if (i >= 0 && squash(v.text).includes(squash(plainLine(linesOf.get(v.path)![i]!)).slice(0, 20)) && put(v.path, i)) n++
      }
    })
    vk += queries[k]!.length
    if (pool.length < 2) continue
    const whens = await Promise.all(pool.map((r) => o.when(r.path, r.i + 1)))
    const info: TimelineLine[] = pool.map((r, i) => ({ title: titleOf(r.path), line: r.i + 1, when: whenText(whens[i]), text: plainLine(linesOf.get(r.path)![r.i]!) }))
    const prompt = timelinePrompt(t.name, info)
    const key = createHash('sha1').update(prompt).digest('hex').slice(0, 20)
    const id = timelineId(t.name)
    // 问的话一字没变（这几句都没改过）、库里已有这一条：不再问
    if (ledger.timelines[id] === key && o.existing.some((x) => x.id === id)) {
      cached++
      continue
    }
    let got: ReturnType<typeof parseTimeline>
    try {
      asked++
      got = parseTimeline(await o.ask(TIMELINE_SYSTEM, prompt, o.signal), pool.length)
    } catch (e) {
      if (o.signal?.aborted) throw new DreamInterrupted()
      failed++
      if (failed <= 3) o.notes.push(`「${t.name}」的时间线没排成：${(e as Error).message}`)
      continue
    }
    if (!got) {
      failed++
      if (failed <= 3) o.notes.push(`「${t.name}」的时间线没排成：AI 没给出能读的回答`)
      continue
    }
    if (got.nodes.length < 2) continue
    // 按写的先后（查不到日子的照 AI 排的位置）；编号 1 起
    const order = got.nodes.map((x, pos) => ({ ...x, pos, when: whens[x.l] })).sort((a, b) => (a.when ?? 0) - (b.when ?? 0) || a.pos - b.pos)
    const idOf = new Map(order.map((x, i) => [x.l, i + 1] as const))
    const nodes: TimelineNode[] = order.map((x, i) => ({
      id: i + 1,
      when: x.when ?? 0,
      who: x.who,
      path: pool[x.l]!.path,
      line: pool[x.l]!.i + 1,
      quote: info[x.l]!.text,
      says: x.says || [...info[x.l]!.text].slice(0, SAYS_MAX).join(''),
      step: x.step,
      ...(x.replaces !== undefined && idOf.has(x.replaces) ? { replaces: idOf.get(x.replaces)! } : {}),
    }))
    const now = (got.now || nodes[nodes.length - 1]!.says) + (t.stale ? staleTail(t.stale) : '')
    out.push({ id, name: t.name, now, nodes, updated: o.now.getTime() })
    ledger.timelines[id] = key
  }
  await saveLedger(o.ledgerFile, ledger)
  return { timelines: out, asked, failed, cached }
}

/** 排好的几条存进库里（同 id 的整条换掉），一次提交；交回那次提交号（没变化是 null） */
export async function storeTimelines(root: string, fresh: Timeline[], message: string): Promise<string | null> {
  if (!fresh.length) return null
  const list = await loadTimelines(root)
  for (const t of fresh) {
    const at = list.findIndex((x) => x.id === t.id)
    if (at >= 0) list[at] = t
    else list.push(t)
  }
  await saveTimelines(root, list)
  return git.commitPaths(root, [TIMELINE_FILE], message)
}

/**
 * 冲突里编辑了没跟着改的那句（stale 是报告里记的那句，line 是改的那一行现在的行号）以后，这件事的时间线多一个点：更改、替掉那句旧说法、fresh（还没被下一晚重排过）；
 * 「当前：」后面那截「 · 小论文计划 第 4 行未更新」去掉
 */
export function addFresh(t: Timeline, stale: { path: string; line: number; text: string }, line: number, text: string, when: number): Timeline {
  const old = t.nodes.filter((n) => n.path === stale.path && (n.quote === stale.text || n.line === stale.line)).pop()
  const node: TimelineNode = {
    id: Math.max(0, ...t.nodes.map((n) => n.id)) + 1,
    when,
    who: '',
    path: stale.path,
    line,
    quote: text,
    says: [...plainLine(text)].slice(0, SAYS_MAX).join(''),
    step: 'change',
    ...(old ? { replaces: old.id } : {}),
    fresh: true,
  }
  const tail = staleTail(stale)
  return { ...t, now: t.now.endsWith(tail) ? t.now.slice(0, -tail.length) : t.now, nodes: [...t.nodes, node] }
}
