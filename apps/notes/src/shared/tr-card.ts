/**
 * 选中一段点「翻译」弹的译文小卡（task-7g4l8，偏好「划词翻译别进AI对话」）：译文出在选区正下方（下面放不下放上面），
 * 不进右栏 AI 对话、不进对话的上下文、不记进笔记。卡里：头一行翻译那一家的标志 +「译文」，右上拷贝、关闭；
 * 下面译文（翻译中转圈、翻译失败写原因带「重试」）；最下面「问 AI」：用户点了才把原文和译文带进右栏对话问一轮。
 *
 * 一套代码两处用（同一功能只写一套代码）：界面里（PDF、HTML、文档、网页右键「翻译」以外的地方，renderer/tr-card.ts）
 * 和网页里（网页小条的「翻译」「只看译文」、按住 ⌘ 框一块的「翻译」、网页右键「翻译」，preload/tr-card.ts）画的是同一个 TrCard、
 * 同一份样式 TR_CARD_CSS、同一个放法 placeTrCard。颜色用主题变量（界面里直接继承；网页里由界面把这几个变量的值发过来，挂在卡的宿主上）。
 * 只碰 DOM，不依赖 Electron、不依赖 Node。
 */

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** 卡宽（窄的地方收到放得下） */
export const TR_CARD_W = 360
/** 离选区多远（同选中小条离选区 6） */
const GAP = 6
/** 离这一栏的边至少多远 */
const EDGE = 8

/**
 * 放在哪（都是窗口里的位置）：选区正下方 6，左边和选区对齐；下面放不下放到选区上方 6；上下都放不下放空得多的那边，贴着那一边收住。
 * 左右收在 bounds 里，两边各留 8
 */
export function placeTrCard(sel: Box, size: { w: number; h: number }, bounds: Box): { left: number; top: number; above: boolean } {
  const below = sel.bottom + GAP
  const aboveTop = sel.top - GAP - size.h
  let top: number
  let above = false
  if (below + size.h <= bounds.bottom - EDGE) top = below
  else if (aboveTop >= bounds.top + EDGE) ((top = aboveTop), (above = true))
  else if (bounds.bottom - sel.bottom >= sel.top - bounds.top) top = Math.max(bounds.top + EDGE, Math.min(below, bounds.bottom - EDGE - size.h))
  else ((top = Math.max(bounds.top + EDGE, aboveTop)), (above = true))
  const left = Math.max(bounds.left + EDGE, Math.min(sel.left, bounds.right - EDGE - size.w))
  return { left, top, above }
}

/** 卡宽：最宽 360，窄的地方收到两边各留 8 */
export const trCardWidth = (bounds: Box) => Math.max(200, Math.min(TR_CARD_W, bounds.right - bounds.left - EDGE * 2))

/** 选区整个在 bounds 外面（滚走了）：卡先藏着 */
export const outOf = (sel: Box, bounds: Box) => sel.bottom < bounds.top || sel.top > bounds.bottom || sel.right < bounds.left || sel.left > bounds.right

export type TrCardState =
  | { kind: 'wait' }
  | { kind: 'ok'; text: string }
  /** retry：能重试（框的是图、取不到字的不能） */
  | { kind: 'err'; error: string; retry: boolean }

/** 卡上的字（界面照界面语言翻好；网页里由界面发过来） */
export interface TrCardWords {
  title: string
  copy: string
  copied: string
  close: string
  wait: string
  /** 「翻译失败：{err}」 */
  failed: string
  retry: string
  ask: string
}

export const TR_CARD_ZH: TrCardWords = {
  title: '译文',
  copy: '拷贝',
  copied: '已拷贝',
  close: '关闭',
  wait: '翻译中…',
  failed: '翻译失败：{err}',
  retry: '重试',
  ask: '问 AI',
}

/** 卡上的图标（SVG 字符串）：tr 翻译那一家的标志，ai AI 对话那一家的标志，别的是 codicon */
export interface TrCardIcons {
  tr: string
  ai: string
  copy: string
  check: string
  close: string
  error: string
  loading: string
  retry: string
}

