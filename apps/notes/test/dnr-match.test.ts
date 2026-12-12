import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyHeaderOps, caseClosed, type HeaderInfo, REQUEST_HEADER_APPEND, compileRegexFilter, compileRule, compileUrlFilter, type CompiledRule, decide, type ExtRules, hostPermits, hostRange, indexRules, type Outcome, prepare, ruleOf, type Request, type ResourceType, type Rule, urlFilterError, urlFilterLiterals, lowerAscii } from '../src/main/web/ext-api/dnr-match'

const req = (url: string, more: Partial<Request> = {}): Request => ({ url, method: 'get', type: 'xmlhttprequest', tabId: 5, ...more })
const ext = (rules: Rule[], o: Partial<ExtRules> = {}): ExtRules => ({
  extensionId: 'a'.repeat(32),
  hostAccess: () => true,
  needsHostForAll: false,
  rules: rules.map((r) => ({ rulesetId: '_dynamic', rule: compileRule(r) })),
  ...o,
})

/**
 * Chrome 的 url_pattern.cc（IsCaseSensitiveMatch、DoesTextMatchLastSubpattern、FindSubdomainAnchoredSubpattern）和
 * fuzzy_pattern_matching.cc 逐字照搬，不管快慢（每段都从头一个个字比），拿来当新写法的对照。主机名的位置用 hostRange
 */
function chromeUrlFilter(filter: string, url: string, caseSensitive = false): boolean {
  const isSep = (c: string) => c === '^' || (c.charCodeAt(0) < 0x80 && !/[0-9A-Za-z_\-.%]/.test(c))
  const startsFuzzy = (text: string, sub: string) => sub.length <= text.length && [...sub].every((c, i) => text[i] === c || (c === '^' && isSep(text[i]!)))
  const endsFuzzy = (text: string, sub: string) => sub.length <= text.length && startsFuzzy(text.slice(text.length - sub.length), sub)
  const find = (text: string, sub: string, from = 0) => {
    for (let i = from; i + sub.length <= text.length; i++) if (startsFuzzy(text.slice(i), sub)) return i
    return -1
  }
  // UrlFilterParser
  let i = 0
  let left: 'none' | 'boundary' | 'subdomain' = 'none'
  if (filter[i] === '|') {
    i++
    left = 'boundary'
    if (filter[i] === '|') (i++, (left = 'subdomain'))
  }
  let end = filter.length
  let right: 'none' | 'boundary' = 'none'
  if (end > i && filter[end - 1] === '|') (end--, (right = 'boundary'))
  let pattern = filter.slice(i, end)
  if (!caseSensitive) pattern = lowerAscii(pattern)
  const spec = caseSensitive ? url : lowerAscii(url)
  const h = hostRange(url)
  const host = h ?? { start: 0, end: 0 }
  const anchored = (pos: number) => pos === host.start || (pos > host.start && pos <= host.end && spec[pos - 1] === '.')
  const findSub = (sub: string) => {
    for (let pos = host.start; pos <= host.end; pos++) {
      pos = find(spec.slice(0, host.end + sub.length), sub, pos)
      if (pos === -1 || anchored(pos)) return pos
      pos = spec.slice(0, host.end).indexOf('.', pos)
      if (pos === -1) break
    }
    return -1
  }
  const lastInternal = (l: typeof left, r: typeof right, text: string, hasHost: boolean, sub: string): boolean => {
    if (l === 'none' && r === 'none') return find(text, sub) !== -1
    if (l === 'none') return endsFuzzy(text, sub)
    if (l === 'boundary' && r === 'none') return startsFuzzy(text, sub)
    if (l === 'boundary') return text.length === sub.length && startsFuzzy(text, sub)
    if (r === 'none') return hasHost && findSub(sub) !== -1
    return hasHost && text.length >= sub.length && anchored(text.length - sub.length) && endsFuzzy(text, sub)
  }
  const last = (l: typeof left, r: typeof right, text: string, hasHost: boolean, sub: string) =>
    lastInternal(l, r, text, hasHost, sub) || (sub.endsWith('^') && lastInternal(l, 'boundary', text, hasHost, sub.slice(0, -1)))
  // MatchesUrl
  if (pattern.startsWith('*')) left = 'none'
  if (pattern.endsWith('*')) right = 'none'
  const subs = pattern.split('*').filter(Boolean)
  if (!subs.length) return left === 'none' || right === 'none'
  if (subs.length === 1) return last(left, right, spec, !!h, subs[0]!)
  let text = spec
  let k = 0
  if (left === 'boundary') {
    if (!startsFuzzy(spec, subs[0]!)) return false
    text = text.slice(subs[0]!.length)
    k = 1
  } else if (left === 'subdomain') {
    if (!h) return false
    const at = findSub(subs[0]!)
    if (at === -1) return false
    text = text.slice(at + subs[0]!.length)
    k = 1
  }
  for (; k < subs.length - 1; k++) {
    const at = find(text, subs[k]!)
    if (at === -1) return false
    text = text.slice(at + subs[k]!.length)
  }
  return last('none', right, text, false, subs.at(-1)!)
}
const uf = (filter: string, cs = false) => compileUrlFilter(filter, cs)

