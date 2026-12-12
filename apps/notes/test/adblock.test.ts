/**
 * 拦广告的纯函数（shared/plugins/adblock.ts，task-m73jf）：设置读出来一项项查（同一份只查一次）、暂停 / 恢复一个网站、
 * 例外网站和订阅打的字、自定义规则加一条和导入、统计按天记和汇总（今天、近 7 天、拦得最多的网站、这个网站）。
 */
import { describe, expect, it } from 'vitest'
import { addHit, addRule, hidesOf, allowed, type AdStats, dayBack, dayKey, DEFAULTS, mergeRules, normalizeAdblock, normalizeStats, numText, pruneStats, siteCount, siteInput, subInput, summarize, toggleSite } from '../src/shared/plugins/adblock'

const NOW = new Date(2026, 11, 11, 15, 0).getTime()

describe('设置', () => {
  it('坏的、旧的设置读出来是默认值；旧版只有 allow 的照样认', () => {
    expect(normalizeAdblock(null)).toEqual(DEFAULTS)
    const s = normalizeAdblock({ allow: ['www.Docs.example', 'bad host', 3], lists: { 'easylist-china': true, easylist: 'x' }, subs: [{ url: 'ftp://a.b/c' }, { url: 'https://a.example/l.txt' }, { url: 'https://a.example/l.txt' }], custom: 5, badge: false })
    expect(s.allow).toEqual(['docs.example'])
    expect(s.lists).toEqual({ easylist: true, easyprivacy: true, 'easylist-china': true, 'fanboy-annoyance': false })
    expect(s.subs).toEqual([{ url: 'https://a.example/l.txt' }])
    expect(s.custom).toBe('')
    expect(s.badge).toBe(false)
    expect(s.reload).toBe(true)
  })
  it('同一份存着的设置只查一次（主进程每个请求都读设置）', () => {
    const raw = { allow: ['a.example'] }
    expect(normalizeAdblock(raw)).toBe(normalizeAdblock(raw))
    expect(normalizeAdblock({ ...raw })).not.toBe(normalizeAdblock(raw))
  })
  it('暂停：加上这个网站、记下时间；恢复：拿掉盖住它的那一条（上一级网站也算）', () => {
    const p = toggleSite({ allow: [], allowAt: {} }, 'news.example.com', NOW)
    expect(p).toEqual({ allow: ['news.example.com'], allowAt: { 'news.example.com': NOW }, paused: true, hit: 'news.example.com' })
    const r = toggleSite({ allow: ['example.com', 'b.example'], allowAt: { 'example.com': 1 } }, 'news.example.com', NOW)
    expect(r).toEqual({ allow: ['b.example'], allowAt: {}, paused: false, hit: 'example.com' })
    expect(allowed(['example.com'], 'https://news.example.com/a')).toBe(true)
    expect(allowed(['example.com'], 'https://notexample.com/')).toBe(false)
  })
  it('例外网站、订阅打的字', () => {
    expect(siteInput(' https://www.Docs.example/a/b ')).toBe('docs.example')
    expect(siteInput('docs.example')).toBe('docs.example')
    expect(siteInput('localhost')).toBe('')
    expect(siteInput('不是网址')).toBe('')
    expect(subInput('https://a.example/list.txt')).toBe('https://a.example/list.txt')
    expect(subInput('ftp://a.example/list.txt')).toBe('')
    expect(subInput('a.example')).toBe('')
  })
})

describe('自定义规则', () => {
  it('加一条：一样的不加，接在最后一行后面', () => {
    expect(addRule('', 'a.example##.x')).toBe('a.example##.x\n')
    expect(addRule('b##.y', 'a.example##.x')).toBe('b##.y\na.example##.x\n')
    expect(addRule('a.example##.x\n', ' a.example##.x ')).toBe('a.example##.x\n')
  })
  it('导入：去掉空行、[Adblock Plus] 头和已经有的；数新加了几条（注释不算）', () => {
    const r = mergeRules('a##.x\n', '[Adblock Plus 2.0]\n! 注释\n\na##.x\n||ads.example^\r\n')
    expect(r).toEqual({ custom: 'a##.x\n! 注释\n||ads.example^\n', added: 1 })
    expect(mergeRules('a##.x', 'a##.x\n')).toEqual({ custom: 'a##.x', added: 0 })
  })
  it('数字的写法', () => {
    expect(numText(8930)).toBe('8,930')
  })
})

