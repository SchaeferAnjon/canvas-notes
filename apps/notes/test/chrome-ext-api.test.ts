/**
 * Chrome 插件补的接口（task-d0gek）：网址匹配、crx 拆包验签名、onInstalled / onStartup 该发哪个、用户脚本的参数、能不能用的判断。
 * 真的 Global Speed 包：CN_EXT_CRX 指到一个从商店下的 .crx（平时跳过）。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { buildCrx } from '../e2e/fake-crx'
import { limitedApis, missingApis, verdictOf } from '../src/main/web/compat'
import { permissionWarning, verdictOfRow } from '../src/shared/extension-apis'
import { extensionId, readCrx } from '../src/main/web/crx'
import { Lifecycle } from '../src/main/web/ext-api/lifecycle'
import { glob, matchPattern, urlMatches } from '../src/main/web/ext-api/match'
import { parseScript, worldNumber } from '../src/main/web/ext-api/user-scripts'
import { readZip } from '../src/main/zip'

describe('网址匹配（match pattern / glob）', () => {
  it('scheme、域名、子域名、端口、路径', () => {
    expect(matchPattern('https://*/*', 'https://www.youtube.com/watch?v=1')).toBe(true)
    expect(matchPattern('https://*/*', 'http://example.com/')).toBe(false)
    expect(matchPattern('*://*.example.com/*', 'http://a.b.example.com/x')).toBe(true)
    expect(matchPattern('*://*.example.com/*', 'https://example.com/')).toBe(true)
    expect(matchPattern('*://*.example.com/*', 'https://notexample.com/')).toBe(false)
    expect(matchPattern('*://*/*', 'file:///tmp/a.html')).toBe(false)
    expect(matchPattern('file:///*', 'file:///tmp/a.html')).toBe(true)
    expect(matchPattern('http://127.0.0.1:8080/*', 'http://127.0.0.1:8080/a')).toBe(true)
    expect(matchPattern('http://127.0.0.1:8080/*', 'http://127.0.0.1:9090/a')).toBe(false)
    expect(matchPattern('https://example.com/foo*', 'https://example.com/foobar?q=1')).toBe(true)
    expect(matchPattern('https://example.com/foo', 'https://example.com/foobar')).toBe(false)
    expect(matchPattern('<all_urls>', 'chrome-extension://abc/x.html')).toBe(false)
    expect(matchPattern('<all_urls>', 'https://a.com/')).toBe(true)
    expect(matchPattern('not a pattern', 'https://a.com/')).toBe(false)
  })
  it('glob 和 include / exclude', () => {
    expect(glob('https://*.a.com/?x', 'https://w.a.com/1x')).toBe(true)
    expect(glob('*.(a)', 'q.(a)')).toBe(true)
    const f = { matches: ['https://*/*'], excludeMatches: ['https://bad.com/*'], includeGlobs: ['*watch*'], excludeGlobs: ['*shorts*'] }
    expect(urlMatches(f, 'https://y.com/watch?v=1')).toBe(true)
    expect(urlMatches(f, 'https://bad.com/watch')).toBe(false)
    expect(urlMatches(f, 'https://y.com/home')).toBe(false)
    expect(urlMatches(f, 'https://y.com/watch/shorts/1')).toBe(false)
    expect(urlMatches({}, 'https://y.com/')).toBe(false)
  })
})

