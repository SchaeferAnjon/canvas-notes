/**
 * 闪烁记录（task-47ku6）的界面这头：盯着会让一整块重画的几种「来回」，各报一行给主进程记进 main.log（[flicker]）。
 * - zero-width：哪个 ResizeObserver 盯着的元素宽度读到 0、一秒内又回来（按宽度切排版的地方会跟着来回切，wiki 坑 side-collapsed）。
 *   全软件 55 处 ResizeObserver 不一处处改：开头把 window.ResizeObserver 换成先看一眼宽度再交给原来回调的那个。
 * - view-hidden：主窗口 document 一秒内 hidden 又 visible（网页那头在 preload/webview.ts 看自己的）。
 * - theme-flip：<html> 上的主题几项变了、一秒内又变回来。
 * - remount：窗口根（#root 下面）、右栏几样内容（.win > .dview）、中间栏（main.center）被卸下、同一批里又挂上一样的一块。
 * - ro-loop：Chromium 报 ResizeObserver loop 时，这一帧回调过的观察器是哪几个（回调名 @ 建它的那一行）。
 * 只报哪一块（标签名和类名）、多久，不报笔记和网页内容。
 */
import { AwayWatch, type FlickerKind, secs, ValueFlip } from '../../shared/flicker'

const send = (kind: FlickerKind, detail: string) => window.cnCrash?.flicker?.(kind, detail)

