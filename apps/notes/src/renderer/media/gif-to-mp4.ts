/**
 * 大 GIF 转成 MP4（task-va5o6）：画布笔记不带 ffmpeg，用 Chromium 自带的 ImageDecoder 一帧帧解 GIF（拿到的是叠好的整幅画面），
 * 画到同样大小的画布上（透明的地方铺白色 GIF_BACKGROUND），WebCodecs 的 VideoEncoder 编成 H.264（High，4:2:0 也就是 yuv420p，iPad 能放），
 * 再用 mp4-write.ts 装成 MP4。帧数、每一帧放多久都照原样（时长照浏览器放 GIF 的认法，shared/gif-info.ts）。
 * 转出来没有声音、不到 60 秒的，文档和白板里照动图放：自己播、静音、循环（media/video-player.ts）。
 *
 * 「转成视频约多大」（estimateMp4）：同一套编码先编开头 ESTIMATE_MS 那一段，按时长折算。只按码率算的话，
 * 大色块渐变的 GIF 编出来只有码率的十分之一、满屏噪点的又是五倍，差得远；先编一段再算，样本量下来和真转的差在一倍以内（数字见交付页）。
 */
import { gifInfo, type GifInfo } from '../../shared/gif-info'
import { writeMp4, type EncodedFrame } from './mp4-write'

/** GIF 里透明的地方在视频里是什么颜色：白色（GIF 多是给白底网页做的；视频没有透明） */
export const GIF_BACKGROUND = '#ffffff'

/** H.264 一帧最多多少个宏块（16×16）、一秒最多多少个：按画面大小挑等级（High 4.0 / 4.2 / 5.1 / 5.2，iPad 都能放） */
const LEVELS: [string, number, number][] = [
  ['28', 8192, 245760],
  ['2a', 8704, 522240],
  ['33', 36864, 983040],
  ['34', 36864, 2073600],
]

/** 码率：每个像素每帧 0.1 比特（GIF 多是界面录屏、线条和大色块，这个量看不出糊），一秒最少 300 kbps、最多 12 Mbps */
export function videoBitrate(width: number, height: number, fps: number): number {
  return Math.round(Math.min(12e6, Math.max(3e5, width * height * fps * 0.1)))
}

/** 关键帧多久一个（毫秒）：拖进度条时跳得准 */
const KEY_EVERY_MS = 2000
/** 估大小时先编开头这么长（两个关键帧间隔，码率控制也稳下来了） */
const ESTIMATE_MS = 4000

export interface Converted {
  mp4: Uint8Array
  frames: number
  /** 总时长（毫秒） */
  ms: number
  width: number
  height: number
}

interface Encoded {
  info: GifInfo
  width: number
  height: number
  avcC: Uint8Array
  frames: EncodedFrame[]
  /** 编了的那几帧一共多长（毫秒） */
  ms: number
}