describe('crx 第 3 版', () => {
  const manifest = JSON.stringify({ manifest_version: 3, name: '假插件', version: '1.2.0' })
  it('拆出 zip、id 和写进 manifest 的 key 对得上', () => {
    const { id, crx } = buildCrx({ 'manifest.json': manifest, 'a/b.js': 'console.log(1)' }, { otherKey: true })
    const c = readCrx(crx, id)
    expect(c.id).toBe(id)
    expect(extensionId(Buffer.from(c.key, 'base64'))).toBe(id)
    const z = readZip(c.zip)
    expect(z.get('manifest.json')!.toString()).toBe(manifest)
    expect(z.get('a/b.js')!.toString()).toBe('console.log(1)')
  })
  it('改过的包、不是 crx、id 不对都报错', () => {
    const { id, crx } = buildCrx({ 'manifest.json': manifest }, { tamper: true })
    expect(() => readCrx(crx, id)).toThrow('签名对不上')
    expect(() => readCrx(Buffer.from('PK\x03\x04 hello'))).toThrow('不是 Chrome 插件包')
    const ok = buildCrx({ 'manifest.json': manifest })
    expect(() => readCrx(ok.crx, 'a'.repeat(32))).toThrow('另一个插件')
    const v2 = Buffer.from(ok.crx)
    v2.writeUInt32LE(2, 4)
    expect(() => readCrx(v2)).toThrow('第 2 版')
  })
  it.skipIf(!process.env.CN_EXT_CRX)('商店下的真包（CN_EXT_CRX）', () => {
    const c = readCrx(readFileSync(process.env.CN_EXT_CRX!))
    expect(readZip(c.zip).has('manifest.json')).toBe(true)
    expect(extensionId(Buffer.from(c.key, 'base64'))).toBe(c.id)
  })
})

describe('onInstalled / onStartup', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cn-lifecycle-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  it('第一次装 install；同一次开软件里后台再起来不发；重开软件 onStartup；换版本 update 带旧版本', () => {
    const file = join(dir, 'lifecycle.json')
    let version = '1.0.0'
    const a = new Lifecycle(file, () => version)
    expect(a.next('x')).toEqual({ event: 'onInstalled', details: { reason: 'install' } })
    expect(a.next('x')).toBeNull()
    const b = new Lifecycle(file, () => version)
    expect(b.next('x')).toEqual({ event: 'onStartup' })
    expect(b.next('x')).toBeNull()
    version = '1.1.0'
    const c = new Lifecycle(file, () => version)
    expect(c.next('x')).toEqual({ event: 'onInstalled', details: { reason: 'update', previousVersion: '1.0.0' } })
    c.forget('x')
    expect(new Lifecycle(file, () => version).next('x')).toEqual({ event: 'onInstalled', details: { reason: 'install' } })
    expect(new Lifecycle(file, () => null).next('y')).toBeNull()
  })
  it('从 Chrome 导入的第一次发 chrome_update，不发 install，不开欢迎页（task-hvl0d）', () => {
    const file = join(dir, 'lifecycle-import.json')
    let version = '2.0.0'
    const a = new Lifecycle(file, () => version, (id) => id === 'imp')
    expect(a.next('imp')).toEqual({ event: 'onInstalled', details: { reason: 'chrome_update' } })
    expect(a.next('new')).toEqual({ event: 'onInstalled', details: { reason: 'install' } })
    // 之后照常：重开 onStartup，换版本 update
    expect(new Lifecycle(file, () => version, () => true).next('imp')).toEqual({ event: 'onStartup' })
    version = '2.1.0'
    expect(new Lifecycle(file, () => version, () => true).next('imp')).toEqual({ event: 'onInstalled', details: { reason: 'update', previousVersion: '2.0.0' } })
  })
})

describe('用户脚本的参数', () => {
  it('留认得的字段，id 和 js 不对报错', () => {
    expect(parseScript({ id: 'a', matches: ['https://*/*', 3], js: [{ code: '1' }, { file: 'x.js' }], runAt: 'document_start', world: 'MAIN', junk: 1 })).toEqual({
      id: 'a',
      matches: ['https://*/*'],
      js: [{ code: '1' }, { file: 'x.js' }],
      runAt: 'document_start',
      world: 'MAIN',
    })
    expect(() => parseScript({ id: '_x' })).toThrow('Invalid script id')
    expect(() => parseScript({ id: 'a', js: [{}] })).toThrow('code or file')
  })
  it('每个插件、每个 worldId 一个世界编号，不碰 Electron 预加载的 999', () => {
    expect(worldNumber('a')).toBe(worldNumber('a'))
    expect(worldNumber('a')).not.toBe(worldNumber('b'))
    expect(worldNumber('a', 'w1')).not.toBe(worldNumber('a'))
    expect(worldNumber('a')).toBeGreaterThanOrEqual(2000)
  })
})

