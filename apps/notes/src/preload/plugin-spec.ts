/** window.cnPluginSpec：照插件规范装的插件（见 shared/plugin-spec.ts，主进程 main/plugins/spec/） */
import { ipcRenderer } from 'electron'
import type { CnPluginSpecApi, PluginAsk, PluginRow, PluginUiMessage } from '../shared/plugin-spec'

const listen = <T,>(channel: string, cb: (x: T) => void) => {
  const h = (_e: unknown, x: T) => cb(x)
  ipcRenderer.on(channel, h)
  return () => void ipcRenderer.removeListener(channel, h)
}

export const pluginSpecApi: CnPluginSpecApi = {
  rows: () => ipcRenderer.invoke('plugin-spec:rows'),
  onRows: (cb) => listen<PluginRow[]>('plugin-spec:rows', cb),
  pickFolder: () => ipcRenderer.invoke('plugin-spec:pick-folder'),
  install: (token, trusted) => ipcRenderer.invoke('plugin-spec:install', token, trusted),
  previewBuiltin: (id) => ipcRenderer.invoke('plugin-spec:preview-builtin', id),
  setEnabled: (id, on) => ipcRenderer.invoke('plugin-spec:enable', id, on),
  reload: (id) => ipcRenderer.invoke('plugin-spec:reload', id),
  remove: (id) => ipcRenderer.invoke('plugin-spec:remove', id),
  restore: (id) => ipcRenderer.invoke('plugin-spec:restore', id),
  runCommand: (id, command) => ipcRenderer.send('plugin-spec:command', id, command),
  menuClick: (id, info) => ipcRenderer.send('plugin-spec:menu', id, info),
  stopTask: (id, task) => ipcRenderer.send('plugin-spec:task-stop', id, task),
  pageShown: (wcId) => ipcRenderer.send('plugin-spec:page-shown', wcId),
  killPage: (wcId) => ipcRenderer.send('plugin-spec:kill-page', wcId),
  fault: (id, kind, text) => ipcRenderer.send('plugin-spec:fault', id, kind, text),
  onAsk: (cb) => listen<PluginAsk>('plugin-spec:ask', cb),
  answer: (reqId, allow) => ipcRenderer.send('plugin-spec:answer', reqId, allow),
  onUi: (cb) => listen<PluginUiMessage>('plugin-spec:ui', cb),
  onNotice(cb) {
    const off = listen<string>('plugin-spec:notice', cb)
    // 界面起来之前说的（开软件时停用了上次卡住的插件）：挂上时取一次
    void ipcRenderer.invoke('plugin-spec:notices').then((list: string[]) => list.forEach(cb))
    return off
  },
  trustedCall: (id, method, args) => ipcRenderer.invoke('plugin-spec:trusted-call', id, method, args),
  onTrustedEvent(cb) {
    const h = (_e: unknown, id: string | null, event: string, payload: unknown) => cb(id, event, payload)
    ipcRenderer.on('plugin-spec:event', h)
    return () => void ipcRenderer.removeListener('plugin-spec:event', h)
  },
}
