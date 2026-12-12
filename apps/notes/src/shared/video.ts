
/**
 * 看视频（方向 A「视频条」）用的纯函数：认 YouTube / B 站的视频页、拼带时间的链接、拆字幕、
 * 时刻和视频卡的 md 写法、字幕全文那一篇、记到哪的规矩、白板「时刻」列。主进程、界面、网页预加载、测试都用，不碰 Electron。
 */
import { defaultKeysOf } from './cmd-table'
import { catName } from './categories'
import { onVaultLang, vaultLang } from './i18n/vault'

/** web：别的网站上的视频（Vimeo、课程网站、随便哪个带 <video> 的网页），按网页地址认 */
export type Site = 'youtube' | 'bilibili' | 'web'

export interface VideoRef {
  site: Site
  /** YouTube 的 v、B 站的 BV 号 */
  id: string
  /** B 站分 P（第几 P，从 1 起）；YouTube 没有 */
  p?: number
  /** site:id，存「看到哪」、找同一个视频用 */
  key: string
  /** 别的网站的视频（site 是 web）：网页地址（id 是它算出来的一串，能当文件夹名） */
  url?: string
}

/** 别的网站视频的 id → 网页地址（这个进程里认过的） */
const webUrls = new Map<string, string>()

/** 一串字算成短的、能当文件夹名的 id（FNV-1a 两遍，36 进制） */
function shortHash(s: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x811c9dc5) >>> 0
  }
  return a.toString(36) + b.toString(36)
}

/**
 * 别的网站上的视频（网页里有 <video>、不是 YouTube / B 站）：按网页地址（去掉 # 后面的）认。
 * 以前只认 YouTube、B 站的地址，别的网站的视频没有视频条、没有双语字幕
 */
export function webVideoRef(pageUrl: string): VideoRef {
  const u = new URL(pageUrl)
  u.hash = ''
  const url = u.toString()
  const id = shortHash(url)
  webUrls.set(id, url)
  return { site: 'web', id, url, key: `web:${id}` }
}

/** 端到端测试：本机假的视频页当成 YouTube（CN_VIDEO_TEST_ORIGIN=http://127.0.0.1:端口） */
let testOrigin: string | null = null
export function setVideoTestOrigin(o: string | null) {
  testOrigin = o
}

/** 这个网址是不是能拿到 <video> 的视频页（YouTube /watch /shorts /live，B 站 /video/ /list/），是哪个视频 */
export function videoOf(raw: string | null | undefined): VideoRef | null {
  if (!raw) return null
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^(www|m)\./, '')
  const yt = (id: string | null | undefined): VideoRef | null => (id && /^[\w-]{6,20}$/.test(id) ? { site: 'youtube', id, key: `youtube:${id}` } : null)
  if (testOrigin && u.origin === testOrigin) return u.pathname === '/watch' ? yt(u.searchParams.get('v')) : bili(u)
  if (host === 'youtube.com' || host === 'music.youtube.com') {
    if (u.pathname === '/watch') return yt(u.searchParams.get('v'))
    const m = /^\/(shorts|live)\/([\w-]+)/.exec(u.pathname)
    return m ? yt(m[2]) : null
  }
  if (host === 'youtu.be') return yt(u.pathname.slice(1))
  if (host === 'bilibili.com') return bili(u)
  return null
}

/**
 * B 站视频页：/video/BV…、/list/…?bvid=；前面可以带界面语言（中文界面现在会跳到 /zh-Hans/video/BV…，以前的正则只认两个字母的 /en/，
 * 跳过去以后视频条就不出来了）
 */
function bili(u: URL): VideoRef | null {
  const m = /^\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/)?video\/(BV[0-9A-Za-z]{10})/.exec(u.pathname)
  const bv = m?.[1] ?? (/^\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/)?list\//.test(u.pathname) ? u.searchParams.get('bvid') : null)
  if (!bv || !/^BV[0-9A-Za-z]{10}$/.test(bv)) return null
  const p = Number(u.searchParams.get('p')) || 1
  return { site: 'bilibili', id: bv, ...(p > 1 ? { p } : {}), key: `bilibili:${bv}${p > 1 ? `:${p}` : ''}` }
}

/**
 * 认视频的几种说法（2026-11-28 统一，以前处处只看网址认，一般网站的视频到处认不出）：
 * - videoOf：只看网址，只认 YouTube、B 站（光秃秃的链接、配对规矩、网页导航用）；
 * - videoAt：已经知道是视频的网址（问框、带时间的那一问、笔记属性「视频: 网址」、字幕全文那篇的 source、右栏认出视频的网页）；
 * - videoOfBlock：笔记里一块视频的链接，块头写着 video=<站>:<号>；
 * - 右栏的网页是不是视频页：界面 video/store.ts 的 videoOfPage、主进程 video/index.ts 的 videoOfOpen（YouTube、B 站看网址，别的网站要网页里认出了视频）。
 * 别的网站（site 是 web）的视频都按网页地址（去掉 # 后面的）算编号（webVideoRef），和视频条认的是同一个
 */
