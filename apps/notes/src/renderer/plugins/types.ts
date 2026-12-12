/**
 * 内置插件在界面这边的接口（主进程那边见 main/plugins/host.ts，总说明见 shared/plugins.ts，怎么接见同目录 README.md）。
 *
 * 我们自己的插件（剪藏、视频、翻译、拦广告……）照 Chrome 扩展程序那一套（设计页「网页栏自己的插件」）：
 * - logo：一颗彩色图标，网页栏、小窗头、插件面板、设置里都用它；
 * - action：网页栏彩色插件那一排里的一颗（和 Chrome 插件同大小同排法），右下角能写角标；
 * - popup：点图标弹的小窗，外壳（340 宽、头、底、对齐、Esc 和点外面收起）框架画，插件只给中间；
 * - settingsPages：设置整页（和软件设置同一个框架），插件给左边的页和每页的内容；
 * - keys：插件自己的快捷键，进命令表（设置 › 快捷键能改、查冲突），按下时交给插件。
 * 另外几样：「⋯」里的 menuItem / PageMenu、不画东西的 background、自己画外壳的 FreePopup（书签管家）、⌘K 的 commands、设置 › 插件里的一块 Settings。
 */
import { type CodiconName } from '@cn/design'
import type { ComponentType } from 'react'
import type { PluginInfo } from '../../shared/plugins'
import type { PaletteCommand } from '../Palette'
import type { PluginLogo } from './logos'

/** 右栏当前的网页 */
export interface WebPage {
  /** webContents id（插件按钮、网页里的状态按它对） */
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
  /** 灰底（暂停、停用）；默认深红底白字，照原型 */
  muted?: boolean
}

/** 网页栏彩色插件那一排里的一颗 */
export interface PluginAction {
  /** 角标：按当前网页给（是个 hook，网页里的状态变了跟着变） */
  useBadge?(page: WebPage | null): PluginBadge | null
  /** 亮着：图标下面一道强调色短线（视频工具开着）；是个 hook */
  useOn?(page: WebPage | null): boolean
  /**
   * 点了直接做事、不开小窗（照 chrome.action 能按标签页决定点图标是弹小窗还是做事）：返回 true 是做了；
   * 不给、或返回 false 开小窗
   */
  click?(page: WebPage | null): boolean
  /** 空网页（新标签页）上也能点开；不给时空网页上点了说「先打开一个网页」 */
  noPage?: boolean
}

/** 小窗右上角的状态：「已剪藏 · 14:32」（绿点）、「在 deeplearn.example 已暂停」（灰点） */
export interface PluginStatus {
  text: string
  /** 点的颜色：ok 绿、off 灰、warn 黄、err 红（字也红，「4 段未翻译」）；不给没有点 */
  tone?: 'ok' | 'off' | 'warn' | 'err'
  /** 能点（剪过的点了打开那篇） */
  onClick?(): void
}

/** 小窗中间那块拿到的 */
export interface PluginPopupProps {
  page: WebPage | null
  /** 收起小窗 */
  onClose(): void
  /** 打开这个插件的设置整页（给了 pageId 直接到那一页） */
  openSettings(pageId?: string): void
  /** 底栏提示一句 */
  onNotice(t: string): void
}

/** 小窗：外壳（头上图标、名字、右上状态，底下「设置」一行）框架画，插件只给中间 */
export interface PluginPopup {
  Body: ComponentType<PluginPopupProps>
  /** 右上角的状态（hook）；没有就不写（默认状态不加字） */
  useStatus?(page: WebPage | null): PluginStatus | null
  /** 底部那一行右边（用哪家 AI、规则多久前更新）；左边一直是「设置」 */
  Foot?: ComponentType<{ page: WebPage | null }>
}

/** 设置整页里一页拿到的：和老的 Settings 一块同样的三样 */
export interface PluginSettingsProps {
  info: PluginInfo
  onChange(patch: Record<string, unknown>): void
  onNotice(t: string): void
}

