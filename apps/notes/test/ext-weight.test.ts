/**
 * 「资源占用低 / 中 / 高」的估法（shared/ext-weight.ts）每条规则各一条，加上读插件文件量的几样（main/web/ext-weight-files.ts）、
 * 「从 Chrome 导入」清单默认勾哪些（pickedByDefault）。
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { weightFacts, weightOfDir } from '../src/main/web/ext-weight-files'
import { pickedByDefault, weightOf } from '../src/shared/ext-weight'
import type { ChromeExtensionCandidate } from '../src/shared/web-api'

const mv3 = (extra: Record<string, unknown> = {}) => ({ manifest_version: 3, background: { service_worker: 'bg.js' }, ...extra })
const cs = (matches: string[], more: Record<string, unknown> = {}) => ({ content_scripts: [{ matches, js: ['c.js'], ...more }] })

describe('weightOf', () => {
  it('什么都不碰的（只在点按钮时干活）：低，没有理由', () => {
    expect(weightOf(mv3({ permissions: ['storage', 'activeTab', 'contextMenus'] }))).toEqual({ weight: 'low', why: [] })
  })

  it('MV2 常驻后台页（没写 persistent: false）+3；写了 persistent: false 的事件页不算；MV3 的 service worker 不算', () => {
    expect(weightOf({ manifest_version: 2, background: { scripts: ['bg.js'] } }).why).toEqual(['后台一直运行'])
    expect(weightOf({ manifest_version: 2, background: { page: 'bg.html', persistent: true } }).weight).toBe('mid')
    expect(weightOf({ manifest_version: 2, background: { scripts: ['bg.js'], persistent: false } }).why).toEqual([])
    expect(weightOf(mv3()).why).toEqual([])
  })

  it('后台脚本 0.8 MB 以上 +1、1.5 MB 以上 +2（常驻内存跟它走：ChatGPT 0.8 MB、AdBlock 3.5 MB）；小的不算', () => {
    expect(weightOf(mv3(), { bgBytes: 600 * 1024 }).why).toEqual([])
    expect(weightOf(mv3(), { bgBytes: 853 * 1024 })).toEqual({ weight: 'low', why: ['后台脚本 0.8 MB，常驻内存多'] })
    expect(weightOf(mv3(), { bgBytes: 2.3 * 1024 * 1024 })).toEqual({ weight: 'mid', why: ['后台脚本 2.3 MB，常驻内存多'] })
  })

  it('offscreen 加 alarms（隐藏页面加定时器，后台不会闲下来停）+1；只有其中一样不算', () => {
    expect(weightOf(mv3({ permissions: ['offscreen', 'alarms'] }))).toEqual({ weight: 'low', why: ['定时唤醒，后台一直运行'] })
    expect(weightOf(mv3({ permissions: ['offscreen'] })).why).toEqual([])
    expect(weightOf(mv3({ permissions: ['alarms'] })).why).toEqual([])
    // ChatGPT 那样：后台脚本 0.8 MB + 隐藏页面和定时器 = 中
    expect(weightOf(mv3({ permissions: ['offscreen', 'alarms'] }), { bgBytes: 853 * 1024 }).weight).toBe('mid')
  })

  it('webRequest 加上所有网站的权限：每个网络请求都唤醒后台 +2；只看几个网站的不算', () => {
    expect(weightOf(mv3({ permissions: ['webRequest'], host_permissions: ['<all_urls>'] }))).toEqual({ weight: 'mid', why: ['每个网络请求都唤醒后台'] })
    expect(weightOf(mv3({ permissions: ['webRequest'], host_permissions: ['https://github.com/*'] })).why).toEqual([])
    // MV2 把网址写在 permissions 里
    expect(weightOf({ manifest_version: 2, permissions: ['webRequest', '*://*/*'] }).why).toEqual(['每个网络请求都唤醒后台'])
  })

  it('webNavigation 不记分（量下来不多占）', () => {
    expect(weightOf(mv3({ permissions: ['webNavigation'] }))).toEqual({ weight: 'low', why: [] })
  })

  it('内容脚本注入所有网站 +1（<all_urls>、*://*/*、http(s)://*/*）；只在几个网站上的不算；只有 css 也算；什么都不注入的一组不算', () => {
    for (const p of ['<all_urls>', '*://*/*', 'https://*/*', 'http://*/*']) expect(weightOf(mv3(cs([p]))), p).toEqual({ weight: 'low', why: ['每个网页都注入脚本'] })
    expect(weightOf(mv3(cs(['https://github.com/*', 'https://*.youtube.com/*']))).why).toEqual([])
    expect(weightOf(mv3({ content_scripts: [{ matches: ['<all_urls>'], css: ['a.css'] }] })).why).toEqual(['每个网页都注入脚本'])
    expect(weightOf(mv3({ content_scripts: [{ matches: ['<all_urls>'] }] })).why).toEqual([])
  })

  it('all_frames、document_start 不另记分：Global Speed、Eagle、iCloud 密码那样注入所有网站、每个框架、一开始就运行的，量下来不多占，算低', () => {
    expect(weightOf(mv3({ permissions: ['webNavigation'], ...cs(['<all_urls>'], { all_frames: true, run_at: 'document_start' }) }))).toEqual({ weight: 'low', why: ['每个网页都注入脚本'] })
  })

  it('每个网页注入的脚本超过 1 MB +1，写多大', () => {
    expect(weightOf(mv3(cs(['<all_urls>'])), { scriptBytes: 900 * 1024 }).why).toEqual(['每个网页都注入脚本'])
    expect(weightOf(mv3(cs(['<all_urls>'])), { scriptBytes: 1.6 * 1024 * 1024 })).toEqual({ weight: 'mid', why: ['每个网页都注入脚本', '每个网页注入 1.6 MB 脚本'] })
  })

  it('拦截规则 1 万条以上 +1（写成「6.5 万条，常驻内存」）；少于 1 万条不算（建了索引不拖慢网页）', () => {
    expect(weightOf(mv3(), { dnrRules: 3000 }).why).toEqual([])
    expect(weightOf(mv3(), { dnrRules: 64606 })).toEqual({ weight: 'low', why: ['拦截规则 6.5 万条，常驻内存'] })
  })

  it('MV2 的 webRequestBlocking +2；MV3 里 Chrome 不给（只给企业策略装的），不算', () => {
    expect(weightOf({ manifest_version: 2, background: { scripts: ['b.js'], persistent: false }, permissions: ['webRequest', 'webRequestBlocking', 'https://a.com/*'] }).why).toEqual(['拦截每个网络请求'])
    expect(weightOf(mv3({ permissions: ['webRequestBlocking'] })).why).toEqual([])
  })

  it('体积超过 100 MB +1', () => {
    expect(weightOf(mv3(), { bytes: 60 * 1024 * 1024 }).why).toEqual([])
    expect(weightOf(mv3(), { bytes: 355 * 1024 * 1024 }).why).toEqual(['体积 355 MB'])
  })

  it('合起来：≥ 4 高、2–3 中、0–1 低；AdBlock 那样的理由先说内存', () => {
    expect(weightOf(mv3(cs(['<all_urls>']))).weight).toBe('low')
    expect(weightOf(mv3({ permissions: ['offscreen', 'alarms'], ...cs(['<all_urls>']) })).weight).toBe('mid')
    expect(weightOf(mv3({ permissions: ['webRequest'], host_permissions: ['<all_urls>'], ...cs(['<all_urls>']) }), { dnrRules: 12000 }).weight).toBe('high')
    expect(weightOf(mv3({ permissions: ['webRequest', 'alarms'], host_permissions: ['<all_urls>'], ...cs(['<all_urls>'], { all_frames: true }) }), { bgBytes: 3.5 * 1024 * 1024, dnrRules: 64606, bytes: 355 * 1024 * 1024 })).toEqual({
      weight: 'high',
      why: ['后台脚本 3.5 MB，常驻内存多', '每个网络请求都唤醒后台', '每个网页都注入脚本', '拦截规则 6.5 万条，常驻内存', '体积 355 MB'],
    })
  })
})