export function videoAt(url: string | null | undefined): VideoRef | null {
  const ref = videoOf(url)
  if (ref || !url || !/^https?:\/\//i.test(url)) return ref
  try {
    return webVideoRef(url)
  } catch {
    // 网址写坏了：不是视频
    return null
  }
}

/** 笔记里一块视频的链接是哪个视频：YouTube、B 站按网址认；别的网站的网址算出来的号要和块头写的 web:<号> 对得上 */
export function videoOfBlock(url: string, key: string | null | undefined): VideoRef | null {
  const v = videoAt(url)
  return v && (v.site !== 'web' || v.key === key) ? v : null
}

/** 视频页的网址里带的时间（t=222、t=3m42s、t=222s；别的网站的视频写在 # 后面：#t=222，见 timeUrl） */
export function timeParam(raw: string): number | null {
  try {
    const u = new URL(raw)
    const t = u.searchParams.get('t') ?? new URLSearchParams(u.hash.slice(1)).get('t')
    if (!t) return null
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s?)?$/.exec(t)
    if (!m || !t.length) return null
    const s = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
    return Number.isFinite(s) ? s : null
  } catch {
    return null
  }
}

/** 视频页的网址（不带时间） */
export function watchUrl(v: Pick<VideoRef, 'site' | 'id' | 'p' | 'url'>): string {
  if (v.site === 'web') return v.url ?? webUrls.get(v.id) ?? ''
  if (v.site === 'youtube') return testOrigin ? `${testOrigin}/watch?v=${v.id}` : `https://www.youtube.com/watch?v=${v.id}`
  return `https://www.bilibili.com/video/${v.id}${v.p && v.p > 1 ? `?p=${v.p}` : ''}`
}

/** 带时间的链接：别的软件里点了也是打开网站的那一秒 */
export function timeUrl(v: Pick<VideoRef, 'site' | 'id' | 'p' | 'url'>, t: number): string {
  const s = Math.max(0, Math.floor(t))
  // 别的网站没有统一的「从第几秒开始」：用媒体片段 #t=秒（不认的网站当普通网址打开）
  if (v.site === 'web') return `${watchUrl(v)}#t=${s}`
  if (v.site === 'youtube') return `${watchUrl(v)}&t=${s}s`
  return `https://www.bilibili.com/video/${v.id}?p=${v.p ?? 1}&t=${s}`
}

