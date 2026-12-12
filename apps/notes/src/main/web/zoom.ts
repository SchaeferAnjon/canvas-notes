/**
 * 网页栏网页的缩放（task-yyllz，照 Chrome；算法在 shared/web-zoom.ts）。
 *
 * 一、网页缩放（⌘+ / ⌘- / ⌘0、地址框放大镜的小框）：重新排版，Chrome 那套档位，按网站（主机名）记比例，
 *    右栏一份、网页占满（中间开成一页、浮窗也算）一份，互不影响（task-2avo0），存在 userData/web/site-zoom.json（和标签分组 tab-groups.json 一样的本机存法，不进库）。同一网站的标签一起变，
 *    网页跳到哪个网站就用哪个网站的比例。软件界面自己的缩放（焦点在笔记里按 ⌘+，Electron 让网页跟着软件界面一起缩）照旧：
 *    网页实际的比例 = 软件界面的比例 × 这个网站的比例，地址框里写的是网站的比例（和 Chrome 一样，100% 不出图标）。
 *
 * 二、视觉缩放（触控板捏合、两指轻点两下的智能缩放）：像放大镜，不重新排版，不记。
 *    为什么网页捏不动（根因）：网页栏的网页是 <webview>，Chromium 把它当成嵌在软件窗口这一页里的子页面，
 *    触控板捏合、智能缩放交给最外层那一页（软件界面）去缩，网页自己不缩；Electron 又默认把外层那一页的缩放上下限都设成 1，
 *    所以捏了什么都不动。只给网页开 setVisualZoomLevelLimits 不行：Electron 45 会顺手把同样的上下限给外层那一页，
 *    捏的是整个软件界面（实测：网页 1 倍不动，软件界面 2 倍）。
 *    所以这样做：软件界面的上下限仍是 1（界面永远不跟着缩）；捏合、智能缩放在网页上时 Chromium 先发给软件界面一串按着 Ctrl 的
 *    wheel 事件（捏合的 deltaY = -100·ln(倍数)，智能缩放是一下 deltaY 为 0、可取消的），界面在 <webview> 上接住（renderer/web/web-zoom.ts），
 *    交到这里，用调试接口给网页设视觉缩放倍数（Emulation.setPageScaleFactor，网页的 visualViewport.scale 真的变）、
 *    把看得见的那一块挪到指针下面那一点不动的位置。放大以后两指滚动是 Chromium 自己的：先滚网页，滚到头再挪放大的那一块，和 Chrome 一样。
 *    两指轻点两下要系统设置 › 触控板 › 滚动缩放 › 智能缩放开着，macOS 才发（AppKit 的 smartMagnifyWithEvent:）；这里另外读一遍这个设置，关着不响应。
 *
 * 三、适合宽度（task-2avo0）：网页比它那一格宽、出横向滚动条时，地址框里放大镜那一处出一颗「适合宽度」（renderer/web/ZoomChip.tsx 的 FitChip），
 *    点了整页缩到刚好放下，再点回原样。只管这一个标签、不存盘（比例跟着那一格的宽度算，记下来占满时会白白缩小）：
 *    这一格变宽变窄、网页长出更宽的东西时照着重算，最大回到网站的比例；去了别的网站、按 ⌘+ / ⌘- / ⌘0 改网站的比例时关掉。
 *    网页报宽度的那半在 preload/webview-fit.ts，算法在 shared/web-zoom.ts 的 fitZoom。
 */
import { app, ipcMain, webContents as allWebContents, type BrowserWindow, type WebContents } from 'electron'
import { execFile } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import { E2E } from '../test-mode'
import { cdp, type Cdp } from './cdp'
import { easeInOut, fitZoom, overflows, readSiteZoom, type ZoomPlace, PINCH_MAX, PINCH_MIN, sameZoom, SMART_MS, smartTarget, stepZoom, type Box, zoomHost } from '../../shared/web-zoom'
import type { FitState, PinchEvent } from '../../shared/web-api'

