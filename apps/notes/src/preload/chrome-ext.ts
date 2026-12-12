import { ipcRenderer } from 'electron'
import type { ChromeExtView, CnChromeExtApi } from '../shared/chrome-ext'

/** 设置 › Chrome 扩展程序（task-katl3）：实现在 main/chrome-ext.ts */
export const chromeExtApi: CnChromeExtApi = {
  get: () => ipcRenderer.invoke('chromeExt:get'),
  reveal: () => ipcRenderer.invoke('chromeExt:reveal'),
  copyUrl: () => ipcRenderer.invoke('chromeExt:copyUrl'),
  unpair: () => ipcRenderer.invoke('chromeExt:unpair'),
  onChanged: (f) => {
    const h = (_e: unknown, v: ChromeExtView) => f(v)
    ipcRenderer.on('chromeExt:changed', h)
    return () => void ipcRenderer.off('chromeExt:changed', h)
  },
}

/** 主进程交给界面做的事（Chrome 扩展程序交来的剪藏、划线、去哪篇）：做完用 reply 回 */
export const chromeExtCalls = {
  onCall: (f: (id: number, op: string, arg: unknown) => void) => {
    const h = (_e: unknown, id: number, op: string, arg: unknown) => f(id, op, arg)
    ipcRenderer.on('chromeExt:call', h)
    return () => void ipcRenderer.off('chromeExt:call', h)
  },
  reply: (id: number, ok: boolean, value: unknown) => ipcRenderer.send('chromeExt:reply', id, ok, value),
}
