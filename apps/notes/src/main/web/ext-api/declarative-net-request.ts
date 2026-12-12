/**
 * chrome.declarativeNetRequest：插件按规则拦、改网络请求（拦广告、给翻译接口改 Referer / Origin 这类）。
 * Electron 45 自带这个名字空间、规则也存得进去，但一条都不生效（实测），所以接口换成这里这份（preload/ext-api.ts），
 * 规则在内置浏览器分区的请求处理链上生效（web-request-chain.ts）；规则怎么对上、怎么改在 dnr-match.ts。
 * - 静态规则集（manifest 里的 rule_resources）：开软件、加载插件时读；updateEnabledRulesets、updateStaticRules 的开关记下来。
 * - 动态规则：存在 <userData>/web/extension-rules/<插件 id>.json，重开软件还在；会话规则只在内存里。
 * - getMatchedRules、onRuleMatchedDebug、testMatchOutcome、isRegexSupported 都有；setExtensionActionOptions（按钮上数拦了几个）收下不做。
 * 管得到：网页标签、插件页面和插件后台发的请求（http、https、ws）。规则数上限不查。
 * 快：每个规则集编好、建好索引（dnr-match.ts 的 indexRules）就留着，规则变了才重建那一份；一个请求不再把几万条规则重新拼一遍、逐条比（task-hvl0d）。
 * 没有一条改头规则时，发请求头、收响应头那两处直接放行，不再判定。
 */
import type { Session, WebFrameMain } from 'electron'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import { webRequestChain } from '../web-request-chain'
import { applyHeaderOps, compileRule, REQUEST_HEADER_APPEND, decide, type CompiledRule, type ExtRules, type FrameAllow, hostPermits, indexRules, type Matched, type Outcome, ruleOf, type Request, type ResourceType, resourceTypeOf, type Rule } from './dnr-match'
import type { Register } from './index'

const DYNAMIC = '_dynamic'
const SESSION = '_session'
const MATCHED_KEEP = 1000

interface Saved {
  dynamic: Rule[]
  /** 改过开关的静态规则集：开着的那些 id（没改过就照 manifest） */
  enabledRulesets?: string[]
  /** 静态规则集里单独关掉的规则 */
  disabledStatic?: Record<string, number[]>
}

interface ExtState {
  extensionId: string
  manifestRulesets: { id: string; path: string; enabled: boolean }[]
  staticRules: Map<string, CompiledRule[]>
  saved: Saved
  dynamic: CompiledRule[]
  session: CompiledRule[]
  hostPatterns: string[]
  needsHostForAll: boolean
  matched: (Matched & { tabId: number; timeStamp: number })[]
  /** 编好、建好索引的：每个开着的静态规则集一份（键是规则集 id），动态 + 会话规则一份 */
  views: Map<string, ExtRules>
  /** rulesOf 的结果；规则一变就清掉 */
  cache?: ExtRules[]
}


const DNR_PERMS = ['declarativeNetRequest', 'declarativeNetRequestWithHostAccess']

function compileAll(rules: unknown, where: string): CompiledRule[] {
  if (!Array.isArray(rules)) throw new Error(`${where}：规则要是一个列表`)
  const seen = new Set<number>()
  return rules.map((r) => {
    const c = compileRule(r)
    if (seen.has(c.id)) throw new Error(`${where}：规则 id ${c.id} 重复`)
    seen.add(c.id)
    return c
  })
}

