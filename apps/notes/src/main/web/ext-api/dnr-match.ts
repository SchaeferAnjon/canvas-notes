/**
 * declarativeNetRequest 的规则怎么对上一个请求、对上了怎么办（只算，不碰网络；declarative-net-request.ts 拿它去改请求）。
 * 照 Chrome 的说明写（developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest）：
 * - 条件：urlFilter（||、|、*、^）、regexFilter、requestDomains / excludedRequestDomains、initiatorDomains / excludedInitiatorDomains、
 *   domainType（同一网站 / 别的网站）、resourceTypes / excludedResourceTypes、requestMethods / excludedRequestMethods、tabIds / excludedTabIds、
 *   isUrlFilterCaseSensitive。
 * - 动作：block、allow、allowAllRequests（整页、框架的网页对上了，这个框架和它里面的框架发的请求都按这条的优先级放行，见 FrameAllow）、upgradeScheme、redirect（url、extensionPath、transform、regexSubstitution）、
 *   modifyHeaders（请求头、响应头的 set / append / remove）。
 * - 先后：一个插件里 priority 大的先，同样大时 allow > allowAllRequests > block > upgradeScheme > redirect；插件之间拦 > 跳转 > 放行，
 *   一样时后装的说了算；modifyHeaders 只用优先级高于本插件那条放行的；同一个头谁先动谁说了算（decide、applyHeaderOps 照 Chrome 的源码）。
 * 不一样的地方：「同一网站」按网址最后两段算（没有公共后缀表，example.co.uk 会当成 co.uk）；regexFilter 用 JS 的正则写法（不是 RE2 的），
 * 但尽量走 V8 不回溯的引擎（compileRegexFilter）。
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
  /** 发请求的框架和它上面几层框架的网页对上过的 allowAllRequests（每个插件优先级最高的那条），见 decide */
  frameAllow?: FrameAllow[]
}

/** 一个框架的网页对上的 allowAllRequests：这个框架和它里面的框架发的请求都按这条的优先级放行 */
export interface FrameAllow {
  extensionId: string
  rulesetId: string
  rule: CompiledRule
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
  /** 只把 ASCII 字母变小写的网址（lowerAscii）：不分大小写的 urlFilter、索引都用它 */
  lowerUrl: string
}