interface Deps {
  /** site-zoom.json 放在哪 */
  file: string
  window(): BrowserWindow | null
  /** 是我们窗口里的网页（网页标签、侧边栏都算） */
  ourWebview(id: number): WebContents | null
  /** 我们窗口里所有开着的网页标签 */
  ourWebviews(): WebContents[]
}

let deps: Deps
/** 网站 → 比例（100% 的不在里面） */
/**
 * 网站 → 比例（100% 的不在里面），右栏一份、网页占满（中间开成一页、浮窗也算）一份，各自按主机名记、互不影响
 * （2026-12-12 用户定，task-2avo0：右栏窄，缩小是为了多放几个字；占满时宽度够，不该跟着变小）
 */
let sites: Record<ZoomPlace, Record<string, number>> = { side: {}, wide: {} }
/** 每个网页现在在哪一处（界面报的，web:zoom-place）；没报过的当右栏 */
const places = new Map<number, ZoomPlace>()
const placeOf = (wc: WebContents): ZoomPlace => places.get(wc.id) ?? 'side'

const send = (channel: string, ...args: unknown[]) => {
  const w = deps.window()
  if (w && !w.isDestroyed()) w.webContents.send(channel, ...args)
}

function load() {
  try {
    sites = readSiteZoom(JSON.parse(readFileSync(deps.file, 'utf8')))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[web-zoom] site-zoom.json 读不懂，当作都是 100%', (e as Error).message)
    sites = { side: {}, wide: {} }
  }
}

function save() {
  try {
    mkdirSync(dirname(deps.file), { recursive: true })
    atomicWriteSync(deps.file, JSON.stringify(sites))
  } catch (e) {
    console.warn('[web-zoom] 存不下 site-zoom.json', (e as Error).message)
  }
}

/** 这个网页所在网站记的比例（不是 http / https 的网页都是 100%） */
const siteOf = (wc: WebContents) => {
  const h = zoomHost(wc.getURL())
  return (h && sites[placeOf(wc)][h]) || 1
}

const uiZoom = () => {
  const host = deps.window()?.webContents
  return host && !host.isDestroyed() ? host.getZoomFactor() : 1
}

/** 网页实际的比例 = 软件界面的比例 × 网站的比例（× 适合宽度缩的那一下）；by：key 是按键改的（地址框里的小框照 Chrome 弹一下），ui 是小框里点的，nav 是换页、换网站 */
function apply(wc: WebContents, by: 'key' | 'ui' | 'nav') {
  if (wc.isDestroyed()) return
  const site = siteOf(wc)
  const f = fits.get(wc.id)
  const want = f?.on && f.zoom !== null ? f.zoom : uiZoom() * site
  if (!sameZoom(wc.getZoomFactor(), want)) wc.setZoomFactor(want)
  send('web:zoom-changed', { id: wc.id, factor: site, by })
}

// ---------------- 适合宽度 ----------------

/** 一个网页的适合宽度：网页最近报的宽度、开没开、开着时缩到的实际比例 */
interface Fit {
  /** 网页最近一次报的：可见宽度、整页宽度（网页的 CSS 像素）、能不能横着滚、devicePixelRatio */
  r: { cw: number; sw: number; scroll: boolean; dpr: number } | null
  on: boolean
  /** 网页内容要多宽（网页的 CSS 像素）：打开时、开着又出横向滚动时记下的整页宽度 */
  need: number
  /** 开着时网页实际的比例（null：还没算） */
  zoom: number | null
  /** 开的时候在哪个网站：去了别的网站就关 */
  host: string | null
  /** 缩了以后又出横向滚动、接着缩了几次（refit） */
  tries: number
}
const fits = new Map<number, Fit>()
const fitOf = (wc: WebContents) => {
  let f = fits.get(wc.id)
  if (!f) fits.set(wc.id, (f = { r: null, on: false, need: 0, zoom: null, host: null, tries: 0 }))
  return f
}

