/**
 * 内置插件在界面这边的接口（主进程那边见 main/plugins/host.ts，总说明见 shared/plugins.ts，怎么接见同目录 README.md）。
 *
 * 插件给的东西（logo、action、popup、settingsPages、keys）和它们的类型在公开接口包 @cn/plugin-api/app，照规范写的插件
 * （拦广告）只引那个包；这里是软件自己的那一份：在那上面再加几样老写法（「⋯」菜单、⌘K 命令、自己画外壳的弹窗、设置 › 插件里一块），
 * 其余七个插件改成照规范写以后这几样跟着去掉。
 */
import type { AppPlugin, PluginSettingsPage as ApiSettingsPage, PluginSettingsProps as ApiSettingsProps, WebPage } from '@cn/plugin-api/app'
import type { ComponentType } from 'react'
import type { PluginInfo } from '../../shared/plugins'
import type { PaletteCommand } from '../Palette'

export type { PluginAction, PluginBadge, PluginKey, PluginPopup, PluginPopupProps, PluginStatus, WebPage } from '@cn/plugin-api/app'

/** 设置整页一页拿到的：软件这边给的是完整的插件信息（老写法的插件读 permissions）；照规范写的只用公开的那几样 */
export interface PluginSettingsProps extends Omit<ApiSettingsProps, 'info'> {
  info: PluginInfo
}
export interface PluginSettingsPage extends Omit<ApiSettingsPage, 'Body'> {
  Body: ComponentType<PluginSettingsProps>
}
export interface PluginSettingsGroup {
  name?: string
  pages: PluginSettingsPage[]
}

export interface RendererPlugin extends Omit<AppPlugin, 'settingsPages' | 'commands'> {
  settingsPages?: PluginSettingsGroup[]
  /** ⌘F 面板里的命令（keys 里的会自动加进来，不用再写） */
  commands?(page: WebPage | null): PaletteCommand[]
  /** 设置 › 插件里这个插件的那一块（没有 settingsPages 的插件用；有了就换成一颗「设置」进整页） */
  Settings?: ComponentType<PluginSettingsProps>
}