export function prepare(req: Request): Prepared {
  return { req, host: hostOf(req.url), initiatorHost: req.initiator ? hostOf(req.initiator) : '', lowerUrl: lowerAscii(req.url) }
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
  /** 整页、框架的请求：每个插件对上的优先级最高的 allowAllRequests（这个框架以后发的请求按它放行）；没有就不写 */
  allowAll?: FrameAllow[]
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

/**
 * urlFilter 的判定，照 Chrome 的 url_pattern_index（url_pattern.cc 的 IsCaseSensitiveMatch、fuzzy_pattern_matching.cc）一步一步来，不用正则：
 * - 按 * 切成几段（空的段不算），开头、末尾是 * 的不用对齐；
 * - 第一段：| 开头要对齐网址开头，|| 开头要对齐主机名（不含用户名、端口）的开头或主机名里一个点的后面，且整段从主机名里起头；
 * - 中间的段从左往右各找最左边的一处，接着往后找下一段；
 * - 最后一段：| 结尾要对齐网址末尾；最后一段末尾的那一个 ^ 还可以落在网址末尾不占字（别处的 ^ 只认分隔符）。
 * ^ 认的分隔符：ASCII 里字母数字和 _-.% 以外的字（网址里的 ^ 也算），非 ASCII 的字不算。
 * 不分大小写时规则和网址都只把 ASCII 字母变小写（Chrome 的 ToLowerASCII）。
 * 每一段先用 indexOf 找里面的一截截原样的字，几截对不齐就跳到对得齐的地方，所以和网址长度成正比；以前编成会回溯的 JS 正则，
 * 几万字的打点网址一条规则要几秒（task-16jb3）。test/dnr-match.test.ts 拿逐字照搬 url_pattern.cc 的写法当对照。
 */
export type UrlFilterTest = (url: string, lower?: string) => boolean

/** 只把 ASCII 大写字母变小写，长度不变（Chrome 的 base::ToLowerASCII） */
export function lowerAscii(s: string): string {
  return /[A-Z]/.test(s) ? s.replace(/[A-Z]+/g, (m) => m.toLowerCase()) : s
}

const CARET = 0x5e
/** ^ 能对上的字（Chrome 的 IsSeparator）：ASCII 里字母数字和 _-.% 以外的（^ 自己也算），非 ASCII 的不算 */
const isSeparator = (c: number) => c < 0x80 && !((c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || c === 0x5f || c === 0x2d || c === 0x2e || c === 0x25)

/** 两个 * 之间的一段：text 原样（不分大小写时已变小写），runs 是里面一截截不含 ^ 的字和它们在段里的位置（长的在前） */
interface Piece {
  text: string
  runs: { s: string; at: number }[]
}

function pieceOf(text: string): Piece {
  const runs = [...text.matchAll(/[^^]+/g)].map((m) => ({ s: m[0], at: m.index })).sort((a, b) => b.s.length - a.s.length)
  return { text, runs }
}

/** 这一段从 s 开始整段对得上吗（Chrome 的 StartsWithFuzzy：^ 一定占一个分隔符） */
function matchAt(u: string, s: number, text: string): boolean {
  if (s < 0 || s + text.length > u.length) return false
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    const t = u.charCodeAt(s + i)
    if (t !== c && !(c === CARET && isSeparator(t))) return false
  }
  return true
}

/**
 * 从 from 起往右找这一段最左边的起点（Chrome 的 FindFuzzy / find）；没有 -1。
 * 段里每一截原样的字各用 indexOf 找下一处，几截对不齐就把起点跳到对得齐的地方（每截只往右找，不回头），都对齐了再核对 ^
 */
function findStart(u: string, from: number, pc: Piece): number {
  const { text, runs } = pc
  if (!text.length) return from <= u.length ? from : -1
  if (!runs.length) {
    // 全是 ^：找连着 text.length 个分隔符的第一处
    let start = from
    for (let i = from; i < u.length; i++) {
      if (!isSeparator(u.charCodeAt(i))) start = i + 1
      else if (i - start + 1 === text.length) return start
    }
    return -1
  }
  const next = runs.map(() => -1)
  let s = from
  for (;;) {
    if (s + text.length > u.length) return -1
    let jumped = false
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i]!
      const want = s + r.at
      if (next[i]! < want) {
        next[i] = u.indexOf(r.s, want)
        if (next[i] === -1) return -1
      }
      if (next[i]! > want) {
        s = next[i]! - r.at
        jumped = true
        break
      }
    }
    if (jumped) continue
    if (matchAt(u, s, text)) return s
    s++
  }
}

/** 网址的主机名在哪一段（Chrome 的 url.parsed.host）：「协议://」后面、到第一个 / ? # 为止那一段里，去掉「用户名@」和「:端口」；没有就是 null */
export function hostRange(u: string): { start: number; end: number } | null {
  const colon = u.indexOf(':')
  if (colon < 1 || u.charCodeAt(colon + 1) !== 0x2f || u.charCodeAt(colon + 2) !== 0x2f) return null
  let end = colon + 3
  while (end < u.length) {
    const c = u.charCodeAt(end)
    if (c === 0x2f || c === 0x3f || c === 0x23) break
    end++
  }
  const at = u.lastIndexOf('@', end - 1)
  const start = at >= colon + 3 ? at + 1 : colon + 3
  let hostEnd = end
  if (u.charCodeAt(start) === 0x5b) {
    // [IPv6]
    const close = u.indexOf(']', start)
    hostEnd = close !== -1 && close < end ? close + 1 : end
  } else {
    const port = u.indexOf(':', start)
    if (port !== -1 && port < end) hostEnd = port
  }
  return hostEnd > start ? { start, end: hostEnd } : null
}

