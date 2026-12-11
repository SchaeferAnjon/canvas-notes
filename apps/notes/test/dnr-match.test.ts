import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyHeaderOps, compileRule, decide, type ExtRules, hostPermits, indexRules, type Outcome, ruleOf, type Request, type ResourceType, type Rule, urlFilterLiterals, urlFilterToRegExp } from '../src/main/web/ext-api/dnr-match'

const req = (url: string, more: Partial<Request> = {}): Request => ({ url, method: 'get', type: 'xmlhttprequest', tabId: 5, ...more })
const ext = (rules: Rule[], o: Partial<ExtRules> = {}): ExtRules => ({
  extensionId: 'a'.repeat(32),
  hostAccess: () => true,
  needsHostForAll: false,
  rules: rules.map((r) => ({ rulesetId: '_dynamic', rule: compileRule(r) })),
  ...o,
})

describe('declarativeNetRequest 的网址条件（urlFilter）', () => {
  it('|| 认域名和子域名，不认只是字面上含有的', () => {
    const re = urlFilterToRegExp('||example.com/ads')
    expect(re.test('https://example.com/ads/1.js')).toBe(true)
    expect(re.test('https://cdn.example.com/ads/1.js')).toBe(true)
    expect(re.test('https://notexample.com/ads/1.js')).toBe(false)
  })
  it('| 是开头 / 结尾，* 任意，^ 是分隔符或结尾', () => {
    expect(urlFilterToRegExp('|https://a.com/x|').test('https://a.com/x')).toBe(true)
    expect(urlFilterToRegExp('|https://a.com/x|').test('https://a.com/xy')).toBe(false)
    expect(urlFilterToRegExp('https://www2.deepl.com/jsonrpc*').test('https://www2.deepl.com/jsonrpc?method=x')).toBe(true)
    expect(urlFilterToRegExp('/track^').test('https://a.com/track?x=1')).toBe(true)
    expect(urlFilterToRegExp('/track^').test('https://a.com/track')).toBe(true)
    expect(urlFilterToRegExp('/track^').test('https://a.com/tracker')).toBe(false)
  })
  it('默认不分大小写，isUrlFilterCaseSensitive 才分', () => {
    expect(urlFilterToRegExp('/ADS/').test('https://a.com/ads/')).toBe(true)
    expect(urlFilterToRegExp('/ADS/', true).test('https://a.com/ads/')).toBe(false)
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
    applyHeaderOps(
      out.requestHeaders.map((x) => x.op),
      h,
    )
    expect(Object.fromEntries(h)).toEqual({ referer: ['https://deepl.com/'] })
    const r = new Map<string, string[]>()
    applyHeaderOps(
      out.responseHeaders.map((x) => x.op),
      r,
    )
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
      { id: 13, action: { type: 'block' }, condition: { urlFilter: 'ünïcode-ad' } },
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
      'https://a.com/ÜNÏCODE-AD',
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
 * 拿 AdBlock 6.57.0 默认开着的真规则（6.4 万条）对照：录下的 bilibili 首页请求、按规则编出来的一批会对上的网址，
 * 带索引和逐条全比结果一样，并报每个请求各要多少毫秒。真包只在本机：没有 CN_EXT_FIXTURES 就跳过
 */
const FIX = process.env.CN_EXT_FIXTURES?.replace(/^~(?=\/)/, homedir())
const ADBLOCK = FIX && existsSync(FIX) ? readdirSync(FIX).find((d) => d.startsWith('gighmmpiobklfepjocnamgkkbiglidom-')) : undefined
const REPLAY = process.env.CN_EXT_REPLAY?.replace(/^~(?=\/)/, homedir())
describe.skipIf(!ADBLOCK)('AdBlock 真规则：带索引和逐条全比一样', () => {
  it('录下的网页请求、按规则编的网址，几种资源类型、发起方都一样；报每个请求的毫秒数', () => {
    const dir = join(FIX!, ADBLOCK!)
    const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { declarative_net_request: { rule_resources: { id: string; path: string; enabled: boolean }[] } }
    const rules: ExtRules['rules'] = []
    for (const r of m.declarative_net_request.rule_resources.filter((x) => x.enabled)) {
      for (const raw of JSON.parse(readFileSync(join(dir, r.path), 'utf8')) as unknown[]) {
        try {
          rules.push({ rulesetId: r.id, rule: compileRule(raw) })
        } catch {
          // 和软件里一样：写错的那条跳过
        }
      }
    }
    expect(rules.length).toBeGreaterThan(60_000)
    const all: ExtRules = { extensionId: 'gighmmpiobklfepjocnamgkkbiglidom', hostAccess: () => true, needsHostForAll: false, rules }
    const t0 = performance.now()
    const fast = indexed(all)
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
        const a = decide([all], r)
        slowMs += performance.now() - t
        t = performance.now()
        const b = decide([fast], r)
        fastMs += performance.now() - t
        expect(plainOutcome(b), `${u} ${k.type} ${k.initiator}`).toBe(plainOutcome(a))
        if (a.cancel) blocked++
        n++
      }
    console.log(`AdBlock 真规则 ${rules.length} 条，${n} 次判定（${list.length} 个网址 × ${kinds.length} 种），拦下 ${blocked} 次，一模一样；建索引 ${Math.round(buildMs)} 毫秒；每个请求：逐条全比 ${(slowMs / n).toFixed(2)} 毫秒，带索引 ${(fastMs / n).toFixed(3)} 毫秒`)
    expect(blocked).toBeGreaterThan(n / 10)
  }, 600_000)
})
