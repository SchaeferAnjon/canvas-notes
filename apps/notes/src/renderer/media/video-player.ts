/**
 * 文档、白板里的本地视频怎么放（task-va5o6，iPad 版照同一条，规则本身在 @cn/format 的 playsAsLoop）：
 * - 没有音轨、不超过 60 秒的当动图：自动播放、静音、循环，平时不露控制条，鼠标停在上面才出；滚出屏幕就停，滚回来接着放。
 *   GIF 转出来的 MP4 就是这种，看着和原来的 GIF 一样，笔记里不用另加记号。
 * - 别的当视频：不自动播放，露控制条（播放 / 暂停、进度、声音、全屏），点了才放。
 * 读完文件头（loadedmetadata）才知道是哪种，之前 data-mode="wait"。文档（md-widgets.ts）、白板卡（doc-board/cards.tsx）、看大图（PropsAttach.tsx）都走这里。
 * 有没有声音读 video.audioTracks（主窗口开了 Chromium 的 AudioVideoTracks，main/index.ts）。
 */
import { playsAsLoop } from '@cn/format'

export type VideoMode = 'loop' | 'video'

/** 读完文件头以后：照哪种放。读不出有没有声音时当有声音（当视频放，不自己出声） */
export function videoMode(v: HTMLVideoElement): VideoMode {
  const tracks = (v as HTMLVideoElement & { audioTracks?: { length: number } }).audioTracks
  return playsAsLoop({ hasAudio: tracks ? tracks.length > 0 : true, seconds: v.duration }) ? 'loop' : 'video'
}

/**
 * 接上播放规则；返回拆掉的函数（白板卡卸下时调）。onOpen：当动图放的那种点一下做什么（文档里是看大图，同点图）
 */
export function wireVideo(v: HTMLVideoElement, opts: { onOpen?(): void } = {}): () => void {
  v.preload = 'metadata'
  v.playsInline = true
  v.muted = true
  v.dataset.mode = 'wait'
  v.setAttribute('controlslist', 'nodownload noremoteplayback')
  v.disableRemotePlayback = true
  let seen = false
  const io = new IntersectionObserver((es) => {
    seen = es[es.length - 1]!.isIntersecting
    if (v.dataset.mode !== 'loop') return
    if (seen) void v.play().catch(() => {})
    else v.pause()
  })
  const meta = () => {
    const m = videoMode(v)
    v.dataset.mode = m
    if (m === 'loop') {
      v.muted = true
      v.loop = true
      v.controls = v.matches(':hover')
      if (seen) void v.play().catch(() => {})
    } else {
      v.loop = false
      v.muted = false
      v.controls = true
    }
  }
  const enter = () => v.dataset.mode === 'loop' && (v.controls = true)
  const leave = () => v.dataset.mode === 'loop' && (v.controls = false)
  // 当动图放的：点画面（不是点悬停时出来的控制条）同点图
  const click = (e: MouseEvent) => {
    if (v.dataset.mode !== 'loop' || !opts.onOpen || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
    const r = v.getBoundingClientRect()
    if (e.clientY > r.bottom - CONTROLS_H) return
    e.preventDefault()
    opts.onOpen()
  }
  v.addEventListener('loadedmetadata', meta)
  v.addEventListener('mouseenter', enter)
  v.addEventListener('mouseleave', leave)
  v.addEventListener('click', click)
  io.observe(v)
  if (v.readyState >= HTMLMediaElement.HAVE_METADATA) meta()
  return () => {
    io.disconnect()
    v.removeEventListener('loadedmetadata', meta)
    v.removeEventListener('mouseenter', enter)
    v.removeEventListener('mouseleave', leave)
    v.removeEventListener('click', click)
  }
}

/** Chromium 自带控制条的高（点在这一截里的交给控制条） */
const CONTROLS_H = 40