type Host = { start: number; end: number } | null
type Anchor = 'none' | 'boundary' | 'subdomain'

/** Chrome 的 IsSubdomainAnchored：主机名开头，或主机名里一个点的后面 */
const subdomainAnchored = (u: string, host: { start: number; end: number }, pos: number) => pos === host.start || (pos > host.start && pos <= host.end && u.charCodeAt(pos - 1) === 0x2e)

/** Chrome 的 FindSubdomainAnchoredSubpattern：最左边一处起点对齐了域名边界的；起点不能过了主机名末尾 */
function findSubdomainAnchored(u: string, host: { start: number; end: number }, pc: Piece): number {
  for (let pos = host.start; pos <= host.end; pos++) {
    pos = findStart(u, pos, pc)
    if (pos === -1 || pos > host.end) return -1
    if (subdomainAnchored(u, host, pos)) return pos
  }
  return -1
}

/** Chrome 的 DoesTextMatchLastSubpatternInternal：网址从 from 起的那一截（text）和最后一段比，^ 不能落在末尾 */
function lastInternal(left: Anchor, right: 'none' | 'boundary', u: string, from: number, host: Host, pc: Piece): boolean {
  const n = pc.text.length
  if (left === 'none') return right === 'none' ? findStart(u, from, pc) !== -1 : u.length - n >= from && matchAt(u, u.length - n, pc.text)
  if (left === 'boundary') return right === 'none' ? matchAt(u, from, pc.text) : u.length - from === n && matchAt(u, from, pc.text)
  if (!host) return false
  if (right === 'none') return findSubdomainAnchored(u, host, pc) !== -1
  return u.length >= n && subdomainAnchored(u, host, u.length - n) && matchAt(u, u.length - n, pc.text)
}

/** Chrome 的 DoesTextMatchLastSubpattern：最后一段末尾是 ^ 时，去掉这一个 ^ 再要求对齐网址末尾也算 */
function lastMatches(left: Anchor, right: 'none' | 'boundary', u: string, from: number, host: Host, pc: Piece, trimmed: Piece | null): boolean {
  if (lastInternal(left, right, u, from, host, pc)) return true
  return !!trimmed && lastInternal(left, 'boundary', u, from, host, trimmed)
}

/** urlFilter 照 Chrome 的写法拆开：开头的 | / ||、结尾的 |（UrlFilterParser） */
function parseUrlFilter(filter: string): { left: Anchor; right: 'none' | 'boundary'; body: string } {
  let i = 0
  let left: Anchor = 'none'
  if (filter[i] === '|') {
    i++
    left = 'boundary'
    if (filter[i] === '|') {
      i++
      left = 'subdomain'
    }
  }
  let end = filter.length
  let right: 'none' | 'boundary' = 'none'
  if (end > i && end > 0 && filter[end - 1] === '|') {
    end--
    right = 'boundary'
  }
  return { left, right, body: filter.slice(i, end) }
}

/** urlFilter 写得对不对（Chrome 装插件时一样查）：不能是空的、只能是 ASCII、|| 后面不能紧跟 * */
export function urlFilterError(filter: string): string | null {
  if (filter === '') return 'urlFilter 不能是空的'
  if (!/^[\x00-\x7f]*$/.test(filter)) return 'urlFilter 只能是 ASCII'
  const { left, body } = parseUrlFilter(filter)
  if (left === 'subdomain' && body.startsWith('*')) return 'urlFilter 不能以 ||* 开头'
  return null
}

