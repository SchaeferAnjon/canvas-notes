/**
 * 网页里的译文小卡（task-7g4l8，偏好「划词翻译别进AI对话」）：网页小条的「翻译」「只看译文」、按住 ⌘ 框一块的「翻译」、
 * 网页右键「翻译」都弹它。卡本身是 shared/tr-card.ts 那一套（界面里 PDF、文档那张也是它），这里只管：
 * 挂在网页里（shadow root，网页的样式碰不到），放在选区正下方（下面放不下放上面），跟着网页滚动；
 * 颜色、卡上的字由界面发来（cn:tr-look：当前主题的那几个变量、照界面语言翻好的字）；
 * 翻译走双语翻译同一个引擎设置、同一份缓存（插件的 selection），不进右栏 AI 对话；拷贝交给界面写进剪贴板（cn:tr-copy）；
 * 点卡以外的地方、Esc、焦点离开网页（点了软件别处）收起。
 */
import { codiconSvg } from '@cn/design/codicon-svg'
import { ipcRenderer } from 'electron'
import { detectLang, effectiveTarget } from '@cn/plugin-api/translate'
import { type Box, placeTrCard, sanitizeTrTheme, TR_CARD_CSS, TR_CARD_VARS, TR_CARD_ZH, TrCard, type TrCardIcons, type TrCardTheme, type TrCardWords, trCardWidth } from '../shared/tr-card'
import { aiLogoHtml, onAiLogo } from './ai-logo'
import { pageServices } from './plugins/page-services'

export const TR_CARD_HOST = 'cn-tr-card'

let theme: TrCardTheme | null = null
let words: TrCardWords = TR_CARD_ZH

const icons = (): TrCardIcons => ({
  tr: aiLogoHtml('translate') ?? codiconSvg('whole-word'),
  ai: aiLogoHtml('chat') ?? codiconSvg('comment-discussion'),
  copy: codiconSvg('copy'),
  check: codiconSvg('check'),
  close: codiconSvg('close'),
  error: codiconSvg('error'),
  loading: codiconSvg('loading'),
  retry: codiconSvg('refresh'),
})

function okWords(x: unknown): TrCardWords | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const out = { ...TR_CARD_ZH }
  for (const k of Object.keys(TR_CARD_ZH) as (keyof TrCardWords)[]) if (typeof o[k] === 'string' && (o[k] as string).length <= 80) out[k] = o[k] as string
  return out
}

let cur: { host: HTMLDivElement; card: TrCard; close(): void } | null = null

function paint(host: HTMLElement) {
  for (const k of TR_CARD_VARS) {
    const v = theme?.vars[k]
    if (v) host.style.setProperty(`--${k}`, v)
    else host.style.removeProperty(`--${k}`)
  }
  host.style.colorScheme = theme?.tone ?? 'light'
}

// 右键「翻译」（界面的菜单，cn:tr-sel）：翻现在选着的这段，卡出在它下面；问 AI 交回界面（同网页小条上点了问 AI）
let ctxAsk: ((text: string, tr: string | null) => void) | null = null
export const setCtxTrAsk = (f: (text: string, tr: string | null) => void) => void (ctxAsk = f)
ipcRenderer.on('cn:tr-sel', () => {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return
  const text = sel.toString().trim()
  if (!text) return
  const r = sel.getRangeAt(0).getBoundingClientRect()
  openPageTrCard({ text, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, ask: (tr) => ctxAsk?.(text, tr) })
})

ipcRenderer.on('cn:tr-look', (_e, x: { theme?: unknown; words?: unknown }) => {
  theme = sanitizeTrTheme(x?.theme) ?? theme
  words = okWords(x?.words) ?? words
  if (cur) {
    paint(cur.host)
    cur.card.setLook(words, icons())
  }
})
onAiLogo(() => cur?.card.setLook(words, icons()))

/** 这个节点在译文小卡里（选了卡里的字，小条别当成选了网页的一段） */
export const inTrCard = (n: Node | null) => !!n && !!cur && (cur.host === n || cur.host.contains(n))

export const closePageTrCard = () => cur?.close()
/** 译文小卡开着（小条这时不再出来：点卡以外的地方先收卡，再选才出小条） */
export const pageTrCardOpen = () => !!cur

export interface PageTrOpen {
  text: string
  /** 选区（框的那块）在窗口里的位置 */
  rect: Box
  /** 不翻，直接说为什么 */
  error?: string
  ask(tr: string | null): void
  /** 卡收起了；asked：是点了「问 AI」收的 */
  onClose?(asked: boolean): void
}

/** 弹一张（同时只开一张） */
export function openPageTrCard(o: PageTrOpen) {
  cur?.close()
  const host = document.createElement('div')
  host.id = TR_CARD_HOST
  // 网页的样式碰不到卡：宿主先 all: initial（自定义变量不受影响），卡里的在 shadow root 里
  host.style.cssText = 'all:initial;position:absolute;left:0;top:0;z-index:2147483647'
  paint(host)
  const root = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = TR_CARD_CSS
  root.appendChild(style)
  let seq = 0
  let closed = false
  const card = new TrCard(document, {
    words,
    icons: icons(),
    onCopy: async (text) => ipcRenderer.sendToHost('cn:tr-copy', text),
    onAsk: (tr) => {
      close(true)
      o.ask(tr)
    },
    onRetry: () => void run(),
    onClose: () => close(),
  })
  root.appendChild(card.el)
  document.documentElement.appendChild(host)

  const place = () => {
    const bounds: Box = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
    card.el.style.width = `${trCardWidth(bounds)}px`
    const at = placeTrCard(o.rect, { w: card.el.offsetWidth, h: card.el.offsetHeight }, bounds)
    host.style.transform = `translate(${Math.round(at.left + scrollX)}px, ${Math.round(at.top + scrollY)}px)`
    host.dataset.side = at.above ? 'above' : 'below'
  }

  async function run() {
    const mine = ++seq
    if (o.error) {
      card.set({ kind: 'err', error: o.error, retry: false })
      return place()
    }
    card.set({ kind: 'wait' })
    place()
    try {
      // 翻译插件在这个网页里登记的服务（没有翻译插件：卡上说一句「翻译已停用」）
      const tr = pageServices.get('translate')
      if (!tr) throw new Error('翻译已停用')
      const to = effectiveTarget(tr.settings().target, detectLang(o.text, document.documentElement.lang || ''))
      const out = await tr.selection(o.text, to)
      if (mine !== seq || closed) return
      card.set({ kind: 'ok', text: out })
    } catch (e) {
      if (mine !== seq || closed) return
      card.set({ kind: 'err', error: String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), retry: true })
    }
    // 卡长高了：选区下面放不下时翻到上面（放好的位置是选区刚选好时的，网页滚了也不动，跟着网页走）
    place()
  }

  const down = (e: Event) => {
    if (!e.composedPath().includes(host)) close()
  }
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.isComposing) return
    e.preventDefault()
    e.stopImmediatePropagation()
    close()
  }
  // 点了软件别处（焦点离开这个网页）：收起
  const blur = () => close()
  window.addEventListener('pointerdown', down, true)
  window.addEventListener('keydown', key, true)
  window.addEventListener('blur', blur)

  function close(asked = false) {
    if (closed) return
    closed = true
    seq++
    window.removeEventListener('pointerdown', down, true)
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('blur', blur)
    host.remove()
    if (cur?.host === host) cur = null
    o.onClose?.(asked)
  }
  cur = { host, card, close }
  void run()
}