describe('declarativeNetRequest 的网址条件（urlFilter），照 Chrome', () => {
  it('Chrome 文档里 urlFilter 那张表的例子（developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest#property-RuleCondition-urlFilter）', () => {
    const table: [string, string[], string[]][] = [
      ['abc', ['https://abcd.com', 'https://example.com/abcd'], ['https://ab.com']],
      ['abc*d', ['https://abcd.com', 'https://example.com/abcxyzd'], ['https://abc.com']],
      ['||a.example.com', ['https://a.example.com/', 'https://b.a.example.com/xyz', 'https://a.example.company'], ['https://example.com/']],
      ['|https*', ['https://example.com'], ['http://example.com/', 'http://https.com']],
      ['example*^123|', ['https://example.com/123', 'http://abc.com/example?123'], ['https://example.com/1234', 'https://abc.com/example0123']],
    ]
    for (const [f, yes, no] of table) {
      for (const u of yes) expect(uf(f)(u), `${f} 对上 ${u}`).toBe(true)
      for (const u of no) expect(uf(f)(u), `${f} 不对上 ${u}`).toBe(false)
    }
  })
  it('^ 只在最后一段末尾才能落在网址末尾，别处的 ^ 一定要占一个分隔符', () => {
    expect(uf('/track^')('https://a.com/track')).toBe(true)
    expect(uf('/track^')('https://a.com/track?x=1')).toBe(true)
    expect(uf('/track^')('https://a.com/tracker')).toBe(false)
    // 最后一段末尾只有一个 ^ 能落在末尾
    expect(uf('/ad^^')('https://a.com/ad')).toBe(false)
    expect(uf('/ad^^')('https://a.com/ad/')).toBe(true)
    // 不是最后一段的 ^：网址到头了也不算
    expect(uf('com^*^')('https://a.com')).toBe(false)
    // 「com^」占掉「/」后剩下空的，最后一段「^」落在末尾（Chrome 一样）
    expect(uf('com^*^')('https://a.com/')).toBe(true)
    expect(uf('com^*^')('https://a.com/x/')).toBe(true)
    // 最后一段后面还有 * 也一样能落在末尾（Chrome 去掉末尾的 * 后最后一段是「ad^」）
    expect(uf('/ad^*')('https://a.com/ad')).toBe(true)
    // 网址里的 ^ 也算分隔符，非 ASCII 的字不算
    expect(uf('a^b')('https://x.com/a^b')).toBe(true)
    expect(uf('a^b')('https://x.com/aéb')).toBe(false)
    expect(uf('a^b')('https://x.com/a%b')).toBe(false)
  })
  it('|| 只认主机名（不含用户名、端口）的开头和点的后面，后面的字可以接到路径里', () => {
    const t = uf('||example.com/ads')
    expect(t('https://example.com/ads/1.js')).toBe(true)
    expect(t('https://cdn.example.com/ads/1.js')).toBe(true)
    expect(t('https://notexample.com/ads/1.js')).toBe(false)
    expect(t('https://a.com/?u=https://example.com/ads')).toBe(false)
    // 用户名、端口不是主机名（@ 拆开写：公开导出会把带 @ 的网址当成邮箱挡住）
    const AT = '@'
    expect(uf('||evil.com')(`https://evil.com${AT}good.com/`)).toBe(false)
    expect(uf('||evil.com')(`https://user:pw${AT}evil.com/`)).toBe(true)
    expect(uf('||8080')('https://a.com:8080/')).toBe(false)
    expect(uf('||a.com:8080')('https://a.com:8080/')).toBe(true)
    expect(uf('||[::1]')('http://[::1]:3000/')).toBe(true)
    // 没有主机名的网址
    expect(uf('||a')('data:text/plain,a')).toBe(false)
    expect(hostRange('https://u:p@Sub.Example.com:443/x?y')).toEqual({ start: 12, end: 27 })
    for (const u of ['https://a.b.c/x', `http://u${AT}h.com:1/`, 'wss://h.com?q', 'https://[::1]:80/a', 'http://h.com#f']) {
      const r = hostRange(u)!
      expect(u.slice(r.start, r.end).toLowerCase(), u).toBe(new URL(u).hostname)
    }
  })
  it('| 是开头 / 结尾，开头、末尾是 * 的不用对齐；* 中间几段按顺序找、不重叠', () => {
    expect(uf('|https://a.com/x|')('https://a.com/x')).toBe(true)
    expect(uf('|https://a.com/x|')('https://a.com/xy')).toBe(false)
    expect(uf('|*a.com|')('https://a.com')).toBe(true)
    expect(uf('ab*ba')('https://x.com/aba')).toBe(false)
    expect(uf('ab*ba')('https://x.com/abba')).toBe(true)
    expect(uf('*xav.*/guang/*.gif')('https://xav.cn/a/guang/1.gif')).toBe(true)
    expect(uf('*xav.*/guang/*.gif')('https://a.cn/guang/1.gif?xav.')).toBe(false)
    expect(uf('*')('https://a.com/')).toBe(true)
  })
  it('写不对的 urlFilter 和 Chrome 一样不收：空的、非 ASCII、||*', () => {
    expect(urlFilterError('')).toMatch(/空/)
    expect(urlFilterError('广告')).toMatch(/ASCII/)
    expect(urlFilterError('||*ads')).toMatch(/\|\|\*/)
    expect(urlFilterError('|*ads')).toBeNull()
    expect(() => compileRule({ id: 1, action: { type: 'block' }, condition: { urlFilter: '' } })).toThrow(/空/)
  })
  it('默认不分大小写（只管 ASCII 字母），isUrlFilterCaseSensitive 才分', () => {
    expect(uf('/ADS/')('https://a.com/ads/')).toBe(true)
    expect(uf('/ADS/', true)('https://a.com/ads/')).toBe(false)
    expect(uf('||EXAMPLE.com')('HTTPS://Example.COM/')).toBe(true)
    expect(uf('k')('https://x.com/K')).toBe(false)
    expect(lowerAscii('ABßİ')).toBe('abßİ')
  })
  it('和逐字照搬的 Chrome 写法结果一样：随机造 5 万条规则和网址', () => {
    const parts = ['a', 'b', 'A', '.', '/', '-', '%', ':', '?', '#', '_', '@', 'é', '|', '^', '*', '^', '*']
    let seed = 7
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n)
    const pick = (n: number, from: string[]) => Array.from({ length: n }, () => from[rnd(from.length)]).join('')
    const heads = ['', '|', '||', '|http', '||a', '|*']
    const urlHeads = ['https://', 'http://a.', 'https://a.b.', 'HTTPS://A.', 'https://u@a.', 'https://u:p@b.a.', 'http://a.b:8', 'x:', 'ab://']
    let n = 0
    let hits = 0
    for (let i = 0; i < 50_000; i++) {
      const filter = heads[rnd(heads.length)] + pick(rnd(6), parts) + (rnd(3) ? '' : '|')
      if (urlFilterError(filter)) continue
      const url = urlHeads[rnd(urlHeads.length)] + pick(rnd(12), parts.filter((x) => x !== '*' && x !== '|').concat(['a', 'b', '/', '.']))
      for (const cs of [false, true]) {
        const want = chromeUrlFilter(filter, url, cs)
        expect(uf(filter, cs)(url), `${JSON.stringify(filter)} ${JSON.stringify(url)} cs=${cs}`).toBe(want)
        n++
        if (want) hits++
      }
    }
    expect(hits).toBeGreaterThan(n / 10)
  })
  it('5 万字的网址：几个 *、^、||、| 的规则每次判定都在 1 毫秒内（以前的正则要几百毫秒到几秒）', () => {
    const q = 'k=' + 'abcdefgh%2C'.repeat(4600)
    const urls = [
      'https://data.bilibili.com/log/web?' + q,
      'https://a.com/' + 'ab/'.repeat(16_700),
      'https://a.com/' + 'xav.'.repeat(12_500),
      'https://www.' + 'abcdefghij.'.repeat(4500) + 'com/x.js',
      'https://a.com/' + '/'.repeat(50_000),
    ]
    const filters = ['*xav.*/guang/*.gif', '*xav.*/guang/*.jpg', 'a*b*c*d*e*f*g*h*zz', '/ab^ab^ab^ab^x', '^^^^^^^^^^q', '||bilibili.com^*/log/*.gif|', '||abcdefghij.*ads^', '|https://a.com/*xav.*xav.*q|', 'ab/*ab/*ab/*ab/*zz^', '*^^^^^^^^^^^*']
    let worst = 0
    for (const u of urls) {
      expect(u.length).toBeGreaterThan(45_000)
      const lower = lowerAscii(u)
      for (const f of filters) {
        const t = uf(f)
        t(u, lower)
        // 7 次取中间那次（避开垃圾回收、刚编译的那一下）
        const runs = Array.from({ length: 7 }, () => {
          const t0 = performance.now()
          t(u, lower)
          return performance.now() - t0
        }).sort((a, b) => a - b)
        worst = Math.max(worst, runs[3]!)
      }
    }
    console.log(`5 万字网址 × ${filters.length} 条规则：每条判定（7 次的中位数）最慢 ${worst.toFixed(3)} 毫秒`)
    expect(worst).toBeLessThan(1)
  })
})

