/**
 * declarativeNetRequest 的规则怎么对上一个请求、对上了怎么办（只算，不碰网络；declarative-net-request.ts 拿它去改请求）。
 * 照 Chrome 的说明写（developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest）：
 * - 条件：urlFilter（||、|、*、^）、regexFilter、requestDomains / excludedRequestDomains、initiatorDomains / excludedInitiatorDomains、
 *   domainType（同一网站 / 别的网站）、resourceTypes / excludedResourceTypes、requestMethods / excludedRequestMethods、tabIds / excludedTabIds、
 *   isUrlFilterCaseSensitive。
 * - 动作：block、allow、allowAllRequests（只当整页和框架的 allow）、upgradeScheme、redirect（url、extensionPath、transform、regexSubstitution）、
 *   modifyHeaders（请求头、响应头的 set / append / remove）。
 * - 先后：priority 大的先；同样大时 allow > allowAllRequests > block > upgradeScheme > redirect；
 *   modifyHeaders 只用不低于最高那条 allow 的；同一个头先改的（priority 大的）说了算，append 可以叠。
 * 不一样的地方：「同一网站」按网址最后两段算（没有公共后缀表，example.co.uk 会当成 co.uk）；regexFilter 用 JS 的正则（不是 RE2）。
 *
 * 快：AdBlock 默认开着 6.4 万条规则，每个请求逐条比要几十毫秒，主进程一直满载（task-hvl0d）。照 Chrome 的 url_pattern_index 建索引（indexRules）：
 * 写了 requestDomains 的按域名分桶；别的按 urlFilter 里一定要出现的一小段字（N_GRAM 个字，挑全部规则里最少见的那段）分桶；
 * 两样都没有的（regexFilter、太短的 urlFilter）放一起每次都比。一个请求只看它的域名、网址里每一段字对上的那几桶，
 * 拿出来的规则按原来的先后排好再逐条比，所以结果和逐条全比一模一样（test/dnr-match.test.ts 拿 AdBlock 真规则对照）。
 * 网址、发起方的域名一个请求只解析一次（prepare）。
 */

export type ResourceType =
  | 'main_frame'
  | 'sub_frame'
  | 'stylesheet'
  | 'script'
  | 'image'
  | 'font'
  | 'object'
  | 'xmlhttprequest'
  | 'ping'
  | 'csp_report'
  | 'media'
  | 'websocket'
  | 'webtransport'
  | 'webbundle'
  | 'other'

export interface HeaderInfo {
  header: string
  operation: 'set' | 'append' | 'remove'
  value?: string
}

export interface Rule {
  id: number
  priority?: number
  action: {
    type: 'block' | 'allow' | 'allowAllRequests' | 'upgradeScheme' | 'redirect' | 'modifyHeaders'
    redirect?: {
      url?: string
      extensionPath?: string
      regexSubstitution?: string
      transform?: {
        scheme?: string
        host?: string
        port?: string
        path?: string
        query?: string
        fragment?: string
        username?: string
        password?: string
        queryTransform?: { removeParams?: string[]; addOrReplaceParams?: { key: string; value: string; replaceOnly?: boolean }[] }
      }
    }
    requestHeaders?: HeaderInfo[]
    responseHeaders?: HeaderInfo[]
  }
  condition: {
    urlFilter?: string
    regexFilter?: string
    isUrlFilterCaseSensitive?: boolean
    requestDomains?: string[]
    excludedRequestDomains?: string[]
    initiatorDomains?: string[]
    excludedInitiatorDomains?: string[]
    /** 老写法，同 initiatorDomains */
    domains?: string[]
    excludedDomains?: string[]
    domainType?: 'firstParty' | 'thirdParty'
    resourceTypes?: ResourceType[]
    excludedResourceTypes?: ResourceType[]
    requestMethods?: string[]
    excludedRequestMethods?: string[]
    tabIds?: number[]
    excludedTabIds?: number[]
  }
}

