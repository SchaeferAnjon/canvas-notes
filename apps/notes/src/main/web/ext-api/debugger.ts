/**
 * chrome.debugger：插件挂到一个网页标签上发调试命令（Chrome DevTools Protocol）。用 Electron 的 webContents.debugger。
 * 一个网页同时只能挂一个调试的：软件自己的 AI 操作网页、开着开发者工具时，插件挂不上，报和 Chrome 一样的「已经有别的挂着」。
 * 只认网页标签（tabId）；挂扩展的后台（extensionId）、targetId 不支持，报错。
 */
import { type Session, webContents as allWebContents, type WebContents } from 'electron'
import type { Events } from './events'
import type { Register } from './index'

const tabOf = (ses: Session, target: unknown): WebContents => {
  const t = (target ?? {}) as { tabId?: unknown; extensionId?: unknown; targetId?: unknown }
  if (typeof t.tabId !== 'number') throw new Error('Only tab targets are supported')
  const wc = allWebContents.fromId(t.tabId)
  if (!wc || wc.isDestroyed() || wc.session !== ses || wc.getType() !== 'webview') throw new Error(`No tab with given id ${t.tabId}.`)
  return wc
}

export class Debugger {
  /** 网页 id → 挂着的插件 */
  private attached = new Map<number, { extId: string; off(): void }>()

  constructor(
    private ses: Session,
    private events: Events,
  ) {}

  register(handle: Register) {
    handle('debugger.attach', ({ extId }, target, version) => {
      const wc = tabOf(this.ses, target)
      if (this.attached.has(wc.id) || wc.debugger.isAttached()) throw new Error(`Another debugger is already attached to the tab with id: ${wc.id}.`)
      wc.debugger.attach(typeof version === 'string' ? version : undefined)
      const tabId = wc.id
      const onMessage = (_e: unknown, method: string, params: unknown) => this.events.emit(extId, 'debugger.onEvent', { tabId }, method, params)
      const onDetach = (_e: unknown, reason: string) => {
        this.drop(tabId)
        this.events.emit(extId, 'debugger.onDetach', { tabId }, reason === 'target closed' ? 'target_closed' : 'canceled_by_user')
      }
      wc.debugger.on('message', onMessage)
      wc.debugger.on('detach', onDetach)
      this.attached.set(tabId, {
        extId,
        off: () => {
          wc.debugger.off('message', onMessage)
          wc.debugger.off('detach', onDetach)
        },
      })
    })
    handle('debugger.detach', ({ extId }, target) => {
      const wc = tabOf(this.ses, target)
      if (this.attached.get(wc.id)?.extId !== extId) throw new Error(`Debugger is not attached to the tab with id: ${wc.id}.`)
      this.drop(wc.id)
      wc.debugger.detach()
    })
    handle('debugger.sendCommand', ({ extId }, target, method, params) => {
      const wc = tabOf(this.ses, target)
      if (this.attached.get(wc.id)?.extId !== extId) throw new Error(`Debugger is not attached to the tab with id: ${wc.id}.`)
      if (typeof method !== 'string') throw new Error('method must be a string')
      return wc.debugger.sendCommand(method, (params ?? undefined) as object | undefined)
    })
    handle('debugger.getTargets', () =>
      allWebContents
        .getAllWebContents()
        .filter((w) => !w.isDestroyed() && w.session === this.ses && w.getType() === 'webview')
        .map((w) => ({ type: 'page', id: String(w.id), tabId: w.id, title: w.getTitle(), url: w.getURL(), attached: w.debugger.isAttached() })),
    )
  }

  private drop(tabId: number) {
    this.attached.get(tabId)?.off()
    this.attached.delete(tabId)
  }
}
