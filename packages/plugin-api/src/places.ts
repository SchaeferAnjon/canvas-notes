/**
 * 清单 contributes 里另外两处出现位置，和命令的默认快捷键（A 线，task-ubzwo）：
 * - menus：网页里右键菜单的一项（contexts：在网页空白处、选中的字、链接、图片上右键时出现）；
 * - selection：网页上选中字时，选中工具条上的一颗；
 * 两样点了都发 menus.onClicked({ id, selection, url, title })。
 * - commands[].keys：默认快捷键，写法照 Chrome（Alt+Cmd+L），软件换成自己的写法（⌥⌘L）进命令表，用户在设置 › 快捷键里能改。
 * 这个文件不碰 Electron、不碰 Node。
 */
import type { PluginSpec } from './manifest'

export type MenuContext = 'page' | 'selection' | 'link' | 'image'
export const MENU_CONTEXTS: readonly MenuContext[] = ['page', 'selection', 'link', 'image']

export interface MenuItem {
  id: string
  title: string
  /** 在哪右键时出现；不写是 page */
  contexts: MenuContext[]
}

export interface SelectionItem {
  id: string
  title: string
  /** 单色图标（VS Code Codicons 的名字），不写是 extensions */
  icon: string
}

declare module './manifest' {
  interface Contributes {
    menus: MenuItem[]
    selection: SelectionItem[]
  }
}

/** 菜单项、工具条那一颗被点了，插件收到的（menus.onClicked） */
export interface MenuClick {
  id: string
  /** 选中的字（selection 那一种、选中工具条） */
  selection?: string
  /** 右键时点着的链接、图片的网址（link、image） */
  link?: string
  /** 这一页的网址、标题 */
  url?: string
  title?: string
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): x is string => typeof x === 'string' && x.trim() !== ''
const ID_RE = /^[a-z0-9][a-z0-9_-]*$/i

const MOD: Record<string, string> = { alt: '⌥', option: '⌥', shift: '⇧', cmd: '⌘', command: '⌘', meta: '⌘', ctrl: '⌃', control: '⌃', macctrl: '⌃' }
const ORDER = ['⌃', '⌥', '⇧', '⌘']
const NAMED: Record<string, string> = { comma: ',', period: '.', space: 'Space', up: '↑', down: '↓', left: '←', right: '→', enter: '↵', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', delete: '⌫', backspace: '⌫', tab: '⇥' }

/**
 * 清单里的快捷键（Chrome 的写法 Alt+Cmd+L、Ctrl+Shift+K）换成软件的写法（⌥⌘L、⌃⇧K）；写错、没带 ⌘ 或 ⌃ 是 null
 * （只按 ⌥ 加字母会和网页、输入法打字撞，照 Chrome 的规矩不收）
 */
export function keyText(raw: string): string | null {
  const parts = raw.split('+').map((p) => p.trim())
  if (parts.length < 2 || parts.some((p) => !p)) return null
  const mods = new Set<string>()
  for (const p of parts.slice(0, -1)) {
    const m = MOD[p.toLowerCase()]
    if (!m || mods.has(m)) return null
    mods.add(m)
  }
  if (!mods.has('⌘') && !mods.has('⌃')) return null
  const last = parts.at(-1)!
  const key = /^[a-z0-9]$/i.test(last) ? last.toUpperCase() : /^F([1-9]|1[0-2])$/i.test(last) ? last.toUpperCase() : NAMED[last.toLowerCase()]
  if (!key) return null
  return ORDER.filter((m) => mods.has(m)).join('') + key
}

/** 读 contributes.menus、contributes.selection 和命令的 keys（readManifest 调；错误、提醒照它的写法加进去） */
export function readPlaces(ct: Record<string, unknown>, errors: string[], spec: Pick<PluginSpec, 'contributes'>): void {
  const items = (key: string): Record<string, unknown>[] => {
    const v = ct[key]
    if (v === undefined) return []
    if (!Array.isArray(v) || !v.every(isObj)) {
      errors.push(`contributes.${key} 要是对象的数组`)
      return []
    }
    return v
  }
  const seen = new Set<string>()
  const ok = (where: string, id: unknown, title: unknown): id is string => {
    if (!str(id) || !ID_RE.test(id)) return (errors.push(`${where} 的 id 只能用字母、数字、- 和 _`), false)
    if (seen.has(`${where}:${id}`)) return (errors.push(`${where} 里 id「${id}」重复了`), false)
    seen.add(`${where}:${id}`)
    if (!str(title)) return (errors.push(`${where} ${id} 缺 title`), false)
    return true
  }
  const menus: MenuItem[] = []
  for (const m of items('menus')) {
    if (!ok('menus', m.id, m.title)) continue
    let contexts: MenuContext[] = ['page']
    if (m.contexts !== undefined) {
      if (!Array.isArray(m.contexts) || !m.contexts.length || !m.contexts.every((c) => (MENU_CONTEXTS as readonly unknown[]).includes(c))) {
        errors.push(`右键菜单 ${m.id} 的 contexts 只能写 ${MENU_CONTEXTS.join('、')}`)
        continue
      }
      contexts = [...new Set(m.contexts as MenuContext[])]
    }
    menus.push({ id: m.id, title: String(m.title), contexts })
  }
  const selection: SelectionItem[] = []
  for (const s of items('selection')) {
    if (!ok('selection', s.id, s.title)) continue
    if (s.icon !== undefined && (!str(s.icon) || !/^[a-z0-9-]+$/.test(s.icon))) {
      errors.push(`选中工具栏 ${s.id} 的 icon 要是 Codicons 的名字`)
      continue
    }
    selection.push({ id: s.id, title: String(s.title), icon: str(s.icon) ? s.icon : 'extensions' })
  }
  spec.contributes.menus = menus
  spec.contributes.selection = selection
  for (const c of spec.contributes.commands) if (c.keys !== undefined && !keyText(c.keys)) errors.push(`命令 ${c.id} 的 keys「${c.keys}」写不对：要带 Cmd 或 Ctrl，写成 Alt+Cmd+L 这样`)
}
