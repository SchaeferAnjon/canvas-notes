/**
 * 拦广告（内置插件，CN-51；2026-12-11 照设计页「网页栏自己的插件」补全图标、小窗、设置整页，task-m73jf）：
 * 内置浏览器（persist:web，右栏和中间的宽网页）里拦广告和跟踪，像 Chrome 里装的 AdBlock。
 * Chrome 的 AdBlock 是 Manifest V3，靠 declarativeNetRequest，导进来走的是另一套（main/web/ext-api）；
 * 这里用 Ghostery 的拦截引擎（@ghostery/adblocker-electron，MPL-2.0），规则是订阅的规则列表（默认 EasyList + EasyPrivacy）加自定义规则：
 * 网络请求和页面元素都管。按命中哪份规则分广告（EasyList 等）和跟踪（EasyPrivacy）。
 * 某个网站被拦坏了：网页栏拦广告小窗里「在这个网站暂停」，只对这个网站（子域名一起算）。这里只放纯函数和类型（test/adblock.test.ts）。
 */
import type { PluginManifest } from '../plugins'

export const ADBLOCK: PluginManifest = {
  id: 'adblock',
  name: '拦广告',
  description: '在内置浏览器中拦截广告和跟踪（EasyList、EasyPrivacy 的规则，每周更新）：拦截网络请求和页面上的广告位。如某个网站因拦截显示异常，点击网页栏上的拦广告图标，选择「在这个网站暂停」。',
  permissions: ['page', 'net'],
}

/** 规则多久更新一次 */
export const REFRESH_MS = 7 * 24 * 3600_000

/** 自带的几份规则列表：kind 是命中了算广告还是跟踪（小窗、统计按它分） */
export const LISTS = [
  { id: 'easylist', name: 'EasyList', desc: '广告 · easylist.to', url: 'https://easylist.to/easylist/easylist.txt', file: 'easylist.txt', kind: 'ads', on: true },
  { id: 'easyprivacy', name: 'EasyPrivacy', desc: '跟踪 · easylist.to', url: 'https://easylist.to/easylist/easyprivacy.txt', file: 'easyprivacy.txt', kind: 'tracking', on: true },
  { id: 'easylist-china', name: 'EasyList China', desc: '中文网站的广告 · adblockplus.org', url: 'https://easylist-downloads.adblockplus.org/easylistchina.txt', file: 'easylistchina.txt', kind: 'ads', on: false },
  { id: 'fanboy-annoyance', name: 'Fanboy Annoyances', desc: '弹窗、Cookie 提示、悬浮的社交按钮', url: 'https://secure.fanboy.co.nz/fanboy-annoyance.txt', file: 'fanboy-annoyance.txt', kind: 'ads', on: false },
] as const

export type ListId = (typeof LISTS)[number]['id']
export type HitKind = 'ads' | 'tracking'

/** 自己加的订阅（规则列表的网址） */
export interface AdblockSub {
  url: string
}

export interface AdblockSettings {
  /** 例外网站（hostname，去掉 www.）：「在这个网站暂停」和设置里的例外网站是这一份 */
  allow: string[]
  /** 例外网站什么时候加的（毫秒），设置里写「今天添加」 */
  allowAt: Record<string, number>
  /** 自带的规则列表开没开 */
  lists: Record<ListId, boolean>
  /** 自己加的订阅 */
  subs: AdblockSub[]
  /** 自定义规则：一行一条，EasyList 的写法；「隐藏页面上的元素」框好的也加在这里 */
  custom: string
  /** 网页栏图标上写这一页拦了几条 */
  badge: boolean
  /** 暂停、恢复一个网站后自动重新载入这一页 */
  reload: boolean
}

export const DEFAULTS: AdblockSettings = {
  allow: [],
  allowAt: {},
  lists: Object.fromEntries(LISTS.map((l) => [l.id, l.on])) as Record<ListId, boolean>,
  subs: [],
  custom: '',
  badge: true,
  reload: true,
}

/** 自定义规则最多存多少字（一条规则几十个字，几千条够用） */
export const CUSTOM_MAX = 200_000

export const siteOf = (url: string | null | undefined): string => {
  if (!url) return ''
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '').toLowerCase() : ''
  } catch {
    return ''
  }
}