describe('读插件文件量的几样（ext-weight-files.ts）', () => {
  it('开着的拦截规则条数、整个插件多大、注入所有网站的脚本多大；规则集的开关以插件运行时改的为准', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cn-ext-weight-'))
    mkdirSync(join(dir, 'rules'))
    writeFileSync(join(dir, 'rules', 'a.json'), JSON.stringify(Array.from({ length: 1200 }, (_, i) => ({ id: i + 1 }))))
    writeFileSync(join(dir, 'rules', 'b.json'), JSON.stringify(Array.from({ length: 30000 }, (_, i) => ({ id: i + 1 }))))
    writeFileSync(join(dir, 'all.js'), 'x'.repeat(2000))
    writeFileSync(join(dir, 'gh.js'), 'y'.repeat(5000))
    const m = {
      manifest_version: 3,
      version: '1.0',
      content_scripts: [
        { matches: ['<all_urls>'], js: ['all.js', '/all.js', '../outside.js'] },
        { matches: ['https://github.com/*'], js: ['gh.js'] },
      ],
      declarative_net_request: {
        rule_resources: [
          { id: 'a', path: 'rules/a.json', enabled: true },
          { id: 'b', path: 'rules/b.json', enabled: false },
          { id: 'c', path: '../../etc/passwd', enabled: true },
        ],
      },
    }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m))
    const f = await weightFacts(dir, m)
    // 同一个脚本写了两遍只算一遍；跳出插件文件夹的路径不读
    expect(f.scriptBytes).toBe(2000)
    expect(f.dnrRules).toBe(1200)
    expect(f.bytes).toBeGreaterThan(2000 + 5000 + 1200 * 8)
    expect((await weightOfDir(dir, m)).why).toEqual(['每个网页都注入脚本'])
    // 插件运行时把 b 打开、a 关掉，又加了 500 条动态规则
    expect((await weightOfDir(dir, m, { dynamic: 500, enabledRulesets: ['b'] })).why).toEqual(['每个网页都注入脚本', '拦截规则 3.1 万条，常驻内存'])
  })

  it('后台脚本连它静态 import、importScripts 的文件一起算，同一个文件只算一遍；网址、跳出插件文件夹的不读', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cn-ext-bg-'))
    mkdirSync(join(dir, 'assets'))
    // 只有几行的装载器，真东西在 import 的文件里（Claude、Global Speed 这样）
    writeFileSync(join(dir, 'loader.js'), `import './assets/main.js'\nimport "https://cdn.example.com/x.js"\n`)
    writeFileSync(join(dir, 'assets', 'main.js'), `import { a } from './util.js'\nexport * from "/assets/util.js"\nimportScripts('../legacy.js', 'x')\n` + 'm'.repeat(5000))
    writeFileSync(join(dir, 'assets', 'util.js'), 'u'.repeat(3000))
    writeFileSync(join(dir, 'legacy.js'), 'l'.repeat(1000))
    const m = { manifest_version: 3, version: '2.0', background: { service_worker: 'loader.js', type: 'module' } }
    const f = await weightFacts(dir, m)
    const size = (await import('node:fs')).statSync
    const want = ['loader.js', 'assets/main.js', 'assets/util.js', 'legacy.js'].reduce((n, x) => n + size(join(dir, x)).size, 0)
    expect(f.bgBytes).toBe(want)
    // MV2 的 scripts
    writeFileSync(join(dir, 'a.js'), 'a'.repeat(100))
    writeFileSync(join(dir, 'b.js'), 'b'.repeat(200))
    expect((await weightFacts(dir, { manifest_version: 2, version: '1', background: { scripts: ['a.js', 'b.js', '../../x.js'] } })).bgBytes).toBe(300)
  })
})

