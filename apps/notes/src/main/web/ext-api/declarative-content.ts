/**
 * chrome.declarativeContent（developer.chrome.com/docs/extensions/reference/api/declarativeContent）：插件给「什么样的网页」配规则，
 * 网页对上了就做规则里的事。规则存在 <userData>/web/ext-api/declarative-content.json，重开软件还在（Chrome 也留着）。
 * 条件 PageStateMatcher：pageUrl（UrlFilter 的各项）、css（每个选择器网页里都找得到）、isBookmarked（书签里有没有，和「书签和历史」同一份）。
 * 右栏网页每次载完、单页应用换地址后看一遍。做的事：
 * - RequestContentScript：叫插件的后台用 chrome.scripting 把那几个脚本、样式放进这个网页（一次载入放一次）；
 * - ShowAction / ShowPageAction：这一页的插件按钮亮起来（插件先 action.disable 关了按钮时才看得出差别，和 Chrome 一样）；
 * - SetIcon：这一页的按钮换成规则给的图（预加载把插件画的图换成 PNG 再交过来）。
 * 后两样交给 action.ts（pageState），每次看完都报一遍：没对上的收回。
 */
import { app, type Session, webContents as allWebContents, type WebContents } from 'electron'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import type { EmitTo, Register } from './index'

export interface UrlFilter {
  hostContains?: string
  hostEquals?: string
  hostPrefix?: string
  hostSuffix?: string
  pathContains?: string
  pathEquals?: string
  pathPrefix?: string
  pathSuffix?: string
  queryContains?: string
  queryEquals?: string
  queryPrefix?: string
  querySuffix?: string
  urlContains?: string
  urlEquals?: string
  urlMatches?: string
  originAndPathMatches?: string
  urlPrefix?: string
  urlSuffix?: string
  schemes?: string[]
  ports?: (number | [number, number])[]
}

interface Matcher {
  instanceType?: string
  pageUrl?: UrlFilter
  css?: string[]
  isBookmarked?: boolean
}

interface Action {
  instanceType?: string
  /** SetIcon：预加载画好的 PNG（data URL），或按大小分的几张 */
  imageData?: string | Record<string, string>
  js?: string[]
  css?: string[]
  allFrames?: boolean
  matchAboutBlank?: boolean
}

export interface Rule {
  id: string
  priority: number
  tags?: string[]
  conditions: Matcher[]
  actions: Action[]
}

/** 网址对不对得上 UrlFilter（Chrome 的规矩：主机名不分大小写，比网址时不带 # 后面那段）。纯函数，单元测试直接用 */
export function urlMatches(url: string, f: UrlFilter): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  const host = u.hostname.toLowerCase()
  const path = u.pathname
  const query = u.search.replace(/^\?/, '')
  const full = u.href.replace(/#.*$/, '')
  const scheme = u.protocol.replace(/:$/, '')
  const port = Number(u.port || (scheme === 'https' ? 443 : scheme === 'http' ? 80 : 0))
  const lc = (s: string | undefined) => s?.toLowerCase()
  const checks: [unknown, () => boolean][] = [
    [f.hostContains, () => host.includes(lc(f.hostContains)!)],
    [f.hostEquals, () => host === lc(f.hostEquals)],
    [f.hostPrefix, () => host.startsWith(lc(f.hostPrefix)!)],
    [f.hostSuffix, () => host.endsWith(lc(f.hostSuffix)!)],
    [f.pathContains, () => path.includes(f.pathContains!)],
    [f.pathEquals, () => path === f.pathEquals],
    [f.pathPrefix, () => path.startsWith(f.pathPrefix!)],
    [f.pathSuffix, () => path.endsWith(f.pathSuffix!)],
    [f.queryContains, () => query.includes(f.queryContains!)],
    [f.queryEquals, () => query === f.queryEquals],
    [f.queryPrefix, () => query.startsWith(f.queryPrefix!)],
    [f.querySuffix, () => query.endsWith(f.querySuffix!)],
    [f.urlContains, () => full.includes(f.urlContains!)],
    [f.urlEquals, () => full === f.urlEquals],
    [f.urlMatches, () => new RegExp(f.urlMatches!).test(full)],
    [f.originAndPathMatches, () => new RegExp(f.originAndPathMatches!).test(u.origin + path)],
    [f.urlPrefix, () => full.startsWith(f.urlPrefix!)],
    [f.urlSuffix, () => full.endsWith(f.urlSuffix!)],
    [f.schemes, () => f.schemes!.includes(scheme)],
    [f.ports, () => f.ports!.some((p) => (Array.isArray(p) ? port >= p[0] && port <= p[1] : port === p))],
  ]
  return checks.every(([v, ok]) => v === undefined || ok())
}

/** 插件给的规则：照 Chrome 补上 id（_1_、_2_…）和 priority（100）；条件、动作不对报错。纯函数 */
export function normalizeRules(raw: unknown, have: Rule[]): Rule[] {
  if (!Array.isArray(raw)) throw new Error('Invalid rules')
  let n = have.length
  return raw.map((r) => {
    const o = (r ?? {}) as Partial<Rule>
    if (!Array.isArray(o.conditions) || !Array.isArray(o.actions)) throw new Error('A rule needs conditions and actions')
    const id = typeof o.id === 'string' && o.id ? o.id : `_${++n}_`
    if (have.some((h) => h.id === id)) throw new Error(`Duplicate rule id: ${id}`)
    return { id, priority: typeof o.priority === 'number' ? o.priority : 100, ...(Array.isArray(o.tags) ? { tags: o.tags } : {}), conditions: o.conditions, actions: o.actions }
  })
}

