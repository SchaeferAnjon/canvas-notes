/**
 * 网页的缩放（task-yyllz，照 Chrome）。两种，互不相干：
 * - 网页缩放（⌘+ / ⌘- / ⌘0、地址框里放大镜点开的小框）：重新排版，按网站（主机名）记一个比例，换标签、重开软件还在；
 *   档位照 Chrome 的 25% 到 500%。
 * - 视觉缩放（触控板捏合、两指轻点两下的智能缩放）：像放大镜一样放大，不重新排版，不记（Chrome 也不记），换一页回到 1 倍；
 *   Mac 上的 Chrome 最大 3 倍。
 * 这里只放不碰 Electron 的算法，主进程（main/web/zoom.ts）和界面都用它，单元测试 test/web-zoom.test.ts。
 */
import { nextStep } from './zoom-steps'

/** Chrome 的缩放档位（components/zoom/page_zoom_constants.cc 的 kPresetZoomFactors） */
export const ZOOM_STEPS = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5] as const

/** 两个比例当成一样（Chrome 的 blink::ZoomValuesEqual 按缩放级别差 0.001 算，换成比例约千分之一） */
export const sameZoom = (a: number, b: number) => Math.abs(Math.log(a / b) / Math.log(1.2)) <= 0.001

/** 按一下放大（dir 1）/ 缩小（-1）到哪一档：照 Chrome，从当前比例往那边找下一个档位，到头了停在头上（白板、PDF 也是这个走法，shared/zoom-steps.ts） */
export function stepZoom(cur: number, dir: 1 | -1): number {
  return nextStep(ZOOM_STEPS, cur, dir) ?? (dir > 0 ? ZOOM_STEPS[ZOOM_STEPS.length - 1]! : ZOOM_STEPS[0])
}

/** 地址框、小框里写的百分比（Chrome 四舍五入到整数：33%、67%） */
export const zoomPercent = (f: number) => `${Math.round(f * 100)}%`

/** 按哪个网站记：http / https 网页的主机名（照 Chrome 的 HostZoomMap，子域名各记各的）；别的网址不记 */
export function zoomHost(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : null
  } catch {
    return null
  }
}

/** 存着的「网站 → 比例」读回来：只留合法的主机名和档位范围里的比例，100% 不存 */
export function normalizeSiteZoom(v: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [host, f] of Object.entries(v as Record<string, unknown>)) {
    if (typeof f !== 'number' || !Number.isFinite(f) || !/^[a-z0-9.\-[\]:]+$/i.test(host)) continue
    const c = Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1]!, Math.max(ZOOM_STEPS[0], f))
    if (!sameZoom(c, 1)) out[host] = c
  }
  return out
}

/** 网页缩放按哪一处记（task-2avo0）：side 右栏（停在一栏里、没占满），wide 网页占满、中间开成一页、浮窗 */
export type ZoomPlace = 'side' | 'wide'

/**
 * 读 site-zoom.json：现在的写法是 { side: {网站: 比例}, wide: {...} }；以前只记一份（{ sites: {...} }），
 * 那一份当成两处的初始值，不丢
 */
export function readSiteZoom(v: unknown): Record<ZoomPlace, Record<string, number>> {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  if ('side' in o || 'wide' in o) return { side: normalizeSiteZoom(o.side), wide: normalizeSiteZoom(o.wide) }
  return { side: normalizeSiteZoom(o.sites), wide: normalizeSiteZoom(o.sites) }
}

/** 视觉缩放（捏合、智能缩放）的范围：Mac 上的 Chrome 是 1 到 3 倍（blink WebPreferences 的 default_maximum_page_scale_factor） */
export const PINCH_MIN = 1
export const PINCH_MAX = 3

/**
 * 捏合起步的门槛（照 Chrome Mac 的 RenderWidgetHostViewMac::PinchEvent）：一次捏合里累计放大过 1.5 倍、缩小过 0.667 倍以后才开始缩放，
 * 两指搭上去轻轻一动不会缩；过了门槛以后每一下照手指缩
 */
