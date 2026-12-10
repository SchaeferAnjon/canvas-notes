/**
 * chrome.permissions 的 request / remove（可选权限，manifest 的 optional_permissions、optional_host_permissions）。
 * electron-chrome-extensions 的 request 只在内存里记一下、不发 onAdded，remove 什么都不做，重开软件就没了；用可选权限的接口（PrintFriendly 要了 webRequest）
 * 给了以后插件里也还是没有。这里照 Chrome 补：
 * - 给了的可选权限存在 <userData>/web/ext-api/permissions.json，重开软件还在；
 * - request 给了就发 permissions.onAdded，remove 发 onRemoved（只能拿掉可选的，Chrome 也不让拿掉必需的）；
 * - 插件页面起来时预加载同步问一次给了哪些（granted），按权限放出来的接口（webRequest）照这个放；后台不能同步问（会把后台卡住、
 *   插件起不来），起来后问一次（permissions.granted），再补发一次 onAdded。和 Chrome 不一样：Chrome 里后台一起来
 *   chrome.webRequest 就在；这里要等这一问回来，起来那一下就去看的插件看不到，靠 onAdded 再挂监听的（PrintFriendly）照样能用；
 * - 库里的 contains / getAll 照旧用它自己那份（这里改它的那份，两边一样）；
 * - 给了的网址（optional_host_permissions）插件跨域取得到：Chrome 里有 host 权限的网址插件 fetch 不受跨域限制，manifest 里写死的
 *   Chromium 自己认，后来给的它不知道，请求会被跨域挡掉（PrintFriendly 打开网页 PDF：后台 fetch 那份 PDF 被挡、退回原网页）。
 *   这里在分区的请求处理链（web-request-chain.ts）里给这类请求的回应补上允许这个插件跨域的头（预检请求也回 200）。
 * - 照 Chrome 问用户：要的是没给过的，弹软件自己的框（renderer/web/ExtPermissionDialog.tsx）写清哪个插件要什么，「允许」才给。
 *   答了记住：允许的存进上面那份，拒绝的存进 permissions-denied.json，同一项再要时不再问、直接回 false（Chrome 每次都问，
 *   这里照 2026-12-09 调度定的「答了记住」）；插件面板里一项项列出来，允许的能「移除」（同 permissions.remove，发 onRemoved），
 *   拒绝的能「撤销」（下次再要时再问）。同时来的几个请求排队一个个问。
 */
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { Session } from 'electron'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import { permissionWarning } from '../../../shared/extension-apis'
import { webRequestChain } from '../web-request-chain'
import { hostPermits } from './dnr-match'
import type { EmitTo, Register } from './index'

interface Grant {
  permissions: string[]
  origins: string[]
}

interface ManifestPerms {
  permissions?: unknown[]
  optional_permissions?: unknown[]
  host_permissions?: unknown[]
  optional_host_permissions?: unknown[]
}

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const isOrigin = (p: string) => p === '<all_urls>' || p.includes('://')

function readStore(file: string): Record<string, Grant> {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Grant>) : {}
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    return {}
  }
}

/** 问用户：插件的 id、每一项的说法；回 true 是允许 */
export type AskPermissions = (extId: string, lines: string[]) => Promise<boolean>

