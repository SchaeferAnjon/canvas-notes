/**
 * chrome.tabCapture：拿一个网页标签的声音和画面。Electron 的 webContents.getMediaSourceId(要用的那一页) 给的 id，
 * 在那一页里 getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId } } }) 就能拿到流，和 Chrome 一样。
 * 和 Chrome 不一样的一处：Electron 的 id 只认一个页面用。没给 consumerTabId 时 Chrome 是插件自己的哪一页都能用，
 * 这里先给插件开着的隐藏页面（offscreen 文档：不是小窗、不是网页标签），没有再给调用的那一页。
 * 声音、画面都录得到（e2e/ext-devtools-groups.spec.ts 量了录到的画面就是那一页）。
 * 测试模式默认换成 Chromium 的假设备（声音也是嘀嘀声），测这条要 CN_REAL_MEDIA=1。
 */
import { app, BrowserWindow, type Session, webContents as allWebContents, type WebContents } from 'electron'
import type { Register } from './index'

export class TabCapture {
  /** 拿过 id 的标签（getCapturedTabs 回这些，标签关了就去掉） */
  private captured = new Map<number, { tabId: number; status: 'active'; fullscreen: false }>()

  /** 插件的隐藏页面（offscreen）：Electron 不把它们列进 getAllWebContents，建的时候记下 */
  private hidden = new Set<WebContents>()

  constructor(
    private ses: Session,
    private activeTab: () => WebContents | null,
  ) {
    app.on('web-contents-created', (_e, wc) => {
      if (wc.session !== ses || wc.getType() === 'webview' || wc.getType() === 'window') return
      this.hidden.add(wc)
      wc.once('destroyed', () => this.hidden.delete(wc))
    })
  }

  register(handle: Register) {
    handle('tabCapture.getMediaStreamId', ({ extId, caller }, options) => this.streamId(extId, caller, (options ?? {}) as { targetTabId?: unknown; consumerTabId?: unknown }))
    // capture()：流给调用的那一页自己用（小窗、设置页里直接拿流）
    handle('tabCapture.captureId', ({ extId, caller }) => {
      if (!caller) throw new Error('capture() is only available in extension pages')
      return this.streamId(extId, caller, { consumerSelf: true })
    })
    handle('tabCapture.getCapturedTabs', () => [...this.captured.values()])
  }

  private tab(id: unknown): WebContents | null {
    const wc = typeof id === 'number' ? allWebContents.fromId(id) : undefined
    return wc && !wc.isDestroyed() && wc.session === this.ses && wc.getType() === 'webview' ? wc : null
  }

  /** 没给 consumerTabId 时谁来用这个流：插件的隐藏页面优先，再是调用的那一页 */
  private consumer(extId: string, caller: WebContents | null): WebContents | null {
    const own = [...new Set([...allWebContents.getAllWebContents(), ...this.hidden])].filter(
      (w) => !w.isDestroyed() && w !== caller && w.session === this.ses && w.getType() !== 'webview' && !BrowserWindow.fromWebContents(w) && w.getURL().startsWith(`chrome-extension://${extId}/`),
    )
    return own.at(-1) ?? caller
  }

  private streamId(extId: string, caller: WebContents | null, o: { targetTabId?: unknown; consumerTabId?: unknown; consumerSelf?: boolean }): string {
    const target = o.targetTabId !== undefined ? this.tab(o.targetTabId) : this.activeTab()
    if (!target) throw new Error(o.targetTabId !== undefined ? `No tab with id: ${String(o.targetTabId)}` : 'No active tab')
    const use = o.consumerSelf ? caller : o.consumerTabId !== undefined ? this.tab(o.consumerTabId) : this.consumer(extId, caller)
    if (!use) throw new Error('No page to consume the stream: open an offscreen document or call from an extension page')
    const id = target.getMediaSourceId(use)
    const tabId = target.id
    if (!this.captured.has(tabId)) target.once('destroyed', () => this.captured.delete(tabId))
    this.captured.set(tabId, { tabId, status: 'active', fullscreen: false })
    return id
  }
}
