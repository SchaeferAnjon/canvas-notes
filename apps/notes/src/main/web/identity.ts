/**
 * 内置浏览器报给网站的身份：UA 字符串、Sec-CH-UA 这组请求头、网页里的 navigator.userAgentData，三处说的要是同一个浏览器。
 *
 * 一般网站：说自己是 Chromium（Electron 本来就是 Chromium），UA 照 Chromium 现在的写法只带大版本（Chrome/156.0.0.0），
 * 不带 Electron 和软件名：带了 WhatsApp 网页版说「请更新 Chrome」、Notion 当成它自己的桌面版直接跳登录页（2026-11-28 实测）。
 * Electron 不发 Sec-CH-UA 请求头（网页里 navigator.userAgentData 却有），这里照 Chromium 补上默认那三个，和网页里读到的一样。
 *
 * Google 登录页（accounts.google.com）：如实说是画布笔记、Electron，原样用 Electron 自己的 UA。
 * Google 的规矩是登录页上浏览器要在 UA 里说清自己是谁，不能用别的浏览器的 UA
 * （developers.googleblog.com/2020/08/guidance-for-our-effort-to-block-less-secure-browser-and-apps.html）；
 * 装成 Chrome 时它的检查发现不是，输完邮箱就拒「此浏览器或应用可能不安全」，如实说就走它给内嵌浏览器的登录页（task-u2kbg）。
 * 网页自己（webContents）在开始去登录页时换成这个 UA，网页里读到的 navigator.userAgent 和请求头一致；离开登录页换回来。
 */
import type { Session, WebContents } from 'electron'
import { webRequestChain } from './web-request-chain'

/** 登录页上如实报身份的网站 */
const SIGNIN_HOSTS = new Set(['accounts.google.com'])

export function isSigninUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && SIGNIN_HOSTS.has(u.hostname)
  } catch {
    return false
  }
}

export interface Identity {
  /** 一般网站看到的 UA */
  site: string
  /** Google 登录页看到的 UA */
  signin: string
  /** 每个安全网址的请求都带的 Sec-CH-UA 三个头 */
  hints: Record<string, string>
}

/**
 * Chromium 给 navigator.userAgentData.brands 和 Sec-CH-UA 排的品牌表（没有自家品牌时：一个凑数的品牌 + Chromium，顺序和凑数的字按大版本号定）。
 * 照 Chromium components/embedder_support/user_agent_utils.cc 的 GenerateBrandVersionList；升 Electron 后 e2e（ua-consistent）拿网页里读到的比
 */
export function chromiumBrands(major: number): { brand: string; version: string }[] {
  const chars = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_']
  const versions = ['8', '99', '24']
  const grease = { brand: `Not${chars[major % chars.length]}A${chars[(major + 1) % chars.length]}Brand`, version: versions[major % versions.length]! }
  const chromium = { brand: 'Chromium', version: String(major) }
  return major % 2 === 0 ? [grease, chromium] : [chromium, grease]
}

/**
 * fallback：Electron 自己的 UA（app.userAgentFallback，打包后带软件名：… CanvasNotes/0.5.16 Chrome/156.0.8078.100 Electron/45.3.2 …）。
 * Google 登录页原样用它：共享 worker、service worker 里网页读到的 UA 也是它（这两种 worker 不跟网页的 UA 走，Electron 45 实测），
 * 登录页和它的 worker 说的才是同一个；自己拼一个带软件名的（顺序、版本和它不一样），Google 每次都先要输验证码（2026-11-28 实测）
 */
export function identityOf(fallback: string, v: { chrome: string }, platform: NodeJS.Platform = process.platform): Identity {
  const major = Number(v.chrome.split('.')[0])
  const os = /^Mozilla\/5\.0 \(([^)]+)\)/.exec(fallback)?.[1]
  if (!os) throw new Error(`Electron 的 UA 认不出：${fallback}`)
  const head = `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko)`
  const site = `${head} Chrome/${major}.0.0.0 Safari/537.36`
  if (!/ Electron\//.test(fallback)) throw new Error(`Electron 的 UA 里没有 Electron：${fallback}`)
  const signin = fallback
  const platformName = platform === 'darwin' ? 'macOS' : platform === 'win32' ? 'Windows' : 'Linux'
  return {
    site,
    signin,
    hints: {
      'sec-ch-ua': chromiumBrands(major)
        .map((b) => `"${b.brand}";v="${b.version}"`)
        .join(', '),
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': `"${platformName}"`,
    },
  }
}

/** 内置浏览器分区用的这一套（applyWebIdentity 定下） */
let current: Identity | null = null

/** Chromium 只给安全的网址发 Sec-CH-UA：https、本机 */
function secure(url: string): boolean {
  if (url.startsWith('https:') || url.startsWith('wss:')) return true
  try {
    const h = new URL(url).hostname
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]'
  } catch {
    return false
  }
}

/** 这一页该用的 UA：Google 登录页如实说，别的是一般的 */
const uaFor = (id: Identity, url: string) => (isSigninUrl(url) ? id.signin : id.site)

/**
 * 内置浏览器的分区上：一般 UA；每个安全网址的请求补 Sec-CH-UA；整页导航的请求按要去的网址定 UA
 * （网页在开始导航时才换 UA，见 followIdentity，那时这一次请求的 UA 已经定了，这里跟着改；网页里的子请求跟着网页走，不改）。
 * 挂在内置浏览器分区的请求处理链上（web/web-request-chain.ts，一个分区每种事件只能挂一个处理）
 */
export function applyWebIdentity(ses: Session, id: Identity) {
  current = id
  ses.setUserAgent(id.site)
  webRequestChain(ses).onBeforeSendHeaders((d, cb) => {
    const has = (k: string) => Object.keys(d.requestHeaders).some((x) => x.toLowerCase() === k)
    // 头的先后照 Chromium：Sec-CH-UA 三个在最前面；UA 原地换值，不挪位置（网站会看头的顺序）
    const hints = secure(d.url) ? Object.entries(id.hints).filter(([k]) => !has(k)) : []
    const h: Record<string, string> = Object.fromEntries(hints)
    for (const [k, v] of Object.entries(d.requestHeaders)) h[k] = d.resourceType === 'mainFrame' && k.toLowerCase() === 'user-agent' ? uaFor(id, d.url) : v
    cb({ requestHeaders: h })
  })
}

/**
 * 一个网页：去 Google 登录页时整页换成如实的 UA，离开换回一般的，网页里的 navigator.userAgent 和请求头一样。
 * - 开始导航时换（请求还没发，Chromium 这一次就用新的）；
 * - 跳转（302 这类）到另一种网站：请求已经发出去，这时再换 UA，Chromium 会把这次导航停掉（Electron 45 实测，did-redirect-navigation
 *   里换还会让主进程崩），所以停下这次跳转、换好 UA 从跳转的目标重新开（跳转本来就是去目标网址的 GET）
 */
export function followIdentity(wc: WebContents) {
  const id = current
  if (!id) return
  wc.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument) return
    const want = uaFor(id, d.url)
    if (wc.getUserAgent() !== want) wc.setUserAgent(want)
  })
  wc.on('will-redirect', (d) => {
    if (!d.isMainFrame) return
    const want = uaFor(id, d.url)
    if (wc.getUserAgent() === want) return
    d.preventDefault()
    wc.setUserAgent(want)
    void wc.loadURL(d.url).catch(() => undefined) // 打不开照常由网页自己显示，这里不用管
  })
}
