import type { ExtensionInfo } from './web-api'

/** 插件记录的来源（ExtensionInfo.from）：从商店装的（商店页点安装、第一次启动自动安装）写这个，从 Chrome 导入的写那个 Chrome 用户名 */
export const FROM_STORE = 'Chrome 应用商店'

/** 从用户的 Chrome 导入的（不是从商店装的） */
/** 开发者模式「加载已解压的插件」装的（照 Chrome 的叫法写来源） */
export const FROM_FOLDER = '本机文件夹'
export const importedFromChrome = (x: Pick<ExtensionInfo, 'from'>): boolean => !!x.from && x.from !== FROM_STORE && x.from !== FROM_FOLDER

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

/**
 * 一项权限的说法，照 Chrome 的权限提示（Chromium chrome/app/generated_resources.grd 的 IDS_EXTENSION_PROMPT_WARNING_*，
 * 中文照 Chrome 简体中文界面，「您」写成「你」同软件别处）。用在：插件运行中要可选权限时问用户的框、插件面板里一项权限、
 * 自动更新时新版本多要的权限（main/web/ext-update.ts）。表里有的才算「有提示」的权限（permissionIncrease 只数这些）
 */
const PERMISSION_WARNINGS: Record<string, { zh: string; en: string }> = {
  bookmarks: { zh: '读取和更改你的书签', en: 'Read and change your bookmarks' },
  history: { zh: '读取和更改你的浏览记录', en: 'Read and change your browsing history' },
  tabs: { zh: '读取你的浏览记录', en: 'Read your browsing history' },
  webNavigation: { zh: '读取你的浏览记录', en: 'Read your browsing history' },
  declarativeNetRequestFeedback: { zh: '读取你的浏览记录', en: 'Read your browsing history' },
  topSites: { zh: '读取你常去的网站', en: 'Read a list of your most frequently visited websites' },
  sessions: { zh: '读取你最近关闭的标签页', en: 'Read your recently closed tabs' },
  downloads: { zh: '管理你的下载内容', en: 'Manage your downloads' },
  clipboardRead: { zh: '读取你复制和粘贴的数据', en: 'Read data you copy and paste' },
  clipboardWrite: { zh: '更改你复制和粘贴的数据', en: 'Modify data you copy and paste' },
  notifications: { zh: '显示通知', en: 'Display notifications' },
  geolocation: { zh: '读取你的位置', en: 'Detect your physical location' },
  nativeMessaging: { zh: '和电脑上的程序通话', en: 'Communicate with cooperating native applications' },
  privacy: { zh: '更改隐私设置', en: 'Change your privacy-related settings' },
  // Chrome 不为 webRequest 单独提示；这里以前就提示，自动更新也照它算（多要了算权限变多，宁可多问一次）
  webRequest: { zh: '查看网页的网络请求', en: 'Read the network requests of web pages' },
  debugger: { zh: '读取和更改你在所有网站上的数据', en: 'Read and change all your data on all websites' },
  proxy: { zh: '读取和更改你在所有网站上的数据', en: 'Read and change all your data on all websites' },
  management: { zh: '管理你的插件', en: 'Manage your apps, extensions, and themes' },
  declarativeNetRequest: { zh: '屏蔽任何网页上的内容', en: 'Block content on any page' },
  desktopCapture: { zh: '捕获屏幕内容', en: 'Capture content of your screen' },
  favicon: { zh: '读取你访问的网站的图标', en: 'Read the icons of the websites you visit' },
  tabGroups: { zh: '查看和管理你的标签页分组', en: 'View and manage your tab groups' },
}

type WarnLang = 'zh' | 'en'

export const permissionWarning = (p: string): string => permissionWarningIn(p, 'zh')

/** 同 permissionWarning，按界面语言 */
export function permissionWarningIn(p: string, lang: WarnLang): string {
  if (p === '<all_urls>' || /^(\*|https?):\/\/\*\/\*$/.test(p)) return lang === 'en' ? 'Read and change all your data on all websites' : '读取和更改你在所有网站上的数据'
  const host = /^[^:]+:\/\/([^/]+)\//.exec(p)?.[1]
  if (host) {
    if (lang === 'en') return host.startsWith('*.') ? `Read and change your data on all ${host.slice(2)} sites` : `Read and change your data on ${host}`
    return host.startsWith('*.') ? `读取和更改你在 ${host.slice(2)} 及其子网域上的数据` : `读取和更改你在 ${host} 上的数据`
  }
  const w = PERMISSION_WARNINGS[p]
  if (w) return w[lang]
  if (lang === 'en') return `Use chrome.${p}`
  return API_LABELS[p] ? `使用${API_LABELS[p]}` : `使用 chrome.${p}`
}

/** 权限部分用到的 manifest 字段 */
export interface PermissionManifest {
  manifest_version?: number
  permissions?: unknown[]
  host_permissions?: unknown[]
  content_scripts?: { matches?: unknown[] }[]
}

const isPattern = (p: string) => p === '<all_urls>' || /^[a-z*-]+:\/\//i.test(p)