/** 告诉界面（地址框里那颗）：出没出横向滚动、开没开、开着时缩没缩、网页现在是 100% 的几成 */
function sendFit(wc: WebContents, force = false) {
  const f = fits.get(wc.id)
  const site = siteOf(wc)
  const z = f?.on && f.zoom !== null ? f.zoom / uiZoom() : site
  const state: FitState = { id: wc.id, over: !!f?.r && overflows(f.r), on: !!f?.on, shrunk: !!f?.on && z < site && !sameZoom(z, site), factor: z }
  // 和上次发的一样不发：网页那一格拖宽拖窄、标签条展开收起时网页每一下都报宽度，每一下都发会让整个网页栏跟着重画
  const key = `${state.over}|${state.on}|${state.shrunk}|${state.factor.toFixed(4)}`
  if (!force && sentFit.get(wc.id) === key) return
  sentFit.set(wc.id, key)
  send('web:fit-changed', state)
}
/** 每个网页上次发给界面的适合宽度状态（sendFit 去重） */
const sentFit = new Map<number, string>()

/** 软件界面这一页的 devicePixelRatio = 屏幕的 × 软件界面的比例；网页报来的宽度用它换成屏幕上多宽 */
async function screenScale(): Promise<number> {
  const host = deps.window()?.webContents
  if (!host || host.isDestroyed()) return 1
  const dpr = (await host.executeJavaScript('devicePixelRatio').catch(() => null)) as number | null
  return typeof dpr === 'number' && dpr > 0 ? dpr / uiZoom() : 1
}

/** 开着适合宽度时按网页最近报的宽度重算比例 */
async function refit(wc: WebContents) {
  const f = fits.get(wc.id)
  if (!f?.on || !f.r || wc.isDestroyed()) return
  const r = f.r
  // 那一格在屏幕上多宽（软件界面 100% 时的 CSS 像素）：网页的可见宽度 × 网页的 devicePixelRatio ÷ 屏幕的；网页同一刻量的，报晚了也对
  const w = (r.cw * r.dpr) / (await screenScale())
  if (overflows(r)) {
    // 缩了还出横向滚动：按新的整页宽度再缩。整页宽度跟着可见宽度一起长的网页（写了 110vw 这类）怎么缩都放不下，连着三次还放不下就不追了
    if (f.tries < 3) {
      f.need = Math.max(f.need, r.sw)
      f.tries++
    }
  } else f.tries = 0
  const zoom = fitZoom(w, f.need, uiZoom() * siteOf(wc))
  if (f.zoom !== null && sameZoom(zoom, f.zoom)) return
  f.zoom = zoom
  apply(wc, 'nav')
  sendFit(wc)
}

/** 地址框里那颗点了：开（缩到刚好放下）/ 关（回到网站的比例） */
function setFit(wc: WebContents, on: boolean) {
  const f = fitOf(wc)
  if (on === f.on) return
  Object.assign(f, { on, zoom: null, need: on && f.r ? f.r.sw : 0, host: on ? zoomHost(wc.getURL()) : null, tries: 0 })
  if (on) void refit(wc)
  else {
    apply(wc, 'nav')
    sendFit(wc)
  }
}

/** 改这个网页所在网站在这一处（右栏 / 占满）的比例：dir 1 放大一档、-1 缩小一档、0 重置；同一处、同一网站开着的标签一起变 */
function stepSite(wc: WebContents, dir: 1 | -1 | 0, by: 'key' | 'ui') {
  const host = zoomHost(wc.getURL())
  if (!host) return
  const place = placeOf(wc)
  const mine = sites[place]
  const next = dir === 0 ? 1 : stepZoom(mine[host] ?? 1, dir)
  if (sameZoom(next, 1)) delete mine[host]
  else mine[host] = next
  save()
  for (const w of deps.ourWebviews())
    if (w === wc || (zoomHost(w.getURL()) === host && placeOf(w) === place)) {
      // 自己挑了网站的比例：适合宽度让位（不然开着时按了 ⌘+ 看不出变化）
      const f = fits.get(w.id)
      if (f?.on) Object.assign(f, { on: false, zoom: null, need: 0, host: null, tries: 0 })
      apply(w, w === wc ? by : 'nav')
      sendFit(w)
    }
}

