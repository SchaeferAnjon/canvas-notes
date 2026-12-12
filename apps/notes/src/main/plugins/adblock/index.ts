/**
 * 拦广告主进程这半（CN-51；2026-12-11 按网页数、分广告和跟踪、规则列表和订阅、自定义规则、隐藏页面上的元素、统计，task-m73jf）：
 * 在内置浏览器的分区（persist:web，右栏和中间的宽网页都用它）上挂 Ghostery 的拦截引擎。
 * - 网络：onBeforeRequest 自己问引擎（engine.match），拦下的按命中那条规则出自哪份列表算广告或跟踪，记在这一页（网页 webContents）上、记进统计；
 *   整页导航时这一页从 0 数起。onHeadersReceived 交给引擎（CSP）。
 * - 页面元素：分区上注册引擎自带的网页预加载，它问主进程要这个网站的隐藏规则，插进页面；插进主框架的样式按网页记下，小窗问「隐藏的元素」时拿去数。
 * 规则：开着的规则列表（自带的 EasyList、EasyPrivacy、EasyList China、Fanboy Annoyances，加自己订阅的）各取一份文本存在 <userData>/plugins/adblock/lists/，
 * 一份份解析（EasyPrivacy 的网络规则记下 id：命中了算跟踪），加上自定义规则合成引擎存进 engine.bin。合成在单独的进程里做（worker.ts，真的十几万条规则
 * 在主进程里做要占 150 到 270 毫秒、往引擎上加自定义规则又要一两百毫秒，task-m73jf 量过），主进程只把合好的读回来（十几毫秒）；合的时候照旧用旧引擎拦。
 * 开关列表、改自定义规则不用重新联网：手里有的文本直接重新合成；缺的那份去取。
 * 什么时候取：用户第一次在网页里去网站时（不是开软件时）；超过一周的也是那时再取。用户在设置里开一份新列表、加订阅、点「立即更新」时马上取。
 * 手里一条规则都没有时，第一个网站的请求等规则最多 3 秒（2026-11-17 用户定）；取不到就先放行这一页，下一页再用规则；失败后 10 分钟内不再让网页等。
 * 插件关着、网页在例外网站里：一律放行（钩子一直挂着，按当时的开关和名单判断）。
 * 统计只存本机（stats.json，30 天），隔 5 秒、退出时写盘。
 * 测试：CN_ADBLOCK_BASE=<网址/> 时自带的列表都去这个地方取（文件名同 LISTS 的 file），resources.json 也是；CN_ADBLOCK_LISTS=<网址,…> 整套换掉（网址里有 privacy 的算跟踪），
 * CN_ADBLOCK_RESOURCES 换掉资源；测试实例（CN_E2E）两样都没给就不联网取。
 */
import { ElectronBlocker, fromElectronDetails } from '@ghostery/adblocker-electron'
import { BrowserWindow, clipboard, dialog, ipcMain, type IpcMainInvokeEvent, session, type UtilityProcess, utilityProcess, webContents } from 'electron'
import { readFileSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  ADBLOCK,
  type AdblockSettings,
  type AdblockStatus,
  type AdStats,
  addHit,
  allowed,
  dayKey,
  hidesOf,
  type HitKind,
  LISTS,
  type ListStatus,
  normalizeAdblock,
  normalizeStats,
  type PageCount,
  pruneStats,
  REFRESH_MS,
  siteOf,
  summarize,
} from '../../../shared/plugins/adblock'
import type { MainPlugin, PluginHost } from '../host'
import { webRequestChain } from '../../web/web-request-chain'
import { isOurWebview } from '../../web'
import { E2E } from '../../test-mode'
import { atomicWrite, latestWriter } from '@cn/atomic'
import type { BuildJob, BuildResult } from './build-job'
import { countHiddenCode, hideCss, pickerCode } from './page'

/** 引擎自带的网页预加载（问隐藏规则、看页面上新加的元素） */
const PRELOAD = () => createRequire(createRequire(__filename).resolve('@ghostery/adblocker-electron')).resolve('@ghostery/adblocker-electron-preload')