/** 一块是谁：div.wbody、main.center…（只写第一个类名：后面的多是 narrow、on 这种跟着状态变的，同一块要写成同一个名字） */
export function describe(el: Element): string {
  const cls = el.classList[0] ?? ''
  const view = (el.closest('[data-view]') as HTMLElement | null)?.dataset.view
  const area = view ? `（${view} 栏）` : el.closest('main.center') ? '（中间栏）' : ''
  return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${area}`
}

function watchWidths() {
  const Native = window.ResizeObserver
  if (!Native || (Native as { cnFlicker?: boolean }).cnFlicker) return
  const seen = new WeakMap<Element, AwayWatch>()
  // 一块 0 宽时里面盯着的几块也一起 0 宽：同一会儿（200 毫秒）里的合成一行，最外面那块写在最前
  let batch: { el: Element; ms: number }[] = []
  let timer = 0
  const flush = () => {
    timer = 0
    const outer = batch.filter((b) => !batch.some((o) => o.el !== b.el && o.el.contains(b.el)))
    const names = [...new Set(outer.map((b) => describe(b.el)))]
    const ms = Math.max(...batch.map((b) => b.ms))
    batch = []
    send('zero-width', `${names.slice(0, 3).join('、')}${names.length > 3 ? ` 等 ${names.length} 块` : ''} 宽度读到 0、${secs(ms)}后回来`)
  }
  // 这一帧回调过的观察器（ResizeObserver loop 时记是哪几个）：下一帧清掉。建观察器时只留下调用栈（不格式化），
  // 真出了 loop 才算是哪一行：格式化调用栈要把 9 MB 的包换算成行号，启动时几十个观察器每个都算一遍会拖慢开软件（0.5.26 发版量到）
  let fired: (() => string)[] = []
  let clear = 0
  window.addEventListener('error', (e) => {
    if (!/ResizeObserver loop/.test(e.message)) return
    const n = new Map<string, number>()
    for (const site of fired) {
      const f = site()
      n.set(f, (n.get(f) ?? 0) + 1)
    }
    const top = [...n].sort((a, b) => b[1] - a[1]).slice(0, 4)
    send('ro-loop', `${top.map(([f, k]) => `${f} ×${k}`).join('、') || '（这一帧没有回调）'}`)
  })
  class Watched extends Native {
    static cnFlicker = true
    constructor(cb: ResizeObserverCallback) {
      const made = new Error()
      let name: string | undefined
      const site = () => (name ??= siteOf(cb, made.stack))
      super((entries, obs) => {
        fired.push(site)
        if (!clear) clear = requestAnimationFrame(() => ((fired = []), (clear = 0)))
        for (const e of entries) {
          let w = seen.get(e.target)
          if (!w) seen.set(e.target, (w = new AwayWatch()))
          const ms = w.see(e.contentRect.width === 0)
          if (ms === null) continue
          batch.push({ el: e.target, ms })
          if (!timer) timer = window.setTimeout(flush, 200)
        }
        cb(entries, obs)
      })
    }
  }
  window.ResizeObserver = Watched
}

/** 一个观察器是谁：回调的名字（measure、fit…）@ 建它的那一行（打包后的文件名:行，同版本的包里对得回源码） */
export function siteOf(cb: (...a: never[]) => unknown, stack: string | undefined): string {
  const at = (stack ?? '')
    .split('\n')
    .slice(1)
    // 第一层是这里的 Watched（打包后和别的在同一个文件里）：跳过
    .filter((l) => !/\bWatched\b/.test(l))
    .map((l) => /([^/\s()]+\.js):(\d+):\d+\)?$/.exec(l.trim()))
    .find(Boolean)
  return `${cb.name || '匿名'}${at ? `@${at[1]}:${at[2]}` : ''}`
}

function watchVisibility() {
  const w = new AwayWatch()
  w.see(document.visibilityState === 'hidden')
  document.addEventListener('visibilitychange', () => {
    const ms = w.see(document.visibilityState === 'hidden')
    if (ms !== null) send('view-hidden', `主窗口被隐藏、${secs(ms)}后又显示`)
  })
}

/** 主题在 <html> 上的几项（skin.ts applySkin、@cn/design 的 wall.ts） */
const THEME_ATTRS = ['data-skin', 'data-tone', 'data-frame', 'data-winbg', 'data-glass', 'data-wallmix', 'data-wallmove']

function watchTheme() {
  const r = document.documentElement
  const flips = new Map<string, ValueFlip<string | null>>()
  for (const a of THEME_ATTRS) flips.set(a, new ValueFlip(r.getAttribute(a)))
  new MutationObserver((list) => {
    for (const m of list) {
      const a = m.attributeName!
      const f = flips.get(a)!.see(r.getAttribute(a))
      if (f) send('theme-flip', `<html ${a}> ${f.from ?? '无'} → ${f.via ?? '无'} → ${f.from ?? '无'}，${secs(f.ms)}`)
    }
  }).observe(r, { attributes: true, attributeFilter: THEME_ATTRS })
}

/** 这几处下面一层是大块：同一批变动里卸下一块、又挂上同样（标签名 + 类名）的一块，就是整块重挂 */
const REMOUNT_HOSTS = ['#root', '#root > *', '.win', '.win > .dview', 'main.center']

/** 一批变动里有没有「卸下又挂上同样一块」：回那几块是谁 */
export function remounted(list: readonly Pick<MutationRecord, 'addedNodes' | 'removedNodes'>[]): string[] {
  // 带 data-tab 的（中间每个标签一格 .cslot）连标签一起比：换掉预览标签是换了一格内容，不算整块重挂（task-b1xpz：用户日志里那几行 cslot 是这个）
  const key = (n: Node) => (n instanceof Element ? `${n.tagName}.${[...n.classList].sort().join('.')}${n.getAttribute('data-tab') ? `#${n.getAttribute('data-tab')}` : ''}` : null)
  const gone = new Map<string, Element>()
  for (const m of list) for (const n of m.removedNodes) if (key(n)) gone.set(key(n)!, n as Element)
  const out: string[] = []
  for (const m of list)
    for (const n of m.addedNodes) {
      const k = key(n)
      if (!k || !gone.has(k)) continue
      gone.delete(k)
      // 弹层、提示这种小东西不算：只看挂上去以后够大的一块
      const r = (n as Element).getBoundingClientRect()
      if (r.width * r.height >= 200 * 200) out.push(describe(n as Element))
    }
  return out
}

function watchRemounts() {
  const mo = new MutationObserver((list) => {
    for (const what of remounted(list)) send('remount', `${what} 整块卸下又挂上`)
  })
  const watched = new WeakSet<Element>()
  const scan = () => {
    for (const sel of REMOUNT_HOSTS)
      for (const el of document.querySelectorAll(sel))
        if (!watched.has(el)) {
          watched.add(el)
          mo.observe(el, { childList: true })
        }
  }
  scan()
  // 书桌、各栏是后挂上的：隔一会儿看一眼有没有新的一块要盯（querySelectorAll 几个选择器，很便宜）
  setInterval(scan, 2000)
}

/** 开头调一次（main.tsx，第一次画之前） */
export function installFlickerWatch() {
  if (!window.cnCrash?.flicker) return
  watchWidths()
  watchVisibility()
  watchTheme()
  watchRemounts()
}
