/**
 * 插件按钮（chrome.action / chrome.browserAction）electron-chrome-extensions 没做全的几样，照 Chrome 补上：
 * - enable / disable / isEnabled（整体的或某个标签的）：关着的按钮变灰、点了不开弹窗也不发 onClicked（库里这两个只是占位）；
 * - setIcon 的 imageData（插件自己画的图）：库在 MV3 里直接丢掉，这里收预加载画好的 PNG（data URL），放进库的按钮状态，界面照旧走 crx:// 取图；
 * - setBadgeTextColor / getBadgeTextColor（库里没有）；
 * - declarativeContent 的 ShowAction / ShowPageAction（网页对上规则时这个标签的按钮亮起来）和 SetIcon（换这个标签的图标），declarative-content.ts 交来。
 * 状态都记在库自己的按钮状态里（ctx.api.browserAction 的 actionMap：整体的字段和 tabs[标签]），界面读的 browserAction.getState 原样带出去，改了让库通知界面。
 */
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { Register } from './index'

interface ActionDetails {
  enabled?: boolean
  textColor?: string
  icon?: unknown
  iconModified?: number
  tabs: Record<string, { enabled?: boolean; textColor?: string; icon?: unknown; iconModified?: number; shown?: boolean; declIcon?: unknown }>
}

interface LibBrowserAction {
  getAction(extensionId: string): ActionDetails
  onUpdate(): void
}

const arg = (a: unknown) => (a && typeof a === 'object' ? (a as Record<string, unknown>) : {})
const tabOf = (v: unknown): number | undefined => (typeof v === 'number' && v >= 0 ? v : undefined)

/** data URL 的图：{ "16": "data:image/png;base64,…" } 或一个字符串（预加载画好的） */
function imageData(v: unknown): string | Record<string, string> | null {
  if (typeof v === 'string') return v.startsWith('data:image/') ? v : null
  if (!v || typeof v !== 'object') return null
  const out: Record<string, string> = {}
  for (const [k, x] of Object.entries(v)) if (typeof x === 'string' && x.startsWith('data:image/')) out[k] = x
  return Object.keys(out).length ? out : null
}

export class ActionApi {
  private lib: LibBrowserAction

  constructor(crx: ElectronChromeExtensions) {
    const lib = (crx as unknown as { api?: { browserAction?: Partial<LibBrowserAction> } }).api?.browserAction
    if (!lib || typeof lib.getAction !== 'function' || typeof lib.onUpdate !== 'function') throw new Error('electron-chrome-extensions 的插件按钮和 4.10.0 不一样了：action 的补丁接不上')
    this.lib = lib as LibBrowserAction
  }

  register(handle: Register) {
    const set = (extId: string, tabId: number | undefined, patch: Record<string, unknown>) => {
      const a = this.lib.getAction(extId)
      if (tabId === undefined) Object.assign(a, patch)
      else Object.assign((a.tabs[tabId] ??= {}), patch)
      this.lib.onUpdate()
    }
    handle('action.enable', ({ extId }, tabId) => set(extId, tabOf(tabId), { enabled: true }))
    handle('action.disable', ({ extId }, tabId) => set(extId, tabOf(tabId), { enabled: false }))
    handle('action.isEnabled', ({ extId }, tabId) => this.enabled(extId, tabOf(tabId)))
    handle('action.setIcon', ({ extId }, details) => {
      const d = arg(details)
      const img = imageData(d.imageData)
      if (!img) throw new Error('setIcon：imageData 不对')
      set(extId, tabOf(d.tabId), { icon: { imageData: img }, iconModified: Date.now() })
    })
    handle('action.setBadgeTextColor', ({ extId }, details) => {
      const d = arg(details)
      set(extId, tabOf(d.tabId), { textColor: colorOf(d.color) })
    })
    handle('action.getBadgeTextColor', ({ extId }, details) => {
      const a = this.lib.getAction(extId)
      const t = tabOf(arg(details).tabId)
      return rgbaOf((t !== undefined ? a.tabs[t]?.textColor : undefined) ?? a.textColor ?? null)
    })
  }

  /** 这个插件的按钮在这个标签上亮不亮：标签自己的开关 > 页面规则让它亮 > 整体的开关（默认亮） */
  enabled(extId: string, tabId?: number): boolean {
    const a = this.lib.getAction(extId)
    const t = tabId === undefined ? undefined : a.tabs[tabId]
    if (t?.enabled !== undefined) return t.enabled
    if (t?.shown) return true
    return a.enabled !== false
  }

  /** declarativeContent 对完一个标签：这个插件的规则让按钮亮（ShowAction）、给图（SetIcon）；没对上的收回 */
  pageState(extId: string, tabId: number, s: { shown: boolean; icon: string | Record<string, string> | null }) {
    const a = this.lib.getAction(extId)
    const t = (a.tabs[tabId] ??= {})
    const icon = s.icon ? { imageData: s.icon } : undefined
    if (!!t.shown === s.shown && JSON.stringify(t.declIcon) === JSON.stringify(icon)) return
    t.shown = s.shown
    // 规则给的图只在插件自己没给这个标签设过图时用；规则不再对上时去掉
    if (icon) ((t.declIcon = icon), (t.icon ??= icon), (t.iconModified = Date.now()))
    else if (t.declIcon) {
      if (t.icon === t.declIcon) (delete t.icon, (t.iconModified = Date.now()))
      delete t.declIcon
    }
    this.lib.onUpdate()
  }
}

/** Chrome 的颜色写法：'#rrggbb' 这类字符串，或 [r, g, b, a]（0–255） */
export function colorOf(v: unknown): string | undefined {
  if (typeof v === 'string' && v) return v
  if (Array.isArray(v) && v.length >= 3 && v.every((x) => typeof x === 'number')) {
    const [r, g, b, a = 255] = v as number[]
    return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`
  }
  return undefined
}

/** getBadgeTextColor 照 Chrome 回 [r, g, b, a] */
export function rgbaOf(c: string | null): number[] {
  if (!c) return [255, 255, 255, 255]
  const m = /^#([0-9a-f]{6})$/i.exec(c)
  if (m) return [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16)).concat(255)
  const r = /^rgba?\(([^)]+)\)$/.exec(c)
  if (r) {
    const p = r[1]!.split(',').map((x) => Number(x.trim()))
    return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, Math.round((p[3] ?? 1) * 255)]
  }
  return [255, 255, 255, 255]
}
