/**
 * 视频资料里不碰界面、不碰 Electron 的那一半（A 线，task-ubzwo）：时间写法、文件名、附件放哪、相对链接，视频自己的设置的类型和默认值。
 * 软件的 shared/video.ts、shared/video-api.ts 从这里转出同一份（经 '@cn/plugin-api/video-base'，不带 video.ts 里给 AppContext、MainContext 加的那几样）。
 */
import type { Cue } from './api'

// ---------------------------------------------------------------- 纯函数（软件 shared/video.ts 转出同一份）

/** 秒写成 03:42、1:03:42 */
export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`
}

/** 截图的文件名用：03-42 */
export const timeSlug = (sec: number) => fmtTime(sec).replace(/:/g, '-')

/** 视频标题当文件名：去掉文件名里不能有的字，最长 80 */
export function safeTitle(t: string): string {
  const s = t.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return s || '视频'
}

/** 笔记里指向库里另一个文件的相对链接（图片按笔记所在的文件夹算），空格和括号转义 */
export function relLink(notePath: string, target: string): string {
  const from = notePath.split('/').slice(0, -1)
  const to = target.split('/')
  let i = 0
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++
  const rel = [...from.slice(i).map(() => '..'), ...to.slice(i)].join('/')
  return rel.replace(/[()\s]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))
}

export type VideoSite = 'youtube' | 'bilibili' | 'web'

/** 一个视频：YouTube 的 v、B 站的 BV 号（分 P 带 p）；别的网站的视频 site 是 web、url 是网页地址 */
export interface VideoRef {
  site: VideoSite
  id: string
  p?: number
  /** site:id，找同一个视频用 */
  key: string
  url?: string
}

/** 附件放哪：附件/视频/<站>-<id>[-p2]/ */
export const attachDir = (v: Pick<VideoRef, 'site' | 'id' | 'p'>) => `附件/视频/${v.site}-${v.id}${v.p && v.p > 1 ? `-p${v.p}` : ''}`

/** 字幕的一句（带译文的那种） */
export interface VideoCue extends Cue {
  tr?: string
}

// ---------------------------------------------------------------- 视频自己的设置（存在软件的视频那一层，不在插件设置里）

/** 字幕怎么显示：双语 / 只看译文 / 只看原文 / 关 */
export type SubMode = 'bi' | 'tr' | 'orig' | 'off'
/** 盖在画面上 / 放在画面下面 */
export type SubPlace = 'over' | 'below'
export interface VideoKeys {
  /** 记下这一刻（默认 ⌥S） */
  moment: string
  /** 框一块问（默认 ⌥D） */
  ask: string
}
export type VideoTools = 'last' | 'hide'
export type VideoKeysOn = 'video' | 'all'

export interface VideoSettings {
  mode: SubMode
  place: SubPlace
  /** 打开视频就开字幕 */
  autoSubs: boolean
  /** 存字幕全文时带译文 */
  withTranslation: boolean
  keys: VideoKeys
  /** 视频的快捷键在哪儿归画布笔记：video 只在视频页上，all 所有网页上 */
  keysOn: VideoKeysOn
  /** 没字幕的视频打开就自动生成字幕（要花钱），默认关 */
  autoStt: boolean
  /** 打开视频网页时视频那一行：last 和上次一样（按网站记，toolSites），hide 不显示 */
  tools: VideoTools
  /** 视频那一行开着的网站（主机名，去掉 www.） */
  toolSites: string[]
  /** 视频那一行隐藏时按 ⌥S、⌥D：show 记下并显示，only 只记下 */
  hiddenKeys: 'show' | 'only'
  /** 时间轴上的时刻：all 刻度和问过的，ticks 都画成刻度 */
  marks: 'all' | 'ticks'
  /** 时刻列表：time 按时间，latest 倒序 */
  order: 'time' | 'latest'
  /** 原文语言：auto 自动识别 */
  srcLang: string
}

export const DEFAULT_VIDEO_KEYS: VideoKeys = { moment: 'Alt+KeyS', ask: 'Alt+KeyD' }

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  mode: 'bi',
  place: 'over',
  autoSubs: true,
  withTranslation: true,
  keys: DEFAULT_VIDEO_KEYS,
  keysOn: 'video',
  autoStt: false,
  tools: 'last',
  toolSites: [],
  hiddenKeys: 'show',
  marks: 'all',
  order: 'time',
  srcLang: 'auto',
}