describe('regexFilter 走不回溯的引擎', () => {
  it('不分大小写的改写：字母两样都认，集合补上另一种写法，拿不准的不改', () => {
    expect(caseClosed('ab')).toBe('[aA][bB]')
    expect(caseClosed('\\d{2,3}x')).toBe('\\d{2,3}[xX]')
    expect(caseClosed('[a-f0-9]')).toBe('[a-f0-9\\x41-\\x46]')
    expect(caseClosed('[^A-Z_-]')).toBe('[^A-Z_\\-\\x61-\\x7a]')
    expect(caseClosed('(?<id>q)')).toBe('(?<id>[qQ])')
    expect(caseClosed('(a)\\1')).toBeNull()
    expect(caseClosed('\\q')).toBeNull()
    expect(caseClosed('(?i:a)')).toBeNull()
  })
  it('长网址上不回溯：^https?:\\/\\/.*\\/.*sw[0-9._].* 在 5 万字、满是斜杠的网址上（以前要几百毫秒）', () => {
    const re = compileRegexFilter('^https?:\\/\\/.*\\/.*sw[0-9._].*', false)
    const u = 'https://a.com/' + 'sw/'.repeat(16_700)
    re(u)
    const time = (f: () => unknown) => {
      const t0 = performance.now()
      f()
      return performance.now() - t0
    }
    // 3 次取中间那次；拿会回溯的正则在同一台机器、同一时刻比（机器忙时两样一起慢，比例不变）
    const ms = [0, 1, 2].map(() => time(() => expect(re(u)).toBeNull())).sort((a, b) => a - b)[1]!
    const back = time(() => new RegExp('^https?:\\/\\/.*\\/.*sw[0-9._].*', 'i').test(u))
    console.log(`regexFilter 5 万字网址：不回溯 ${ms.toFixed(2)} 毫秒，会回溯的正则 ${back.toFixed(0)} 毫秒`)
    expect(ms).toBeLessThan(back / 10)
    expect(re('HTTPS://A.COM/x/SW1.js')?.[0]).toBe('HTTPS://A.COM/x/SW1.js')
    // 网址里有非 ASCII 字时用原来的正则，结果照样对
    expect(re('https://a.com/é/sw1')).not.toBeNull()
  })
  it('分组照样能拿来跳转（regexSubstitution），和会回溯的正则一样', () => {
    const src = '^https://raw\\.githubusercontent\\.com/([^/]*/[^/]*)/([^/]*/[^#?]+.csl)$'
    for (const u of ['https://raw.githubusercontent.com/a/B/main/x.csl', 'HTTPS://RAW.githubusercontent.com/a/B/main/x.CSL', 'https://raw.githubusercontent.com/a/b']) {
      expect(JSON.stringify(compileRegexFilter(src, false)(u))).toBe(JSON.stringify(new RegExp(src, 'i').exec(u)))
    }
  })
})

