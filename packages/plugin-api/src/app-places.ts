/**
 * 受信任插件在软件窗口里还能出现的几处（task-ubzwo B 线，自带插件以前就在用，照规范改时接成公开的；清单里写的几处出现位置在 places.ts）：
 * - appPopup：顶栏（或窗口最右一列）点开的小窗，作用在中间这篇笔记和整个软件上的那一面（翻译：翻这篇笔记）；
 * - menuItem：网页栏「⋯」菜单「这一页」组里一项，右边写它的快捷键（翻译「翻译网页 ⌥A」）；
 * - background：网页栏开着时一直挂着、不画东西的一块（插件在这里接键、听网页报上来的状态）；
 * - pageMenu + PageMenu：「⋯」菜单里一项自己画的（书签管家「稍后再看」）；
 * （⌘K 里按当前网页给的命令 AppPlugin.commands 在 host-more.ts。）
 * 还有软件窗口里给插件的几样：打开笔记 / 网页、问 AI、命令的键（ctx.commands）、右栏网页那一格、视频页、别的插件的图标、引擎标志；打开软件设置某一行在 ctx.nav。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './app'
import type { CodiconName } from '@cn/design'
import type { ComponentType } from 'react'

declare module './app' {
  interface AppPlugin {
    appPopup?: PluginPopup
    menuItem?: { label: string; keys?: string; run(page: WebPage | null): void }
    background?: ComponentType<{ page: WebPage | null; onPopup(id: string | null): void }>
    PageMenu?: ComponentType<{ page: WebPage | null; onDone(): void; onNotice(t: string): void }>
    pageMenu?: { id: string; group?: 'page' | 'site'; label: string; icon: CodiconName }
  }

  interface AppContext {
    workspace: {
      /** 在中间打开一篇 */
      openNote(path: string): void
      /** 在右栏打开一个网址；reuse 给了时，已经开着这个网站（网址以它开头）就切过去 */
      openInWeb(url: string, reuse?: string): void
      /** 把这段字放进右栏 AI 对话问一轮 */
      askAi(text: string): void
      /** 记一条活动（首页「最近」）：clip 剪进了这一篇 */
      logActivity(kind: 'clip', path: string): void
    }
    /** 命令表（⌘K、设置 › 快捷键 同一份） */
    commands: {
      /** 这条命令现在的键（「⌥⌘B」）；没有键是 null。hook：用户改了键跟着变（界面上写键帽一律从这里取，不抄默认键） */
      useKey(id: string): string | null
      /** 同上，一次查好几条（hook） */
      useKeys(): (id: string) => string | null
      /** 跑一条软件里的命令（「新标签页」web-new-tab）；没有人接回 false */
      run(id: string): boolean
      /** 一句里的 {k:命令} 换成它现在的键（没有键写命令名） */
      withKeys(text: string): string
      /** hook：软件界面有焦点时按了这条命令的键（网页里的由网页那一半自己接）；run 返回 true 是接了 */
      useHandler(id: string, run: () => boolean): void
    }
    /** 右栏网页那一格 */
    webPanel: {
      /** 右栏现在看得见吗 */
      visible(): boolean
      /** 当前网页开成中间栏的阅读视图（抽不出正文抛错） */
      openReader(): Promise<void>
    }
    /** 某个网页里自己那一段脚本报上来的状态（不在组件里读；组件里用 web.usePageState） */
    pageStateOf<T>(wcId: number): T | undefined
    /** hook：这个网页是不是视频页、在看哪一条字幕（字幕的语言代码，没开字幕是 null）；不是视频页是 null */
    useVideoPage(wcId: number | undefined): { track: string | null } | null
    /** 别的插件的彩色图标（提到它的时候画，比如翻译小窗里「剪藏时带上译文」）；没有这个插件是 null */
    logoOf(id: string): PluginLogo | null
    ai: {
      /** 各家 AI 的标志（翻译服务那一行、底栏），和软件别处同一套 */
      EngineLogo: ComponentType<{ id: string; size?: number }>
    }
  }
}
