/**
 * 框一块问的问框摆在哪（task-h89x0，用户选设计页做法 1「放到视频左边吧」；原型 relay-from-dage/问框和截图/问框设计/proto.html）。
 * 全用窗口坐标（问框是 position: fixed，不被右栏那一格的 overflow 截掉）。
 *
 * - 旁边（做法 1）：贴着网页栏靠中间栏那一边外 8（网页栏在右就放它左边，在左就放它右边），宽 480，上沿对齐视频上沿（视频上沿滚出网页时贴网页顶），
 *   尖角在靠网页栏那一边、对着框住那块的中间；最高到网页栏下沿，问出去以后长满这么高（回答在里面滚）。不盖视频。
 * - 旁边放不下（那一边不到 480 + 两边各 8，比如网页栏占满整个窗口、窗口很窄）：退回视频下面（设计页写的退路，做法 2）：
 *   宽 = 网页栏宽减 24（最多 640），放在视频下沿下面 10、尖角对着框的中间；问出去以后网页往上滚到视频上沿贴网页顶，问框长到网页栏底；
 *   还没问时最高是视频下面剩下的地方（240 到 520），不够 240 时网页往上滚一点（框的上沿还看得见为止），同以前。
 */

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface PlaceIn {
  /** 网页栏（aside.right.web） */
  panel: Rect
  /** 中间栏（main.center）；没有就当它在网页栏左边 */
  center: Rect | null
  /** 网页（webview） */
  webview: Rect
  /** 视频在网页里的位置（网页坐标） */
  video: { x: number; y: number; w: number; h: number }
  /** 框住那块在视频里的位置（0–1） */
  box: { x: number; y: number; w: number; h: number }
  viewport: { w: number; h: number }
  /** 问过了（问框长满） */
  answered: boolean
}

export interface Place {
  left: number
  top: number
  width: number
  /** 最高；grow 时就是高 */
  maxHeight: number
  /** 问过了、问框长满 maxHeight */
  grow: boolean
  /** 尖角在哪一边：up 在上沿（视频下面），right / left 在问框右边 / 左边（问框在网页栏左边 / 右边） */
  tip: 'up' | 'left' | 'right'
  /** 尖角离问框左边（up）或上边（left / right）多远 */
  at: number
  /** 网页要往上滚多少（视频下面放不下时） */
  scrollBy: number
}

export const SIDE_W = 480
const GAP = 8
/** 问框最矮：放不下这么高时尖角也不跟出去 */
const TIP_MIN = 14

export function askPlace(p: PlaceIn): Place {
  const vTop = p.webview.top + p.video.y
  const cx = p.webview.left + p.video.x + (p.box.x + p.box.w / 2) * p.video.w
  const cy = vTop + (p.box.y + p.box.h / 2) * p.video.h
  const panelRight = p.panel.left + p.panel.width
  const panelBottom = p.panel.top + p.panel.height
  // 中间栏在网页栏哪一边：问框开在那一边（网页栏挪到左边时镜像）
  const onLeft = !p.center || p.center.left + p.center.width / 2 <= p.panel.left + p.panel.width / 2
  const room = onLeft ? p.panel.left - GAP : p.viewport.w - panelRight - GAP
  if (room >= SIDE_W + GAP) {
    const left = onLeft ? p.panel.left - GAP - SIDE_W : panelRight + GAP
    const top = Math.max(p.webview.top, vTop)
    const maxHeight = Math.max(0, panelBottom - top)
    return { left, top, width: SIDE_W, maxHeight, grow: p.answered, tip: onLeft ? 'right' : 'left', at: Math.max(TIP_MIN, cy - top - 6), scrollBy: 0 }
  }
  // 退路：视频下面
  const W = p.panel.width
  const width = Math.min(640, W - 24)
  const left = p.panel.left + Math.max(12, Math.min((W - width) / 2, W - width - 12))
  const at = Math.max(TIP_MIN, Math.min(width - 26, cx - left - 6))
  const top = vTop + p.video.h + 10
  const below = panelBottom - top - 8
  // 最矮 240：视频大到下面连 240 都没有（网页栏占满、网页全屏）时问框往上挪，压住视频下沿一点，也要整个在窗口里
  const fit = (h: number) => Math.max(p.panel.top, Math.min(top, p.viewport.h - 8 - h))
  if (p.answered) {
    // 视频上沿贴网页顶：滚掉视频上面的站头（视频本身一点不少）；滚完视频框跟着上来，再算一遍就是 0
    const maxHeight = Math.max(240, below)
    return { left, top: fit(maxHeight), width, maxHeight, grow: true, tip: 'up', at, scrollBy: Math.max(0, p.video.y) }
  }
  // 视频下面不够放：网页往上滚一点（框的上沿留在网页里看得见）
  const boxTop = p.video.y + p.box.y * p.video.h
  const scrollBy = below < 240 ? Math.max(0, Math.min(240 - below, boxTop - 8)) : 0
  const maxHeight = Math.max(240, Math.min(520, below))
  return { left, top: fit(maxHeight), width, maxHeight, grow: false, tip: 'up', at, scrollBy }
}