describe('能不能用', () => {
  it('补了的 userScripts、offscreen、tabCapture（声音和画面）都不算缺，也不算只补了一部分', () => {
    const m = { permissions: ['storage', 'tabCapture', 'webNavigation', 'scripting', 'offscreen', 'userScripts', 'contextMenus'] }
    expect(missingApis(m)).toEqual([])
    expect(limitedApis(m)).toEqual([])
    expect(verdictOfRow({ missing: [], limited: limitedApis(m) }).text).toBe('能用')
    // nativeMessaging、identity 第三步补上了，没有确定用不了的接口：缺的只算部分能用
    expect(verdictOf(['proxy'], [])).toBe('partial')
    expect(verdictOf([], ['identity'])).toBe('partial')
    expect(verdictOf([], [])).toBe('ok')
  })
})

describe('可选权限问用户时的说法', () => {
  it('网址、所有网站、子网域、接口权限、没收的', () => {
    expect(permissionWarning('http://localhost/*')).toBe('读取和更改你在 localhost 上的数据')
    expect(permissionWarning('<all_urls>')).toBe('读取和更改你在所有网站上的数据')
    expect(permissionWarning('*://*/*')).toBe('读取和更改你在所有网站上的数据')
    expect(permissionWarning('https://*.example.com/*')).toBe('读取和更改你在 example.com 及其子网域上的数据')
    expect(permissionWarning('webRequest')).toBe('查看网页的网络请求')
    // 照 Chrome 的权限提示：proxy 能看所有网络请求，说法同所有网站（task-9ht1l 补进说法表）
    expect(permissionWarning('proxy')).toBe('读取和更改你在所有网站上的数据')
    expect(permissionWarning('fontSettings')).toBe('使用字体设置')
    expect(permissionWarning('alarms')).toBe('使用 chrome.alarms')
  })
})

describe('从 Chrome 导入时插件的存储一起搬（task-16jb3）', () => {
  it('拷 chrome.storage、IndexedDB，不拷锁；分区里已经有的不动；Chrome 里没有的不建', async () => {
    const { copyExtensionStorage } = await import('../src/main/web/chrome-data')
    const { mkdirSync, writeFileSync, existsSync } = await import('node:fs')
    const root = mkdtempSync(join(tmpdir(), 'cn-ext-storage-'))
    const chrome = join(root, 'chrome')
    const part = join(root, 'part')
    const id = 'a'.repeat(32)
    const other = 'b'.repeat(32)
    const les = join(chrome, 'Default', 'Local Extension Settings')
    for (const x of [id, other]) {
      mkdirSync(join(les, x), { recursive: true })
      writeFileSync(join(les, x, '000003.log'), 'chrome-' + x)
      writeFileSync(join(les, x, 'LOCK'), '')
    }
    mkdirSync(join(chrome, 'Default', 'IndexedDB', `chrome-extension_${id}_0.indexeddb.leveldb`), { recursive: true })
    writeFileSync(join(chrome, 'Default', 'IndexedDB', `chrome-extension_${id}_0.indexeddb.leveldb`, 'CURRENT'), 'x')
    // 分区里 other 已经有（在软件里用过）
    mkdirSync(join(part, 'Local Extension Settings', other), { recursive: true })
    writeFileSync(join(part, 'Local Extension Settings', other, '000003.log'), 'mine')
    const before = process.env.CN_CHROME_ROOT
    process.env.CN_CHROME_ROOT = chrome
    try {
      expect(await copyExtensionStorage('Default', id, part)).toEqual([join('Local Extension Settings', id), join('IndexedDB', `chrome-extension_${id}_0.indexeddb.leveldb`)])
      expect(readFileSync(join(part, 'Local Extension Settings', id, '000003.log'), 'utf8')).toBe('chrome-' + id)
      expect(existsSync(join(part, 'Local Extension Settings', id, 'LOCK'))).toBe(false)
      expect(existsSync(join(part, 'Sync Extension Settings'))).toBe(false)
      expect(await copyExtensionStorage('Default', other, part)).toEqual([])
      expect(readFileSync(join(part, 'Local Extension Settings', other, '000003.log'), 'utf8')).toBe('mine')
    } finally {
      if (before === undefined) delete process.env.CN_CHROME_ROOT
      else process.env.CN_CHROME_ROOT = before
      rmSync(root, { recursive: true, force: true })
    }
  })
})