export class PermissionsApi {
  private store: Record<string, Grant>
  /** 用户拒绝过的（同一项再要时不再问） */
  private denied: Record<string, Grant>
  private lib: Map<string, Grant> | null
  /** 一次只问一个：后来的排在前一个答完以后 */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private file: string,
    private ses: Session,
    crx: ElectronChromeExtensions,
    private emitTo: EmitTo,
    private ask: AskPermissions,
  ) {
    this.store = readStore(file)
    this.denied = readStore(this.deniedFile)
    const map = (crx as unknown as { api?: { permissions?: { permissionMap?: unknown } } }).api?.permissions?.permissionMap
    this.lib = map instanceof Map ? (map as Map<string, Grant>) : null
    // 插件加载好了：库按 manifest 记了一份，把给过的可选权限也放进去
    ses.extensions.on('extension-loaded', (_e, ext) => queueMicrotask(() => this.syncLib(ext.id)))
    this.allowCors(ses)
  }

  /** 插件自己发的、去它后来给了的网址的请求：回应补上允许跨域的头（Chromium 只认 manifest 里写死的） */
  private allowCors(ses: Session) {
    const chain = webRequestChain(ses)
    const preflight = new Map<number, string>()
    const extOf = (d: { initiatorOrigin?: string; url: string }) => {
      const m = /^chrome-extension:\/\/([a-p]{32})$/.exec(d.initiatorOrigin ?? '')
      return m && this.store[m[1]!]?.origins.length && hostPermits(this.store[m[1]!]!.origins, d.url) ? m[1]! : null
    }
    chain.onBeforeSendHeaders((d, done) => {
      if (d.method === 'OPTIONS' && extOf(d)) {
        const h = Object.entries(d.requestHeaders).find(([k]) => k.toLowerCase() === 'access-control-request-headers')?.[1]
        preflight.set(d.id, h ?? '')
      }
      done({})
    })
    chain.onHeadersReceived((d, done) => {
      const extId = extOf(d)
      if (!extId) return done({})
      const headers = Object.fromEntries(Object.entries(d.responseHeaders ?? {}).filter(([k]) => !/^access-control-allow-(origin|credentials|methods|headers)$/i.test(k)))
      headers['Access-Control-Allow-Origin'] = [`chrome-extension://${extId}`]
      headers['Access-Control-Allow-Credentials'] = ['true']
      if (!preflight.has(d.id)) return done({ responseHeaders: headers })
      headers['Access-Control-Allow-Methods'] = ['GET, HEAD, POST, PUT, PATCH, DELETE']
      if (preflight.get(d.id)) headers['Access-Control-Allow-Headers'] = [preflight.get(d.id)!]
      preflight.delete(d.id)
      done({ responseHeaders: headers, statusLine: 'HTTP/1.1 200 OK' })
    })
    chain.observe('errorOccurred', (d) => preflight.delete(d.id))
  }

  /** 给了的可选权限（插件页面、后台起来时问） */
  granted(extId: string): Grant {
    return this.store[extId] ?? { permissions: [], origins: [] }
  }

  /** manifest 里写了的或给过的 */
  has(extId: string, permission: string): boolean {
    const m = this.ses.extensions.getExtension(extId)?.manifest as ManifestPerms | undefined
    return strs(m?.permissions).includes(permission) || this.granted(extId).permissions.includes(permission)
  }

  register(handle: Register) {
    handle('permissions.granted', ({ extId }) => this.granted(extId))
    handle('permissions.request', ({ extId }, req) => {
      const m = (this.ses.extensions.getExtension(extId)?.manifest ?? {}) as ManifestPerms
      const { permissions, origins } = this.parse(req)
      const declared = new Set([...strs(m.permissions), ...strs(m.optional_permissions)].filter((p) => !isOrigin(p)))
      for (const p of permissions) if (!declared.has(p)) throw new Error('Only permissions specified in the manifest may be requested.')
      const hosts = [...strs(m.host_permissions), ...strs(m.optional_host_permissions), ...strs(m.optional_permissions), ...strs(m.permissions)].filter(isOrigin)
      for (const o of origins) if (!hosts.includes(o) && !hosts.includes('<all_urls>')) throw new Error('Only permissions specified in the manifest may be requested.')
      const required = new Set([...strs(m.permissions), ...strs(m.host_permissions)])
      const pending = () => {
        const g = this.granted(extId)
        return { permissions: permissions.filter((p) => !required.has(p) && !g.permissions.includes(p)), origins: origins.filter((o) => !required.has(o) && !g.origins.includes(o)) }
      }
      if (!pending().permissions.length && !pending().origins.length) return true
      // 排队问：前一个问完（可能刚给了同一项）再看还缺什么
      const turn = this.queue.then(async () => {
        const add = pending()
        if (!add.permissions.length && !add.origins.length) return true
        const no = this.deniedOf(extId)
        if ([...add.permissions, ...add.origins].some((x) => no.permissions.includes(x) || no.origins.includes(x))) return false
        const allow = await this.ask(extId, [...add.permissions, ...add.origins].map(permissionWarning))
        if (!allow) {
          this.denied[extId] = { permissions: [...no.permissions, ...add.permissions], origins: [...no.origins, ...add.origins] }
          this.saveDenied()
          return false
        }
        const g = this.granted(extId)
        this.store[extId] = { permissions: [...g.permissions, ...add.permissions], origins: [...g.origins, ...add.origins] }
        this.save()
        this.syncLib(extId)
        this.emitTo(extId, 'permissions.onAdded', add)
        return true
      })
      this.queue = turn.catch(() => undefined)
      return turn
    })
    handle('permissions.remove', ({ extId }, req) => {
      const m = (this.ses.extensions.getExtension(extId)?.manifest ?? {}) as ManifestPerms
      const { permissions, origins } = this.parse(req)
      const required = new Set([...strs(m.permissions), ...strs(m.host_permissions)])
      if ([...permissions, ...origins].some((p) => required.has(p))) throw new Error('You cannot remove required permissions.')
      return this.removeGranted(extId, permissions, origins)
    })
  }

  /** 拿掉给过的几项，发 onRemoved；一项都没给过回 false */
  private removeGranted(extId: string, permissions: string[], origins: string[]): boolean {
    const g = this.granted(extId)
    const gone = { permissions: g.permissions.filter((p) => permissions.includes(p)), origins: g.origins.filter((o) => origins.includes(o)) }
    if (!gone.permissions.length && !gone.origins.length) return false
    this.store[extId] = { permissions: g.permissions.filter((p) => !permissions.includes(p)), origins: g.origins.filter((o) => !origins.includes(o)) }
    this.save()
    this.syncLib(extId)
    this.emitTo(extId, 'permissions.onRemoved', gone)
    return true
  }

  private deniedOf(extId: string): Grant {
    return this.denied[extId] ?? { permissions: [], origins: [] }
  }

  /** 插件面板：要过的可选权限、怎么答的 */
  answers(extId: string): { item: string; text: string; granted: boolean }[] {
    const g = this.granted(extId)
    const no = this.deniedOf(extId)
    return [
      ...[...g.permissions, ...g.origins].map((item) => ({ item, text: permissionWarning(item), granted: true })),
      ...[...no.permissions, ...no.origins].map((item) => ({ item, text: permissionWarning(item), granted: false })),
    ]
  }

  /** 插件面板里收回一项：允许过的移除（同 permissions.remove），拒绝过的撤销（下次再要时再问） */
  revoke(extId: string, item: string) {
    const key = isOrigin(item) ? 'origins' : 'permissions'
    if (this.granted(extId)[key].includes(item)) {
      this.removeGranted(extId, key === 'permissions' ? [item] : [], key === 'origins' ? [item] : [])
      return
    }
    const no = this.deniedOf(extId)
    if (!no[key].includes(item)) return
    this.denied[extId] = { ...no, [key]: no[key].filter((x) => x !== item) }
    this.saveDenied()
  }

  forget(extId: string) {
    delete this.store[extId]
    delete this.denied[extId]
    this.save()
    this.saveDenied()
  }

  private get deniedFile() {
    return join(dirname(this.file), 'permissions-denied.json')
  }

  private saveDenied() {
    mkdirSync(dirname(this.file), { recursive: true })
    atomicWriteSync(this.deniedFile, JSON.stringify(this.denied))
  }

  private parse(req: unknown): Grant {
    const r = (req && typeof req === 'object' ? req : {}) as { permissions?: unknown; origins?: unknown }
    return { permissions: strs(r.permissions), origins: strs(r.origins) }
  }

  /** 库里那份：manifest 里的加上给过的（contains / getAll 用它） */
  private syncLib(extId: string) {
    const ext = this.ses.extensions.getExtension(extId)
    if (!this.lib || !ext) return
    const m = ext.manifest as ManifestPerms
    const g = this.granted(extId)
    this.lib.set(extId, { permissions: [...new Set([...strs(m.permissions), ...g.permissions])], origins: [...new Set([...strs(m.host_permissions), ...g.origins])] })
  }

  private save() {
    mkdirSync(dirname(this.file), { recursive: true })
    atomicWriteSync(this.file, JSON.stringify(this.store))
  }
}