/** 编好一条 urlFilter（先过 urlFilterError）。lower 是 lowerAscii(url)，一个请求算一次交进来 */
export function compileUrlFilter(filter: string, caseSensitive = false): UrlFilterTest {
  const parsed = parseUrlFilter(filter)
  const body = caseSensitive ? parsed.body : lowerAscii(parsed.body)
  // Chrome 的 MatchesUrl：开头、末尾是 * 的不用对齐
  const left: Anchor = body.startsWith('*') ? 'none' : parsed.left
  const right = body.endsWith('*') ? 'none' : parsed.right
  const pieces = body.split('*').filter(Boolean).map(pieceOf)
  const n = pieces.length
  const last = pieces[n - 1]
  const trimmed = last && last.text.endsWith('^') ? pieceOf(last.text.slice(0, -1)) : null
  return (url, lower) => {
    const u = caseSensitive ? url : (lower ?? lowerAscii(url))
    if (!n) return left === 'none' || right === 'none'
    const host = left === 'subdomain' ? hostRange(url) : null
    if (n === 1) return lastMatches(left, right, u, 0, host, pieces[0]!, trimmed)
    let pos = 0
    let i = 0
    if (left === 'boundary') {
      if (!matchAt(u, 0, pieces[0]!.text)) return false
      pos = pieces[0]!.text.length
      i = 1
    } else if (left === 'subdomain') {
      if (!host) return false
      const s = findSubdomainAnchored(u, host, pieces[0]!)
      if (s === -1) return false
      pos = s + pieces[0]!.text.length
      i = 1
    }
    for (; i < n - 1; i++) {
      const s = findStart(u, pos, pieces[i]!)
      if (s === -1) return false
      pos = s + pieces[i]!.text.length
    }
    return lastMatches('none', right, u, pos, null, last!, trimmed)
  }
}

/**
 * regexFilter（插件自己写的正则）。Chrome 用 RE2，不回溯；JS 的正则会回溯，像 ^https?:\/\/.*\/.*sw[0-9._].* 这种碰到几万字、斜杠很多的网址要几百毫秒。
 * 所以先用 V8 自带的不回溯引擎（正则带 l 标记，要开 --enable-experimental-regexp-engine），时间和网址长度成正比：
 * - 它不认 i（不分大小写），不分大小写的规则先改写（caseClosed）：字母都写成大小写两样都认，再拿去比网址。只在网址全是 ASCII 时用它
 *   （Chromium 交来的网址都编过码，几乎总是）；ASCII 网址上改写后的和原来带 i 的对上的位置、分组一模一样（非 ASCII 的字在 i 下也对不上 ASCII 字）。
 * - 它不支持的写法（反向引用、前后断言这类）、改写不了的，和网址里有非 ASCII 字时，照旧用会回溯的正则。
 */
export type RegexFilter = (url: string) => RegExpExecArray | null

let linearOn = false
/** 打开 V8 的不回溯引擎（只是让带 l 标记的正则能编；别的正则不受影响）。主进程、测试里第一次编 regexFilter 时开一次 */
function linearEngine(): boolean {
  if (!linearOn) {
    try {
      ;(process as unknown as { getBuiltinModule(n: string): typeof import('node:v8') }).getBuiltinModule('node:v8').setFlagsFromString('--enable-experimental-regexp-engine')
      new RegExp('a', 'l')
      linearOn = true
    } catch {
      return false
    }
  }
  return true
}

const isAsciiLetter = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
const otherCase = (c: string) => (c >= 'a' ? c.toUpperCase() : c.toLowerCase())
const hexChar = (h: string) => String.fromCharCode(parseInt(h, 16))

/**
 * 不分大小写的正则改写成分大小写的：字母 a 写成 [aA]，字符集合里补上字母的另一种写法（[a-f] → [a-fA-F]）。
 * 只认常见写法；碰到拿不准的（\1 这种引用、\q 这种字母转义、(?i: 这类）交回 null，调用的就用原来的正则
 */