describe('declarativeNetRequest 对上了怎么办', () => {
  it('block 拦下；没写资源类型时不拦整页（和 Chrome 一样）', () => {
    const e = ext([{ id: 1, action: { type: 'block' }, condition: { urlFilter: 'ads' } }])
    expect(decide([e], req('https://a.com/ads.js')).cancel).toBe(true)
    expect(decide([e], req('https://a.com/ads', { type: 'main_frame' })).cancel).toBeUndefined()
  })
  it('allow 的 priority 高就放行；同样高时 allow 赢 block', () => {
    const e = ext([
      { id: 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'ads' } },
      { id: 2, priority: 1, action: { type: 'allow' }, condition: { urlFilter: 'ads/ok' } },
      { id: 3, priority: 2, action: { type: 'block' }, condition: { urlFilter: 'ads/ok/bad' } },
    ])
    expect(decide([e], req('https://a.com/ads/ok')).cancel).toBeUndefined()
    expect(decide([e], req('https://a.com/ads/ok/bad')).cancel).toBe(true)
  })
  it('redirect：写死的网址、插件里的页面、regexSubstitution、transform；upgradeScheme 换成 https', () => {
    const id = 'a'.repeat(32)
    const e = ext([
      { id: 1, action: { type: 'redirect', redirect: { url: 'https://b.com/x' } }, condition: { urlFilter: '/one' } },
      { id: 2, action: { type: 'redirect', redirect: { extensionPath: '/blocked.html' } }, condition: { urlFilter: '/two' } },
      { id: 3, action: { type: 'redirect', redirect: { regexSubstitution: 'https://mirror.com/\\1' } }, condition: { regexFilter: '^https://slow\\.com/(.*)$' } },
      { id: 4, action: { type: 'redirect', redirect: { transform: { host: 'new.com', queryTransform: { removeParams: ['utm'] } } } }, condition: { urlFilter: '/four' } },
      { id: 5, action: { type: 'upgradeScheme' }, condition: { urlFilter: '|http://plain.com' } },
    ])
    expect(decide([e], req('https://a.com/one')).redirectUrl).toBe('https://b.com/x')
    expect(decide([e], req('https://a.com/two')).redirectUrl).toBe(`chrome-extension://${id}/blocked.html`)
    expect(decide([e], req('https://slow.com/p/q?x=1')).redirectUrl).toBe('https://mirror.com/p/q?x=1')
    expect(decide([e], req('https://a.com/four?utm=1&k=2')).redirectUrl).toBe('https://new.com/four?k=2')
    expect(decide([e], req('http://plain.com/x')).redirectUrl).toBe('https://plain.com/x')
  })
  it('改头：先改的（priority 大的）说了算，append 能叠；redirect、改头没有 host 权限不生效', () => {
    const rules: Rule[] = [
      { id: 1, priority: 2, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Referer', operation: 'set', value: 'https://deepl.com/' }] }, condition: { urlFilter: 'jsonrpc' } },
      { id: 2, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'remove' }, { header: 'cookie', operation: 'remove' }] }, condition: { urlFilter: 'jsonrpc' } },
      { id: 3, priority: 1, action: { type: 'modifyHeaders', responseHeaders: [{ header: 'x-a', operation: 'append', value: '1' }, { header: 'x-a', operation: 'append', value: '2' }] }, condition: { urlFilter: 'jsonrpc' } },
    ]
    const out = decide([ext(rules)], req('https://www2.deepl.com/jsonrpc'))
    const h = new Map([
      ['referer', ['https://a.com/']],
      ['cookie', ['s=1']],
    ])
    applyHeaderOps(out.requestHeaders, h)
    expect(Object.fromEntries(h)).toEqual({ referer: ['https://deepl.com/'] })
    const r = new Map<string, string[]>()
    applyHeaderOps(out.responseHeaders, r)
    expect(r.get('x-a')).toEqual(['1', '2'])
    expect(decide([ext(rules, { hostAccess: () => false })], req('https://www2.deepl.com/jsonrpc')).requestHeaders).toEqual([])
  })
  it('只有 declarativeNetRequestWithHostAccess 的插件：没有 host 权限连 block 也不行', () => {
    const rules: Rule[] = [{ id: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } }]
    expect(decide([ext(rules, { needsHostForAll: true, hostAccess: () => false })], req('https://a.com/x')).cancel).toBeUndefined()
    expect(decide([ext(rules, { needsHostForAll: true })], req('https://a.com/x')).cancel).toBe(true)
  })
  it('条件：发起方域名、同站 / 跨站、请求方法、标签', () => {
    const id = 'b'.repeat(32)
    const e = ext([
      { id: 1, action: { type: 'block' }, condition: { urlFilter: 'api', initiatorDomains: [id], domainType: 'thirdParty' } },
      { id: 2, action: { type: 'block' }, condition: { urlFilter: 'post-only', requestMethods: ['post'] } },
      { id: 3, action: { type: 'block' }, condition: { urlFilter: 'tab7', tabIds: [7] } },
    ], { extensionId: id })
    expect(decide([e], req('https://x.com/api', { initiator: `chrome-extension://${id}` })).cancel).toBe(true)
    expect(decide([e], req('https://x.com/api', { initiator: 'https://x.com' })).cancel).toBeUndefined()
    expect(decide([e], req('https://x.com/post-only')).cancel).toBeUndefined()
    expect(decide([e], req('https://x.com/post-only', { method: 'POST' })).cancel).toBe(true)
    expect(decide([e], req('https://x.com/tab7')).cancel).toBeUndefined()
    expect(decide([e], req('https://x.com/tab7', { tabId: 7 })).cancel).toBe(true)
  })
  it('别的插件发的请求不归这个插件的规则管', () => {
    const e = ext([{ id: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } }])
    expect(decide([e], req('https://a.com/x', { initiator: `chrome-extension://${'c'.repeat(32)}` })).cancel).toBeUndefined()
  })
  it('规则写错：说哪条错在哪', () => {
    expect(() => compileRule({ id: 0, action: { type: 'block' }, condition: {} })).toThrow(/id/)
    expect(() => compileRule({ id: 1, action: { type: 'nope' }, condition: {} })).toThrow(/action/)
    expect(() => compileRule({ id: 1, action: { type: 'block' }, condition: { urlFilter: 'a', regexFilter: 'b' } })).toThrow(/urlFilter/)
    expect(() => compileRule({ id: 1, action: { type: 'modifyHeaders' }, condition: {} })).toThrow(/改哪个头/)
  })
})

