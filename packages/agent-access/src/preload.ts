/**
 * 设置 › 对外接口的预加载那半：画布笔记、画布今日都暴露成 window.cnMcp（主进程那半是 ./settings 的 registerAccessIpc）。
 * ipcRenderer 由软件交进来，这里不引 Electron。
 */
import type { CnMcpApi, McpCall } from './types'

export interface IpcRendererLike {
  invoke(channel: string, ...a: unknown[]): Promise<unknown>
  on(channel: string, f: (e: unknown, ...a: unknown[]) => void): unknown
  off(channel: string, f: (e: unknown, ...a: unknown[]) => void): unknown
}

export function mcpApi(ipc: IpcRendererLike): CnMcpApi {
  const call = <T>(ch: string, ...a: unknown[]) => ipc.invoke(ch, ...a) as Promise<T>
  return {
    get: () => call('mcp:get'),
    setOn: (on) => call('mcp:setOn', on),
    install: (id) => call('mcp:install', id),
    remove: (id) => call('mcp:remove', id),
    setLevel: (id, level) => call('mcp:setLevel', id, level),
    cliInstall: () => call('mcp:cliInstall'),
    cliRemove: () => call('mcp:cliRemove'),
    copyConfig: (id) => call('mcp:copyConfig', id),
    copyText: (text) => call('mcp:copyText', text),
    recheck: () => call('mcp:recheck'),
    calls: (q) => call('mcp:calls', q),
    onCalled: (f) => {
      const h = (_e: unknown, c: unknown) => f(c as McpCall)
      ipc.on('mcp:called', h)
      return () => void ipc.off('mcp:called', h)
    },
  }
}
