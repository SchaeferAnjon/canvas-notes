/**
 * 存储为技能「照什么起草」（task-xk4yl）：用户说「把这个 Jupyter notebook 创建成 skill」时，先认出「这个」是哪一份，
 * 起草时只把那一份交给 AI，对话里别的话题不带。以前不管指什么都拿整段对话去起草，存出来的是别的话题。
 * - 说得死的不问 AI：这句带的材料、@ 的、写了名字或路径的文件、说了是哪种文件而且只对得上一个；
 * - 对得上几个、或者只说「这个」「刚才的做法」：问 AI 一次是哪几个（pickPrompt），它说不准就在对话里问用户，不猜；
 * - 文件能在库外（AI 在别的文件夹里做的 notebook）：从对话最近几轮的字和步骤里找路径。
 * 纯函数，不依赖 Electron。
 */
import type { Material } from './materials'
import type { Mention } from '@cn/ai-chat/mentions'

/** 能照着起草的文件（读成字交给 AI） */
export const SOURCE_EXT = ['ipynb', 'md', 'pdf', 'html', 'htm', 'txt', 'tex', 'py', 'r', 'js', 'mjs', 'ts', 'sh', 'css', 'json', 'csv'] as const
const EXT = SOURCE_EXT.join('|')
export const extOf = (p: string) => /\.([a-z0-9]+)$/i.exec(p)?.[1]?.toLowerCase() ?? ''
export const baseOf = (p: string) => p.split('/').pop() ?? p
/** 给人看的名字：笔记不带 .md，别的带扩展名 */
export const sourceName = (p: string) => baseOf(p).replace(/\.md$/i, '')

/** 只看最近几轮：再往前的不当成「这个」（说了名字的、整段对话除外） */
export const NEAR_ROUNDS = 8

export interface SourceMsg {
  role: 'user' | 'ai'
  text?: string
  mentions?: Mention[]
  steps?: { code?: string; label?: string; paths?: string[] }[]
  change?: { commit: { files: { path: string }[] } }
}

/** 一轮：用户问的、AI 答的、这一轮谈到的文件（后谈到的在后） */
export interface Round {
  ask: string
  answer: string
  files: string[]
}

/** 照着起草的内容 */
export type SkillSource =
  | { kind: 'file'; files: { path: string; name: string; text: string; cut?: boolean }[] }
  | { kind: 'rounds'; rounds: { ask: string; answer: string }[]; whole?: boolean }
  | { kind: 'mats'; items: { src: string; text: string }[] }
  | { kind: 'say' }

/** 能选的一个：一份文件，或者对话里的一轮 */
export type Candidate = { id: string; kind: 'file'; path: string; open?: boolean; round?: number } | { id: string; kind: 'round'; round: number }

// 不翻：认用户说的话、认文件名，中英都认
const KINDS: [RegExp, string[]][] = [
  [/jupyter|notebook|ipynb|笔记本/i, ['ipynb']],
  [/pdf|论文|\bpaper\b/i, ['pdf']],
  [/html|网页|课件|web ?page/i, ['html', 'htm']],
  [/脚本|代码|\bscript\b|\bcode\b|python/i, ['py', 'r', 'js', 'mjs', 'ts', 'sh', 'ipynb']],
  [/笔记(?!本)|文档|这篇|那篇|文章|markdown|\bnote\b|\bdoc(?:ument)?\b/i, ['md']],
  [/文件|\bfile\b/i, [...SOURCE_EXT]],
]
const METHOD = /做法|流程|方法|步骤|过程|刚才|刚刚|上面|这次|这一?轮|对话|聊的|回答|workflow|approach|recipe|conversation|steps\b/i
const WHOLE = /整段|整个对话|全部对话|整场|whole conversation|entire conversation/i
const POINT = /这|那|它|把|将|刚才|刚刚|上面|\b(?:this|that|it|turn|convert)\b/i