export function caseClosed(src: string): string | null {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]!
    if (c === '\\') {
      const d = src[i + 1]
      if (d === undefined) return null
      if ('dDwWsSbBfnrtv'.includes(d) || (d === '0' && !/[0-9]/.test(src[i + 2] ?? ''))) {
        out += c + d
        i += 2
      } else if (d === 'x' && /^[0-9a-fA-F]{2}$/.test(src.slice(i + 2, i + 4))) {
        const ch = hexChar(src.slice(i + 2, i + 4))
        out += isAsciiLetter(ch) ? `[${ch}${otherCase(ch)}]` : src.slice(i, i + 4)
        i += 4
      } else if (d === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
        const ch = hexChar(src.slice(i + 2, i + 6))
        out += isAsciiLetter(ch) ? `[${ch}${otherCase(ch)}]` : src.slice(i, i + 6)
        i += 6
      } else if (isAsciiLetter(d) || /[0-9]/.test(d)) return null
      else {
        out += c + d
        i += 2
      }
    } else if (c === '[') {
      const cls = closeClass(src, i)
      if (!cls) return null
      out += cls.text
      i = cls.end
    } else if (c === '(') {
      if (src[i + 1] !== '?') {
        out += c
        i++
      } else {
        const m = /^\(\?(?::|=|!|<=|<!|<[A-Za-z_$][\w$]*>)/.exec(src.slice(i))
        if (!m) return null
        out += m[0]
        i += m[0].length
      }
    } else if (c === '{') {
      const m = /^\{\d+(?:,\d*)?\}/.exec(src.slice(i))
      out += m ? m[0] : c
      i += m ? m[0].length : 1
    } else {
      out += isAsciiLetter(c) ? `[${c}${otherCase(c)}]` : c
      i++
    }
  }
  return out
}

/** 一个字符集合 [...]：原样留着，后面补上字母的另一种写法；交回改好的和 ] 后面的位置 */
function closeClass(src: string, from: number): { text: string; end: number } | null {
  let i = from + 1
  let body = ''
  if (src[i] === '^') i++
  const head = src.slice(from, i)
  /** 集合里的一个个字（转义解开）；\d 这类集合是 null */
  const items: (string | null)[] = []
  const raw: number[] = []
  while (i < src.length && src[i] !== ']') {
    const start = i
    let ch: string | null
    if (src[i] === '\\') {
      const d = src[i + 1]
      if (d === undefined) return null
      if ('dDwWsS'.includes(d)) (ch = null), (i += 2)
      else if (d === 'b') (ch = '\b'), (i += 2)
      else if ('fnrtv'.includes(d)) (ch = { f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }[d]!), (i += 2)
      else if (d === 'x' && /^[0-9a-fA-F]{2}$/.test(src.slice(i + 2, i + 4))) (ch = hexChar(src.slice(i + 2, i + 4))), (i += 4)
      else if (d === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) (ch = hexChar(src.slice(i + 2, i + 6))), (i += 6)
      else if (isAsciiLetter(d) || /[0-9]/.test(d)) return null
      else (ch = d), (i += 2)
    } else (ch = src[i]!), i++
    body += src.slice(start, i)
    items.push(ch)
    raw.push(start)
  }
  if (i >= src.length) return null
  // 补上的：单个字母的另一种写法，范围和 A-Z、a-z 重叠那段的另一种写法
  const extra = new Set<string>()
  const esc = (ch: string) => '\\x' + ch.charCodeAt(0).toString(16).padStart(2, '0')
  for (let k = 0; k < items.length; k++) {
    const a = items[k] as string | null
    if (items[k + 1] === '-' && src[raw[k + 1]!] === '-' && k + 2 < items.length) {
      const b = items[k + 2] as string | null
      if (a === null || b === null) return null
      for (const [lo, hi] of [
        ['A', 'Z'],
        ['a', 'z'],
      ] as const) {
        const x = a > lo ? a : lo
        const y = b < hi ? b : hi
        if (x <= y) extra.add(`${esc(otherCase(x))}-${esc(otherCase(y))}`)
      }
      k += 2
    } else if (a !== null && isAsciiLetter(a)) extra.add(esc(otherCase(a)))
  }
  // 原来以 - 结尾的，接上补的会变成范围：把那个 - 转义
  if (items.length && items.at(-1) === '-' && src[raw.at(-1)!] === '-') body = body.slice(0, -1) + '\\-'
  return { text: head + body + [...extra].join('') + ']', end: i + 1 }
}