/** 03:42、1:02:03 */
export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`
}

/** 截图的文件名用：03-42 */
export const timeSlug = (sec: number) => fmtTime(sec).replace(/:/g, '-')

// ---------------------------------------------------------------- 字幕

/** 一条字幕：开始、结束（秒）、原文，翻好了有译文 */
export interface Cue {
  start: number
  end: number
  text: string
  tr?: string
}

/** 这个视频有的一条字幕 */
export interface Track {
  /** 语言代码（en、zh-Hans、ai-zh） */
  lang: string
  /** 给人看的名字 */
  name: string
  /** 自动生成（YouTube 的 asr）/ B 站 AI 字幕 */
  auto: boolean
  /** B 站的字幕文件地址；YouTube 让播放器自己取 */
  url?: string
  /** 软件生成的（下载音频、Soniox 听写），存在库里 .canvas-notes/字幕/ */
  stt?: boolean
}

interface Json3 {
  events?: { tStartMs?: number; dDurationMs?: number; aAppend?: number; segs?: { utf8?: string; tOffsetMs?: number }[] }[]
}

/**
 * YouTube 的 json3 字幕。人工字幕一个事件一条；自动生成的一个词一个时间、没有标点、两行滚动，
 * 先按词拆出来，再合成句子（停顿超过 0.7 秒或者超过 14 个词断一句）。
 */
export function parseJson3(raw: string | Json3, auto: boolean): Cue[] {
  const j: Json3 = typeof raw === 'string' ? (JSON.parse(raw) as Json3) : raw
  const events = (j.events ?? []).filter((e) => e.segs && !e.aAppend)
  if (!auto) {
    const out: Cue[] = []
    for (const e of events) {
      const text = (e.segs ?? []).map((s) => s.utf8 ?? '').join('').replace(/\s+/g, ' ').trim()
      if (!text) continue
      const start = (e.tStartMs ?? 0) / 1000
      out.push({ start, end: start + (e.dDurationMs ?? 0) / 1000, text })
    }
    return out
  }
  const words: { t: number; w: string }[] = []
  let lastEnd = 0
  for (const e of events) {
    const t0 = e.tStartMs ?? 0
    for (const s of e.segs ?? []) {
      const w = (s.utf8 ?? '').replace(/\s+/g, ' ').trim()
      if (w) words.push({ t: (t0 + (s.tOffsetMs ?? 0)) / 1000, w })
    }
    lastEnd = Math.max(lastEnd, (t0 + (e.dDurationMs ?? 0)) / 1000)
  }
  return sentences(words, lastEnd)
}

/** 播放器拿到的字幕：json3，或者老的 srv3（XML，<p t="毫秒" d="毫秒">） */
export function parseYtCaptions(body: string, auto: boolean): Cue[] {
  const s = body.trimStart()
  if (s.startsWith('{')) return parseJson3(s, auto)
  const out: Cue[] = []
  const dec = (x: string) => x.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  for (const m of s.matchAll(/<p\s+t="(\d+)"(?:\s+d="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g)) {
    const text = dec(m[3]!).replace(/\s+/g, ' ').trim()
    if (!text) continue
    const start = Number(m[1]) / 1000
    out.push({ start, end: start + Number(m[2] ?? 0) / 1000, text })
  }
  return out
}

/** 自动生成字幕的词合成句子：停顿超过 gap 秒、遇到句末标点、或者满 maxWords 个词断一句 */
export function sentences(words: { t: number; w: string }[], lastEnd: number, gap = 0.7, maxWords = 14): Cue[] {
  const out: Cue[] = []
  let cur: { t: number; w: string }[] = []
  const flush = (end: number) => {
    if (!cur.length) return
    out.push({ start: cur[0]!.t, end, text: cur.map((x) => x.w).join(' ') })
    cur = []
  }
  words.forEach((w, i) => {
    const prev = cur[cur.length - 1]
    if (prev && (w.t - prev.t > gap + 0.5 || cur.length >= maxWords)) flush(w.t)
    cur.push(w)
    const next = words[i + 1]
    if (/[.?!。？！]$/.test(w.w) || (next && next.t - w.t > gap + 0.5)) flush(next ? Math.min(next.t, w.t + 3) : lastEnd)
  })
  flush(Math.max(lastEnd, (cur[cur.length - 1]?.t ?? 0) + 1))
  return out
}

/** B 站字幕文件：{ body: [{ from, to, content }] } */
export function parseBiliSubtitle(raw: string | { body?: { from?: number; to?: number; content?: string }[] }): Cue[] {
  const j = typeof raw === 'string' ? (JSON.parse(raw) as { body?: { from?: number; to?: number; content?: string }[] }) : raw
  return (j.body ?? [])
    .filter((b) => typeof b.content === 'string' && b.content.trim())
    .map((b) => ({ start: Number(b.from) || 0, end: Number(b.to) || 0, text: b.content!.replace(/\s+/g, ' ').trim() }))
}

/** B 站播放器接口（/x/player/wbi/v2）字幕列表里的一条，字段照真接口 */
interface BiliSub {
  lan?: string
  lan_doc?: string
  subtitle_url?: string
  /** 2026 年起多出来的地址：常是 subtitle.bilibili.com 上编码过的路径，只有网站自己的播放器解得开，不用它 */
  subtitle_url_v2?: string
  /** 0 人工字幕，1 AI 字幕 */
  type?: number
  /** AI 字幕里 0 是听出来的原文，1 是 AI 翻成别的语言的 */
  ai_type?: number
}

/** B 站给的字幕地址能不能直接取：补上 https:，编码过的 subtitle.bilibili.com 地址不算 */
function biliSubUrl(raw: string | undefined): string | undefined {
  const s = raw?.trim()
  if (!s || s === '/') return undefined
  const url = s.startsWith('//') ? `https:${s}` : s
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && u.hostname !== 'subtitle.bilibili.com' ? url : undefined
  } catch {
    // 不是网址
    return undefined
  }
}

/**
 * B 站播放器接口里的字幕列表（data.subtitle.subtitles）。
 * AI 字幕（lan 是 ai- 开头，或 type 是 1）没给能直接取的地址也留着：用的时候在网页里带着登录再问一次播放器接口要地址（main/video 的 biliTrackUrl）。
 * 以前没地址的一律丢掉，列表空了就说「没有字幕」。
 * 顺序：人工字幕，B站 AI 字幕（听出来的原文在前，AI 翻成别的语言的在后）
 */
export function biliTracks(raw: string | Record<string, unknown>): { tracks: Track[]; needLogin: boolean } {
  const j = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { data?: { subtitle?: { subtitles?: BiliSub[] }; need_login_subtitle?: boolean; login_mid?: number } }
  const rank = (s: BiliSub, auto: boolean) => (!auto ? 0 : s.ai_type === 1 ? 2 : 1)
  const seen = new Set<string>()
  const tracks = (j.data?.subtitle?.subtitles ?? [])
    .filter((s): s is BiliSub & { lan: string } => typeof s.lan === 'string' && !!s.lan.trim())
    .map((s) => {
      const auto = s.lan.startsWith('ai-') || s.type === 1
      const url = biliSubUrl(s.subtitle_url) ?? biliSubUrl(s.subtitle_url_v2)
      // 老接口的 AI 字幕名字带「（自动生成）」，旁边另写「B站 AI 字幕」，不重复
      const name = (s.lan_doc?.trim() || s.lan).replace(/\s*[（(](自动生成|AI)[)）]\s*$/, '') || s.lan
      return { track: { lang: s.lan, name, auto, ...(url ? { url } : {}) } as Track, rank: rank(s, auto) }
    })
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.track)
    .filter((t) => !seen.has(trackId(t)) && !!seen.add(trackId(t)))
  return { tracks, needLogin: !tracks.length && (!!j.data?.need_login_subtitle || !j.data?.login_mid) }
}

/**
 * 同一个视频（同一个 cid）又拿到一份字幕列表（网页换清晰度、重新载入、老接口 /x/player/v2 又问了一次）：
 * 两份合起来，后来的那份没给地址的用先前的地址；以前后来的直接盖掉先前的，老接口那份 AI 字幕地址是空的，盖掉以后就没字幕了
 */
export function mergeBiliTracks(old: ReturnType<typeof biliTracks> | undefined, next: ReturnType<typeof biliTracks>): ReturnType<typeof biliTracks> {
  if (!old?.tracks.length) return next
  const byId = new Map(old.tracks.map((t) => [trackId(t), t]))
  const tracks = next.tracks.map((t) => (t.url ? t : { ...t, ...(byId.get(trackId(t))?.url ? { url: byId.get(trackId(t))!.url } : {}) }))
  const ids = new Set(tracks.map(trackId))
  return { tracks: [...tracks, ...old.tracks.filter((t) => !ids.has(trackId(t)))], needLogin: false }
}

/** 字幕的来源怎么叫：自动生成的在 B站叫「B站 AI 字幕」、在 YouTube 叫「自动生成」；字幕菜单、字幕全文那篇的 subtitles 一行都用它 */
export const autoName = (site: Site) => (site === 'bilibili' ? 'B站 AI 字幕' : '自动生成')

/** 字幕全文那篇 subtitles 一行里这条字幕的来源 */
export const trackSource = (site: Site, t: Pick<Track, 'auto' | 'stt'>) => (t.stt ? '听写 · Soniox' : t.auto ? autoName(site) : '人工字幕')

/** YouTube 播放器里的字幕列表（captionTracks） */
export function ytTracks(list: { languageCode?: string; kind?: string; name?: { simpleText?: string; runs?: { text?: string }[] } }[]): Track[] {
  const out = list
    .filter((t) => t.languageCode)
    .map((t) => ({ lang: t.languageCode!, name: t.name?.simpleText ?? t.name?.runs?.map((r) => r.text ?? '').join('') ?? t.languageCode!, auto: t.kind === 'asr' }))
  out.sort((a, b) => Number(a.auto) - Number(b.auto))
  return out
}

/** 一条字幕的编号：语言代码，自动生成的后面加 #auto（YouTube 同一种语言常有人工和自动两条） */
export const trackId = (t: Pick<Track, 'lang' | 'auto' | 'stt'>) => `${t.lang}${t.auto ? '#auto' : ''}${t.stt ? '#stt' : ''}`

/**
 * 选哪条：上次选的还在就用它；设置里定了原文语言（prefer，设置 › 视频和翻译 › 字幕「原文语言」）有这种语言的先用（人工的在前）；
 * 不然人工字幕在前（视频原来的语言优先）。
 * 同一种语言：人工字幕，自动生成（YouTube）/ B站 AI 字幕，自己听写的（Soniox）最后
 */
export function pickTrack(tracks: Track[], last?: string | null, prefer?: string | null): Track | null {
  if (!tracks.length) return null
  const prim = (l: string) => l.replace(/^ai-/, '').toLowerCase().split(/[-_]/)[0]
  const human = (t: Track) => !t.auto && !t.stt
  const want = prefer && prefer !== 'auto' ? prim(prefer) : null
  const wanted = want ? (tracks.find((t) => human(t) && prim(t.lang) === want) ?? tracks.find((t) => t.auto && prim(t.lang) === want) ?? tracks.find((t) => prim(t.lang) === want)) : undefined
  // 视频说的是什么话：自动生成的那条的语言；有这种语言的人工字幕就用它，没有就用自动生成的那条
  const spoken = tracks.find((t) => t.auto)
  const same = spoken ? tracks.find((t) => human(t) && prim(t.lang) === prim(spoken.lang)) : undefined
  return tracks.find((t) => trackId(t) === last) ?? tracks.find((t) => t.lang === last) ?? wanted ?? same ?? spoken ?? tracks.find((t) => human(t) && prim(t.lang) === 'en') ?? tracks.find(human) ?? tracks[0]!
}

/** 正在播的那一条（没有就 -1） */
export function cueAt(cues: Cue[], t: number): number {
  let lo = 0
  let hi = cues.length - 1
  let hit = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid]!.start <= t) {
      hit = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  if (hit === -1) return -1
  // 两条中间的空当还算上一条（最多 1.5 秒），免得字幕一闪一闪
  return t <= Math.max(cues[hit]!.end, cues[hit]!.start) + 1.5 ? hit : -1
}

/** 这一秒前后几条（时刻里存的「前后 4 行」）；当前那条不在就找最近开始的 */
export function cuesAround(cues: Cue[], t: number, before = 2, after = 2): { list: Cue[]; current: number } {
  if (!cues.length) return { list: [], current: -1 }
  let i = cueAt(cues, t)
  if (i === -1) {
    i = cues.findIndex((c) => c.start > t)
    i = i === -1 ? cues.length - 1 : Math.max(0, i - 1)
  }
  const from = Math.max(0, i - before)
  return { list: cues.slice(from, i + after + 1), current: i - from }
}

/** 前后 secs 秒的字幕（问 AI 时给它看） */
export const cuesBetween = (cues: Cue[], from: number, to: number) => cues.filter((c) => c.end >= from && c.start <= to)

// ---------------------------------------------------------------- 存进笔记

/** 视频的说明：标题、频道、时长（秒）、封面图地址 */
export interface VideoMeta {
  title: string
  channel: string
  duration: number
  cover?: string
}

export const siteName = (s: Site) => (s === 'youtube' ? 'YouTube' : s === 'bilibili' ? 'B站' : '网页视频')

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

/** 附件放哪：附件/视频/<站>-<id>[-p2]/ */
export const attachDir = (v: Pick<VideoRef, 'site' | 'id' | 'p'>) => `附件/视频/${v.site}-${v.id}${v.p && v.p > 1 ? `-p${v.p}` : ''}`

/** 视频卡：一行封面、一行标题链接、一行「频道 · 时长」；文档里前面多一行注释（白板卡片自己有注释，不加） */
export function videoCardMd(v: VideoRef, meta: VideoMeta, cover: string | null, opts: { comment: boolean }): string {
  const lines = [
    ...(opts.comment ? [`<!-- video video=${v.key} -->`] : []),
    ...(cover ? [`![${mdText(meta.title)}](${cover})`] : []),
    `[${mdText(meta.title)}](${watchUrl(v)})`,
    [meta.channel, meta.duration ? fmtTime(meta.duration) : ''].filter(Boolean).join(' · ') || siteName(v.site),
  ]
  return lines.join('\n')
}

/** md 链接文字里的 [ ] 换掉，免得把链接拆坏 */
const mdText = (s: string) => s.replace(/[[\]]/g, (c) => (c === '[' ? '［' : '］')).replace(/\n/g, ' ')

/**
 * 时刻：注释（视频和秒数）+ 截图 + 带时间的链接 + 前后几行双语字幕（当前那行加粗）。
 * 普通 md，Obsidian 也能看；链接在别的软件里打开网站的那一秒。
 */
export function momentMd(v: VideoRef, meta: Pick<VideoMeta, 'title'>, t: number, image: string | null, around: { list: Cue[]; current: number }): string {
  const tt = fmtTime(t)
  return [`<!-- moment video=${v.key} t=${Math.round(t * 10) / 10} -->`, ...(image ? [`![${tt}](${image})`] : []), `[▶ ${tt} · ${mdText(meta.title)}](${timeUrl(v, t)})`, ...aroundLines(around)].join('\n')
}

/** 时刻块里前后几行字幕：`> 时间 原文 / 译文`，当前那行加粗 */
function aroundLines(around: { list: Cue[]; current: number }): string[] {
  return around.list.map((c, i) => {
    const s = `${fmtTime(c.start)} ${c.text}${c.tr ? ` / ${c.tr}` : ''}`.replace(/\n/g, ' ')
    return i === around.current ? `> **${s.replace(/\*/g, '＊')}**` : `> ${s}`
  })
}

/**
 * 字幕生成好以后（CN-69 / 74）：这篇里这个视频没带字幕的时刻块补上那一秒前后的原文和译文。
 * 只补「<!-- moment video=… -->」块里一行 `>` 都没有的；问答块、已经有字幕的不动。返回补了几处和新全文
 */
export function fillMoments(text: string, key: string, cues: Cue[]): { text: string; filled: number } {
  if (!cues.length) return { text, filled: 0 }
  const lines = text.split('\n')
  let filled = 0
  for (let i = 0; i < lines.length; i++) {
    const m = /^<!--\s*moment\s+video=(\S+)\s+t=([\d.]+)\s*-->$/.exec(lines[i]!.trim())
    if (!m || m[1] !== key) continue
    let end = i
    while (end + 1 < lines.length && lines[end + 1]!.trim() !== '' && !/^<!--/.test(lines[end + 1]!.trim())) end++
    if (lines.slice(i + 1, end + 1).some((l) => l.trim().startsWith('>'))) continue
    const add = aroundLines(cuesAround(cues, Number(m[2]), 2, 2))
    if (!add.length) continue
    lines.splice(end + 1, 0, ...add)
    filled++
    i = end + add.length
  }
  return { text: lines.join('\n'), filled }
}

export interface MomentInfo {
  key: string
  t: number
  image: string | null
  title: string
  url: string
  /** 前后几行：时间、原文、译文、是不是当前那行 */
  lines: { time: string; text: string; tr: string; current: boolean }[]
  /** 问过 AI 的（问答块） */
  asked: boolean
}

const MOMENT_HEAD = /^<!--\s*(moment|moment-ask)\s+video=(\S+)\s+t=([\d.]+)\s*-->$/

/**
 * 文档里 from 处那块问答（<!-- moment-ask … --> 到空行）后面紧跟着的 AI 提示块（> [!ai] …）的正文：
 * 「接着问」时交给 AI，它才知道自己上一回怎么讲的。没有就是空串
 */
export function askAnswerAfter(text: string, from: number): string {
  const lines = text.slice(from).split('\n')
  let i = 0
  while (i < lines.length && lines[i]!.trim() !== '') i++
  while (i < lines.length && lines[i]!.trim() === '') i++
  if (!/^>\s*\[!ai\]/i.test(lines[i] ?? '')) return ''
  const body: string[] = []
  for (i++; i < lines.length && /^>/.test(lines[i]!); i++) body.push(lines[i]!.replace(/^>\s?/, ''))
  return body.join('\n').trim()
}

/** 认时刻块（文档里一块、白板卡片的正文）；不是就给 null */
export function parseMoment(text: string): MomentInfo | null {
  const lines = text.split('\n')
  const m = MOMENT_HEAD.exec(lines[0]?.trim() ?? '')
  if (!m) return null
  const info: MomentInfo = { key: m[2]!, t: Number(m[3]), image: null, title: '', url: '', lines: [], asked: m[1] === 'moment-ask' }
  for (const raw of lines.slice(1)) {
    const l = raw.trim()
    const img = /^!\[[^\]]*\]\(([^)\s]+)\)$/.exec(l)
    const link = /^\[▶ [\d:]+ · (.*)\]\((\S+)\)$/.exec(l)
    const q = /^>\s?(.*)$/.exec(l)
    if (img && !info.image) info.image = img[1]!
    else if (link && !info.url) {
      info.title = link[1]!
      info.url = link[2]!
    } else if (q && !info.asked) {
      let s = q[1]!.trim()
      const current = /^\*\*.*\*\*$/.test(s)
      if (current) s = s.slice(2, -2)
      const tm = /^(\d+:\d{2}(?::\d{2})?)\s+(.*)$/.exec(s)
      if (!tm) continue
      const [text, tr = ''] = tm[2]!.split(' / ')
      info.lines.push({ time: tm[1]!, text: text!, tr: tr ?? '', current })
    }
  }
  return info
}

/** 文档里视频那几块的块头：视频卡、时刻、问答（同 renderer/video/block-head.ts 的 HEAD，多认出秒数） */
const BLOCK_HEAD = /^<!--\s*(video|moment|moment-ask)\s+video=(\S+)(?:\s+t=([\d.]+))?\s*-->\s*$/

/** 同一秒（列表、文件名、块里都按 mm:ss 显示）：重记的算同一刻 */
export const sameSecond = (a: number, b: number) => Math.floor(a) === Math.floor(b)

/** mm:ss、h:mm:ss → 秒 */
const secOf = (s: string) => s.split(':').reduce((n, x) => n * 60 + Number(x), 0)

/**
 * 第 i 行块头那一块显示的是哪一秒：块里「▶ 01:46 ·」那一行（截图 ![01:46]），没有就按块头的秒数。
 * 块头的秒数四舍五入到 0.1（106.96 写成 107），显示和截图名按整秒往下取（01:46），过了整秒那一下两边差一秒，所以先认显示的
 */
function shownSecond(lines: string[], i: number, t: number): number {
  for (let k = i + 1; k < lines.length && lines[k]!.trim() !== ''; k++) {
    const m = /^\[▶ ([\d:]+) · /.exec(lines[k]!.trim()) ?? /^!\[([\d:]+)\]\(/.exec(lines[k]!.trim())
    if (m) return secOf(m[1]!)
  }
  return Math.floor(t)
}

/**
 * 记下这一刻放进一篇文档的哪里（task-b9xuk，给用户的规则写在 DESIGN.v3.md 视频那一节）：
 * 同一个视频的时刻按时间先后排在视频卡下面。新的一刻放在比它早的那条（连同那条后面自己写的字）之后、比它晚的那条之前；
 * 它比这篇里这个视频的都晚：放在最后一条后面自己写的字之后（到另一个视频的块为止，没有就到文末）。
 * 问答块（moment-ask）也按它的秒数排，视频卡算最早的。
 * - same：这一秒已经记过一条（重记）：换掉那一块（块头到它下面第一个空行），后面自己写的字不动；
 * - at：插在这个位置（insertBlockAt 的位置：它上面那个空行、或那一段最后一行行尾）；
 * - null：这篇里还没有这个视频的任何一块（视频卡、时刻、问答都没有）：视频卡和这一刻一起插在光标处（不拆开光标所在那一块）。
 * 编辑器里（renderer/video/actions.ts 的 place）和主进程写没开着的那篇（main/video appendInbox）都用它。
 */
export function momentSlot(text: string, key: string, t: number): { same: { from: number; to: number } } | { at: number } | null {
  const lines = text.split('\n')
  const starts: number[] = []
  let off = 0
  for (const l of lines) {
    starts.push(off)
    off += l.length + 1
  }
  const lineEnd = (i: number) => starts[i]! + lines[i]!.length
  const anchors: { i: number; t: number; kind: string }[] = []
  /** 最后一个锚点后面，第一块别的视频的（它前面就是这个视频这一段的末尾） */
  let other = -1
  lines.forEach((l, i) => {
    const m = BLOCK_HEAD.exec(l.trim())
    if (!m) return
    if (m[2] === key) {
      anchors.push({ i, t: m[1] === 'video' ? -1 : Number(m[3] ?? 0), kind: m[1]! })
      other = -1
    } else if (anchors.length && other < 0) other = i
  })
  if (!anchors.length) return null
  const same = anchors.find((a) => a.kind === 'moment' && shownSecond(lines, a.i, a.t) === Math.floor(t))
  if (same) {
    let e = same.i
    while (e + 1 < lines.length && lines[e + 1]!.trim() !== '') e++
    return { same: { from: starts[same.i]!, to: lineEnd(e) } }
  }
  const later = anchors.find((a) => a.kind !== 'video' && a.t > t)
  // 插在比它晚的那条上面（它上面那一行：通常是隔开的空行）
  if (later && later.i > 0) return { at: lineEnd(later.i - 1) }
  if (other >= 0) return { at: lineEnd(other - 1) }
  return { at: text.length }
}

/** 这篇里有没有这个视频 t 那一秒的时刻或问答（「记下的时刻」列表和笔记对账用） */
export function hasMomentAt(text: string, key: string, t: number): boolean {
  const lines = text.split('\n')
  return lines.some((l, i) => {
    const m = BLOCK_HEAD.exec(l.trim())
    if (!m || m[1] === 'video' || m[2] !== key) return false
    const at = Number(m[3] ?? -1)
    return Math.abs(at - t) < 0.06 || shownSecond(lines, i, at) === Math.floor(t)
  })
}


/** 认视频卡（白板卡片正文：封面 + 标题链接 + 频道行；文档里前面多一行注释） */
export function parseVideoCard(text: string): { ref: VideoRef; url: string; title: string; cover: string | null; meta: string } | null {
  const all = text.split('\n').map((l) => l.trim())
  const head = all.map((l) => /^<!--\s*video\s+video=(\S+)/.exec(l)).find(Boolean)
  const lines = all.filter((l) => l && !/^<!--\s*video\s/.test(l))
  if (lines.length < 1 || lines.length > 3) return null
  let i = 0
  const img = /^!\[[^\]]*\]\(([^)\s]+)\)$/.exec(lines[0]!)
  if (img) i++
  const link = /^\[([^\]]+)\]\((https?:\/\/\S+)\)$/.exec(lines[i] ?? '')
  if (!link) return null
  const ref = videoOfBlock(link[2]!, head?.[1])
  if (!ref) return null
  const meta = lines[i + 1] ?? ''
  if (lines.length > i + 2 || /^[>#!-]/.test(meta)) return null
  return { ref, url: link[2]!, title: link[1]!, cover: img?.[1] ?? null, meta }
}

// ---------------------------------------------------------------- 字幕全文进剪藏

/** 视频的字幕全文放在剪藏下面这个文件夹；英文库（库语言）是 Clippings/Videos，跟着开着的库换 */
const videoFolder = () => `${catName('剪藏')}/${vaultLang() === 'en' ? 'Videos' : '视频'}`
export let VIDEO_FOLDER = videoFolder()
onVaultLang(() => (VIDEO_FOLDER = videoFolder()))

export interface Chapter {
  start: number
  title: string
}

/** 章节：有就用它的，没有按每 5 分钟一章（AI 分章以后再补） */
export function chaptersFor(cues: Cue[], given: Chapter[]): Chapter[] {
  if (given.length) return [...given].sort((a, b) => a.start - b.start)
  if (!cues.length) return [{ start: 0, title: '全文' }]
  const end = cues[cues.length - 1]!.end
  const out: Chapter[] = []
  for (let s = 0; s < Math.max(end, 1); s += 300) out.push({ start: s, title: `${fmtTime(s)} 起` })
  return out
}

/** 字幕全文「AI 摘要」下面那一行：还在写 / 写不成（后面跟原因；这一行旁边有「重试」） */
export const SUMMARY_WRITING = 'AI 在写摘要…'
export const SUMMARY_FAILED = 'AI 摘要没写成：'

export interface SubtitleDocInput {
  ref: VideoRef
  meta: VideoMeta
  track: Track
  /** 翻成什么（没翻是 null） */
  target: string | null
  cues: Cue[]
  chapters: Chapter[]
  /** AI 摘要：每条一个时间和一句话；还没写好是 null */
  summary: { t: number; text: string }[] | null
  moments: { t: number; text: string; note: string }[]
  /** 存不存译文（设置「存字幕全文时带译文」） */
  withTranslation: boolean
  /** 「记下这一刻」现在的键（设置 › 快捷键能改；不给是默认的） */
  momentKey?: string
}

/** 字幕全文那一篇：frontmatter、AI 摘要、记下的时刻、按章节的字幕（每行一个时间链接、原文、下一行译文） */
export function subtitleDoc(d: SubtitleDocInput): string {
  const { ref } = d
  const fm = [
    '---',
    'type: video',
    `source: ${watchUrl(ref)}`,
    `site: ${ref.site}`,
    `channel: ${d.meta.channel.replace(/\n/g, ' ')}`,
    `duration: ${Math.round(d.meta.duration)}`,
    `subtitles: ${d.track.lang} · ${trackSource(ref.site, d.track)}`,
    ...(d.target && d.withTranslation ? [`translated: ${d.target}`] : []),
    '---',
  ]
  const out = [...fm, `# ${d.meta.title.replace(/\n/g, ' ')}`, '', '## AI 摘要']
  if (d.summary?.length) for (const s of d.summary) out.push(`- [${fmtTime(s.t)}](${timeUrl(ref, s.t)}) ${s.text}`)
  else out.push(SUMMARY_WRITING)
  out.push('', '## 记下的时刻')
  if (d.moments.length) for (const m of [...d.moments].sort((a, b) => a.t - b.t)) out.push(`- [${fmtTime(m.t)}](${timeUrl(ref, m.t)}) ${m.text}${m.note ? ` · [[${m.note}]]` : ''}`)
  else out.push(`还没有。看的时候按 ${d.momentKey ?? defaultKeysOf('video-moment')[0]} 记下这一刻。`)
  const chs = chaptersFor(d.cues, d.chapters)
  chs.forEach((ch, i) => {
    const next = chs[i + 1]?.start ?? Infinity
    const lines = d.cues.filter((c) => c.start >= ch.start && c.start < next)
    if (!lines.length && i > 0) return
    out.push('', `## ${fmtTime(ch.start)} ${ch.title}`)
    for (const c of lines) {
      out.push(`[${fmtTime(c.start)}](${timeUrl(ref, c.start)}) ${c.text}`)
      if (d.withTranslation && c.tr) out.push(c.tr)
      out.push('')
    }
    if (out[out.length - 1] === '') out.pop()
  })
  return out.join('\n') + '\n'
}

