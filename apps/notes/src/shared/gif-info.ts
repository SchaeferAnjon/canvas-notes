/**
 * 读 GIF 的头和每一帧的时长（不解码像素）：大 GIF 提示「转成视频约多大」、转换时核对帧数和总时长都用它（task-va5o6）。
 * 每帧时长照浏览器的认法：写着 0 或 1（≤ 10 毫秒）的帧按 100 毫秒放（Chromium、Safari、Firefox 都这样），
 * 文档里那张 GIF 看着多快，转出来的视频就多快。
 */

export interface GifInfo {
  width: number
  height: number
  /** 每一帧放多久（毫秒，已按浏览器的认法改过 ≤ 10 毫秒的） */
  delays: number[]
  /** 有没有写透明色（转视频时透明的地方铺底色） */
  transparent: boolean
}

/** 浏览器放 GIF 时一帧最短多久：写着 ≤ 10 毫秒的按 100 毫秒 */
export const gifDelay = (cs: number) => (cs <= 1 ? 100 : cs * 10)

/** 不是 GIF、文件不完整（中途断了）时抛错，说在哪一处 */
export function gifInfo(b: Uint8Array): GifInfo {
  const head = String.fromCharCode(...b.subarray(0, 6))
  if (head !== 'GIF87a' && head !== 'GIF89a') throw new Error('不是 GIF')
  const u16 = (i: number) => b[i]! | (b[i + 1]! << 8)
  const need = (i: number) => {
    if (i > b.length) throw new Error('GIF 不完整')
  }
  const width = u16(6)
  const height = u16(8)
  let i = 13
  if (b[10]! & 0x80) i += 3 << ((b[10]! & 7) + 1)
  /** 跳过一串子块（每块开头一个字节写长度，0 结束） */
  const skipBlocks = () => {
    for (;;) {
      need(i + 1)
      const n = b[i]!
      i += 1 + n
      if (n === 0) return
    }
  }
  const delays: number[] = []
  let transparent = false
  let pending = 0
  for (;;) {
    // 少了结尾那个 0x3b 的（网上常见，浏览器照样放）：到文件末尾就算完
    if (i >= b.length) break
    const tag = b[i]!
    if (tag === 0x3b) break
    if (tag === 0x21) {
      need(i + 2)
      const label = b[i + 1]!
      i += 2
      if (label === 0xf9 && b[i] === 4) {
        need(i + 6)
        if (b[i + 1]! & 1) transparent = true
        pending = u16(i + 2)
      }
      skipBlocks()
    } else if (tag === 0x2c) {
      need(i + 10)
      const packed = b[i + 9]!
      i += 10
      if (packed & 0x80) i += 3 << ((packed & 7) + 1)
      // LZW 最小码长那一个字节，后面是图像数据的子块
      i += 1
      skipBlocks()
      delays.push(gifDelay(pending))
      pending = 0
    } else throw new Error(`GIF 第 ${i} 个字节认不出来`)
  }
  if (!delays.length) throw new Error('GIF 里没有帧')
  return { width, height, delays, transparent }
}

export const gifDuration = (g: GifInfo) => g.delays.reduce((a, d) => a + d, 0)