export interface Request {
  url: string
  method: string
  type: ResourceType
  /** 发起方的源（https://a.com、chrome-extension://<id>）；用户在地址栏打开的没有 */
  initiator?: string
  /** 网页标签的 webContents id；插件后台发的是 -1 */
  tabId: number
}

/** 一个插件的规则（带上它在哪个规则集里：静态规则集的 id、_dynamic、_session） */
export interface ExtRules {
  extensionId: string
  /** rules 的索引（indexRules）；没有就逐条比 */
  index?: RuleIndex
  /** 这个插件能不能改这个请求（host 权限）：redirect、modifyHeaders 要；只有 WithHostAccess 的插件连 block 也要 */
  hostAccess(url: string): boolean
  /** 只有 declarativeNetRequestWithHostAccess、没有 declarativeNetRequest */
  needsHostForAll: boolean
  rules: { rulesetId: string; rule: CompiledRule }[]
}

export interface CompiledRule extends Rule {
  test: (req: Request) => RegExpExecArray | true | null
  /** 同 test，网址已经解析好（prepare） */
  match: (p: Prepared) => RegExpExecArray | true | null
}

/** 一个请求解析一次：请求的域名、发起方的域名、小写的网址 */
export interface Prepared {
  req: Request
  host: string
  initiatorHost: string
  lowerUrl: string
}

export function prepare(req: Request): Prepared {
  return { req, host: hostOf(req.url), initiatorHost: req.initiator ? hostOf(req.initiator) : '', lowerUrl: req.url.toLowerCase() }
}

export interface Matched {
  extensionId: string
  rulesetId: string
  ruleId: number
}

export interface Outcome {
  cancel?: boolean
  redirectUrl?: string
  requestHeaders: { extensionId: string; op: HeaderInfo }[]
  responseHeaders: { extensionId: string; op: HeaderInfo }[]
  matched: Matched[]
}

/** Electron 的 resourceType → Chrome 插件接口里的写法 */
const ELECTRON_TYPE: Record<string, ResourceType> = {
  mainFrame: 'main_frame',
  subFrame: 'sub_frame',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xhr: 'xmlhttprequest',
  ping: 'ping',
  cspReport: 'csp_report',
  media: 'media',
  webSocket: 'websocket',
  other: 'other',
}
export const resourceTypeOf = (electronType: string): ResourceType => ELECTRON_TYPE[electronType] ?? 'other'

const RANK: Record<Rule['action']['type'], number> = { allow: 5, allowAllRequests: 4, block: 3, upgradeScheme: 2, redirect: 1, modifyHeaders: 0 }
const TYPES = new Set(Object.keys(RANK))
const RESOURCE_TYPES = new Set<string>(['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other'])

/** urlFilter 换成正则：|| 是域名开头，| 是开头 / 结尾，* 任意，^ 分隔符（字母数字和 _-.% 以外的字，或网址结尾） */
export function urlFilterToRegExp(filter: string, caseSensitive = false): RegExp {
  let f = filter
  let head = ''
  let tail = ''
  if (f.startsWith('||')) {
    head = '^[a-z][a-z0-9+.-]*:\\/\\/(?:[^/?#]*\\.)?'
    f = f.slice(2)
  } else if (f.startsWith('|')) {
    head = '^'
    f = f.slice(1)
  }
  if (f.endsWith('|')) {
    tail = '$'
    f = f.slice(0, -1)
  }
  let body = ''
  for (const ch of f) {
    if (ch === '*') body += '.*'
    else if (ch === '^') body += '(?:[^a-zA-Z0-9_.%-]|$)'
    else body += ch.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  }
  return new RegExp(head + body + tail, caseSensitive ? '' : 'i')
}

