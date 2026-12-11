/**
 * 商店插件：商店签名检查、自动更新、第一次启动自动装（task-9ht1l）。
 * 真包：CN_REAL_CRX_DIR 指到放着 immersive.crx、adblock.crx、globalspeed.crx 的文件夹（商店下的原样，平时跳过）。
 * 更新、自动装用本机假服务器（127.0.0.1，系统挑端口），不对外连。
 */
import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildCrx, TEST_PUBLISHER_HASH } from '../e2e/fake-crx'
import { PUBLISHER_KEY_HASH, readCrx } from '../src/main/web/crx'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined, removeHandler: () => undefined }, webContents: { getAllWebContents: () => [] } }))

const manifest = (version: string, extra: object = {}) => JSON.stringify({ manifest_version: 3, name: '单词本', version, ...extra })

describe('商店签名', () => {
  it('Chromium crx_verifier.cc 的 kPublisherKeyHash', () => {
    expect(PUBLISHER_KEY_HASH).toBe('61f7f2a6bfcf74cd0bc1fe2497cc9b04254c658f79f2145392867ea8366367cf')
  })
  it('带商店签名的过；开发者自己签、没有商店签名的不过；不要求商店签名时（老的调用）照旧过', () => {
    const ok = buildCrx({ 'manifest.json': manifest('1.0.0') })
    expect(readCrx(ok.crx, ok.id, [TEST_PUBLISHER_HASH]).id).toBe(ok.id)
    const self = buildCrx({ 'manifest.json': manifest('1.0.0') }, { publisher: false })
    expect(() => readCrx(self.crx, self.id, [PUBLISHER_KEY_HASH, TEST_PUBLISHER_HASH])).toThrow('插件包里没有 Chrome 应用商店的签名')
    expect(readCrx(self.crx, self.id).id).toBe(self.id)
    // 假商店签名不是真商店的：只认真的那一个时不过
    expect(() => readCrx(ok.crx, ok.id, [PUBLISHER_KEY_HASH])).toThrow('没有 Chrome 应用商店的签名')
  })
  it('改一个字节（zip 里、头里的签名）都不过', () => {
    const ok = buildCrx({ 'manifest.json': manifest('1.0.0'), 'a.js': 'console.log(1)' })
    const z = Buffer.from(ok.crx)
    z[z.length - 40] ^= 1
    expect(() => readCrx(z, ok.id, [TEST_PUBLISHER_HASH])).toThrow('签名对不上')
    // 头里最后一份证明（商店签名）的最后一个字节
    const h = Buffer.from(ok.crx)
    const headerEnd = 12 + h.readUInt32LE(8)
    const at = h.lastIndexOf(Buffer.from([0x82, 0xf1, 0x04]), headerEnd) - 1
    h[at] ^= 1
    expect(() => readCrx(h, ok.id, [TEST_PUBLISHER_HASH])).toThrow(/签名对不上|签名不完整|头坏了/)
  })
  const REAL = process.env.CN_REAL_CRX_DIR
  it.skipIf(!REAL)('商店下的三个真包都带商店签名、都过；改一个字节不过（CN_REAL_CRX_DIR）', () => {
    const ids: Record<string, string> = { 'immersive.crx': 'bpoadfkcbjbfhfodiogcnhhhpibjhbnh', 'adblock.crx': 'gighmmpiobklfepjocnamgkkbiglidom', 'globalspeed.crx': 'jpbjcnkcffbooppibceonlgknpkniiff' }
    for (const [file, id] of Object.entries(ids)) {
      const buf = readFileSync(join(REAL!, file))
      expect(readCrx(buf, id, [PUBLISHER_KEY_HASH]).id).toBe(id)
      const bad = Buffer.from(buf)
      bad[bad.length - 100] ^= 1
      expect(() => readCrx(bad, id, [PUBLISHER_KEY_HASH])).toThrow('签名对不上')
    }
  })
})