describe('「从 Chrome 导入」默认勾哪些', () => {
  const c = (more: Partial<ChromeExtensionCandidate>): ChromeExtensionCandidate => ({ id: 'a', name: 'a', version: '1', missing: [], weight: 'low', weightWhy: [], disabledInChrome: false, ...more })
  it('能用、资源占用低、Chrome 里开着的勾上', () => expect(pickedByDefault(c({}))).toBe(true))
  it('资源占用中、高的不勾', () => {
    expect(pickedByDefault(c({ weight: 'mid' }))).toBe(false)
    expect(pickedByDefault(c({ weight: 'high' }))).toBe(false)
  })
  it('部分能用（缺接口、和 Chrome 不全一样）的不勾', () => {
    expect(pickedByDefault(c({ missing: ['proxy'] }))).toBe(false)
    expect(pickedByDefault(c({ limited: ['identity'] }))).toBe(false)
  })
  it('Chrome 里关着的不勾', () => expect(pickedByDefault(c({ disabledInChrome: true }))).toBe(false))
  it('导入过的照它现在开没开，不管能不能用、占不占资源', () => {
    expect(pickedByDefault(c({ weight: 'high', imported: { enabled: true } }))).toBe(true)
    expect(pickedByDefault(c({ imported: { enabled: false } }))).toBe(false)
  })
})
