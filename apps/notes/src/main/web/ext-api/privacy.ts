/**
 * chrome.privacy（developer.chrome.com/docs/extensions/reference/api/privacy）：一组浏览器设置（network / services / websites 下面的 ChromeSetting）。
 * 内置浏览器有的那几样，插件设了真的改到右栏网页（persist:web 分区）上：
 * - network.webRTCIPHandlingPolicy：每个网页的 webContents.setWebRTCIPHandlingPolicy；
 * - websites.doNotTrackEnabled：请求头加 DNT: 1；websites.referrersEnabled 关：去掉 Referer；
 * - websites.hyperlinkAuditingEnabled 关：<a ping> 发的请求拦掉；websites.thirdPartyCookiesAllowed 关：第三方请求不带 Cookie、不收 Set-Cookie；
 *   （请求头、响应头都走 web-request-chain.ts 那一条链，同一个网站怎么算用 dnr-match.ts 的 siteOf）
 * 内置浏览器本来就没有的功能（存密码、自动填表、安全浏览、翻译服务、搜索建议……）：如实回 false、levelOfControl 是 not_controllable
 * （插件设了不报错，记下，但值不变，和 Chrome 里被策略管着的设置一样）。
 * 插件设的记在 <userData>/web/ext-api/privacy.json，重开软件还在；levelOfControl 照 Chrome：这个插件管着 / 别的插件管着；变了发 onChange。
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import { app, type Session, webContents as allWebContents, type WebContents } from 'electron'
import { PRIVACY_DEFAULTS, PRIVACY_NOT_AVAILABLE } from '../../../shared/ext-privacy'
import { webRequestChain } from '../web-request-chain'
import { siteOf } from './dnr-match'
import type { EmitTo, Register } from './index'

type Store = Record<string, { by: string; value: unknown }>

/** 某个插件看到的一项：值和谁管着。纯函数，单元测试直接用 */
export function settingFor(store: Store, path: string, extId: string): { value: unknown; levelOfControl: string } {
  if (path in PRIVACY_NOT_AVAILABLE) return { value: PRIVACY_NOT_AVAILABLE[path], levelOfControl: 'not_controllable' }
  const set = store[path]
  if (!set) return { value: PRIVACY_DEFAULTS[path], levelOfControl: 'controllable_by_this_extension' }
  return { value: set.value, levelOfControl: set.by === extId ? 'controlled_by_this_extension' : 'controlled_by_other_extensions' }
}

export class PrivacyApi {
  private store: Store

  constructor(
    private file: string,
    private extensions: () => string[],
    private emitTo: EmitTo,
    private ses?: Session,
  ) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
      this.store = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Store) : {}
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      this.store = {}
    }
    if (ses) this.applyTo(ses)
  }

  /** 现在生效的值（谁设的不管） */
  private value(path: string): unknown {
    return settingFor(this.store, path, '').value
  }

  /** 插件设的那几样真的改到右栏网页上（见文件开头） */
  private applyTo(ses: Session) {
    const rtc = (wc: WebContents) => {
      if (!wc.isDestroyed() && wc.session === ses) wc.setWebRTCIPHandlingPolicy(this.value('network.webRTCIPHandlingPolicy') as never)
    }
    app.on('web-contents-created', (_e, wc) => rtc(wc))
    this.onChange = (path) => {
      if (path !== 'network.webRTCIPHandlingPolicy') return
      for (const wc of allWebContents.getAllWebContents()) rtc(wc)
    }
    const third = (url: string, top: string | undefined) => {
      try {
        return !!top && siteOf(new URL(url).hostname) !== siteOf(new URL(top).hostname)
      } catch {
        return false
      }
    }
    const topOf = (d: { webContents?: WebContents; resourceType?: string; url: string }) => (d.resourceType === 'mainFrame' ? d.url : d.webContents && !d.webContents.isDestroyed() ? d.webContents.getURL() : undefined)
    const chain = webRequestChain(ses)
    chain.onBeforeRequest((d, done) => done(d.resourceType === 'ping' && this.value('websites.hyperlinkAuditingEnabled') === false ? { cancel: true } : {}))
    chain.onBeforeSendHeaders((d, done) => {
      const dnt = this.value('websites.doNotTrackEnabled') === true
      const noRef = this.value('websites.referrersEnabled') === false
      const noThird = this.value('websites.thirdPartyCookiesAllowed') === false && third(d.url, topOf(d))
      if (!dnt && !noRef && !noThird) return done({})
      const h: Record<string, string> = {}
      for (const [k, v] of Object.entries(d.requestHeaders)) {
        const l = k.toLowerCase()
        if ((noRef && l === 'referer') || (noThird && l === 'cookie') || (dnt && l === 'dnt')) continue
        h[k] = v
      }
      if (dnt) h.DNT = '1'
      done({ requestHeaders: h })
    })
    chain.onHeadersReceived((d, done) => {
      if (this.value('websites.thirdPartyCookiesAllowed') !== false || !d.responseHeaders || !third(d.url, topOf(d))) return done({})
      done({ responseHeaders: Object.fromEntries(Object.entries(d.responseHeaders).filter(([k]) => k.toLowerCase() !== 'set-cookie')) })
    })
  }

  private onChange: (path: string) => void = () => undefined

  private path(p: unknown): string {
    if (typeof p !== 'string' || !(p in PRIVACY_DEFAULTS)) throw new Error(`Unknown privacy setting: ${String(p)}`)
    return p
  }

  register(handle: Register) {
    handle('privacy.get', ({ extId }, p) => settingFor(this.store, this.path(p), extId))
    handle('privacy.set', ({ extId }, p, details) => {
      const path = this.path(p)
      const value = (details as { value?: unknown } | undefined)?.value
      if (value === undefined) throw new Error('Missing value')
      if (typeof value !== typeof PRIVACY_DEFAULTS[path]) throw new Error(`Invalid value for ${path}`)
      const cur = this.store[path]
      if (cur && cur.by !== extId) throw new Error('Controlled by another extension')
      this.store[path] = { by: extId, value }
      this.changed(path)
    })
    handle('privacy.clear', ({ extId }, p) => {
      const path = this.path(p)
      if (this.store[path]?.by !== extId) return
      delete this.store[path]
      this.changed(path)
    })
  }

  private changed(path: string) {
    this.save()
    this.onChange(path)
    for (const id of this.extensions()) this.emitTo(id, `privacy.${path}.onChange`, settingFor(this.store, path, id))
  }

  /** 插件移除了：它设的都还原 */
  forget(extId: string) {
    const mine = Object.keys(this.store).filter((p) => this.store[p]!.by === extId)
    for (const p of mine) delete this.store[p]
    if (mine.length) this.save()
  }

  private save() {
    mkdirSync(dirname(this.file), { recursive: true })
    atomicWriteSync(this.file, JSON.stringify(this.store))
  }
}