export function pinchGate(acc: number): boolean {
  return acc < 0.667 || acc > 1.5
}

/** 网页那边 wheel 事件的 deltaY 换成这一下的倍数（Chromium 的 touchpad_pinch_event_queue：deltaY = -100·ln(倍数)） */
export const wheelToScale = (deltaY: number) => Math.exp(-deltaY / 100)

/** 网页里一块东西（文档坐标，CSS 像素） */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/**
 * 智能缩放（两指轻点两下）放到多大、看哪里：照 Safari（WebKit ViewGestureController::didCollectGeometryForSmartMagnificationGesture）。
 * - 指针下那一块四周各加 5%，放大到这一块正好占满网页宽；图片、视频这类整块要看全的，高也要放得下；1 到 3 倍之间；
 * - 那一块比网页宽 / 高的，按指针那一点居中；不然整块居中；
 * - 没有合适的一块（指着空白）：放到最大、以指针为中心（Safari 也这样）。
 * view 是现在看得见的那一块（文档坐标），at 是指针（文档坐标），vw / vh 是网页那一格多宽多高（1 倍时的 CSS 像素）。
 * 返回目标倍数和那时看得见的那一块左上角（文档坐标，还没按网页边界夹，交给网页自己夹）。
 */
export function smartTarget(block: Box | null, fitWhole: boolean, view: Box, at: { x: number; y: number }, vw: number, vh: number): { scale: number; left: number; top: number } {
  const b = block && block.w > 0 && block.h > 0 ? { ...block } : { x: at.x, y: at.y, w: 0, h: 0 }
  b.x -= b.w * 0.05
  b.y -= b.h * 0.05
  b.w *= 1.1
  b.h *= 1.1
  let scale = b.w > 0 ? vw / b.w : PINCH_MAX
  // 和现在看得见的那一块相交；比看得见的还宽 / 还高时按指针那一点居中
  const c = { ...b }
  const x0 = Math.max(b.x, view.x)
  const y0 = Math.max(b.y, view.y)
  c.w = Math.max(0, Math.min(b.x + b.w, view.x + view.w) - x0)
  c.h = Math.max(0, Math.min(b.y + b.h, view.y + view.h) - y0)
  c.x = b.w > c.w ? at.x - c.w / 2 : x0
  c.y = b.h > c.h ? at.y - c.h / 2 : y0
  if (fitWhole && c.h > 0) scale = Math.min(scale, vh / c.h)
  scale = Math.min(PINCH_MAX, Math.max(PINCH_MIN, scale))
  const cx = c.w > 0 ? c.x + c.w / 2 : at.x
  const cy = c.h > 0 ? c.y + c.h / 2 : at.y
  return { scale, left: cx - vw / scale / 2, top: cy - vh / scale / 2 }
}

/** 视觉缩放动画（智能缩放）多长：Chrome 的 kDoubleTapZoomAnimationDuration 250 毫秒 */
export const SMART_MS = 250

/** 缓入缓出（cubic-bezier(0.42, 0, 0.58, 1) 的近似，Chrome 页面缩放动画用的 ease-in-out） */
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * 适合宽度（task-2avo0）：网页比它那一格宽时，整页缩到刚好放下。
 * w：那一格在屏幕上多宽（软件界面 100% 时的 CSS 像素）；need：网页内容要多宽（网页的 CSS 像素）；
 * base：不点适合宽度时网页实际的比例（软件界面的 × 网站记的）。返回刚好放下的实际比例：往小里取到千分之一（不差那一个像素），
 * 不比 base 大（只缩不放），不比 base 的 1/4 小（照 Chrome 最小 25%）。
 */
export function fitZoom(w: number, need: number, base: number): number {
  if (!(need > 0) || !(w > 0)) return base
  const z = Math.floor((w / need) * 1000) / 1000
  return Math.max(base * ZOOM_STEPS[0], Math.min(base, z))
}

/** 网页比那一格宽出多少才算「出横向滚动条」（差一个像素是取整，不算） */
export const overflows = (r: { cw: number; sw: number; scroll: boolean }) => r.scroll && r.sw > r.cw + 1
