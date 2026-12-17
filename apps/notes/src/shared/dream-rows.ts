/**
 * 梦游报告照收件箱排（task-k0v8u，设计页「梦游界面重新设计」方案 2，demo proto.html#dir=b）：左栏一行一条、中间一次看一条，
 * 两边要的字都从这里出：组的先后、组名和符号、每一行的标题和第二行、中间的按钮叫法、处理完的状态、统计弹层的几行。纯函数，界面和单元测试都用。
 *
 * 数据回退（底层线的字段还没写进报告时，旧报告也一样）：
 * - say（AI 一句）没有：用 why 的第一句；
 * - own（你的原句）没有：用 judged.a 的那一句（补双链、待定、复查），Wiki 化的那几处字是 wiki.links 的 words；
 * - target（链到的那一句）没有：Wiki 化用 wiki.links[0]（那一节、那篇的原话 quoteB），补双链用 judged.b，都没有就从 sub「↔ [[x]]」里认出那篇；
 * - clash、dup、entry.sections、week 没有：标题和第二行用 title、sub，中间正文各自的回退写在 renderer/dream/body.tsx；
 * - stats 没有：照 judge、wiki 现算（statsOf）。
 */
import type { DreamGroup, DreamItem, DreamReport, DreamStats } from './api'
import { t } from './i18n'
import { titleOf } from './layout'

/** 左栏从上到下的组（demo ORDER；demo 没画的几组排在中间，「待定」照 demo 放最后）；可视化排最上面、画成卡片（task-o45xb） */
export const ORDER: DreamGroup[] = ['viz', 'skill', 'clash', 'entry', 'link', 'file', 'attach', 'dup', 'week', 'alias', 'recheck', 'broken', 'unsure']

/** 组名（名词，设计页「界面文字」） */
export const groupName = (g: DreamGroup): string =>
  ({
    clash: t('冲突'),
    entry: t('词条'),
    link: t('双链'),
    file: t('归类'),
    attach: t('附件'),
    viz: t('可视化'),
    dup: t('重复'),
    week: t('周记'),
    alias: t('别名'),
    recheck: t('复查'),
    broken: t('失效链接'),
    unsure: t('待定'),
    skill: t('技能'),
  })[g]

/**
 * 组的符号（设计页「符号对照表」）：glyph 是字（→ ≈ ＋ −），icon 是 Codicon 的名字；tone：warn 黄、acc 强调色，不写是淡字。
 * demo 没画的：附件同归类（移动到 →）、可视化同新建（＋）、别名用标签图标、复查是去掉一行（−）、失效链接用 circle-slash
 */
export interface Sym {
  glyph?: string
  icon?: 'warning' | 'link' | 'question' | 'tag' | 'circle-slash' | 'check' | 'close' | 'history' | 'arrow-down' | 'symbol-event'
  tone?: 'warn' | 'acc' | 'ok'
}
export const GSYM: Record<DreamGroup, Sym> = {
  clash: { icon: 'warning', tone: 'warn' },
  entry: { glyph: '＋', tone: 'acc' },
  link: { icon: 'link', tone: 'acc' },
  file: { glyph: '→' },
  attach: { glyph: '→' },
  viz: { glyph: '＋', tone: 'acc' },
  dup: { glyph: '≈' },
  week: { glyph: '＋', tone: 'acc' },
  alias: { icon: 'tag' },
  recheck: { glyph: '−' },
  broken: { icon: 'circle-slash' },
  unsure: { icon: 'question' },
  skill: { icon: 'symbol-event', tone: 'acc' },
}

/** 提醒类（demo 的 clash、dup、entry，加上没有提交的失效链接这些）：中间不写快捷键提示，顶上算进「提醒 N」。词条夜里起草好了也有提交，照旧算提醒 */
export const isRemind = (it: DreamItem) => !it.commit || it.group === 'clash' || it.group === 'dup' || it.group === 'entry'

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const last = (p: string) => p.split('/').pop() ?? p

