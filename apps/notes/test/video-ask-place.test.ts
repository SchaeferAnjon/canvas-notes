import { describe, expect, it } from 'vitest'
import { askPlace, type PlaceIn, SIDE_W } from '../src/renderer/video/ask-place'

// 量自真软件（窗口 1440×900、右栏占一半；视频站头 80，视频 678×381），同设计页 问框设计/
const base: PlaceIn = {
  panel: { left: 718, top: 78, width: 678, height: 792 },
  center: { left: 292, top: 78, width: 420, height: 792 },
  webview: { left: 718, top: 144, width: 678, height: 726 },
  video: { x: 0, y: 80, w: 678, h: 381 },
  box: { x: 0.42, y: 0.3, w: 0.33, h: 0.42 },
  viewport: { w: 1440, h: 900 },
  answered: false,
}

describe('框一块问的问框摆在哪（做法 1：视频左边）', () => {
  it('网页栏在右：问框在它左边外 8、宽 480、上沿对齐视频上沿、尖角在右边对着框的中间，最高到网页栏下沿', () => {
    const p = askPlace(base)
    expect(p.width).toBe(SIDE_W)
    expect(p.left).toBe(718 - 8 - 480)
    expect(p.top).toBe(144 + 80)
    expect(p.maxHeight).toBe(870 - 224)
    expect(p.tip).toBe('right')
    expect(p.at).toBeCloseTo(381 * 0.51 - 6, 5)
    expect(p.grow).toBe(false)
    expect(p.scrollBy).toBe(0)
    // 问出去以后长满这么高
    expect(askPlace({ ...base, answered: true }).grow).toBe(true)
  })

  it('视频上沿滚出网页时贴网页顶；右栏窄 420 时还是 480 宽', () => {
    expect(askPlace({ ...base, video: { ...base.video, y: -60 } }).top).toBe(144)
    const narrow = askPlace({ ...base, panel: { left: 976, top: 78, width: 420, height: 792 }, webview: { left: 976, top: 144, width: 420, height: 726 }, video: { x: 0, y: 80, w: 420, h: 236 }, center: { left: 292, top: 78, width: 678, height: 792 } })
    expect(narrow.width).toBe(480)
    expect(narrow.left).toBe(976 - 8 - 480)
  })

  it('网页栏挪到左边：镜像，问框在它右边、尖角在左边', () => {
    const p = askPlace({ ...base, panel: { left: 44, top: 78, width: 678, height: 792 }, webview: { left: 44, top: 144, width: 678, height: 726 }, center: { left: 728, top: 78, width: 420, height: 792 } })
    expect(p.left).toBe(44 + 678 + 8)
    expect(p.tip).toBe('left')
  })

  it('旁边放不下（网页栏占满窗口）：退回视频下面，宽 = 栏宽减 24 最多 640；问出去以后网页滚到视频顶、问框长到栏底', () => {
    const full: PlaceIn = { ...base, panel: { left: 8, top: 40, width: 1424, height: 852 }, webview: { left: 8, top: 100, width: 1424, height: 792 }, video: { x: 0, y: 80, w: 1000, h: 562 }, center: null }
    const ask = askPlace(full)
    expect(ask.tip).toBe('up')
    expect(ask.width).toBe(640)
    // 视频下面不到 240：问框往上挪到整个在窗口里（底边离窗口底 8）
    expect(ask.top).toBe(900 - 8 - 240)
    // 视频下面只剩 132：往上滚，最多滚到框的上沿离网页顶 8
    expect(ask.scrollBy).toBe(108)
    expect(ask.maxHeight).toBe(240)
    const ans = askPlace({ ...full, answered: true })
    expect(ans.scrollBy).toBe(80)
    expect(ans.grow).toBe(true)
    // 滚完以后（视频顶贴网页顶）不再滚，问框从视频下面长到栏底
    const after = askPlace({ ...full, answered: true, video: { ...full.video, y: 0 } })
    expect(after.scrollBy).toBe(0)
    // 视频下面只剩 212：照样给 240 高，往上挪 20、整个在窗口里
    expect(after.maxHeight).toBe(240)
    expect(after.top).toBe(900 - 8 - 240)
    // 视频小、下面够：贴着视频下沿下面 10，长到栏底
    const small = askPlace({ ...full, answered: true, video: { ...full.video, y: 0, w: 640, h: 360 } })
    expect(small.top).toBe(100 + 360 + 10)
    expect(small.maxHeight).toBe(892 - 8 - small.top)
  })

  it('窗口很窄、网页栏 400：旁边只剩不到 496 也退回视频下面，宽 376', () => {
    const p = askPlace({ ...base, viewport: { w: 900, h: 900 }, panel: { left: 470, top: 78, width: 400, height: 792 }, webview: { left: 470, top: 144, width: 400, height: 726 }, video: { x: 0, y: 80, w: 400, h: 225 } })
    expect(p.tip).toBe('up')
    expect(p.width).toBe(376)
  })
})