/** 设置整页左边的一页 */
export interface PluginSettingsPage {
  /** 这个插件里唯一（小窗里 openSettings(id) 直接到这一页） */
  id: string
  /** 页名（中文原句，画的时候翻；登记在 scripts/i18n.mjs） */
  name: string
  icon: CodiconName
  /** 页头那一句（这页管什么） */
  desc?: string
  Body: ComponentType<PluginSettingsProps>
}

/** 设置整页左边的一组（「基本」「规则」「关于」） */
export interface PluginSettingsGroup {
  name?: string
  pages: PluginSettingsPage[]
}

/** 插件自己的快捷键：进命令表（⌘K、设置 › 快捷键里能改、查冲突；网页有焦点时主进程转回来） */
export interface PluginKey {
  /** 全软件唯一的命令 id（记在 .canvas-notes/命令.json；别和命令表的撞，test/plugin-frame.test.ts 查） */
  id: string
  /** 命令名（中文原句，⌘K 画的时候翻） */
  name: string
  /** 默认的键（要带 ⌘ 或 ⌃）；不给就是没有默认键、能自己设 */
  keys?: string
  hint?: string
  icon: CodiconName
  /** ⌘K 没打字时在哪一组（默认 web） */
  home?: string
  /** 键是插件自己那块接的（网页预加载里接的 ⌥ 加字母，像双语翻译 ⌥A）：表里列着、不能改 */
  fixed?: boolean
  /** 按下（或 ⌘K 里点）时：拿到当前网页（右栏没开网页时是 null） */
  run(page: WebPage | null): void
}

export interface RendererPlugin {
  id: string
  /** 单色图标：「⋯」菜单、⌘K 这类一排单色图标的地方 */
  icon: CodiconName
  /** 彩色图标：网页栏那一排、小窗头、插件面板、设置 › 插件、设置整页左上角 */
  logo?: PluginLogo
  /** 网页栏彩色插件那一排的一颗（要有 logo） */
  action?: PluginAction
  /** 点图标弹的小窗 */
  popup?: PluginPopup
  /** 设置整页（左边的组和页）；给了就在设置 › 插件、插件面板、小窗齿轮都能进 */
  settingsPages?: PluginSettingsGroup[]
  /** 自己的快捷键 */
  keys?: PluginKey[]
  /** 「⋯」菜单「这一页」组里一项（快捷键在那里看得到，双语翻译）：keys 是命令表里的 id，右边写它现在的键 */
  menuItem?: { label: string; keys?: string; run(page: WebPage | null): void }
  /**
   * 网页栏开着时一直挂着、不画东西的一块（插件在这里接键、听网页报上来的状态，比如双语翻译没翻成时自己开小窗）：
   * 网页栏顶上那一排展开时挂上，onPopup 开 / 关这个插件的小窗
   */
  background?: ComponentType<{ page: WebPage | null; onPopup(id: string | null): void }>
  /** 自己画外壳的弹窗（书签管家：地址栏星星开的小卡、整理全部书签）；新插件用 popup。mode 是 this-page 时只管这一页，all 是整理全部 */
  FreePopup?: ComponentType<{ page: WebPage | null; mode?: 'this-page' | 'all'; onClose(): void }>
  /** 「⋯」菜单里的项（role=menuitem 的按钮），比如书签管家的「稍后再看」；做完调 onDone 收起菜单 */
  PageMenu?: ComponentType<{ page: WebPage | null; onDone(): void; onNotice(t: string): void }>
  /**
   * PageMenu 那一项在「⋯」里的身份（藏起、换顺序按它记，.canvas-notes/命令.json）、放在哪一组（page 这一页 / site 这个网站，DESIGN.v3 9.3），
   * 和「调整这个菜单…」时画的名字、图标
   */
  pageMenu?: { id: string; group?: 'page' | 'site'; label: string; icon: CodiconName }
  /** ⌘F 面板里的命令（keys 里的会自动加进来，不用再写） */
  commands?(page: WebPage | null): PaletteCommand[]
  /** 设置 › 插件里这个插件的那一块（没有 settingsPages 的插件用；有了就换成一颗「设置」进整页） */
  Settings?: ComponentType<PluginSettingsProps>
}
