/**
 * 共享的「视频资料」一层（task-29yit，调度定、用户同意）：一个视频（按网站 + 视频编号认，VideoRef.key）的字幕 / 转写、关键画面、
 * 说明（标题、时长、章节）、选集（所在的合集、分 P、播放列表，task-9cgge 的 shared/episodes.ts）只取一次，存在软件自己的数据目录（<userData>/video-cache/），各插件从这里读，不各自重复抓：
 * 视频插件开着一个视频时取到的字幕存进来，课程笔记生成同一集时直接用；自己听写（Soniox）要花钱，同一个视频不会听写第二次。
 *
 * - 字幕按「哪一条」（shared/video.ts 的 trackId：语言 + 网站 AI 字幕 / 自己听写）各存一份，标来源：人工、网站 AI 字幕、自己听写。
 * - 画面按第几秒存（jpg）。写进笔记时 copyFrame 把用到的那张拷进库里的附件，笔记只引用库里的，不引用这里的文件。
 * - 有大小上限（默认 500 MB，CN_VIDEO_CACHE_MB 能改），超了先清最久没用的视频；库里「字幕全文」那篇、听写的 .vtt 是笔记，不在这里。
 * - cuesOr / frameOr：没有才抓，同一时间同一个视频同一样东西只抓一次（第二个等第一个的结果）。
 *
 * 截一帧（grabJpeg）也在这一层：原来在 video/index.ts 的 frame()，视频插件和课程笔记用同一份。
 * 不依赖界面；单元测试 test/video-material.test.ts。
 */
import type { WebContents } from 'electron'
import { atomicCopySync, atomicWriteSync } from '@cn/atomic'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Episodes } from '../../shared/episodes'
import type { Chapter, Cue } from '../../shared/video'
import { grabFrame, videoRect } from './page'

/** 字幕从哪来：人工字幕、网站 AI 字幕（YouTube 自动生成、B 站 AI 字幕）、自己听写 */
export type CueSource = 'manual' | 'site-ai' | 'stt'

export interface CueSet {
  /** 哪一条（trackId：「en」「ai-zh#auto」「en#stt」） */
  track: string
  lang: string
  source: CueSource
  cues: Cue[]
}

export interface VideoInfo {
  title?: string
  duration?: number
  chapters?: Chapter[]
}

interface IndexEntry {
  bytes: number
  /** 最近一次用（读或写）：超上限时先清最久没用的 */
  used: number
}

const SOURCE_RANK: Record<CueSource, number> = { manual: 0, 'site-ai': 1, stt: 2 }

/** 视频的 key（「youtube:abc」「web:k3x9」）变成文件夹名 */
const dirName = (key: string) => encodeURIComponent(key).replace(/%/g, '_')

export class VideoMaterial {
  private index: Record<string, IndexEntry>
  private inflight = new Map<string, Promise<unknown>>()
  /** 这一轮真去抓（不是从这里拿）了几次：单元测试、e2e 数调用次数 */
  readonly fetched = { cues: 0, frames: 0 }

  constructor(private o: { dir: string; maxBytes: number; now?: () => number }) {
    mkdirSync(o.dir, { recursive: true })
    this.index = this.readIndex()
  }

  private now() {
    return this.o.now?.() ?? Date.now()
  }
  private vdir(key: string) {
    return join(this.o.dir, dirName(key))
  }
  private readIndex(): Record<string, IndexEntry> {
    try {
      return JSON.parse(readFileSync(join(this.o.dir, 'index.json'), 'utf8')) as Record<string, IndexEntry>
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return {}
      throw e
    }
  }
  private writeIndex() {
    atomicWriteSync(join(this.o.dir, 'index.json'), JSON.stringify(this.index))
  }
  private touch(key: string, grew = 0) {
    const e = this.index[key] ?? { bytes: 0, used: 0 }
    this.index[key] = { bytes: e.bytes + grew, used: this.now() }
    if (grew > 0) this.prune(key)
    this.writeIndex()
  }
  private write(key: string, rel: string, data: string | Buffer) {
    const file = join(this.vdir(key), rel)
    mkdirSync(dirname(file), { recursive: true })
    const before = existsSync(file) ? statSync(file).size : 0
    atomicWriteSync(file, data)
    this.touch(key, statSync(file).size - before)
    return file
  }

  /** 一共占了多少 */
  bytes(): number {
    return Object.values(this.index).reduce((n, e) => n + e.bytes, 0)
  }

  /** 超了上限：从最久没用的视频清起（keep 是刚写的那个，不清它）；返回清掉了几个视频 */
  prune(keep?: string): number {
    let n = 0
    const order = Object.entries(this.index)
      .filter(([k]) => k !== keep)
      .sort((a, b) => a[1].used - b[1].used)
    for (const [k] of order) {
      if (this.bytes() <= this.o.maxBytes) break
      rmSync(this.vdir(k), { recursive: true, force: true })
      delete this.index[k]
      n++
    }
    return n
  }

  // ---------------------------------------------------------------- 字幕

