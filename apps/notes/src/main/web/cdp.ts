/**
 * 网页的调试接口（CDP，webContents.debugger）：别处挂过就借用（web/tap.ts 也这样），是这里挂的用完摘掉。
 * AI 操纵网页（agent/web.ts）、视觉缩放（web/zoom.ts）共用这一个。
 */
import type { WebContents } from 'electron'

/** CDP 命令最多等这么久 */
const CMD_MS = 5000

export interface Cdp {
  d: Electron.Debugger
  send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T>
  /** 用完：是这里挂的就摘掉 */
  done(): void
}

/** 挂上调试接口；挂不上（开着开发者工具时会这样）抛错 */
export function cdp(wc: WebContents): Cdp {
  const d = wc.debugger
  let mine = false
  if (!d.isAttached()) {
    try {
      d.attach('1.3')
      mine = true
    } catch (e) {
      // 不翻：回给 AI 的工具结果
      throw new Error(`这个网页挂不上调试接口（开着开发者工具时会这样）：${(e as Error).message}`)
    }
  }
  const send = <T = Record<string, unknown>>(method: string, params?: Record<string, unknown>) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // 不翻：回给 AI 的工具结果
    const late = new Promise<never>((_r, rej) => (timer = setTimeout(() => rej(new Error(`${method} 没回应`)), CMD_MS)))
    return Promise.race([d.sendCommand(method, params) as Promise<T>, late]).finally(() => clearTimeout(timer))
  }
  const done = () => {
    if (mine && d.isAttached()) d.detach()
  }
  return { d, send, done }
}
