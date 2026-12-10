/**
 * chrome.alarms（developer.chrome.com/docs/extensions/reference/api/alarms）：插件的定时器，到点发 onAlarm 给它（后台没在跑就叫醒）。
 * 存在 <userData>/web/ext-api/alarms.json，重开软件还在（Chrome 也留着）；软件关着时错过的，下次插件加载时马上补发一次，
 * 重复的接着按原来的间隔排。照 Chrome：最短 30 秒（delayInMinutes、periodInMinutes 小于 0.5 当 0.5），同名的新建就换掉旧的，
 * 不给名字就是空字符串那个；一个插件最多 500 个。测试用 CN_EXT_ALARM_MIN_MS 把最短间隔缩短。
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import type { EmitTo, Register } from './index'

export interface Alarm {
  name: string
  scheduledTime: number
  periodInMinutes?: number
}

const MAX_PER_EXTENSION = 500
const minMs = () => Number(process.env.CN_EXT_ALARM_MIN_MS) || 30_000
/** setTimeout 最长只能等 2^31-1 毫秒（约 24.8 天）：更远的分几段等 */
const MAX_WAIT = 2 ** 31 - 1

/** chrome.alarms.create 的两种写法（先名字后参数 / 只给参数）理成一个 Alarm；参数不对照 Chrome 报错。纯函数，单元测试直接用 */
export function makeAlarm(a: unknown, b: unknown, now: number, min = minMs()): Alarm {
  const [name, info] = typeof a === 'string' ? [a, b] : ['', a ?? b]
  const o = (info ?? {}) as { when?: unknown; delayInMinutes?: unknown; periodInMinutes?: unknown }
  const num = (v: unknown, key: string) => {
    if (v === undefined) return undefined
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new Error(`Invalid value for ${key}`)
    return v
  }
  const when = num(o.when, 'when')
  const delay = num(o.delayInMinutes, 'delayInMinutes')
  const period = num(o.periodInMinutes, 'periodInMinutes')
  if (when !== undefined && delay !== undefined) throw new Error('Cannot set both when and delayInMinutes.')
  const minMin = min / 60_000
  const periodIn = period === undefined ? undefined : Math.max(period, minMin)
  const scheduledTime = when ?? now + Math.max(delay ?? periodIn ?? minMin, minMin) * 60_000
  return { name, scheduledTime, ...(periodIn !== undefined ? { periodInMinutes: periodIn } : {}) }
}

export class AlarmsApi {
  private store: Record<string, Alarm[]>
  private timers = new Map<string, NodeJS.Timeout>()

  constructor(
    private file: string,
    private isLoaded: (extId: string) => boolean,
    private emitTo: EmitTo,
  ) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
      this.store = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Alarm[]>) : {}
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      this.store = {}
    }
  }

  register(handle: Register) {
    handle('alarms.create', ({ extId }, a, b) => this.create(extId, makeAlarm(a, b, Date.now())))
    handle('alarms.get', ({ extId }, name) => this.list(extId).find((x) => x.name === (typeof name === 'string' ? name : '')))
    handle('alarms.getAll', ({ extId }) => this.list(extId))
    handle('alarms.clear', ({ extId }, name) => this.clear(extId, typeof name === 'string' ? name : ''))
    handle('alarms.clearAll', ({ extId }) => {
      for (const a of this.list(extId)) this.unschedule(extId, a.name)
      const had = this.list(extId).length > 0
      delete this.store[extId]
      this.save()
      return had
    })
  }

  private list(extId: string): Alarm[] {
    return this.store[extId] ?? []
  }

  private key = (extId: string, name: string) => `${extId}\0${name}`

  private create(extId: string, alarm: Alarm) {
    const rest = this.list(extId).filter((x) => x.name !== alarm.name)
    if (rest.length >= MAX_PER_EXTENSION) throw new Error(`An extension can have at most ${MAX_PER_EXTENSION} alarms`)
    this.store[extId] = [...rest, alarm]
    this.save()
    this.schedule(extId, alarm)
  }

  private clear(extId: string, name: string): boolean {
    const had = this.list(extId).some((x) => x.name === name)
    this.unschedule(extId, name)
    this.store[extId] = this.list(extId).filter((x) => x.name !== name)
    if (!this.store[extId]!.length) delete this.store[extId]
    this.save()
    return had
  }

  private schedule(extId: string, alarm: Alarm) {
    this.unschedule(extId, alarm.name)
    const wait = Math.max(0, alarm.scheduledTime - Date.now())
    const t = setTimeout(() => (wait > MAX_WAIT ? this.schedule(extId, alarm) : this.fire(extId, alarm.name)), Math.min(wait, MAX_WAIT))
    t.unref?.()
    this.timers.set(this.key(extId, alarm.name), t)
  }

  private unschedule(extId: string, name: string) {
    const k = this.key(extId, name)
    clearTimeout(this.timers.get(k))
    this.timers.delete(k)
  }

  private fire(extId: string, name: string) {
    this.timers.delete(this.key(extId, name))
    const alarm = this.list(extId).find((x) => x.name === name)
    // 插件关着：留着，等它加载时补发
    if (!alarm || !this.isLoaded(extId)) return
    this.emitTo(extId, 'alarms.onAlarm', { ...alarm })
    if (alarm.periodInMinutes === undefined) {
      this.store[extId] = this.list(extId).filter((x) => x.name !== name)
      if (!this.store[extId]!.length) delete this.store[extId]
    } else {
      // 下一次从现在起算（错过好几次也只补一次，和 Chrome 一样）
      const next = { ...alarm, scheduledTime: Date.now() + alarm.periodInMinutes * 60_000 }
      this.store[extId] = this.list(extId).map((x) => (x.name === name ? next : x))
      this.schedule(extId, next)
    }
    this.save()
  }

  /** 插件加载了（开软件、打开开关、导入）：把它存着的排上，过了点的马上补发 */
  loaded(extId: string) {
    for (const a of this.list(extId)) this.schedule(extId, a)
  }

  forget(extId: string) {
    for (const a of this.list(extId)) this.unschedule(extId, a.name)
    delete this.store[extId]
    this.save()
  }

  private save() {
    mkdirSync(dirname(this.file), { recursive: true })
    atomicWriteSync(this.file, JSON.stringify(this.store))
  }
}
