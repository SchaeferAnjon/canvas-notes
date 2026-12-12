/**
 * 扩展程序放进网页的脚本（Chrome 的隔离世界，网页的脚本碰不到；要用时后台才放进来）：
 * - 抽正文：preload/page-extract.ts 的 extract（和右栏网页整页剪藏同一份 Readability + Turndown 规则）；
 * - 选中的一段：webview-md.ts 的 rangeToMd、webview-head.ts 的 headAbove（和右栏网页 ⌘S 剪一段一样）；
 * - 网页上标出剪过、划过的那几段：preload/webview-marks.ts 原样（electron 换成 electron-shim.ts）；
 * - 框选截图的框（样子同右栏网页的框选：紫色细框、淡紫底）、视频那一刻、网页上一句提示。
 */
import '../preload/webview-marks'
import { extract, setClipOpt } from '../preload/page-extract'
import { headAbove } from '../preload/webview-head'
import { rangeToMd } from '../preload/webview-md'
import { chrome } from './chrome'
import { emit, setHostSink } from './electron-shim'
import type { ToPage, VideoInfo } from './msg'
import { langReady, t } from './t'

const g = globalThis as { __cnExt?: boolean }

// ---------------------------------------------------------------- 选中的一段

function selection() {
  const s = window.getSelection()
  if (!s || s.isCollapsed || !s.rangeCount) return null
  const range = s.getRangeAt(0)
  // 和右栏网页一样：text 是平铺的字（回到这一段的链接、找回那一段用），md 带公式、代码块
  const text = rangeToMd(range, true, true)
  if (!text.trim()) return null
  const md = rangeToMd(range, true) || text
  const head = headAbove(range.startContainer)
  return { text, ...(md !== text ? { md } : {}), ...(head ? { head } : {}), url: location.href, title: document.title }
}

// ---------------------------------------------------------------- 一层 shadow DOM：框选的框、提示

