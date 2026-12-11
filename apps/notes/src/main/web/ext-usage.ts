/**
 * 每个 Chrome 插件现在占多少 CPU、内存（插件面板那一列，像 Chrome 的任务管理器；task-hvl0d）。只在插件面板开着时由界面每 2 秒问一次，不问就不量。
 *
 * 一个插件自己的东西都在它自己的渲染进程里（Chromium 按插件的源分进程）：后台（MV3 的 service worker、MV2 的后台页）、
 * 插件页面（小窗、设置页、侧边栏、隐藏页面 offscreen）。这些进程的 CPU、内存（app.getAppMetrics）加起来就是这个插件的。
 * - 插件页面的 webContents 直接给系统进程号（getOSProcessId）；后台 service worker 只给 Chromium 自己的进程编号（renderProcessId），
 *   同一个进程里有插件页面时从那里对上，没有时看进程的启动参数 --renderer-client-id（ps，macOS），对上一次记着。
 * - 注入网页的内容脚本跑在网页的进程里（和网页共用一个 V8 堆），拆不出来：不算进来，记 injects，界面照实写「和网页共用」。
 * - 一个进程里有几个插件（Chromium 进程数到上限时会合并）：平分，记 shared。
 * cpu 是这一次和上一次取之间的平均、占一个核的百分比（同 Chrome 任务管理器、活动监视器），算法在 main/cpu-usage.ts（和量耗电的测试同一份）。
 * 隔太久（面板刚打开）先取一次当起点，等 1 秒再取。
 */
import { app, type Session, webContents } from 'electron'
import { execFile } from 'node:child_process'
import { cpuBetween, cpuStamps } from '../cpu-usage'
import { EXT_HEAVY, type ExtUsage } from '../../shared/web-api'

/** 占得多（门槛在 shared/web-api.ts 的 EXT_HEAVY，界面标哪个数超了用同一份） */
export const isHeavy = (cpu: number, memKB: number) => cpu >= EXT_HEAVY.cpu || memKB >= EXT_HEAVY.memKB

export interface ProcSample {
  pid: number
  /** 占一个核的百分比 */
  cpu: number
  memKB: number
}

/** 一个插件：它的东西在哪几个系统进程里，有没有注入网页的内容脚本 */
export interface ExtProcs {
  id: string
  pids: number[]
  injects: boolean
}

/** 按进程把 CPU、内存分给插件（一个进程有几个插件的平分）；不在 metrics 里的进程（已经退了）不算 */
export function attribute(exts: ExtProcs[], metrics: ProcSample[]): ExtUsage[] {
  const byPid = new Map(metrics.map((m) => [m.pid, m]))
  const owners = new Map<number, number>()
  for (const e of exts) for (const p of new Set(e.pids)) if (byPid.has(p)) owners.set(p, (owners.get(p) ?? 0) + 1)
  return exts.map((e) => {
    let cpu = 0
    let memKB = 0
    let shared = false
    const pids = [...new Set(e.pids)].filter((p) => byPid.has(p))
    for (const p of pids) {
      const m = byPid.get(p)!
      const n = owners.get(p)!
      if (n > 1) shared = true
      cpu += m.cpu / n
      memKB += m.memKB / n
    }
    cpu = Math.round(cpu * 10) / 10
    memKB = Math.round(memKB)
    return { id: e.id, cpu, memKB, heavy: isHeavy(cpu, memKB), running: pids.length > 0, injects: e.injects, ...(shared ? { shared: true } : {}) }
  })
}

/** 进程启动参数里的 --renderer-client-id（Chromium 的进程编号）→ 系统进程号 */
export function parseRendererIds(psOut: string): Map<number, number> {
  const out = new Map<number, number>()
  for (const line of psOut.split('\n')) {
    const m = /^\s*(\d+)\s.*--renderer-client-id=(\d+)/.exec(line)
    if (m) out.set(Number(m[2]), Number(m[1]))
  }
  return out
}

const psRendererIds = (pids: number[]) =>
  new Promise<Map<number, number>>((done) => {
    if (!pids.length || process.platform === 'win32') return done(new Map())
    execFile('ps', ['-o', 'pid=,args=', '-p', pids.join(',')], { timeout: 2000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
      // ps 没成（被系统拦了、超时）：这一次只算有插件页面的进程，后台单独一个进程的这次算不出，下次再问
      if (err) console.warn('[插件占用] ps 没成', err.message)
      done(parseRendererIds(err ? '' : out))
    })
  })

const EXT_URL = /^chrome-extension:\/\/([a-p]{32})\//

export class ExtUsageMeter {
  /** Chromium 进程编号 → 系统进程号（记着；进程退了从 metrics 里看不到就当没有） */
  private osPid = new Map<number, number>()
  private lastAt = 0
  private last = new Map<string, number>()

  constructor(private ses: Session) {}

  /** ids：要量的插件（Electron 加载后的 id）；injects：这个插件有内容脚本 */
  async measure(ids: string[], injects: (id: string) => boolean): Promise<ExtUsage[]> {
    // 隔太久没取（面板刚打开）：先取一次当起点，等 1 秒再取
    if (Date.now() - this.lastAt > 5000) {
      this.last = cpuStamps(app.getAppMetrics())
      this.lastAt = Date.now()
      await new Promise((r) => setTimeout(r, 1000))
    }
    const raw = app.getAppMetrics()
    const at = Date.now()
    const cpu = cpuBetween(this.last, this.lastAt, raw, at)
    this.last = cpuStamps(raw)
    this.lastAt = at
    const metrics: ProcSample[] = raw.map((m) => ({ pid: m.pid, cpu: cpu.get(m.pid) ?? 0, memKB: m.memory.workingSetSize }))
    const want = new Set(ids)
    const pidsOf = new Map<string, number[]>(ids.map((id) => [id, []]))
    for (const wc of webContents.getAllWebContents()) {
      if (wc.isDestroyed() || wc.session !== this.ses) continue
      const os = wc.getOSProcessId()
      this.osPid.set(wc.getProcessId(), os)
      const id = EXT_URL.exec(wc.getURL())?.[1]
      if (id && want.has(id)) pidsOf.get(id)!.push(os)
    }
    const workers = Object.values(this.ses.serviceWorkers.getAllRunning())
      .map((w) => ({ id: EXT_URL.exec(w.scope)?.[1], rpid: w.renderProcessId }))
      .filter((w): w is { id: string; rpid: number } => !!w.id && want.has(w.id))
    const alive = new Set(metrics.map((m) => m.pid))
    const unknown = workers.filter((w) => !alive.has(this.osPid.get(w.rpid) ?? -1))
    if (unknown.length) {
      const known = new Set([...this.osPid.values()].filter((p) => alive.has(p)))
      const found = await psRendererIds(metrics.filter((m) => !known.has(m.pid)).map((m) => m.pid))
      for (const [rpid, pid] of found) this.osPid.set(rpid, pid)
    }
    for (const w of workers) {
      const os = this.osPid.get(w.rpid)
      if (os !== undefined && alive.has(os)) pidsOf.get(w.id)!.push(os)
    }
    return attribute(
      ids.map((id) => ({ id, pids: pidsOf.get(id)!, injects: injects(id) })),
      metrics,
    )
  }
}
