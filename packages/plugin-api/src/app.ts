/**
 * 受信任的插件（在软件里运行，画布笔记自带的几个都是）在软件窗口里那一半：插件给什么（AppPlugin），软件给它什么（AppContext）。
 *
 * 照 Chrome 扩展程序那一套：外壳软件画，插件只给内容。
 * - logo：彩色图标，网页栏、顶栏、小窗头、插件页、设置里都用它；
 * - action：一颗图标（右下角能写角标）；点开 popup 小窗，外壳（340 宽、头、底、Esc 和点外面收起）软件画，插件只给中间；
 * - settingsPages：设置整页（和软件设置同一个框架），插件给左边的页和每页的内容；
 * - keys：插件自己的快捷键，进命令表（设置 › 快捷键能改、查冲突）。
 * 插件放到不是它作用的地方（只动网页的放进顶栏）时，拿到的 page 照样是右栏当前的网页；右栏没开网页时是 null，小窗里写「先打开一个网页」。
 */
import type { CodiconName } from '@cn/design'
import type { ComponentType } from 'react'
import type { CanvasNotesApi } from './api'

/** 彩色图标：18 格的 svg，颜色是插件自己的，不跟主题变 */
export type PluginLogo = ComponentType<{ size?: number }>

/** 右栏当前的网页 */
export interface WebPage {
  /** 网页标签的编号（插件按钮、网页里的状态按它对） */
  wcId: number
  url: string
  title: string
}

/** 图标右下角的角标（照 chrome.action.setBadgeText）：数字或一个记号 */
export interface PluginBadge {
  /** 写的字：数字用 badgeCount() 算（0 不写、过千写 999+）；暂停这种写一个记号「‖」 */
  text: string
  /** 读屏念的（「这一页已拦截 12 个」「已暂停」） */
  label?: string
  /** 灰底（暂停、停用）；默认深红底白字 */
  muted?: boolean
}

/** 一颗图标 */
export interface PluginAction {
  /** 角标：按当前网页给（是个 hook，网页里的状态变了跟着变） */
  useBadge?(page: WebPage | null): PluginBadge | null
  /** 亮着：图标下面一道强调色短线；是个 hook */
  useOn?(page: WebPage | null): boolean
  /** 点了直接做事、不开小窗：返回 true 是做了；不给、或返回 false 开小窗 */
  click?(page: WebPage | null): boolean
  /** 空网页（新标签页）上也能点开；不给时空网页上点了说「先打开一个网页」 */
  noPage?: boolean
}

/** 小窗右上角的状态：「已剪藏 · 14:32」（绿点）、「在 deeplearn.example 已暂停」（灰点） */
export interface PluginStatus {
  text: string
  /** 点的颜色：ok 绿、off 灰、warn 黄、err 红（字也红）；不给没有点 */
  tone?: 'ok' | 'off' | 'warn' | 'err'
  onClick?(): void
}

/** 小窗中间那块拿到的 */
export interface PluginPopupProps {
  page: WebPage | null
  onClose(): void
  /** 打开这个插件的设置整页（给了 pageId 直接到那一页） */
  openSettings(pageId?: string): void
  /** 底栏提示一句 */
  onNotice(t: string): void
}

export interface PluginPopup {
  Body: ComponentType<PluginPopupProps>
  /** 右上角的状态（hook）；没有就不写 */
  useStatus?(page: WebPage | null): PluginStatus | null
  /** 底部那一行右边；左边一直是「设置」 */
  Foot?: ComponentType<{ page: WebPage | null }>
}

/** 设置整页、设置 › 插件里看到的这个插件 */
export interface PluginInfoView {
  id: string
  name: string
  description: string
  enabled: boolean
  settings: Record<string, unknown>
}

/** 设置整页里一页拿到的 */
export interface PluginSettingsProps {
  info: PluginInfoView
  onChange(patch: Record<string, unknown>): void
  onNotice(t: string): void
}

export interface PluginSettingsPage {
  /** 这个插件里唯一（小窗里 openSettings(id) 直接到这一页） */
  id: string
  /** 页名（中文原句，画的时候翻） */
  name: string
  icon: CodiconName
  /** 页头那一句 */
  desc?: string
  Body: ComponentType<PluginSettingsProps>
}

