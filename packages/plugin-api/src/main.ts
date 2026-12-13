/**
 * 受信任的插件（在软件里运行）在主进程里那一半：能用 Node.js 和 Electron，拿到软件给的环境（MainContext），不引软件里面的代码。
 * 画布笔记自带的插件还能要几样只给自带插件的权力（清单 canvas_notes.privileged）：在网络层拦请求（net.block）这类。
 *
 * 软件替它兜底：插件的每个入口（activate、登记的方法、网络钩子）都包了一层看门的，主进程被它卡住超过几秒，
 * 软件被强制退出后下次打开自动停用这个插件，并说一句「上次「某插件」卡住了画布笔记，已停用」。
 */
import type { Session, WebContents } from 'electron'
import type { CanvasNotesApi } from './api'

/** 写文件：先写临时文件再换名（写到一半断电不会留下半个文件）；latestWriter 连着写几次合成一次、在后台写 */
export { atomicWrite, atomicWriteSync, latestWriter } from '@cn/atomic'

export interface CallContext {
  /** 谁调的：软件窗口，还是右栏某个网页里插件自己的那段脚本 */
  from: 'app' | 'page'
  sender: WebContents
}

export type Handler = (ctx: CallContext, ...args: unknown[]) => unknown

/** 网络层的钩子（Electron 每个事件只能挂一个监听，软件把大家的接成一串；只给要了 net.block 的自带插件） */
export interface RequestHooks {
  onBeforeRequest(fn: (details: Electron.OnBeforeRequestListenerDetails, callback: (response: Electron.CallbackResponse) => void) => void): void
  onHeadersReceived(fn: (details: Electron.OnHeadersReceivedListenerDetails, callback: (response: Electron.HeadersReceivedResponse) => void) => void): void
}

export interface MainContext<S> {
  readonly id: string
  /** 插件自己的文件夹（缓存、统计放这里）：软件数据目录下 plugins/<id>/ */
  readonly dir: string
  settings(): S
  enabled(): boolean
  /** 登记一个能被调的方法；page: true 时右栏网页里插件自己的脚本也能调 */
  handle(method: string, fn: Handler, opts?: { page?: boolean }): void
  /** 发事件给软件窗口里自己那一半（AppContext.on 收） */
  emit(event: string, payload?: unknown): void
  /** 发事件给某个网页里自己那段脚本 */
  emitToPage(wc: WebContents, event: string, payload?: unknown): void
  /** 软件窗口还在（发给窗口的事件有人收） */
  appAlive(): boolean
  /** 退出前要做的（存缓存之类） */
  onQuit(fn: () => void): void
  /** 自己直接挂的回调（ipcMain、定时器）包一下：卡住主进程时软件认得出是你（经 handle、web.requests 挂的不用包） */
  guarded<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R
  /** 内置浏览器 */
  web: {
    /** 右栏和中间宽网页用的分区 */
    session(): Session
    /** 这个网页是不是软件窗口里的网页标签（不是插件自己的页面、不是别的窗口） */
    isAppPage(wc: WebContents): boolean
    /** 网络层的钩子（net.block） */
    requests(): RequestHooks
  }
  /** 测试模式（CN_E2E=1）：不联网、不弹系统对话框 */
  readonly testMode: boolean
  /** 公开接口（受信任的插件不受两组能力限制） */
  api: CanvasNotesApi
}

/** 受信任插件在主进程那一半的写法 */
export interface MainEntry<S = Record<string, unknown>> {
  id: string
  /** 读出来的设置可能是旧的或被手改坏的：一项一项检查，不对的用默认值 */
  normalizeSettings(raw: unknown): S
  /** 设置里这几项（很长的字）单独存一个文件，改别的设置时不跟着写，也不发给网页 */
  fileKeys?: string[]
  activate(ctx: MainContext<S>): void
}

export const defineMain = <S>(e: MainEntry<S>): MainEntry<S> => e