  /** 存着的字幕：track 给了要那一条；不给取最好的一份（人工 > 网站 AI 字幕 > 自己听写） */
  cues(key: string, track?: string): CueSet | null {
    const dir = join(this.vdir(key), 'cues')
    if (!existsSync(dir)) return null
    const sets = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as CueSet)
      .filter((s) => !track || s.track === track)
      .sort((a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source])
    if (!sets[0]) return null
    this.touch(key)
    return sets[0]
  }

  /** 存一条字幕；回存下的那一份（译文不存：跟着翻译设置变，翻译插件自己有缓存） */
  putCues(key: string, set: CueSet): CueSet {
    const kept = { ...set, cues: set.cues.map((c) => ({ start: c.start, end: c.end, text: c.text })) }
    if (kept.cues.length) this.write(key, `cues/${dirName(set.track)}.json`, JSON.stringify(kept))
    return kept
  }

  /** 没有才抓一次（同一时间同一个视频只抓一次），抓到的存起来；抓不到是 null */
  cuesOr(key: string, track: string | undefined, fetch: () => Promise<CueSet | null>): Promise<CueSet | null> {
    const have = this.cues(key, track)
    if (have) return Promise.resolve(have)
    return this.once(`cues|${key}|${track ?? ''}`, async () => {
      this.fetched.cues++
      const got = await fetch()
      return got?.cues.length ? this.putCues(key, got) : null
    })
  }

  // ---------------------------------------------------------------- 说明

  info(key: string): VideoInfo | null {
    const file = join(this.vdir(key), 'info.json')
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as VideoInfo) : null
  }
  putInfo(key: string, info: VideoInfo) {
    this.write(key, 'info.json', JSON.stringify({ ...this.info(key), ...info }))
  }

  // ---------------------------------------------------------------- 选集

  /** 这个视频所在的那一组（B站合集、分 P、YouTube 播放列表，shared/episodes.ts）；不在一组里、没取过是 null */
  episodes(key: string): Episodes | null {
    const file = join(this.vdir(key), 'episodes.json')
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Episodes) : null
  }
  putEpisodes(key: string, eps: Episodes) {
    this.write(key, 'episodes.json', JSON.stringify(eps))
  }

  // ---------------------------------------------------------------- 画面

  private framePath(key: string, t: number) {
    return join(this.vdir(key), 'frames', `${Math.max(0, Math.round(t))}.jpg`)
  }
  /** 存着的第 t 秒那一帧（文件），没有是 null */
  frame(key: string, t: number): string | null {
    const f = this.framePath(key, t)
    if (!existsSync(f)) return null
    this.touch(key)
    return f
  }
  /** 存着哪几秒的画面 */
  frames(key: string): { t: number; bytes: number }[] {
    const dir = join(this.vdir(key), 'frames')
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .filter((f) => /^\d+\.jpg$/.test(f))
      .map((f) => ({ t: Number(f.slice(0, -4)), bytes: statSync(join(dir, f)).size }))
      .sort((a, b) => a.t - b.t)
  }
  putFrame(key: string, t: number, jpeg: Buffer): string {
    return this.write(key, `frames/${Math.max(0, Math.round(t))}.jpg`, jpeg)
  }
  /** 没有才截一次 */
  frameOr(key: string, t: number, grab: () => Promise<Buffer | null>): Promise<string | null> {
    const have = this.frame(key, t)
    if (have) return Promise.resolve(have)
    return this.once(`frame|${key}|${Math.round(t)}`, async () => {
      this.fetched.frames++
      const jpeg = await grab()
      return jpeg ? this.putFrame(key, t, jpeg) : null
    })
  }
  /** 把存着的一帧拷进库（dest 是库里的绝对路径）：笔记引用库里的这张，这里清掉了笔记照样显示 */
  copyFrame(key: string, t: number, dest: string): boolean {
    const f = this.frame(key, t)
    if (!f) return false
    mkdirSync(dirname(dest), { recursive: true })
    atomicCopySync(f, dest)
    return true
  }

  private once<T>(id: string, run: () => Promise<T>): Promise<T> {
    const cur = this.inflight.get(id)
    if (cur) return cur as Promise<T>
    const p = run().finally(() => this.inflight.delete(id))
    this.inflight.set(id, p)
    return p
  }
}

let shared: VideoMaterial | null = null

/** 软件里那一份（main/video/index.ts 的 setupVideo 里开）；还没开时抛错 */
export function videoMaterial(): VideoMaterial {
  if (!shared) throw new Error('视频资料还没准备好')
  return shared
}
export function openVideoMaterial(userData: string): VideoMaterial {
  const mb = Number(process.env.CN_VIDEO_CACHE_MB) || 500
  shared = new VideoMaterial({ dir: join(userData, 'video-cache'), maxBytes: mb * 1024 * 1024 })
  return shared
}

/**
 * 截一帧（原来 video/index.ts 的 frame()）：先在网页里画到画布上（视频原始分辨率、不带我们的字幕层）；画布被污染（跨域的视频）
 * 就截屏幕上视频那一块，截的那一下先让网页把我们画的字幕藏起来（hideSubs）
 */
export async function grabJpeg(wc: WebContents, box: { x: number; y: number; w: number; h: number } | null, hideSubs?: (hide: boolean) => Promise<void>): Promise<{ jpeg: Buffer; t: number }> {
  const g = await grabFrame(wc, box)
  if (g && 'data' in g) return { jpeg: Buffer.from(g.data.split(',')[1]!, 'base64'), t: g.t }
  if (g && g.error !== 'tainted') throw new Error(g.error)
  const r = await videoRect(wc)
  if (!r) throw new Error('网页里没有正在放的视频')
  await hideSubs?.(true)
  const img = await wc.capturePage({ x: r.x, y: r.y, width: r.width, height: r.height })
  await hideSubs?.(false)
  return { jpeg: img.toJPEG(82), t: r.t }
}