/** 软件界面里当前有焦点的是不是一个网页（<webview> 元素，WebView.tsx 在上面记了 data-wc） */
const ACTIVE_WEBVIEW = `(() => { const a = document.activeElement; return a && a.tagName === 'WEBVIEW' && a.dataset.wc ? Number(a.dataset.wc) : null })()`

/**
 * 菜单「显示 › 放大 / 缩小 / 实际大小」（⌘+ / ⌘- / ⌘0，键在设置 › 快捷键里能改）：焦点在网页里缩这个网页（照 Chrome）；
 * 别处交给界面按鼠标所在的那一栏缩（task-7wj77）。白板、PDF 有焦点时自己接这三个键，到不了这里。
 */
export async function zoomCommand(dir: 1 | -1 | 0) {
  const w = deps.window()
  if (!w || w.isDestroyed()) return
  const id = (await w.webContents.executeJavaScript(ACTIVE_WEBVIEW).catch(() => null)) as number | null
  const page = typeof id === 'number' ? deps.ourWebview(id) : null
  if (page) return stepSite(page, dir, 'key')
  // 别处：鼠标在哪一栏就缩哪一栏（task-7wj77，renderer/pane-zoom.ts；鼠标在网页上缩网页、在白板 / PDF 上交给它们）。
  // 以前这里缩整个窗口（Electron 的 zoomIn），按栏缩以后不再整个窗口一起缩
  send('app:pane-zoom', dir)
}

// ---------------- 视觉缩放 ----------------

/** 网页里看得见的那一块（visualViewport）：倍数、左上角（文档坐标）、1 倍时多宽多高（CSS 像素） */
interface View {
  s: number
  l: number
  t: number
  vw: number
  vh: number
}
const READ_VIEW = `(() => { const v = visualViewport; return { s: v.scale, l: v.pageLeft, t: v.pageTop, vw: v.width * v.scale, vh: v.height * v.scale } })()`

/**
 * 把看得见的那一块的左上角挪到文档里的 (L, T)：网页自己的 scrollTo 只挪布局视口，挪不动放大后那一块；
 * 放一个和看得见那块一样大的隐形元素在 (L, T)，scrollIntoView 到左上角（两个视口一起挪），马上拿掉。
 * html 上的 scroll-padding（吸顶导航的网站常有）用反向的 scroll-margin 抵掉；挪到头了由网页自己夹住。回挪完以后的那一块
 */
const PLACE = (L: number, T: number) => `(() => {
  const v = visualViewport, d = document.documentElement, e = document.createElement('div')
  e.style.cssText = 'position:absolute;margin:0;padding:0;border:0;visibility:hidden;pointer-events:none;left:0;top:0;width:' + v.width + 'px;height:' + v.height + 'px'
  d.appendChild(e)
  const r = e.getBoundingClientRect(), cs = getComputedStyle(d)
  e.style.left = (${L} - (r.left + scrollX)) + 'px'
  e.style.top = (${T} - (r.top + scrollY)) + 'px'
  e.style.scrollMarginTop = -(parseFloat(cs.scrollPaddingTop) || 0) + 'px'
  e.style.scrollMarginLeft = -(parseFloat(cs.scrollPaddingLeft) || 0) + 'px'
  e.scrollIntoView({ block: 'start', inline: 'start', behavior: 'instant' })
  e.remove()
  return { s: v.scale, l: v.pageLeft, t: v.pageTop, vw: v.width * v.scale, vh: v.height * v.scale }
})()`