/** 网页里要的主题变量（界面量好发过去，挂在卡的宿主上；界面里直接继承） */
export const TR_CARD_VARS = ['pop', 'card', 't1', 't2', 't3', 'line', 'line2', 'fill', 'fill2', 'red', 'sans', 'shadow-up', 'blur'] as const
export type TrCardTheme = { tone: 'light' | 'dark'; vars: Partial<Record<(typeof TR_CARD_VARS)[number], string>> }

/** 别处送来的主题只认这几个键、像颜色字体阴影的值（不许带 ; { } < > \ 这些能跳出声明的字） */
export function sanitizeTrTheme(x: unknown): TrCardTheme | null {
  if (!x || typeof x !== 'object') return null
  const o = x as { tone?: unknown; vars?: unknown }
  if (o.tone !== 'light' && o.tone !== 'dark') return null
  const vars: TrCardTheme['vars'] = {}
  const src = (o.vars && typeof o.vars === 'object' ? o.vars : {}) as Record<string, unknown>
  for (const k of TR_CARD_VARS) {
    const v = src[k]
    if (typeof v === 'string' && v.length <= 400 && !/[;{}<>\\]/.test(v) && v.trim()) vars[k] = v.trim()
  }
  return { tone: o.tone, vars }
}

/**
 * 样式（类名都带 trc 前缀；界面里插进 <head> 一次，网页里插进卡自己的 shadow root）。
 * 弹层照 DESIGN：--pop 底、圆角 12、--shadow-up、--blur；字 13/1.6；按钮 24 高、圆角 6、12 字
 */
export const TR_CARD_CSS = `
.trc{box-sizing:border-box;width:${TR_CARD_W}px;padding:8px 8px 10px 14px;border-radius:12px;background:var(--pop,#fff);color:var(--t1,#1d1d1f);
  -webkit-backdrop-filter:var(--blur,none);backdrop-filter:var(--blur,none);
  box-shadow:var(--shadow-up,0 0 0 1px rgba(0,0,0,.08),0 2px 6px rgba(0,0,0,.06),0 24px 56px -12px rgba(0,0,0,.22));
  font:400 13px/1.6 var(--sans,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif);text-align:left;letter-spacing:normal;cursor:default}
.trc *{box-sizing:border-box}
.trc svg,.trc img{width:14px;height:14px;flex:none;display:block}
.trc-hd{display:flex;align-items:center;gap:6px;height:24px;font-size:12px;line-height:1;color:var(--t3,#8e8e93);user-select:none}
.trc-hd .trc-lb{flex:1;min-width:0}
.trc button{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:24px;margin:0;border:0;border-radius:6px;background:none;
  color:var(--t2,#6e6e73);font:500 12px/1 var(--sans,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif);cursor:pointer;white-space:nowrap}
.trc button:hover{background:var(--fill,rgba(0,0,0,.05));color:var(--t1,#1d1d1f)}
.trc button:focus-visible{outline:2px solid var(--line2,rgba(0,0,0,.2));outline-offset:0}
.trc .trc-ib{width:24px;padding:0}
.trc .trc-ib.done{color:var(--t1,#1d1d1f)}
.trc-bd{margin:4px 6px 0 0;max-height:240px;overflow-y:auto;white-space:pre-wrap;word-break:break-word;user-select:text;-webkit-user-select:text}
.trc-bd.wait,.trc-bd.err{display:flex;align-items:flex-start;gap:6px;white-space:normal}
.trc-bd.wait{color:var(--t3,#8e8e93)}
.trc-bd.err{color:var(--red,#d70015)}
.trc-bd.wait svg,.trc-bd.err svg{margin-top:3px}
.trc-spin{animation:trc-spin 1s steps(12) infinite}
@keyframes trc-spin{to{transform:rotate(360deg)}}
.trc-ft{display:flex;justify-content:flex-end;gap:6px;margin:8px 6px 0 0}
.trc-ft button{padding:0 8px;border:1px solid var(--line2,rgba(0,0,0,.12));background:var(--card,#fff);color:var(--t1,#1d1d1f)}
.trc-ft button:hover{background:var(--fill2,var(--fill,rgba(0,0,0,.05)))}
`

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export interface TrCardOpts {
  words: TrCardWords
  icons: TrCardIcons
  onCopy(text: string): Promise<void>
  /** 问 AI：tr 是译文（没翻成是 null） */
  onAsk(tr: string | null): void
  onRetry(): void
  onClose(): void
}

