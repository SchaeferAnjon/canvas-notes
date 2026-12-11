/** 插件面板那一列的 CPU、内存（task-hvl0d）：按进程分给插件、认 Chromium 的进程编号、占得多的门槛、只在面板开着时问 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cpuBetween } from '../src/main/cpu-usage'
import { attribute, isHeavy, parseRendererIds } from '../src/main/web/ext-usage'
import { cpuText, memText, usagePoller } from '../src/renderer/web/ExtUsage'
import type { ExtUsage } from '../src/shared/web-api'

vi.mock('electron', () => ({ app: {}, webContents: {} }))

describe('按进程把 CPU、内存分给插件', () => {
  const metrics = [
    { pid: 10, cpu: 0.4, memKB: 90_000 },
    { pid: 11, cpu: 7.2, memKB: 120_000 },
    { pid: 12, cpu: 0, memKB: 395_000 },
    { pid: 13, cpu: 3, memKB: 100_000 },
  ]
  it('后台和插件页面在同一个进程只算一次；几个进程的加起来；进程退了的不算；没进程的是未运行', () => {
    const [a, b, c] = attribute(
      [
        { id: 'a', pids: [10, 10], injects: true },
        { id: 'b', pids: [11, 99], injects: false },
        { id: 'c', pids: [], injects: false },
      ],
      metrics,
    )
    expect(a).toEqual({ id: 'a', cpu: 0.4, memKB: 90_000, heavy: false, running: true, injects: true })
    expect(b).toEqual({ id: 'b', cpu: 7.2, memKB: 120_000, heavy: true, running: true, injects: false })
    expect(c).toEqual({ id: 'c', cpu: 0, memKB: 0, heavy: false, running: false, injects: false })
  })
  it('一个进程里有两个插件：平分，标 shared', () => {
    const [x, y] = attribute(
      [
        { id: 'x', pids: [13], injects: false },
        { id: 'y', pids: [13, 12], injects: false },
      ],
      metrics,
    )
    expect(x).toMatchObject({ cpu: 1.5, memKB: 50_000, shared: true })
    expect(y).toMatchObject({ cpu: 1.5, memKB: 445_000, shared: true, heavy: true })
  })
  it('占得多：CPU 到 5% 或内存到 200 MB', () => {
    expect(isHeavy(4.9, 204_799)).toBe(false)
    expect(isHeavy(5, 0)).toBe(true)
    expect(isHeavy(0, 204_800)).toBe(true)
  })
})

describe('CPU：累计用了几秒前后相减，算成占一个核的百分比', () => {
  const m = (pid: number, cum: number | undefined, pct = 0, created = 1) => ({ pid, creationTime: created, type: 'Tab', cpu: { cumulativeCPUUsage: cum, percentCPUUsage: pct, idleWakeupsPerSecond: 0 }, memory: { workingSetSize: 1, peakWorkingSetSize: 1 } }) as unknown as Electron.ProcessMetric
  it('2 秒里多用了 1.4 秒是 70%；新起的进程（pid 重用也算新的）这一次算 0；没有累计值时 percentCPUUsage 乘回核数', () => {
    const prev = new Map([['7:1', 10], ['8:1', 5]])
    const out = cpuBetween(prev, 0, [m(7, 11.4), m(8, 6, 0, 2), m(9, 3)], 2000)
    expect(out.get(7)).toBeCloseTo(70)
    expect(out.get(8)).toBe(0)
    expect(out.get(9)).toBe(0)
    expect(cpuBetween(prev, 0, [m(7, undefined, 5)], 2000).get(7)).toBe(5 * require('node:os').cpus().length)
  })
})

describe('Chromium 的进程编号（--renderer-client-id）对上系统进程号', () => {
  it('从 ps 的输出里认', () => {
    const out = [
      '  501 /Applications/Canvas Notes.app/Contents/Frameworks/Canvas Notes Helper (Renderer).app/Contents/MacOS/Canvas Notes Helper (Renderer) --type=renderer --renderer-client-id=7 --lang=zh-CN',
      '  502 /x/Helper (GPU) --type=gpu-process',
      '  503 /x/Helper (Renderer) --type=renderer --extension-process --renderer-client-id=12',
    ].join('\n')
    expect([...parseRendererIds(out)]).toEqual([
      [7, 501],
      [12, 503],
    ])
  })
})

describe('数字的写法', () => {
  it('CPU 一位小数，过 10 取整；内存 MB 取整，过 1 GB 写 GB', () => {
    expect(cpuText(0)).toBe('0.0%')
    expect(cpuText(7.23)).toBe('7.2%')
    expect(cpuText(12.6)).toBe('13%')
    expect(memText(90_000)).toBe('88 MB')
    expect(memText(1_300_000)).toBe('1.2 GB')
  })
})

describe('只在面板开着时问', () => {
  afterEach(() => vi.useRealTimers())
  it('第一行挂上马上问一次、之后每 2 秒一次；几行共用一个；最后一行卸下就停', async () => {
    vi.useFakeTimers()
    const rows: ExtUsage[] = [{ id: 'a', cpu: 1, memKB: 1000, heavy: false, running: true, injects: false }]
    const fetch = vi.fn(async () => rows)
    const p = usagePoller(fetch, 2000)
    expect(fetch).not.toHaveBeenCalled()
    const seen = vi.fn()
    const off1 = p.subscribe(seen)
    const off2 = p.subscribe(() => undefined)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(p.get('a')?.cpu).toBe(1)
    expect(seen).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(4000)
    expect(fetch).toHaveBeenCalledTimes(3)
    off1()
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetch).toHaveBeenCalledTimes(4)
    off2()
    expect(p.running).toBe(false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetch).toHaveBeenCalledTimes(4)
  })
})
