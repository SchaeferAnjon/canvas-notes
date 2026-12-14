/**
 * 梦游里的词条页（task-k0v8u 梦游界面重新设计，设计页「词条页只摘原话」「词条页改成逐字引用，旧词条迁过去」）：
 * - 建议的那几个（dream-wiki.ts suggestEntries 给的）夜里就起草好：词条页写在梦游分支上（一次提交），报告里那一条带预览
 *   （DreamItem.entry.lead / sections，和建出来的页一字不差），收下（创建词条）才进正文；起草不成的那条拿掉，报告里说一句；
 * - 提到它的别的地方（词条页链回，entryLinkPrompt 那一路）也夜里判好、各写成一次提交，先扣着（DreamReportInternal.held），
 *   收下词条以后才出现在报告里（过线的是双链、拿不准的是待定），撤回词条又收起来；
 * - 收下一条把一句话链到词条页的（扣着的那几条，或 Wiki 化链到词条页的，DreamItem.target.entry）：那个词条页多一节（这一篇、这一句），
 *   节头带「新」，改的是刚收下的那次提交（和 ensureBlocks 补块编号一样）；
 * - 库里梦游建的词条页每晚查一遍：原话在原文里对不上了标「（已过时）」、挪了行的改行号（只标不删）；旧写法（嵌段的）给新写法，
 *   你没改过的、改过的都给一条（entry.update.edited），收下才换。
 * 不依赖 Electron：路径和 AI 都由调用方给。
 */
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { decodeNote, encodeNote, outline, readProps } from '@cn/format'
import * as git from '@cn/git'
import { atomicWrite } from '@cn/atomic'
import type { DreamGroup, DreamItem, DreamReport, EntrySection, Timeline } from '../shared/api'
import { LINK_PASS } from '../shared/dream-judge'
import { titleOf } from '../shared/layout'
import type { RoleRow } from '../shared/vault-roles'
import { addSection, checkEntryPage, isEntryPage, isOldEntry, isQuoteEntry, isReplaced, markStale, parseEntryPage, replacedLines, whereOf } from '../shared/wiki-entry'
import { plainLine, sentencesOf } from '../shared/dream-line'
import { draftEntry, judgeMentions, linkWords, unlinkEntry } from './wiki-entry-main'
import { headingOfPassage } from './wiki-find'

type NewItem = Omit<DreamItem, 'id' | 'group' | 'state'>

/** 一晚最多给几页旧写法换新写法（每页问一次 AI） */
const MIGRATE_MAX = 3

/** 收下词条以后才出现的那几条（词条那条的 id → 扣着的条目）；存在报告里，界面不画 */
export type Held = Record<string, DreamItem[]>