const hostOf = (u: string): string => {
  try {
    return new URL(u).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 网址的主机是不是这个域名或它的子域名 */
const underDomain = (host: string, domain: string) => host === domain || host.endsWith('.' + domain)
const anyDomain = (host: string, list: string[] | undefined) => !!list?.some((d) => underDomain(host, d.toLowerCase()))

/** 大概的「同一网站」：IP 和一段的照原样，其余取最后两段 */
export function siteOf(host: string): string {
  if (!host || /^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.')) return host
  return host.split('.').slice(-2).join('.')
}

/** 检查一条规则写得对不对，编好判断函数；不对时抛出原因（和 Chrome 一样，整次更新不生效） */
export function compileRule(rule: unknown): CompiledRule {
  const r = rule as Rule
  if (!r || typeof r !== 'object') throw new Error('规则不是对象')
  if (!Number.isInteger(r.id) || r.id < 1) throw new Error(`规则 id 不对：${String((r as { id?: unknown }).id)}`)
  if (r.priority !== undefined && (!Number.isInteger(r.priority) || r.priority < 1)) throw new Error(`规则 ${r.id} 的 priority 不对`)
  if (!r.action || !TYPES.has(r.action.type)) throw new Error(`规则 ${r.id} 的 action.type 不对`)
  const c = r.condition ?? {}
  if (c.urlFilter !== undefined && c.regexFilter !== undefined) throw new Error(`规则 ${r.id} 不能同时有 urlFilter 和 regexFilter`)
  for (const t of [...(c.resourceTypes ?? []), ...(c.excludedResourceTypes ?? [])]) if (!RESOURCE_TYPES.has(t)) throw new Error(`规则 ${r.id} 的资源类型不对：${t}`)
  if (r.action.type === 'allowAllRequests' && c.resourceTypes?.some((t) => t !== 'main_frame' && t !== 'sub_frame')) throw new Error(`规则 ${r.id}：allowAllRequests 只能用在 main_frame、sub_frame`)
  if (r.action.type === 'redirect' && !r.action.redirect) throw new Error(`规则 ${r.id} 是 redirect 却没写去哪`)
  if (r.action.type === 'modifyHeaders' && !r.action.requestHeaders?.length && !r.action.responseHeaders?.length) throw new Error(`规则 ${r.id} 是 modifyHeaders 却没写改哪个头`)
  for (const h of [...(r.action.requestHeaders ?? []), ...(r.action.responseHeaders ?? [])]) {
    if (!h.header || !['set', 'append', 'remove'].includes(h.operation)) throw new Error(`规则 ${r.id} 改的头不对`)
    if (h.operation !== 'remove' && typeof h.value !== 'string') throw new Error(`规则 ${r.id} 改的头 ${h.header} 没给值`)
  }
  const cs = c.isUrlFilterCaseSensitive === true
  let re: RegExp | null = null
  try {
    if (c.regexFilter !== undefined) re = new RegExp(c.regexFilter, cs ? '' : 'i')
    else if (c.urlFilter !== undefined && c.urlFilter !== '') re = urlFilterToRegExp(c.urlFilter, cs)
  } catch {
    throw new Error(`规则 ${r.id} 的网址条件写得不对`)
  }
  const initiators = c.initiatorDomains ?? c.domains
  const excludedInitiators = c.excludedInitiatorDomains ?? c.excludedDomains
  const methods = c.requestMethods?.map((m) => m.toLowerCase())
  const excludedMethods = c.excludedRequestMethods?.map((m) => m.toLowerCase())
  const match = (p: Prepared): RegExpExecArray | true | null => {
    const req = p.req
    if (c.resourceTypes) {
      if (!c.resourceTypes.includes(req.type)) return null
    } else if (c.excludedResourceTypes) {
      if (c.excludedResourceTypes.includes(req.type)) return null
    } else if (req.type === 'main_frame') return null
    const m = req.method.toLowerCase()
    if (methods && !methods.includes(m)) return null
    if (excludedMethods?.includes(m)) return null
    if (c.tabIds && !c.tabIds.includes(req.tabId)) return null
    if (c.excludedTabIds?.includes(req.tabId)) return null
    const host = p.host
    if (c.requestDomains && !anyDomain(host, c.requestDomains)) return null
    if (anyDomain(host, c.excludedRequestDomains)) return null
    const ih = p.initiatorHost
    if (initiators && !(ih && anyDomain(ih, initiators))) return null
    if (ih && anyDomain(ih, excludedInitiators)) return null
    if (c.domainType) {
      // 没有发起方的（地址栏打开的）算同一网站
      const same = !ih || siteOf(ih) === siteOf(host)
      if ((c.domainType === 'firstParty') !== same) return null
    }
    if (!re) return true
    re.lastIndex = 0
    return re.exec(req.url)
  }
  return Object.assign({}, r, { match, test: (req: Request) => match(prepare(req)) })
}

/** 按一段字分桶时一段几个字（Chrome 的 url_pattern_index 也是 5） */
const N_GRAM = 5
/** 只用 ASCII 的一段字：toLowerCase 和正则的不分大小写在 ASCII 上一致，非 ASCII 的不一定 */
const ASCII_GRAM = /^[\x21-\x7e]+$/

/** urlFilter 里一定要原样出现在网址里的几段字（小写）：去掉开头的 || / |、结尾的 |，按 * 和 ^ 切开 */
export function urlFilterLiterals(filter: string): string[] {
  let f = filter
  if (f.startsWith('||')) f = f.slice(2)
  else if (f.startsWith('|')) f = f.slice(1)
  if (f.endsWith('|')) f = f.slice(0, -1)
  return f
    .split(/[*^]/)
    .filter(Boolean)
    .map((x) => x.toLowerCase())
}

function gramsOf(text: string): string[] {
  const out: string[] = []
  for (let i = 0; i + N_GRAM <= text.length; i++) {
    const g = text.slice(i, i + N_GRAM)
    if (ASCII_GRAM.test(g)) out.push(g)
  }
  return out
}

/** 一个插件那批规则的索引：candidates 给出这个请求可能对上的规则（在 rules 里的下标，从小到大） */
export interface RuleIndex {
  candidates(p: Prepared): number[]
}

export function indexRules(rules: { rule: CompiledRule }[]): RuleIndex {
  const byDomain = new Map<string, number[]>()
  const byGram = new Map<string, number[]>()
  const rest: number[] = []
  // 每条规则能用的几段字；先数每段字有几条规则用得上，每条挑最少见的那段
  const gramsOfRule: (string[] | null)[] = rules.map(({ rule }) => {
    const c = rule.condition ?? {}
    if ((c.requestDomains?.length && !c.requestDomains.includes('')) || c.urlFilter === undefined || c.urlFilter === '') return null
    const gs = [...new Set(urlFilterLiterals(c.urlFilter).flatMap(gramsOf))]
    return gs.length ? gs : null
  })
  const freq = new Map<string, number>()
  for (const gs of gramsOfRule) for (const g of gs ?? []) freq.set(g, (freq.get(g) ?? 0) + 1)
  const push = (m: Map<string, number[]>, k: string, i: number) => {
    const a = m.get(k)
    if (a) a.push(i)
    else m.set(k, [i])
  }
  rules.forEach(({ rule }, i) => {
    const domains = rule.condition?.requestDomains
    // 写了空域名的（网址解析不出域名时也算对上）不分桶，每次都比
    if (domains?.length && !domains.includes('')) {
      for (const d of new Set(domains.map((x) => x.toLowerCase()))) push(byDomain, d, i)
      return
    }
    const gs = gramsOfRule[i]
    if (!gs) return void rest.push(i)
    let best = gs[0]!
    for (const g of gs) if (freq.get(g)! < freq.get(best)!) best = g
    push(byGram, best, i)
  })
  return {
    candidates(p) {
      const out = rest.slice()
      // 域名和它的上级域名（a.b.com → a.b.com、b.com、com）
      for (let h = p.host; h; ) {
        const a = byDomain.get(h)
        if (a) for (const i of a) out.push(i)
        const dot = h.indexOf('.')
        h = dot === -1 ? '' : h.slice(dot + 1)
      }
      const seen = new Set<string>()
      const u = p.lowerUrl
      for (let i = 0; i + N_GRAM <= u.length; i++) {
        const g = u.slice(i, i + N_GRAM)
        if (seen.has(g)) continue
        seen.add(g)
        const a = byGram.get(g)
        if (a) for (const j of a) out.push(j)
      }
      // 照原来的先后（一条规则在几个域名桶里时只留一次）
      out.sort((a, b) => a - b)
      let n = 0
      for (let i = 0; i < out.length; i++) if (i === 0 || out[i] !== out[i - 1]) out[n++] = out[i]!
      out.length = n
      return out
    },
  }
}

/** 编好的规则 → 交回插件的那份（getDynamicRules 这类）：只留规则本身，判断函数（test、match）过不了 IPC */
export const ruleOf = ({ test: _t, match: _m, ...r }: CompiledRule): Rule => r

/** redirect 动作要去的网址；算不出来（regexSubstitution 没对上）时 null */
export function redirectTarget(rule: Rule, extensionId: string, req: Request, hit: RegExpExecArray | true): string | null {
  const r = rule.action.redirect!
  if (r.url) return r.url
  if (r.extensionPath) return `chrome-extension://${extensionId}${r.extensionPath.startsWith('/') ? '' : '/'}${r.extensionPath}`
  if (r.regexSubstitution !== undefined) {
    if (hit === true) return null
    // RE2 写法 \1 → 第 1 组，\0 → 整个对上的那段
    return req.url.slice(0, hit.index) + r.regexSubstitution.replace(/\\(\d)/g, (_m, d: string) => hit[Number(d)] ?? '') + req.url.slice(hit.index + hit[0].length)
  }
  if (r.transform) {
    const t = r.transform
    const u = new URL(req.url)
    if (t.scheme) u.protocol = t.scheme + ':'
    if (t.host) u.hostname = t.host
    if (t.port !== undefined) u.port = t.port
    if (t.path !== undefined) u.pathname = t.path
    if (t.query !== undefined) u.search = t.query
    if (t.fragment !== undefined) u.hash = t.fragment
    if (t.username !== undefined) u.username = t.username
    if (t.password !== undefined) u.password = t.password
    if (t.queryTransform) {
      for (const k of t.queryTransform.removeParams ?? []) u.searchParams.delete(k)
      for (const p of t.queryTransform.addOrReplaceParams ?? []) {
        if (p.replaceOnly && !u.searchParams.has(p.key)) continue
        u.searchParams.set(p.key, p.value)
      }
    }
    return u.toString()
  }
  return null
}

/** 所有插件的规则对这个请求的结果 */
export function decide(all: ExtRules[], req: Request): Outcome {
  const hits: { ext: ExtRules; rulesetId: string; rule: CompiledRule; hit: RegExpExecArray | true }[] = []
  const p = prepare(req)
  const reqExt = req.initiator?.startsWith('chrome-extension://') ? p.initiatorHost : null
  for (const ext of all) {
    // 别的插件发的请求不归这个插件管（Chrome 也不让一个插件拦另一个插件的请求）
    if (reqExt && reqExt !== ext.extensionId) continue
    let host: boolean | undefined
    const access = () => (host ??= ext.hostAccess(req.url) && (!req.initiator || req.initiator.startsWith('chrome-extension://') || ext.hostAccess(req.initiator)))
    const list = ext.index ? ext.index.candidates(p).map((i) => ext.rules[i]!) : ext.rules
    for (const { rulesetId, rule } of list) {
      const hit = rule.match(p)
      if (!hit) continue
      const t = rule.action.type
      const needsHost = t === 'redirect' || t === 'modifyHeaders' || (ext.needsHostForAll && t !== 'allow' && t !== 'allowAllRequests')
      if (needsHost && !access()) continue
      if (t === 'allowAllRequests' && req.type !== 'main_frame' && req.type !== 'sub_frame') continue
      hits.push({ ext, rulesetId, rule, hit })
    }
  }
  hits.sort((a, b) => (b.rule.priority ?? 1) - (a.rule.priority ?? 1) || RANK[b.rule.action.type] - RANK[a.rule.action.type])
  const out: Outcome = { requestHeaders: [], responseHeaders: [], matched: [] }
  const top = hits.find((h) => h.rule.action.type !== 'modifyHeaders')
  const note = (h: (typeof hits)[number]) => out.matched.push({ extensionId: h.ext.extensionId, rulesetId: h.rulesetId, ruleId: h.rule.id })
  if (top) {
    const t = top.rule.action.type
    if (t === 'block') {
      note(top)
      out.cancel = true
      return out
    }
    if (t === 'upgradeScheme' || t === 'redirect') {
      const to = t === 'upgradeScheme' ? (/^(http|ws):/i.test(req.url) ? req.url.replace(/^(http|ws):/i, (s) => (s.toLowerCase() === 'http:' ? 'https:' : 'wss:')) : null) : redirectTarget(top.rule, top.ext.extensionId, req, top.hit)
      if (to && to !== req.url) {
        note(top)
        out.redirectUrl = to
        return out
      }
    }
    if (t === 'allow' || t === 'allowAllRequests') note(top)
  }
  // 改头：不低于最高那条 allow 的才算
  const floor = top && (top.rule.action.type === 'allow' || top.rule.action.type === 'allowAllRequests') ? (top.rule.priority ?? 1) : 0
  for (const h of hits) {
    if (h.rule.action.type !== 'modifyHeaders' || (h.rule.priority ?? 1) < floor) continue
    note(h)
    for (const op of h.rule.action.requestHeaders ?? []) out.requestHeaders.push({ extensionId: h.ext.extensionId, op })
    for (const op of h.rule.action.responseHeaders ?? []) out.responseHeaders.push({ extensionId: h.ext.extensionId, op })
  }
  return out
}

/** 按顺序改头（先来的是 priority 大的）：一个头被 set / remove 过，后面的就不再动它；append 可以接着 append。headers 的键是小写的头名 */
export function applyHeaderOps(ops: HeaderInfo[], headers: Map<string, string[]>): void {
  const done = new Map<string, 'final' | 'append'>()
  for (const op of ops) {
    const k = op.header.toLowerCase()
    const state = done.get(k)
    if (state === 'final') continue
    if (op.operation === 'append') {
      headers.set(k, [...(headers.get(k) ?? []), op.value!])
      done.set(k, 'append')
      continue
    }
    if (state === 'append') continue
    if (op.operation === 'set') headers.set(k, [op.value!])
    else headers.delete(k)
    done.set(k, 'final')
  }
}

/** 插件的 host 权限（match pattern）对不对得上这个网址 */
export function hostPermits(patterns: string[], url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  const scheme = u.protocol.slice(0, -1)
  for (const p of patterns) {
    if (p === '<all_urls>') {
      if (['http', 'https', 'ws', 'wss', 'ftp', 'file'].includes(scheme)) return true
      continue
    }
    const m = /^(\*|[a-z][a-z0-9+.-]*):\/\/([^/]*)(\/.*)?$/i.exec(p)
    if (!m) continue
    const [, ps = '', ph = '', pp = '/*'] = m
    if (ps === '*' ? !['http', 'https', 'ws', 'wss'].includes(scheme) : ps.toLowerCase() !== scheme) continue
    const host = u.hostname.toLowerCase()
    const want = ph.replace(/:\d+$|:\*$/, '').toLowerCase()
    if (want !== '*' && !(want.startsWith('*.') ? underDomain(host, want.slice(2)) : host === want)) continue
    if (!new RegExp('^' + pp.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(u.pathname + u.search)) continue
    return true
  }
  return false
}
