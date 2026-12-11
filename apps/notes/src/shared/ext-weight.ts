/**
 * 一个 Chrome 插件大概占多少资源（低 / 中 / 高），不用运行，只看 manifest 和插件文件（task-hvl0d，用户：「一导入之后就变得非常卡」）。
 * 「从 Chrome 导入」的清单、插件面板、新版第一次打开的提示都用这一份。量出来的真实占用是插件面板那一列（main/web/ext-usage.ts），这里只是导入前的估计。
 *
 * 几样各记几分，合起来 ≥ 4 算高、2–3 算中、0–1 算低。2026-12-11 照甲线把用户那 20 个真包逐个量的结果（拦截规则建索引以后）调过一次，
 * 对照表在交付页「插件导入先勾选」；量下来贵的是后台常驻的内存和一直醒着的后台，往网页里注入脚本本身不贵：
 * - 后台：MV2 常驻后台页（没写 persistent: false）+3；后台脚本（service worker 连它静态 import 的、MV2 的 scripts）0.8 MB 以上 +1、
 *   1.5 MB 以上 +2（后台醒着时整个读进内存，量下来后台的内存跟它走：ChatGPT 0.85 MB → 181 MB，AdBlock 3.5 MB → 490 MB）；
 *   同时要了 offscreen 和 alarms（隐藏页面加定时器，后台不会闲下来停掉：ChatGPT、Claude、RSSHub Radar、篡改猴）+1。
 *   只要 offscreen 不算（Global Speed、云端硬盘应用启动器只在用到时开，量下来不占）。
 * - webRequest 加上所有网站的权限：每个网络请求都叫醒后台 +2（沉浸式翻译、AdBlock、Adobe、Zotero 都要了，整个软件多占 400 MB 以上）。
 * - 内容脚本注入所有网站（<all_urls>、*://*\/*、http(s)://*\/*）+1：all_frames、document_start 量下来不多占（Global Speed、Eagle、iCloud 密码都低），不另记分；
 *   每个网页注入的脚本和样式合起来超过 1 MB 再 +1。
 * - 拦截规则（declarativeNetRequest 开着的规则集加上动态规则）1 万条以上 +1：建了索引以后不拖慢网页，但规则常驻内存；MV2 的 webRequestBlocking（每个请求都等它回话）+2。
 * - 体积：插件文件合起来超过 100 MB +1（大多是词典、规则表，加载时要读进内存）。
 */
import { verdictOfRow } from './extension-apis'
import type { ChromeExtensionCandidate } from './web-api'

export type ExtWeight = 'low' | 'mid' | 'high'

/** manifest 里这里要看的几样（chrome-data.ts 的 Manifest 能直接传进来） */
export interface WeightManifest {
  manifest_version?: number
  permissions?: unknown[]
  host_permissions?: unknown[]
  background?: unknown
  content_scripts?: unknown
  [k: string]: unknown
}

/** 要读插件文件才知道的（main/web/ext-weight-files.ts 量）：没给的当 0 */
export interface WeightExtra {
  /** 开着的拦截规则条数（静态规则集里 enabled 的，加上动态规则） */
  dnrRules?: number
  /** 插件文件合起来多少字节 */
  bytes?: number
  /** 注入所有网站的内容脚本（js、css）合起来多少字节 */
  scriptBytes?: number
  /** 后台脚本多少字节（service worker 连它静态 import、importScripts 的文件，MV2 后台的 scripts） */
  bgBytes?: number
}

const ALL_SITES = /^(<all_urls>|(\*|https?|file):\/\/\*\/\*)$/

/** 这个网址规则是不是所有网站 */
export const isAllSites = (p: unknown): boolean => typeof p === 'string' && ALL_SITES.test(p)

interface ContentScript {
  matches?: unknown[]
  all_frames?: boolean
  run_at?: string
  js?: unknown[]
  css?: unknown[]
}

/** 注入所有网站的那几组内容脚本 */
export function allSiteScripts(m: WeightManifest): ContentScript[] {
  const cs = Array.isArray(m.content_scripts) ? (m.content_scripts as ContentScript[]) : []
  return cs.filter((c) => (c.matches ?? []).some(isAllSites) && ((c.js?.length ?? 0) > 0 || (c.css?.length ?? 0) > 0))
}

const strings = (a: unknown): string[] => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [])

const mb = (b: number) => (b >= 10 * 1024 * 1024 ? Math.round(b / 1024 / 1024) : Math.round((b / 1024 / 1024) * 10) / 10)
const rules = (n: number) => (n >= 10000 ? `${Math.round(n / 1000) / 10} 万` : String(n))

export function weightOf(m: WeightManifest, extra: WeightExtra = {}): { weight: ExtWeight; why: string[] } {
  const perms = strings(m.permissions)
  const hosts = [...strings(m.host_permissions), ...perms.filter((p) => p.includes('://') || p === '<all_urls>')]
  const broad = hosts.some(isAllSites)
  const why: string[] = []
  let score = 0
  const add = (n: number, text: string) => {
    score += n
    why.push(text)
  }

  // 后台
  const bg = (m.background ?? {}) as { page?: unknown; scripts?: unknown; persistent?: unknown; service_worker?: unknown }
  if ((m.manifest_version ?? 2) < 3 && (bg.page || bg.scripts) && bg.persistent !== false) add(3, '后台一直运行')
  const bgb = extra.bgBytes ?? 0
  if (bgb >= 1.5 * 1024 * 1024) add(2, `后台脚本 ${mb(bgb)} MB，常驻内存多`)
  else if (bgb >= 0.8 * 1024 * 1024) add(1, `后台脚本 ${mb(bgb)} MB，常驻内存多`)
  if (perms.includes('offscreen') && perms.includes('alarms')) add(1, '定时唤醒，后台一直运行')
  if (perms.includes('webRequest') && broad) add(2, '每个网络请求都唤醒后台')

  // 内容脚本
  const all = allSiteScripts(m)
  if (all.length) {
    add(1, '每个网页都注入脚本')
    const sb = extra.scriptBytes ?? 0
    if (sb > 1024 * 1024) add(1, `每个网页注入 ${mb(sb)} MB 脚本`)
  }

  // 拦截
  const n = extra.dnrRules ?? 0
  if (n >= 10000) add(1, `拦截规则 ${rules(n)}条，常驻内存`)
  if ((m.manifest_version ?? 2) < 3 && perms.includes('webRequestBlocking')) add(2, '拦截每个网络请求')

  // 体积
  const bytes = extra.bytes ?? 0
  if (bytes > 100 * 1024 * 1024) add(1, `体积 ${mb(bytes)} MB`)

  return { weight: score >= 4 ? 'high' : score >= 2 ? 'mid' : 'low', why }
}

/** 「从 Chrome 导入」清单默认勾不勾：导入过的照它现在开没开（再导入不把关掉的又打开）；没导入过的只勾能用、资源占用低、Chrome 里开着的 */
export const pickedByDefault = (c: ChromeExtensionCandidate): boolean =>
  c.imported ? c.imported.enabled : !c.disabledInChrome && c.weight === 'low' && verdictOfRow(c).tone === 'ok'
