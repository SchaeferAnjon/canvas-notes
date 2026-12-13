/**
 * 按接口表（methods.ts）拼出一个 CanvasNotesApi：方法都交给 call，事件（onXxx、events.on）都交给 on。
 * 软件给受信任插件的接口（主进程、窗口两边）用它拼，名字和接口表永远对得上。
 * （别人的插件里那一份在 apps/notes/src/preload/ext-api.ts，照同一张表拼：那边的代码要转成字符串送进插件，引不了这里。）
 */
import { API_VERSION, type CanvasNotesApi } from './api'
import { METHODS } from './methods'

export function makeApi(call: (method: string, args: unknown[]) => Promise<unknown>, on: (event: string, cb: (payload: unknown) => void) => () => void): CanvasNotesApi {
  const api: Record<string, Record<string, unknown>> = {}
  for (const [name, rule] of Object.entries(METHODS)) {
    const [group, ...rest] = name.split('.')
    if (group === 'events') continue
    const ns = (api[group!] ??= {})
    ns[rest.join('.')] = rule.event ? (cb: (p: unknown) => void) => on(name, cb) : (...args: unknown[]) => call(name, args)
  }
  api.events = { on: (event: string, cb: (p: unknown) => void) => on(`events.${event}`, cb) }
  let seq = 0
  api.ai!.ask = async (q: unknown, opts?: { onText?: (delta: string) => void }) => {
    const req = opts?.onText ? `a${++seq}` : undefined
    const off = req ? on('ai.onText', (p) => (p as { req?: string }).req === req && opts!.onText!(String((p as { delta?: unknown }).delta ?? ''))) : () => undefined
    try {
      return (await call('ai.ask', [q, req])) as string
    } finally {
      off()
    }
  }
  return { version: API_VERSION, ...api } as unknown as CanvasNotesApi
}
