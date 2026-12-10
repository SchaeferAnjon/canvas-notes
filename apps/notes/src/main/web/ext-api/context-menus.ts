/**
 * chrome.contextMenus.update：electron-chrome-extensions 有 create / remove / removeAll，update 只打一句「还没做」。
 * 菜单项存在它的 ContextMenusAPI.menus 里（插件 id → 菜单项 id → 属性），update 就是改那份属性。
 */
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { Register } from './index'

type Menus = Map<string, Map<string | number, Record<string, unknown>>>

export function registerContextMenusUpdate(crx: ElectronChromeExtensions, handle: Register) {
  const menus = (crx as unknown as { api?: { contextMenus?: { menus?: Menus } } }).api?.contextMenus?.menus
  if (!(menus instanceof Map)) throw new Error('electron-chrome-extensions 的右键菜单和 4.10.0 不一样了：contextMenus.update 接不上')
  handle('contextMenus.update', ({ extId }, id, props) => {
    const item = menus.get(extId)?.get(id as string | number)
    if (!item) throw new Error(`Cannot find menu item with id ${String(id)}`)
    if (props && typeof props === 'object') Object.assign(item, props, { id: item.id })
  })
}
