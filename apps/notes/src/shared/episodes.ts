/**
 * 选集（task-9cgge）：一个视频所在的那一组视频——B站合集（ugc_season）、B站分 P（pages）、YouTube 播放列表（list=）——
 * 每一集的编号、标题、时长、网址，哪一集是现在放的。视频条「选集」、视频插件小窗、课程笔记「认课程」读同一份。
 * 纯函数，不碰 Electron 和网页；网页里怎么取原始数据在 main/video/page.ts 的 episodesRaw（换集后网页的 __INITIAL_STATE__ /
 * ytInitialData 停在最先打开的那一集，那边先看播放器和网页组件现在的数据）。
 */
import { type Site, videoOf } from './video'

export type EpisodesKind = 'season' | 'parts' | 'playlist'

export interface Episode {
  /** 换集用的编号：B站合集是 BV 号，分 P 是「p<第几P>」，YouTube 是视频 id */
  id: string
  /** 第几集（从 1 起） */
  index: number
  title: string
  /** 秒；不知道是 0 */
  duration: number
  /** 这一集的网址（网页里找不到列表时直接打开它） */
  url: string
  /** 现在放的就是这一集 */
  current: boolean
}

export interface Episodes {
  site: Site
  /** 合集、分 P、播放列表 */
  kind: EpisodesKind
  /** 合集名 / 视频标题（分 P）/ 播放列表名 */
  title: string
  items: Episode[]
  /** 现在放的是第几集（从 1 起）；列表里没有现在这个视频时是 0 */
  current: number
}

/** B站视频信息（网页的 __INITIAL_STATE__.videoData 或 /x/web-interface/view 的 data）里选集要的几样，字段照真接口 */
export interface BiliViewRaw {
  bvid?: string
  title?: string
  pages?: { cid?: number; page?: number; part?: string; duration?: number }[]
  ugc_season?: {
    title?: string
    sections?: { title?: string; episodes?: { bvid?: string; title?: string; arc?: { duration?: number }; page?: { duration?: number } }[] }[]
  }
}

/**
 * B站：有合集（两集以上）列合集，没有合集、视频有两个以上分 P 列分 P，都没有给 null（视频条不显示「选集」）。
 * cur：播放器报的现在放的（bvid、第几 P）；origin：网页的网站（测试时是本机假网站），每一集的网址照它拼
 */
export function biliEpisodes(v: BiliViewRaw | null | undefined, cur: { bvid: string; p?: number }, origin = 'https://www.bilibili.com'): Episodes | null {
  if (!v) return null
  const eps = (v.ugc_season?.sections ?? []).flatMap((s) => s.episodes ?? []).filter((e): e is typeof e & { bvid: string } => typeof e.bvid === 'string' && /^BV[0-9A-Za-z]{10}$/.test(e.bvid))
  if (eps.length > 1) {
    const items = eps.map((e, i) => ({
      id: e.bvid,
      index: i + 1,
      title: (e.title ?? '').trim() || e.bvid,
      duration: Number(e.arc?.duration ?? e.page?.duration) || 0,
      url: `${origin}/video/${e.bvid}`,
      current: e.bvid === cur.bvid,
    }))
    return { site: 'bilibili', kind: 'season', title: (v.ugc_season?.title ?? '').trim() || (v.title ?? ''), items, current: items.find((x) => x.current)?.index ?? 0 }
  }
  const pages = v.pages ?? []
  if (pages.length > 1 && v.bvid && v.bvid === cur.bvid) {
    const p = cur.p ?? 1
    const items = pages.map((x, i) => {
      const n = Number(x.page) || i + 1
      return { id: `p${n}`, index: i + 1, title: (x.part ?? '').trim() || `P${n}`, duration: Number(x.duration) || 0, url: `${origin}/video/${v.bvid}${n > 1 ? `?p=${n}` : ''}`, current: n === p }
    })
    return { site: 'bilibili', kind: 'parts', title: (v.title ?? '').trim(), items, current: items.find((x) => x.current)?.index ?? 0 }
  }
  return null
}

/** YouTube 播放列表（网页里 ytd-playlist-panel-renderer 的 data 或 ytInitialData 里的 playlist.playlist），网页里先挑出这几样 */
export interface YtPlaylistRaw {
  title?: string
  playlistId?: string
  items?: { videoId?: string; title?: string; length?: string }[]
}

/** 「1:02:03」「4:15」→ 秒 */
export function clockSeconds(s: string | undefined): number {
  const parts = (s ?? '').trim().split(':')
  if (!parts.length || parts.some((x) => !/^\d+$/.test(x))) return 0
  return parts.reduce((n, x) => n * 60 + Number(x), 0)
}

/** YouTube：播放列表里两个以上视频才算；cur 是现在放的视频 id */
export function ytEpisodes(pl: YtPlaylistRaw | null | undefined, cur: string, origin = 'https://www.youtube.com'): Episodes | null {
  const list = (pl?.items ?? []).filter((x): x is typeof x & { videoId: string } => typeof x.videoId === 'string' && /^[\w-]{6,20}$/.test(x.videoId))
  if (list.length < 2) return null
  const q = pl?.playlistId ? `&list=${encodeURIComponent(pl.playlistId)}` : ''
  const items = list.map((x, i) => ({ id: x.videoId, index: i + 1, title: (x.title ?? '').trim() || x.videoId, duration: clockSeconds(x.length), url: `${origin}/watch?v=${x.videoId}${q}&index=${i + 1}`, current: x.videoId === cur }))
  return { site: 'youtube', kind: 'playlist', title: (pl?.title ?? '').trim(), items, current: items.find((x) => x.current)?.index ?? 0 }
}

/** 网址里带的播放列表（YouTube 的 list=）：没有就不去网页里找选集 */
export function playlistOf(url: string): string | null {
  try {
    const u = new URL(url)
    return videoOf(url)?.site === 'youtube' ? u.searchParams.get('list') : null
  } catch {
    // 网址写坏了
    return null
  }
}