describe('更新协议、版本、商店地址', async () => {
  const { compareVersions, parseUpdateXml } = await import('../src/main/web/ext-update')
  const { isStoreUpdateUrl, isNetworkError } = await import('../src/main/web/chrome-store')
  it('照 clients2.google.com 2026-12-11 的真回答（三个公开插件，一个有新版、两个没有）', () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?><gupdate xmlns="http://www.google.com/update2/response" protocol="2.0" server="prod"><daystart elapsed_days="7284" elapsed_seconds="23762"/>' +
      '<app appid="gighmmpiobklfepjocnamgkkbiglidom" cohort="1::" cohortname="" status="ok"><updatecheck _esbAllowlist="true" codebase="https://clients2.googleusercontent.com/crx/blobs/AR/GIGHMMPIOBKLFEPJOCNAMGKKBIGLIDOM_6_57_0_0.crx" fp="1.837c" hash_sha256="837c952f3cb20481fd94e0af30fcb567f34e50cd8e63f2283cc670ac52fffb6d" protected="0" size="81290007" status="ok" version="6.57.0"/></app>' +
      '<app appid="jpbjcnkcffbooppibceonlgknpkniiff" cohort="1::" cohortname="" status="ok"><updatecheck _esbAllowlist="true" status="noupdate"/></app>' +
      '<app appid="bpoadfkcbjbfhfodiogcnhhhpibjhbnh" cohort="1::" cohortname="" status="ok"><updatecheck _esbAllowlist="true" status="noupdate"/></app></gupdate>'
    expect(parseUpdateXml(xml)).toEqual([
      {
        id: 'gighmmpiobklfepjocnamgkkbiglidom',
        version: '6.57.0',
        codebase: 'https://clients2.googleusercontent.com/crx/blobs/AR/GIGHMMPIOBKLFEPJOCNAMGKKBIGLIDOM_6_57_0_0.crx',
        sha256: '837c952f3cb20481fd94e0af30fcb567f34e50cd8e63f2283cc670ac52fffb6d',
      },
    ])
    expect(parseUpdateXml('<gupdate><app appid="x"><updatecheck status="ok" version="2" codebase="https://a/b?x=1&amp;y=2"/></app></gupdate>')[0]!.codebase).toBe('https://a/b?x=1&y=2')
  })
  it('版本号逐段比数字', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.2', '1.2.0.0')).toBe(0)
    expect(compareVersions('3.4.124', '3.4.125')).toBeLessThan(0)
  })
  it('商店更新地址只认主机名和路径', () => {
    expect(isStoreUpdateUrl('https://clients2.google.com/service/update2/crx')).toBe(true)
    expect(isStoreUpdateUrl('http://clients2.google.com/service/update2/crx')).toBe(true)
    expect(isStoreUpdateUrl('https://example.com/service/update2/crx')).toBe(false)
    expect(isStoreUpdateUrl(undefined)).toBe(false)
  })
  it('网断了的错认得出', () => {
    expect(isNetworkError(new Error('net::ERR_CONNECTION_REFUSED'))).toBe(true)
    expect(isNetworkError(new Error('插件包里没有 Chrome 应用商店的签名'))).toBe(false)
  })
})

/** 假商店：/update 答更新（照真协议），/crx/<id> 是最新包（商店页点安装、自动装用），/blob/<id> 是更新答的下载地址 */
interface Fake {
  base: string
  /** id → [版本, 包] */
  latest: Map<string, { version: string; crx: Buffer }>
  log: string[]
  server: Server
}

async function fakeStore(): Promise<Fake> {
  const f = { latest: new Map(), log: [] as string[] } as Fake
  f.server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    f.log.push(u.pathname)
    if (u.pathname === '/update') {
      const apps = u.searchParams.getAll('x').map((x) => {
        const p = new URLSearchParams(x)
        const id = p.get('id')!
        const have = p.get('v')!
        const l = f.latest.get(id)
        if (!l || l.version === have) return `<app appid="${id}" status="ok"><updatecheck status="noupdate"/></app>`
        const sha = createHash('sha256').update(l.crx).digest('hex')
        return `<app appid="${id}" status="ok"><updatecheck codebase="${f.base}/blob/${id}?v=${l.version}&amp;x=1" hash_sha256="${sha}" size="${l.crx.length}" status="ok" version="${l.version}"/></app>`
      })
      return res.writeHead(200, { 'content-type': 'text/xml' }).end(`<?xml version="1.0"?><gupdate protocol="2.0">${apps.join('')}</gupdate>`)
    }
    const m = /^\/(?:crx|blob)\/([a-p]{32})$/.exec(u.pathname)
    const l = m && f.latest.get(m[1]!)
    if (l) return res.writeHead(200, { 'content-type': 'application/x-chrome-extension' }).end(l.crx)
    res.writeHead(204).end()
  })
  await new Promise<void>((r) => f.server.listen(0, '127.0.0.1', r))
  f.base = `http://127.0.0.1:${(f.server.address() as AddressInfo).port}`
  return f
}