/** 第一次去网站时最多等规则这么久 */
const FIRST_WAIT_MS = 3000
/** 取规则失败后这么久里不再让网页等 */
const QUIET_MS = 10 * 60_000
/** 小窗里「报告这个网页的问题…」打开的地方（EasyList 在 GitHub 上收问题） */
const REPORT_URL = 'https://github.com/easylist/easylist/issues/new/choose'
/** 放进网页跑的那两段用的隔离环境（不和网页、别的插件共用） */
const WORLD = 1207

/** 一份要用的规则列表：key 是自带的 id 或订阅网址的摘要（存文件的名字） */
interface Want {
  key: string
  url: string
  kind: HitKind
}

/** lists/meta.json：每份列表什么时候取的、多少条，engine.bin 是哪几份加哪一版自定义规则合的，自定义规则几条 */
interface Meta {
  lists: Record<string, { url: string; at: number; rules: number }>
  built: string
  customRules: number
}

const base = () => process.env.CN_ADBLOCK_BASE ?? null
const subKey = (url: string) => 'sub-' + createHash('sha1').update(url).digest('hex').slice(0, 12)
/** 测试给的整套规则（逗号隔开的网址，代替自带的几份；网址里有 privacy 的算跟踪） */
const envLists = () => process.env.CN_ADBLOCK_LISTS?.split(',').filter(Boolean)

