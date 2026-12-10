/**
 * chrome.idle（developer.chrome.com/docs/extensions/reference/api/idle）：电脑空闲、锁屏了没有，用 Electron 的 powerMonitor 问系统。
 * queryState(秒) 照给的秒数判断；setDetectionInterval 每个插件自己一个（默认 60 秒，最少 15 秒）；
 * onStateChanged：要了 idle 权限的插件加载着时每 5 秒看一次，锁屏、解锁时马上看，变了才发给那个插件。
 * 没有的：getAutoLockDelay 只有 ChromeOS 有，这里也不给（和 Mac 上的 Chrome 一样）。
 */
import { powerMonitor } from 'electron'
import type { EmitTo, Register } from './index'

export type IdleState = 'active' | 'idle' | 'locked'

/** 系统说的 → Chrome 的三种（系统说不清时当 active）。纯函数，单元测试直接用 */
export function idleState(system: string): IdleState {
  return system === 'idle' || system === 'locked' ? system : 'active'
}

export const clampInterval = (s: unknown): number => (typeof s === 'number' && Number.isFinite(s) ? Math.max(15, Math.floor(s)) : 60)

const POLL_MS = 5000

export class IdleApi {
  private interval = new Map<string, number>()
  private last = new Map<string, IdleState>()
  private timer: NodeJS.Timeout | null = null
  private hooked = false

  constructor(
    private extensions: () => string[],
    private emitTo: EmitTo,
  ) {}

  register(handle: Register) {
    handle('idle.queryState', (_c, s) => idleState(powerMonitor.getSystemIdleState(clampInterval(s))))
    handle('idle.setDetectionInterval', ({ extId }, s) => {
      this.interval.set(extId, clampInterval(s))
    })
    // 插件挂了 onStateChanged（预加载告诉的）才开始看
    handle('idle.watch', () => this.start())
  }

  private start() {
    if (this.timer) return
    this.timer = setInterval(() => this.check(), POLL_MS)
    this.timer.unref?.()
    if (this.hooked) return
    this.hooked = true
    powerMonitor.on('lock-screen', () => this.check())
    powerMonitor.on('unlock-screen', () => this.check())
  }

  /** 每个要了 idle 权限的插件按它自己的秒数看一次，变了才发；一个都没有了就停 */
  private check() {
    const ids = this.extensions()
    if (!ids.length) {
      if (this.timer) clearInterval(this.timer)
      this.timer = null
      return
    }
    for (const id of ids) {
      const now = idleState(powerMonitor.getSystemIdleState(this.interval.get(id) ?? 60))
      const prev = this.last.get(id) ?? 'active'
      this.last.set(id, now)
      if (now !== prev) this.emitTo(id, 'idle.onStateChanged', now)
    }
  }
}
