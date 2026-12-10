/**
 * 主进程发给插件的事件（chrome.alarms.onAlarm、chrome.debugger.onEvent、chrome.sidePanel.onOpened、downloads.onChanged 这类），补的接口都走这一处。
 * 插件里某个事件第一次 addListener 时，预加载来登记一次（'events.subscribe'，preload/ext-api.ts），这里记下：
 * - 插件自己的页面（小窗、设置页、侧边栏、隐藏页面）：记下是哪一页，发 'cn-ext-event' 给它。隐藏页面（offscreen）不在 webContents.getAllWebContents 里，所以按登记记，不按网址找；
 * - 插件后台（service worker）：只记「后台挂了这个事件」。发的时候后台在跑就直接发；没在跑就叫醒它再发（Chrome 也是这样），
 *   后台起来后预加载会重新登记。
 * wake(…)：和 emit 一样，只是不管后台挂没挂过都叫醒它（定时器到点这类：软件刚开、后台还没起来过、还没来得及登记时也要送到）。
 */
import type { Session, WebContents } from 'electron'
import type { Register } from './index'

export class Events {
  /** 插件 id → 事件名 → 挂了它的插件页面 */
  private pages = new Map<string, Map<string, Set<WebContents>>>()
  /** 插件 id → 后台挂了的事件名 */
  private worker = new Map<string, Set<string>>()

  constructor(private ses: Session) {}

  register(handle: Register) {
    handle('events.subscribe', ({ extId, caller }, name) => {
      if (typeof name !== 'string') throw new Error('参数不对')
      if (!caller) {
        const s = this.worker.get(extId) ?? new Set<string>()
        s.add(name)
        this.worker.set(extId, s)
        return
      }
      const byName = this.pages.get(extId) ?? new Map<string, Set<WebContents>>()
      this.pages.set(extId, byName)
      const set = byName.get(name) ?? new Set<WebContents>()
      byName.set(name, set)
      set.add(caller)
    })
  }

  /** 发给一个插件挂了 name 的每一处；回送到几处（后台算一处） */
  emit(extId: string, name: string, ...args: unknown[]): number {
    return this.send(extId, name, args, false)
  }

  /** 发给一个插件，后台没在跑就叫醒它（不管挂没挂过） */
  wake(extId: string, name: string, ...args: unknown[]): number {
    return this.send(extId, name, args, true)
  }

  private send(extId: string, name: string, args: unknown[], wake: boolean): number {
    let n = 0
    const set = this.pages.get(extId)?.get(name)
    for (const wc of [...(set ?? [])]) {
      if (wc.isDestroyed()) {
        set!.delete(wc)
        continue
      }
      wc.send('cn-ext-event', name, args)
      n++
    }
    const origin = `chrome-extension://${extId}/`
    const running = Object.values(this.ses.serviceWorkers.getAllRunning()).some((w) => w.scope === origin)
    const listening = !!this.worker.get(extId)?.has(name)
    if (running || wake || listening) {
      if (listening) n++
      void this.ses.serviceWorkers.startWorkerForScope(origin).then(
        (sw) => sw.send('cn-ext-event', name, args),
        () => undefined, // 没有后台的插件
      )
    }
    return n
  }

  /** 发给 manifest 里要了这个权限的每个插件 */
  emitByPermission(permission: string, name: string, ...args: unknown[]) {
    for (const ext of this.ses.extensions.getAllExtensions()) if (permissionsOf(ext.manifest).includes(permission)) this.send(ext.id, name, args, false)
  }

  /** 挂了这个事件的插件（后台或页面） */
  listening(name: string): string[] {
    const ids = new Set<string>()
    for (const [id, names] of this.worker) if (names.has(name)) ids.add(id)
    for (const [id, byName] of this.pages) if ([...(byName.get(name) ?? [])].some((wc) => !wc.isDestroyed())) ids.add(id)
    return [...ids]
  }

  forget(extId: string) {
    this.pages.delete(extId)
    this.worker.delete(extId)
  }
}

export const permissionsOf = (manifest: unknown): string[] => ((manifest as { permissions?: unknown[] } | undefined)?.permissions ?? []).filter((p): p is string => typeof p === 'string')