const CSS_CHECK = (sels: string[]) => `(() => { try { return ${JSON.stringify(sels)}.every((s) => !!document.querySelector(s)) } catch { return false } })()`

export class DeclarativeContentApi {
  private store: Record<string, Rule[]>
  /** 每个网页这一次载入已经放过哪些插件的哪条规则 */
  private injected = new WeakMap<WebContents, Set<string>>()

  constructor(
    private file: string,
    private ses: Session,
    private bookmarked: (url: string) => boolean,
    private emitTo: EmitTo,
    /** 看完一个标签：这个插件的规则让不让按钮亮、给什么图（action.ts） */
    private pageState: (extId: string, tabId: number, s: { shown: boolean; icon: string | Record<string, string> | null }) => void = () => undefined,
  ) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
      this.store = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Rule[]>) : {}
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      this.store = {}
    }
    app.on('web-contents-created', (_e, wc) => {
      if (wc.getType() !== 'webview' || wc.session !== ses) return
      wc.on('did-navigate', () => this.injected.delete(wc))
      wc.on('did-finish-load', () => void this.check(wc))
      wc.on('did-navigate-in-page', (_e2, _url, isMain) => isMain && void this.check(wc))
    })
  }

  register(handle: Register) {
    handle('declarativeContent.addRules', ({ extId }, rules) => {
      const have = this.store[extId] ?? []
      const added = normalizeRules(rules, have)
      this.store[extId] = [...have, ...added]
      this.save()
      // 已经开着的网页也看一遍
      for (const wc of allWebContents.getAllWebContents()) if (!wc.isDestroyed() && wc.getType() === 'webview' && wc.session === this.ses) void this.check(wc)
      return added
    })
    handle('declarativeContent.removeRules', ({ extId }, ids) => {
      this.store[extId] = Array.isArray(ids) ? (this.store[extId] ?? []).filter((r) => !ids.includes(r.id)) : []
      if (!this.store[extId]!.length) delete this.store[extId]
      this.save()
      // 删了规则：开着的网页上按钮亮不亮、图标照剩下的规则重看
      for (const wc of allWebContents.getAllWebContents()) {
        if (wc.isDestroyed() || wc.getType() !== 'webview' || wc.session !== this.ses) continue
        this.pageState(extId, wc.id, { shown: false, icon: null })
        void this.check(wc)
      }
    })
    handle('declarativeContent.getRules', ({ extId }, ids) => (this.store[extId] ?? []).filter((r) => !Array.isArray(ids) || ids.includes(r.id)))
  }

  /** 一个网页载完：每个插件的每条规则，条件有一个对上就做它的事 */
  private async check(wc: WebContents) {
    const url = wc.getURL()
    if (!/^(https?|file):/.test(url)) return
    for (const [extId, rules] of Object.entries(this.store)) {
      if (!this.ses.extensions.getExtension(extId)) continue
      let shown = false
      let icon: string | Record<string, string> | null = null
      let anyButton = false
      for (const rule of rules) {
        const scripts = rule.actions.filter((a) => a.instanceType === 'declarativeContent.RequestContentScript')
        const button = rule.actions.filter((a) => /^declarativeContent\.(ShowAction|ShowPageAction|SetIcon)$/.test(a.instanceType ?? ''))
        if (!scripts.length && !button.length) continue
        anyButton ||= button.length > 0
        const key = `${extId}\0${rule.id}`
        const needScripts = scripts.length > 0 && !this.injected.get(wc)?.has(key)
        if (!needScripts && !button.length) continue
        if (!(await this.hit(wc, url, rule)) || wc.isDestroyed()) continue
        for (const a of button) {
          if (a.instanceType === 'declarativeContent.SetIcon') icon = (a as { imageData?: string | Record<string, string> }).imageData ?? icon
          else shown = true
        }
        if (!needScripts) continue
        const done = this.injected.get(wc) ?? new Set<string>()
        done.add(key)
        this.injected.set(wc, done)
        for (const a of scripts) this.emitTo(extId, 'declarativeContent.inject', { tabId: wc.id, js: a.js ?? [], css: a.css ?? [], allFrames: !!a.allFrames })
      }
      if (anyButton && !wc.isDestroyed()) this.pageState(extId, wc.id, { shown, icon })
    }
  }

  /** 规则的条件有一个对上 */
  private async hit(wc: WebContents, url: string, rule: Rule): Promise<boolean> {
    for (const c of rule.conditions) {
      if (c.pageUrl && !urlMatches(url, c.pageUrl)) continue
      if (c.isBookmarked !== undefined && this.bookmarked(url) !== c.isBookmarked) continue
      if (c.css?.length && !(await wc.executeJavaScript(CSS_CHECK(c.css)).catch(() => false))) continue
      return true
    }
    return false
  }

  forget(extId: string) {
    delete this.store[extId]
    this.save()
  }

  private save() {
    mkdirSync(dirname(this.file), { recursive: true })
    atomicWriteSync(this.file, JSON.stringify(this.store))
  }
}