describe('还没合进引擎的隐藏规则', () => {
  it('只要新加的「网站##选择器」「##选择器」；合进引擎的、网络规则、#@#、##+js、带 ~ 的都不要；网站去掉 www、可以几个', () => {
    const inEngine = 'a.example##.old\n||ads.example^\n'
    const custom = inEngine + 'a.example###newsletter\n##.everywhere\nwww.B.example,c.example##div.promo\n||new.example^\na.example#@#.x\na.example##+js(foo)\n~d.example##.y\n'
    expect(hidesOf(custom, inEngine)).toEqual([
      { domains: ['a.example'], css: '#newsletter { display: none !important; }' },
      { domains: [], css: '.everywhere { display: none !important; }' },
      { domains: ['b.example', 'c.example'], css: 'div.promo { display: none !important; }' },
    ])
    expect(hidesOf(custom, custom)).toEqual([])
  })
})

describe('统计', () => {
  it('按天记、按网站记；一天最多记 300 个网站，再多的只算总数', () => {
    const s: AdStats = {}
    const d = dayKey(NOW)
    expect(d).toBe('2026-12-11')
    addHit(s, d, 'a.example', 'ads')
    addHit(s, d, 'a.example', 'tracking')
    addHit(s, d, '', 'ads')
    expect(s[d]).toEqual({ ads: 2, tracking: 1, sites: { 'a.example': 2 } })
    for (let i = 0; i < 310; i++) addHit(s, d, `s${i}.example`, 'ads')
    expect(Object.keys(s[d]!.sites)).toHaveLength(300)
    expect(s[d]!.ads).toBe(312)
  })
  it('汇总：7 天的柱子（最后一天是今天）、近 7 天、跟踪多少、拦得最多的 5 个网站、这个网站（子域名一起算）', () => {
    const s: AdStats = {}
    addHit(s, dayBack(NOW, 0), 'news.example.com', 'ads', 5)
    addHit(s, dayBack(NOW, 1), 'example.com', 'tracking', 3)
    addHit(s, dayBack(NOW, 6), 'tube.example', 'ads', 10)
    addHit(s, dayBack(NOW, 7), 'old.example', 'ads', 99)
    const sum = summarize(s, NOW)
    expect(sum.days.map((x) => x.day)).toEqual(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'])
    expect(sum.days.map((x) => x.n)).toEqual([10, 0, 0, 0, 0, 3, 5])
    expect(sum.today).toBe(5)
    expect(sum.week).toBe(18)
    expect(sum.weekTracking).toBe(3)
    expect(sum.top).toEqual([
      { site: 'tube.example', n: 10 },
      { site: 'news.example.com', n: 5 },
      { site: 'example.com', n: 3 },
    ])
    expect(siteCount(sum, 'example.com')).toBe(8)
    expect(siteCount(sum, 'news.example.com')).toBe(5)
  })
  it('只留 30 天；读出来的坏数据丢掉', () => {
    const s: AdStats = { [dayBack(NOW, 29)]: { ads: 1, tracking: 0, sites: {} }, [dayBack(NOW, 30)]: { ads: 1, tracking: 0, sites: {} } }
    expect(Object.keys(pruneStats(s, NOW))).toEqual([dayBack(NOW, 29)])
    expect(normalizeStats({ '2026-12-11': { ads: 2, tracking: -1, sites: { 'a.example': 2, 'bad host': 1 } }, x: {} })).toEqual({ '2026-12-11': { ads: 2, tracking: 0, sites: { 'a.example': 2 } } })
  })
})
