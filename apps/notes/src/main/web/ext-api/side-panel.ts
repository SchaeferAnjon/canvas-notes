/**
 * chrome.sidePanel（侧边栏）：插件的一个页面开在右栏网页的右边一栏（Chrome 也是把侧边栏开在网页右边），
 * 一个窗口同时只开一个插件的侧边栏。界面那边是 renderer/web/ExtSidePanel.tsx。
 * 做了：setOptions / getOptions（整体的和某个标签的）、setPanelBehavior / getPanelBehavior（点插件按钮直接开侧边栏也认）、
 * open / close、onOpened / onClosed、runtime.getContexts 里的 SIDE_PANEL。
 * 没做：Chrome 要求 open 必须在用户点按之后调，这里不查；Chrome 换标签时换成那个标签自己的侧边栏，这里换标签侧边栏照样开着。
 */
import { posix } from 'node:path'
import type { SidePanelState } from '../../../shared/web-api'
import type { Register } from './index'

interface Options {
  path?: string
  enabled: boolean
}

interface PerExt {
  options: Options
  tabs: Map<number, Partial<Options>>
  openOnAction: boolean
}

export interface SidePanelDeps {
  /** 把要开的侧边栏告诉界面（null 是关掉） */
  show(state: SidePanelState | null): void
  windowId(): number
  /** 插件的名字（插件面板里那个） */
  nameOf(extId: string): string
  /** 内置浏览器分区里加载着的插件 */
  extension(extId: string): Electron.Extension | undefined
  /** 给插件发事件（chrome.sidePanel.onOpened 这类） */
  emit(extId: string, event: string, ...args: unknown[]): void
}

/** 插件里的路径：去掉开头的 /，不许跳出插件文件夹 */
function cleanPath(p: unknown): string | undefined {
  if (typeof p !== 'string' || !p) return undefined
  const n = posix.normalize(p.replace(/^\/+/, ''))
  if (n.startsWith('..')) throw new Error(`侧边栏路径不对：${p}`)
  return n
}

const arg = (a: unknown) => (a && typeof a === 'object' ? (a as Record<string, unknown>) : {})
const tabOf = (a: Record<string, unknown>) => (typeof a.tabId === 'number' ? a.tabId : undefined)

export class SidePanel {
  private state = new Map<string, PerExt>()
  /** 现在开着的：哪个插件、哪个网址、界面里那个网页的 webContents id（挂好后才有） */
  private open: { extId: string; url: string; path: string; wcId?: number } | null = null

  constructor(private deps: SidePanelDeps) {}

  /** 开着的侧边栏的网址（右栏网页里只许它挂上） */
  get url(): string | null {
    return this.open?.url ?? null
  }

  private of(extId: string): PerExt {
    let s = this.state.get(extId)
    if (!s) {
      const def = (this.deps.extension(extId)?.manifest as { side_panel?: { default_path?: unknown } } | undefined)?.side_panel?.default_path
      s = { options: { path: cleanPath(def), enabled: true }, tabs: new Map(), openOnAction: false }
      this.state.set(extId, s)
    }
    return s
  }

  private resolved(s: PerExt, tabId?: number): Options {
    const t = tabId === undefined ? undefined : s.tabs.get(tabId)
    return { path: t?.path ?? s.options.path, enabled: t?.enabled ?? s.options.enabled }
  }

  private openFor(extId: string, tabId?: number) {
    const o = this.resolved(this.of(extId), tabId)
    if (!o.path || !o.enabled) throw new Error(`No active side panel for tabId: ${tabId ?? -1}`)
    const url = `chrome-extension://${extId}/${o.path}`
    const was = this.open
    this.open = { extId, url, path: o.path }
    if (was && was.extId !== extId) this.deps.emit(was.extId, 'sidePanel.onClosed', { windowId: this.deps.windowId(), path: was.path })
    const name = this.deps.nameOf(extId) || this.deps.extension(extId)?.name || ''
    this.deps.show({ extensionId: extId, name, url, icon: `crx://extension-icon/${extId}/32/2?partition=persist:web` })
  }

  private close(extId: string) {
    if (!this.open || this.open.extId !== extId) return
    const was = this.open
    this.open = null
    this.deps.show(null)
    this.deps.emit(was.extId, 'sidePanel.onClosed', { windowId: this.deps.windowId(), path: was.path })
  }

  register(handle: Register) {
    handle('sidePanel.setOptions', ({ extId }, o) => {
      const a = arg(o)
      const s = this.of(extId)
      const next: Partial<Options> = {}
      if ('path' in a) next.path = cleanPath(a.path)
      if (typeof a.enabled === 'boolean') next.enabled = a.enabled
      const tabId = tabOf(a)
      if (tabId === undefined) Object.assign(s.options, next)
      else s.tabs.set(tabId, { ...s.tabs.get(tabId), ...next })
      // 关掉了：开着的侧边栏也关
      if (this.open?.extId === extId && !this.resolved(s, tabId).enabled) this.close(extId)
    })
    handle('sidePanel.getOptions', ({ extId }, o) => {
      const tabId = tabOf(arg(o))
      const r = this.resolved(this.of(extId), tabId)
      return { ...(r.path ? { path: r.path } : {}), enabled: r.enabled, ...(tabId !== undefined ? { tabId } : {}) }
    })
    handle('sidePanel.setPanelBehavior', ({ extId }, b) => {
      const a = arg(b)
      if (typeof a.openPanelOnActionClick === 'boolean') this.of(extId).openOnAction = a.openPanelOnActionClick
    })
    handle('sidePanel.getPanelBehavior', ({ extId }) => ({ openPanelOnActionClick: this.of(extId).openOnAction }))
    handle('sidePanel.open', ({ extId }, o) => this.openFor(extId, tabOf(arg(o))))
    handle('sidePanel.close', ({ extId }) => this.close(extId))
    handle('sidePanel.contexts', ({ extId }, f) => {
      const open = this.open
      if (!open || open.extId !== extId || open.wcId === undefined) return []
      const a = arg(f)
      if (Array.isArray(a.contextTypes) && !a.contextTypes.includes('SIDE_PANEL')) return []
      if (Array.isArray(a.documentUrls) && !a.documentUrls.includes(open.url)) return []
      const id = `cn-side-panel-${open.wcId}`
      return [{ contextType: 'SIDE_PANEL', contextId: id, documentId: id, documentUrl: open.url, documentOrigin: `chrome-extension://${extId}`, frameId: 0, tabId: -1, windowId: this.deps.windowId(), incognito: false }]
    })
  }

  /** 点了插件按钮：插件说过「点按钮开侧边栏」的就开侧边栏、返回 true（这时不开弹窗、不发 action.onClicked，和 Chrome 一样） */
  actionClicked(extId: string, tabId?: number): boolean {
    const s = this.state.get(extId)
    if (!s?.openOnAction || this.open?.extId === extId) return false
    this.openFor(extId, tabId)
    return true
  }

  /** 界面里侧边栏那个网页挂好了（getContexts 要用它） */
  shown(extId: string, wcId: number) {
    if (!this.open || this.open.extId !== extId) return
    const first = this.open.wcId === undefined
    this.open.wcId = wcId
    if (first) this.deps.emit(extId, 'sidePanel.onOpened', { windowId: this.deps.windowId(), path: this.open.path })
  }

  /** 用户点了侧边栏上的关闭 */
  closedByUser(extId: string) {
    this.close(extId)
  }

  /** 插件被关掉或移除：它的侧边栏也关，设置清掉 */
  forget(extId: string) {
    this.close(extId)
    this.state.delete(extId)
  }
}