export interface PluginSettingsGroup {
  name?: string
  pages: PluginSettingsPage[]
}

/** 插件自己的快捷键：进命令表（⌘K、设置 › 快捷键里能改、查冲突；网页有焦点时也收得到） */
export interface PluginKey {
  /** 全软件唯一的命令 id */
  id: string
  /** 命令名（中文原句，⌘K 画的时候翻） */
  name: string
  /** 默认的键（要带 ⌘ 或 ⌃）；不给就是没有默认键 */
  keys?: string
  hint?: string
  icon: CodiconName
  /** ⌘K 没打字时在哪一组（默认 web） */
  home?: string
  /** 键是插件自己那块接的（网页里接的 ⌥ 加字母）：表里列着、不能改 */
  fixed?: boolean
  /** 按下时：拿到右栏当前的网页（没开网页是 null） */
  run(page: WebPage | null): void
}

/** 插件在软件窗口里给的东西 */
export interface AppPlugin {
  id: string
  /** 单色图标：「⋯」菜单、⌘K 这类一排单色图标的地方 */
  icon: CodiconName
  logo?: PluginLogo
  action?: PluginAction
  popup?: PluginPopup
  settingsPages?: PluginSettingsGroup[]
  keys?: PluginKey[]
}

/** 翻界面文字：中文原句进、当前界面语言的句子出（句子要在软件的中文表里登记） */
export type Translate = (zh: string, params?: Record<string, string | number>) => string

/** 软件给受信任插件在窗口里的东西（插件只用它，不引软件里面的代码） */
export interface AppContext {
  id: string
  /** 调自己主进程那一半登记的方法 */
  call<T = unknown>(method: string, ...args: unknown[]): Promise<T>
  /** 收自己主进程那一半发的事件 */
  on(event: string, cb: (payload: unknown) => void): () => void
  /** 自己现在的说明、开没开、设置（主进程推过来就变） */
  info(): PluginInfoView | undefined
  /** hook：开关、设置变了重画 */
  useInfo(): PluginInfoView | undefined
  setSettings(patch: Record<string, unknown>): Promise<void>
  /** 打开自己的设置整页 */
  openSettings(pageId?: string): void
  /** 右栏网页 */
  web: {
    page(): WebPage | null
    /** 给某个网页里自己那一段脚本发命令 */
    command(wcId: number, cmd: string, arg?: unknown): void
    /** 网页里自己那一段脚本报上来的状态（hook） */
    usePageState<T>(wcId: number | undefined): T | undefined
    /** 右栏藏着时显示出来 */
    show(): void
    /** 在右栏开一个网址 */
    open(url: string, newTab: boolean): void
    /** 当前网页：重新载入、给焦点 */
    view(): { reload(): void; focus(): void } | null
    /** 开 / 关某个插件的小窗（null 关掉） */
    openPopup(id: string | null): void
  }
  /** 底栏说一句 */
  notice(text: string): void
  /** 界面语言 */
  locale: {
    t: Translate
    useT(): Translate
    lang(): 'zh' | 'en'
    /** 日期写法和软件别处一样（「11月6日」「昨天」） */
    when(ms: number, opts?: { time?: boolean }): string
  }
  /** 主进程报上来的错，去掉 Electron 加的前缀 */
  errText(e: unknown): string
  /** 公开接口（受信任的插件不受两组能力限制） */
  api: CanvasNotesApi
}

/** 受信任插件在窗口里那一半的写法：给它环境，它交回 AppPlugin */
export interface AppEntry {
  id: string
  activate(ctx: AppContext): AppPlugin
}

export const defineApp = (e: AppEntry): AppEntry => e

/** 角标的数（照 Chrome：角标只放得下四个字）：0 和不是数的不写，过千写 999+ */
export function badgeCount(n: number | null | undefined): string {
  if (!n || !Number.isFinite(n) || n < 0) return ''
  return n > 999 ? '999+' : String(Math.floor(n))
}
