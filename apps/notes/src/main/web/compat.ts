/**
 * 一个 Chrome 插件在内置浏览器里大概能不能用。
 * Electron 只实现了一部分 chrome.* 接口（electronjs.org/docs/latest/api/extensions），electron-chrome-extensions 又补了
 * action、tabs、windows、contextMenus 等，我们自己再补了几样（web/ext-api/）。插件声明要用、哪边都没有的接口记成 missing。
 */
import { API_LIMITS, verdictOfRow } from '../../shared/extension-apis'
import type { ExtensionInfo } from '../../shared/web-api'
import type { Manifest } from './chrome-data'

/** 这些权限有，或者不需要接口（只是声明） */
const SUPPORTED = new Set([
  // Electron 自己的
  'devtools',
  'management',
  'scripting',
  'storage',
  'system.storage',
  'tabs',
  'webRequest',
  'webRequestBlocking',
  // electron-chrome-extensions 补的
  'action',
  'browserAction',
  'commands',
  'contextMenus',
  'cookies',
  'notifications',
  'permissions',
  'webNavigation',
  'windows',
  // 我们自己补的（main/web/ext-api/，一个接口一个文件；offscreen 是 Electron 45 自带的）
  'userScripts',
  'debugger',
  'tabCapture',
  'tabGroups',
  'declarativeNetRequest',
  'declarativeNetRequestWithHostAccess',
  'declarativeNetRequestFeedback',
  'offscreen',
  'sidePanel',
  'downloads',
  'history',
  'bookmarks',
  'favicon',
  'sessions',
  'topSites',
  'alarms',
  'idle',
  'privacy',
  'declarativeContent',
  'nativeMessaging',
  'identity',
  'identity.email',
  // Chrome 只给老式应用（Chrome Apps）的，插件要了 Chrome 也只是报一句警告、不给：在这里一样，不算缺
  'fileSystem',
  // 只是声明，不对应接口
  'activeTab',
  'unlimitedStorage',
  'clipboardRead',
  'clipboardWrite',
  'background',
  'webview',
])

/** 插件 manifest 里要的接口哪些没有；host 权限（网址）不算 */
export function missingApis(manifest: Manifest): string[] {
  const perms = [...(manifest.permissions ?? [])].filter((p): p is string => typeof p === 'string')
  const out = new Set<string>()
  for (const p of perms) {
    if (p.includes('://') || p === '<all_urls>' || p.startsWith('*')) continue
    if (SUPPORTED.has(p)) continue
    out.add(p)
  }
  return [...out]
}

/** 能用 / 部分能用 / 不能用：和插件面板那一行同一个判定（shared/extension-apis.ts 的 verdictOfRow） */
export function verdictOf(missing: string[], limited: string[] = []): ExtensionInfo['verdict'] {
  return verdictOfRow({ missing, limited }).tone
}

export function hasAction(manifest: Manifest): boolean {
  return !!(manifest.action || manifest.browser_action || manifest.page_action)
}

/** 插件要了、我们补了但和 Chrome 不全一样的接口（插件面板里照实说一句） */
export function limitedApis(manifest: Manifest): string[] {
  return (manifest.permissions ?? []).filter((p): p is string => typeof p === 'string' && p in API_LIMITS)
}
