/**
 * 中间栏缩放下往编辑器里画东西的换算，全软件只这一处（task-oc3qr）。
 * 鼠标停在中间的文档上按 ⌘+ 是套在 .doc.doc 上的 CSS zoom（pane-zoom.ts）。getBoundingClientRect、coordsAtPos、
 * documentTop、lineBlockAt 给的都是屏幕像素（CodeMirror 认不出 CSS zoom，它的 scaleY 还是 1）；
 * 挂在缩放那层里面的东西（.cm-editor 上的竖线、块把手、落点线，表格上的把手、框和「+」）写进 style 的是放大前的像素，
 * 屏幕上量出来的距离要先除以缩放比例，不然被放大两次：离参照点越远偏得越多，越长拉得越长。
 * layer（选中底、外圈）例外，见 layerRect。100% 时这里的换算什么都不变。
 */
import type { EditorView } from '@codemirror/view'

type Box = { left: number; top: number; right: number; bottom: number }

/** 屏幕上的一段长度 → el 里面的 CSS 像素 */
export const toLocal = (el: Element, n: number) => n / el.currentCSSZoom

/** 屏幕上的一点 → 挂在 el 上绝对定位用的 left / top（相对 el 左上角，el 里面的 CSS 像素） */
export function pointIn(el: Element, x: number, y: number): { x: number; y: number } {
  const r = el.getBoundingClientRect()
  const z = el.currentCSSZoom
  return { x: (x - r.left) / z, y: (y - r.top) / z }
}

/** 屏幕上的一块 → 挂在 el 上绝对定位用的 left / top / width / height */
export function rectIn(el: Element, b: Box): { left: number; top: number; width: number; height: number } {
  const p = pointIn(el, b.left, b.top)
  return { left: p.x, top: p.y, width: toLocal(el, b.right - b.left), height: toLocal(el, b.bottom - b.top) }
}

/**
 * 屏幕上的一块 → 编辑器 layer 里 RectangleMarker 用的坐标（相对 .cm-scroller 的内容）。
 * 和上面几个不一样：CodeMirror 给每个 layer 套了 scale(1 / 缩放)，layer 里本来就是屏幕像素，只减去 .cm-scroller 的左上角，不除
 */
export function layerRect(view: EditorView, b: Box): { left: number; top: number; width: number; height: number } {
  const sc = view.scrollDOM.getBoundingClientRect()
  return { left: b.left - sc.left + view.scrollDOM.scrollLeft * view.scaleX, top: b.top - sc.top + view.scrollDOM.scrollTop * view.scaleY, width: b.right - b.left, height: b.bottom - b.top }
}

/** 文档位置 from 所在那一行的顶到 to 所在那一行的底，屏幕上的上下沿 */
export function linesY(view: EditorView, from: number, to: number): { top: number; bottom: number } {
  return { top: view.documentTop + view.lineBlockAt(from).top, bottom: view.documentTop + view.lineBlockAt(Math.max(from, to)).bottom }
}

/**
 * 文字块的选中底、外圈（layer 里）：几行（from–to）的行框，比版心左右各宽出 8（.cm-scroller 让出了左右 8），上下各宽 padY。
 * 点把手、拖块、退格和框选选中的那几块、松手后闪的外圈都用它
 */
export function blockLayerRect(view: EditorView, from: number, to: number, padY = 0): { left: number; top: number; width: number; height: number } {
  const c = view.contentDOM.getBoundingClientRect()
  const y = linesY(view, from, to)
  const r = layerRect(view, { left: c.left, right: c.right, top: y.top, bottom: y.bottom })
  // 宽出来的 8 和 padY 是放大前的像素，layer 里是屏幕像素：跟着放大
  const dx = 8 * view.scaleX
  const dy = padY * view.scaleY
  return { left: r.left - dx, top: r.top - dy, width: r.width + 2 * dx, height: r.height + 2 * dy }
}

/**
 * 一段（文档位置 from–to）从第一行顶到最后一行底，换成挂在 .cm-editor 上的绝对定位用的 top、height（在 requestMeasure 的 read 里叫）。
 * 跳转、插进来那道竖线（insert-flash.ts）、AI 写字那道光（ai-spot.ts）用它
 */
export function rangeBox(view: EditorView, r: { from: number; to: number }): { top: number; height: number } {
  const y = linesY(view, r.from, r.to)
  return { top: pointIn(view.dom, 0, y.top).y, height: toLocal(view.dom, y.bottom - y.top) }
}
