/**
 * 视频资料（A 线，task-ubzwo）：视频插件、剪藏、课程笔记、别人的插件都经这一组用视频，同一个视频的字幕和画面只取一次。
 * - 纯函数（时间写法、附件放哪、相对链接）和视频自己的设置在 video-base.ts，软件和插件用同一份；
 * - chrome.canvasNotes.video 多两样：cues（取字幕：存着的、右栏正放着的）、frame（截某一秒的画面）；
 * - 受信任的插件在窗口里拿 ctx.video（这一页的视频、视频那一行、字幕、记下这一刻），在主进程里拿 ctx.video（视频资料的缓存、后台开一页视频截画面）。
 */
import type { ComponentType } from 'react'
import type { Cue } from './api'
import type { ClipTo } from './pairing'
import type { SubMode, VideoCue, VideoRef, VideoSettings, VideoSite } from './video-base'

export * from './video-base'

// ---------------------------------------------------------------- 右栏一页上的视频（窗口这边）

export interface VideoTrack {
  lang: string
  name: string
  auto: boolean
  stt?: boolean
}

export interface VideoMoment {
  t: number
  note: string
  path?: string
  asked?: boolean
  text?: string
}

/** 右栏某个网页上正在看的视频（插件看得到的那几样） */
export interface VideoPage {
  wcId: number
  key: string
  site: VideoSite
  title: string
  channel: string
  duration: number
  tracks: VideoTrack[]
  track: string | null
  subs: 'loading' | 'ready' | 'none' | 'login' | 'error'
  target: string | null
  translated: number
  total: number
  translating: boolean
  trFailed: number
  moments: VideoMoment[]
  /** 字幕全文那一篇（存好以后） */
  material: string | null
  off: boolean
  /** 正在生成字幕：下载音频 / 听写 / 翻译；出错时 error 是原因 */
  stt: { stage: 'download' | 'listen' | 'translate'; error?: string } | null
  /** 填了听写服务的密钥 */
  sttKey: boolean
  /** 选集：合集名、现在第几集（从 1 起）、每一集 */
  episodes: { title: string; current: number; items: { id: string; title: string }[] } | null
}

/** 播到哪 */
export interface VideoTick {
  t: number
  duration: number
  paused: boolean
}

/** 受信任的插件在窗口里拿到的视频（ctx.video） */
export interface AppVideo {
  /** 网址是不是一个视频（YouTube、B 站认得出的）；不是是 null */
  of(url: string | null | undefined): VideoRef | null
  /** 视频的网址、某一秒的网址 */
  watchUrl(v: VideoRef): string
  timeUrl(v: VideoRef, t: number): string
  /** 视频卡（封面、标题链接、频道 · 时长），剪藏、课程笔记写进笔记的同一种写法 */
  cardMd(v: VideoRef, meta: { title: string; channel: string; duration: number }, cover: string | null, opts: { comment: boolean }): string
  /** 视频的标题、频道、时长、封面网址；读不到是 null */
  meta(url: string): Promise<{ title: string; channel: string; duration: number; cover: string | null } | null>
  /** 某个网页上的视频：问一次 / hook（变了重画）/ 现在记着的 */
  state(wcId: number): Promise<VideoPage | null>
  useState(wcId: number | undefined): VideoPage | null
  stateOf(wcId: number): VideoPage | null
  /** 播到哪（hook） */
  useTick(wcId: number | undefined): VideoTick | null
  /** 这个视频的网站（视频那一行按网站记开没开）；认不出是 null */
  siteOf(st: VideoPage): string | null
  /** 视频自己的设置 */
  useSettings(): VideoSettings
  settings(): Promise<VideoSettings>
  setSettings(patch: Partial<VideoSettings>): Promise<VideoSettings>
  /** 视频那一行（视频页上画面下面那一条：记下这一刻、框一块问、时间轴和时刻）：开着没有、开关、在某个网站上自动显示 */
  strip: {
    useShown(wcId: number | undefined): boolean
    set(wcId: number, on: boolean): void
    toggle(wcId: number): void
    setSiteAuto(site: string, on: boolean): Promise<void>
  }
  /** 字幕：显示方式、翻成什么、用哪一条、重翻没翻成的、听写（生成字幕）和停下 */
  subs: {
    setMode(wcId: number, mode: SubMode): Promise<void>
    setTarget(code: string): Promise<void>
    pickTrack(wcId: number, id: string, mode: SubMode, off: boolean): Promise<void>
    retryTranslate(wcId: number): Promise<void>
    transcribe(wcId: number): Promise<void>
    stopTranscribe(wcId: number): Promise<void>
    /** 字幕翻成什么：和网页翻译用同一个（翻译插件的设置） */
    target(): string
    /** 能选的语言（代码、名字），语言代码的名字 */
    langs: readonly { code: string; name: string }[]
    langName(code: string): string
  }
  /** 记下这一刻、框一块问（和 ⌥S、⌥D 同一条路） */
  run(action: 'moment' | 'ask', wcId: number): void
  /**
   * 记下别处截好的一刻（Chrome 里截的画面，JPEG 的 base64），去处选好了不问（同 ctx.clip.pieceTo）：写法、附件、一次提交和 ⌥S 一样，
   * 没有字幕那几行；底栏说一句。回记进的那篇和写的时间（「12:34」）
   */
  momentTo(m: { url: string; title: string; t: number; duration: number; jpeg: string }, to: ClipTo): Promise<{ path: string; time: string }>
  /** 跳到第几秒 */
  seek(wcId: number, t: number): void
  /** 字幕来源的叫法：「B站 AI 字幕」「自动生成」；一条字幕的编号 */
  autoName(site: VideoSite): string
  trackId(t: Pick<VideoTrack, 'lang' | 'auto' | 'stt'>): string
  /** 选集列表（和视频那一行的选集弹层同一份），点一集换过去 */
  EpisodeList: ComponentType<{ st: VideoPage; onPick(): void }>
}