describe('allowAllRequests：一个框架的网页对上了，框架里发的请求都按它的优先级放行（Chrome 的做法，task-16jb3）', () => {
  // AdBlock「在这个网站上不拦」加的就是这样一条（动态规则，优先级比拦广告的高）
  const rules: Rule[] = [
    { id: 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/ads/' } },
    { id: 2, priority: 5, action: { type: 'block' }, condition: { urlFilter: '/malware/' } },
    { id: 9, priority: 3, action: { type: 'allowAllRequests' }, condition: { urlFilter: '||news.example.org^', resourceTypes: ['main_frame', 'sub_frame'] } },
  ]
  const e = ext(rules)
  const page = decide([e], req('https://news.example.org/today', { type: 'main_frame' }))
  it('整页请求对上了：放行，并交回这条（软件按框架记着）', () => {
    expect(page.cancel).toBeUndefined()
    expect(page.allowAll?.map((a) => a.rule.id)).toEqual([9])
    expect(decide([e], req('https://blog.example.net/', { type: 'main_frame' })).allowAll).toBeUndefined()
    // 不是整页、框架的请求不交
    expect(decide([e], req('https://news.example.org/x.js', { type: 'script' })).allowAll).toBeUndefined()
  })
  it('框架里发的请求：优先级低的 block 不拦，优先级高的照样拦；没有记着的照样拦', () => {
    const inFrame = { initiator: 'https://news.example.org', type: 'script' as const, frameAllow: page.allowAll! }
    const ad = decide([e], req('https://cdn.adnet.com/ads/1.js', inFrame))
    expect(ad.cancel).toBeUndefined()
    expect(ad.matched).toEqual([{ extensionId: e.extensionId, rulesetId: '_dynamic', ruleId: 9 }])
    expect(decide([e], req('https://cdn.adnet.com/malware/1.js', inFrame)).cancel).toBe(true)
    expect(decide([e], req('https://cdn.adnet.com/ads/1.js', { initiator: 'https://news.example.org', type: 'script' })).cancel).toBe(true)
    // 别的插件记着的不算这个插件的
    expect(decide([e], req('https://cdn.adnet.com/ads/1.js', { ...inFrame, frameAllow: page.allowAll!.map((a) => ({ ...a, extensionId: 'z'.repeat(32) })) })).cancel).toBe(true)
  })
  it('框架里的 iframe（别的网站）也算：它的网页请求和它里面的请求都放行', () => {
    expect(decide([e], req('https://widget.adnet.com/ads/frame.html', { type: 'sub_frame', initiator: 'https://news.example.org', frameAllow: page.allowAll! })).cancel).toBeUndefined()
    expect(decide([e], req('https://widget.adnet.com/ads/frame.html', { type: 'sub_frame', initiator: 'https://news.example.org' })).cancel).toBe(true)
  })
  it('优先级高的 modifyHeaders 照样改，低的不改', () => {
    const e2 = ext([
      ...rules,
      { id: 20, priority: 4, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'x-a', operation: 'set', value: '1' }] }, condition: { urlFilter: 'adnet' } },
      { id: 21, priority: 2, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'x-b', operation: 'set', value: '1' }] }, condition: { urlFilter: 'adnet' } },
    ])
    const fa = decide([e2], req('https://news.example.org/', { type: 'main_frame' })).allowAll!
    expect(decide([e2], req('https://cdn.adnet.com/x.js', { type: 'script', frameAllow: fa })).requestHeaders.map((h) => h.op.header)).toEqual(['x-a'])
  })
})