/** 读回字幕全文里的译文：下次打开同一个视频先用这篇里的，不再翻（时间对上、原文对上才算） */
export function readTranslations(doc: string): Map<string, string> {
  const out = new Map<string, string>()
  const lines = doc.split('\n')
  for (let i = 0; i < lines.length - 1; i++) {
    const m = /^\[(\d+:\d{2}(?::\d{2})?)\]\(\S+\) (.+)$/.exec(lines[i]!)
    const next = lines[i + 1]!
    if (m && next.trim() && !/^\[|^#|^- /.test(next)) out.set(`${m[1]} ${m[2]}`, next)
  }
  return out
}

/** 读回字幕全文里的原文句子（摘要重试时视频没开着，按这一篇写） */
export function readCues(doc: string): Cue[] {
  const out: Cue[] = []
  for (const line of doc.split('\n')) {
    const m = /^\[(\d+):(\d{2})(?::(\d{2}))?\]\(\S+\) (.+)$/.exec(line)
    if (!m) continue
    const t = m[3] ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2])
    out.push({ start: t, end: t, text: m[4]! })
  }
  return out
}

/** 换掉字幕全文里「## AI 摘要」这一节的内容（摘要条目，或者一行「在写 / 没写成」） */
export function replaceSummary(doc: string, ref: Pick<VideoRef, 'site' | 'id' | 'p'>, summary: { t: number; text: string }[] | string): string {
  const body = typeof summary === 'string' ? summary : summary.map((x) => `- [${fmtTime(x.t)}](${timeUrl(ref, x.t)}) ${x.text}`).join('\n')
  return doc.replace(/(^## AI 摘要\n)[\s\S]*?(?=\n\n## |\n*$)/m, (_m, head: string) => head + body)
}

/** AI 摘要的回答：每行「mm:ss 一句话」；认不出的行不要 */
export function parseSummary(text: string): { t: number; text: string }[] {
  const out: { t: number; text: string }[] = []
  for (const line of text.split('\n')) {
    const m = /^[-*\s]*\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?(?:\([^)]*\))?\s*[-—:：·]?\s*(.+)$/.exec(line.trim())
    if (!m) continue
    const t = m[3] ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2])
    out.push({ t, text: m[4]!.trim() })
  }
  return out.slice(0, 12)
}

