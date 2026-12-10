/**
 * chrome.userScripts（用户脚本管理器、Global Speed 的「跑一段 JS」这类用）：注册的脚本存在 user-scripts.json，开软件后还在；
 * 网页标签载入时照 matches / globs 放进去：runAt document_start 在网页刚换页时放，document_end 在 DOM 好了时，document_idle 在载完时。
 * 做不到和 Chrome 一样的：
 * - USER_SCRIPT 世界只在网页的主框架里是单独的世界（Electron 只给主框架开隔离世界），iframe 里放进网页自己的世界（MAIN）；
 * - configureWorld 的 csp、messaging 记下来但不起作用（USER_SCRIPT 世界里没有 chrome.runtime 收发消息）；
 * - document_start 比 Chrome 晚一点：网页换页时就放，可能已经跑过网页自己最前面的几行。
 */
import { app, type Session, webContents as allWebContents, type WebContents, webFrameMain, type WebFrameMain } from 'electron'
import { mkdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, normalize, sep } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import { urlMatches } from './match'
import type { Register } from './index'

type RunAt = 'document_start' | 'document_end' | 'document_idle'
type World = 'MAIN' | 'USER_SCRIPT'
type Source = { code: string } | { file: string }

export interface RegisteredUserScript {
  id: string
  matches?: string[]
  excludeMatches?: string[]
  includeGlobs?: string[]
  excludeGlobs?: string[]
  js?: Source[]
  runAt?: RunAt
  allFrames?: boolean
  world?: World
  worldId?: string
}

interface WorldConfig {
  worldId?: string
  csp?: string
  messaging?: boolean
}

interface Store {
  [extId: string]: { scripts: RegisteredUserScript[]; worlds: WorldConfig[] }
}

const str = (v: unknown): v is string => typeof v === 'string'
const strs = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter(str) : undefined)

/** 插件传来的一条脚本：只留认得的字段，类型不对的报错（照 Chrome：整批不收） */
export function parseScript(raw: unknown): RegisteredUserScript {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid script')
  const r = raw as Record<string, unknown>
  if (!str(r.id) || !r.id || r.id.startsWith('_')) throw new Error(`Invalid script id: ${String(r.id)}`)
  const js = Array.isArray(r.js)
    ? r.js.map((s) => {
        const o = s as Record<string, unknown>
        if (str(o?.code)) return { code: o.code }
        if (str(o?.file)) return { file: o.file }
        throw new Error(`Script "${r.id}": each js entry needs code or file`)
      })
    : undefined
  const out: RegisteredUserScript = { id: r.id }
  for (const k of ['matches', 'excludeMatches', 'includeGlobs', 'excludeGlobs'] as const) {
    const v = strs(r[k])
    if (v) out[k] = v
  }
  if (js) out.js = js
  if (r.runAt === 'document_start' || r.runAt === 'document_end' || r.runAt === 'document_idle') out.runAt = r.runAt
  if (typeof r.allFrames === 'boolean') out.allFrames = r.allFrames
  if (r.world === 'MAIN' || r.world === 'USER_SCRIPT') out.world = r.world
  if (str(r.worldId)) out.worldId = r.worldId
  return out
}

/** USER_SCRIPT 世界的编号：每个插件每个 worldId 一个（Electron 的预加载占了 999，从 2000 往上） */
export function worldNumber(extId: string, worldId = ''): number {
  let h = 0
  for (const c of extId + '\0' + worldId) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return 2000 + (h % 100_000)
}

export class UserScripts {
  private store: Store

  constructor(
    private file: string,
    private ses: Session,
    private extPath: (id: string) => string | null,
  ) {
    try {
      this.store = JSON.parse(readFileSync(file, 'utf8')) as Store
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[ext-api] user-scripts.json 读不懂，当作没有', (e as Error).message)
      this.store = {}
    }
    app.on('web-contents-created', (_e, wc) => {
      if (wc.session === ses && wc.getType() === 'webview') this.watch(wc)
    })
  }

  register(handle: Register) {
    handle('userScripts.register', ({ extId }, list) => {
      const scripts = this.parseList(list)
      const mine = this.of(extId)
      const ids = new Set(mine.scripts.map((s) => s.id))
      for (const s of scripts) {
        if (ids.has(s.id)) throw new Error(`Duplicate script ID '${s.id}'`)
        if (!s.matches?.length) throw new Error(`Script with ID '${s.id}' must specify 'matches'`)
        if (!s.js?.length) throw new Error(`Script with ID '${s.id}' must specify at least one js source`)
      }
      mine.scripts.push(...scripts)
      this.save()
    })
    handle('userScripts.update', ({ extId }, list) => {
      const mine = this.of(extId)
      for (const s of this.parseList(list)) {
        const i = mine.scripts.findIndex((x) => x.id === s.id)
        if (i === -1) throw new Error(`Script with ID '${s.id}' does not exist`)
        mine.scripts[i] = { ...mine.scripts[i]!, ...s }
      }
      this.save()
    })
    handle('userScripts.unregister', ({ extId }, filter) => {
      const ids = strs((filter as { ids?: unknown } | null)?.ids)
      const mine = this.of(extId)
      mine.scripts = ids ? mine.scripts.filter((s) => !ids.includes(s.id)) : []
      this.save()
    })
    handle('userScripts.getScripts', ({ extId }, filter) => {
      const ids = strs((filter as { ids?: unknown } | null)?.ids)
      return this.of(extId).scripts.filter((s) => !ids || ids.includes(s.id))
    })
    handle('userScripts.configureWorld', ({ extId }, config) => {
      const c = (config ?? {}) as Record<string, unknown>
      const w: WorldConfig = { ...(str(c.worldId) ? { worldId: c.worldId } : {}), ...(str(c.csp) ? { csp: c.csp } : {}), ...(typeof c.messaging === 'boolean' ? { messaging: c.messaging } : {}) }
      const mine = this.of(extId)
      mine.worlds = [...mine.worlds.filter((x) => x.worldId !== w.worldId), w]
      this.save()
    })
    handle('userScripts.getWorldConfigurations', ({ extId }) => this.of(extId).worlds)
    handle('userScripts.resetWorldConfiguration', ({ extId }, worldId) => {
      const mine = this.of(extId)
      mine.worlds = mine.worlds.filter((x) => x.worldId !== (str(worldId) ? worldId : undefined))
      this.save()
    })
    handle('userScripts.execute', ({ extId }, injection) => this.execute(extId, injection))
  }

