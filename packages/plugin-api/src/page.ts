/**
 * 受信任插件在右栏网页里的那一半（task-ubzwo）：跑在网页的隔离环境里，网页自己的脚本碰不到（同 Chrome 插件的内容脚本）。
 * 插件交来 definePage({ id, activate(ctx) })，软件在每个网页里叫一次 activate，给它 PageContext：
 * - enabled、settings、onChanged：自己开没开、设置是什么（主进程推过来就变）；
 * - call：调自己主进程那一半登记时写了 page: true 的方法；onEvent：收主进程那一半 emitToPage 发来的事件；
 * - onCommand：收窗口那一半 ctx.web.command(wcId, cmd, arg) 发来的命令；report：报这一页的状态，窗口那一半 ctx.web.usePageState 读；
 * - mainWorld：在网页自己的环境里跑一段脚本读它的数据；isKey：这个键是不是软件命令表里某条命令现在的键；
 * - services：网页里的服务（插件登记，软件自己的网页脚本用）；
 * - box：下一次拖动画一个框（不用按 ⌘），框好交回来（网页里的 CSS 像素）；
 * - extract：整页剪藏取正文时照这几样（公式、代码块、整页）；
 * - selection：剪下选着的那段（和 ⌘S 同一条路）、选中工具条这时候先别弹。
 */
import type { PageServices, ServicesApi } from './services'

export interface PageContext {
  readonly id: string
  /** 自己开着没有 */
  enabled(): boolean
  /** 自己现在的设置（主进程还没推过来是 undefined） */
  settings<T = Record<string, unknown>>(): T | undefined
  /** 开关、设置变了 */
  onChanged(cb: () => void): () => void
  /** 调自己主进程那一半登记的方法（登记时写了 page: true 的） */
  call<T = unknown>(method: string, ...args: unknown[]): Promise<T>
  /** 主进程那一半发来的事件（emitToPage） */
  onEvent(event: string, cb: (payload: unknown) => void): void
  /** 软件窗口发来的命令（网页栏那颗、⌘K、快捷键：ctx.web.command） */
  onCommand(cb: (cmd: string, arg?: unknown) => void): void
  /** 告诉软件窗口这一页现在怎样了（软件窗口里 ctx.web.usePageState 收） */
  report(state: unknown): void
  /** 在网页自己的环境里跑一段脚本（读网页自己的数据，比如阅读页的 __INITIAL_STATE__），回它的结果 */
  mainWorld<T = unknown>(code: string): Promise<T>
  /** 这个键是不是软件命令表里这条命令现在的键（网页里也能按 ⌥A 这种） */
  isKey(e: KeyboardEvent, command: string): boolean
  /** 网页里的服务：插件登记，软件自己的网页脚本用 */
  services: ServicesApi<PageServices>
  /** 下一次拖动画一个框（不用按 ⌘），框好交回来（网页里的 CSS 像素） */
  box(cb: (rect: { x: number; y: number; w: number; h: number }) => void): void
  /** 整页剪藏取正文时照这几样 */
  extract(opts: () => { math: boolean; code: boolean; whole: boolean }): void
  selection: {
    /** 剪下选着的那段进配对的那篇（没选着字是 false） */
    clip(): boolean
    /** 返回 true 时选中工具条不弹（选区照样记着） */
    mute(when: () => boolean): void
  }
}

export interface PageEntry {
  id: string
  activate(ctx: PageContext): void
}

export const definePage = (e: PageEntry): PageEntry => e