const ASCII = /^[\x00-\x7f]*$/
let lastUrl = ''
let lastAscii = true

export function compileRegexFilter(src: string, caseSensitive: boolean): RegexFilter {
  const back = new RegExp(src, caseSensitive ? '' : 'i')
  let lin: RegExp | null = null
  if (linearEngine()) {
    const s = caseSensitive ? src : caseClosed(src)
    try {
      if (s !== null) lin = new RegExp(s, 'l')
    } catch {
      // 不回溯引擎不支持的写法（反向引用、前后断言这类）
    }
  }
  if (!lin) return (url) => back.exec(url)
  const l = lin
  return (url) => {
    if (url !== lastUrl) (lastUrl = url), (lastAscii = ASCII.test(url))
    return (lastAscii ? l : back).exec(url)
  }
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
    if (h.operation === 'remove' && h.value !== undefined) throw new Error(`规则 ${r.id} 删除 ${h.header} 不能带值`)
  }
  // Chrome：请求头只有几个能 append
  for (const h of r.action.requestHeaders ?? []) if (h.operation === 'append' && !Object.hasOwn(REQUEST_HEADER_APPEND, h.header.toLowerCase())) throw new Error(`规则 ${r.id}：请求头 ${h.header} 不能 append`)
  if (r.action.redirect?.regexSubstitution !== undefined && c.regexFilter === undefined) throw new Error(`规则 ${r.id} 用了 regexSubstitution 却没有 regexFilter`)
  const cs = c.isUrlFilterCaseSensitive === true
  let re: RegexFilter | null = null
  let uf: UrlFilterTest | null = null
  if (c.urlFilter !== undefined) {
    const why = urlFilterError(c.urlFilter)
    if (why) throw new Error(`规则 ${r.id}：${why}`)
  }
  try {
    if (c.regexFilter !== undefined) re = compileRegexFilter(c.regexFilter, cs)
    else if (c.urlFilter !== undefined) uf = compileUrlFilter(c.urlFilter, cs)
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
    if (uf) return uf(req.url, p.lowerUrl) || null
    if (!re) return true
    return re(req.url)
  }
  return Object.assign({}, r, { match, test: (req: Request) => match(prepare(req)) })
}

/** 按一段字分桶时一段几个字（Chrome 的 url_pattern_index 也是 5） */
const N_GRAM = 5
/** 只用 ASCII 的一段字（规则和网址都只把 ASCII 字母变小写，非 ASCII 的一段字不拿来分桶） */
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
    .map(lowerAscii)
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

type Hit = { ext: ExtRules; rulesetId: string; rule: CompiledRule; hit: RegExpExecArray | true; inherited?: true }
/** 一个插件里两条规则谁先（Chrome 的 index_priority）：priority 大的先，同样大时 allow > allowAllRequests > block > upgradeScheme > redirect > modifyHeaders */
const before = (a: Hit, b: Hit) => (b.rule.priority ?? 1) - (a.rule.priority ?? 1) || RANK[b.rule.action.type] - RANK[a.rule.action.type]
/** 插件之间比谁说了算（Chrome RulesetManager::GetAction 的 action_priority）：拦 > 跳转、升级 https > 放行 */
const CROSS: Record<Rule['action']['type'], number> = { block: 3, redirect: 2, upgradeScheme: 2, allow: 1, allowAllRequests: 1, modifyHeaders: 0 }
const isAllow = (h: Hit) => h.rule.action.type === 'allow' || h.rule.action.type === 'allowAllRequests'

