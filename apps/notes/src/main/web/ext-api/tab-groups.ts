/**
 * 网页标签分组：chrome.tabGroups 和 chrome.tabs.group / ungroup（插件建的），和网页栏上用户自己建的（竖排标签条右键「将标签页添加到新组」、
 * 分组菜单）是同一份：组名、颜色、收起、组里有哪些标签。插件读回来和 Chrome 一样，用户建的组插件也看得到。
 * 组里的标签记的是网页栏自己的标签 id（renderer/web/web-tabs.ts），不是 webContents id：恢复的标签点到之前没有网页，重开软件 id 也换了；
 * 插件给的 webContents id 照网页栏报来的标签列表（'web:tabs'）换成标签 id。组记在 tab-groups.json，重开软件还在。
 * 每次变了告诉界面（onChange → 'web:tab-groups'），网页栏照 Chrome 画。标签关了从组里移除，组空了就删，onUpdated / onRemoved 照发。
 */
import { ipcMain, webContents as allWebContents, type WebContents } from 'electron'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import type { Events } from './events'
import type { Register } from './index'
import { TAB_GROUP_COLORS, type TabGroupOp, type TabGroupView } from '../../../shared/web-api'

interface Group {
  id: number
  title: string
  color: string
  collapsed: boolean
  windowId: number
  /** 网页栏的标签 id；插件给了网页栏还没报上来的标签时先记成 #<webContents id>，报上来再换 */
  keys: string[]
}

/** 网页栏报来的一个标签：标签 id 和它的 webContents id（还没载入的没有） */
interface TabRef {
  id: string
  wcId?: number
}

const isColor = (c: unknown): c is string => typeof c === 'string' && (TAB_GROUP_COLORS as readonly string[]).includes(c)
/** 网页栏右栏标签的 id（中间开成一页的「wide:…」和还没对上的「#…」不算） */
const isKey = (k: unknown): k is string => typeof k === 'string' && k.length > 0 && k.length < 100 && !k.startsWith('#') && !k.startsWith('wide:')

export class TabGroups {
  private groups = new Map<number, Group>()
  private next = 1
  /** 网页栏最近一次报来的标签；还没报过是 null（这时不按它删组里的标签） */
  private tabs: TabRef[] | null = null

  constructor(
    private file: string,
    private events: Events,
    private extIds: () => string[],
    private onChange: (groups: TabGroupView[]) => void,
  ) {
    try {
      const v = JSON.parse(readFileSync(file, 'utf8')) as { next?: unknown; groups?: unknown }
      for (const g of Array.isArray(v.groups) ? v.groups : []) {
        const x = g as Partial<Group>
        if (typeof x.id !== 'number' || !Array.isArray(x.keys)) continue
        const keys = x.keys.filter(isKey)
        if (keys.length) this.groups.set(x.id, { id: x.id, title: typeof x.title === 'string' ? x.title : '', color: isColor(x.color) ? x.color : 'grey', collapsed: x.collapsed === true, windowId: 1, keys })
      }
      this.next = Math.max(typeof v.next === 'number' ? v.next : 1, ...[...this.groups.keys()].map((id) => id + 1))
    } catch (e) {
      // 第一次用没有这个文件；读不懂的当没有组（分组丢了不影响开网页）
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[ext-api] tab-groups.json 读不懂，当作没有分组', (e as Error).message)
    }
    ipcMain.on('web:tabs', (_e, list: unknown) => Array.isArray(list) && this.setTabs(list.filter((t): t is TabRef => !!t && typeof (t as TabRef).id === 'string')))
    ipcMain.handle('web:tab-group', (_e, op: unknown) => this.run(op as TabGroupOp))
    // 界面第一次画要现在的组（软件刚开、重开窗口）
    ipcMain.handle('web:tab-groups', () => this.views())
  }

  private views(): TabGroupView[] {
    return [...this.groups.values()].map((g) => ({ id: g.id, title: g.title, color: g.color, collapsed: g.collapsed, keys: g.keys.filter(isKey) }))
  }

  /** 告诉界面、存下来 */
  private changed() {
    this.onChange(this.views())
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      atomicWriteSync(this.file, JSON.stringify({ next: this.next, groups: this.views() }))
    } catch (e) {
      console.warn('[ext-api] 存不下 tab-groups.json', (e as Error).message)
    }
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

  /** 插件给的 webContents id 换成网页栏的标签 id */
  private keyOf(wcId: number): string {
    return this.tabs?.find((t) => t.wcId === wcId)?.id ?? `#${wcId}`
  }

  /** 一个标签在哪个组（tabs.Tab.groupId；不在组里是 -1） */
  groupOf(wcId: number): number {
    const key = this.keyOf(wcId)
    for (const g of this.groups.values()) if (g.keys.includes(key)) return g.id
    return -1
  }

