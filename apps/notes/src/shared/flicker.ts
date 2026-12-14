/**
 * 闪烁记录（task-47ku6，用户「软件有时候会突然闪烁一下」）：会让窗口里一整块重画、变色的几种事，各在 main.log 记一行带时间的
 * `[flicker] <哪一种> <说明>`。用户说「刚才闪了一下」时，对一下那一刻有没有记录，就知道是哪一种。
 * 平常用一天应该一行都没有（几十行以内）：每种只在「来回」时记（藏起来又露出来、0 宽又回来），同一处 10 秒内只记一次，一分钟最多 30 行。
 * 这里是不碰 Electron、不碰 DOM 的部分（界面、网页预加载、主进程共用，能单独测）。
 */

export type FlickerKind =
  /** 网页（webview）或主窗口被藏起来又露出来（document.visibilityState 一秒内 hidden → visible） */
  | 'view-hidden'
  /** 网页进程没了（崩了、被系统杀了），那一栏先白再重画；主窗口的另有 [render-process-gone] 一行 */
  | 'render-gone'
  /** 网页或主窗口整页重新载入 */
  | 'reload'
  /** 网页（<webview>）从页面上拿下来又放回去：Chromium 会给它换一个网页、从头载入 */
  | 'webview-reattach'
  /** 一整块界面（窗口根、一栏）被卸下又挂上同样的一块：整块重画 */
  | 'remount'
  /** <html> 上的主题（data-skin、data-tone、data-winbg…）变了又变回来 */
  | 'theme-flip'
  /** 按宽度排版的地方（ResizeObserver）读到 0 宽、一秒内又回来 */
  | 'zero-width'
  /** 布局观察器来回（Chromium 报 ResizeObserver loop：量尺寸、改尺寸、又量，一帧里没量完）：记这一帧回调过的是哪几个（task-b1xpz） */
  | 'ro-loop'

export const FLICKER_KINDS: readonly FlickerKind[] = ['view-hidden', 'render-gone', 'reload', 'webview-reattach', 'remount', 'theme-flip', 'zero-width', 'ro-loop']

/** 「来回」算在多久以内（毫秒） */
export const FLIP_MS = 1000

/** 界面、网页报给主进程的一条：说明只写哪一块、多久，不写笔记和网页内容 */
export function checkFlickerNote(kind: unknown, detail: unknown): { kind: FlickerKind; detail: string } | null {
  if (!FLICKER_KINDS.includes(kind as FlickerKind) || typeof detail !== 'string') return null
  return { kind: kind as FlickerKind, detail: detail.replace(/\s+/g, ' ').slice(0, 200) }
}

/**
 * 盯一个「离开正常又回来」的状态（宽度是 0、网页被藏起来）：正常 → 离开时记下时间，FLIP_MS 以内回到正常时 see 回用了多少毫秒，不然回 null。
 * 第一次读到的就是「离开」（还没排版好时宽 0）不算：要先正常过
 */
export class AwayWatch {
  private state: boolean | null = null
  private awayAt: number | null = null
  constructor(private readonly now: () => number = Date.now) {}

  see(away: boolean): number | null {
    const prev = this.state
    this.state = away
    if (prev === null || prev === away) return null
    const t = this.now()
    if (away) {
      this.awayAt = t
      return null
    }
    const at = this.awayAt
    this.awayAt = null
    return at !== null && t - at <= FLIP_MS ? t - at : null
  }
}

/** 盯一个值（主题）：变了以后 FLIP_MS 以内又变回变之前那个值，see 回这一趟（原来的、中间那个、多久），不然回 null */
export class ValueFlip<T> {
  private change: { from: T; to: T; at: number } | null = null
  constructor(
    private last: T,
    private readonly now: () => number = Date.now,
  ) {}

  see(v: T): { from: T; via: T; ms: number } | null {
    const prev = this.last
    if (Object.is(prev, v)) return null
    this.last = v
    const t = this.now()
    const c = this.change
    if (c && Object.is(c.to, prev) && Object.is(c.from, v) && t - c.at <= FLIP_MS) {
      this.change = null
      return { from: v, via: prev, ms: t - c.at }
    }
    this.change = { from: prev, to: v, at: t }
    return null
  }
}

/** 一段多少秒，给人看：0.18 秒 */
export const secs = (ms: number) => `${Number((Math.max(0, ms) / 1000).toFixed(2))} 秒`

/**
 * 主进程写之前过一道：同一种、同一处（说明的第一截）10 秒内只写一次（压下来的次数写在下一次那一行后面），一分钟最多 30 行。
 * write 是真写 main.log 的那个（RollingLog.write('flicker', …)）
 */
export class FlickerGate {
  private lastAt = new Map<string, number>()
  private held = new Map<string, number>()
  private minute = -1
  private count = 0
  constructor(
    private readonly write: (text: string) => void,
    private readonly now: () => number = Date.now,
    private readonly sameMs = 10_000,
    private readonly perMinute = 30,
  ) {}

  note(kind: FlickerKind, detail: string) {
    const t = this.now()
    // 同一处：同一种、说明的第一截（哪一块：main.center、网页、<html）一样
    const key = `${kind} ${detail.split(/[ 、，]/)[0]}`
    const last = this.lastAt.get(key)
    if (last !== undefined && t - last < this.sameMs) {
      this.held.set(key, (this.held.get(key) ?? 0) + 1)
      return
    }
    const m = Math.floor(t / 60_000)
    if (m !== this.minute) {
      this.minute = m
      this.count = 0
    }
    if (this.count >= this.perMinute) return
    this.count++
    this.lastAt.set(key, t)
    const more = this.held.get(key)
    this.held.delete(key)
    this.write(`${kind} ${detail}${more ? `（前 10 秒里还有 ${more} 次）` : ''}`)
  }
}
