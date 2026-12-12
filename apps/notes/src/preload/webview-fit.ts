/**
 * 网页比它那一格宽、出横向滚动条时告诉主进程（task-2avo0「适合宽度」，主进程那半在 main/web/zoom.ts）：
 * 报这一页的可见宽度（不算竖滚动条）、整页的宽度、能不能横着滚（html / body 写了 overflow-x: hidden 的不算出滚动条），
 * 还有现在的 devicePixelRatio（网页缩放会改它，主进程拿它换算这一格在屏幕上有多宽，不怕报晚了）。
 * 版面变了（这一格变宽变窄、网页长出新东西、缩放变了）停 150 毫秒报一次，和上次一样的不报。只在最外层那一页、http(s) 网页里做。
 */
import { ipcRenderer } from 'electron'

const isPage = /^https?:$/.test(location.protocol) && window.top === window

let last = ''
let timer: ReturnType<typeof setTimeout> | null = null

function measure() {
  timer = null
  const d = document.documentElement
  if (!d) return
  const cs = getComputedStyle(d)
  // html 的 overflow 是 visible 时，body 的那个交给整个窗口（CSS 的规矩），看 body 的
  const ox = cs.overflowX === 'visible' && document.body ? getComputedStyle(document.body).overflowX : cs.overflowX
  const r = { cw: d.clientWidth, sw: d.scrollWidth, scroll: ox !== 'hidden' && ox !== 'clip', dpr: devicePixelRatio }
  const key = `${r.cw}|${r.sw}|${r.scroll}|${r.dpr}`
  if (key === last) return
  last = key
  ipcRenderer.send('web:overflow', r)
}

const soon = () => {
  if (!timer) timer = setTimeout(measure, 150)
}

if (isPage) {
  const ro = new ResizeObserver(soon)
  const watch = () => {
    ro.observe(document.documentElement)
    if (document.body) ro.observe(document.body)
    soon()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch, { once: true })
  else watch()
  addEventListener('resize', soon)
  addEventListener('load', soon)
  // 只加宽不加高的东西（一排按钮渲染出来）ResizeObserver 看不见：每 2 秒再量一次（和上次一样不报）
  setInterval(soon, 2000)
}
