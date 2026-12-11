/**
 * 把 H.264 编好的一帧帧装成一个普通的 MP4（task-va5o6，大 GIF 转视频）：ftyp、moov 在前，mdat 在后（边下边播、iPad 和访达预览都认）。
 * 盒子的写法用 mp4box.js（GPAC，BSD-3-Clause，版本固定在 package.json）。它自带的 addSample 写的是一帧一段的分段 MP4（moof/mdat），
 * 不是所有播放器都认，这里只借它建轨道和写盒子，采样表（每帧多长、多大、哪些是关键帧、数据在哪）照编码器给的自己填。
 */
import { BoxParser, createFile, DataStream, Endianness } from 'mp4box'

export interface EncodedFrame {
  data: Uint8Array
  /** 这一帧放多久（毫秒，轨道的时间单位就是毫秒） */
  ms: number
  key: boolean
}

type AnyBox = { type: string; size: number; boxes?: AnyBox[]; computeSize(): void; write(s: DataStream): void } & Record<string, unknown>

/** avcC：编码器给的 decoderConfig.description；frames 按解码顺序（这里不出 B 帧，解码顺序就是播放顺序） */
export function writeMp4(o: { width: number; height: number; avcC: Uint8Array; frames: EncodedFrame[] }): Uint8Array {
  const total = o.frames.reduce((a, f) => a + f.ms, 0)
  const file = createFile()
  const avcC = o.avcC.slice().buffer
  const id = file.addTrack({ type: 'avc1', timescale: 1000, duration: total, media_duration: total, width: o.width, height: o.height, avcDecoderConfigRecord: avcC, language: 'und', name: 'VideoHandler', brands: ['isom', 'iso2', 'avc1', 'mp41'] })
  const moov = file.moov as unknown as AnyBox & { mvhd: AnyBox; mvex?: AnyBox; traks: AnyBox[] }
  // 不分段：去掉 mvex（addTrack 为分段 MP4 加的），mvhd 排在 moov 第一个
  moov.boxes = moov.boxes!.filter((b) => b.type !== 'mvex')
  delete moov.mvex
  moov.mvhd.timescale = 1000
  moov.mvhd.duration = total
  const trak = moov.traks.find((t) => (t.tkhd as { track_id: number }).track_id === id)! as AnyBox & { tkhd: AnyBox; mdia: AnyBox & { minf: AnyBox & { vmhd: AnyBox; stbl: AnyBox & Record<string, AnyBox> } } }
  trak.tkhd.volume = 0
  // vmhd 照规范 flags 写 1
  trak.mdia.minf.vmhd.flags = 1
  const stbl = trak.mdia.minf.stbl
  // 每帧多长：连着一样长的并成一段
  const counts: number[] = []
  const deltas: number[] = []
  for (const f of o.frames) {
    if (deltas.length && deltas[deltas.length - 1] === f.ms) counts[counts.length - 1]!++
    else (counts.push(1), deltas.push(f.ms))
  }
  Object.assign(stbl.stts!, { sample_counts: counts, sample_deltas: deltas })
  // 关键帧（从 1 数）
  const stss = new BoxParser.box.stss() as unknown as AnyBox
  stss.sample_numbers = o.frames.flatMap((f, i) => (f.key ? [i + 1] : []))
  // 排在 stsz 前面（stsd、stts、stss、stsc、stsz、stco）
  stbl.boxes!.splice(stbl.boxes!.indexOf(stbl.stts!) + 1, 0, stss)
  stbl.stss = stss
  Object.assign(stbl.stsc!, { first_chunk: [1], samples_per_chunk: [o.frames.length], sample_description_index: [1] })
  Object.assign(stbl.stsz!, { sample_size: 0, sample_count: o.frames.length, sample_sizes: o.frames.map((f) => f.data.byteLength) })
  const ftyp = file.ftyp as unknown as AnyBox
  // 数据都放在一块里：这一块从 ftyp、moov、mdat 头后面开始
  Object.assign(stbl.stco!, { chunk_offsets: [0] })
  ftyp.computeSize()
  moov.computeSize()
  const dataAt = ftyp.size + moov.size + 8
  Object.assign(stbl.stco!, { chunk_offsets: [dataAt] })
  const ds = new DataStream(undefined, 0, Endianness.BIG_ENDIAN)
  ftyp.write(ds)
  moov.write(ds)
  const head = new Uint8Array(ds.buffer, 0, ds.getPosition())
  if (head.byteLength + 8 !== dataAt) throw new Error('MP4 头的大小算错了')
  const bytes = o.frames.reduce((a, f) => a + f.data.byteLength, 0)
  if (bytes + 8 > 0xffffffff) throw new Error('视频大于 4 GB')
  const out = new Uint8Array(dataAt + bytes)
  out.set(head, 0)
  new DataView(out.buffer).setUint32(head.byteLength, bytes + 8)
  out.set([0x6d, 0x64, 0x61, 0x74], head.byteLength + 4)
  let at = dataAt
  for (const f of o.frames) {
    out.set(f.data, at)
    at += f.data.byteLength
  }
  return out
}