/**
 * 所有插件的规则对这个请求的结果，照 Chrome（ruleset_manager.cc、composite_matcher.cc）：
 * - 每个插件各算各的：每个规则集（静态的一个个、动态、会话）拿优先级最高的那条；它做不成（升级 https 但网址不是 http、跳转算不出去处、
 *   要 host 权限却没有）这个规则集就不出结果，不往下找。框架上记着的 allowAllRequests 也算一条。插件的结果是这几条里优先级最高的。
 * - 插件之间：任何一个插件要拦就拦，其次跳转（升级 https 算跳转），再次放行；一样时后装的插件说了算。一个插件的放行盖不过另一个插件的拦截。
 * - 拦了、跳转了就到此为止；不然改头：每个插件优先级高于它自己那条放行的 modifyHeaders，插件按后装的在前、插件里按优先级从高到低排好，
 *   applyHeaderOps 照这个顺序改。有改头时记下的是改头的规则，没有时记下放行的那条。
 * all 里同一个插件的几份（几个规则集）挨着放，插件按装的先后排（declarative-net-request.ts 的 all）
 */
export function decide(all: ExtRules[], req: Request): Outcome {
  const p = prepare(req)
  const reqExt = req.initiator?.startsWith('chrome-extension://') ? p.initiatorHost : null
  const byExt = new Map<string, ExtRules[]>()
  for (const ext of all) {
    // 别的插件发的请求不归这个插件管（Chrome 也不让一个插件拦另一个插件的请求）
    if (reqExt && reqExt !== ext.extensionId) continue
    const list = byExt.get(ext.extensionId)
    if (list) list.push(ext)
    else byExt.set(ext.extensionId, [ext])
  }
  const out: Outcome = { requestHeaders: [], responseHeaders: [], matched: [] }
  const frame = req.type === 'main_frame' || req.type === 'sub_frame'
  const allowAll: FrameAllow[] = []
  let final: { h: Hit; to?: string } | undefined
  const mods: Hit[] = []
  // 后装的在前
  for (const views of [...byExt.values()].reverse()) {
    const id = views[0]!.extensionId
    let host: boolean | undefined
    const access = () => (host ??= views[0]!.hostAccess(req.url) && (!req.initiator || req.initiator.startsWith('chrome-extension://') || views[0]!.hostAccess(req.initiator)))
    // 只有 declarativeNetRequestWithHostAccess 的插件：没有这个网址的权限，整个插件都不算（Chrome 不评估它的规则）
    if (views[0]!.needsHostForAll && !access()) continue
    const hits: Hit[] = []
    for (const ext of views) {
      const list = ext.index ? ext.index.candidates(p).map((i) => ext.rules[i]!) : ext.rules
      for (const { rulesetId, rule } of list) {
        const hit = rule.match(p)
        if (!hit) continue
        if (rule.action.type === 'allowAllRequests' && !frame) continue
        hits.push({ ext, rulesetId, rule, hit })
      }
    }
    // 整页、框架的请求：这个插件对上的优先级最高的 allowAllRequests，软件按框架记着（以后这个框架里的请求按它放行）
    if (frame) {
      const best = hits.filter((h) => h.rule.action.type === 'allowAllRequests').sort(before)[0]
      if (best) allowAll.push({ extensionId: id, rulesetId: best.rulesetId, rule: best.rule })
    }
    // 每个规则集的头一条（改头另算）
    const tops = new Map<string, Hit>()
    for (const h of hits) {
      if (h.rule.action.type === 'modifyHeaders') continue
      const cur = tops.get(h.rulesetId)
      if (!cur || before(h, cur) < 0) tops.set(h.rulesetId, h)
    }
    const candidates: { h: Hit; to?: string }[] = []
    // 框架（或上面几层框架）的网页对上过这个插件的 allowAllRequests：这个请求也按那条的优先级放行
    for (const fa of req.frameAllow ?? []) if (fa.extensionId === id) candidates.push({ h: { ext: views[0]!, rulesetId: fa.rulesetId, rule: fa.rule, hit: true, inherited: true } })
    for (const h of tops.values()) {
      const t = h.rule.action.type
      if (t === 'upgradeScheme') {
        // Chrome 只把 http 升级成 https（ws 不升级）
        if (/^http:/i.test(req.url)) candidates.push({ h, to: 'https:' + req.url.slice(5) })
      } else if (t === 'redirect') {
        const to = redirectTarget(h.rule, id, req, h.hit)
        if (to && to !== req.url) candidates.push({ h, to })
      } else candidates.push({ h })
    }
    candidates.sort((a, b) => before(a.h, b.h))
    // 跳转要 host 权限：没有的话这个插件这次不出结果（也不让给它优先级低的规则，Chrome 一样）
    const mine = candidates[0] && !(candidates[0].h.rule.action.type === 'redirect' && !access()) ? candidates[0] : undefined
    if (mine && CROSS[mine.h.rule.action.type] > (final ? CROSS[final.h.rule.action.type] : 0)) final = mine
    // 改头：要 host 权限；优先级要高于这个插件自己那条最高的放行
    if (!access()) continue
    const allow = candidates.find((c) => isAllow(c.h))
    const floor = allow ? (allow.h.rule.priority ?? 1) : 0
    mods.push(...hits.filter((h) => h.rule.action.type === 'modifyHeaders' && (h.rule.priority ?? 1) > floor).sort(before))
  }
  if (allowAll.length) out.allowAll = allowAll
  const note = (h: Hit) => out.matched.push({ extensionId: h.ext.extensionId, rulesetId: h.rulesetId, ruleId: h.rule.id })
  if (final && !isAllow(final.h)) {
    note(final.h)
    if (final.h.rule.action.type === 'block') out.cancel = true
    else out.redirectUrl = final.to!
    return out
  }
  if (mods.length) {
    for (const h of mods) {
      note(h)
      for (const op of h.rule.action.requestHeaders ?? []) out.requestHeaders.push({ extensionId: h.ext.extensionId, op })
      for (const op of h.rule.action.responseHeaders ?? []) out.responseHeaders.push({ extensionId: h.ext.extensionId, op })
    }
  } else if (final) note(final.h)
  return out
}