describe('几个插件、几个规则集一起：照 Chrome（ruleset_manager.cc、composite_matcher.cc，task-16jb3）', () => {
  const A = 'a'.repeat(32)
  const B = 'b'.repeat(32)
  const C = 'c'.repeat(32)
  const of = (id: string, rules: Rule[], rulesetId = '_dynamic', o: Partial<ExtRules> = {}) => ext(rules, { extensionId: id, rules: rules.map((r) => ({ rulesetId, rule: compileRule(r) })), ...o })
  it('Chrome 文档：一个插件放行盖不过另一个插件拦截；任何一个插件要拦就拦，其次跳转，再次放行', () => {
    const allowA = of(A, [{ id: 1, priority: 100, action: { type: 'allow' }, condition: { urlFilter: 'ads' } }])
    const blockB = of(B, [{ id: 2, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'ads' } }])
    const redirC = of(C, [{ id: 3, priority: 50, action: { type: 'redirect', redirect: { url: 'https://c.com/' } }, condition: { urlFilter: 'ads' } }])
    for (const all of [[allowA, blockB], [blockB, allowA], [allowA, blockB, redirC], [redirC, allowA, blockB]]) {
      const o = decide(all, req('https://x.com/ads.js'))
      expect(o.cancel).toBe(true)
      expect(o.matched).toEqual([{ extensionId: B, rulesetId: '_dynamic', ruleId: 2 }])
    }
    // 没有拦的：跳转赢放行
    expect(decide([allowA, redirC], req('https://x.com/ads.js')).redirectUrl).toBe('https://c.com/')
    expect(decide([allowA], req('https://x.com/ads.js')).matched).toEqual([{ extensionId: A, rulesetId: '_dynamic', ruleId: 1 }])
  })
  it('两个插件都要跳转：后装的说了算（all 里排在后面的是后装的）', () => {
    const r1 = of(A, [{ id: 1, action: { type: 'redirect', redirect: { url: 'https://first.com/' } }, condition: { urlFilter: 'x' } }])
    const r2 = of(B, [{ id: 1, action: { type: 'redirect', redirect: { url: 'https://second.com/' } }, condition: { urlFilter: 'x' } }])
    expect(decide([r1, r2], req('https://a.com/x')).redirectUrl).toBe('https://second.com/')
    expect(decide([r2, r1], req('https://a.com/x')).redirectUrl).toBe('https://first.com/')
  })
  it('一个插件里：每个规则集拿头一条，做不成的（升级 https 但网址是 https、跳转要 host 权限却没有）不让给优先级低的', () => {
    const e = ext([], {
      rules: [
        { rulesetId: 's1', rule: compileRule({ id: 1, priority: 5, action: { type: 'upgradeScheme' }, condition: { urlFilter: 'x' } }) },
        { rulesetId: 's1', rule: compileRule({ id: 2, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } }) },
      ],
    })
    // https 网址：升级做不成，同一个规则集里的 block 也不算（Chrome 的「counterintuitive behavior」）
    expect(decide([e], req('https://a.com/x')).cancel).toBeUndefined()
    expect(decide([e], req('http://a.com/x')).redirectUrl).toBe('https://a.com/x')
    // ws 不升级（Chrome 只升 http）
    expect(decide([e], req('ws://a.com/x')).redirectUrl).toBeUndefined()
    // 另一个规则集里的 block 照样算
    const e2 = ext([], { rules: [...e.rules, { rulesetId: 's2', rule: compileRule({ id: 3, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } }) }] })
    expect(decide([e2], req('https://a.com/x')).cancel).toBe(true)
    // 跳转没有 host 权限：这个插件这次不出结果，它优先级低的 block 也不算
    const r = of(A, [
      { id: 1, priority: 2, action: { type: 'redirect', redirect: { url: 'https://r.com/' } }, condition: { urlFilter: 'x' } },
      { id: 2, priority: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } },
    ], '_dynamic', { hostAccess: () => false })
    expect(decide([r], req('https://a.com/x'))).toEqual({ requestHeaders: [], responseHeaders: [], matched: [] })
  })
  it('改头：每个插件只要优先级高于它自己那条放行的（一样高的不要）；别的插件的放行管不着', () => {
    const a = of(A, [
      { id: 1, priority: 3, action: { type: 'allow' }, condition: { urlFilter: 'x' } },
      { id: 2, priority: 3, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'x-same', operation: 'set', value: '1' }] }, condition: { urlFilter: 'x' } },
      { id: 3, priority: 4, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'x-high', operation: 'set', value: '1' }] }, condition: { urlFilter: 'x' } },
    ])
    const b = of(B, [{ id: 1, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'x-b', operation: 'set', value: '1' }] }, condition: { urlFilter: 'x' } }])
    const o = decide([a, b], req('https://a.com/x'))
    expect(o.requestHeaders.map((h) => h.op.header)).toEqual(['x-b', 'x-high'])
    // 有改头时记下的是改头的规则，不记放行
    expect(o.matched).toEqual([
      { extensionId: B, rulesetId: '_dynamic', ruleId: 1 },
      { extensionId: A, rulesetId: '_dynamic', ruleId: 3 },
    ])
    // 别的插件拦了：不改头
    const blk = of(C, [{ id: 1, action: { type: 'block' }, condition: { urlFilter: 'x' } }])
    expect(decide([a, b, blk], req('https://a.com/x')).requestHeaders).toEqual([])
  })
  it('同一个头谁先动谁说了算（Chrome 文档）：remove 之后谁都不能动；append 之后只能 append；set 之后只有同一个插件的 append', () => {
    const run = (ops: [string, HeaderInfo][], start: Record<string, string[]> = {}) => {
      const m = new Map(Object.entries(start))
      applyHeaderOps(
        ops.map(([extensionId, op]) => ({ extensionId, op })),
        m,
      )
      return Object.fromEntries(m)
    }
    expect(run([[A, { header: 'h', operation: 'remove' }], [A, { header: 'h', operation: 'set', value: '1' }], [B, { header: 'h', operation: 'append', value: '2' }]], { h: ['0'] })).toEqual({})
    expect(run([[A, { header: 'h', operation: 'append', value: '1' }], [B, { header: 'h', operation: 'append', value: '2' }], [B, { header: 'h', operation: 'set', value: '3' }]], { h: ['0'] })).toEqual({ h: ['0', '1', '2'] })
    expect(run([[A, { header: 'h', operation: 'set', value: '1' }], [A, { header: 'h', operation: 'append', value: '2' }], [B, { header: 'h', operation: 'append', value: '3' }]])).toEqual({ h: ['1', '2'] })
    expect(run([[A, { header: 'H', operation: 'set', value: '1' }], [B, { header: 'h', operation: 'remove' }]])).toEqual({ h: ['1'] })
  })
  it('请求头只有 Chrome 名单里的能 append，接的分隔照名单（cookie 用「; 」）；remove 不能带值', () => {
    expect(() => compileRule({ id: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'X-Custom', operation: 'append', value: '1' }] }, condition: {} })).toThrow(/不能 append/)
    expect(() => compileRule({ id: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Cookie', operation: 'append', value: 'a=1' }] }, condition: {} })).not.toThrow()
    expect(() => compileRule({ id: 1, action: { type: 'modifyHeaders', responseHeaders: [{ header: 'X-Custom', operation: 'append', value: '1' }] }, condition: {} })).not.toThrow()
    expect(() => compileRule({ id: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'a', operation: 'remove', value: 'x' }] }, condition: {} })).toThrow(/不能带值/)
    expect(REQUEST_HEADER_APPEND.cookie).toBe('; ')
    expect(Object.hasOwn(REQUEST_HEADER_APPEND, 'toString')).toBe(false)
  })
})