describe('自动更新、第一次启动自动装（本机假服务器）', async () => {
  process.env.CN_E2E = '1'
  process.env.CN_STORE_TEST_PUBLISHER = TEST_PUBLISHER_HASH
  vi.resetModules()
  const { StoreUpdates } = await import('../src/main/web/ext-update')
  const { unpackCrx } = await import('../src/main/web/chrome-store')
  const { BundledInstall } = await import('../src/main/web/ext-bundled')
  let f: Fake
  const tmp = mkdtempSync(join(tmpdir(), 'cn-ext-update-'))
  beforeAll(async () => {
    f = await fakeStore()
    process.env.CN_EXT_UPDATE_URL = `${f.base}/update`
    process.env.CN_CRX_URL = `${f.base}/crx/{id}`
  })
  afterAll(() => {
    f.server.close()
    rmSync(tmp, { recursive: true, force: true })
  })
  const ses = { fetch: (url: string, init: RequestInit) => fetch(url, init) } as unknown as import('electron').Session

  /** 一个设置目录：web/extensions/<id>，记录、加载着的 */
  function world(name: string) {
    const web = join(tmp, name)
    const root = join(web, 'extensions')
    mkdirSync(root, { recursive: true })
    const records: { id: string; name: string; version: string; enabled: boolean; from?: string }[] = []
    const loaded = new Map<string, string>()
    let saves = 0
    let failLoad = ''
    const host = {
      ses,
      root,
      records: () => records,
      save: () => void saves++,
      unload: (id: string) => void loaded.delete(id),
      load: async (id: string) => {
        if (failLoad && JSON.parse(readFileSync(join(root, id, 'manifest.json'), 'utf8')).version === failLoad) return
        loaded.set(id, id)
      },
      runtimeId: (id: string) => loaded.get(id),
    }
    const run = <T>(job: () => Promise<T>) => job()
    return { web, root, records, loaded, host, updates: new StoreUpdates(host, run), saves: () => saves, failNextLoad: (v: string) => (failLoad = v), run }
  }

  /** 同一个开发者钥匙出的两版 */
  function versions(name: string, ...vs: string[]) {
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
    return vs.map((v) => buildCrx({ 'manifest.json': manifest(v, { name, update_url: 'https://clients2.google.com/service/update2/crx' }), 'c.js': `// ${v}` }, { key }))
  }

  /** 先装上旧版（同商店页点安装那条路） */
  function install(w: ReturnType<typeof world>, crx: Buffer, id: string, from = 'Chrome 应用商店') {
    const m = unpackCrx(crx, id, join(w.root, id))
    w.records.push({ id, name: String(m.name), version: String(m.version), enabled: true, from })
    w.loaded.set(id, id)
  }

  it('有新版就换：旧版挪进回收处、记录里写一行，版本跟着变、重新加载；别的插件没新版的不下载', async () => {
    const w = world('a')
    const [a1, a2] = versions('甲', '1.0.0', '1.1.0')
    const [b1] = versions('乙', '2.0.0')
    install(w, a1!.crx, a1!.id)
    install(w, b1!.crx, b1!.id)
    f.latest.set(a1!.id, { version: '1.1.0', crx: a2!.crx })
    f.latest.set(b1!.id, { version: '2.0.0', crx: b1!.crx })
    f.log.length = 0
    const r = await w.updates.check()
    expect(r).toMatchObject({ asked: 2, updated: [a1!.id], failed: [], offline: false })
    expect(f.log.filter((p) => p.startsWith('/blob/'))).toEqual([`/blob/${a1!.id}`])
    expect(JSON.parse(readFileSync(join(w.root, a1!.id, 'manifest.json'), 'utf8')).version).toBe('1.1.0')
    expect(w.records.find((x) => x.id === a1!.id)!.version).toBe('1.1.0')
    expect(w.loaded.has(a1!.id)).toBe(true)
    const day = readdirSync(join(w.web, '回收')).find((d) => /^\d{4}-/.test(d))!
    expect(readdirSync(join(w.web, '回收', day, 'extensions'))).toEqual([`${a1!.id} 1.0.0`])
    await vi.waitFor(() => expect(readFileSync(join(w.web, '回收', '记录.txt'), 'utf8')).toContain(`换下插件 ${a1!.id} 的旧版本 1.0.0`))
    expect(existsSync(join(w.web, 'extension-updates', a1!.id))).toBe(false)
    // 再查一遍：都是最新的，一个都不下载
    f.log.length = 0
    expect(await w.updates.check()).toMatchObject({ asked: 2, updated: [], failed: [] })
    expect(f.log.filter((p) => p !== '/update')).toEqual([])
  })

  it('新版包验签不过（没有商店签名、被改过）：不换，旧版照用、照样加载着', async () => {
    const w = world('b')
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const v1 = buildCrx({ 'manifest.json': manifest('1.0.0', { update_url: 'https://clients2.google.com/service/update2/crx' }) }, { key })
    const self = buildCrx({ 'manifest.json': manifest('1.1.0', { update_url: 'https://clients2.google.com/service/update2/crx' }) }, { key, publisher: false })
    install(w, v1.crx, v1.id)
    f.latest.set(v1.id, { version: '1.1.0', crx: self.crx })
    const r = await w.updates.check()
    expect(r).toMatchObject({ updated: [], failed: [v1.id] })
    expect(JSON.parse(readFileSync(join(w.root, v1.id, 'manifest.json'), 'utf8')).version).toBe('1.0.0')
    expect(w.records[0]!.version).toBe('1.0.0')
    expect(w.loaded.has(v1.id)).toBe(true)
    expect(existsSync(join(w.web, '回收'))).toBe(false)
    const tampered = buildCrx({ 'manifest.json': manifest('1.2.0', { update_url: 'https://clients2.google.com/service/update2/crx' }) }, { key, tamper: true })
    f.latest.set(v1.id, { version: '1.2.0', crx: tampered.crx })
    expect(await w.updates.check()).toMatchObject({ updated: [], failed: [v1.id] })
    expect(w.records[0]!.version).toBe('1.0.0')
  })

  it('新版加载不起来：换回旧版', async () => {
    const w = world('c')
    const [a1, a2] = versions('丙', '1.0.0', '1.0.1')
    install(w, a1!.crx, a1!.id)
    f.latest.set(a1!.id, { version: '1.0.1', crx: a2!.crx })
    w.failNextLoad('1.0.1')
    const r = await w.updates.check()
    expect(r.failed).toEqual([a1!.id])
    expect(JSON.parse(readFileSync(join(w.root, a1!.id, 'manifest.json'), 'utf8')).version).toBe('1.0.0')
    expect(w.records[0]!.version).toBe('1.0.0')
    expect(w.loaded.has(a1!.id)).toBe(true)
  })

  it('不管的：开发者模式加载的（没有 update_url、不是商店装的）、update_url 指向别处的', async () => {
    const w = world('d')
    const dev = buildCrx({ 'manifest.json': manifest('1.0.0') })
    install(w, dev.crx, dev.id, 'Default')
    const other = buildCrx({ 'manifest.json': manifest('1.0.0', { update_url: 'https://example.com/updates.xml' }) })
    install(w, other.crx, other.id, 'Chrome 应用商店')
    // 没写 update_url、在这里从商店装的：算商店的
    const store = buildCrx({ 'manifest.json': manifest('1.0.0') })
    install(w, store.crx, store.id)
    expect((await w.updates.check()).asked).toBe(1)
  })

  it('断网：不报错、什么都不动', async () => {
    const w = world('e')
    const [a1, a2] = versions('丁', '1.0.0', '2.0.0')
    install(w, a1!.crx, a1!.id)
    f.latest.set(a1!.id, { version: '2.0.0', crx: a2!.crx })
    const keep = process.env.CN_EXT_UPDATE_URL
    // 没人听的端口
    const dead = createServer()
    await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r))
    const port = (dead.address() as AddressInfo).port
    await new Promise<void>((r) => dead.close(() => r()))
    process.env.CN_EXT_UPDATE_URL = `http://127.0.0.1:${port}/update`
    try {
      expect(await w.updates.check()).toMatchObject({ offline: true, updated: [], failed: [] })
      expect(w.records[0]!.version).toBe('1.0.0')
    } finally {
      process.env.CN_EXT_UPDATE_URL = keep
    }
  })

  it('第一次启动自动装：装名单里的；再来一遍不重装；用户移除的不装回来、自己再装上就记回去；装不上的各自记着、下次补装', async () => {
    const web = join(tmp, 'bundled')
    mkdirSync(web, { recursive: true })
    const a = buildCrx({ 'manifest.json': manifest('1.0.0', { name: '甲' }) })
    const b = buildCrx({ 'manifest.json': manifest('1.0.0', { name: '乙' }) })
    const bad = buildCrx({ 'manifest.json': manifest('1.0.0', { name: '坏' }) }, { publisher: false })
    f.latest.set(a.id, { version: '1.0.0', crx: a.crx })
    f.latest.set(bad.id, { version: '1.0.0', crx: bad.crx })
    process.env.CN_EXT_BUNDLED = [a.id, b.id, bad.id].join(',')
    const have = new Map<string, string>()
    const installs: string[] = []
    const ext = {
      list: async () => [...have].map(([id, name]) => ({ id, name }) as never),
      installFromStore: async (id: string) => {
        installs.push(id)
        const res = await fetch(`${f.base}/crx/${id}`)
        if (res.status === 204) throw new Error('net::ERR_CONNECTION_REFUSED')
        const { readCrx: rc } = await import('../src/main/web/crx')
        const { storePublishers } = await import('../src/main/web/chrome-store')
        rc(Buffer.from(await res.arrayBuffer()), id, storePublishers())
        const name = id === a.id ? '甲' : '乙'
        have.set(id, name)
        return { id, name } as never
      },
      setEnabled: async () => [],
    }
    const run = <T>(job: () => Promise<T>) => job()
    const state = () => JSON.parse(readFileSync(join(web, 'extensions-bundled.json'), 'utf8')) as Record<string, { state: string; error?: string }>
    // 第一次：甲装上；乙「没网」（假商店没有它）；坏包验签不过
    expect(await new BundledInstall(web, ext, run).install()).toEqual(['甲'])
    expect(state()[a.id]!.state).toBe('installed')
    expect(state()[b.id]).toMatchObject({ state: 'failed', error: 'net::ERR_CONNECTION_REFUSED' })
    expect(state()[bad.id]).toMatchObject({ state: 'failed', error: '插件包里没有 Chrome 应用商店的签名' })
    // 联网了：补装乙，甲不重装
    f.latest.set(b.id, { version: '1.0.0', crx: b.crx })
    installs.length = 0
    expect(await new BundledInstall(web, ext, run).install()).toEqual(['乙'])
    expect(installs).toEqual([b.id, bad.id])
    // 用户移除甲：不装回来
    have.delete(a.id)
    installs.length = 0
    expect(await new BundledInstall(web, ext, run).install()).toEqual([])
    expect(state()[a.id]!.state).toBe('removed')
    expect(installs).toEqual([bad.id])
    expect(await new BundledInstall(web, ext, run).install()).toEqual([])
    expect(state()[a.id]!.state).toBe('removed')
    // 用户自己从商店页再装上：记回 installed
    have.set(a.id, '甲')
    await new BundledInstall(web, ext, run).install()
    expect(state()[a.id]!.state).toBe('installed')
    delete process.env.CN_EXT_BUNDLED
  })

  it('已经从 Chrome 导入过的：不重复装，记成装过', async () => {
    const web = join(tmp, 'bundled2')
    mkdirSync(web, { recursive: true })
    const a = buildCrx({ 'manifest.json': manifest('1.0.0', { name: '甲' }) })
    process.env.CN_EXT_BUNDLED = a.id
    const installs: string[] = []
    const ext = { list: async () => [{ id: a.id, name: '甲', from: 'Default' }] as never, installFromStore: async (id: string) => (installs.push(id), {} as never), setEnabled: async () => [] }
    expect(await new BundledInstall(web, ext, (j) => j()).install()).toEqual([])
    expect(installs).toEqual([])
    expect(JSON.parse(readFileSync(join(web, 'extensions-bundled.json'), 'utf8'))[a.id].state).toBe('installed')
    delete process.env.CN_EXT_BUNDLED
  })

  it('换上时正在用：先不换，下次启动加载之前换上（applyPending）', async () => {
    const w = world('f')
    const [a1, a2] = versions('戊', '1.0.0', '1.5.0')
    install(w, a1!.crx, a1!.id)
    f.latest.set(a1!.id, { version: '1.5.0', crx: a2!.crx })
    const electron = await import('electron')
    const spy = vi.spyOn(electron.webContents, 'getAllWebContents').mockReturnValue([
      { isDestroyed: () => false, getType: () => 'window', getURL: () => `chrome-extension://${a1!.id}/popup.html` },
    ] as never)
    const r = await w.updates.check()
    spy.mockRestore()
    expect(r.waiting).toEqual([a1!.id])
    expect(w.records[0]!.version).toBe('1.0.0')
    expect(existsSync(join(w.web, 'extension-updates', a1!.id, 'manifest.json'))).toBe(true)
    // 「重开软件」：加载之前
    w.loaded.clear()
    await new StoreUpdates(w.host, w.run).applyPending()
    expect(w.records[0]!.version).toBe('1.5.0')
    expect(JSON.parse(readFileSync(join(w.root, a1!.id, 'manifest.json'), 'utf8')).version).toBe('1.5.0')
    expect(existsSync(join(w.web, 'extension-updates', a1!.id))).toBe(false)
  })

  it('测试用的商店钥匙只在测试模式认', async () => {
    const { storePublishers } = await import('../src/main/web/chrome-store')
    expect(storePublishers()).toEqual([PUBLISHER_KEY_HASH, TEST_PUBLISHER_HASH])
    process.env.CN_E2E = ''
    vi.resetModules()
    const fresh = await import('../src/main/web/chrome-store')
    expect(fresh.storePublishers()).toEqual([PUBLISHER_KEY_HASH])
    process.env.CN_E2E = '1'
  })
})


