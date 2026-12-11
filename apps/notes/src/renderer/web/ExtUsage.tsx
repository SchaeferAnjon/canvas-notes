/**
 * 插件面板每一行右边那一列：这个插件现在占的 CPU、内存（像 Chrome 的任务管理器；task-hvl0d）。
 * 数从主进程 ext:usage 来（main/web/ext-usage.ts）。面板里有这一列时（至少一行挂着）每 2 秒问一次，一行都没有了就停，不开面板不量。
 * 占得多的（heavy）前面一个 --yellow 的 warning、超了的那个数用正文色加粗；后台没在运行写「未运行」；注入网页的部分和网页共用，写在悬停提示里。
 */
import { Codicon } from '@cn/design'
import { useSyncExternalStore } from 'react'
import { EXT_HEAVY, type ExtUsage as Usage } from '../../shared/web-api'

const EVERY_MS = 2000

/** 所有行共用一个轮询：第一行挂上时开始，最后一行卸下时停 */
export function usagePoller(fetch: () => Promise<Usage[]>, every = EVERY_MS) {
  let data = new Map<string, Usage>()
  const subs = new Set<() => void>()
  let timer: ReturnType<typeof setInterval> | null = null
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      data = new Map((await fetch()).map((u) => [u.id, u]))
    } catch (e) {
      console.warn('[插件占用] 取不到', e)
    } finally {
      busy = false
    }
    for (const f of subs) f()
  }
  return {
    subscribe(f: () => void) {
      subs.add(f)
      if (!timer) {
        void tick()
        timer = setInterval(() => void tick(), every)
      }
      return () => {
        subs.delete(f)
        if (!subs.size && timer) {
          clearInterval(timer)
          timer = null
        }
      }
    },
    get: (id: string) => data.get(id),
    get running() {
      return timer !== null
    },
  }
}

const poller = usagePoller(() => window.cnWeb.extUsage())

/** 内存：MB 取整，过 1 GB 写 GB 一位小数（同活动监视器） */
export function memText(kb: number): string {
  const mb = kb / 1024
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`
}

export const cpuText = (cpu: number) => `${cpu < 10 ? cpu.toFixed(1) : Math.round(cpu)}%`

export function ExtUsage(props: { id: string }) {
  const u = useSyncExternalStore(poller.subscribe, () => poller.get(props.id))
  if (!u) return <span className="wext-use" aria-hidden />
  const notes = [...(u.injects ? ['注入网页的部分和网页共用进程，不计入'] : []), ...(u.shared ? ['和其他扩展程序共用进程，已平分'] : [])]
  if (!u.running) {
    return (
      <span className="wext-use" data-testid="ext-usage" data-tip={['后台未运行', ...notes].join('\n')} data-side="below">
        <span className="idle">未运行</span>
      </span>
    )
  }
  const cpuHi = u.cpu >= EXT_HEAVY.cpu
  const memHi = u.memKB >= EXT_HEAVY.memKB
  const tip = [`CPU ${cpuText(u.cpu)} · 内存 ${memText(u.memKB)}`, ...(u.heavy ? ['占用较高'] : []), ...notes].join('\n')
  return (
    <span className={'wext-use' + (u.heavy ? ' heavy' : '')} data-testid="ext-usage" data-tip={tip} data-side="below" aria-label={tip.replace(/\n/g, '；')}>
      {u.heavy && <Codicon name="warning" size={12} className="warn" />}
      <span className="nums">
        <span className={cpuHi ? 'hi' : undefined} data-testid="ext-cpu">
          {cpuText(u.cpu)}
        </span>
        <span className={memHi ? 'hi' : undefined} data-testid="ext-mem">
          {memText(u.memKB)}
        </span>
      </span>
    </span>
  )
}