/** 用户在例外网站里打的字：网址或网站名都认，认不出是空 */
export function siteInput(text: string): string {
  const s = text.trim()
  if (!s) return ''
  const site = siteOf(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`)
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(site) ? site : ''
}

/** 订阅的网址：http(s) 才行 */
export function subInput(text: string): string {
  try {
    const u = new URL(text.trim())
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : ''
  } catch {
    return ''
  }
}

const isSite = (h: unknown): h is string => typeof h === 'string' && /^[a-z0-9.-]{1,253}$/i.test(h)

/**
 * 设置读出来一项一项查。主进程每个请求都要读一次设置，所以同一份存着的设置（同一个对象）只查一次、给同一个结果：
 * 拿到的对象当只读用。
 */
const memo = new WeakMap<object, AdblockSettings>()
export function normalizeAdblock(raw: unknown): AdblockSettings {
  if (raw && typeof raw === 'object') {
    const hit = memo.get(raw)
    if (hit) return hit
  }
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const allow = Array.isArray(r.allow) ? [...new Set(r.allow.filter(isSite).map((h) => h.toLowerCase().replace(/^www\./, '')))].slice(0, 500) : []
  const at = r.allowAt && typeof r.allowAt === 'object' ? (r.allowAt as Record<string, unknown>) : {}
  const lists = r.lists && typeof r.lists === 'object' ? (r.lists as Record<string, unknown>) : {}
  const subs = Array.isArray(r.subs) ? r.subs.flatMap((s) => (s && typeof s === 'object' && typeof (s as AdblockSub).url === 'string' && subInput((s as AdblockSub).url) ? [{ url: subInput((s as AdblockSub).url) }] : [])) : []
  const out: AdblockSettings = {
    allow,
    allowAt: Object.fromEntries(allow.flatMap((h) => (typeof at[h] === 'number' && Number.isFinite(at[h]) ? [[h, at[h] as number]] : []))),
    lists: Object.fromEntries(LISTS.map((l) => [l.id, typeof lists[l.id] === 'boolean' ? (lists[l.id] as boolean) : l.on])) as Record<ListId, boolean>,
    subs: subs.filter((s, i) => subs.findIndex((x) => x.url === s.url) === i).slice(0, 20),
    custom: typeof r.custom === 'string' ? r.custom.slice(0, CUSTOM_MAX) : '',
    badge: typeof r.badge === 'boolean' ? r.badge : true,
    reload: typeof r.reload === 'boolean' ? r.reload : true,
  }
  if (raw && typeof raw === 'object') memo.set(raw, out)
  return out
}

/** 这个网页在例外网站里吗（子域名也算：example.com 在里面时 news.example.com 也不拦） */
export function allowed(allow: readonly string[], pageUrl: string | null | undefined): boolean {
  const h = siteOf(pageUrl)
  return !!h && allow.some((a) => h === a || h.endsWith('.' + a))
}

/** 盖住这个网站的那一条例外（自己或上一级网站）；没有是 null */
export function allowHit(allow: readonly string[], site: string): string | null {
  return allow.find((a) => site === a || site.endsWith('.' + a)) ?? null
}

/** 在这个网站暂停 / 恢复：恢复时拿掉盖住它的那一条，暂停时加上它自己 */
export function toggleSite(s: Pick<AdblockSettings, 'allow' | 'allowAt'>, site: string, now: number): { allow: string[]; allowAt: Record<string, number>; paused: boolean; hit: string } {
  const hit = allowHit(s.allow, site)
  if (hit) {
    const allowAt = { ...s.allowAt }
    delete allowAt[hit]
    return { allow: s.allow.filter((a) => a !== hit), allowAt, paused: false, hit }
  }
  return { allow: [...s.allow, site], allowAt: { ...s.allowAt, [site]: now }, paused: true, hit: site }
}

/** 加一条自定义规则（一样的已经有了就不加） */
export function addRule(custom: string, rule: string): string {
  const lines = custom.split('\n').map((l) => l.trim())
  if (lines.includes(rule.trim())) return custom
  return (custom.trim() ? custom.replace(/\s*$/, '\n') : '') + rule.trim() + '\n'
}

/**
 * 自定义规则里还没合进引擎的隐藏规则（「网站##选择器」「##选择器」；#@#、#?#、##+js、带「~」的交给引擎）：custom 有、合引擎时那一版（inEngine）没有的行。
 * 主进程在网页载入时把它们另外插进去（合引擎要一两秒，这段时间里重新载入，框选隐藏的那一块也不露出来）
 */
export function hidesOf(custom: string, inEngine: string): { domains: string[]; css: string }[] {
  const have = new Set(inEngine.split('\n').map((l) => l.trim()))
  const out: { domains: string[]; css: string }[] = []
  for (const raw of custom.split('\n')) {
    const l = raw.trim()
    const m = /^([^#@$]*)##([^+].*)$/.exec(l)
    if (!m || have.has(l)) continue
    const domains = m[1]!.split(',').map((d) => d.trim().toLowerCase().replace(/^www\./, '')).filter(Boolean)
    if (domains.some((d) => d.startsWith('~'))) continue
    out.push({ domains, css: `${m[2]} { display: none !important; }` })
  }
  return out
}

/** 导入的规则并进自定义规则：去掉空行、注释头和已经有的；added 是新加了几条 */
export function mergeRules(custom: string, text: string): { custom: string; added: number } {
  const have = new Set(custom.split('\n').map((l) => l.trim()).filter(Boolean))
  const add: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim()
    if (!l || l.startsWith('[') || have.has(l)) continue
    have.add(l)
    add.push(l)
  }
  if (!add.length) return { custom, added: 0 }
  return { custom: (custom.trim() ? custom.replace(/\s*$/, '\n') : '') + add.join('\n') + '\n', added: add.filter((l) => !l.startsWith('!')).length }
}

// ---------------------------------------------------------------- 状态

/** 一份规则列表取回来的样子 */
export interface ListStatus {
  /** easylist 这种自带的 id，或自己加的订阅的网址 */
  key: string
  rules: number
  /** 上次取回来的时间（毫秒），0 是还没取过 */
  updated: number
  error?: string
}

/** 设置页、小窗底下写的状态 */
export interface AdblockStatus {
  /** idle：还没取过规则，等用户第一次去网站时再取（开软件不联网）；off：测试实例没给假规则 */
  state: 'idle' | 'loading' | 'ok' | 'error' | 'off'
  /** 规则条数（网络 + 页面元素，开着的列表加自定义规则） */
  rules: number
  /** 开着的列表里最早那份上次取回来的时间（毫秒） */
  updated: number
  /** 每份开着的列表 */
  lists: ListStatus[]
  error?: string
}

/** 一页拦了几条：广告、跟踪（网络请求），隐藏的元素另外问（AdblockPage） */
export interface PageCount {
  wcId: number
  ads: number
  tracking: number
}

// ---------------------------------------------------------------- 统计（只存本机）

/** 一天：广告、跟踪各几条，按网站几条 */
export interface StatDay {
  ads: number
  tracking: number
  sites: Record<string, number>
}
/** 按天存（本机的日子 2026-12-11），留 30 天 */
export type AdStats = Record<string, StatDay>

const p2 = (n: number) => String(n).padStart(2, '0')
export const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}
/** 往前数第 n 天（0 是这天） */
export const dayBack = (ms: number, n: number) => {
  const d = new Date(ms)
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).getTime())
}

/** 一天里最多记几个网站（再多的只算总数） */
const SITES_PER_DAY = 300

/** 记一条：改的是 stats 本身 */
export function addHit(stats: AdStats, day: string, site: string, kind: HitKind, n = 1) {
  const d = (stats[day] ??= { ads: 0, tracking: 0, sites: {} })
  d[kind] += n
  if (!site) return
  if (site in d.sites) d.sites[site]! += n
  else if (Object.keys(d.sites).length < SITES_PER_DAY) d.sites[site] = n
}

/** 只留最近 30 天 */
export function pruneStats(stats: AdStats, now: number): AdStats {
  const keep = new Set(Array.from({ length: 30 }, (_, i) => dayBack(now, i)))
  return Object.fromEntries(Object.entries(stats).filter(([k]) => keep.has(k)))
}

/** 读出来的统计一项一项查 */
export function normalizeStats(raw: unknown): AdStats {
  const out: AdStats = {}
  if (!raw || typeof raw !== 'object') return out
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0)
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue
    const d = v as Record<string, unknown>
    const sites = d.sites && typeof d.sites === 'object' ? Object.fromEntries(Object.entries(d.sites as Record<string, unknown>).flatMap(([s, n]) => (isSite(s) && num(n) ? [[s, num(n)]] : []))) : {}
    out[k] = { ads: num(d.ads), tracking: num(d.tracking), sites }
  }
  return out
}

/** 小窗和统计页要的：今天、近 7 天（每天的柱子、跟踪占多少、拦得最多的网站），某个网站近 7 天 */
export interface StatSummary {
  today: number
  week: number
  weekTracking: number
  /** 7 天，最早的在前，最后一天是今天 */
  days: { day: string; n: number }[]
  /** 近 7 天拦得最多的网站，最多 5 个 */
  top: { site: string; n: number }[]
  /** 近 7 天每个网站几条（小窗「这个网站」） */
  sites: Record<string, number>
}

export function summarize(stats: AdStats, now: number): StatSummary {
  const days = Array.from({ length: 7 }, (_, i) => dayBack(now, 6 - i)).map((day) => {
    const d = stats[day]
    return { day, n: d ? d.ads + d.tracking : 0 }
  })
  const sites: Record<string, number> = {}
  let weekTracking = 0
  for (const { day } of days) {
    const d = stats[day]
    if (!d) continue
    weekTracking += d.tracking
    for (const [s, n] of Object.entries(d.sites)) sites[s] = (sites[s] ?? 0) + n
  }
  const top = Object.entries(sites)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([site, n]) => ({ site, n }))
  return { today: days[6]!.n, week: days.reduce((s, d) => s + d.n, 0), weekTracking, days, top, sites }
}

/** 这个网站近 7 天（子域名一起算：news.example.com 也算 example.com 的） */
export const siteCount = (s: StatSummary, site: string) => Object.entries(s.sites).reduce((n, [k, v]) => (k === site || k.endsWith('.' + site) ? n + v : n), 0)

/** 数写给人看：千分位逗号（照原型「1,284」） */
export const numText = (n: number) => n.toLocaleString('en-US')