describe('权限变多（照 Chromium IsPrivilegeIncrease）', async () => {
  const { permissionIncrease, permissionWarningIn } = await import('../src/shared/extension-apis')
  const m = (o: object) => ({ manifest_version: 3, ...o })
  it('不变、变少、多的权限没有提示（storage）、换成同一句提示的（tabs → webNavigation）都不算', () => {
    const old = m({ permissions: ['storage', 'tabs', 'notifications'], host_permissions: ['https://a.com/*'] })
    expect(permissionIncrease(old, old)).toEqual([])
    expect(permissionIncrease(old, m({ permissions: ['storage'], host_permissions: [] }))).toEqual([])
    expect(permissionIncrease(old, m({ permissions: ['storage', 'tabs', 'notifications', 'alarms', 'cookies'], host_permissions: ['https://a.com/*'] }))).toEqual([])
    expect(permissionIncrease(old, m({ permissions: ['webNavigation', 'notifications'], host_permissions: ['https://a.com/*'] }))).toEqual([])
  })
  it('多了有提示的接口权限算；可选的不算', () => {
    const old = m({ permissions: ['storage'] })
    expect(permissionIncrease(old, m({ permissions: ['storage', 'bookmarks', 'webRequest'] }))).toEqual(['bookmarks', 'webRequest'])
    expect(permissionIncrease(old, m({ permissions: ['storage'], optional_permissions: ['bookmarks'], optional_host_permissions: ['<all_urls>'] }))).toEqual([])
  })
  it('网站：多了主机算（host_permissions、MV2 写在 permissions 里的、内容脚本的 matches），被旧的 *.域名 盖住的不算', () => {
    const old = m({ host_permissions: ['https://a.com/*', '*://*.example.com/*'] })
    expect(permissionIncrease(old, m({ host_permissions: ['https://a.com/*', 'https://b.com/*'] }))).toEqual(['*://b.com/*'])
    expect(permissionIncrease(old, m({ content_scripts: [{ matches: ['https://c.org/x/*'] }] }))).toEqual(['*://c.org/*'])
    expect(permissionIncrease(m({ manifest_version: 2, permissions: ['https://a.com/*'] }), m({ manifest_version: 2, permissions: ['https://a.com/*', 'http://d.net/'] }))).toEqual(['*://d.net/*'])
    // 协议、端口、路径不同不算多
    expect(permissionIncrease(old, m({ host_permissions: ['http://a.com:8080/other/*', 'https://www.example.com/*', 'https://example.com/*', '*://*.m.example.com/*'] }))).toEqual([])
  })
  it('所有网站：旧版没有、新版有算（<all_urls>、*://*/*、*.com 整个顶级域）；旧版已经有，再多主机也不算', () => {
    const old = m({ host_permissions: ['https://a.com/*'] })
    expect(permissionIncrease(old, m({ host_permissions: ['<all_urls>'] }))).toEqual(['<all_urls>'])
    expect(permissionIncrease(old, m({ content_scripts: [{ matches: ['*://*/*'] }] }))).toEqual(['<all_urls>'])
    expect(permissionIncrease(old, m({ host_permissions: ['*://*.com/*'] }))).toEqual(['<all_urls>'])
    expect(permissionIncrease(m({ content_scripts: [{ matches: ['<all_urls>'] }] }), m({ host_permissions: ['https://b.com/*'], content_scripts: [{ matches: ['<all_urls>'] }] }))).toEqual([])
  })
  it('说法照 Chrome，中英文', () => {
    expect(permissionWarningIn('<all_urls>', 'zh')).toBe('读取和更改你在所有网站上的数据')
    expect(permissionWarningIn('<all_urls>', 'en')).toBe('Read and change all your data on all websites')
    expect(permissionWarningIn('*://b.com/*', 'zh')).toBe('读取和更改你在 b.com 上的数据')
    expect(permissionWarningIn('*://b.com/*', 'en')).toBe('Read and change your data on b.com')
    expect(permissionWarningIn('bookmarks', 'en')).toBe('Read and change your bookmarks')
  })
})

