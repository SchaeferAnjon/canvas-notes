/**
 * 库里 HTML 怎么放进软件（中间栏 HtmlTab、悬停预览 peek.tsx、笔记里嵌的可视化 viz-embed.ts 共用这一份）：
 * 地址 cn-file://<vault|dream|rev/提交号>/<路径>，没有来源的沙箱（只许脚本），主进程给它 HTML_CSP（不联网、碰不到别的文件）。
 * 「到那一段」（task-rl73y）：地址带 ?nav，主进程在页面末尾加一小段脚本（main/html-nav.ts），这里 postMessage 进去让它找、滚、闪。
 */
import { parseFragment } from '../../shared/web-link'

/** 只许跑它自己的脚本：没有 allow-same-origin，外面的页面、软件的接口都碰不到 */
export const HTML_SANDBOX = 'allow-scripts'

/** 库里文件的地址（图片、视频、HTML 都是这个）；host：dream 梦游分支上的、rev/<提交号> 那次提交里的 */
export const vaultUrl = (path: string, host = 'vault') => `cn-file://${host}/` + path.split('/').map(encodeURIComponent).join('/')

/** 地址带上 ?nav：页面里能找、滚、闪那一段 */
export const navUrl = (src: string) => src + (src.includes('?') ? '&' : '?') + 'nav'

/** 要找的那一段：id 是链接 # 后面那截；texts 按顺序找（# 后面那截、链接文字） */
export type HtmlSpot = { id?: string; texts: string[] }

/**
 * 链接指的是 HTML 里的哪一段：# 后面那截当 id 也当字找（AI 常写成网页那种「#:~:text=那句话」，取出那句话找），再按链接文字找；
 * 链接文字就是文件名（没写别的）不找
 */
export function htmlSpot(path: string, hash: string | undefined, label: string): HtmlSpot | null {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const plain = label.trim()
  const quote = hash?.startsWith(':~:') ? parseFragment('https://x/#' + hash)?.text : undefined
  const texts = [quote ?? hash, plain && plain !== name && plain !== name.replace(/\.[^.]+$/, '') ? plain : undefined].filter((s): s is string => !!s)
  if (!texts.length) return null
  return { ...(hash && !quote ? { id: hash } : {}), texts }
}

/**
 * place：third 那一段的顶停在可视区上方三分之一（中间栏），top 停在顶上（浮窗），none 不滚；flash：blink 闪一下，hold 一直亮着；
 * ifShown：那一段不在可视区里就什么都不做（悬停时看得见才闪）
 */
export type NavHow = { place: 'third' | 'top' | 'none'; flash: 'blink' | 'hold'; ifShown?: boolean }

/** 软件的强调色（沙箱里读不到软件的变量，算成颜色带进去）：竖线 --acc，淡底 --acc-soft（同悬停预览里亮着的那几行） */
function colors() {
  const probe = document.createElement('i')
  probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--acc);background-color:var(--acc-soft)'
  document.body.appendChild(probe)
  const cs = getComputedStyle(probe)
  const out = { acc: cs.color, tint: cs.backgroundColor }
  probe.remove()
  return out
}

/** 让 iframe 里那一页到 spot 那一段（页面要已经载好；没有 nav 脚本的页面收不到，什么也不发生） */
export function htmlNav(frame: HTMLIFrameElement, spot: HtmlSpot, how: NavHow) {
  frame.contentWindow?.postMessage({ cnNav: { ...spot, ...how, ...colors() } }, '*')
}

let asks = 0
/** 同 htmlNav，等页面回话：shown 闪了，hidden 那一段不在可视区里（ifShown 时没闪），miss 没找到（页面没有 nav 脚本、2 秒没回话也算） */
export function htmlNavAsk(frame: HTMLIFrameElement, spot: HtmlSpot, how: NavHow): Promise<'shown' | 'hidden' | 'miss'> {
  const id0 = ++asks
  return new Promise((done) => {
    const end = (r: 'shown' | 'hidden' | 'miss') => {
      clearTimeout(timer)
      window.removeEventListener('message', on)
      done(r)
    }
    const on = (e: MessageEvent) => {
      const d = e.data as { cnNavReply?: unknown; r?: unknown } | null
      if (e.source === frame.contentWindow && d?.cnNavReply === id0 && (d.r === 'shown' || d.r === 'hidden' || d.r === 'miss')) end(d.r)
    }
    const timer = setTimeout(() => end('miss'), 2000)
    window.addEventListener('message', on)
    frame.contentWindow?.postMessage({ cnNav: { ...spot, ...how, ...colors(), id0 } }, '*')
  })
}
