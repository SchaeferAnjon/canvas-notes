/**
 * 「视频」界面这半（task-0cdg7，2026-12-12 用户定「自带插件各自独立」，从「视频和翻译」拆出来；设计页「自带插件六个」视频一节）：
 * - 网页栏上一颗紫色圆形图标：点了先开小窗（popup.tsx：这一页的视频、显示 / 隐藏视频条、字幕语言和字幕翻译、时刻列表）；
 *   视频条（软件的视频那一行，ctx.video.strip 管开着没有）从小窗里开，⌥V、视频条右端的 × 照旧，图标下一道短线表示视频条开着；
 *   角标是这个视频记下了几个时刻。
 * - 设置整页（settings.tsx）：视频条、字幕、记下这一刻、框一块问、快捷键、关于。
 * 视频自己的设置存在本机（软件的视频那一层），主进程那半 main/ 只登记开关；插件关了视频条和视频快捷键都不管用。只引 @cn/plugin-api（2026-12-12 照插件规范改，task-ubzwo）。
 * 字幕翻译用「翻译」插件的翻译服务和目标语言。
 */
import { type AppPlugin, defineApp, type PluginSettingsGroup, type WebPage } from '@cn/plugin-api/app'
import { badgeCount } from '@cn/plugin-api/ui'
import { ID } from '../shared'
import { bind, ctx } from './ctx'
import { VideoLogo } from './logo'
import { useVideoStatus, VideoPopup } from './popup'
import { AboutPane, AskPane, KeysPane, MomentPane, SubsPane, ToolsPane } from './settings'
import './video-plugin.css'

/** 设置整页的页（页名、说明在 scripts/i18n.mjs 登记，画的时候翻） */
const PAGES: PluginSettingsGroup[] = [
  {
    name: '视频',
    pages: [
      { id: 'tools', name: '视频条', icon: 'device-camera-video', desc: '记下这一刻、框一块问、时间轴和时刻；在小窗里显示或隐藏', Body: ToolsPane },
      { id: 'subs', name: '字幕', icon: 'comment', desc: '双语字幕和字幕翻译；没有字幕的视频把声音转成文字', Body: SubsPane },
      { id: 'moment', name: '记下这一刻', icon: 'device-camera', desc: '把视频这一秒记进配对的笔记', Body: MomentPane },
      { id: 'ask', name: '框一块问', icon: 'screen-full', desc: '在画面上框一块问 AI，回答记进配对的笔记', Body: AskPane },
    ],
  },
  {
    name: '关于',
    pages: [
      { id: 'keys', name: '快捷键', icon: 'record-keys', desc: '在 设置 › 快捷键 里也能改', Body: KeysPane },
      { id: 'about', name: '关于', icon: 'info', Body: AboutPane },
    ],
  },
]

const isVideo = (page: WebPage | null) => !!page && !!ctx().video.stateOf(page.wcId)

const plugin: AppPlugin = {
  id: ID,
  icon: 'device-camera-video',
  logo: VideoLogo,
  action: {
    // 亮着（图标下一道短线）：视频条开着
    useOn: (page) => ctx().video.strip.useShown(page?.wcId),
    // 角标：这个视频记下了几个时刻（和剪藏「这一页剪过几段」同一个样子）
    useBadge(page) {
      const n = ctx().video.useState(page?.wcId)?.moments.length ?? 0
      return n ? { text: badgeCount(n), label: `这个视频记下了 ${n} 个时刻` } : null
    },
  },
  popup: { Body: VideoPopup, useStatus: useVideoStatus },
  settingsPages: PAGES,
  commands(page: WebPage | null) {
    // 视频页上：显示 / 隐藏视频条（同 ⌥V、小窗里的大按钮）
    return page && isVideo(page) ? [{ id: 'video-tools', home: 'web', name: '显示 / 隐藏视频条', hint: '视频页', icon: 'device-camera-video', run: () => ctx().video.strip.toggle(page.wcId) }] : []
  },
}

export const videoApp = defineApp({
  id: ID,
  activate(c) {
    bind(c)
    return plugin
  },
})