export interface Said {
  /** 说了是哪种文件：对得上的扩展名（没说是空） */
  exts: string[]
  /** 说的是对话里的做法 */
  method: boolean
  /** 说了要整段对话 */
  whole: boolean
  /** 有指着什么的字（「这个」「它」）；没有的是从头要一个（「创建一个 skill，用来…」） */
  point: boolean
}

/** 这句话指的是哪一类 */
export function readSaid(say: string): Said {
  const kinds = KINDS.filter(([re]) => re.test(say))
  // 「文件」只在没说更细的一种时算（「这个 PDF 文件」是 PDF）
  const fine = kinds.filter(([, e]) => e.length !== SOURCE_EXT.length)
  return { exts: [...new Set((fine.length ? fine : kinds).flatMap(([, e]) => e))], method: METHOD.test(say), whole: WHOLE.test(say), point: POINT.test(say) }
}

const uniq = (xs: string[]) => [...new Set(xs)]
const trimPath = (p: string) => p.trim().replace(/^file:\/\//, '').replace(/\\ /g, ' ')

// ---------------------------------------------------------------- 从字里认出文件
// 中文里文件名常紧跟在字后面，没有空格（「把实验3.ipynb 创建成 skill」「打开了/Users/…」）：光看字分不出「把」是不是文件名的一部分，
// 所以先对照已经知道的文件（谈过的、开着的、库里的），名字前面粘着的字得是连接的字才算；对不上的再照字面猜

const OK = new RegExp(`\\.(?:${EXT})$`, 'i')
const QUOTED = /`([^`\n]+)`|「([^」\n]+)」|《([^》\n]+)》|“([^”\n]+)”|"([^"\n]+)"|\]\(<?([^)>\n]+)>?\)|\[\[([^\]|#\n]+)/g
const BREAK = '\\s`「」《》“”"\'，。；：、！？（）()<>|'
const BARE = new RegExp(`(?<![\\w/.:~-])((?:~?/|\\.{0,2}/)?[^${BREAK}]+\\.(?:${EXT}))(?![\\w])`, 'gi')
/** 整条路径从这里开始（这台 Mac 根目录下的那几个文件夹，或 ~/）；「课程/线代/讲义.pdf」这种库里的不算 */
const ROOT = '(?:~|/(?:Users|Volumes|private|tmp|var|home|opt|Applications|Library))/'
/** 名字前面能粘着的字：「把」「请将」「打开了」「这份」；别的（「补课」+「实验3.ipynb」）多半是另一个文件名，不认 */
const LINK = /(?:[把将照按用拿从给对看读和跟与及或是叫在了的到进为成下开出见跑改存写做以有]|[这那][个份篇]|[个份篇]|文件|笔记本?|文档|论文|脚本|课件|notebook|参考|根据|依照|按照)$/i
const VERB = /^(?:帮我|给我|麻烦|请|你|可以|能不能|能)*(?:把|将|按照|依照|根据|参考|照着?|按|用|拿)/

const blank = (s: string, at: number, n: number) => s.slice(0, at) + ' '.repeat(n) + s.slice(at + n)
/** 粘在 at 前面、中间没有空格和标点的那几个字 */
const stuck = (s: string, at: number) => new RegExp(`[^${BREAK}]*$`).exec(s.slice(0, at))?.[0] ?? ''
const linked = (lead: string) => !lead || LINK.test(lead)
/** 汉字后面紧跟整条路径：从路径开始的地方算 */
const fromRoot = (p: string) => {
  const m = new RegExp(`(?<![\\w.-])${ROOT}`).exec(p)
  return m && m.index > 0 ? p.slice(m.index) : p
}