/**
 * 智能缩放找指针下面那一块（照 Chromium 的 ComputeBlockBound：从指着的元素往上找第一个不是行内的；
 * 图片、视频、画布这类整块要看全的就是它自己，照 Safari 高也要放得下）。x、y 是网页那一格里的点（1 倍时的 CSS 像素）
 */
const FIND_BLOCK = (x: number, y: number) => `(() => {
  const v = visualViewport
  const cx = v.offsetLeft + ${x} / v.scale, cy = v.offsetTop + ${y} / v.scale
  let el = document.elementFromPoint(cx, cy)
  const whole = /^(IMG|VIDEO|CANVAS|svg|PICTURE|IFRAME|EMBED|OBJECT)$/
  let fit = false
  while (el && el !== document.body && el !== document.documentElement) {
    if (whole.test(el.tagName)) { fit = true; break }
    const d = getComputedStyle(el).display
    if (d && !d.startsWith('inline') && d !== 'contents') break
    el = el.parentElement
  }
  const r = el && el !== document.body && el !== document.documentElement ? el.getBoundingClientRect() : null
  return {
    block: r && r.width > 0 && r.height > 0 ? { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height } : null,
    fit,
    at: { x: v.pageLeft + ${x} / v.scale, y: v.pageTop + ${y} / v.scale },
  }
})()`

/** 一个网页正在进行的视觉缩放：调试接口挂着（停手 400 毫秒后摘掉）、一次只跑一步、跑的时候来的捏合攒起来 */
interface Vis {
  c: Cdp
  idle: ReturnType<typeof setTimeout> | null
  busy: boolean
  /** 跑的时候又来的捏合：攒起来的倍数和最后的指针 */
  pending: { k: number; x: number; y: number } | null
  /** 上一次捏合以后看得见的那一块（同一次捏合里不用再读） */
  view: View | null
  /** 上一步要它去的倍数和左上角（没取整的）：网页把左上角取整到设备像素（2 倍屏 0.5 像素），同一次捏合里接着从这里算，不从取整后的算 */
  aim: View | null
  /** 上一次智能缩放放到的倍数（照 Chrome：还停在这个倍数时再点两下是缩回 1 倍） */
  smart: number | null
}
const vis = new Map<number, Vis>()
/** 智能缩放上次放到的倍数：调试接口摘掉了也要记着（换一页就忘，Chrome 也这样） */
const smartAt = new Map<number, number>()

function session(wc: WebContents): Vis | null {
  let v = vis.get(wc.id)
  if (!v) {
    let c: Cdp
    try {
      c = cdp(wc)
    } catch (e) {
      console.warn('[web-zoom] 视觉缩放用不了：', (e as Error).message)
      return null
    }
    v = { c, idle: null, busy: false, pending: null, view: null, aim: null, smart: smartAt.get(wc.id) ?? null }
    vis.set(wc.id, v)
  }
  if (v.idle) clearTimeout(v.idle)
  const me = v
  me.idle = setTimeout(() => {
    if (me.busy) return
    vis.delete(wc.id)
    if (!wc.isDestroyed()) me.c.done()
  }, 400)
  return v
}

