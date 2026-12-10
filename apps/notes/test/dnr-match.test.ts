import { describe, expect, it } from 'vitest'
import { applyHeaderOps, compileRule, decide, type ExtRules, hostPermits, type Request, type Rule, urlFilterToRegExp } from '../src/main/web/ext-api/dnr-match'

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