// ---------------------------------------------------------------- 记到哪

/** 中间栏现在开着什么 */
export type CenterKind = { kind: 'doc'; path: string; title: string } | { kind: 'board'; path: string; title: string } | { kind: 'material'; path: string; title: string } | { kind: 'none' }

/** 记下的东西落在哪：doc / board 开在中间（插光标处、挂视频卡下面）；inbox 没开着（主进程接在末尾）；new 刚新建、在中间打开再当文档插 */
export type Dest = { kind: 'doc'; path: string; title: string } | { kind: 'board'; path: string; title: string } | { kind: 'inbox'; path: string; title: string } | { kind: 'new'; path: string; title: string }

export const inboxPathFor = (title: string) => `${catName('收件箱')}/${safeTitle(title)}.md`

/** 「未命名」「未命名 3」：还没起过名字的那篇，第一次记一个视频时直接改成视频名（CN-80） */
export const isUntitled = (title: string) => /^未命名(?: \d+)?$/.test(title.trim())

/** 那一问的讲解块认哪一行：<!-- moment-ask video=… t=… -->（t 保留一位小数，和写进去时一样） */
export const askHead = (key: string, t: number) => `<!-- moment-ask video=${key} t=${Math.round(t * 10) / 10} -->`

/**
 * 问框里「接着问」的那一问（task-sta8n）：接在第一问那块讲解（[!ai] 提示块）里面、最后，同一块：
 * 空一行（>）、「**接着问**：问的话」、回答、要点
 */