/** 引号里写的文件（路径里能有空格），和去掉它们以后剩下的字 */
function quotedFiles(text: string): { hits: { at: number; p: string }[]; rest: string } {
  const hits: { at: number; p: string }[] = []
  let rest = text
  for (const m of text.matchAll(QUOTED)) {
    const p = trimPath(m.slice(1).find((x) => x !== undefined) ?? '')
    // 引号里是一条命令（`open -a X /a/b.ipynb`）的不整段当路径，交给下面不带引号的认
    if (!OK.test(p) || /^[a-z]+:\/\//i.test(p) || / ~?\//.test(p)) continue
    hits.push({ at: m.index, p })
    rest = blank(rest, m.index, m[0].length)
  }
  return { hits, rest }
}

const bareFiles = (rest: string) => [...rest.matchAll(BARE)].filter((m) => !/^[a-z]+:\/\//i.test(m[1]!)).map((m) => ({ at: m.index, p: fromRoot(trimPath(m[1]!)) }))

/**
 * 一段字里写到的文件：反引号、引号里的整段，和不带引号的路径；只收认得的扩展名。
 * 光写了文件名的（「实验3.ipynb」）也收，roundsOf 再对回全路径
 */
export function filesIn(text: string): string[] {
  const { hits, rest } = quotedFiles(text)
  return [...hits, ...bareFiles(rest)].sort((a, b) => a.at - b.at).map((h) => h.p)
}

/** 对话分成一轮一轮；skip：那句话本身就是在要存技能（和它下面那条），不算一轮；vault：库里的文件（光写了名字的对回去） */
export function roundsOf(msgs: readonly SourceMsg[], skip: (ask: string) => boolean, vault: readonly string[] = []): Round[] {
  const out: Round[] = []
  let cur: Round | null = null
  for (const m of msgs) {
    if (m.role === 'user') {
      cur = null
      if (!m.text || skip(m.text)) continue
      cur = { ask: m.text, answer: '', files: [...(m.mentions ?? []).map((x) => x.path), ...filesIn(m.text)] }
      out.push(cur)
    } else if (cur) {
      if (m.text) cur.answer += (cur.answer ? '\n\n' : '') + m.text
      cur.files.push(...(m.steps ?? []).flatMap((s) => [...(s.paths ?? []), ...filesIn(s.code ?? ''), ...filesIn(s.label ?? '')]), ...(m.change?.commit.files ?? []).map((f) => f.path), ...filesIn(m.text ?? ''))
    }
  }
  for (const r of out) r.files = uniq([...r.files].reverse()).reverse()
  return resolveNames(out, vault)
}

/**
 * 只写了文件名的、前面粘着字的，换成知道的那条全路径：先找对话里别处写过的（同名的有几条时用离得近的），再找库里的（只有一份才算）
 */
function resolveNames(rounds: Round[], vault: readonly string[]): Round[] {
  const full = rounds.flatMap((r, i) => r.files.filter((f) => f.includes('/')).map((f) => ({ f, i })))
  const tail = (f: string, k: string) => f.endsWith(k) && linked(f.slice(0, f.length - k.length))
  const longest = (xs: string[]) => xs.sort((a, b) => b.length - a.length)[0]
  const fix = (f: string, i: number): string => {
    // 整条路径、库里真有的：就是它
    if (f.startsWith('/') || f.startsWith('~/') || vault.includes(f)) return f
    if (f.includes('/')) return longest(vault.filter((k) => k.includes('/') && tail(f, k))) ?? f
    const name = longest([...new Set([...full.map((x) => baseOf(x.f)), ...vault.map(baseOf)])].filter((n) => tail(f, n)))
    if (!name) return f
    const said = full.filter((x) => baseOf(x.f) === name).sort((a, b) => Math.abs(a.i - i) - Math.abs(b.i - i))
    if (said.length) return said[0]!.f
    const own = vault.filter((k) => baseOf(k) === name)
    return own.length === 1 ? own[0]! : f
  }
  return rounds.map((r, i) => ({ ...r, files: uniq(r.files.map((f) => fix(f, i))) }))
}

const COMMON = /^(?:笔记|技能|文档|文件|论文|课件|脚本|代码|对话|做法|流程|方法|步骤|skill|note|notebook|jupyter|pdf|file|code|script|this|it)$/

/**
 * 这句话里写了名字的文件，一处一组：组里是这几个字可能指的几条路径，盘上只有一条的就是它，几条都在的要问，一条都没有的是没找到。
 * known：谈过的、开着的、库里的文件。先对照它们找最长的（名字里能有空格），对不上再照字面猜；都没写扩展名时认标题（两个字以上）
 */
export function namedFiles(say: string, known: readonly string[]): string[][] {
  const out: { at: number; paths: string[] }[] = []
  const { hits, rest: left } = quotedFiles(say)
  let rest = left
  const withName = (name: string) => known.filter((k) => baseOf(k).toLowerCase() === name.toLowerCase())
  for (const h of hits) out.push({ at: h.at, paths: h.p.includes('/') ? [h.p] : withName(h.p).length ? withName(h.p) : [h.p] })

  // 整条路径、文件名：长的先认，认过的那几个字不再认
  const names = [...known.filter((k) => k.includes('/')).map((k) => ({ s: k, path: true })), ...uniq(known.map(baseOf)).map((n) => ({ s: n, path: false }))].filter((x) => OK.test(x.s)).sort((a, b) => b.s.length - a.s.length)
  for (const n of names) {
    for (let at = rest.toLowerCase().indexOf(n.s.toLowerCase()); at >= 0; at = rest.toLowerCase().indexOf(n.s.toLowerCase(), at + 1)) {
      const lead = stuck(rest, at)
      if (/\w/.test(rest[at + n.s.length] ?? '') || !(n.path && /^[~/]/.test(n.s) ? !/[\w.-]$/.test(lead) : linked(lead))) continue
      const paths = n.path ? [n.s] : withName(n.s)
      // 「把手.ipynb」：「把手」「手」两个文件都有时分不出，两个都给
      const verb = lead || n.path ? null : VERB.exec(n.s)?.[0]
      if (verb) paths.push(...withName(n.s.slice(verb.length)))
      out.push({ at, paths: uniq(paths) })
      rest = blank(rest, at, n.s.length)
    }
  }

  // 没见过的：整条路径里能有空格（从访达拷贝的路径不带引号）；别的照字面，和去掉前面「把」以后的两种都给
  for (const m of rest.matchAll(new RegExp(`(?<![\\w.-])${ROOT}[^\\n\`「」《》“”"，。；：、！？（）<>|]*?\\.(?:${EXT})(?!\\w)`, 'gi'))) {
    out.push({ at: m.index, paths: [trimPath(m[0])] })
    rest = blank(rest, m.index, m[0].length)
  }
  for (const h of bareFiles(rest)) out.push({ at: h.at, paths: uniq([h.p, h.p.replace(VERB, '')]).filter((p) => OK.test(p) && !baseOf(p).startsWith('.')) })
  if (out.length) return out.sort((a, b) => a.at - b.at).map((x) => x.paths)

  const low = say.toLowerCase()
  const titles = known
    .map((k) => ({ k, n: baseOf(k).replace(/\.[a-z0-9]+$/i, '').toLowerCase() }))
    .filter((x) => x.n.length >= 2 && !COMMON.test(x.n) && low.includes(x.n) && linked(stuck(low, low.indexOf(x.n))))
    .sort((a, b) => b.n.length - a.n.length)
  return titles.length ? [uniq(titles.filter((x) => x.n === titles[0]!.n).map((x) => x.k))] : []
}

/** 能选的：文件（最近谈到的在前，开着的那篇也在）和最近几轮；exists 是盘上真有的 */
export function candidatesOf(o: { rounds: readonly Round[]; open: string | null; exists: ReadonlySet<string> }): Candidate[] {
  const from = Math.max(0, o.rounds.length - NEAR_ROUNDS)
  const files = new Map<string, number>()
  o.rounds.forEach((r, i) => i >= from && r.files.forEach((f) => (files.delete(f), files.set(f, i))))
  const list: { path: string; round?: number }[] = [...files].reverse().map(([path, round]) => ({ path, round }))
  if (o.open && !files.has(o.open)) list.push({ path: o.open })
  const ok = list.filter((x) => o.exists.has(x.path) && (SOURCE_EXT as readonly string[]).includes(extOf(x.path)))
  return [
    ...ok.slice(0, 12).map((x, i): Candidate => ({ id: `F${i + 1}`, kind: 'file', path: x.path, ...(x.path === o.open ? { open: true } : {}), ...(x.round !== undefined ? { round: x.round } : {}) })),
    ...o.rounds.slice(from).map((_r, i): Candidate => ({ id: `R${from + i + 1}`, kind: 'round', round: from + i })),
  ]
}

/** 最近几轮谈到、盘上找不到的文件 */
export function goneOf(rounds: readonly Round[], exists: ReadonlySet<string>): { path: string; round: number }[] {
  const from = Math.max(0, rounds.length - NEAR_ROUNDS)
  return rounds.flatMap((r, i) => (i < from ? [] : r.files.filter((f) => !exists.has(f)).map((path) => ({ path, round: i }))))
}

/** 认的结果：use 就是它；pick 要问 AI 是哪几个；ask 问用户（none：说的那种文件没找到） */
export type Verdict = { do: 'use'; ids: string[] } | { do: 'whole' } | { do: 'say' } | { do: 'pick'; among: Candidate[] } | { do: 'ask'; among: Candidate[]; none?: boolean }

/** 不问 AI 就能定的先定（材料、@、写了名字的在外面先认掉了）；left 是去掉「存成技能」以后还剩的话，gone 是对话里谈到、盘上找不到的文件 */
export function decide(s: Said, cands: readonly Candidate[], left: string, gone: readonly { path: string; round: number }[] = []): Verdict {
  const files = cands.filter((c) => c.kind === 'file')
  const rounds = cands.filter((c) => c.kind === 'round')
  if (s.whole && rounds.length) return { do: 'whole' }
  // 没指着什么的是从头要一个（「创建一个 skill，用来整理论文」）：照那句话；话里什么都没说就问
  if (!s.point && !s.method) return left.length >= 4 ? { do: 'say' } : { do: 'ask', among: cands.slice() }
  if (s.exts.length && !s.method) {
    const hit = files.filter((c) => c.kind === 'file' && s.exts.includes(extOf(c.path)))
    if (hit.length === 1) {
      // 更近的一轮谈的是另一份同类文件、盘上却没有：多半说的是它，不拿旧的那份顶上
      const at = hit[0]!.round ?? -1
      const lost = !(hit[0] as { open?: boolean }).open && gone.some((g) => g.round >= at && s.exts.includes(extOf(g.path)))
      return lost ? { do: 'ask', among: hit, none: true } : { do: 'use', ids: [hit[0]!.id] }
    }
    // 说了是哪种文件，没有一个对得上：不拿对话顶上，问用户
    return hit.length ? { do: 'pick', among: hit } : { do: 'ask', among: cands.slice(), none: true }
  }
  const among = s.method && !s.exts.length ? rounds : cands.slice()
  if (among.length === 1) return { do: 'use', ids: [among[0]!.id] }
  return among.length ? { do: 'pick', among } : { do: 'ask', among: cands.slice() }
}

const line = (s: string, n: number) => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? one.slice(0, n) + '…' : one
}

/** 问 AI「指的是哪几个」；anchor：从某一条回答存的，最后那一轮一定在里面 */
export function pickPrompt(o: { say: string; rounds: readonly Round[]; among: readonly Candidate[]; anchor?: string }): string {
  const files = o.among.filter((c) => c.kind === 'file')
  const inPick = new Set(o.among.filter((c) => c.kind === 'round').map((c) => c.round))
  const near = Math.max(0, o.rounds.length - NEAR_ROUNDS)
  const talk = o.rounds
    .map((r, i) => ({ r, i }))
    .filter(({ i }) => inPick.has(i) || i >= near)
    .map(({ r, i }) => `${inPick.has(i) ? `R${i + 1}` : `（第 ${i + 1} 轮，只供参考）`} 问：${line(r.ask, 240)}\n   答：${line(r.answer, 360) || '（没有字）'}`)
    .join('\n')
  // ui-text-keep：写给 AI 的提示词，不在界面上
  const anchored = `用户要把一段对话里的做法存成技能，点的是 ${o.anchor} 这一轮的回答。请认出和 ${o.anchor} 是同一件事的是哪几轮（一定有 ${o.anchor}），换了话题的不算。`
  // ui-text-keep：写给 AI 的提示词，不在界面上
  const said = `用户在对话里说：「${o.say}」\n请认出他要存成技能的是下面哪一个。说的是一份文件就给那一份；说的是对话里的做法，就给讲那件事的几轮，换了话题的不算。`
  // ui-text-keep：写给 AI 的提示词，不在界面上
  return `命令：认出照什么起草

${o.anchor ? anchored : said}
对得上不止一个、看不出是哪个时，sure 写 false，pick 里列出可能的那几个，不要猜。
只输出一个 JSON：{"sure":true,"pick":["F1"]}。文件和轮次不要混着给。
${files.length ? `\n文件：\n${files.map((c) => (c.kind === 'file' ? `${c.id} ${c.path}${c.open ? '（正开着）' : ''}${c.round !== undefined ? `（第 ${c.round + 1} 轮谈到）` : ''}` : '')).join('\n')}\n` : ''}
最近几轮对话（后面的是最近的）：
${talk || '（没有）'}`
}

/** 读「指的是哪几个」：读不出、给了不认识的编号、文件和轮次混着，都算说不准 */
export function parsePick(text: string, among: readonly Candidate[]): { sure: boolean; ids: string[] } {
  let o: { sure?: unknown; pick?: unknown }
  try {
    o = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? '') as typeof o
  } catch {
    return { sure: false, ids: [] }
  }
  const raw = Array.isArray(o.pick) ? o.pick : []
  const ids = among.map((c) => c.id).filter((id) => raw.includes(id))
  const kinds = new Set(among.filter((c) => ids.includes(c.id)).map((c) => c.kind))
  // 几份文件：不替用户定是哪一份
  const files = among.filter((c) => c.kind === 'file' && ids.includes(c.id)).length
  return { sure: o.sure === true && ids.length > 0 && ids.length === raw.length && kinds.size === 1 && files <= 1, ids }
}

