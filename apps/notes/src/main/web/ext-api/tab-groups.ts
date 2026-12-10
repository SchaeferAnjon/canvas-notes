/**
 * chrome.tabGroups 和 chrome.tabs.group / ungroup：记下插件建的组（组名、颜色、收起、哪些标签），插件读回来和 Chrome 一样；
 * 每次变了告诉界面（onChange → 'web:tab-groups'），网页栏照 Chrome 画：组的第一个标签前面一个带颜色的组名块，组里的标签底下一道同色的线，
 * 点组名块收起 / 展开（setCollapsed，插件收到 onUpdated）。标签关了从组里拿掉，组空了就删，onUpdated / onRemoved 照发。
 */
import { webContents as allWebContents, type WebContents } from 'electron'
import type { Events } from './events'
import type { Register } from './index'
import type { TabGroupView } from '../../../shared/web-api'

const COLORS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']

interface Group {
  id: number
  title: string
  color: string
  collapsed: boolean
  windowId: number
  tabs: Set<number>
}

export class TabGroups {
  private groups = new Map<number, Group>()
  private next = 1

  constructor(
    private events: Events,
    private extIds: () => string[],
    private onChange: (groups: TabGroupView[]) => void,
  ) {}

  /** 界面要画的：每个组和组里的标签（webContents id，照加进来的先后） */
  private changed() {
    this.onChange([...this.groups.values()].map((g) => ({ id: g.id, title: g.title, color: g.color, collapsed: g.collapsed, tabs: [...g.tabs] })))
  }

  /** 网页栏上点组名块：收起 / 展开 */
  setCollapsed(id: number, collapsed: boolean) {
    const g = this.groups.get(id)
    if (!g || g.collapsed === collapsed) return
    g.collapsed = collapsed
    this.broadcast('tabGroups.onUpdated', g)
    this.changed()
  }

  private view = (g: Group) => ({ id: g.id, title: g.title, color: g.color, collapsed: g.collapsed, windowId: g.windowId })

  private broadcast(name: string, g: Group) {
    for (const id of this.extIds()) this.events.emit(id, name, this.view(g))
  }

  private need(id: unknown): Group {
    const g = typeof id === 'number' ? this.groups.get(id) : undefined
    if (!g) throw new Error(`No group with id: ${String(id)}.`)
    return g
  }

  private tab(id: unknown): WebContents {
    const wc = typeof id === 'number' ? allWebContents.fromId(id) : undefined
    if (!wc || wc.isDestroyed() || wc.getType() !== 'webview') throw new Error(`No tab with id: ${String(id)}.`)
    return wc
  }

  /** 一个标签在哪个组（tabs.Tab.groupId；不在组里是 -1） */
  groupOf(tabId: number): number {
    for (const g of this.groups.values()) if (g.tabs.has(tabId)) return g.id
    return -1
  }

  private ungroup(tabId: number) {
    for (const g of this.groups.values()) {
      if (!g.tabs.delete(tabId)) continue
      if (!g.tabs.size) {
        this.groups.delete(g.id)
        this.broadcast('tabGroups.onRemoved', g)
      }
    }
    this.changed()
  }

  register(handle: Register) {
    handle('tabs.group', (_ctx, options) => {
      const o = (options ?? {}) as { tabIds?: unknown; groupId?: unknown }
      const ids = (Array.isArray(o.tabIds) ? o.tabIds : [o.tabIds]).filter((x): x is number => typeof x === 'number')
      if (!ids.length) throw new Error('No tabs given')
      const wcs = ids.map((i) => this.tab(i))
      let g: Group
      if (o.groupId !== undefined) g = this.need(o.groupId)
      else {
        g = { id: this.next++, title: '', color: COLORS[(this.next - 2) % COLORS.length]!, collapsed: false, windowId: 1, tabs: new Set() }
        this.groups.set(g.id, g)
        this.broadcast('tabGroups.onCreated', g)
      }
      for (const wc of wcs) {
        this.ungroup(wc.id)
        g.tabs.add(wc.id)
        wc.once('destroyed', () => this.ungroup(wc.id))
      }
      this.groups.set(g.id, g)
      this.changed()
      return g.id
    })
    handle('tabs.ungroup', (_ctx, tabIds) => {
      for (const id of (Array.isArray(tabIds) ? tabIds : [tabIds]).filter((x): x is number => typeof x === 'number')) this.ungroup(id)
    })
    handle('tabGroups.get', (_ctx, id) => this.view(this.need(id)))
    handle('tabGroups.query', (_ctx, info) => {
      const q = (info ?? {}) as { title?: unknown; color?: unknown; collapsed?: unknown }
      return [...this.groups.values()]
        .filter((g) => (q.title === undefined || g.title === q.title) && (q.color === undefined || g.color === q.color) && (q.collapsed === undefined || g.collapsed === q.collapsed))
        .map(this.view)
    })
    handle('tabGroups.update', (_ctx, id, props) => {
      const g = this.need(id)
      const p = (props ?? {}) as { title?: unknown; color?: unknown; collapsed?: unknown }
      if (typeof p.title === 'string') g.title = p.title
      if (typeof p.color === 'string' && COLORS.includes(p.color)) g.color = p.color
      if (typeof p.collapsed === 'boolean') g.collapsed = p.collapsed
      this.broadcast('tabGroups.onUpdated', g)
      this.changed()
      return this.view(g)
    })
    handle('tabGroups.move', (_ctx, id) => this.view(this.need(id)))
    handle('tabs.groupOf', (_ctx, tabId) => (typeof tabId === 'number' ? this.groupOf(tabId) : -1))
  }
}