/** 「↔ [[x]]」「→ x」这种 sub 里认出的那篇名字 */
const subTarget = (sub: string) => /\[\[([^\]|#]+)/.exec(sub)?.[1] ?? null

/** AI 的一句：say，没有时 why 的第一句（句号、分号、问号、叹号为止） */
export function sayOf(it: DreamItem): string {
  if (it.say) return it.say
  const w = it.why.trim()
  const m = /^[^。；！？!?;]*[。！？!?]?/.exec(w)
  return (m?.[0] ?? w).replace(/[。；;]$/, '').trim() || w
}

/** 谁写的那一句（中间 AI 一句右边的淡字）：模型名（「Claude Code · Sonnet · Medium」只写 Sonnet），待定带把握；本机比的写「本机比对」 */
export function whoOf(it: DreamItem, report?: Pick<DreamReport, 'stats' | 'judge'> | null): string {
  const parts = (it.by ?? (it.group === 'file' ? fileBy(report) : undefined))?.split(' · ') ?? []
  const model = parts.length > 1 ? parts[1]! : (parts[0] ?? '')
  const who = model || (it.group === 'dup' ? t('本机比对') : '')
  return it.group === 'unsure' && it.judged ? `${who} · ${it.judged.confidence.toFixed(1)}` : who
}

/**
 * 归类那条没写 by（以前的报告）：归类是梦游自己那家问的，照这晚的账里不是「AI 判断」那家的那个模型；
 * 这晚只用了一个模型就是它；认不出（账里两家以上都不是判断那家、没有账）就不写
 */
function fileBy(report?: Pick<DreamReport, 'stats' | 'judge'> | null): string | undefined {
  const models = report?.stats?.byModel ?? []
  const other = models.filter((m) => m.by !== report?.judge?.by)
  if (other.length === 1) return other[0]!.by
  return models.length === 1 ? models[0]!.by : undefined
}

/** 你的原句（双链、待定、复查、归类）：own；没有时 judged.a 那一句 */
export function ownOf(it: DreamItem): (NonNullable<DreamItem['own']> & { line?: number }) | null {
  if (it.own) return it.own
  const a = it.judged?.a
  if (a?.quote) return { path: a.path, line: 0, text: a.quote, ...(it.wiki ? { words: it.wiki.links.map((l) => l.words) } : {}) }
  return null
}

/** 链到的那一句（双链、待定）：target；没有时 Wiki 化的第一处、AI 判的 b 那篇、sub 里的那篇 */
export function targetOf(it: DreamItem): NonNullable<DreamItem['target']> | null {
  if (it.target) return it.target
  const w = it.wiki?.links[0]
  if (w) return { path: w.path, ...(w.level === 'heading' ? { heading: w.anchor } : {}), quote: w.quoteB ?? '' }
  const b = it.judged?.b
  if (b?.path) return { path: b.path, quote: b.quote }
  const name = subTarget(it.sub)
  return name ? { path: name, quote: '' } : null
}

/** 双链、待定那一行的「→ 小论文计划」（链到一节时写节名的第一截「§3.2」，链到词条页只写名字） */
export function rowTo(it: DreamItem): string | null {
  if (it.group !== 'link' && it.group !== 'unsure') return null
  const tg = targetOf(it)
  if (!tg) return null
  const sec = tg.heading && !tg.entry ? ' ' + tg.heading.split(' ')[0] : ''
  return titleOf(tg.path) + sec
}

/** 周记那条的标题「周记 W48」 */
const weekTitle = (it: DreamItem) => {
  const w = /W\d{2}/.exec(it.title + ' ' + (it.files[0] ?? ''))?.[0]
  return w ? t('周记 {w}', { w }) : it.title
}

/** 左栏第一行、中间的大标题 */
export function rowTitle(it: DreamItem): string {
  switch (it.group) {
    case 'clash':
      return it.clash?.topic ?? it.title
    case 'dup': {
      const [a, b] = dupPair(it)
      return a && b ? `${titleOf(a)} ≈ ${titleOf(b)}` : it.title
    }
    case 'entry':
    {
      // 名字自己带书名号、引号的（《动手学深度学习》）照原样，不再套一层
      const name = it.entry?.name ?? it.title
      return /^[《「]/.test(name) ? name : `「${name}」`
    }
    case 'file':
      return it.move ? titleOf(it.move.to) : it.title
    case 'week':
      return weekTitle(it)
    case 'link':
    case 'unsure': {
      const own = ownOf(it)
      return own ? titleOf(own.path) : it.title
    }
    default:
      return it.title
  }
}

/** 放进「」里说的名字（底栏提示「已收下「x」」、标签名）：标题外面那层「」去掉（词条的标题是「地表温度」），免得套两层 */
export const nameOf = (it: DreamItem): string => rowTitle(it).replace(/^「(.*)」$/, '$1')

/** 重复那两篇（相对路径）：files 里头两个，收件箱里那篇（新记的、多半是要合掉的）放左边，同 demo「巴塞罗那三日 ≈ 巴塞罗那三日攻略」；没有时空 */
export function dupPair(it: DreamItem): [string | null, string | null] {
  const [a = null, b = null] = it.files
  return b && /^收件箱\//.test(b) && !(a && /^收件箱\//.test(a)) ? [b, a] : [a, b]
}

/**
 * 左栏第二行：双链、待定是你的原句（变成链接的几个字 marks 里，界面淡底标出）；别的组是名词短语（demo row2）。
 * 冲突「卫星 → 地面站 · 1 处未更新」、归类「收件箱 → 生活/烘焙 · 重命名」、重复「2 句相同」、词条「2 篇提及」、周记「4 处引用 · 新建」
 */
export function row2(it: DreamItem): { text: string; marks?: string[] } {
  switch (it.group) {
    case 'clash': {
      if (!it.clash) return { text: it.sub }
      const n = it.clash.quotes.filter((q) => q.stale).length
      return { text: n ? t('{change} · {n} 处未更新', { change: it.clash.change, n }) : it.clash.change }
    }
    case 'link':
    case 'unsure': {
      const own = ownOf(it)
      if (!own) return { text: it.sub }
      const text = own.after ?? own.text
      return { text, ...(own.words?.length ? { marks: own.words } : {}) }
    }
    case 'file': {
      if (!it.move) return { text: it.sub }
      const from = dirOf(it.move.from) || '/'
      const to = dirOf(it.move.to) || '/'
      const renamed = titleOf(it.move.from) !== titleOf(it.move.to)
      return { text: from === to ? t('重命名') : renamed ? t('{from} → {to} · 重命名', { from, to }) : `${from} → ${to}` }
    }
    case 'dup':
      return { text: it.dup ? t('{n} 句相同', { n: it.dup.same.length }) : it.sub }
    case 'entry':
      return { text: it.entry ? t('{n} 篇提及', { n: it.entry.count }) : it.sub }
    case 'week': {
      const n = it.week?.days.reduce((k, d) => k + d.quotes.length, 0)
      return { text: n ? t('{n} 处引用 · 新建', { n }) : t('新建') }
    }
    default:
      return { text: it.sub }
  }
}

/** 第二行切成几段，变成链接的字单独一段（界面包 <mark>） */
export function markParts(text: string, marks: readonly string[] = []): { s: string; on: boolean }[] {
  const hits: [number, number][] = []
  for (const w of marks) {
    if (!w) continue
    let from = 0
    for (;;) {
      const at = text.indexOf(w, from)
      if (at < 0) break
      if (!hits.some(([a, b]) => at < b && at + w.length > a)) {
        hits.push([at, at + w.length])
        break
      }
      from = at + 1
    }
  }
  hits.sort((a, b) => a[0] - b[0])
  const out: { s: string; on: boolean }[] = []
  let at = 0
  for (const [a, b] of hits) {
    if (a > at) out.push({ s: text.slice(at, a), on: false })
    out.push({ s: text.slice(a, b), on: true })
    at = b
  }
  if (at < text.length || !out.length) out.push({ s: text.slice(at), on: false })
  return out
}

/** 中间两颗按钮的叫法（demo names()）：[丢掉那颗（没有是 null）, 收下那颗] */
export function actNames(it: DreamItem): [string | null, string] {
  switch (it.group) {
    case 'clash':
      return [t('忽略'), t('确认')]
    case 'entry':
      return [t('丢掉'), t('创建词条')]
    case 'unsure':
      return [t('丢掉'), t('链接')]
    default:
      return !it.commit ? [null, t('确认')] : [t('丢掉'), t('收下')]
  }
}

/** 处理完以后中间头上那句（不带提交号）：「已收下」「已确认」「已修改」「已创建」「已丢掉」「已忽略」 */
export function doneSay(it: DreamItem): string {
  if (it.state === 'dropped') return it.group === 'clash' ? t('已忽略') : t('已丢掉')
  if (it.group === 'clash') return it.clash?.fixed ? t('已修改') : t('已确认')
  if (it.group === 'entry') return t('已创建')
  return isRemind(it) ? t('已确认') : t('已收下')
}

/** 能撤回：丢掉的、收下时有提交的、只是提醒点了确认的（撤回就是回到未处理） */
export const canUndo = (it: DreamItem) => it.state === 'dropped' || !!it.taken || (it.state === 'taken' && !it.commit)

/** 顶上一行「11 未处理 ✓0 ✕0」的三个数 */
export function counts(items: readonly DreamItem[]) {
  const taken = items.filter((i) => i.state === 'taken').length
  const dropped = items.filter((i) => i.state === 'dropped').length
  return { left: items.length - taken - dropped, taken, dropped }
}

/** 「修改 7 · 提醒 4」：动文件的（有提交）和只是提醒的 */
export function kinds(items: readonly DreamItem[]) {
  const body = items.filter((i) => !isRemind(i)).length
  return { body, remind: items.length - body }
}

/** 「新链接 N」：这晚连的线（双链、待定） */
export const newLinks = (items: readonly DreamItem[]) => items.filter((i) => i.group === 'link' || i.group === 'unsure').length

/** 统计弹层的一行：粗体的数和后面的名词 */
export interface StatRow {
  n: string
  what: string
}

/** 统计弹层（demo #ledger）：AI 调用 · 用时 · 已排除 · 引用校验失败 · 已跳过；stats 没有时照 judge、wiki 现算 */
export function statsOf(r: DreamReport): StatRow[] {
  const s: DreamStats = r.stats ?? {
    calls: (r.judge?.asked ?? 0) + (r.wiki?.asked ?? 0),
    byModel: r.judge ? [{ by: r.judge.by, n: (r.judge.asked ?? 0) + (r.wiki?.asked ?? 0) }] : [],
    ms: Math.max(0, r.finished - r.started),
    excluded: r.judge?.skipped ?? 0,
    voided: (r.judge?.voided ?? 0) + (r.wiki?.voided ?? 0),
    skipped: r.wiki?.skipped ?? 0,
    cut: 0,
  }
  const model = (by: string) => {
    const p = by.split(' · ')
    return p.length > 1 ? p[1]! : by
  }
  const models = s.byModel.filter((m) => m.n > 0)
  const rows: StatRow[] = [
    { n: String(s.calls), what: models.length ? t('AI 调用 · {models}', { models: models.map((m) => `${model(m.by)} ${m.n}`).join(' · ') }) : t('AI 调用') },
    { n: duration(s.ms), what: t('用时') },
    { n: t('{n} 对', { n: s.excluded }), what: t('已排除') },
    { n: t('{n} 处', { n: s.voided }), what: t('引用校验失败') },
    { n: t('{n} 篇', { n: s.skipped }), what: t('已跳过') },
  ]
  if (s.cut) rows.push({ n: t('{n} 条', { n: s.cut }), what: t('AI 说明已截短') })
  // 待定每篇最多 1 条、一晚最多 5 条，这晚没列上、排到下一晚的（没有这个数或是 0 不画；连着 3 晚没列上的算进「已排除」）
  if (s.unsureLeft) rows.push({ n: t('{n} 条', { n: s.unsureLeft }), what: t('待定排到下一晚') })
  if (r.stay) rows.push({ n: t('{n} 篇', { n: r.stay }), what: t('未归类') })
  return rows
}

/** 用时：不到一分钟写秒，再长写分钟 */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000)
  return s < 60 ? t('{n} 秒', { n: s }) : t('{n} 分钟', { n: Math.round(s / 60) })
}

/** 文件夹名（路径最后一截）：归类那条的胶囊、重复两栏的抬头 */
export const folderOf = (p: string) => dirOf(p)
export const lastDir = (p: string) => last(dirOf(p))