describe('要更多权限的更新：不换、等确认（本机假服务器）', async () => {
  process.env.CN_E2E = '1'
  process.env.CN_STORE_TEST_PUBLISHER = TEST_PUBLISHER_HASH
  vi.resetModules()
  const { StoreUpdates } = await import('../src/main/web/ext-update')
  const { unpackCrx } = await import('../src/main/web/chrome-store')
  let f: Fake
  const tmp = mkdtempSync(join(tmpdir(), 'cn-ext-approve-'))
  beforeAll(async () => {
    f = await fakeStore()
    process.env.CN_EXT_UPDATE_URL = `${f.base}/update`
  })
  afterAll(() => {
    f.server.close()
    rmSync(tmp, { recursive: true, force: true })
  })
  const ses = { fetch: (url: string, init: RequestInit) => fetch(url, init) } as unknown as import('electron').Session
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pkg = (version: string, o: { permissions?: string[]; hosts?: string[] }) =>
    buildCrx(
      { 'manifest.json': manifest(version, { update_url: 'https://clients2.google.com/service/update2/crx', permissions: o.permissions ?? ['storage'], host_permissions: o.hosts ?? ['https://a.com/*'] }) },
      { key },
    )

  function world(name: string) {
    const web = join(tmp, name)
    const root = join(web, 'extensions')
    mkdirSync(root, { recursive: true })
    const records: { id: string; name: string; version: string; enabled: boolean; from?: string }[] = []
    const loaded = new Map<string, string>()
    const host = { ses, root, records: () => records, save: () => {}, unload: (id: string) => void loaded.delete(id), load: async (id: string) => void loaded.set(id, id), runtimeId: (id: string) => loaded.get(id) }
    const v1 = pkg('1.0.0', { permissions: ['storage', 'notifications'] })
    const m = unpackCrx(v1.crx, v1.id, join(root, v1.id))
    records.push({ id: v1.id, name: '单词本', version: String(m.version), enabled: true, from: 'Chrome 应用商店' })
    loaded.set(v1.id, v1.id)
    const updates = new StoreUpdates(host, (j) => j())
    const ver = () => JSON.parse(readFileSync(join(root, v1.id, 'manifest.json'), 'utf8')).version as string
    return { id: v1.id, records, updates, ver }
  }
  const blobs = () => f.log.filter((p) => p.startsWith('/blob/')).length

  it('权限不变、只少了权限的照常换', async () => {
    const w = world('same')
    f.latest.set(w.id, { version: '1.1.0', crx: pkg('1.1.0', { permissions: ['storage', 'notifications'] }).crx })
    expect((await w.updates.check()).updated).toEqual([w.id])
    f.latest.set(w.id, { version: '1.2.0', crx: pkg('1.2.0', { permissions: ['storage'], hosts: [] }).crx })
    expect((await w.updates.check()).updated).toEqual([w.id])
    expect(w.ver()).toBe('1.2.0')
    expect(w.updates.approvals()).toEqual([])
  })

  for (const [what, more, line] of [
    ['多了网站', { hosts: ['https://a.com/*', 'https://b.com/*'] }, '读取和更改你在 b.com 上的数据'],
    ['多了接口权限', { permissions: ['storage', 'notifications', 'bookmarks'] }, '读取和更改你的书签'],
  ] as const) {
    it(`${what}：不换、旧版照用、列在等确认里；取消留旧版、这一版不再下不再问；再出新版再问，接受后换上`, async () => {
      const w = world(what)
      const perms = { permissions: ['storage', 'notifications'], ...more }
      f.latest.set(w.id, { version: '2.0.0', crx: pkg('2.0.0', perms).crx })
      expect((await w.updates.check()).approval).toEqual([w.id])
      expect(w.ver()).toBe('1.0.0')
      expect(w.records[0]!.version).toBe('1.0.0')
      expect(w.updates.approvals()).toEqual([{ id: w.id, name: '单词本', from: '1.0.0', to: '2.0.0', added: [line] }])
      // 同一版再查：不再下载
      const n = blobs()
      expect((await w.updates.check()).approval).toEqual([w.id])
      expect(blobs()).toBe(n)
      // 取消
      await w.updates.decline(w.id)
      expect(w.updates.approvals()).toEqual([])
      expect(await w.updates.check()).toMatchObject({ approval: [], updated: [] })
      expect(blobs()).toBe(n)
      expect(w.ver()).toBe('1.0.0')
      // 再出新版：再问；接受后换上
      f.latest.set(w.id, { version: '2.1.0', crx: pkg('2.1.0', perms).crx })
      expect((await w.updates.check()).approval).toEqual([w.id])
      expect(w.updates.approvals()[0]!.to).toBe('2.1.0')
      expect(await w.updates.accept(w.id)).toBe('done')
      expect(w.ver()).toBe('2.1.0')
      expect(w.records[0]!.version).toBe('2.1.0')
      expect(w.updates.approvals()).toEqual([])
    })
  }

  it('接受了、但重开软件前没换上（正在用）：启动时照样换上，不再问', async () => {
    const w = world('accept-later')
    f.latest.set(w.id, { version: '2.0.0', crx: pkg('2.0.0', { hosts: ['<all_urls>'] }).crx })
    expect((await w.updates.check()).approval).toEqual([w.id])
    const electron = await import('electron')
    const spy = vi.spyOn(electron.webContents, 'getAllWebContents').mockReturnValue([{ isDestroyed: () => false, getType: () => 'window', getURL: () => `chrome-extension://${w.id}/popup.html` }] as never)
    expect(await w.updates.accept(w.id)).toBe('waiting')
    spy.mockRestore()
    expect(w.ver()).toBe('1.0.0')
    await w.updates.applyPending()
    expect(w.ver()).toBe('2.0.0')
  })
})