// ---------------------------------------------------------------- 主进程这边（受信任的插件）

/** 不显示的一页视频（网页栏的登录，静音）：等时长、跳到某一秒截一张、在这一页里取网址（带着这个网站的登录） */
export interface VideoTab {
  /** 这一页的 Electron WebContents（插件主进程那一半能直接用） */
  readonly wc: import('electron').WebContents
  /** 等 <video> 有了时长（最多 20 秒）：秒，没有视频是 0 */
  duration(): Promise<number>
  /** 跳到第 t 秒，等画面到了截一张 JPEG；截不到是 null */
  grab(t: number): Promise<Buffer | null>
  close(): void
}

/** 存着的一份字幕 */
export interface CueSet {
  track: string
  lang: string
  source: 'manual' | 'site-ai' | 'stt'
  cues: VideoCue[]
}

/** 受信任的插件在主进程里拿到的视频（ctx.video）：视频资料的缓存（软件数据目录 video-cache/，同一个视频只取一次）和后台开一页 */
export interface MainVideo {
  /** 网页地址当一个视频（别的网站的视频也行） */
  ref(pageUrl: string): VideoRef
  watchUrl(v: VideoRef): string
  timeUrl(v: VideoRef, t: number): string
  cardMd(v: VideoRef, meta: { title: string; channel: string; duration: number }, cover: string | null, opts: { comment: boolean }): string
  /** 网页字幕文件（WebVTT）读成一句一句 */
  parseVtt(text: string): { lang: string | null; cues: Cue[] }
  /** 存着的字幕；没有时 fetch 取一次（同时要的只取一次）存起来 */
  cuesOr(key: string, track: string | undefined, fetch: () => Promise<CueSet | null>): Promise<CueSet | null>
  info(key: string): { title: string; duration: number } | null
  putInfo(key: string, info: { title: string; duration: number }): void
  /** 某一秒的画面：存着就用，没有时 grab 截一张存起来；回缓存里的文件（截不到是 null） */
  frameOr(key: string, t: number, grab: () => Promise<Buffer | null>): Promise<string | null>
  /** 存着的画面：第几秒、多大 */
  frames(key: string): { t: number; bytes: number }[]
  /** 把存着的那一张拷到库里（dest 是绝对路径）；笔记不引用缓存里的文件 */
  copyFrame(key: string, t: number, dest: string): boolean
  /** 后台开一页（不显示、静音，带着网页栏的登录）；signal 停了自己关 */
  open(url: string, signal: AbortSignal): Promise<VideoTab>
}

// ---------------------------------------------------------------- chrome.canvasNotes.video 多的两样

declare module './api' {
  interface VideoApi {
    /** 取字幕：视频资料里存着的；没有时右栏正放着这个视频就用它读到的那一条；都没有是 null。要 host_permissions 盖住视频网站 */
    cues(url: string): Promise<{ title: string; cues: Cue[]; source: 'manual' | 'site-ai' | 'stt' } | null>
    /** 截某一秒的画面：存着就用，没有时后台开这个视频截一张（存起来）；回 JPEG 的 base64，截不到是 null。要 host_permissions 盖住视频网站 */
    frame(url: string, seconds: number): Promise<{ jpeg: string } | null>
  }
}

declare module './app' {
  interface AppContext {
    video: AppVideo
  }
}

declare module './main' {
  interface MainContext<S> {
    video: MainVideo
  }
}
