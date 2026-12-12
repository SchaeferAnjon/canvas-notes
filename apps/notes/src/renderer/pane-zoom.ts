/**
 * 各栏的缩放（task-7wj77，用户：「我真的感觉 AI 的字体有点小 看不清楚」）：鼠标在哪一栏按 ⌘+ / ⌘- / ⌘0 就缩那一栏，
 * 左栏、中间的文档、AI 栏各记一个比例（本机 localStorage，重开还在）。重新排版的放大（CSS zoom：字、间距、按钮一起大，
 * 宽度还是那一栏的宽，不出横向滚动），不是放大镜。档位走 shared/zoom-steps.ts（白板、PDF、网页同一个走法），用 Chrome 那串里 80% 到 200% 这段。
 * 设置 › AI 的「AI 对话字号」就是 AI 栏这个比例换成正文的像素写出来，和 ⌘+ 是同一个数（只留一套）。
 * 网页（webview）、白板、PDF 有自己的缩放：鼠标在网页上缩网页（main/web/zoom.ts），白板、PDF 有焦点时自己接这三个键。
 * 两指轻点两下（Chromium 先发一下按着 Ctrl、deltaY 为 0、可取消的滚轮）：在普通栏上放大一档、再点两下回原样；
 * 网页、白板、PDF 上各自接（renderer/web/web-zoom.ts、BoardView、PdfTab）。系统设置里关了智能缩放就不响应。
 */
import { useEffect, useState } from 'react'
import { nextStep, type SmartMem, smartToggle } from '../shared/zoom-steps'

export type PaneKey = 'left' | 'center' | 'ai'
export const PANE_KEYS: readonly PaneKey[] = ['left', 'center', 'ai']
/** Chrome 档位里 80% 到 200% 这一段 */
export const PANE_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const
/** AI 回答正文 100% 时多大（packages/ai-chat 的正文字号），设置里写像素用 */
export const AI_BASE_PX = 14

const STORE = 'cn.paneZoom'
let zoom: Record<PaneKey, number> = { left: 1, center: 1, ai: 1 }
const subs = new Set<() => void>()
const mem: Record<PaneKey, SmartMem> = { left: { from: null, to: null }, center: { from: null, to: null }, ai: { from: null, to: null } }

const clamp = (f: number) => Math.min(PANE_STEPS[PANE_STEPS.length - 1]!, Math.max(PANE_STEPS[0], f))

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown>
    for (const k of PANE_KEYS) if (typeof v[k] === 'number' && Number.isFinite(v[k])) zoom[k] = clamp(v[k] as number)
  } catch {
    // 本机存的读不出：都按 100%
  }
}

function apply() {
  for (const k of PANE_KEYS) document.documentElement.style.setProperty(`--pz-${k}`, String(zoom[k]))
}

export const paneZoom = (k: PaneKey) => zoom[k]

export function setPaneZoom(k: PaneKey, f: number) {
  zoom = { ...zoom, [k]: clamp(f) }
  try {
    localStorage.setItem(STORE, JSON.stringify(zoom))
  } catch {
    // 存不下：这次照样生效
  }
  apply()
  subs.forEach((f) => f())
}

/** ⌘+（1）/ ⌘-（-1）/ ⌘0（0） */
export function stepPane(k: PaneKey, dir: 1 | -1 | 0) {
  const cur = zoom[k]
  setPaneZoom(k, dir === 0 ? 1 : (nextStep(PANE_STEPS, cur, dir) ?? cur))
}

export function usePaneZoom(k: PaneKey): number {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick((n) => n + 1)
    subs.add(f)
    return () => void subs.delete(f)
  }, [])
  return zoom[k]
}

/** 这一点在哪一栏：网页、白板、PDF 有自己的缩放，单独认出来 */
export function paneOf(el: Element | null): PaneKey | 'web' | 'own' | null {
  if (!el) return null
  if (el.closest('webview')) return 'web'
  if (el.closest('[data-testid="doc-board"], [data-testid="board"], .pdftab, [data-testid="pdf-view"]')) return 'own'
  if (el.closest('aside.side')) return 'left'
  if (el.closest('.dview[data-view="ai"]')) return 'ai'
  if (el.closest('main.center .doc.doc')) return 'center'
  return null
}

let pointer: { x: number; y: number } | null = null

/** 开软件时调一次：套上存着的比例，接菜单的 ⌘+ / ⌘- / ⌘0 和两指轻点两下 */
export function setupPaneZoom() {
  load()
  apply()
  window.addEventListener('pointermove', (e) => (pointer = { x: e.clientX, y: e.clientY }), { capture: true, passive: true })
  window.cnWeb.onPaneZoom((dir) => {
    const el = pointer ? document.elementFromPoint(pointer.x, pointer.y) : null
    const p = paneOf(el)
    if (p === 'web') {
      const id = Number((el!.closest('webview') as HTMLElement).dataset.wc)
      if (id) void window.cnWeb.zoomSet(id, dir === 1 ? 'in' : dir === -1 ? 'out' : 'reset')
    } else if (p && p !== 'own') stepPane(p, dir)
  })
  // 两指轻点两下：网页、白板、PDF 自己接（它们的 wheel 先拿到），这里只管普通栏
  window.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey || e.deltaY !== 0 || e.deltaX !== 0 || !e.cancelable) return
      const p = paneOf(e.target as Element)
      if (!p || p === 'web' || p === 'own') return
      e.preventDefault()
      void window.cnWeb.smartZoomOn().then((on) => {
        if (!on) return
        const cur = zoom[p]
        setPaneZoom(p, smartToggle(mem[p], cur, nextStep(PANE_STEPS, cur, 1) ?? cur))
      })
    },
    { capture: true, passive: false },
  )
}

/** 白板、PDF 的两指轻点两下：系统开关开着才做（它们自己的 wheel 里调） */
export const smartZoomOn = () => window.cnWeb.smartZoomOn()
