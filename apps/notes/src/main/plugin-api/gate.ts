/**
 * 别人的插件（单独运行）每调一次 chrome.canvasNotes 先过这里（受信任的插件不过）：
 * - 接口表（@cn/plugin-api/methods）里写着要哪项能力：清单里没写的一律拒（报一句说得清的话，插件开发者在调试窗口里看得到）；
 * - notes.edit（改写、改名、删除、提交）：每次都弹一句问用户「「网页高亮」要改写《第 3 讲》」，点「允许」才做，照 Chrome 的可选权限；
 * - 动网页的：按 Chrome 的规矩查 host_permissions、content_scripts 的网站盖不盖住这个网址。
 * 纯逻辑，不碰 Electron（单元测试 test/plugin-gate.test.ts）。
 */
import { declares, type PluginSpec } from '@cn/plugin-api/manifest'
import { METHODS } from '@cn/plugin-api/methods'
import { t } from '../../shared/i18n'
import { titleOf } from '../../shared/layout'
import { matchPattern } from '../web/ext-api/match'
import type { Who } from './index'

export interface GateDeps {
  /** 插件的清单（读好的那一份）和 Chrome 标准的网站权限；不是画布笔记插件（没有 canvas_notes）也给（什么能力都没有） */
  plugin(extId: string): { spec: PluginSpec; hosts: string[] } | null
  /** 弹一句问用户（「拒绝」「允许」），答了回 true / false */
  ask(who: Who, question: string): Promise<boolean>
  /** 右栏当前网页的网址（web: 'tab' 没给 tabId 时）、按编号找的网页标签的网址 */
  urlOf(tabId: number | undefined): string | null
}

/** 用的那一刻问用户时那一句（notes.edit 的几个接口） */
export function askText(who: Who, method: string, args: unknown[]): string {
  const title = typeof args[0] === 'string' ? titleOf(args[0]) : ''
  switch (method) {
    case 'notes.replace':
      return t('「{name}」要改写《{title}》', { name: who.name, title })
    case 'notes.rename':
      return t('「{name}」要重命名《{title}》', { name: who.name, title })
    case 'notes.trash':
      return t('「{name}」要把《{title}》移到废纸篓', { name: who.name, title })
    default:
      return t('「{name}」要提交库里的改动', { name: who.name })
  }
}

/** 网址在不在插件声明的网站里（<all_urls>、https://*.example.com/* 这类，照 Chrome 的匹配规则） */
export const hostAllowed = (hosts: string[], url: string) => hosts.some((p) => matchPattern(p, url))

export async function check(d: GateDeps, extId: string, method: string, args: unknown[]): Promise<Who> {
  const rule = METHODS[method]
  if (!rule || rule.event) throw new Error(`没有 chrome.canvasNotes.${method}`)
  const p = d.plugin(extId)
  if (!p) throw new Error('插件没有加载')
  const who = { id: extId, name: p.spec.name }
  if (rule.need) {
    const how = rule.need.map((x) => declares(p.spec, x))
    if (how.includes('install')) {
      // 装的时候同意过
    } else if (how.includes('use')) {
      if (!(await d.ask(who, askText(who, method, args)))) throw new Error(`用户没有允许 ${method}`)
    } else throw new Error(`chrome.canvasNotes.${method} 要在 manifest.json 的 canvas_notes 里写 ${rule.need.join(' 或 ')}`)
  }
  if (rule.web) {
    const url = rule.web === 'url' ? (typeof args[0] === 'string' ? args[0] : null) : d.urlOf(typeof args[0] === 'number' ? args[0] : undefined)
    if (!url) throw new Error('先打开一个网页')
    if (!hostAllowed(p.hosts, url)) throw new Error(`chrome.canvasNotes.${method} 要 host_permissions 盖住 ${new URL(url).host}`)
  }
  return who
}

/** 这个事件能不能发给这个插件（库里的变化要 notes.read） */
export function mayHear(spec: PluginSpec, event: string): boolean {
  const rule = METHODS[event]
  if (!rule?.event) return false
  return !rule.need || rule.need.some((x) => declares(spec, x) === 'install')
}

/** Chrome 标准的那几处写的网站（host_permissions、content_scripts 的 matches） */
export function hostsOf(manifest: { host_permissions?: unknown; content_scripts?: unknown }): string[] {
  const str = (xs: unknown) => (Array.isArray(xs) ? xs.filter((x): x is string => typeof x === 'string') : [])
  const cs = Array.isArray(manifest.content_scripts) ? manifest.content_scripts.flatMap((c) => str((c as { matches?: unknown })?.matches)) : []
  return [...new Set([...str(manifest.host_permissions), ...cs])]
}
