/**
 * chrome.webRequest 的事件（插件看网络请求：onBeforeRequest、onCompleted 这些）。
 * Electron 里分区上只要挂了 session.webRequest 的处理（我们挂着拦广告、UA、插件拦截规则），插件自己的 chrome.webRequest 就一个事件也收不到（实测）。
 * 所以这里从分区的请求处理链（web-request-chain.ts）里把每个请求转成 Chrome 的样子，发给挂了监听的插件。
 * 和 Chrome MV3 一样只能看、不能改（改请求用 declarativeNetRequest）；onAuthRequired 不发。
 * 插件要有 webRequest 权限，只看得到它有 host 权限的网址；别的插件发的请求看不到。
 */
import type { Session, WebContents } from 'electron'
import { webRequestChain } from '../web-request-chain'
import { hostPermits, resourceTypeOf } from './dnr-match'
import type { Register } from './index'

const EVENTS = ['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred'] as const
type EventName = (typeof EVENTS)[number]

interface Listener {
  event: EventName
  urls: string[]
  types: string[] | null
  tabId?: number
  extra: string[]
  /** 挂监听的地方：后台是 'sw'，插件页面是它的 webContents id */
  owner: 'sw' | number
  /** 同一个地方这一次起来的编号（后台重启后旧的监听作废） */
  context: string
}

type Any = { id: number; url: string; method: string; resourceType: string; timestamp: number; initiatorOrigin?: string; webContents?: WebContents; webContentsId?: number; frame?: Electron.WebFrameMain | null }

export class WebRequestEvents {
  private byExt = new Map<string, Map<string, Listener>>()
  private swContext = new Map<string, string>()

  constructor(
    private ses: Session,
    private emit: (extId: string, event: string, ...args: unknown[]) => void,
    /** 插件有没有这个权限（manifest 里写的，或后来给了的可选权限，permissions.ts）；给了的网址也算 host 权限 */
    private granted: { has(extId: string, p: string): boolean; granted(extId: string): { origins: string[] } } = { has: () => false, granted: () => ({ origins: [] }) },
  ) {
    const chain = webRequestChain(ses)
    chain.onBeforeRequest((d, done) => (done({}), this.dispatch('onBeforeRequest', d)))
    chain.onBeforeSendHeaders((d, done) => (done({}), this.dispatch('onBeforeSendHeaders', d, { requestHeaders: d.requestHeaders })))
    chain.onHeadersReceived((d, done) => (done({}), this.dispatch('onHeadersReceived', d, { statusCode: d.statusCode, statusLine: d.statusLine, responseHeaders: d.responseHeaders })))
    chain.observe('sendHeaders', (d) => this.dispatch('onSendHeaders', d, { requestHeaders: d.requestHeaders }))
    chain.observe('responseStarted', (d) => this.dispatch('onResponseStarted', d, { statusCode: d.statusCode, statusLine: d.statusLine, fromCache: d.fromCache, responseHeaders: d.responseHeaders }))
    chain.observe('beforeRedirect', (d) => this.dispatch('onBeforeRedirect', d, { statusCode: d.statusCode, statusLine: d.statusLine, fromCache: d.fromCache, redirectUrl: d.redirectURL, ip: d.ip, responseHeaders: d.responseHeaders }))
    chain.observe('completed', (d) => this.dispatch('onCompleted', d, { statusCode: d.statusCode, statusLine: d.statusLine, fromCache: d.fromCache, responseHeaders: d.responseHeaders }))
    chain.observe('errorOccurred', (d) => this.dispatch('onErrorOccurred', d, { error: d.error, fromCache: d.fromCache }))
    ses.extensions.on('extension-unloaded', (_e, ext) => this.byExt.delete(ext.id))
  }