const evalIn = async <T>(c: Cdp, expression: string): Promise<T> => {
  const r = await c.send<{ result: { value: T }; exceptionDetails?: { text: string } }>('Runtime.evaluate', { expression, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
  return r.result.value
}

/** 设倍数、挪到 (L, T)：两条命令连着发，网页按顺序做完再画下一帧，不会先闪一下左上角对齐 */
async function setView(c: Cdp, s: number, L: number, T: number): Promise<View> {
  void c.send('Emulation.setPageScaleFactor', { pageScaleFactor: s }).catch(() => undefined)
  return evalIn<View>(c, PLACE(L, T))
}

/** 指针在 <webview> 上的位置（软件界面的 CSS 像素）换成网页那一格里的 CSS 像素：网页自己有缩放（⌘+）时不一样 */
function toPage(wc: WebContents, x: number, y: number) {
  const host = deps.window()?.webContents
  const k = (host && !host.isDestroyed() ? host.getZoomFactor() : 1) / wc.getZoomFactor()
  return { x: x * k, y: y * k }
}

/**
 * 捏合一步：倍数乘 k，指针下面那一点不动。
 * 网页回来的左上角取整到了设备像素：每一步都从取整后的位置接着算的话，误差一步步攒下来，捏一次（四五十步）指针下面那一点漂出几个像素。
 * 所以同一次捏合里从上一步要的位置（v.aim）接着算；网页没挪到要的地方（挪到头被夹住了）差出 1 像素以上，才照网页实际的
 */
async function pinchStep(wc: WebContents, v: Vis, k: number, x: number, y: number, start: boolean) {
  const view = start || !v.view ? await evalIn<View>(v.c, READ_VIEW) : v.view
  const a = !start && v.aim
  const from = a && Math.abs(a.l - view.l) < 1 && Math.abs(a.t - view.t) < 1 && sameZoom(a.s, view.s) ? a : view
  const s = Math.min(PINCH_MAX, Math.max(PINCH_MIN, from.s * k))
  if (sameZoom(s, from.s)) return void (v.view = view)
  const p = toPage(wc, x, y)
  const dx = from.l + p.x / from.s
  const dy = from.t + p.y / from.s
  const l = dx - p.x / s
  const t = dy - p.y / s
  v.view = await setView(v.c, s, l, t)
  v.aim = { ...v.view, s, l, t }
}

/** 智能缩放：照 Safari 放到指针下那一块占满宽；照 Chrome 还停在上次智能缩放的倍数、或者算出来和现在一样时缩回 1 倍（以指针为中心） */
async function smartStep(wc: WebContents, v: Vis, x: number, y: number) {
  const p = toPage(wc, x, y)
  const view = await evalIn<View>(v.c, READ_VIEW)
  const found = await evalIn<{ block: Box | null; fit: boolean; at: { x: number; y: number } }>(v.c, FIND_BLOCK(p.x, p.y))
  const seen: Box = { x: view.l, y: view.t, w: view.vw / view.s, h: view.vh / view.s }
  let to = smartTarget(found.block, found.fit, seen, found.at, view.vw, view.vh)
  const stillAtLast = v.smart !== null && view.s > PINCH_MIN && Math.abs(view.s - v.smart) < 0.01
  if (stillAtLast || Math.abs(to.scale - view.s) < 0.01) to = { scale: PINCH_MIN, left: found.at.x - p.x / PINCH_MIN, top: found.at.y - p.y / PINCH_MIN }
  // 动画：看得见那一块的左上角和宽度按缓入缓出走 250 毫秒（Chrome 的双击缩放也是 250 毫秒）
  const w0 = view.vw / view.s
  const w1 = view.vw / to.scale
  const t0 = Date.now()
  let now = view
  for (;;) {
    const e = easeInOut(Math.min(1, (Date.now() - t0) / SMART_MS))
    const w = w0 + (w1 - w0) * e
    now = await setView(v.c, view.vw / w, view.l + (to.left - view.l) * e, view.t + (to.top - view.t) * e)
    if (e >= 1 || wc.isDestroyed()) break
    await new Promise((r) => setTimeout(r, 16))
  }
  v.view = now
  v.aim = null
  v.smart = to.scale > PINCH_MIN ? now.s : null
  if (v.smart === null) smartAt.delete(wc.id)
  else smartAt.set(wc.id, v.smart)
}

/** 系统设置 › 触控板（妙控鼠标）› 智能缩放开没开：关着时 macOS 本来就不发这个手势，这里再看一遍；读不到当开着 */
let smartPref: { on: boolean; at: number } | null = null
const readDefault = (domain: string, key: string) =>
  new Promise<string | null>((resolve) => execFile('/usr/bin/defaults', ['read', domain, key], { timeout: 1000 }, (err, out) => resolve(err ? null : out.trim())))
export async function smartZoomOn(): Promise<boolean> {
  // 测试里换成一个开关代替系统设置（e2e/web-zoom.spec.ts）
  if (E2E) return (globalThis as { cnSmartZoom?: boolean }).cnSmartZoom !== false
  if (smartPref && Date.now() - smartPref.at < 5000) return smartPref.on
  const vals = await Promise.all([
    readDefault('com.apple.AppleMultitouchTrackpad', 'TrackpadTwoFingerDoubleTapGesture'),
    readDefault('com.apple.driver.AppleBluetoothMultitouch.trackpad', 'TrackpadTwoFingerDoubleTapGesture'),
    readDefault('com.apple.driver.AppleBluetoothMultitouch.mouse', 'MouseOneFingerDoubleTapGesture'),
  ])
  const known = vals.filter((x): x is string => x !== null)
  const on = known.length === 0 || known.some((x) => x !== '0')
  smartPref = { on, at: Date.now() }
  return on
}

/** 界面接住的一下捏合 / 智能缩放（renderer/web/web-zoom.ts）：同一个网页一次只跑一步，跑的时候来的捏合攒成一步 */
async function onPinch(wc: WebContents, ev: PinchEvent) {
  if (ev.kind === 'smart' && !(await smartZoomOn())) return
  const v = session(wc)
  if (!v) return
  if (v.busy) {
    if (ev.kind === 'pinch') v.pending = { k: (v.pending?.k ?? 1) * ev.scale, x: ev.x, y: ev.y }
    return
  }
  v.busy = true
  try {
    if (ev.kind === 'smart') await smartStep(wc, v, ev.x, ev.y)
    else {
      await pinchStep(wc, v, ev.scale, ev.x, ev.y, ev.start)
      while (v.pending && !wc.isDestroyed()) {
        const p = v.pending
        v.pending = null
        await pinchStep(wc, v, p.k, p.x, p.y, false)
      }
    }
  } catch (e) {
    // 网页正在换页、关了：这一下不算
    if (!wc.isDestroyed()) console.warn('[web-zoom] 视觉缩放没成：', (e as Error).message)
    v.view = null
    v.aim = null
  } finally {
    v.busy = false
    session(wc)
  }
  // 测试读：最后一次视觉缩放做完了
  if (E2E) (globalThis as { cnPinchDone?: number }).cnPinchDone = Date.now()
}

// ---------------- 接上 ----------------

export function setupWebZoom(d: Deps) {
  deps = d
  load()
  // 两指轻点两下在网页以外（各栏、白板、PDF，task-7wj77）也照系统设置里的智能缩放开关
  ipcMain.handle('app:smart-zoom-on', () => smartZoomOn())
  ipcMain.handle('web:zoom', (_e, id: unknown) => {
    const wc = typeof id === 'number' ? deps.ourWebview(id) : null
    return wc ? siteOf(wc) : 1
  })
  ipcMain.handle('web:zoom-set', (_e, id: unknown, op: unknown) => {
    const wc = typeof id === 'number' ? deps.ourWebview(id) : null
    if (wc && (op === 'in' || op === 'out' || op === 'reset')) stepSite(wc, op === 'in' ? 1 : op === 'out' ? -1 : 0, 'ui')
  })
  // 网页在右栏还是占满（中间开成一页、浮窗）：界面报，换了一处照那一处的比例
  ipcMain.on('web:zoom-place', (_e, ids: unknown, place: unknown) => {
    if (!Array.isArray(ids) || (place !== 'side' && place !== 'wide')) return
    for (const id of ids) {
      const wc = typeof id === 'number' ? deps.ourWebview(id) : null
      if (!wc || placeOf(wc) === place) continue
      places.set(wc.id, place)
      // 适合宽度按新的一处的比例重算
      const f = fits.get(wc.id)
      if (f?.on) f.zoom = null
      apply(wc, 'nav')
      if (f?.on) void refit(wc)
      sendFit(wc)
    }
  })
  ipcMain.handle('web:fit', (_e, id: unknown) => {
    const wc = typeof id === 'number' ? deps.ourWebview(id) : null
    if (wc) sendFit(wc, true)
  })
  ipcMain.handle('web:fit-set', (_e, id: unknown, on: unknown) => {
    const wc = typeof id === 'number' ? deps.ourWebview(id) : null
    if (wc && typeof on === 'boolean') setFit(wc, on)
  })
  // 网页报的宽度（preload/webview-fit.ts）：只认我们窗口里的网页
  ipcMain.on('web:overflow', (e, r: unknown) => {
    const wc = deps.ourWebview(e.sender.id)
    const v = r as Partial<NonNullable<Fit['r']>> | null
    if (!wc || !v || ![v.cw, v.sw, v.dpr].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0) || typeof v.scroll !== 'boolean') return
    const f = fitOf(wc)
    f.r = { cw: v.cw!, sw: v.sw!, scroll: v.scroll, dpr: v.dpr! || 1 }
    if (f.on) void refit(wc)
    sendFit(wc)
  })
  ipcMain.on('web:pinch', (_e, id: unknown, ev: unknown) => {
    const wc = typeof id === 'number' ? deps.ourWebview(id) : null
    const e = ev as Partial<PinchEvent> | null
    if (!wc || !e || typeof e.x !== 'number' || typeof e.y !== 'number' || !Number.isFinite(e.x) || !Number.isFinite(e.y)) return
    if (e.kind === 'smart') void onPinch(wc, { kind: 'smart', x: e.x, y: e.y })
    else if (e.kind === 'pinch' && typeof e.scale === 'number' && Number.isFinite(e.scale) && e.scale > 0) void onPinch(wc, { kind: 'pinch', scale: e.scale, x: e.x, y: e.y, start: e.start === true })
  })
  app.on('will-quit', () => {
    for (const [id, v] of vis) {
      if (v.idle) clearTimeout(v.idle)
      const wc = allWebContents.fromId(id)
      if (wc && !wc.isDestroyed()) v.c.done()
    }
    vis.clear()
  })
}

/** 新挂上的网页（did-attach-webview，web/index.ts 的 attachWebview 调）：开视觉缩放、换页时用那个网站的比例 */
export function attachZoom(wc: WebContents, win: BrowserWindow) {
  // 网页的视觉缩放上下限 1 到 3 倍（不然设不上倍数）。Electron 45 会把同样的上下限给软件界面那一页，紧接着改回 1：软件界面永远不跟着捏合缩
  void wc.setVisualZoomLevelLimits(PINCH_MIN, PINCH_MAX).catch(() => undefined)
  void win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => undefined)
  wc.on('did-navigate', () => {
    smartAt.delete(wc.id)
    // 适合宽度：同一网站里换页接着开着（按新的一页重新量），去了别的网站关掉
    const f = fits.get(wc.id)
    if (f) {
      f.r = null
      if (f.on && f.host !== zoomHost(wc.getURL())) Object.assign(f, { on: false, zoom: null, need: 0, host: null, tries: 0 })
      else if (f.on) Object.assign(f, { need: 0, tries: 0 })
    }
    apply(wc, 'nav')
    sendFit(wc)
  })
  wc.once('destroyed', () => {
    smartAt.delete(wc.id)
    fits.delete(wc.id)
    sentFit.delete(wc.id)
    places.delete(wc.id)
    const v = vis.get(wc.id)
    if (v?.idle) clearTimeout(v.idle)
    vis.delete(wc.id)
  })
}