describe('host 权限', () => {
  it('<all_urls>、*://*/*、带子域名和路径的写法', () => {
    expect(hostPermits(['<all_urls>'], 'https://a.com/x')).toBe(true)
    expect(hostPermits(['*://*/*'], 'http://a.com/x')).toBe(true)
    expect(hostPermits(['https://*.deepl.com/*'], 'https://www2.deepl.com/jsonrpc')).toBe(true)
    expect(hostPermits(['https://*.deepl.com/*'], 'https://deepl.com/')).toBe(true)
    expect(hostPermits(['https://*.deepl.com/*'], 'http://www2.deepl.com/')).toBe(false)
    expect(hostPermits(['https://a.com/api/*'], 'https://a.com/other')).toBe(false)
  })
})

/** 同一批规则：带索引判定和逐条全比，结果（拦 / 跳转 / 改头 / 记下对上的哪几条）一模一样 */
const indexed = (e: ExtRules): ExtRules => ({ ...e, index: indexRules(e.rules) })
const plainOutcome = (o: Outcome) => JSON.stringify(o)

describe('交回插件的规则', () => {
  it('只留规则本身，过得了 IPC（structuredClone）；编好的判断函数不带出去', () => {
    const r: Rule = { id: 20, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/dynamic-block', resourceTypes: ['xmlhttprequest'] } }
    const back = ruleOf(compileRule(r))
    expect(back).toEqual(r)
    expect(() => structuredClone(back)).not.toThrow()
  })
})

describe('拦截规则的索引（task-hvl0d）：和逐条全比结果一样', () => {
  it('urlFilter 里一定出现的几段字：去掉 || | 记号，按 * ^ 切开，小写', () => {
    expect(urlFilterLiterals('||Ads.Example.com^*/banner|')).toEqual(['ads.example.com', '/banner'])
    expect(urlFilterLiterals('|https://a.com/x')).toEqual(['https://a.com/x'])
    expect(urlFilterLiterals('a|b')).toEqual(['a|b'])
  })
  it('各种写法的规则混在一起：先后、优先级、域名桶、太短进不了桶的、正则、分大小写、空域名', () => {
    const rules: Rule[] = [
      { id: 1, action: { type: 'block' }, condition: { urlFilter: '||doubleclick.net^' } },
      { id: 2, priority: 2, action: { type: 'allow' }, condition: { urlFilter: '||doubleclick.net/ok' } },
      { id: 3, action: { type: 'block' }, condition: { urlFilter: 'ad' } },
      { id: 4, action: { type: 'block' }, condition: { requestDomains: ['Tracker.com'] } },
      { id: 5, action: { type: 'redirect', redirect: { url: 'https://x.com/' } }, condition: { requestDomains: ['b.tracker.com', 'other.org'], urlFilter: 'pixel' } },
      { id: 6, action: { type: 'block' }, condition: { regexFilter: '^https://[a-z]+\\.cdn\\.net/(ads|promo)/' } },
      { id: 7, action: { type: 'block' }, condition: { urlFilter: '/BANNER/', isUrlFilterCaseSensitive: true } },
      { id: 8, action: { type: 'block' }, condition: { urlFilter: '*' } , },
      { id: 9, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: 'x' }] }, condition: { urlFilter: 'api.example' } },
      { id: 10, action: { type: 'block' }, condition: { requestDomains: [''], urlFilter: 'weird-thing' } },
      { id: 11, priority: 3, action: { type: 'allowAllRequests' }, condition: { urlFilter: '||safe.com^', resourceTypes: ['main_frame', 'sub_frame'] } },
      { id: 12, action: { type: 'block' }, condition: { urlFilter: '/ads^', domainType: 'thirdParty', excludedRequestDomains: ['good.ads.com'] } },
      { id: 13, action: { type: 'block' }, condition: { urlFilter: 'Mixed-CASE-ad' } },
      { id: 14, action: { type: 'upgradeScheme' }, condition: { urlFilter: '|http://plain' } },
    ]
    const e = ext(rules)
    const urls = [
      'https://ad.doubleclick.net/x',
      'https://doubleclick.net/ok/1',
      'https://www.example.com/ad.js',
      'https://tracker.com/p',
      'https://b.tracker.com/pixel.gif',
      'https://a.b.tracker.com/pixel.gif',
      'https://other.org/PIXEL',
      'https://zz.cdn.net/ads/1',
      'https://zz.cdn.net/promo/1',
      'https://a.com/BANNER/1',
      'https://a.com/banner/1',
      'https://api.example.com/v1',
      'https://q.com/weird-thing',
      'https://safe.com/',
      'https://news.com/ads?x',
      'https://good.ads.com/ads/',
      'https://a.com/MIXED-case-AD',
      'https://a.com/ünïcode-ad',
      'http://plain.com/',
      'not a url weird-thing',
    ]
    const types: ResourceType[] = ['main_frame', 'sub_frame', 'script', 'image', 'xmlhttprequest']
    let n = 0
    for (const u of urls)
      for (const type of types)
        for (const initiator of [undefined, 'https://news.com', 'https://safe.com']) {
          const r = req(u, { type, ...(initiator ? { initiator } : {}) })
          expect(plainOutcome(decide([indexed(e)], r)), `${u} ${type} ${initiator}`).toBe(plainOutcome(decide([e], r)))
          n++
        }
    expect(n).toBe(urls.length * types.length * 3)
  })
})