/** 请求头能 append 的几个和接在后面用的分隔（Chrome 的 kDNRRequestHeaderAppendAllowList）；别的请求头只能 set、remove */
export const REQUEST_HEADER_APPEND: Record<string, string> = {
  accept: ', ',
  'accept-encoding': ', ',
  'accept-language': ', ',
  'access-control-request-headers': ', ',
  'cache-control': ', ',
  connection: ', ',
  'content-language': ', ',
  cookie: '; ',
  forwarded: ', ',
  'if-match': ', ',
  'if-none-match': ', ',
  'keep-alive': ', ',
  range: ', ',
  te: ', ',
  trailer: '',
  'transfer-encoding': ', ',
  upgrade: ', ',
  'user-agent': ' ',
  via: ', ',
  'want-digest': ', ',
  'x-forwarded-for': ', ',
}

/**
 * 按 decide 排好的顺序改头（Chrome 的 ModifyRequestHeadersForAction / ModifyResponseHeadersForAction）。同一个头第一个动它的说了算：
 * 先 remove 的，后面谁都不能再动；先 append 的，后面只能接着 append（哪个插件都行）；先 set 的，后面只有同一个插件的 append 能接上。
 * headers 的键是小写的头名，值是这个头的几个值（请求头最后用 REQUEST_HEADER_APPEND 的分隔接起来，响应头一个值一行）
 */
export function applyHeaderOps(ops: { extensionId: string; op: HeaderInfo }[], headers: Map<string, string[]>): void {
  const first = new Map<string, { extensionId: string; operation: HeaderInfo['operation'] }>()
  for (const { extensionId, op } of ops) {
    const k = op.header.toLowerCase()
    const f = first.get(k)
    if (f) {
      const ok = f.operation === 'append' ? op.operation === 'append' : f.operation === 'set' ? f.extensionId === extensionId && op.operation === 'append' : false
      if (!ok) continue
    } else first.set(k, { extensionId, operation: op.operation })
    if (op.operation === 'append') headers.set(k, [...(headers.get(k) ?? []), op.value!])
    else if (op.operation === 'set') headers.set(k, [op.value!])
    else headers.delete(k)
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
