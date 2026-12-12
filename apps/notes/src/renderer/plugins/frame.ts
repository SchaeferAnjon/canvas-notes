/**
 * 插件框架里不碰界面的那几样（test/plugin-frame.test.ts 测）：角标写什么、小窗放哪、插件表登记得对不对、插件的快捷键变成命令、默认键撞没撞。
 */
import { clashOf, keyDef } from '../../shared/cmd-table'
import type { PaletteCommand } from '../Palette'
import type { PluginKey, RendererPlugin, WebPage } from './types'

/** 小窗多宽（设计页：340，380 宽的右栏也放得下） */
export const POPUP_W = 340
/** 小窗离右栏左右两边至少多少 */
export const POPUP_EDGE = 8
/** 小窗离图标多远 */
export const POPUP_GAP = 4

/** 角标的数（照 Chrome：角标只放得下四个字）：0 和不是数的不写，过千写 999+ */
export function badgeCount(n: number | null | undefined): string {
  if (!n || !Number.isFinite(n) || n < 0) return ''
  return n > 999 ? '999+' : String(Math.floor(n))
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
  width: number
}

/**
 * 小窗放哪（相对右栏网页那一块）：挂在图标下面 4，右边和图标右边对齐；左边不够就往右挪、离左边至少 8；
 * 右栏比小窗还窄（窗口最窄时）就两边各留 8、小窗变窄
 */
export function popupPlace(icon: Box, box: Box, width = POPUP_W): { left: number; top: number; width: number } {
  const w = Math.min(width, Math.max(0, box.width - 2 * POPUP_EDGE))
  const right = Math.min(icon.right - box.left, box.width - POPUP_EDGE)
  const left = Math.max(POPUP_EDGE, right - w)
  return { left, top: icon.bottom - box.top + POPUP_GAP, width: w }
}

/** 插件的快捷键变成 ⌘K 的命令（键进命令表：能改、能查冲突；按下时 run 拿到当前网页） */
export function keyCommands(p: Pick<RendererPlugin, 'keys'>, page: () => WebPage | null): PaletteCommand[] {
  return (p.keys ?? []).map((k: PluginKey) => ({
    id: k.id,
    name: k.name,
    hint: k.hint,
    icon: k.icon,
    home: k.home ?? 'web',
    ...(k.keys ? { keys: k.keys } : {}),
    ...(k.fixed ? { fixedKeys: true } : {}),
    run: () => k.run(page()),
  }))
}

/**
 * 插件表登记得对不对（写错了开发时就报，不等用户撞上）：id 不重；有 action 要有 logo；设置整页的页 id 在插件里不重；
 * 快捷键的命令 id 全软件不重（不和命令表、别的插件撞）
 */
export function checkPlugins(list: readonly RendererPlugin[]): string[] {
  const bad: string[] = []
  const ids = new Set<string>()
  const keyIds = new Set<string>()
  for (const p of list) {
    if (ids.has(p.id)) bad.push(`插件 id 重了：${p.id}`)
    ids.add(p.id)
    if (p.action && !p.logo) bad.push(`${p.id}：网页栏那一排的一颗要有彩色图标（logo）`)
    const pages = (p.settingsPages ?? []).flatMap((g) => g.pages.map((x) => x.id))
    const dup = pages.find((x, i) => pages.indexOf(x) !== i)
    if (dup) bad.push(`${p.id}：设置整页的页 id 重了：${dup}`)
    if (p.settingsPages && !pages.length) bad.push(`${p.id}：设置整页一页都没有`)
    for (const k of p.keys ?? []) {
      if (keyDef(k.id)) bad.push(`${p.id}：快捷键 ${k.id} 和命令表里的命令同名`)
      if (keyIds.has(k.id)) bad.push(`${p.id}：快捷键 ${k.id} 和别的插件的同名`)
      keyIds.add(k.id)
      if (k.keys && !k.fixed && !/[⌘⌃]/.test(k.keys)) bad.push(`${p.id}：快捷键 ${k.id} 的默认键 ${k.keys} 要带 ⌘ 或 ⌃（⌥ 加字母的给 fixed，自己在网页里接）`)
    }
  }
  return bad
}

/**
 * 插件的默认键撞了谁（和命令表里软件里能按的、和别的插件）：撞了的列出来，test/plugin-frame.test.ts 要它是空的；
 * 用户自己改的键撞没撞，设置 › 快捷键当场查（同一份 clashOf）
 */
export function keyClashes(list: readonly RendererPlugin[], keysOf: (id: string) => readonly string[] = (id) => keyDef(id)?.keys ?? []): { id: string; combo: string; with: string }[] {
  const all = list.flatMap((p) => p.keys ?? [])
  const keysWith = (id: string) => {
    const k = all.find((x) => x.id === id)
    return k ? (k.keys ? [k.keys] : []) : keysOf(id)
  }
  const out: { id: string; combo: string; with: string }[] = []
  for (const k of all) {
    if (!k.keys || k.fixed) continue
    const hit = clashOf(
      k.id,
      k.keys,
      keysWith,
      all.filter((x) => x.id !== k.id),
    )
    if (hit) out.push({ id: k.id, combo: k.keys, with: hit.id })
  }
  return out
}