/** 解 GIF、编 H.264：upToMs 给了时只编开头那一段（估大小） */
async function encodeGif(gif: Uint8Array, opts: { upToMs?: number; onProgress?(done: number, total: number): void; signal?: AbortSignal }): Promise<Encoded> {
  if (typeof ImageDecoder === 'undefined' || typeof VideoEncoder === 'undefined') throw new Error('这个版本的浏览器内核不能编码视频')
  const info = gifInfo(gif)
  const decoder = new ImageDecoder({ data: gif, type: 'image/gif', preferAnimation: true })
  let encoder: VideoEncoder | null = null
  try {
    await decoder.tracks.ready
    await decoder.completed
    const total = decoder.tracks.selectedTrack?.frameCount ?? 0
    if (total !== info.delays.length) throw new Error(`GIF 帧数对不上（读出 ${info.delays.length} 帧，解出 ${total} 帧）`)
    // 4:2:0 要偶数宽高：单数的多铺一行底色
    const width = info.width + (info.width & 1)
    const height = info.height + (info.height & 1)
    const allMs = info.delays.reduce((a, d) => a + d, 0)
    const fps = (total * 1000) / allMs
    const mbs = Math.ceil(width / 16) * Math.ceil(height / 16)
    const level = LEVELS.find(([, fs, rate]) => mbs <= fs && mbs * fps <= rate)
    if (!level) throw new Error(`画面太大（${info.width}×${info.height}），H.264 放不下`)
    const config: VideoEncoderConfig = {
      codec: `avc1.6400${level[0]}`,
      width,
      height,
      bitrate: videoBitrate(width, height, fps),
      framerate: fps,
      latencyMode: 'quality',
      avc: { format: 'avc' },
    }
    if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new Error(`编码器不支持 ${width}×${height} 的 H.264`)
    // 编到第几帧为止
    let n = total
    if (opts.upToMs !== undefined) {
      let upTo = 0
      n = 0
      while (n < total && upTo < opts.upToMs) upTo += info.delays[n++]!
    }

    const out: { chunk: Uint8Array; ts: number; key: boolean }[] = []
    let avcC: Uint8Array | null = null
    let failed: Error | null = null
    const enc = (encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        out.push({ chunk: data, ts: chunk.timestamp, key: chunk.type === 'key' })
        const d = meta?.decoderConfig?.description
        if (d && !avcC) avcC = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice()
      },
      error: (e) => (failed = e instanceof Error ? e : new Error(String(e))),
    }))
    enc.configure(config)

    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { alpha: false })!
    let t = 0
    let lastKey = -Infinity
    /** 时间戳（微秒）→ 那一帧放多久（毫秒） */
    const msAt = new Map<number, number>()
    for (let i = 0; i < n; i++) {
      if (opts.signal?.aborted) throw new Error('转换已取消')
      if (failed) throw failed
      const { image } = await decoder.decode({ frameIndex: i, completeFramesOnly: true })
      ctx.fillStyle = GIF_BACKGROUND
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(image, 0, 0)
      image.close()
      const d = info.delays[i]!
      const ts = t * 1000
      msAt.set(ts, d)
      const frame = new VideoFrame(canvas, { timestamp: ts, duration: d * 1000 })
      const key = t - lastKey >= KEY_EVERY_MS
      if (key) lastKey = t
      enc.encode(frame, { keyFrame: key })
      frame.close()
      t += d
      // 编码器手上排着的太多就等一等（大 GIF 不把内存吃满）
      while (enc.encodeQueueSize > 8) await new Promise((r) => enc.addEventListener('dequeue', r, { once: true }))
      opts.onProgress?.(i + 1, n)
    }
    await enc.flush()
    if (failed) throw failed
    if (!avcC) throw new Error('编码器没给出 H.264 参数')
    if (out.length !== n) throw new Error(`编码器少给了帧（${out.length} / ${n}）`)
    // 不出 B 帧：编码器给的顺序就是播放顺序；万一顺序不对就停下，不写一个放出来乱跳的文件
    const frames: EncodedFrame[] = out.map((o, i) => {
      if (i > 0 && o.ts <= out[i - 1]!.ts) throw new Error('编码器给的帧顺序不对')
      const d = msAt.get(o.ts)
      if (d === undefined) throw new Error('编码器给的帧时间对不上')
      return { data: o.chunk, ms: d, key: o.key }
    })
    if (!frames[0]!.key) throw new Error('第一帧不是关键帧')
    return { info, width, height, avcC, frames, ms: t }
  } finally {
    decoder.close()
    if (encoder && encoder.state !== 'closed') encoder.close()
  }
}

export async function gifToMp4(gif: Uint8Array, opts: { onProgress?(done: number, total: number): void; signal?: AbortSignal } = {}): Promise<Converted> {
  const e = await encodeGif(gif, opts)
  return { mp4: writeMp4({ width: e.width, height: e.height, avcC: e.avcC, frames: e.frames }), frames: e.frames.length, ms: e.ms, width: e.width, height: e.height }
}

/** 转成视频约多大（字节）：先编开头一段，按时长折算，加上 MP4 头（每帧十几个字节的采样表） */
export async function estimateMp4(gif: Uint8Array, signal?: AbortSignal): Promise<number> {
  const e = await encodeGif(gif, { upToMs: ESTIMATE_MS, ...(signal ? { signal } : {}) })
  const all = e.info.delays.reduce((a, d) => a + d, 0)
  const bytes = e.frames.reduce((a, f) => a + f.data.byteLength, 0)
  return Math.round((bytes * all) / e.ms + 1000 + 16 * e.info.delays.length)
}
