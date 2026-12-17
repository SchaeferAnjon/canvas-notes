/**
 * 在视频网页里（网页自己的环境，播放器的接口在那里）跑的几段小脚本：读视频的说明和字幕列表、让播放器去取某条字幕、截一帧。
 * 都包在 try 里、只读不写网站的数据；拿不到就给 null。认视频、字幕轨、选集的几段原文在 shared/video-page.ts（iPad 版同一份）。
 */
import type { WebContents } from 'electron'
import { type PageFn, VIDEO_PAGE } from '../../shared/video-page'

export interface YtInfo {
  videoId: string
  title: string
  author: string
  length: number
  tracks: { languageCode?: string; kind?: string; name?: { simpleText?: string; runs?: { text?: string }[] } }[]
  chapters: { start: number; title: string }[]
  ad: boolean
}

export interface BiliInfo {
  bvid: string
  cid: number
  aid: number
  title: string
  owner: string
  duration: number
  pic: string
}

const run = <T>(wc: WebContents, code: string, async = false): Promise<T | null> =>
  wc.isDestroyed() ? Promise.resolve(null) : (wc.executeJavaScript(`(${async ? 'async ' : ''}() => { try { ${code} } catch (e) { return null } })()`, false) as Promise<T | null>).catch(() => null)

/**
 * 在网页里取一个地址（带着网页栏里这个网站的登录 cookie，和网页自己发的请求一样）：回答的正文，没取到是空串。
 * YouTube 换字幕语言、B站问播放器接口要字幕地址都用它；不读用户 Chrome 里的东西
 */
export const pageFetch = (wc: WebContents, url: string) =>
  run<string>(wc, `const r = await fetch(${JSON.stringify(url)}, { credentials: 'include' }); return r.ok ? await r.text() : ''`, true).then((t) => t ?? '')

/** shared/video-page.ts 里的一段（iPad 版用同一份）：参数按名字交进去 */
const runPage = <T>(wc: WebContents, name: keyof typeof VIDEO_PAGE, ...args: unknown[]) => {
  const f: PageFn = VIDEO_PAGE[name]
  return run<T>(wc, `${f.args.map((a, i) => `const ${a} = ${JSON.stringify(args[i])};`).join(' ')}\n${f.body}`, f.async)
}

export const ytInfo = (wc: WebContents) => runPage<YtInfo>(wc, 'ytInfo')

/** 让 YouTube 播放器去取这条字幕（我们从它的请求里读）；在放广告时不动 */
export const ytLoadTrack = (wc: WebContents, lang: string, auto: boolean) => runPage<boolean>(wc, 'ytLoadTrack', auto ? { languageCode: lang, kind: 'asr' } : { languageCode: lang })

/** B站视频页现在放的是哪个视频（bvid、cid、aid）和它的说明（第 p 个分 P；api：https://api.bilibili.com，测试时是本机假网站） */
export const biliInfo = (wc: WebContents, p: number, api: string) => runPage<BiliInfo>(wc, 'biliInfo', p, api)

/** 选集要的原始数据（task-9cgge，解析在 shared/episodes.ts） */
export const episodesRaw = (wc: WebContents, site: 'bilibili' | 'youtube', api: string) => {
  type Raw = { origin: string; bili?: { cur: { bvid: string; p: number }; view: unknown }; yt?: { cur: string; list: unknown } }
  return site === 'bilibili' ? runPage<Raw>(wc, 'biliEpisodesRaw', api) : runPage<Raw>(wc, 'ytEpisodesRaw')
}

/** 换到选集里的另一集：点网页自己的选集列表；网页里找不到那一项给 false（调用的整页打开那一集的网址） */
export const clickEpisode = (wc: WebContents, site: 'bilibili' | 'youtube', id: string, index: number) => runPage<boolean>(wc, site === 'bilibili' ? 'biliClickEpisode' : 'ytClickEpisode', id, index)

/** 现在播到哪 */
export const currentTime = (wc: WebContents) => run<number>(wc, `const v = document.querySelector('video'); return v ? v.currentTime : null`)

/** 截一帧：视频原始分辨率缩到长边 1280，JPEG 0.82；box 给了就在图上画一个框（问 AI 的那块） */
export const grabFrame = (wc: WebContents, box: { x: number; y: number; w: number; h: number } | null) =>
  run<{ data: string; t: number; w: number; h: number } | { error: string }>(
    wc,
    `const vs = [...document.querySelectorAll('video')].filter((v) => v.videoWidth)
    const v = vs.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]
    if (!v) return { error: '网页里没有正在放的视频' }
    const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * k)
    c.height = Math.round(v.videoHeight * k)
    const g = c.getContext('2d')
    g.drawImage(v, 0, 0, c.width, c.height)
    const box = ${JSON.stringify(box)}
    if (box) {
      g.strokeStyle = '#9A48AD'
      g.lineWidth = Math.max(3, c.width / 320)
      g.strokeRect(box.x * c.width, box.y * c.height, box.w * c.width, box.h * c.height)
    }
    try {
      return { data: c.toDataURL('image/jpeg', 0.82), t: v.currentTime, w: c.width, h: c.height }
    } catch (e) {
      return { error: 'tainted' }
    }`,
  )

/** 视频在网页里的位置（画布被污染时用 capturePage 截屏幕上那一块） */
export const videoRect = (wc: WebContents) =>
  run<{ x: number; y: number; width: number; height: number; t: number }>(
    wc,
    `const v = [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]
    if (!v) return null
    const r = v.getBoundingClientRect()
    return { x: Math.max(0, Math.round(r.left)), y: Math.max(0, Math.round(r.top)), width: Math.round(r.width), height: Math.round(r.height), t: v.currentTime }`,
  )
