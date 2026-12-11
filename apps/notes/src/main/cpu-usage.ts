/**
 * 进程占多少 CPU：占一个核的百分比（同活动监视器、Chrome 任务管理器，一个核跑满是 100%）。插件面板那一列（web/ext-usage.ts）、
 * 量耗电的测试（e2e/aph2j-power.spec.ts）、插件估法的粗量（e2e/ext-weight-bench.spec.ts）都用这一份。
 * 用 app.getAppMetrics() 的 cumulativeCPUUsage（进程起来以后一共用了几秒 CPU）前后两次相减、除以隔了几秒。
 * 不用 percentCPUUsage：它是除过核数的（这台 14 核的 Mac 上一个核跑满的进程报 7%），而且「从上一次取到这一次」是全软件共用的，别处一取就乱。
 * 只用到 getAppMetrics 结果里的几样，测试进程里拿到的（app.evaluate 传回来的）也能直接用；不依赖 Electron。
 */
import { cpus } from 'node:os'

/** getAppMetrics 一项里这里要的几样 */
export interface CpuMetric {
  pid: number
  creationTime: number
  cpu: { cumulativeCPUUsage?: number; percentCPUUsage: number }
}

/** 记下这一刻每个进程累计用了几秒 CPU（键是 pid + 启动时间：pid 会被重用） */
export const cpuStamps = (ms: readonly CpuMetric[]): Map<string, number> =>
  new Map(ms.flatMap((m) => (m.cpu.cumulativeCPUUsage === undefined ? [] : [[`${m.pid}:${m.creationTime}`, m.cpu.cumulativeCPUUsage] as const])))

/** 两次取之间每个进程占一个核的百分比；prev 那时还没有的进程（新起的）这一次算 0 */
export function cpuBetween(prev: Map<string, number>, prevAt: number, now: readonly CpuMetric[], nowAt: number): Map<number, number> {
  const out = new Map<number, number>()
  const secs = (nowAt - prevAt) / 1000
  for (const m of now) {
    const cum = m.cpu.cumulativeCPUUsage
    const before = prev.get(`${m.pid}:${m.creationTime}`)
    // Electron 没给累计值时退回 percentCPUUsage（除过核数的，乘回来）
    out.set(m.pid, cum !== undefined && before !== undefined && secs > 0 ? Math.max(0, ((cum - before) / secs) * 100) : cum === undefined ? m.cpu.percentCPUUsage * cpus().length : 0)
  }
  return out
}
