/**
 * 测试用的大 GIF（task-va5o6）：脚本现画，不上网、不放进仓库。一帧帧是斜着走的彩条，LZW 不压缩（每个像素 9 位、隔 250 个像素清一次表），
 * 所以 640×480、80 帧就有 25 MB 左右，和网上下的大动图一样大，转成视频只剩几百 KB。transparent：左上角一块透明（看转出来铺的白底）
 */
export function bigGif(o: { width?: number; height?: number; frames?: number; delayCs?: number; transparent?: boolean } = {}): Buffer {
  const w = o.width ?? 640
  const h = o.height ?? 480
  const frames = o.frames ?? 80
  const delay = o.delayCs ?? 10
  const out: number[] = []
  const u16 = (n: number) => out.push(n & 0xff, (n >> 8) & 0xff)
  out.push(...Buffer.from('GIF89a'))
  u16(w)
  u16(h)
  out.push(0xf7, 0, 0)
  // 256 色：0 号透明，1–255 是一圈色相
  for (let i = 0; i < 256; i++) {
    const a = (i / 256) * Math.PI * 2
    out.push(Math.round(128 + 120 * Math.cos(a)), Math.round(128 + 120 * Math.cos(a - 2.1)), Math.round(128 + 120 * Math.cos(a + 2.1)))
  }
  // 一直循环
  out.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0x00, 0x00, 0x00)
  const chunks: Buffer[] = [Buffer.from(out)]
  for (let f = 0; f < frames; f++) {
    const head: number[] = [0x21, 0xf9, 0x04, o.transparent ? 0x09 : 0x08, delay & 0xff, delay >> 8, 0, 0, 0x2c, 0, 0, 0, 0, w & 0xff, w >> 8, h & 0xff, h >> 8, 0, 8]
    // LZW：清表码 256、结束码 257，码长一直是 9
    const bits: number[] = []
    let acc = 0
    let n = 0
    const put = (code: number) => {
      acc |= code << n
      n += 9
      while (n >= 8) {
        bits.push(acc & 0xff)
        acc >>= 8
        n -= 8
      }
    }
    let run = 0
    put(256)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (run === 250) (put(256), (run = 0))
        const hole = o.transparent && x < w / 4 && y < h / 4
        put(hole ? 0 : 1 + ((((x + y + f * 8) >> 4) * 7) % 255))
        run++
      }
    put(257)
    if (n > 0) bits.push(acc & 0xff)
    const data: number[] = []
    for (let i = 0; i < bits.length; i += 255) {
      const part = bits.slice(i, i + 255)
      data.push(part.length, ...part)
    }
    data.push(0)
    chunks.push(Buffer.from(head), Buffer.from(data))
  }
  chunks.push(Buffer.from([0x3b]))
  return Buffer.concat(chunks)
}