/** emit：给插件发事件（onRuleMatchedDebug） */
export function setupDeclarativeNetRequest(ses: Session, dir: string, emit: (extId: string, event: string, ...args: unknown[]) => void) {
  mkdirSync(dir, { recursive: true })
  const exts = new Map<string, ExtState>()
  /** 每个框架（进程 id:框架 id）现在的网址对上的 allowAllRequests，见 frameAllowOf */
  const frameAllowCache = new Map<string, { url: string; allow: FrameAllow[] }>()
  const fileOf = (id: string) => {
    if (!/^[a-p]{32}$/.test(id) && !/^[\w-]{1,64}$/.test(id)) throw new Error('插件 id 不对')
    return join(dir, `${id}.json`)
  }
  const persist = (s: ExtState) => atomicWriteSync(fileOf(s.extensionId), JSON.stringify(s.saved))

  const enabledRulesetIds = (s: ExtState) => s.saved.enabledRulesets ?? s.manifestRulesets.filter((r) => r.enabled).map((r) => r.id)

  /** 静态规则集：用到时才读文件（读过的留着）；单条写错的跳过（和 Chrome 装插件时一样只警告） */
  const loadRuleset = async (ext: Electron.Extension, s: ExtState, id: string) => {
    if (s.staticRules.has(id)) return
    const def = s.manifestRulesets.find((r) => r.id === id)
    if (!def) throw new Error(`没有这个规则集：${id}`)
    const raw = JSON.parse(await readFile(join(ext.path, def.path), 'utf8')) as unknown
    const out: CompiledRule[] = []
    for (const r of Array.isArray(raw) ? raw : []) {
      try {
        out.push(compileRule(r))
      } catch (e) {
        console.warn(`[插件规则] ${ext.name} 规则集 ${id} 里有一条不对，跳过：${(e as Error).message}`)
      }
    }
    s.staticRules.set(id, out)
    changed(s, id)
  }

  const add = async (ext: Electron.Extension) => {
    const m = ext.manifest as { permissions?: unknown[]; host_permissions?: unknown[]; declarative_net_request?: { rule_resources?: { id?: unknown; path?: unknown; enabled?: unknown }[] } }
    const perms = (m.permissions ?? []).filter((p): p is string => typeof p === 'string')
    if (!perms.some((p) => DNR_PERMS.includes(p))) return
    let saved: Saved = { dynamic: [] }
    try {
      saved = { ...({ dynamic: [] } as Saved), ...(JSON.parse(readFileSync(fileOf(ext.id), 'utf8')) as Partial<Saved>) }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`[插件规则] ${ext.name} 存着的动态规则读不出来，当作没有`, (e as Error).message)
    }
    let dynamic: CompiledRule[] = []
    try {
      dynamic = compileAll(saved.dynamic, '动态规则')
    } catch (e) {
      console.warn(`[插件规则] ${ext.name} 存着的动态规则不对，当作没有`, (e as Error).message)
      saved.dynamic = []
    }
    const s: ExtState = {
      extensionId: ext.id,
      manifestRulesets: (m.declarative_net_request?.rule_resources ?? [])
        .filter((r) => typeof r.id === 'string' && typeof r.path === 'string')
        .map((r) => ({ id: r.id as string, path: r.path as string, enabled: r.enabled === true })),
      staticRules: new Map(),
      saved,
      dynamic,
      session: [],
      hostPatterns: [...(m.host_permissions ?? []), ...perms].filter((p): p is string => typeof p === 'string' && (p === '<all_urls>' || p.includes('://'))),
      needsHostForAll: !perms.includes('declarativeNetRequest'),
      matched: [],
      views: new Map(),
    }
    exts.set(ext.id, s)
    for (const id of enabledRulesetIds(s)) {
      await loadRuleset(ext, s, id).catch((e: Error) => console.warn(`[插件规则] ${ext.name} 规则集 ${id} 读不了：${e.message}`))
    }
  }
  ses.extensions.on('extension-loaded', (_e, ext) => void add(ext))
  ses.extensions.on('extension-unloaded', (_e, ext) => exts.delete(ext.id))
  for (const ext of ses.extensions.getAllExtensions()) void add(ext)

  const stateOf = (extId: string) => {
    const s = exts.get(extId)
    if (!s) throw new Error('插件没有声明 declarativeNetRequest 权限')
    return s
  }
  const arg = (a: unknown) => (a && typeof a === 'object' ? (a as Record<string, unknown>) : {})
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : [])
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const plain = (rules: CompiledRule[]): Rule[] => rules.map(ruleOf)

  /** 删掉再加：先删 removeRuleIds，加的里面和剩下的重 id 就整次不算（和 Chrome 一样） */
  const update = (list: CompiledRule[], o: unknown, where: string): CompiledRule[] => {
    const a = arg(o)
    const remove = new Set(ids(a.removeRuleIds))
    const kept = list.filter((r) => !remove.has(r.id))
    const added = compileAll(a.addRules ?? [], where)
    for (const r of added) if (kept.some((k) => k.id === r.id)) throw new Error(`${where}：规则 id ${r.id} 已经有了`)
    return [...kept, ...added]
  }

  /** 有改头规则的那几份（没有的话发请求头、收响应头时不用判定） */
  const modifies = new WeakSet<ExtRules>()
  /** 有 allowAllRequests 规则的那几份（没有的话不用看请求是哪个框架发的） */
  const allowsAll = new WeakSet<ExtRules>()
  const view = (s: ExtState, rules: ExtRules['rules']): ExtRules => {
    const v: ExtRules = { extensionId: s.extensionId, hostAccess: (u) => hostPermits(s.hostPatterns, u), needsHostForAll: s.needsHostForAll, rules, index: indexRules(rules) }
    if (rules.some((r) => r.rule.action.type === 'modifyHeaders')) modifies.add(v)
    if (rules.some((r) => r.rule.action.type === 'allowAllRequests')) allowsAll.add(v)
    return v
  }
  /**
   * 一个插件开着的规则：开着的静态规则集一个个（照 manifest 的先后），再动态、会话规则（和以前拼成一整列的先后一样，所以判定结果不变）。
   * 编好的留着，规则变了（changed）才重建
   */
  const rulesOf = (s: ExtState): ExtRules[] => {
    if (s.cache) return s.cache
    const out: ExtRules[] = []
    for (const id of enabledRulesetIds(s)) {
      let v = s.views.get(id)
      if (!v) {
        const off = new Set(s.saved.disabledStatic?.[id] ?? [])
        const rules = (s.staticRules.get(id) ?? []).filter((rule) => !off.has(rule.id)).map((rule) => ({ rulesetId: id, rule }))
        if (!rules.length) continue
        v = view(s, rules)
        s.views.set(id, v)
      }
      out.push(v)
    }
    const own = [...s.dynamic.map((rule) => ({ rulesetId: DYNAMIC, rule })), ...s.session.map((rule) => ({ rulesetId: SESSION, rule }))]
    if (own.length) out.push(view(s, own))
    return (s.cache = out)
  }
  /** 规则变了：rulesetId 给了就连那个静态规则集编好的一起扔掉 */
  function changed(s: ExtState, rulesetId?: string) {
    if (rulesetId) s.views.delete(rulesetId)
    s.cache = undefined
    frameAllowCache.clear()
  }

  const all = () => {
    const out: ExtRules[] = []
    for (const s of exts.values()) out.push(...rulesOf(s))
    return out
  }

  const handled = (url: string) => /^(https?|wss?):/i.test(url)

  /**
   * allowAllRequests（Chrome 的做法）：一个框架的网页（整页或 iframe）对上了 allowAllRequests，这个框架和它里面的框架发的所有请求都按这条的优先级放行。
   * AdBlock 的「在这个网站上不拦」就是加一条 allowAllRequests：以前只放行了网页本身，网页里的广告照样被拦（0.5.18 起，task-16jb3）。
   * 和 Chrome 一样拿框架现在的网址、上一层框架的源当发起方来比；按框架和它的网址记着比过的结果（frameAllowCache），规则变了全扔掉
   */
  const ownAllow = (rules: ExtRules[], f: WebFrameMain, tabId: number): FrameAllow[] => {
    const key = `${f.processId}:${f.routingId}`
    const url = f.url
    const hit = frameAllowCache.get(key)
    if (hit && hit.url === url) return hit.allow
    const parent = f.parent
    const origin = parent?.origin
    const allow = handled(url) ? (decide(rules, { url, method: 'get', type: parent ? 'sub_frame' : 'main_frame', ...(origin && origin !== 'null' ? { initiator: origin } : {}), tabId }).allowAll ?? []) : []
    if (frameAllowCache.size > 500) frameAllowCache.clear()
    frameAllowCache.set(key, { url, allow })
    return allow
  }
  /** 发请求的框架往上每一层的网页对上的 allowAllRequests，每个插件留优先级最高的。整页请求不算（它自己对上才算）；iframe 的网页请求从上一层框架算起 */
  const frameAllowOf = (rules: ExtRules[], type: ResourceType, frame: WebFrameMain | null | undefined, tabId: number): FrameAllow[] | undefined => {
    if (type === 'main_frame' || !frame || !rules.some((r) => allowsAll.has(r))) return undefined
    const best = new Map<string, FrameAllow>()
    for (let f: WebFrameMain | null = type === 'sub_frame' ? frame.parent : frame; f; f = f.parent) {
      for (const a of ownAllow(rules, f, tabId)) {
        const cur = best.get(a.extensionId)
        if (!cur || (a.rule.priority ?? 1) > (cur.rule.priority ?? 1)) best.set(a.extensionId, a)
      }
    }
    return best.size ? [...best.values()] : undefined
  }

  const requestOf = (rules: ExtRules[], d: { url: string; method: string; resourceType: string; initiatorOrigin?: string; webContents?: Electron.WebContents; webContentsId?: number; frame?: WebFrameMain | null }): Request => {
    const type = resourceTypeOf(d.resourceType)
    const tabId = d.webContents && !d.webContents.isDestroyed() && d.webContents.getType() === 'webview' ? (d.webContentsId ?? -1) : -1
    const frameAllow = frameAllowOf(rules, type, d.frame, tabId)
    return {
      url: d.url,
      method: d.method,
      type,
      ...(d.initiatorOrigin && d.initiatorOrigin !== 'null' ? { initiator: d.initiatorOrigin } : {}),
      tabId,
      ...(frameAllow ? { frameAllow } : {}),
    }
  }

  const chain = webRequestChain(ses)
  /**
   * 一个请求只判定一次（Chrome 也是发请求前算好，发请求头、收响应头时接着用）：有改头规则时记下发请求前的结果，
   * 键是请求 id 和网址（跳转后网址变了重新算）。bilibili 的打点网址几万字，一个请求判三遍主进程白忙（task-16jb3）。
   * 收到响应头就扔；被拦、出错的请求到不了那一步，记多了从最早的扔
   */
  const outcomes = new Map<string, Outcome>()
  const OUTCOMES_KEEP = 1000
  const outcomeOf = (rules: ExtRules[], d: Parameters<typeof requestOf>[1] & { id: number }): Outcome => {
    const hit = outcomes.get(`${d.id} ${d.url}`)
    return hit ?? decide(rules, requestOf(rules, d))
  }

  chain.onBeforeRequest((d, done) => {
    const rules = handled(d.url) ? all() : []
    if (!rules.length) return done({})
    const req = requestOf(rules, d)
    const out = decide(rules, req)
    if (!out.cancel && !out.redirectUrl && rules.some((r) => modifies.has(r))) {
      outcomes.set(`${d.id} ${d.url}`, out)
      if (outcomes.size > OUTCOMES_KEEP) outcomes.delete(outcomes.keys().next().value!)
    }
    const now = Date.now()
    for (const m of out.matched) {
      const s = exts.get(m.extensionId)
      if (!s) continue
      s.matched.push({ ...m, tabId: req.tabId, timeStamp: now })
      if (s.matched.length > MATCHED_KEEP) s.matched.splice(0, s.matched.length - MATCHED_KEEP)
      emit(m.extensionId, 'declarativeNetRequest.onRuleMatchedDebug', {
        request: { requestId: String(d.id), url: d.url, method: d.method.toLowerCase(), type: req.type, tabId: req.tabId, frameId: -1, parentFrameId: -1, ...(req.initiator ? { initiator: req.initiator } : {}) },
        rule: { ruleId: m.ruleId, rulesetId: m.rulesetId },
      })
    }
    if (out.cancel) return done({ cancel: true })
    if (out.redirectUrl) return done({ redirectURL: out.redirectUrl })
    done({})
  })
  chain.onBeforeSendHeaders((d, done) => {
    const rules = handled(d.url) ? all() : []
    if (!rules.some((r) => modifies.has(r))) return done({})
    const ops = outcomeOf(rules, d).requestHeaders
    if (!ops.length) return done({})
    const names = new Map<string, string>()
    const map = new Map<string, string[]>()
    for (const [k, v] of Object.entries(d.requestHeaders)) (names.set(k.toLowerCase(), k), map.set(k.toLowerCase(), [v]))
    for (const { op } of ops) if (!names.has(op.header.toLowerCase())) names.set(op.header.toLowerCase(), op.header)
    applyHeaderOps(ops, map)
    // 请求头一个名字一个值：append 的照 Chrome 接在原来的值后面，分隔看是哪个头（cookie 用「; 」，user-agent 用空格，别的用「, 」）
    done({ requestHeaders: Object.fromEntries([...map].map(([k, v]) => [names.get(k)!, v.join(Object.hasOwn(REQUEST_HEADER_APPEND, k) ? REQUEST_HEADER_APPEND[k] : ', ')])) })
  })
  chain.onHeadersReceived((d, done) => {
    const rules = handled(d.url) ? all() : []
    if (!rules.some((r) => modifies.has(r))) return done({})
    const ops = outcomeOf(rules, d).responseHeaders
    outcomes.delete(`${d.id} ${d.url}`)
    if (!ops.length) return done({})
    const names = new Map<string, string>()
    const map = new Map<string, string[]>()
    for (const [k, v] of Object.entries(d.responseHeaders ?? {})) (names.set(k.toLowerCase(), k), map.set(k.toLowerCase(), [...(map.get(k.toLowerCase()) ?? []), ...v]))
    for (const { op } of ops) if (!names.has(op.header.toLowerCase())) names.set(op.header.toLowerCase(), op.header)
    applyHeaderOps(ops, map)
    done({ responseHeaders: Object.fromEntries([...map].map(([k, v]) => [names.get(k)!, v])) })
  })

  return {
    register(handle: Register) {
    handle('declarativeNetRequest.updateDynamicRules', ({ extId }, o) => {
      const s = stateOf(extId)
      s.dynamic = update(s.dynamic, o, '动态规则')
      s.saved.dynamic = plain(s.dynamic)
      changed(s)
      persist(s)
    })
    handle('declarativeNetRequest.getDynamicRules', ({ extId }, f) => {
      const want = arg(f).ruleIds ? new Set(ids(arg(f).ruleIds)) : null
      return plain(stateOf(extId).dynamic.filter((r) => !want || want.has(r.id)))
    })
    handle('declarativeNetRequest.updateSessionRules', ({ extId }, o) => {
      const s = stateOf(extId)
      s.session = update(s.session, o, '会话规则')
      changed(s)
    })
    handle('declarativeNetRequest.getSessionRules', ({ extId }, f) => {
      const want = arg(f).ruleIds ? new Set(ids(arg(f).ruleIds)) : null
      return plain(stateOf(extId).session.filter((r) => !want || want.has(r.id)))
    })
    handle('declarativeNetRequest.updateEnabledRulesets', async ({ extId }, o) => {
      const s = stateOf(extId)
      const a = arg(o)
      const on = new Set(enabledRulesetIds(s))
      for (const id of strs(a.disableRulesetIds)) on.delete(id)
      for (const id of strs(a.enableRulesetIds)) {
        await loadRuleset(ses.extensions.getExtension(extId)!, s, id)
        on.add(id)
      }
      s.saved.enabledRulesets = [...on]
      changed(s)
      persist(s)
    })
    handle('declarativeNetRequest.getEnabledRulesets', ({ extId }) => enabledRulesetIds(stateOf(extId)))
    handle('declarativeNetRequest.updateStaticRules', ({ extId }, o) => {
      const s = stateOf(extId)
      const a = arg(o)
      const id = String(a.rulesetId ?? '')
      if (!s.manifestRulesets.some((r) => r.id === id)) throw new Error(`没有这个规则集：${id}`)
      const off = new Set(s.saved.disabledStatic?.[id] ?? [])
      for (const r of ids(a.disableRuleIds)) off.add(r)
      for (const r of ids(a.enableRuleIds)) off.delete(r)
      s.saved.disabledStatic = { ...s.saved.disabledStatic, [id]: [...off] }
      changed(s, id)
      persist(s)
    })
    handle('declarativeNetRequest.getDisabledRuleIds', ({ extId }, o) => stateOf(extId).saved.disabledStatic?.[String(arg(o).rulesetId ?? '')] ?? [])
    handle('declarativeNetRequest.getAvailableStaticRuleCount', ({ extId }) => {
      const s = stateOf(extId)
      const used = enabledRulesetIds(s).reduce((n, id) => n + (s.staticRules.get(id)?.length ?? 0), 0)
      return Math.max(0, 330_000 - used)
    })
    handle('declarativeNetRequest.getMatchedRules', ({ extId }, f) => {
      const a = arg(f)
      const since = typeof a.minTimeStamp === 'number' ? a.minTimeStamp : 0
      const tab = typeof a.tabId === 'number' ? a.tabId : undefined
      return {
        rulesMatchedInfo: stateOf(extId)
          .matched.filter((m) => m.timeStamp >= since && (tab === undefined || m.tabId === tab))
          .map((m) => ({ rule: { ruleId: m.ruleId, rulesetId: m.rulesetId }, tabId: m.tabId, timeStamp: m.timeStamp })),
      }
    })
    handle('declarativeNetRequest.isRegexSupported', (_c, o) => {
      try {
        new RegExp(String(arg(o).regex ?? ''))
        return { isSupported: true }
      } catch {
        return { isSupported: false, reason: 'syntaxError' }
      }
    })
    handle('declarativeNetRequest.setExtensionActionOptions', () => undefined)
    handle('declarativeNetRequest.testMatchOutcome', ({ extId }, o) => {
      const a = arg(o)
      const req: Request = {
        url: String(a.url ?? ''),
        method: typeof a.method === 'string' ? a.method : 'get',
        type: (typeof a.type === 'string' ? a.type : 'other') as ResourceType,
        ...(typeof a.initiator === 'string' ? { initiator: a.initiator } : {}),
        tabId: typeof a.tabId === 'number' ? a.tabId : -1,
      }
      return { matchedRules: decide(rulesOf(stateOf(extId)), req).matched.map((m) => ({ ruleId: m.ruleId, rulesetId: m.rulesetId })) }
    })
    },
    /** 插件被移除：存着的动态规则也删 */
    forget(extensionId: string) {
      exts.delete(extensionId)
      rmSync(fileOf(extensionId), { force: true })
    },
  }
}
