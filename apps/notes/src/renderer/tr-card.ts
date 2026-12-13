/**
 * 界面里的译文小卡（task-7g4l8，偏好「划词翻译别进AI对话」）：PDF、HTML 的选中小条「翻译」、PDF 右键「翻译」、文档右键「翻译这段」。
 * 卡本身（样子、按钮、放法）是 shared/tr-card.ts 那一套，网页里的那张也是它（preload/tr-card.ts）。
 * 翻译走双语翻译同一个引擎设置、同一份缓存（插件的 selection，设置 › AI › 翻译），不经右栏 AI 对话，不进对话的上下文，不记笔记。
 * 选区滚动时卡跟着走（anchor 每次重量），选区滚出这一栏先藏着；点别处、Esc、窗口失焦、点进网页收起。
 */
import { codiconSvg } from '@cn/design/codicon-svg'
import { dismissable } from '@cn/design/dismiss'
import { logoHtml } from '../shared/engine-logo-html'
import { onUiLang, t } from '../shared/i18n'
import { detectLang, effectiveTarget } from '@cn/plugin-api/translate'
import { type Box, outOf, placeTrCard, TR_CARD_CSS, TR_CARD_VARS, TrCard, type TrCardIcons, type TrCardTheme, type TrCardWords, trCardWidth } from '../shared/tr-card'
import { aiLogoNow } from './engine-logo'
import { translateApp } from './plugins/services'

export interface TrOpen {
  /** 要翻的那段（空的时 error 必须给） */
  text: string
  /** 选区（或框的那块）现在在窗口里的位置；量不到（选区没了）是 null */
  anchor(): Box | null
  /** 卡收在哪一块里（这一栏看得见的那块）；不给是整个窗口 */
  bounds?(): Box
  /** 结果怎么来（插件在编辑器一段下面弹卡时给）；不给是用翻译服务翻 text */
  load?(): Promise<string>
  /** 不翻，直接说为什么（框的是图、取不到字） */
  error?: string
  /** 问 AI：原文和译文带进右栏对话问一轮（tr 没翻成是 null） */
  ask(tr: string | null): void
  /** 卡收起了（点了 ×、点了别处、问了 AI） */
  /** 卡收起了；asked：是点了「问 AI」收的 */
  onClose?(asked: boolean): void
}

export const trWords = (): TrCardWords => ({
  title: t('译文'),
  copy: t('拷贝'),
  copied: t('已拷贝'),
  close: t('关闭'),
  wait: t('翻译中…'),
  failed: t('翻译失败：{err}'),
  retry: t('重试'),
  ask: t('问 AI'),
})

const logo = (job: 'translate' | 'chat', fallback: 'whole-word' | 'comment-discussion') => {
  const id = aiLogoNow(job)
  return id ? logoHtml(id) : codiconSvg(fallback)
}

export const trIcons = (): TrCardIcons => ({
  tr: logo('translate', 'whole-word'),
  ai: logo('chat', 'comment-discussion'),
  copy: codiconSvg('copy'),
  check: codiconSvg('check'),
  close: codiconSvg('close'),
  error: codiconSvg('error'),
  loading: codiconSvg('loading'),
  retry: codiconSvg('refresh'),
})

/** 用双语翻译的设置翻一段（原文和「翻成」同一种语言时照网页翻译换一种：中文换英文，别的换中文） */
export function translateText(text: string): Promise<string> {
  const tr = translateApp()
  if (!tr) return Promise.reject(new Error(t('翻译已停用')))
  return tr.selection(text, effectiveTarget(tr.settings().target, detectLang(text)))
}

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

let cur: { close(): void } | null = null

/** 收起开着的那张 */
export const closeTrCard = () => cur?.close()

function ensureCss() {
  if (document.getElementById('trc-css')) return
  const s = document.createElement('style')
  s.id = 'trc-css'
  s.textContent = TR_CARD_CSS
  document.head.appendChild(s)
}

const winBox = (): Box => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })

/** 弹一张译文小卡（同时只开一张：再翻一段换掉前一张） */
export function openTrCard(o: TrOpen): void {
  cur?.close()
  ensureCss()
  const host = document.createElement('div')
  host.className = 'trc-host'
  host.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483000'
  let seq = 0
  let closed = false
  const card = new TrCard(document, {
    words: trWords(),
    icons: trIcons(),
    onCopy: (text) => window.cnMenu.copyText(text),
    onAsk: (tr) => {
      close(true)
      o.ask(tr)
    },
    onRetry: () => run(),
    onClose: () => close(),
  })
  host.appendChild(card.el)
  document.body.appendChild(host)

  const place = () => {
    if (closed) return
    const bounds = o.bounds?.() ?? winBox()
    const sel = o.anchor()
    if (!sel || outOf(sel, bounds)) return void (host.style.visibility = 'hidden')
    host.style.visibility = ''
    card.el.style.width = `${trCardWidth(bounds)}px`
    const at = placeTrCard(sel, { w: card.el.offsetWidth, h: card.el.offsetHeight }, bounds)
    host.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`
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
      const out = await (o.load ? o.load() : translateText(o.text))
      if (mine !== seq || closed) return
      card.set({ kind: 'ok', text: out })
    } catch (e) {
      if (mine !== seq || closed) return
      card.set({ kind: 'err', error: errText(e), retry: true })
    }
    place()
  }

  // 滚动（卡自己里面的不算）、窗口变了：跟着选区重新放
  const onScroll = (e: Event) => {
    if (e.target instanceof Node && host.contains(e.target)) return
    place()
  }
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', place)
  const undismiss = dismissable({ inside: () => [host], onClose: () => close() })

  function close(asked = false) {
    if (closed) return
    closed = true
    seq++
    undismiss()
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', place)
    host.remove()
    if (cur === me) cur = null
    o.onClose?.(asked)
  }
  const me = { close }
  cur = me
  void run()
}

/** 网页里那张卡要的颜色（当前主题的那几个变量量好的值）和字（照界面语言） */
export function trLook(): { theme: TrCardTheme; words: TrCardWords } {
  const r = document.documentElement
  const cs = getComputedStyle(r)
  const vars: TrCardTheme['vars'] = {}
  for (const k of TR_CARD_VARS) {
    const v = cs.getPropertyValue('--' + k).trim()
    if (v) vars[k] = v
  }
  return { theme: { tone: r.dataset.tone === 'dark' ? 'dark' : 'light', vars }, words: trWords() }
}

/** 换主题（data-skin / data-tone）、换界面语言时：f 重发给每个网页 */
export function onTrLookChange(f: () => void): () => void {
  const mo = new MutationObserver(f)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin', 'data-tone'] })
  const off = onUiLang(f)
  return () => {
    mo.disconnect()
    off()
  }
}

/** 「问 AI」带进普通对话（文档里）的那句：原文引着，后面是译文和问的话 */
export function quoteFirst(orig: string, ask: string): string {
  return (
    orig
      .trim()
      .split('\n')
      .map((l) => `> ${l}`)
      .join('\n') +
    '\n\n' +
    ask
  )
}
