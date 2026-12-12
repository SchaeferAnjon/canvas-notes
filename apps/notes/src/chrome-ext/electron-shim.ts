/**
 * 网页脚本里代替 electron（打包时把 'electron' 指到这里）：右栏网页预加载那几段（webview-marks.ts 标出剪过的段落）原样拿来用，
 * 它们收的 ipcRenderer 消息由 content.ts 发（emit），它们 sendToHost 的交给 content.ts（setHostSink）。MathJax 原文由后台在网页的 MAIN 世界先记好，这里不再跑
 */
type Handler = (e: unknown, ...a: unknown[]) => void
const ons = new Map<string, Handler[]>()
let sink: (channel: string, args: unknown[]) => void = () => {}

export const ipcRenderer = {
  on(channel: string, h: Handler) {
    ons.set(channel, [...(ons.get(channel) ?? []), h])
    return ipcRenderer
  },
  send() {},
  sendToHost(channel: string, ...args: unknown[]) {
    sink(channel, args)
  },
  invoke: async () => undefined,
}

export const webFrame = { executeJavaScript: async () => 0 }

export const emit = (channel: string, ...args: unknown[]) => (ons.get(channel) ?? []).forEach((h) => h({}, ...args))
export const setHostSink = (f: typeof sink) => void (sink = f)
