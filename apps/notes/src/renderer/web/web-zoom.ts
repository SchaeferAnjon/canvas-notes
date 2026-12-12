/**
 * 界面这边的网页缩放（task-yyllz，主进程那半在 main/web/zoom.ts）：
 * - watchPinch：在 <webview> 上接住触控板捏合、两指轻点两下（Chromium 把它们当成按着 Ctrl 的 wheel 发给软件界面这一页，
 *   目标是 <webview> 元素），交给主进程去缩网页。Ctrl + 鼠标滚轮是真的滚轮，直接进网页，到不了这里。
 * - useSiteZoom：这个网页所在网站记的缩放比例（地址框里的放大镜用）。
 * - useFit：适合宽度（task-2avo0）那颗的状态。
 */
import { useEffect, useState } from 'react'
import { pinchGate, wheelToScale } from '../../shared/web-zoom'
import type { FitState } from '../../shared/web-api'

/** 捏合停手多久算下一次捏合（Chromium 给的第一下可取消，这是另外的保险） */
const GAP_MS = 300

export function watchPinch(w: HTMLElement): () => void {
  /** 这次捏合累计的倍数（过门槛前）、过没过门槛、发没发过第一下 */
  let acc = 1
  let open = false
  let sent = false
  let last = 0
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey || e.target !== w) return
    const id = Number(w.dataset.wc)
    if (!id) return
    const r = w.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    const now = performance.now()
    if (e.deltaY === 0 && e.deltaX === 0) {
      // 两指轻点两下（Chromium 的 GestureDoubleTap 先发的那一下：deltaY 为 0、可取消）；捏合收尾那一下也是 0，但不可取消
      if (!e.cancelable) return
      e.preventDefault()
      window.cnWeb.pinch(id, { kind: 'smart', x, y })
      return
    }
    // 捏合：第一下可取消（Chromium 的 phase began），以后的不可取消（我们不拦第一下）；停手太久也算重新开始。
    // 别处拦了第一下时后面的也都可取消：一串里挨着来的（相隔不到 50 毫秒）不算新的一次
    if ((e.cancelable && now - last > 50) || now - last > GAP_MS) {
      acc = 1
      open = false
      sent = false
    }
    last = now
    const k = wheelToScale(e.deltaY)
    if (!open) {
      // 照 Chrome：累计过 1.5 倍或 0.667 倍才开始缩，过门槛这一下照它自己的倍数算
      acc *= k
      if (!pinchGate(acc)) return
      open = true
    }
    window.cnWeb.pinch(id, { kind: 'pinch', scale: k, x, y, start: !sent })
    sent = true
  }
  w.addEventListener('wheel', onWheel, { passive: false })
  return () => w.removeEventListener('wheel', onWheel)
}

/** 网页（webContents id）所在网站的缩放比例；keyAt：上一次按 ⌘+ / ⌘- / ⌘0 改它的时刻（放大镜的小框照 Chrome 弹一下） */
export function useSiteZoom(id: number | undefined): { factor: number; keyAt: number } {
  const [z, setZ] = useState({ factor: 1, keyAt: 0 })
  useEffect(() => {
    setZ({ factor: 1, keyAt: 0 })
    if (id === undefined || id < 0) return
    let alive = true
    void window.cnWeb.zoom(id).then((factor) => alive && setZ((o) => ({ ...o, factor })))
    const off = window.cnWeb.onZoom((c) => {
      if (c.id === id) setZ((o) => ({ factor: c.factor, keyAt: c.by === 'key' ? Date.now() : o.keyAt }))
    })
    return () => {
      alive = false
      off()
    }
  }, [id])
  return z
}

/** 适合宽度（task-2avo0）：这个网页（webContents id）出没出横向滚动、点没点开（主进程 main/web/zoom.ts 发来） */
export function useFit(id: number | undefined): FitState | null {
  const [s, setS] = useState<FitState | null>(null)
  useEffect(() => {
    setS(null)
    if (id === undefined || id < 0) return
    const off = window.cnWeb.onFit((c) => c.id === id && setS(c))
    void window.cnWeb.fit(id)
    return off
  }, [id])
  return s
}

/** 地址框里出不出「适合宽度」：网页比那一格宽，或者点开了、真缩着（点开以后放得下了，那颗还在，再点回原样） */
export const fitShown = (s: FitState | null) => !!s && (s.over || (s.on && s.shrunk))
