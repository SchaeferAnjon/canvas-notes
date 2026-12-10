import type { ExtensionInfo } from './web-api'

/** 内置浏览器没有、插件却要用的 chrome.* 接口：权限名 → 中文说明（插件面板里显示） */
export const API_LABELS: Record<string, string> = {
  proxy: '代理',
  tts: '朗读',
  search: '搜索',
  pageCapture: '保存网页',
  contentSettings: '网站设置',
  fontSettings: '字体设置',
  gcm: '推送',
  power: '防休眠',
}

export const permissionLabel = (p: string) => API_LABELS[p] ?? p

/**
 * 确定用不了的接口（缺了就写「不能用：……」）。nativeMessaging、identity 2026-12-09 晚补上了（main/web/ext-api/native-messaging.ts、identity.ts），
 * 现在没有；以后有确定补不了的放这里
 */
export const API_BLOCKERS: Record<string, string> = {}

/** 补了、但和 Chrome 不全一样的接口：插件要了它们时，插件面板在「部分能用：」后面照实写哪里不一样（main/web/ext-api/ 各文件开头写了细节） */
export const API_LIMITS: Record<string, string> = {
  // launchWebAuthFlow 能用；getAuthToken 要「登录在 Chrome 里的 Google 账号」，走网页授权时 Google 回「错误 400：redirect_uri_mismatch」（2026-12-09 实测）
  identity: '用 Chrome 登录的 Google 账户授权用不了',
}

/**
 * 插件那一行的判定（偏好「Chrome插件标能不能用」：能用 / 部分能用（写清哪部分不行）/ 不能用（写清原因）；Fable 插件设计同样三档）：
 * 「能用」；「部分能用：缺侧边栏、定时器；下载不保留历史记录…」；「不能用：要和电脑上的程序通话」（这两类照用户 2026-12-09 定的两句）。
 * 「不能用」只给确定用不了的（API_BLOCKERS）；别的缺口这里只看 manifest，猜不准主要功能靠不靠它（验收台量过：缺后台隐藏页面的 RSSHub、
 * 缺侧边栏的 Obsidian Web Clipper 都能用），一律写「部分能用：缺……」。补了但和 Chrome 不全一样的（API_LIMITS）也算部分能用。tone 给颜色用的 class
 */
export function verdictOfRow(x: Pick<ExtensionInfo, 'missing' | 'limited'>): { text: string; tone: ExtensionInfo['verdict'] } {
  const blockers = [...new Set(x.missing.filter((m) => m in API_BLOCKERS).map((m) => API_BLOCKERS[m]!.replace(/^不能用：/, '')))]
  const rest = [...new Set(x.missing.filter((m) => !(m in API_BLOCKERS)).map(permissionLabel))]
  const limits = (x.limited ?? []).map((p) => API_LIMITS[p]).filter(Boolean)
  const tone: ExtensionInfo['verdict'] = blockers.length ? 'unlikely' : rest.length || limits.length ? 'partial' : 'ok'
  const parts = [...(blockers.length ? [blockers.join('、')] : []), ...(rest.length ? [`缺${rest.join('、')}`] : []), ...limits]
  // ui-text-keep：「能用 / 部分能用 / 不能用」是用户 12-09 定的三档（偏好「Chrome插件标能不能用」）
  const head = tone === 'ok' ? '能用' : tone === 'partial' ? '部分能用' : '不能用'
  return { text: parts.length ? `${head}：${parts.join('；')}` : head, tone }
}

/** 插件运行中要可选权限（chrome.permissions.request）时，问用户的框和插件面板里一项权限的说法（照 Chrome 的权限提示） */
const PERMISSION_WARNINGS: Record<string, string> = {
  bookmarks: '读取和更改你的书签',
  history: '读取和更改你的浏览记录',
  tabs: '读取你的浏览记录',
  webNavigation: '读取你的浏览记录',
  topSites: '读取你常去的网站',
  sessions: '读取你最近关闭的标签页',
  downloads: '管理你的下载内容',
  clipboardRead: '读取你复制和粘贴的数据',
  clipboardWrite: '更改你复制和粘贴的数据',
  notifications: '显示通知',
  geolocation: '读取你的位置',
  nativeMessaging: '和电脑上的程序通话',
  privacy: '更改隐私设置',
  webRequest: '查看网页的网络请求',
  debugger: '读取和更改你在所有网站上的数据',
  management: '管理你的插件',
}

export function permissionWarning(p: string): string {
  if (p === '<all_urls>' || /^(\*|https?):\/\/\*\/\*$/.test(p)) return '读取和更改你在所有网站上的数据'
  const host = /^[^:]+:\/\/([^/]+)\//.exec(p)?.[1]
  if (host) return host.startsWith('*.') ? `读取和更改你在 ${host.slice(2)} 及其子网域上的数据` : `读取和更改你在 ${host} 上的数据`
  return PERMISSION_WARNINGS[p] ?? (API_LABELS[p] ? `使用${API_LABELS[p]}` : `使用 chrome.${p}`)
}
