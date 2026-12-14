/**
 * 梦游「检查冲突」（task-k0v8u 梦游界面重新设计，设计页「底层要改什么」第 3 行）：
 * 同一件事先后写了不一样的说法、旧说法有一处没跟着改（「基线用哪套数据：卫星 → 地面站，小论文计划第 4 行未更新」）。
 * ① 候选：最近改过的笔记（上次检查以来，至少最近 7 天；照 git 历史）里改过的那几句，在全库找讲同一件事的句子
 *    （复用 Wiki 化找候选那一套：名字、标题、关键词三路，wiki-find.ts，这里连日记也算；有搜索索引时加向量那一路）；
 * ② 一篇一问交给 AI（shared/clash.ts），它说这件事叫什么、怎么变的、按先后排的几句、哪句没跟着改、一句话；
 * ③ 原话软件逐字核对，对不上整件作废（记进统计）；一晚最多 clashMax 件；
 * ④ 问过的按问的话的指纹记在梦游进度里（dream-ledger.ts），字没变不再问；点了「忽略」的按那几句的原文记住，以后不再提。
 * 只是提醒，没有提交，不改任何文件。不碰 Electron。
 */
import { createHash } from 'node:crypto'
import * as git from '@cn/git'
import { isAppFile, outline } from '@cn/format'
import type { DreamItem, DreamLine } from '../shared/api'
import { type ClashAnswer, CLASH_SYSTEM, clashPrompt, type ClashLine, parseClash } from '../shared/clash'
import { bodyStart, plainLine, squash } from '../shared/dream-line'
import { titleOf } from '../shared/layout'
import { blameAt } from './dream-when'
import { type ClashFound, clashNoKey, type Ledger, loadLedger, saveLedger } from './dream-ledger'
import { DreamInterrupted, type JudgeAsk } from './dream-links'
import { findInProcess, type WikiFind, type WikiVec } from './dream-wiki'
import { bigramsOf } from './wiki-find'
import { isAutoSummary } from './duplicates'

/** 最近几天改过的算「最近改过」 */
const RECENT_DAYS = 7
/** 一篇最多拿几句改过的去找、每句最多带几句候选、一问最多几句 */
const PER_NOTE = 8
const PER_LINE = 4
const POOL_MAX = 32
/** 一晚最多问几篇 */
const NOTES_MAX = 30

export interface ClashOptions {
  /** 梦游的临时检出（git 命令在这里跑） */
  wt: string
  /** 梦游出发的那次提交（main 上的；行号、原话、git 历史都照它） */
  rev: string
  /** 那次提交里每篇的字 */
  texts: Map<string, string>
  now: Date
  max: number
  ask: JudgeAsk
  by: string
  ledgerFile?: string
  find?: WikiFind
  vec?: WikiVec
  signal?: AbortSignal
  /** 每句话是哪天写的（dream-when.ts 的 whenAt） */
  when(path: string, line: number): Promise<number | undefined>
  notes: string[]
}

export interface ClashStats {
  /** 判过没提的（同一篇里后面已经改了的） */
  excluded: number
  asked: number
  cached: number
  voided: number
  failed: number
}

/** 一句候选：哪篇第几行（0 起） */
interface Ref {
  path: string
  i: number
}

const keyOf = (r: Ref) => `${r.path}\0${r.i}`

