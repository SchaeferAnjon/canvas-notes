/**
 * 插件清单里另外两处出现位置接到界面上（task-ubzwo A 线，'@cn/plugin-api' 的 places.ts）：
 * - contributes.menus：网页里右键菜单最后一组，照 Chrome（一个插件一项直接列，好几项收进以插件名为名的子菜单）；
 *   在哪右键（选中的字、链接、图片，都不是算网页空白处）决定出不出；
 * - contributes.selection：网页上选中字时选中工具条上的一颗（排在自己加的那几颗后面，窄了和它们一起收进 ⋯）。
 * 点了都经主进程发给那个插件的 menus.onClicked（别人的插件在它自己的进程里收，受信任的插件经 ctx.api 收）。只列开着的插件。
 * 自带插件写在清单里、软件照旧画在原来位置和样子的几项（IN_PLACE）不在这里另画一份，有没有看 declaredInPlace。
 */
import type { MenuClick, MenuContext } from '@cn/plugin-api'
import type { WebBarBtn } from '../../../shared/web-reader'
import type { MenuEntry } from '../../ctx/menu'
import { pluginRowsNow } from './store'

/** 右键时点着什么 */
export interface MenuAt {
  selection: string
  link: string
  image: string
  url: string
  title: string
}

const contextsOf = (at: MenuAt): MenuContext[] => {
  const out: MenuContext[] = []
  if (at.selection) out.push('selection')
  if (at.link) out.push('link')
  if (at.image) out.push('image')
  return out.length ? out : ['page']
}

/** 点了：交给那个插件 */
export function clickPlugin(plugin: string, info: MenuClick) {
  window.cnPluginSpec.menuClick(plugin, info)
}

/**
 * 自带插件清单里写了、软件照旧画在原来位置和样子的几项（设计页「8 个插件以后放哪」：翻译的选中工具条「翻译」照旧）：
 * 网页右键菜单 AI 那一组的「翻译」（带翻译那一家的标志）、选中工具条上能在设置里排序的「翻译」那颗。
 * 点了照旧在网页里选区下面出译文小卡，译文经翻译插件登记的服务来（preload/tr-card.ts）。写成「插件编号/位置/项」
 */
const IN_PLACE = new Set(['translate/menus/translate-selection', 'translate/selection/translate'])
const inPlace = (plugin: string, where: 'menus' | 'selection', id: string) => IN_PLACE.has(`${plugin}/${where}/${id}`)

/** 软件照旧画的那几项出不出：插件开着、清单里写了这一项 */
export function declaredInPlace(plugin: string, where: 'menus' | 'selection', id: string): boolean {
  const r = pluginRowsNow().find((x) => x.id === plugin)
  return !!r?.enabled && r.spec.contributes[where].some((x) => x.id === id)
}

/** 网页右键菜单里插件那一组（没有就是空的） */
export function pluginMenuEntries(at: MenuAt): MenuEntry[] {
  const want = contextsOf(at)
  const info = (id: string): MenuClick => ({
    id,
    ...(at.selection ? { selection: at.selection } : {}),
    ...(at.link || at.image ? { link: at.link || at.image } : {}),
    ...(/^https?:/i.test(at.url) ? { url: at.url, title: at.title } : {}),
  })
  const out: MenuEntry[] = []
  for (const r of pluginRowsNow()) {
    if (!r.enabled) continue
    const items = r.spec.contributes.menus.filter((m) => !inPlace(r.id, 'menus', m.id) && m.contexts.some((c) => want.includes(c)))
    if (!items.length) continue
    const entries = items.map((m) => ({ label: m.title, run: () => clickPlugin(r.id, info(m.id)) }))
    out.push(entries.length === 1 ? entries[0]! : { label: r.name, submenu: entries })
  }
  return out.length ? ['-', ...out] : []
}

/** 选中工具条上插件的那几颗：id 写成 plug-<第几颗>（网页报回来时按它找回插件和项） */
let shown: { plugin: string; item: string }[] = []

export function pluginBarButtons(): WebBarBtn[] {
  shown = []
  const out: WebBarBtn[] = []
  for (const r of pluginRowsNow()) {
    if (!r.enabled) continue
    for (const s of r.spec.contributes.selection) {
      if (inPlace(r.id, 'selection', s.id)) continue
      out.push({ id: `plug-${shown.length}`, label: s.title, icon: s.icon, key: null, mine: true })
      shown.push({ plugin: r.id, item: s.id })
    }
  }
  return out
}

/** 选中工具条上点了插件的那一颗（bridge.ts 收到 cn:sel 时先问这里）：是就交给插件、返回 true */
export function runBarButton(cmd: string, sel: { text: string; url: string; title: string }): boolean {
  const m = /^plug-(\d+)$/.exec(cmd)
  const hit = m ? shown[Number(m[1])] : undefined
  if (!hit) return false
  clickPlugin(hit.plugin, { id: hit.item, selection: sel.text, ...(/^https?:/i.test(sel.url) ? { url: sel.url, title: sel.title } : {}) })
  return true
}
