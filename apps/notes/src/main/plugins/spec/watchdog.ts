/**
 * 受信任插件（在软件里运行）的看门：插件的代码卡住主进程时记下是哪一个，软件被强制退出后下次打开自动停用它。
 *
 * 怎么做：主进程每 250 毫秒把一个数加一（心跳），进插件代码前把「现在跑的是哪个插件」写进共享内存，出来再改回去。
 * 另开一个线程（worker_threads，主进程卡住时它照样跑）每 500 毫秒看一眼：心跳停了超过 stallMs、而且停的时候正在跑某个插件的代码，
 * 就把这个插件写进 hang.json（同步写，主进程卡着也写得下）。主进程缓过来（心跳又动了）就把 hang.json 拿掉。
 * 所以下次打开时 hang.json 还在 = 上次软件卡在这个插件里、被强制退出了：停用它，左栏底下说一句（registry.ts）。
 * 只管同步的那一段：插件 await 出去时主进程不卡，不算。
 */
import { readFileSync, rmSync } from 'node:fs'
import { Worker } from 'node:worker_threads'

/** 共享内存：[0] 心跳，[1] 正在跑的插件（名单里第几个 + 1，0 是没有） */
const BEAT = 0
const CUR = 1

/** 看门线程：只用 Node 自带的，写成字符串交给 Worker（打包后不用单独的入口文件） */
const WORKER = `
const { workerData, parentPort } = require('node:worker_threads')
const { writeFileSync, rmSync } = require('node:fs')
const a = new Int32Array(workerData.sab)
const ids = []
parentPort.on('message', (m) => { if (m && m.type === 'ids') ids.splice(0, ids.length, ...m.ids) })
let last = Atomics.load(a, 0), since = Date.now(), wrote = false
setInterval(() => {
  const beat = Atomics.load(a, 0)
  if (beat !== last) {
    last = beat
    since = Date.now()
    if (wrote) { try { rmSync(workerData.file, { force: true }) } catch {} ; wrote = false }
    return
  }
  const cur = Atomics.load(a, 1)
  if (wrote || !cur || Date.now() - since < workerData.stallMs) return
  const id = ids[cur - 1]
  if (!id) return
  try { writeFileSync(workerData.file, JSON.stringify({ id, at: Date.now(), stalledMs: Date.now() - since })); wrote = true } catch {}
}, 500)
`

export interface HangRecord {
  id: string
  at: number
}

export class Watchdog {
  private a: Int32Array
  private ids: string[] = []
  private worker: Worker | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(
    private file: string,
    private stallMs = 5000,
  ) {
    this.a = new Int32Array(new SharedArrayBuffer(8))
  }

  /** 上次留下的：上次软件卡在哪个插件里、被强制退出了（读完就拿掉） */
  takeLast(): HangRecord | null {
    let raw: string
    try {
      raw = readFileSync(this.file, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
    rmSync(this.file, { force: true })
    try {
      const r = JSON.parse(raw) as Partial<HangRecord>
      return typeof r.id === 'string' ? { id: r.id, at: Number(r.at) || 0 } : null
    } catch {
      return null
    }
  }

  start() {
    if (this.worker) return
    this.worker = new Worker(WORKER, { eval: true, workerData: { sab: this.a.buffer, file: this.file, stallMs: this.stallMs } })
    this.worker.unref()
    this.worker.postMessage({ type: 'ids', ids: this.ids })
    this.timer = setInterval(() => Atomics.add(this.a, BEAT, 1), 250)
    this.timer.unref()
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    void this.worker?.terminate()
    this.worker = null
    rmSync(this.file, { force: true })
  }

  private index(id: string): number {
    let i = this.ids.indexOf(id)
    if (i === -1) {
      i = this.ids.push(id) - 1
      this.worker?.postMessage({ type: 'ids', ids: this.ids })
    }
    return i + 1
  }

  /** 跑插件的一段同步代码：跑的时候记着是它（套着跑也对：出来时换回外面那一个） */
  run<T>(id: string, fn: () => T): T {
    const prev = Atomics.load(this.a, CUR)
    Atomics.store(this.a, CUR, this.index(id))
    try {
      return fn()
    } finally {
      Atomics.store(this.a, CUR, prev)
    }
  }

  /** 包一个插件交来的函数：以后每次被调都记着是它 */
  wrap<A extends unknown[], R>(id: string, fn: (...args: A) => R): (...args: A) => R {
    return (...args: A) => this.run(id, () => fn(...args))
  }
}