const pad = (n: number) => String(n).padStart(2, '0')
/** 给 AI 看的日子：「11-24 13:05」 */
const whenText = (t: number | undefined) => {
  if (t === undefined) return ''
  const d = new Date(t)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** since 以来 rev 上改过的 md（新的在前） */
async function changedSince(wt: string, rev: string, since: Date): Promise<string[]> {
  const out = await git.git(wt, ['log', rev, `--since=${since.toISOString()}`, '--format=%x1e', '--name-only', '--no-renames'])
  const seen = new Set<string>()
  for (const f of out.split(/[\x1e\n]/)) if (f.trim() && !seen.has(f.trim())) seen.add(f.trim())
  return [...seen]
}

/** 一行像不像一句话：不是标题、代码、空行，看得见的字至少 6 个 */
function lineOk(l: string): boolean {
  if (/^#{1,6}\s/.test(l) || /^\s*(```|~~~|\||<!--|!\[)/.test(l) || /^\s*相关[：:]/.test(l)) return false
  return squash(plainLine(l)).length >= 6
}

/** 这一篇里和这句最像的那一行（两字片重合最多；都不像取 range 里第一行像句子的） */
function bestLine(lines: string[], from: number, to: number, q: string): number {
  const want = bigramsOf(q)
  let best = -1
  let bestN = -1
  for (let i = from; i <= to && i < lines.length; i++) {
    if (!lineOk(lines[i]!)) continue
    let n = 0
    for (const x of bigramsOf(plainLine(lines[i]!))) if (want.has(x)) n++
    if (n > bestN) {
      best = i
      bestN = n
    }
  }
  return best
}

/** 检查冲突这一步：返回找到的几件（报告里的条目，没有 id）和这一步的账 */
export async function findClashes(o: ClashOptions): Promise<{ items: Omit<DreamItem, 'id' | 'group' | 'state'>[]; stats: ClashStats }> {
  const stats: ClashStats = { asked: 0, cached: 0, voided: 0, failed: 0, excluded: 0 }
  const ledger: Ledger = await loadLedger(o.ledgerFile)
  const week = new Date(o.now.getTime() - RECENT_DAYS * 86400_000)
  const since = ledger.clashAt && ledger.clashAt < week.getTime() ? new Date(ledger.clashAt) : week
  const md = [...o.texts].filter(([p]) => p.toLowerCase().endsWith('.md') && !isAppFile(p))
  const linesOf = new Map(md.map(([p, t]) => [p, t.split('\n')] as const))
  const recent = (await changedSince(o.wt, o.rev, since)).filter((p) => linesOf.has(p) && !isAutoSummary(o.texts.get(p)!)).slice(0, NOTES_MAX)

  // ① 每篇改过的那几句（git 历史里 since 以后写的行）
  const mine = new Map<string, number[]>()
  for (const p of recent) {
    const lines = linesOf.get(p)!
    const at = await blameAt(o.wt, o.rev, p, lines.length)
    const start = bodyStart(o.texts.get(p)!)
    const changed = lines
      .map((l, i) => ({ i, t: at?.[i] ?? 0 }))
      .filter(({ i, t }) => i >= start && lineOk(lines[i]!) && (!at || t === 0 || t >= since.getTime()))
      .sort((a, b) => b.t - a.t || a.i - b.i)
      .slice(0, PER_NOTE)
      .map((x) => x.i)
      .sort((a, b) => a - b)
    if (changed.length) mine.set(p, changed)
  }
  if (!mine.size) return { items: [], stats }

  // ② 找候选：每句在全库（连日记）找三路，再加向量那一路
  const asks = [...mine].map(([p, is]) => [p, is.map((i) => plainLine(linesOf.get(p)![i]!))] as [string, string[]])
  const hits = await (o.find ?? findInProcess)(md, asks, true)
  let vec: Awaited<ReturnType<WikiVec>> = null
  if (o.vec) {
    try {
      vec = await o.vec(
        asks.flatMap(([, qs]) => qs),
        6,
      )
    } catch (e) {
      o.notes.push(`检查冲突的向量那一路没用上：${(e as Error).message}`)
    }
  }
  const passages = new Map<string, ReturnType<typeof outline>['passages']>()
  const passagesOf = (path: string) => passages.get(path) ?? passages.set(path, outline(o.texts.get(path) ?? '').passages).get(path)!
  const pools = new Map<string, Ref[]>()
  let vk = 0
  asks.forEach(([p, qs], k) => {
    const own = mine.get(p)!
    const pool: Ref[] = own.map((i) => ({ path: p, i }))
    const seen = new Set(pool.map(keyOf))
    const put = (r: Ref) => {
      if (r.i < 0 || seen.has(keyOf(r)) || pool.length >= POOL_MAX) return false
      seen.add(keyOf(r))
      pool.push(r)
      return true
    }
    qs.forEach((q, j) => {
      const h = hits[k]![j]!
      let n = 0
      const fromPassage = (path: string, i: number) => {
        const lines = linesOf.get(path)
        if (!lines) return -1
        if (i < 0) return bestLine(lines, bodyStart(o.texts.get(path)!), lines.length - 1, q)
        const ps = passagesOf(path)
        const pa = ps[i]
        return pa ? bestLine(lines, pa.line, pa.end, q) : -1
      }
      for (const x of [...h.name, ...h.head, ...h.kw]) {
        if (n >= PER_LINE) break
        if (put({ path: x.path, i: fromPassage(x.path, x.i) })) n++
      }
      for (const v of vec?.hits[vk + j] ?? []) {
        if (n >= PER_LINE) break
        const lines = linesOf.get(v.path)
        if (!lines || v.path === p) continue
        const chunk = squash(v.text)
        const i = bestLine(lines, 0, lines.length - 1, q)
        if (i >= 0 && chunk.includes(squash(plainLine(lines[i]!)).slice(0, 20)) && put({ path: v.path, i })) n++
      }
    })
    vk += qs.length
    if (pool.length > own.length) pools.set(p, pool)
  })

  // ③ 问 AI（问的话一样就用上次的），核对原话
  const found: ClashFound[] = []
  for (const [p, pool] of pools) {
    if (o.signal?.aborted) throw new DreamInterrupted()
    const own = new Set(mine.get(p)!)
    const info: ClashLine[] = []
    for (const r of pool) info.push({ title: titleOf(r.path), line: r.i + 1, when: whenText(await o.when(r.path, r.i + 1)), text: plainLine(linesOf.get(r.path)![r.i]!), mine: r.path === p && own.has(r.i) })
    const prompt = clashPrompt(titleOf(p), info)
    const key = createHash('sha1').update(prompt).digest('hex').slice(0, 20)
    const had = ledger.clash[p]
    if (had?.key === key) {
      stats.cached++
      found.push(...had.found)
      continue
    }
    let got: ClashAnswer[] | null
    try {
      stats.asked++
      got = parseClash(await o.ask(CLASH_SYSTEM, prompt, o.signal), pool.length)
    } catch (e) {
      if (o.signal?.aborted) throw new DreamInterrupted()
      stats.failed++
      if (stats.failed <= 3) o.notes.push(`「${titleOf(p)}」没检查成冲突：${(e as Error).message}`)
      continue
    }
    if (!got) {
      stats.failed++
      if (stats.failed <= 3) o.notes.push(`「${titleOf(p)}」没检查成冲突：AI 没给出能读的回答`)
      continue
    }
    const mineFound: ClashFound[] = []
    for (const g of got) {
      const lines = g.lines.map((x) => ({ ...pool[x.l]!, quote: x.quote }))
      // 原话逐字核对：AI 抄的那一截真在那一行里（不管标点空白）；没抄就认编号
      if (lines.some((x) => x.quote && !squash(plainLine(linesOf.get(x.path)![x.i]!)).includes(squash(x.quote)))) {
        stats.voided++
        continue
      }
      mineFound.push({
        topic: g.topic,
        change: g.change,
        say: g.say,
        lines: lines.map((x) => ({ path: x.path, line: x.i + 1, text: plainLine(linesOf.get(x.path)![x.i]!) })),
        stale: g.lines.findIndex((x) => x.l === g.stale),
      })
    }
    ledger.clash[p] = { key, at: Date.now(), found: mineFound }
    found.push(...mineFound)
  }
  ledger.clashAt = o.now.getTime()
  await saveLedger(o.ledgerFile, ledger)

  // ④ 同一件事几篇都找到了只留一件；忽略过的不提；一晚最多 max 件
  const no = new Set(ledger.clashNo)
  const seen = new Set<string>()
  const items: Omit<DreamItem, 'id' | 'group' | 'state'>[] = []
  for (const f of found) {
    if (items.length >= o.max) break
    const k = f.lines.map((x) => `${x.path}:${x.line}`).sort().join('|')
    const st = f.lines[f.stale]!
    const staleKey = `${st.path}:${st.line}`
    // 没跟着改的那句后面、同一篇里就有改了的说法（会议记录先写想法、后写结论）：那是正常的先后，不算没更新，这件不出（task-k0v8u）
    if (f.lines.some((x, i) => i !== f.stale && x.path === st.path && x.line > st.line)) {
      stats.excluded++
      continue
    }
    // 同一句没跟着改只出一件
    if (seen.has(k) || seen.has(staleKey) || no.has(clashNoKey(f.lines.map((x) => x.text)))) continue
    seen.add(k)
    seen.add(staleKey)
    const quotes: (DreamLine & { stale?: boolean })[] = f.lines.map((x, i) => ({ ...x, ...(i === f.stale ? { stale: true } : {}) }))
    for (const q of quotes) {
      const w = await o.when(q.path, q.line)
      if (w !== undefined) q.when = w
    }
    // 按写的先后（查不到日子的照 AI 排的位置）
    quotes.sort((a, b) => (a.when ?? 0) - (b.when ?? 0))
    const stale = quotes.find((q) => q.stale)!
    items.push({
      title: f.topic,
      sub: f.change,
      why: `「${f.topic}」先后写了不一样的说法（${f.change}），「${titleOf(stale.path)}」第 ${stale.line} 行还是旧说法`,
      say: f.say || `${titleOf(stale.path)}第 ${stale.line} 行未更新`,
      by: o.by,
      commit: null,
      files: [...new Set(quotes.map((q) => q.path))],
      clash: { topic: f.topic, change: f.change, quotes },
    })
  }
  return { items, stats }
}