  register(handle: Register) {
    handle('webRequest.addListener', ({ extId, caller }, listenerId, event, filter, extra) => {
      const ext = this.ses.extensions.getExtension(extId)
      const perms = ((ext?.manifest as { permissions?: unknown[] } | undefined)?.permissions ?? []) as unknown[]
      if (!perms.includes('webRequest') && !this.granted.has(extId, 'webRequest')) throw new Error('插件没有声明 webRequest 权限')
      if (typeof listenerId !== 'string' || !EVENTS.includes(event as EventName)) throw new Error('webRequest 参数不对')
      const f = (filter && typeof filter === 'object' ? filter : {}) as { urls?: unknown; types?: unknown; tabId?: unknown }
      if (!Array.isArray(f.urls)) throw new Error('webRequest：filter 里要有 urls')
      const context = listenerId.split(':')[0]!
      const owner: Listener['owner'] = caller ? caller.id : 'sw'
      let list = this.byExt.get(extId)
      if (!list) this.byExt.set(extId, (list = new Map()))
      if (owner === 'sw' && this.swContext.get(extId) !== context) {
        // 后台重新起来了：上一回挂的监听都不在了
        for (const [id, l] of list) if (l.owner === 'sw') list.delete(id)
        this.swContext.set(extId, context)
      }
      if (caller && ![...list.values()].some((l) => l.owner === caller.id)) {
        const drop = () => {
          for (const [id, l] of list!) if (l.owner === caller.id) list!.delete(id)
        }
        caller.once('destroyed', drop)
        caller.once('did-navigate', drop)
      }
      list.set(listenerId, {
        event: event as EventName,
        urls: f.urls.filter((u): u is string => typeof u === 'string'),
        types: Array.isArray(f.types) ? f.types.filter((t): t is string => typeof t === 'string') : null,
        ...(typeof f.tabId === 'number' ? { tabId: f.tabId } : {}),
        extra: Array.isArray(extra) ? extra.filter((x): x is string => typeof x === 'string') : [],
        owner,
        context,
      })
    })
    handle('webRequest.removeListener', ({ extId }, listenerId) => void this.byExt.get(extId)?.delete(listenerId as string))
    handle('webRequest.handlerBehaviorChanged', () => undefined)
  }

  private dispatch(event: EventName, d: Any, more: { requestHeaders?: Record<string, string>; responseHeaders?: Record<string, string[]>; [k: string]: unknown } = {}) {
    if (!this.byExt.size || !/^(https?|wss?):/i.test(d.url)) return
    let details: Record<string, unknown> | null = null
    const initiatorExt = d.initiatorOrigin?.startsWith('chrome-extension://') ? d.initiatorOrigin.slice('chrome-extension://'.length) : null
    for (const [extId, list] of this.byExt) {
      if (initiatorExt && initiatorExt !== extId) continue
      let hosts: string[] | null = null
      for (const [listenerId, l] of list) {
        if (l.event !== event) continue
        details ??= this.details(d)
        if (l.types && !l.types.includes(details.type as string)) continue
        if (l.tabId !== undefined && l.tabId !== details.tabId) continue
        if (!hostPermits(l.urls, d.url)) continue
        hosts ??= this.hostPatterns(extId)
        if (!hostPermits(hosts, d.url)) continue
        const out: Record<string, unknown> = { ...details }
        for (const [k, v] of Object.entries(more)) {
          if (v === undefined) continue
          if (k === 'requestHeaders') {
            if (l.extra.includes('requestHeaders')) out.requestHeaders = Object.entries(v as Record<string, string>).map(([name, value]) => ({ name, value }))
          } else if (k === 'responseHeaders') {
            if (l.extra.includes('responseHeaders')) out.responseHeaders = Object.entries(v as Record<string, string[]>).flatMap(([name, vs]) => vs.map((value) => ({ name, value })))
          } else out[k] = v
        }
        this.emit(extId, 'cn.webRequest', listenerId, out)
      }
    }
  }

  private hostPatterns(extId: string): string[] {
    const m = this.ses.extensions.getExtension(extId)?.manifest as { permissions?: unknown[]; host_permissions?: unknown[] } | undefined
    return [...(m?.host_permissions ?? []), ...(m?.permissions ?? []), ...this.granted.granted(extId).origins].filter((p): p is string => typeof p === 'string' && (p === '<all_urls>' || p.includes('://')))
  }

  private details(d: Any): Record<string, unknown> {
    let frameId = -1
    let parentFrameId = -1
    try {
      if (d.frame) {
        frameId = d.frame.parent ? d.frame.frameTreeNodeId : 0
        parentFrameId = d.frame.parent ? (d.frame.parent.parent ? d.frame.parent.frameTreeNodeId : 0) : -1
      }
    } catch {
      // 框架已经没了：当作不知道
    }
    const tab = d.webContents && !d.webContents.isDestroyed() && d.webContents.getType() === 'webview' ? (d.webContentsId ?? -1) : -1
    return {
      requestId: String(d.id),
      url: d.url,
      method: d.method,
      frameId,
      parentFrameId,
      tabId: tab,
      type: resourceTypeOf(d.resourceType),
      timeStamp: d.timestamp,
      ...(d.initiatorOrigin && d.initiatorOrigin !== 'null' ? { initiator: d.initiatorOrigin } : {}),
    }
  }
}