/** 引用的材料里有字的那几块（图读不成字） */
export const matItems = (mats: readonly Material[]) => mats.flatMap((m) => (m.kind === 'quote' && m.text.trim() ? [{ src: m.src, text: m.text }] : []))

// ---------------------------------------------------------------- 文件读成字

/** 交给 AI 的一份文件最多这么长 */
export const SOURCE_MAX = 48_000

const joined = (v: unknown) => (Array.isArray(v) ? v.join('') : typeof v === 'string' ? v : '')

/** .ipynb 读成字：说明格原样、代码格包成代码块、输出只留文字（每格最多 600 字，图不要）；太长先去掉输出 */
export function notebookText(raw: string, max = SOURCE_MAX): string {
  const nb = JSON.parse(raw) as { cells?: { cell_type?: string; source?: unknown; outputs?: { text?: unknown; data?: Record<string, unknown>; ename?: string; evalue?: string }[] }[]; metadata?: { kernelspec?: { language?: string }; language_info?: { name?: string } } }
  if (!Array.isArray(nb.cells)) throw new Error('不是 Jupyter 笔记本')
  const lang = nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language ?? 'python'
  const make = (outs: boolean) =>
    nb
      .cells!.map((c) => {
        const src = joined(c.source).trimEnd()
        if (c.cell_type !== 'code') return src
        const said = (c.outputs ?? []).map((x) => joined(x.text) || joined(x.data?.['text/plain']) || (x.ename ? `${x.ename}: ${x.evalue ?? ''}` : '')).join('').trim()
        return `\`\`\`${lang}\n${src}\n\`\`\`${outs && said ? `\n输出：\n${said.length > 600 ? said.slice(0, 600) + '…' : said}` : ''}`
      })
      .filter((x) => x.trim())
      .join('\n\n')
  const all = make(true)
  return all.length > max ? make(false) : all
}