export interface EntryStepOptions {
  wt: string
  texts: ReadonlyMap<string, string>
  report: DreamReport
  ask(system: string, prompt: string): Promise<string>
  /** 判断那一路写的「谁判的」（「Claude Code · Sonnet」） */
  by: string
  /** 链回时过线的把握（Sonnet 0.8、Haiku 0.85） */
  pass?: number
  roles?: { rows: readonly RoleRow[]; guessed?: readonly string[] }
  /** 提交（ok：核对过、能动的那几个文件）；返回提交号 */
  commit(message: string, ok: ReadonlySet<string>): Promise<string>
  /** 新的一条进报告 */
  add(group: DreamGroup, it: NewItem): DreamItem
  /** 先扣着的一条（收下 entryId 那条以后才出现）；有提交的排在提交顺序里 */
  hold(entryId: string, item: DreamItem): void
  /** 原来没有提交、这一步补上提交的那条（排进提交顺序） */
  committed(item: DreamItem): void
  /** 统计弹层：导语截短了几条、原话核对不上作废了几处 */
  count?(c: { cut?: number; voided?: number }): void
  notes: string[]
  now: Date
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const nameOf = (e: { name: string }) => (/^[《「]/.test(e.name) ? e.name : `「${e.name}」`)

let seq = 0
const heldId = () => `${Date.now().toString(36)}h${(seq++).toString(36)}`

/** 写一个文件（沿用原来的 BOM 和换行；新文件建好文件夹）、加进暂存区 */
async function put(wt: string, path: string, text: string) {
  const file = join(wt, path)
  let meta: ReturnType<typeof decodeNote>['meta'] | null = null
  try {
    meta = decodeNote(await readFile(file)).meta
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  await mkdir(dirname(file), { recursive: true })
  await atomicWrite(file, meta ? encodeNote(text, meta) : text)
  await git.git(wt, ['add', '--', path])
}

/** 一节里各篇（去重）：报告条目的 files 和「几篇提及」 */
const notesOf = (sections: EntrySection[]) => [...new Set(sections.map((s) => s.path))]

/**
 * 建议的那几个起草好、写在分支上；链回的几处判好、先扣着；库里梦游建的词条页查一遍。
 * 每样出错只记一句，不拖累别的
 */
export async function entryStep(o: EntryStepOptions): Promise<void> {
  const all = [...o.texts.keys()]
  for (const it of o.report.items.filter((i) => i.group === 'entry' && !i.commit && i.entry && !i.entry.update)) {
    try {
      await draftOne(o, it)
    } catch (e) {
      // 起草不成：这条拿掉（报告里只给建得出来的，收下就是建）
      o.report.items.splice(o.report.items.indexOf(it), 1)
      o.notes.push(`词条「${it.entry!.name}」没起草成：${(e as Error).message}`)
    }
  }
  let migrated = 0
  for (const path of all.filter((p) => p.toLowerCase().endsWith('.md') && isEntryPage(o.texts.get(p)))) {
    const text = o.texts.get(path)!
    try {
      if (isOldEntry(text)) {
        if (migrated >= MIGRATE_MAX) continue
        migrated++
        await migrateOne(o, path, text)
      } else if (readProps(text).some((p) => p.key === '来源' && p.value.trim() === '梦游建议')) await checkOne(o, path, decodeNote(await readFile(join(o.wt, path))).text, text)
    } catch (e) {
      o.notes.push(`词条页「${titleOf(path)}」没查成：${(e as Error).message}`)
    }
  }
}

/** 起草一个建议：页写在分支上（一次提交），条目带预览；提到它的别处判好、各一次提交，先扣着 */
async function draftOne(o: EntryStepOptions, it: DreamItem) {
  const e = it.entry!
  const d = await draftEntry({ texts: o.texts, name: e.name, prefer: e.notes, ask: o.ask, by: o.by, ...(o.roles ? { roles: o.roles } : {}) })
  o.count?.({ cut: d.cut ? 1 : 0, voided: d.voided })
  await put(o.wt, d.path, d.text)
  it.commit = await o.commit(`梦游：起草词条页「${e.name}」`, new Set([d.path]))
  const notes = notesOf(d.sections)
  Object.assign(it, {
    sub: `${notes.length} 篇提及`,
    why: `每句是这几篇里的原话，已由应用逐字核对；收下后创建「${d.path}」`,
    say: d.lead,
    by: o.by,
    files: [d.path],
    changes: [{ path: d.path, text: `新建 ${d.path}` }],
    entry: { ...e, count: notes.length, lead: d.lead, sections: d.sections },
  } satisfies Partial<DreamItem>)
  o.committed(it)
  // 链回：页里已经摘了的那几篇、AI 判成无关的不问
  const target = titleOf(d.path)
  const first = d.sections[0]?.quotes[0]
  const pass = o.pass ?? LINK_PASS
  for (const j of await judgeMentions({ texts: o.texts, name: e.name, page: d.path, lead: d.lead, sections: d.sections, except: new Set([...notes, ...d.skip]), ask: o.ask })) {
    const { m } = j
    try {
      const file = join(o.wt, m.path)
      const { text: before } = decodeNote(await readFile(file))
      const lines = before.split('\n')
      const next = linkWords(lines[m.line] ?? '', m.start, m.end, e.name, target)
      if (next === null) continue
      lines[m.line] = next
      const after = lines.join('\n')
      // 核对：去掉这一处链接，和原来一字不差（这几篇不一定在梦游能动的文件夹里，只放行核对过的这一篇）
      if (unlinkEntry(after, target) !== before) continue
      await put(o.wt, m.path, after)
      const sure = j.kind === '是' && j.confidence >= pass
      const commit = await o.commit(`梦游：「${titleOf(m.path)}」里「${m.words}」链到词条页[[${target}]]`, new Set([m.path]))
      const conf = Math.round(j.confidence * 100) / 100
      o.hold(it.id, {
        id: heldId(),
        group: sure ? 'link' : 'unsure',
        state: 'pending',
        title: titleOf(m.path),
        sub: `「${m.words}」→ ${target} · 词条${sure ? '' : ` · 把握 ${conf.toFixed(2)}`}`,
        why: `提到「${m.words}」，链到刚建的词条页；原句里的字不变`,
        say: '说的就是它',
        by: o.by,
        commit,
        files: [m.path],
        changes: [{ path: m.path, text: `「${m.words}」变成链接（链到词条「${e.name}」）` }],
        judged: { level: 'same-topic', confidence: conf, a: { path: m.path, quote: m.quote }, b: { path: d.path, quote: first?.text ?? d.lead } },
        own: { path: m.path, line: m.line + 1, text: plainLine(before.split('\n')[m.line]!), after: plainLine(next), words: [m.words] },
        target: { path: d.path, heading: '词条', quote: first?.text ?? d.lead, entry: true },
      })
    } catch (err) {
      o.notes.push(`「${titleOf(m.path)}」链回词条「${e.name}」没写成：${(err as Error).message}`)
    }
  }
}

/** 这一页在你手里改过吗：现在的字和梦游建它（第一次加进库）时那一份不一样就算改过；挪了地方不算 */
export async function editedSinceMade(dir: string, path: string, now: string): Promise<boolean> {
  const out = (await git.git(dir, ['log', '--follow', '--diff-filter=A', '--name-only', '--format=%H', '--', path])).trim().split('\n').filter(Boolean)
  if (out.length < 2) return true
  const [hash, first] = out.slice(-2) as [string, string]
  const then = decodeNote(Buffer.from(await git.git(dir, ['show', `${hash}:${first}`]), 'utf8')).text
  return then !== now
}

/** 旧写法（嵌段的）的一页：照它的名字重新起草，整页换成新写法（路径照旧）；收下才换 */
async function migrateOne(o: EntryStepOptions, path: string, text: string) {
  const name = /^# (.+)$/m.exec(text)?.[1]?.trim() ?? titleOf(path)
  const d = await draftEntry({ texts: o.texts, name, ask: o.ask, by: o.by, page: path })
  o.count?.({ cut: d.cut ? 1 : 0, voided: d.voided })
  const edited = await editedSinceMade(o.wt, path, text)
  await put(o.wt, path, d.text)
  const commit = await o.commit(`梦游：词条页「${name}」换成逐字引用`, new Set([path]))
  const notes = notesOf(d.sections)
  o.add('entry', {
    title: nameOf({ name }),
    sub: '更新',
    why: edited ? '这页你改过：收下才整页换成新写法，不收照旧' : '梦游以前建的这页换成逐字引用，收下整页换',
    say: d.lead,
    by: o.by,
    commit,
    files: [path],
    changes: [{ path, text: `「${name}」整页换成逐字引用` }],
    entry: { name, count: notes.length, notes, lead: d.lead, sections: d.sections, update: { path, edited } },
  })
}

/** 新写法的一页：原话对不上的标「（已过时）」、挪了行的改行号；有改动才给一条。text 是分支上现在的字，main 是正文里的（看你改过没有） */
async function checkOne(o: EntryStepOptions, path: string, text: string, main: string) {
  const got = checkEntryPage(text, path, (p) => o.texts.get(p))
  if (!got.stale && !got.moved) return
  const p = parseEntryPage(got.text, path, o.now.getTime())!
  await put(o.wt, path, got.text)
  const commit = await o.commit(`梦游：词条页「${p.name}」${got.stale ? `${got.stale} 句标已过时` : `${got.moved} 句改行号`}`, new Set([path]))
  const edited = await editedSinceMade(o.wt, path, main)
  const notes = notesOf(p.sections)
  o.add('entry', {
    title: nameOf(p),
    sub: got.stale ? `已过时 · ${got.stale}` : '更新',
    why: got.stale ? '这几句在原文中之后已修改，仅标记、不删除' : '原文前面加了几行，出处号码跟着改行号',
    say: p.lead,
    by: o.by,
    commit,
    files: [path],
    changes: [{ path, text: got.stale ? `${got.stale} 句标「已过时」` : `${got.moved} 句的出处改行号` }],
    entry: { name: p.name, count: notes.length, notes, lead: p.lead, sections: p.sections, update: { path, edited }, stale: got.stale },
  })
}

/**
 * 「已过时」的第二种（task-k0v8u 调度补）：原文那一行没改，但时间线里这一句被后面的说法替代了（replaces 它）。
 * 时间线在梦游最后一步排（dream.ts 第 7 步），所以排完再补标，不多问 AI：这晚起草的、换新写法的、库里已有的新写法词条页都看。
 * 这晚已经有它一条的（起草、更新、已过时）在那条后面多一个提交（redoCommits，收下时一起合进来），预览跟着换；没有的另给一条「已过时 · N」
 */
export async function staleByTimeline(o: EntryStepOptions, timelines: readonly Timeline[]): Promise<void> {
  const rs = replacedLines(timelines)
  if (!rs.length) return
  const mine = (it: DreamItem) => it.group === 'entry' && !!it.commit && !!it.entry
  const pages = new Set<string>()
  for (const it of o.report.items) if (mine(it)) pages.add(it.entry!.update?.path ?? it.files[0]!)
  for (const [p, t] of o.texts) if (p.toLowerCase().endsWith('.md') && isQuoteEntry(t, p) && readProps(t).some((x) => x.key === '来源' && x.value.trim() === '梦游建议')) pages.add(p)
  for (const page of pages) {
    try {
      let text: string
      try {
        text = decodeNote(await readFile(join(o.wt, page))).text
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw e
      }
      const got = markStale(text, page, (q) => isReplaced(q, rs))
      if (!got.n) continue
      const p = parseEntryPage(got.text, page, o.now.getTime())!
      await put(o.wt, page, got.text)
      const commit = await o.commit(`梦游：词条页「${p.name}」${got.n} 句被后来的说法替代，标已过时`, new Set([page]))
      const stale = p.sections.reduce((k, s) => k + s.quotes.filter((q) => q.stale).length, 0)
      const it = o.report.items.find((i) => mine(i) && (i.entry!.update?.path ?? i.files[0]) === page)
      if (it) {
        ;(it.redoCommits ??= []).push(commit)
        it.entry = { ...it.entry!, sections: p.sections, stale }
        if (it.entry.update && /^已过时 · \d+$/.test(it.sub)) it.sub = `已过时 · ${stale}`
        continue
      }
      const notes = notesOf(p.sections)
      o.add('entry', {
        title: nameOf(p),
        sub: `已过时 · ${got.n}`,
        why: '这几句之后的说法已更改（时间线里被后面一处替代），仅标记、不删除',
        say: p.lead,
        by: o.by,
        commit,
        files: [page],
        changes: [{ path: page, text: `${got.n} 句标「已过时」` }],
        entry: { name: p.name, count: notes.length, notes, lead: p.lead, sections: p.sections, update: { path: page, edited: await editedSinceMade(o.wt, page, o.texts.get(page) ?? text) }, stale: got.n },
      })
    } catch (e) {
      o.notes.push(`词条页「${titleOf(page)}」没按时间线查成：${(e as Error).message}`)
    }
  }
}

// ---------- 收下、撤回时 ----------

/** 收下了词条那条：扣着的那几条（链回）放进报告，待处理 */
export function releaseHeld(r: DreamReport & { held?: Held }, taken: DreamItem[]) {
  for (const it of taken) {
    const h = it.group === 'entry' ? r.held?.[it.id] : undefined
    if (!h) continue
    for (const x of h) if (!r.items.some((y) => y.id === x.id)) r.items.push(x)
  }
}

/** 撤回了词条那条：还没处理的链回收起来（收下了的留着，要撤自己撤） */
export function hideHeld(r: DreamReport & { held?: Held }, back: DreamItem[]) {
  for (const it of back) {
    const h = it.group === 'entry' ? r.held?.[it.id] : undefined
    if (!h) continue
    for (const x of h) {
      const at = r.items.findIndex((y) => y.id === x.id)
      if (at >= 0 && r.items[at]!.state !== 'taken') {
        Object.assign(x, r.items[at], { state: 'pending' })
        r.items.splice(at, 1)
      }
    }
  }
}

/**
 * 刚收下的一条把一句话链到了词条页（DreamItem.target.entry、own）：那个词条页多一节（这一篇、这一句，节头带「新」），
 * 改的是刚收下的那次提交（--amend）。那一句在原文里对不上、页里已经有、页不是新写法时不加。返回加了没有
 */
export async function entrySectionOnTake(root: string, it: DreamItem, now = new Date()): Promise<boolean> {
  const t = it.target
  if (!t?.entry || !it.own) return false
  let pageText: string
  let srcText: string
  try {
    pageText = decodeNote(await readFile(join(root, t.path))).text
    srcText = decodeNote(await readFile(join(root, it.own.path))).text
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
  const lines = srcText.replace(/\r\n/g, '\n').split('\n')
  const raw = lines[it.own.line - 1]
  if (raw === undefined) return false
  const ss = sentencesOf(raw)
  const w = it.own.words?.[0] ?? ''
  const sentence = ss.find((s) => w && s.includes(w)) ?? ss[0]
  if (!sentence) return false
  const o = outline(srcText)
  const ps = o.passages.find((p) => p.line <= it.own!.line - 1 && p.end >= it.own!.line - 1)
  const section: EntrySection = { path: it.own.path, where: whereOf(it.own.path, [headingOfPassage(o, ps)]), quotes: [{ path: it.own.path, line: it.own.line, text: sentence }] }
  const next = addSection(pageText, t.path, section, ymd(now))
  if (next === null) return false
  const { meta } = decodeNote(await readFile(join(root, t.path)))
  await atomicWrite(join(root, t.path), encodeNote(next, meta))
  await git.git(root, ['add', '--', t.path])
  await git.git(root, ['commit', '-q', '--amend', '--no-edit'])
  return true
}