  /** 新组：颜色照 Chrome 挑一个还没用的（都用过了从头来） */
  private create(keys: string[], title = '', color?: string): Group {
    const used = new Set([...this.groups.values()].map((g) => g.color))
    const pick = color && isColor(color) ? color : (TAB_GROUP_COLORS.find((c) => !used.has(c)) ?? TAB_GROUP_COLORS[(this.next - 1) % TAB_GROUP_COLORS.length]!)
    const g: Group = { id: this.next++, title, color: pick, collapsed: false, windowId: 1, keys: [] }
    this.groups.set(g.id, g)
    this.broadcast('tabGroups.onCreated', g)
    this.add(g, keys)
    return g
  }

  private add(g: Group, keys: string[]) {
    this.drop(keys, g)
    for (const k of keys) if (!g.keys.includes(k)) g.keys.push(k)
  }

  /** 把这些标签从别的组里移除（keep 那一组除外）；组空了就删 */
  private drop(keys: string[], keep: Group | null = null) {
    for (const g of [...this.groups.values()]) {
      if (g === keep) continue
      const left = g.keys.filter((k) => !keys.includes(k))
      if (left.length === g.keys.length) continue
      g.keys = left
      if (!left.length) {
        this.groups.delete(g.id)
        this.broadcast('tabGroups.onRemoved', g)
      }
    }
  }

  /** 网页栏报来开着哪些标签：插件先给的 #webContents 换成标签 id；关掉了的标签从组里移除 */
  setTabs(list: TabRef[]) {
    this.tabs = list
    let dirty = false
    const ids = new Set(list.map((t) => t.id))
    for (const g of [...this.groups.values()]) {
      const keys = g.keys
        .map((k) => {
          if (!k.startsWith('#')) return k
          const t = list.find((x) => x.wcId === Number(k.slice(1)))
          return t ? t.id : k
        })
        .filter((k, i, all) => all.indexOf(k) === i && (k.startsWith('#') ? !!allWebContents.fromId(Number(k.slice(1))) : ids.has(k)))
      if (keys.length === g.keys.length && keys.every((k, i) => k === g.keys[i])) continue
      dirty = true
      g.keys = keys
      if (!keys.length) {
        this.groups.delete(g.id)
        this.broadcast('tabGroups.onRemoved', g)
      }
    }
    if (dirty) this.changed()
  }

  /** 网页栏上用户做的：建组、添加到组、改组名和颜色、收起展开、取消分组 */
  run(op: TabGroupOp): number | null {
    const keys = (v: unknown) => (Array.isArray(v) ? v.filter(isKey) : [])
    switch (op?.op) {
      case 'create': {
        const k = keys(op.keys)
        if (!k.length) throw new Error('没有标签页')
        const g = this.create(k, typeof op.title === 'string' ? op.title : '', op.color)
        this.changed()
        return g.id
      }
      case 'add': {
        const g = this.need(op.id)
        this.add(g, keys(op.keys))
        this.broadcast('tabGroups.onUpdated', g)
        this.changed()
        return g.id
      }
      case 'update': {
        const g = this.need(op.id)
        if (typeof op.title === 'string') g.title = op.title.slice(0, 200)
        if (isColor(op.color)) g.color = op.color
        if (typeof op.collapsed === 'boolean') g.collapsed = op.collapsed
        this.broadcast('tabGroups.onUpdated', g)
        this.changed()
        return g.id
      }
      case 'ungroup': {
        this.drop(keys(op.keys))
        this.changed()
        return null
      }
      case 'remove': {
        const g = this.need(op.id)
        this.groups.delete(g.id)
        this.broadcast('tabGroups.onRemoved', g)
        this.changed()
        return null
      }
      default:
        throw new Error('参数不对')
    }
  }

  register(handle: Register) {
    handle('tabs.group', (_ctx, options) => {
      const o = (options ?? {}) as { tabIds?: unknown; groupId?: unknown }
      const ids = (Array.isArray(o.tabIds) ? o.tabIds : [o.tabIds]).filter((x): x is number => typeof x === 'number')
      if (!ids.length) throw new Error('No tabs given')
      const keys = ids.map((i) => this.keyOf(this.tab(i).id))
      const g = o.groupId !== undefined ? this.need(o.groupId) : this.create([])
      this.add(g, keys)
      this.changed()
      return g.id
    })
    handle('tabs.ungroup', (_ctx, tabIds) => {
      this.drop((Array.isArray(tabIds) ? tabIds : [tabIds]).filter((x): x is number => typeof x === 'number').map((i) => this.keyOf(i)))
      this.changed()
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
      if (isColor(p.color)) g.color = p.color
      if (typeof p.collapsed === 'boolean') g.collapsed = p.collapsed
      this.broadcast('tabGroups.onUpdated', g)
      this.changed()
      return this.view(g)
    })
    handle('tabGroups.move', (_ctx, id) => this.view(this.need(id)))
    handle('tabs.groupOf', (_ctx, tabId) => (typeof tabId === 'number' ? this.groupOf(tabId) : -1))
  }
}