/**
 * 一张译文小卡（只管画和点；放哪、什么时候收由用它的人管）。按钮按下不抢焦点、不清掉网页上的选区
 */
export class TrCard {
  readonly el: HTMLDivElement
  private state: TrCardState = { kind: 'wait' }
  private copied: ReturnType<typeof setTimeout> | undefined

  constructor(
    doc: Document,
    private o: TrCardOpts,
  ) {
    this.el = doc.createElement('div')
    this.el.className = 'trc'
    this.el.setAttribute('role', 'dialog')
    this.el.addEventListener('mousedown', (e) => {
      if ((e.target as Element).closest?.('button')) e.preventDefault()
    })
    this.el.addEventListener('click', (e) => {
      const b = (e.target as Element).closest?.('button')
      if (!b) return
      e.preventDefault()
      const act = b.getAttribute('data-act')
      const s = this.state
      if (act === 'close') return this.o.onClose()
      if (act === 'copy' && s.kind === 'ok') return void this.o.onCopy(s.text).then(() => this.flashCopied())
      if (act === 'retry') return this.o.onRetry()
      if (act === 'ask') return this.o.onAsk(s.kind === 'ok' ? s.text : null)
    })
    this.draw()
  }

  set(state: TrCardState) {
    this.state = state
    clearTimeout(this.copied)
    this.draw()
  }

  get now(): TrCardState {
    return this.state
  }

  /** 换了界面语言、标志（网页里界面重发过来） */
  setLook(words: TrCardWords, icons: TrCardIcons) {
    this.o = { ...this.o, words, icons }
    this.draw()
  }

  private flashCopied() {
    const b = this.el.querySelector<HTMLButtonElement>('[data-act="copy"]')
    if (!b) return
    const W = this.o.words
    b.innerHTML = this.o.icons.check
    b.classList.add('done')
    b.setAttribute('aria-label', W.copied)
    b.title = W.copied
    clearTimeout(this.copied)
    this.copied = setTimeout(() => this.draw(), 1500)
  }

  private draw() {
    const W = this.o.words
    const I = this.o.icons
    const s = this.state
    this.el.setAttribute('aria-label', W.title)
    this.el.setAttribute('aria-busy', String(s.kind === 'wait'))
    const btn = (act: string, label: string, icon: string, cls = 'trc-ib') => `<button type="button" class="${cls}" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}">${icon}</button>`
    const head =
      `<div class="trc-hd">${I.tr}<span class="trc-lb">${esc(W.title)}</span>` +
      (s.kind === 'ok' ? btn('copy', W.copy, I.copy) : '') +
      btn('close', W.close, I.close) +
      '</div>'
    const body =
      s.kind === 'wait'
        ? `<div class="trc-bd wait" role="status"><span class="trc-spin">${I.loading}</span><span>${esc(W.wait)}</span></div>`
        : s.kind === 'err'
          ? `<div class="trc-bd err" role="alert">${I.error}<span>${esc(W.failed.split('{err}').join(s.error))}</span></div>`
          : `<div class="trc-bd" data-tr>${esc(s.text)}</div>`
    const foot =
      s.kind === 'wait'
        ? ''
        : '<div class="trc-ft">' +
          (s.kind === 'err' && s.retry ? `<button type="button" data-act="retry">${I.retry}${esc(W.retry)}</button>` : '') +
          `<button type="button" data-act="ask">${I.ai}${esc(W.ask)}</button>` +
          '</div>'
    this.el.innerHTML = head + body + foot
  }
}

/**
 * 「问 AI」交给右栏的那句：原文是引用那一块（或这句前面引着），这句里带上译文；没翻成（框的是图）照旧让 AI 先翻再讲。
 * 头一行是问的话（记进笔记时它是小标题），译文接在下面
 */
export function trAskText(tr: string | null): string {
  // 不翻：给 AI 的话
  return tr ? `讲一讲这段\n\n译文：\n${tr}` : '先把这块翻译成中文，再讲一讲'
}