export function followMd(question: string, answer: string, points: string[] = []): string {
  const body = [`**接着问**：${question.replace(/\s+/g, ' ').trim()}`, ...answer.trim().split('\n'), ...(points.length ? ['', ...points.map((p) => `- ${p.replace(/\s+/g, ' ').trim()}`)] : [])]
  return ['>', ...body.map((l) => (l.trim() ? `> ${l}` : '>'))].join('\n')
}

/** 那一问（key、t）的讲解块在 text 里的末尾（最后一个「>」行的行尾）；找不到（被删了、改了）给 -1 */
export function askCalloutEnd(text: string, key: string, t: number): number {
  const head = askHead(key, t)
  const lines = text.split('\n')
  let i = lines.findIndex((l) => l.trim() === head)
  if (i < 0) return -1
  while (i < lines.length && lines[i]!.trim() !== '') i++
  while (i < lines.length && lines[i]!.trim() === '') i++
  if (!/^>\s*\[!ai\]/i.test(lines[i] ?? '')) return -1
  while (i + 1 < lines.length && /^>/.test(lines[i + 1]!)) i++
  return lines.slice(0, i + 1).join('\n').length
}

/**
 * 边答边来的 JSON（{"doubt":"…","answer":"…）里回答已经到了的那一截，问框里一边答一边长出来；
 * 「answer」还没到（或者回的不是 JSON）给空串，最后按整段认（parseAnswer）
 */
export function partialAnswer(raw: string): string {
  const m = /"answer"\s*:\s*"/.exec(raw)
  if (!m) return ''
  let out = ''
  for (let i = m.index + m[0].length; i < raw.length; i++) {
    const c = raw[i]!
    if (c === '"') return out
    if (c !== '\\') {
      out += c
      continue
    }
    const n = raw[i + 1]
    if (n === undefined) return out
    if (n === 'u') {
      const hex = raw.slice(i + 2, i + 6)
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) return out
      out += String.fromCharCode(parseInt(hex, 16))
      i += 5
      continue
    }
    out += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '' : n
    i++
  }
  return out
}