/**
 * 拿 AdBlock 6.57.0 默认开着的真规则（6.4 万条）对照：录下的 bilibili 首页请求、按规则编出来的一批会对上的网址。
 * 新的（带索引、urlFilter 线性比、regexFilter 走不回溯的引擎）和对照（逐条全比、urlFilter 逐字照搬 Chrome 的 url_pattern.cc、regexFilter 用会回溯的正则）结果一样，
 * 并报每个请求各要多少毫秒。以前那样逐条全比要几分钟，所以只比这一次。真包只在本机：没有 CN_EXT_FIXTURES 就跳过
 */
const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const ADBLOCK = FIX && existsSync(FIX) ? readdirSync(FIX).find((d) => d.startsWith('gighmmpiobklfepjocnamgkkbiglidom-')) : undefined
const REPLAY = process.env.CN_EXT_REPLAY?.replace(/^~(?=\/)/, homedir())

/** 对照的判定：网址条件以外照新的比；urlFilter 用逐字照搬 Chrome 的 chromeUrlFilter，regexFilter 用会回溯的 JS 正则；逐条全比，不建索引 */
function refRule(raw: Rule): CompiledRule {
  const c = raw.condition ?? {}
  const cs = c.isUrlFilterCaseSensitive === true
  const re = c.regexFilter !== undefined ? new RegExp(c.regexFilter, cs ? '' : 'i') : null
  const f = c.urlFilter
  // 网址条件拿掉（regexFilter 换成什么都对得上的，regexSubstitution 才编得过）
  const base = compileRule({ ...raw, condition: { ...c, urlFilter: undefined, regexFilter: c.regexFilter !== undefined ? '(?:)' : undefined } })
  const match = (p: ReturnType<typeof prepare>) => (base.match(p) ? (re ? re.exec(p.req.url) : f !== undefined ? chromeUrlFilter(f, p.req.url, cs) || null : true) : null)
  return { ...base, ...raw, match, test: (r: Request) => match(prepare(r)) }
}

describe.skipIf(!ADBLOCK)('AdBlock 真规则：新的判定和逐字照搬 Chrome 的写法一模一样', () => {
  it('录下的网页请求、按规则编的网址，几种资源类型、发起方都一样；报每个请求的毫秒数', () => {
    const dir = join(FIX!, ADBLOCK!)
    const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { declarative_net_request: { rule_resources: { id: string; path: string; enabled: boolean }[] } }
    const rules: ExtRules['rules'] = []
    const old: ExtRules['rules'] = []
    for (const r of m.declarative_net_request.rule_resources.filter((x) => x.enabled)) {
      for (const raw of JSON.parse(readFileSync(join(dir, r.path), 'utf8')) as Rule[]) {
        try {
          rules.push({ rulesetId: r.id, rule: compileRule(raw) })
        } catch {
          // 和软件里一样：写错的那条跳过
          continue
        }
        old.push({ rulesetId: r.id, rule: refRule(raw) })
      }
    }
    expect(rules.length).toBeGreaterThan(60_000)
    const before: ExtRules = { extensionId: 'gighmmpiobklfepjocnamgkkbiglidom', hostAccess: () => true, needsHostForAll: false, rules: old }
    const t0 = performance.now()
    const fast: ExtRules = { ...before, rules, index: indexRules(rules) }
    const buildMs = performance.now() - t0

    // 网址：录下的请求 + 每隔 40 条规则按它的 urlFilter / 域名编一个会对上的网址
    const urls = new Set<string>()
    if (REPLAY && existsSync(REPLAY)) for (const r of (JSON.parse(readFileSync(REPLAY, 'utf8')) as { requests: { url: string }[] }).requests) if (/^https?:/.test(r.url)) urls.add(r.url)
    rules.forEach(({ rule }, i) => {
      if (i % 40) return
      const c = rule.condition
      if (c.requestDomains?.[0]) urls.add(`https://cdn.${c.requestDomains[0]}/lib/x.js`)
      else if (c.urlFilter) {
        const f = c.urlFilter.replace(/^\|\|/, '').replace(/^\|/, '').replace(/\|$/, '').replace(/\^/g, '/').replace(/\*/g, 'q')
        urls.add(/^[a-z]+:\/\//i.test(f) ? f : c.urlFilter.startsWith('||') ? `https://${f}` : `https://www.example.com/${f.replace(/^\//, '')}`)
      }
    })
    const list = [...urls]
    const kinds: Pick<Request, 'type' | 'initiator'>[] = [
      { type: 'script', initiator: 'https://www.bilibili.com' },
      { type: 'image', initiator: 'https://www.example.com' },
      { type: 'xmlhttprequest' },
      { type: 'sub_frame', initiator: 'https://news.example.org' },
      { type: 'main_frame' },
    ]
    let blocked = 0
    let slowMs = 0
    let fastMs = 0
    let n = 0
    for (const u of list)
      for (const k of kinds) {
        const r = req(u, k)
        let t = performance.now()
        const a = decide([before], r)
        slowMs += performance.now() - t
        t = performance.now()
        const b = decide([fast], r)
        fastMs += performance.now() - t
        expect(plainOutcome(b), `${u} ${k.type} ${k.initiator}`).toBe(plainOutcome(a))
        if (a.cancel) blocked++
        n++
      }
    console.log(`AdBlock 真规则 ${rules.length} 条，${n} 次判定（${list.length} 个网址 × ${kinds.length} 种），拦下 ${blocked} 次，和对照一模一样；建索引 ${Math.round(buildMs)} 毫秒；每个请求：对照（逐条全比）${(slowMs / n).toFixed(2)} 毫秒，现在 ${(fastMs / n).toFixed(3)} 毫秒`)
    expect(blocked).toBeGreaterThan(n / 10)
  }, 900_000)
})
