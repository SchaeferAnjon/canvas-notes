/**
 * 视频工具（字幕、记下这一刻、框一块问、时间轴和时刻那一条，VideoStrip）开着没有（task-m73jf，2026-12-11 用户定「点了才出现」）：
 * 打开视频网页时什么都不多出来；网页栏「视频」小窗里的大按钮、按 ⌥V、点那一条右端的 × 才开关（task-0cdg7 起点图标先开小窗）。
 * 同一个网站下次照上次（视频设置 toolSites，本机记）；设置里选了「不显示」时只管这一页，不记。
 */
import { useSyncExternalStore } from 'react'
import { watchUrl } from '../../shared/video'
import { toolSite, type VideoState } from '../../shared/video-api'
import { pluginInfo, usePlugins, webHost } from '../plugins/host'
import { setVideoSettings, useVideoSettings, useVideoState, videoSettingsNow, videoStateOf } from './store'

/** 这一页自己开过、收过（不看网站记的）：webContents id → 开着没有 */
let own = new Map<number, boolean>()
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

/** 这个视频页是哪个网站：右栏当前网页的网址，不是当前的（后台标签页）用视频自己的网址 */
export function siteOfVideo(st: VideoState): string | null {
  const page = webHost()?.page()
  return toolSite(page && page.wcId === st.wcId ? page.url : (st.url ?? watchUrl(st)))
}

/** 「视频」插件开着没有（插件面板里关了：视频条、⌥V ⌥S ⌥D 这些都不管用；插件表还没读到时当开着） */
export const videoPluginOn = () => pluginInfo('video')?.enabled !== false

function shown(st: VideoState | null, sites: readonly string[], tools: 'last' | 'hide'): boolean {
  if (!st || !videoPluginOn()) return false
  const mine = own.get(st.wcId)
  if (mine !== undefined) return mine
  const site = siteOfVideo(st)
  return tools === 'last' && !!site && sites.includes(site)
}

/** 这个网页的视频工具开着没有（不是视频页是 false） */
export function toolsShown(wcId: number): boolean {
  const s = videoSettingsNow()
  return shown(videoStateOf(wcId), s.toolSites, s.tools)
}

export function useToolsShown(wcId: number | undefined): boolean {
  usePlugins()
  const st = useVideoState(wcId)
  const s = useVideoSettings()
  useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => own,
  )
  return shown(st, s.toolSites, s.tools)
}

/** 开 / 关这个网页的视频工具；「和上次一样」时这个网站记下来（下次打开这个网站的视频照这样） */
export function setTools(wcId: number, on: boolean) {
  const st = videoStateOf(wcId)
  if (!st) return
  own = new Map(own).set(wcId, on)
  emit()
  const s = videoSettingsNow()
  const site = siteOfVideo(st)
  if (s.tools === 'last' && site) void setSiteAuto(site, on)
}

export const toggleTools = (wcId: number) => setTools(wcId, !toolsShown(wcId))

/** 「在 tube.example 上自动显示」：这个网站在不在记着的名单里 */
export async function setSiteAuto(site: string, on: boolean) {
  const list = videoSettingsNow().toolSites
  if (list.includes(site) === on) return
  await setVideoSettings({ toolSites: on ? [...list, site] : list.filter((x) => x !== site) })
}