/** 设置里开着的列表（测试里换成本机的假地址；测试实例两样都没给就一份都没有，不联网） */
function wanted(s: AdblockSettings): Want[] {
  const env = envLists()
  const b = base()
  if (E2E && !env && !b) return []
  const own = env
    ? env.map((u) => ({ key: 'env-' + createHash('sha1').update(u).digest('hex').slice(0, 12), url: u, kind: /privacy/i.test(u) ? 'tracking' : 'ads' }) as Want)
    : LISTS.filter((l) => s.lists[l.id]).map((l) => ({ key: l.id, url: b ? b + l.file : l.url, kind: l.kind }) as Want)
  return [...own, ...s.subs.map((x) => ({ key: subKey(x.url), url: x.url, kind: 'ads' as const }))]
}
/** 重定向、脚本片段用的资源（引擎要）：测试实例没给就不取 */
const resourcesUrl = () =>
  process.env.CN_ADBLOCK_RESOURCES ?? (base() ? base() + 'resources.json' : E2E ? null : 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json')
/** 引擎是哪几份列表加哪一版自定义规则合的 */
const builtSig = (w: Want[], custom: string) => w.map((x) => x.key).join(',') + '#' + createHash('sha1').update(custom).digest('hex').slice(0, 12)

/** 一个请求是哪个网页发的：有 webContents 就看它现在的网址；整页导航看要去的网址 */
function pageOf(d: { url: string; resourceType?: string; webContentsId?: number; webContents?: Electron.WebContents }): string {
  if (d.resourceType === 'mainFrame') return d.url
  const wc = d.webContents ?? (d.webContentsId !== undefined ? webContents.fromId(d.webContentsId) : undefined)
  return wc && !wc.isDestroyed() ? wc.getURL() : ''
}

/**
 * 测试模式记下主进程里每一段同步的活花了多久、每个请求判定花了多久（e2e/adblock-mainblock.spec.ts 读 globalThis.cnAdblockTimes）：
 * 主进程被占久了软件就卡，超过 50 毫秒的要挪出去
 */
interface Times {
  spans: { name: string; ms: number; at: number }[]
  match: { n: number; ms: number; max: number }
  cosmetic: { n: number; ms: number; max: number }
}
const times: Times | null = E2E ? ((globalThis as unknown as { cnAdblockTimes: Times }).cnAdblockTimes = { spans: [], match: { n: 0, ms: 0, max: 0 }, cosmetic: { n: 0, ms: 0, max: 0 } }) : null
/** 记一次很频繁的活（每个请求、每次问隐藏规则）：只加总数和最长的 */
function tally(k: 'match' | 'cosmetic', t0: number) {
  if (!times) return
  const ms = performance.now() - t0
  const c = times[k]
  c.n++
  c.ms += ms
  if (ms > c.max) c.max = ms
}
function timed<T>(name: string, fn: () => T): T {
  if (!times) return fn()
  const t = performance.now()
  try {
    return fn()
  } finally {
    times.spans.push({ name, ms: Math.round((performance.now() - t) * 10) / 10, at: Date.now() })
  }
}

/** 一页的账：广告、跟踪各几条，插进主框架的隐藏样式 */
interface PageBook {
  ads: number
  tracking: number
  site: string
  styles: string[]
  styleLen: number
}

export const adblockPlugin: MainPlugin<AdblockSettings> = {
  manifest: ADBLOCK,
  normalizeSettings: normalizeAdblock,
  // 自定义规则最多 20 万字：单独存，改别的设置时不跟着写
  fileKeys: ['custom'],
  setup(host: PluginHost<AdblockSettings>) {
    const ses = session.fromPartition('persist:web')
    const dir = host.dir
    const listDir = join(dir, 'lists')
    const engineFile = join(dir, 'engine.bin')
    const trackFile = join(dir, 'tracking.bin')
    const metaFile = join(listDir, 'meta.json')
    const statsFile = join(dir, 'stats.json')

    let engine: ElectronBlocker | null = null
    /** EasyPrivacy 这类「跟踪」列表里网络规则的 id：拦下一个请求时命中的规则在里面就算跟踪 */
    let tracking = new Set<number>()
    let meta: Meta = { lists: {}, built: '', customRules: 0 }
    const st: AdblockStatus = { state: 'idle', rules: 0, updated: 0, lists: [] }
    const listErr = new Map<string, string>()

    function status(): AdblockStatus {
      const w = wanted(host.settings())
      const lists: ListStatus[] = w.map((x) => ({ key: x.key === subKey(x.url) ? x.url : x.key, rules: meta.lists[x.key]?.rules ?? 0, updated: meta.lists[x.key]?.at ?? 0, ...(listErr.has(x.key) ? { error: listErr.get(x.key) } : {}) }))
      const got = lists.filter((l) => l.updated)
      return { ...st, rules: got.reduce((n, l) => n + l.rules, 0) + meta.customRules, updated: got.length ? Math.min(...got.map((l) => l.updated)) : 0, lists }
    }
    const changed = () => host.emit('status', status())

    // ---------------------------------------------------------------- 统计

    let stats: AdStats = {}
    try {
      stats = normalizeStats(JSON.parse(readFileSync(statsFile, 'utf8')))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[adblock] 统计读不出来，从头记', (e as Error).message)
    }
    // 隔 5 秒在后台写一次（主进程不等磁盘）；退出时同步写掉没落盘的
    const statsOut = latestWriter(statsFile, { mkdir: true })
    let statsTimer: NodeJS.Timeout | null = null
    const saveStats = () => {
      if (statsTimer) clearTimeout(statsTimer)
      statsTimer = null
      statsOut.write(JSON.stringify(pruneStats(stats, Date.now())))
    }
    host.onQuit(() => {
      if (statsTimer) saveStats()
      statsOut.flushSync()
    })

    // ---------------------------------------------------------------- 每一页的账

    const pages = new Map<number, PageBook>()
    const dirty = new Set<number>()
    let flushTimer: NodeJS.Timeout | null = null
    function flush() {
      flushTimer = null
      if (!host.appAlive()) return dirty.clear()
      const out: PageCount[] = []
      for (const id of dirty) {
        const p = pages.get(id)
        if (!webContents.fromId(id)) pages.delete(id)
        else if (p) out.push({ wcId: id, ads: p.ads, tracking: p.tracking })
      }
      dirty.clear()
      if (out.length) host.emit('pages', out)
    }
    const touch = (id: number) => {
      dirty.add(id)
      flushTimer ??= setTimeout(flush, 150)
    }
    /** 整页导航：这一页从 0 数起；顺手丢掉已经关了的网页的账（记着的隐藏样式不小） */
    function fresh(id: number, url: string) {
      for (const k of pages.keys()) if (k !== id && !webContents.fromId(k)) pages.delete(k)
      pages.set(id, { ads: 0, tracking: 0, site: siteOf(url), styles: [], styleLen: 0 })
      touch(id)
    }
    function hit(id: number | undefined, page: string, kind: HitKind) {
      const site = siteOf(page)
      addHit(stats, dayKey(Date.now()), site, kind)
      statsTimer ??= setTimeout(saveStats, 5000)
      if (id === undefined) return
      let p = pages.get(id)
      if (!p) pages.set(id, (p = { ads: 0, tracking: 0, site, styles: [], styleLen: 0 }))
      p[kind]++
      touch(id)
    }

    // ---------------------------------------------------------------- 规则

    function readMeta() {
      try {
        const m = JSON.parse(readFileSync(metaFile, 'utf8')) as Partial<Meta>
        meta = { lists: m.lists && typeof m.lists === 'object' ? m.lists : {}, built: typeof m.built === 'string' ? m.built : '', customRules: typeof m.customRules === 'number' ? m.customRules : 0 }
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[adblock] 规则记录读不出来', (e as Error).message)
      }
    }
    const writeMeta = () => atomicWrite(metaFile, JSON.stringify(meta), { mkdir: true })
    const listFile = (key: string) => join(listDir, `${key}.txt`)

    /**
     * 引擎是拿哪一版自定义规则合的。合引擎在单独的进程里要一两秒：这段时间里新加的隐藏规则（框选隐藏刚存的那条）载入网页时另外插进去，
     * 合好以后引擎接手（engineCustom 换成新的，这里就没有了，不会插两遍）
     */
    let engineCustom = ''
    let pendingFor: { custom: string; engine: string; hides: { domains: string[]; css: string }[] } = { custom: '', engine: '', hides: [] }
    function pendingHides(): { domains: string[]; css: string }[] {
      const custom = host.settings().custom
      if (pendingFor.custom !== custom || pendingFor.engine !== engineCustom) pendingFor = { custom, engine: engineCustom, hides: hidesOf(custom, engineCustom) }
      return pendingFor.hides
    }

    function use(e: ElectronBlocker, track: Set<number>) {
      engine = e
      tracking = track
      st.state = 'ok'
      delete st.error
      changed()
    }

    /** 存着的引擎（不联网）：开软件时读，有就马上能拦（自定义规则已经合在里面） */
    function loadCached() {
      readMeta()
      try {
        const e = timed('启动：读出已保存的引擎', () => ElectronBlocker.deserialize(new Uint8Array(readFileSync(engineFile))))
        let track = new Set<number>()
        try {
          const b = readFileSync(trackFile)
          track = new Set(new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)))
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        }
        // 0.5.19 以前存的引擎没有记录：当它是 EasyList + EasyPrivacy 合的、一周前取的（下次去网站时重取，分广告和跟踪）
        if (!meta.lists.easylist && !meta.built) meta = { lists: Object.fromEntries(['easylist', 'easyprivacy'].map((k) => [k, { url: '', at: statSync(engineFile).mtimeMs - REFRESH_MS, rules: 0 }])), built: 'easylist,easyprivacy', customRules: 0 }
        // 合的时候用的就是现在这一版自定义规则：都在引擎里；不是（上次退出前改了还没合）就当一条都没合，载入网页时另外插
        const custom = host.settings().custom
        engineCustom = meta.built.endsWith(builtSig([], custom)) ? custom : ''
        use(e, track)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[adblock] 存着的规则读不出来，下次去网站时重新取', (e as Error).message)
        if (!wanted(host.settings()).length) ((st.state = 'off'), changed())
      }
    }

    /** 合成引擎的进程（worker.ts）：一次一个，合完就退 */
    let proc: UtilityProcess | null = null
    let quitting = false
    host.onQuit(() => ((quitting = true), proc?.kill()))
    function runBuild(job: BuildJob): Promise<BuildResult> {
      if (quitting) return Promise.reject(new Error('应用正在退出'))
      return new Promise((resolve, reject) => {
        const p = utilityProcess.fork(join(__dirname, 'adblock-worker.js'), [], { serviceName: '拦广告规则', stdio: 'inherit' })
        proc = p
        let over = false
        p.on('message', (m: BuildResult) => {
          over = true
          resolve(m)
          p.kill()
        })
        p.once('exit', (code) => {
          if (proc === p) proc = null
          if (!over) reject(new Error(`合成规则的进程退出了（${code}）`))
        })
        p.postMessage(job)
      })
    }

    /**
     * 用手里存着的文本（加自定义规则）合成引擎：解析、建引擎、序列化、写盘都在单独的进程里做，主进程只把合好的读回来（deserialize）。
     * 要的列表有一份没有文本：返回 false
     */
    async function build(w: Want[]): Promise<boolean> {
      const custom = host.settings().custom
      const r = await runBuild({ lists: w.map((x) => ({ key: x.key, file: listFile(x.key), kind: x.kind })), custom, resources: join(listDir, 'resources.json'), engineFile, trackFile })
      if (!r.ok) throw new Error(r.error)
      if (r.missing !== undefined) return false
      const e = timed('合成：读回主进程', () => ElectronBlocker.deserialize(r.bin))
      for (const x of w) if (meta.lists[x.key]) meta.lists[x.key]!.rules = r.rules[x.key] ?? 0
      meta.customRules = r.customRules
      meta.built = builtSig(w, custom)
      engineCustom = custom
      await writeMeta()
      use(e, new Set(r.track))
      return true
    }

    const fetchText = async (url: string) => {
      const r = await ses.fetch(url, { signal: AbortSignal.timeout(30_000), bypassCustomProtocolHandlers: true })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.text()
    }

    let loading: Promise<void> | null = null
    /** 上次去取的时间：手里有旧规则时一小时内不再取，一条都没有时一分钟内不再取（不然每个请求都去取一次） */
    let tried = 0
    /** 上次取失败的时间：之后 10 分钟里网页不等规则 */
    let failedAt = 0
    /** 这一次取规则时网页最多等到几点（0：不等） */
    let waitUntil = 0

    /**
     * 让引擎和设置对上：要的列表缺文本、或过期（force：全部重取）就去取，取完重新合成；只是开关了手里有的列表就直接合成。
     * user：用户在设置里点的（马上取，不受「一小时内不再取」管）
     */
    function sync(opts: { force?: boolean; user?: boolean } = {}): Promise<void> {
      if (loading) return loading.then(() => (opts.force || opts.user ? sync(opts) : undefined))
      const w = wanted(host.settings())
      const now = Date.now()
      const stale = w.filter((x) => opts.force || !meta.lists[x.key] || meta.lists[x.key]!.url !== x.url || now - meta.lists[x.key]!.at > REFRESH_MS)
      const rebuild = builtSig(w, host.settings().custom) !== meta.built || !engine
      if (!stale.length && !rebuild) return Promise.resolve()
      if (!w.length) {
        if (!engine) ((st.state = 'off'), changed())
        return Promise.resolve()
      }
      // 不用联网的：手里文本都有，只是合成不一样
      if (!stale.length) {
        loading = build(w).then(
          () => undefined,
          (e) => console.warn('[adblock] 规则合不起来', (e as Error).message),
        )
        return loading.finally(() => (loading = null))
      }
      if (!opts.user && !opts.force && now - tried < (engine ? 3600_000 : 60_000)) return Promise.resolve()
      tried = now
      // 刚失败过：后台重取，网页不等
      waitUntil = engine || now - failedAt < QUIET_MS ? 0 : now + FIRST_WAIT_MS
      loading = (async () => {
        if (!engine) ((st.state = 'loading'), changed())
        let bad = 0
        await Promise.all(
          stale.map(async (x) => {
            try {
              const text = await fetchText(x.url)
              await atomicWrite(listFile(x.key), text, { mkdir: true })
              meta.lists[x.key] = { url: x.url, at: Date.now(), rules: meta.lists[x.key]?.rules ?? 0 }
              listErr.delete(x.key)
            } catch (e) {
              bad++
              listErr.set(x.key, (e as Error).message)
              console.warn('[adblock] 规则没取到', x.url, (e as Error).message)
            }
          }),
        )
        // 重定向、脚本片段用的资源（引擎要），跟着列表一起取；取不到不碍事
        const res = resourcesUrl()
        if (res)
          try {
            await atomicWrite(join(listDir, 'resources.json'), await fetchText(res), { mkdir: true })
          } catch (e) {
            console.warn('[adblock] 资源没取到', (e as Error).message)
          }
        await writeMeta()
        if (bad) failedAt = Date.now()
        // 取到几份算几份：有文本的列表照样合成（这份没取到的，上次存的文本还在就用上次的）
        const have = w.filter((x) => meta.lists[x.key])
        if (have.length && (await build(have).catch((e: Error) => (console.warn('[adblock] 规则合不起来', e.message), false)))) {
          if (bad) ((st.error = `规则获取失败：${[...listErr.values()][0]}`), changed())
          return
        }
        if (!engine) st.state = 'error'
        st.error = `规则获取失败：${[...listErr.values()][0] ?? ''}`
        changed()
      })().finally(() => ((loading = null), (waitUntil = 0)))
      return loading
    }

    // ---------------------------------------------------------------- 拦

    /** 没等到规则就放行的网页（webContents id）：这一页不拦，下一次整页导航再用规则 */
    const passed = new Set<number>()
    /** 上次看到的设置（同一份存着的设置是同一个对象）：换了就让引擎和设置对上；没换也隔一分钟对一次（过了一周要重取） */
    let seen: AdblockSettings | null = null
    let checkedAt = 0
    const on = (page: string, wcId?: number) => !!engine && host.enabled() && !allowed(host.settings().allow, page) && !(wcId !== undefined && passed.has(wcId))
    const wcOf = (d: { webContentsId?: number; webContents?: Electron.WebContents }) => d.webContentsId ?? d.webContents?.id

    // 网页里去网站（有 webContents、http(s)）才去取规则；软件自己在主进程里取的（规则本身、网站小图标）不算
    webRequestChain(ses).onBeforeRequest((d, cb) => {
      const fromPage = (d.webContentsId !== undefined || !!d.webContents) && /^https?:/i.test(d.url)
      const wc = wcOf(d)
      const go = () => {
        const page = pageOf(d)
        if (d.resourceType === 'mainFrame' && wc !== undefined) {
          // 整页导航放行时手里还没规则：这一页都不拦
          if (engine) passed.delete(wc)
          else passed.add(wc)
          fresh(wc, d.url)
          return cb({})
        }
        if (!on(page, wc)) return cb({})
        const t0 = times ? performance.now() : 0
        const req = fromElectronDetails(d)
        const r = engine!.match(req)
        tally('match', t0)
        if (!r.redirect && !r.match) return cb({})
        hit(wc, page, r.filter && tracking.has(r.filter.getId()) ? 'tracking' : 'ads')
        cb(r.redirect ? { redirectURL: r.redirect.dataUrl } : { cancel: true })
      }
      if (!fromPage || !host.enabled()) return go()
      const s = host.settings()
      const now = Date.now()
      const p = s === seen && engine && now - checkedAt < 60_000 ? null : ((seen = s), (checkedAt = now), sync())
      // 手里还没有规则、正在取：等到取回来或到点（第一次去网站时起最多 3 秒，大家共用这一个点）再放行
      const left = waitUntil - Date.now()
      if (p && !engine && loading && left > 0) void Promise.race([p, new Promise((r) => setTimeout(r, left))]).then(go)
      else go()
    })
    webRequestChain(ses).onHeadersReceived((d, cb) => (on(pageOf(d), wcOf(d)) ? engine!.onHeadersReceived(d, cb) : cb({})))
    ses.registerPreloadScript({ type: 'frame', filePath: PRELOAD() })
    ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (e: IpcMainInvokeEvent, url: string, msg?: unknown) => {
      if (!on(typeof url === 'string' ? url : '', e.sender.id)) return undefined
      // 插进主框架的隐藏样式记在这一页上（小窗数隐藏的元素用）；最多记 2M 字
      const top = !e.senderFrame?.parent
      const book = top ? pages.get(e.sender.id) : undefined
      const sender = book
        ? {
            insertCSS: (css: string, o?: Electron.InsertCSSOptions) => {
              if (book.styleLen + css.length < 2_000_000) (book.styles.push(css), (book.styleLen += css.length))
              return e.sender.insertCSS(css, o)
            },
            executeJavaScript: (code: string, g?: boolean) => e.sender.executeJavaScript(code, g),
          }
        : e.sender
      const t0 = times ? performance.now() : 0
      // 引擎这一步是 async 函数，同步那一段（算出要插的样式）在第一次 await 之前就做完了
      const out = engine!.onInjectCosmeticFilters({ frameId: e.frameId, processId: e.processId, sender } as unknown as IpcMainInvokeEvent, url, msg as never)
      // 网页刚载入（第一次问）：还没合进引擎的自定义隐藏规则另外插
      if (msg === undefined) {
        const host_ = siteOf(url)
        const css = pendingHides()
          .filter((h) => !h.domains.length || h.domains.some((d) => host_ === d || host_.endsWith('.' + d)))
          .map((h) => h.css)
        if (css.length) void sender.insertCSS(css.join('\n'), { cssOrigin: 'user' })
      }
      tally('cosmetic', t0)
      return out
    })
    ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', (e: IpcMainInvokeEvent) => (engine ? engine.onIsMutationObserverEnabled(e) : false))

    // ---------------------------------------------------------------- 界面调的

    /** 界面给的网页：要是我们窗口里的网页 */
    const pageWc = (id: unknown) => {
      const wc = typeof id === 'number' ? webContents.fromId(id) : undefined
      if (!wc || wc.isDestroyed() || !isOurWebview(wc)) throw new Error('网页已关闭')
      return wc
    }

    host.handle('status', () => status())
    host.handle('update', async () => (await sync({ force: true, user: true }), status()))
    /** 设置里改了列表、订阅、自定义规则：马上对上（缺的列表马上取） */
    host.handle('apply', async () => ((seen = host.settings()), await sync({ user: true }), status()))
    host.handle('pages', () => [...pages].map(([wcId, p]) => ({ wcId, ads: p.ads, tracking: p.tracking })))
    host.handle('stats', () => summarize(stats, Date.now()))
    host.handle('hidden', async (_ctx, id) => {
      const wc = pageWc(id)
      const book = pages.get(wc.id)
      if (!book?.styles.length || !on(wc.getURL(), wc.id)) return 0
      return (await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: countHiddenCode(book.styles) }])) as number
    })
    /** 隐藏页面上的元素：在网页上框选一块，回选择器和网站（界面存成一条自定义规则），这一页马上藏起来 */
    host.handle('pick', async (_ctx, id, text) => {
      const wc = pageWc(id)
      const t = text && typeof text === 'object' ? (text as { title?: unknown; cancel?: unknown }) : {}
      const sel = (await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: pickerCode({ title: String(t.title ?? ''), cancel: String(t.cancel ?? '') }) }], true)) as string | null
      if (!sel || wc.isDestroyed()) return null
      const css = hideCss(sel)
      void wc.insertCSS(css, { cssOrigin: 'user' })
      const book = pages.get(wc.id)
      if (book) book.styles.push(css)
      return { selector: sel, site: siteOf(wc.getURL()) }
    })
    /** 报告这个网页的问题：网址拷进剪贴板，回要打开的报告页（测试里只记下来，不碰剪贴板、不打开） */
    host.handle('report', (_ctx, url) => {
      if (typeof url !== 'string' || !/^https?:/i.test(url)) throw new Error('这一页不能报告')
      if (E2E) {
        ;(globalThis as unknown as { cnScreen?: string[] }).cnScreen?.push(`拷贝 ${url}`, `打开 ${REPORT_URL}`)
        return { open: null }
      }
      clipboard.writeText(url)
      return { open: REPORT_URL }
    })
    /** 导出自定义规则：存储面板，写一个 .txt */
    host.handle('export', async (ctx, text, name) => {
      const win = BrowserWindow.fromWebContents(ctx.sender)
      const opts = { defaultPath: join(homedir(), 'Downloads', `${typeof name === 'string' ? name : 'rules'}.txt`), filters: [{ name: 'Text', extensions: ['txt'] }] }
      const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
      if (r.canceled || !r.filePath) return null
      await atomicWrite(r.filePath, typeof text === 'string' ? text : '')
      return r.filePath
    })
    /** 导入：打开面板挑一个文本文件，回它的字（界面并进自定义规则） */
    host.handle('import', async (ctx) => {
      const win = BrowserWindow.fromWebContents(ctx.sender)
      const opts: Electron.OpenDialogOptions = { properties: ['openFile'], filters: [{ name: 'Text', extensions: ['txt', 'list'] }] }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (r.canceled || !r.filePaths[0]) return null
      const text = await readFile(r.filePaths[0], 'utf8')
      if (text.length > 2_000_000) throw new Error('文件太大')
      return text
    })

    // 开软件只读存着的；超过一周的、设置里新开的，下次去网站时再取（onBeforeRequest）
    loadCached()
  },
}