/** 网址规则的主机名（Chromium permission_message_util::GetDistinctHosts：不管协议、端口、路径）；'*' 是所有网站，'' 是没有主机（file://） */
function hostOf(p: string): string {
  if (p === '<all_urls>') return '*'
  const m = /^[^:]+:\/\/([^/]*)/.exec(p)
  return (m?.[1] ?? '').replace(/:\d+$/, '').toLowerCase()
}

/** 所有网站：<all_urls>、主机是 *，或 *.com 这种整个顶级域（Chromium PermissionSet::ShouldWarnAllHosts） */
const allHosts = (h: string) => h === '*' || (h.startsWith('*.') && !h.slice(2).includes('.'))

/** 插件能读改的网站（Chromium PermissionSet::effective_hosts = 明写的主机权限 + 内容脚本注入的网站；可选权限不算） */
function hostsOf(m: PermissionManifest): string[] {
  const str = (xs: unknown[] | undefined) => (xs ?? []).filter((x): x is string => typeof x === 'string')
  const pats = [...str(m.host_permissions), ...str(m.permissions).filter(isPattern), ...(m.content_scripts ?? []).flatMap((c) => str(c.matches))]
  return [...new Set(pats.map(hostOf).filter(Boolean))]
}

/** 有提示的接口权限（可选的不算） */
function apisOf(m: PermissionManifest): string[] {
  return (m.permissions ?? []).filter((x): x is string => typeof x === 'string' && !isPattern(x) && !!PERMISSION_WARNINGS[x])
}

/**
 * 新版本比旧版本多要了哪些权限（自动更新时用：多了就先不换，等用户在插件面板里接受）。照 Chromium
 * ChromePermissionMessageProvider::IsPrivilegeIncrease（chrome/common/extensions/permissions/chrome_permission_message_provider.cc）：
 * - 接口权限：新版有、旧版没有，而且会出一句旧版没有的提示（PERMISSION_WARNINGS；没有提示的 storage、alarms 这些不算，
 *   tabs 换成同一句提示的 webNavigation 也不算）。可选权限（optional_permissions、optional_host_permissions）不算。
 * - 网站（IsHostPrivilegeIncrease）：旧版已经能读改所有网站，就不算多；新版能读改所有网站、旧版不能，算多；
 *   否则新版的每个主机都要被旧版的盖住（一样，或旧版有 *.example.com 盖住 example.com、www.example.com、*.www.example.com），
 *   盖不住的就是多出来的。主机来自 host_permissions、MV2 写在 permissions 里的网址规则、content_scripts 的 matches。
 * 回多出来的那些（接口权限名、网址规则），没有就是空数组
 */
export function permissionIncrease(old: PermissionManifest, next: PermissionManifest): string[] {
  const out: string[] = []
  const oldTexts = new Set(apisOf(old).map((p) => PERMISSION_WARNINGS[p]!.zh))
  for (const p of apisOf(next)) {
    const t = PERMISSION_WARNINGS[p]!.zh
    if (!oldTexts.has(t)) out.push(p)
    oldTexts.add(t)
  }
  const oldHosts = hostsOf(old)
  if (oldHosts.some(allHosts)) return out
  const newHosts = hostsOf(next)
  if (newHosts.some(allHosts)) return [...out, '<all_urls>']
  const covered = (h: string) =>
    oldHosts.some((o) => {
      if (o === h) return true
      if (!o.startsWith('*.')) return false
      const base = o.slice(2)
      const bare = h.startsWith('*.') ? h.slice(2) : h
      return bare === base || bare.endsWith(`.${base}`)
    })
  for (const h of newHosts) if (!covered(h)) out.push(`*://${h}/*`)
  return out
}

/**
 * 装插件时那一张「能动网页」那一组（照 Chrome 装插件时的提示：Chromium PermissionMessageProvider）：
 * 能读改所有网站是一行（all，标红）；不然每个网站一行（最多列 3 个，多的并成「等 N 个网站」）；再加有提示的接口权限各一行。
 * 什么都不要是空的（画成「不动网页」）
 */
export function installWebLines(m: PermissionManifest, lang: WarnLang = 'zh'): { text: string; all: boolean }[] {
  const hosts = hostsOf(m)
  const out: { text: string; all: boolean }[] = []
  if (hosts.some(allHosts)) out.push({ text: permissionWarningIn('<all_urls>', lang), all: true })
  else if (hosts.length > 3) {
    for (const h of hosts.slice(0, 2)) out.push({ text: permissionWarningIn(`*://${h}/`, lang), all: false })
    out.push({ text: lang === 'en' ? `Read and change your data on ${hosts.length - 2} more sites` : `读取和更改你在另外 ${hosts.length - 2} 个网站上的数据`, all: false })
  } else for (const h of hosts) out.push({ text: permissionWarningIn(`*://${h}/`, lang), all: false })
  for (const p of new Set(apisOf(m).map((x) => permissionWarningIn(x, lang)))) if (!out.some((o) => o.text === p)) out.push({ text: p, all: false })
  return out
}