let root: ShadowRoot | null = null
function layer(): ShadowRoot {
  if (root) return root
  const host = document.createElement('div')
  host.id = 'cn-ext-host'
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none'
  root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>
    .fr{position:fixed;display:none;border:1.5px solid #9a48ad;background:rgba(154,72,173,.12);border-radius:3px}
    .cover{position:fixed;inset:0;cursor:crosshair;pointer-events:auto;display:none}
    .tip{position:fixed;left:50%;top:14px;transform:translateX(-50%);display:none;padding:7px 12px;border-radius:8px;background:rgba(28,28,30,.92);color:#fff;
      font:500 13px/1.4 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);white-space:nowrap}
  </style><div class="cover"></div><div class="fr"></div><div class="tip" role="status"></div>`
  document.documentElement.appendChild(host)
  return root
}

let tipTimer: ReturnType<typeof setTimeout> | undefined
function tip(text: string, ms = 2400) {
  const el = layer().querySelector<HTMLElement>('.tip')!
  el.textContent = text
  el.style.display = 'block'
  clearTimeout(tipTimer)
  if (ms) tipTimer = setTimeout(() => (el.style.display = 'none'), ms)
}

/** 框选：拖一块（盖一层透明的，网页收不到这次拖），Esc 取消；框先收掉再交回去（截图里不带框） */
function pickBox(): Promise<{ rect: { x: number; y: number; w: number; h: number }; dpr: number } | null> {
  const r = layer()
  const cover = r.querySelector<HTMLElement>('.cover')!
  const fr = r.querySelector<HTMLElement>('.fr')!
  cover.style.display = 'block'
  tip(t('在网页上框选截图区域 · Esc 取消'), 0)
  return new Promise((resolve) => {
    let start: { x: number; y: number } | null = null
    const done = (v: { rect: { x: number; y: number; w: number; h: number }; dpr: number } | null) => {
      cover.style.display = 'none'
      fr.style.display = 'none'
      r.querySelector<HTMLElement>('.tip')!.style.display = 'none'
      cover.onpointerdown = cover.onpointermove = cover.onpointerup = null
      window.removeEventListener('keydown', esc, true)
      // 等框、提示从画面上收掉再截
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => resolve(v), 60)))
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      done(null)
    }
    window.addEventListener('keydown', esc, true)
    cover.onpointerdown = (e) => {
      start = { x: e.clientX, y: e.clientY }
      cover.setPointerCapture(e.pointerId)
    }
    cover.onpointermove = (e) => {
      if (!start) return
      fr.style.display = 'block'
      fr.style.left = `${Math.min(start.x, e.clientX)}px`
      fr.style.top = `${Math.min(start.y, e.clientY)}px`
      fr.style.width = `${Math.abs(e.clientX - start.x)}px`
      fr.style.height = `${Math.abs(e.clientY - start.y)}px`
    }
    cover.onpointerup = (e) => {
      if (!start) return
      const w = Math.abs(e.clientX - start.x)
      const h = Math.abs(e.clientY - start.y)
      // 太小的当没拖（同右栏网页：14 以下不算）
      if (w < 14 || h < 14) {
        start = null
        fr.style.display = 'none'
        return
      }
      done({ rect: { x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY), w, h }, dpr: devicePixelRatio })
    }
  })
}

// ---------------------------------------------------------------- 视频

/** 网页上最大的那个视频（YouTube、B 站的播放器） */
function mainVideo(): HTMLVideoElement | null {
  const vs = [...document.querySelectorAll('video')].filter((v) => v.videoWidth)
  return vs.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] ?? null
}

/** 视频的标题：网页写的 og:title、播放页的大标题，都没有用网页标题 */
function videoTitle(): string {
  const og = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content
  const h1 = document.querySelector('h1 yt-formatted-string, h1.video-title, h1')?.textContent
  return (og || h1 || document.title)
    .replace(/\s+-\s+YouTube$/i, '')
    .replace(/_哔哩哔哩_bilibili$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 这一刻：第几秒、那一帧（长边 1280、JPEG 0.82，和视频栏截的一样；视频跨域画不出来时交给后台截屏幕上那一块） */
function videoNow(): VideoInfo | { error: string } {
  const v = mainVideo()
  if (!v) return { error: t('网页里没有正在播放的视频') }
  const r = v.getBoundingClientRect()
  let frame: string | null = null
  try {
    const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * k)
    c.height = Math.round(v.videoHeight * k)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    frame = c.toDataURL('image/jpeg', 0.82)
  } catch {
    frame = null
  }
  return { t: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : 0, title: videoTitle(), rect: { x: r.x, y: r.y, w: r.width, h: r.height }, dpr: devicePixelRatio, frame }
}

// ---------------------------------------------------------------- 后台说的话

async function handle(m: ToPage): Promise<unknown> {
  await langReady
  switch (m.op) {
    case 'extract':
      setClipOpt(() => m.opt)
      try {
        return extract()
      } catch (e) {
        return { error: t('网页正文抽不出来：{why}', { why: (e as Error).message }) }
      }
    case 'sel':
      return selection()
    case 'box':
      return pickBox()
    case 'video':
      return videoNow()
    case 'marks':
      emit('cn:marks', { marks: m.marks, color: m.color })
      return null
    case 'fetch': {
      // 只取这个网站自己的网址（课程目录的接口）：带着这个网站在 Chrome 里的登录，和网页自己发的请求一样；取不到是空的
      const u = new URL(m.url, location.href)
      if (u.origin !== location.origin) return ''
      const r = await fetch(u, { credentials: 'include', signal: AbortSignal.timeout(20_000) }).catch(() => null)
      return r?.ok ? (await r.text()).slice(0, 8_000_000) : ''
    }
    case 'toast':
      tip(m.text)
      return null
  }
}

if (!g.__cnExt) {
  g.__cnExt = true
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    handle(msg as ToPage).then(reply, (e: Error) => reply({ error: e.message }))
    return true
  })
  // 网页上点了小标：交给后台，在画布笔记里打开那一篇
  setHostSink((channel, args) => {
    if (channel === 'cn:mark') void chrome.runtime.sendMessage({ op: 'mark', ids: args[0] })
  })
}