  forget(extId: string) {
    delete this.store[extId]
    this.save()
  }

  private parseList(list: unknown): RegisteredUserScript[] {
    if (!Array.isArray(list)) throw new Error('scripts must be an array')
    return list.map(parseScript)
  }

  private of(extId: string) {
    return (this.store[extId] ??= { scripts: [], worlds: [] })
  }

  private save() {
    mkdirSync(dirname(this.file), { recursive: true })
    atomicWriteSync(this.file, JSON.stringify(this.store, null, 2))
  }

  /** 插件文件夹里的文件（不许跳出去） */
  private async source(extId: string, s: Source): Promise<string> {
    if ('code' in s) return s.code
    const root = this.extPath(extId)
    if (!root) throw new Error('插件没有加载')
    const p = normalize(join(root, s.file))
    if (!p.startsWith(normalize(root) + sep)) throw new Error(`Could not load file: '${s.file}'`)
    return readFile(p, 'utf8')
  }

  private async code(extId: string, js: Source[]): Promise<string> {
    return (await Promise.all(js.map((s) => this.source(extId, s)))).join('\n;\n')
  }

  /** 在一个框架里跑：主框架的 USER_SCRIPT 放进单独的世界，别的放进网页自己的世界 */
  private run(wc: WebContents, frame: WebFrameMain, code: string, world: World, worldNo: number): Promise<unknown> {
    if (world === 'USER_SCRIPT' && frame === wc.mainFrame) return wc.executeJavaScriptInIsolatedWorld(worldNo, [{ code }])
    return frame.executeJavaScript(code)
  }

  private watch(wc: WebContents) {
    const inject = (frame: WebFrameMain | null | undefined, when: RunAt[]) => {
      if (!frame || wc.isDestroyed()) return
      const url = frame.url
      const isMain = frame === wc.mainFrame
      for (const [extId, { scripts }] of Object.entries(this.store)) {
        if (!this.ses.extensions.getExtension(extId)) continue
        for (const s of scripts) {
          if (!when.includes(s.runAt ?? 'document_idle') || (!isMain && !s.allFrames) || !s.js?.length || !urlMatches(s, url)) continue
          void this.code(extId, s.js)
            .then((code) => this.run(wc, frame, code, s.world ?? 'USER_SCRIPT', worldNumber(extId, s.worldId)))
            .catch((e: Error) => console.warn(`[ext-api] 用户脚本 ${s.id} 没跑成`, e.message))
        }
      }
    }
    wc.on('did-frame-navigate', (_e, _url, _code, _text, _isMain, pid, rid) => inject(webFrameMain.fromId(pid, rid), ['document_start']))
    wc.on('dom-ready', () => inject(wc.mainFrame, ['document_end']))
    wc.on('did-frame-finish-load', (_e, isMain, pid, rid) => inject(webFrameMain.fromId(pid, rid), isMain ? ['document_idle'] : ['document_end', 'document_idle']))
  }

  /** userScripts.execute：马上在指定标签（的框架）里跑，回每个框架的结果 */
  private async execute(extId: string, injection: unknown) {
    const inj = (injection ?? {}) as { target?: { tabId?: unknown; frameIds?: unknown; allFrames?: unknown }; js?: unknown; world?: unknown; worldId?: unknown }
    const tabId = inj.target?.tabId
    const wc = typeof tabId === 'number' ? allWebContents.fromId(tabId) : undefined
    if (!wc || wc.isDestroyed() || wc.session !== this.ses) throw new Error(`No tab with id: ${String(tabId)}`)
    const js = parseScript({ id: 'x', js: inj.js }).js
    if (!js?.length) throw new Error('js is required')
    const code = await this.code(extId, js)
    const world: World = inj.world === 'MAIN' ? 'MAIN' : 'USER_SCRIPT'
    const frameId = (f: WebFrameMain) => (f === wc.mainFrame ? 0 : f.frameTreeNodeId)
    const ids = Array.isArray(inj.target?.frameIds) ? (inj.target.frameIds as unknown[]).filter((x): x is number => typeof x === 'number') : null
    const frames = wc.mainFrame.framesInSubtree.filter((f) => (inj.target?.allFrames === true ? true : ids ? ids.includes(frameId(f)) : f === wc.mainFrame))
    return Promise.all(
      frames.map(async (f) => {
        try {
          return { frameId: frameId(f), result: await this.run(wc, f, code, world, worldNumber(extId, str(inj.worldId) ? inj.worldId : undefined)) }
        } catch (e) {
          return { frameId: frameId(f), error: (e as Error).message }
        }
      }),
    )
  }
}
