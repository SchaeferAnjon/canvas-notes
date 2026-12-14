/**
 * 出错了报给主进程记进 main.log（task-pyb39）；测试模式下往某一块注入渲染错误；「用默认布局打开」清掉的东西。
 */
import { armTestCrash, Boom, reportCrash, setCrashReporter, watchGlobalErrors } from '@cn/design/crash'
import { ipcOn } from './ipc'

// 报给主进程的那一下在共用的 @cn/design/crash 里（Catch、rootErrors 也走它），这里告诉它报到 window.cnCrash
setCrashReporter((r) => window.cnCrash?.report(r))
export const report = reportCrash

/** 恢复上次的状态时丢掉了坏数据：记一行，不抛 */
export function dropped(area: string, why: string) {
  report({ kind: 'restore', area, message: `恢复时丢掉了坏数据：${why}` })
}

/** 没接住的异常、没人接的 Promise 失败都记一笔（共用 @cn/design/crash） */
export { watchGlobalErrors }

// ---------- 测试模式：往某一块注入一个渲染时抛的错（只有 CN_E2E=1 时有 window.cnTestCrash；注入和 Boom 是共用的 @cn/design/crash） ----------
export { Boom }

export function installTestCrash() {
  if (!window.cnCrash?.e2e) return
  ;(window as unknown as { cnTestCrash: typeof armTestCrash }).cnTestCrash = armTestCrash
  // 主进程发来的 AI 事件，回调里抛错：经 ipcOn 挂上，和界面里那些订阅一样
  ;(window as unknown as { cnTestIpc: (cb: () => void) => () => void }).cnTestIpc = (cb) => ipcOn(window.cn.onAiEvent, 'cn.onAiEvent')(cb)
}

// ---------- 用默认布局打开 ----------
/** 上次开着的标签、右栏的摆法、网页标签、左右栏宽、左栏看哪一样：清掉这些再加载，库里的文件不动 */
const LAYOUT_KEYS = ['cn.dock', 'cn.aiOpen', 'cn.rightW', 'cn.webtabs', 'cn.sideHidden', 'cn.sideW', 'cn.centerFold', 'cn.max', 'cn.leftView', 'cn.webTopFold']

export function clearLayout() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('cn.tabs:') || LAYOUT_KEYS.includes(k)) localStorage.removeItem(k)
  } catch {
    // 本机存储打不开：照样重新载入
  }
}

export function reloadWindow() {
  // 预加载没挂上时退回页面自己的重新载入
  if (window.cnCrash) void window.cnCrash.reload()
  else location.reload()
}
