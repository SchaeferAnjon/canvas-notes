/**
 * electron-chrome-extensions 自己的接口处理（它路由里登记的，比如 browserAction.activate）：要包一层时从这里拿。
 * 我们补的接口不挂在它的路由上（走 ext-api/index.ts 的 'cn-ext-api'）。
 * 路由在库里是私有的（ElectronChromeExtensions.ctx.router），版本钉在 4.10.0，升级时 e2e/ext-apis.spec.ts 会发现它变了。
 */
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'

export type LibCallback = (event: unknown, ...args: unknown[]) => unknown

export function libHandler(crx: ElectronChromeExtensions, name: string): { callback: LibCallback } {
  const handlers = (crx as unknown as { ctx?: { router?: { handlers?: unknown } } }).ctx?.router?.handlers
  const h = handlers instanceof Map ? (handlers.get(name) as { callback?: unknown } | undefined) : undefined
  if (!h || typeof h.callback !== 'function') throw new Error(`electron-chrome-extensions 的路由和 4.10.0 不一样了：${name} 包不上`)
  return h as { callback: LibCallback }
}
