import { describe, expect, it } from 'vitest'
import { fitZoom, normalizeSiteZoom, readSiteZoom, overflows, pinchGate, PINCH_MAX, sameZoom, smartTarget, stepZoom, wheelToScale, ZOOM_STEPS, zoomHost, zoomPercent } from '../src/shared/web-zoom'
import { nextStep } from '../src/shared/zoom-steps'

describe('网页缩放（task-yyllz，照 Chrome）', () => {
  it('档位就是 Chrome 的 25% 到 500%', () => {
    expect(ZOOM_STEPS.map(zoomPercent)).toEqual(['25%', '33%', '50%', '67%', '75%', '80%', '90%', '100%', '110%', '125%', '150%', '175%', '200%', '250%', '300%', '400%', '500%'])
  })

  it('⌘+ 两次、⌘- 一次：100% → 110% → 125% → 110%', () => {
    let f = 1
    f = stepZoom(f, 1)
    expect(f).toBe(1.1)
    f = stepZoom(f, 1)
    expect(f).toBe(1.25)
    f = stepZoom(f, -1)
    expect(f).toBe(1.1)
  })

  it('两头停住：500% 再放大还是 500%，25% 再缩小还是 25%', () => {
    expect(stepZoom(5, 1)).toBe(5)
    expect(stepZoom(4, 1)).toBe(5)
    expect(stepZoom(0.25, -1)).toBe(0.25)
    expect(stepZoom(1 / 3, -1)).toBe(0.25)
  })

  it('不在档位上（软件界面缩过、算出来带小数）先到那边最近的一档，不跳过一档', () => {
    expect(stepZoom(1.2, 1)).toBe(1.25)
    expect(stepZoom(1.2, -1)).toBe(1.1)
    expect(stepZoom(1.0999999, 1)).toBe(1.25)
    expect(stepZoom(0.6667, -1)).toBe(0.5)
    expect(stepZoom(0.6667, 1)).toBe(0.75)
  })

  it('白板、PDF、网页用同一个走法：到头了回 null，各自停在自己的上下限', () => {
    expect(nextStep([1, 2, 3], 3, 1)).toBeNull()
    expect(nextStep([1, 2, 3], 1, -1)).toBeNull()
    expect(nextStep([1, 2, 3], 2.0004, 1)).toBe(3)
    expect(nextStep([1, 2, 3], 1.5, -1)).toBe(1)
  })

  it('按网站记：主机名（子域名各记各的），不是网页的网址不记', () => {
    expect(zoomHost('https://www.bilibili.com/video/BV1?p=2')).toBe('www.bilibili.com')
    expect(zoomHost('https://bilibili.com/')).toBe('bilibili.com')
    expect(zoomHost('http://127.0.0.1:5173/a')).toBe('127.0.0.1')
    expect(zoomHost('chrome-extension://abc/options.html')).toBeNull()
    expect(zoomHost('about:blank')).toBeNull()
    expect(zoomHost('不是网址')).toBeNull()
  })

  it('存着的比例读回来：坏的扔掉、超出范围的夹到 25% / 500%、100% 不存', () => {
    expect(normalizeSiteZoom({ 'a.example': 1.25, 'b.example': 1, 'c.example': 9, 'd.example': 0.1, 'e.example': 'x', 'bad host/': 2 })).toEqual({ 'a.example': 1.25, 'c.example': 5, 'd.example': 0.25 })
    expect(normalizeSiteZoom(null)).toEqual({})
    expect(normalizeSiteZoom([1, 2])).toEqual({})
  })

  it('比例一样的判断照 Chrome（差千分之一级以内算一样）', () => {
    expect(sameZoom(1.1, 1.1000001)).toBe(true)
    expect(sameZoom(1.1, 1.11)).toBe(false)
  })
})

describe('视觉缩放（捏合、智能缩放）', () => {
  it('wheel 的 deltaY 换回倍数：Chromium 发的是 -100·ln(倍数)', () => {
    expect(wheelToScale(-100 * Math.log(2))).toBeCloseTo(2, 6)
    expect(wheelToScale(100 * Math.log(2))).toBeCloseTo(0.5, 6)
    expect(wheelToScale(0)).toBe(1)
  })

  it('捏合门槛照 Chrome Mac：累计过 1.5 倍或 0.667 倍才开始缩', () => {
    expect(pinchGate(1.2)).toBe(false)
    expect(pinchGate(0.8)).toBe(false)
    expect(pinchGate(1.51)).toBe(true)
    expect(pinchGate(0.66)).toBe(true)
  })

  const view = { x: 0, y: 0, w: 1000, h: 800 }
  it('智能缩放：指着一段 400 宽的字，放到这一段（四周各加 5%）占满 1000 宽，整段居中', () => {
    const t = smartTarget({ x: 300, y: 100, w: 400, h: 200 }, false, view, { x: 500, y: 200 }, 1000, 800)
    expect(t.scale).toBeCloseTo(1000 / 440, 6)
    // 这一段的中心（500, 200）在看得见那一块的正中
    expect(t.left + 1000 / t.scale / 2).toBeCloseTo(500, 6)
    expect(t.top + 800 / t.scale / 2).toBeCloseTo(200, 6)
  })

  it('最多 3 倍（Mac 上 Chrome 的上限）；指着很窄的一块也只到 3 倍', () => {
    expect(smartTarget({ x: 490, y: 190, w: 40, h: 20 }, false, view, { x: 500, y: 200 }, 1000, 800).scale).toBe(PINCH_MAX)
  })

  it('图片整张要看全：高也要放得下（照 Safari，按看得见的那一截算：加了 5% 的边以后上面超出去的 35 不算）', () => {
    const t = smartTarget({ x: 300, y: 0, w: 400, h: 700 }, true, view, { x: 500, y: 300 }, 1000, 800)
    expect(t.scale).toBeCloseTo(800 / 735, 6)
  })

  it('比看得见的还高的一段：按指针那一点上下居中', () => {
    const t = smartTarget({ x: 300, y: 0, w: 400, h: 5000 }, false, view, { x: 500, y: 600 }, 1000, 800)
    expect(t.top + 800 / t.scale / 2).toBeCloseTo(600, 6)
  })

  it('指着空白（没有合适的一块）：放到最大、以指针为中心', () => {
    const t = smartTarget(null, false, view, { x: 120, y: 340 }, 1000, 800)
    expect(t.scale).toBe(PINCH_MAX)
    expect(t.left + 1000 / 3 / 2).toBeCloseTo(120, 6)
    expect(t.top + 800 / 3 / 2).toBeCloseTo(340, 6)
  })

  it('整个网页那么宽的一块：算出来不到 1 倍，夹回 1 倍（交给调用的一方缩回）', () => {
    expect(smartTarget({ x: 0, y: 0, w: 1000, h: 3000 }, false, view, { x: 500, y: 300 }, 1000, 800).scale).toBe(1)
  })
})

describe('适合宽度（task-2avo0）', () => {
  it('网页最小宽度 1000、那一格 340 宽：缩到 34%；往小里取到千分之一，不差那一个像素', () => {
    expect(fitZoom(340, 1000, 1)).toBe(0.34)
    expect(fitZoom(280, 288, 1)).toBe(0.972)
    expect(280 / fitZoom(280, 288, 1)).toBeGreaterThanOrEqual(288)
  })

  it('只缩不放：放得下时就是原来的比例（网站记了 90% 就是 90%）', () => {
    expect(fitZoom(1312, 1000, 1)).toBe(1)
    expect(fitZoom(1312, 1000, 0.9)).toBe(0.9)
    expect(fitZoom(340, 1000, 0.9)).toBe(0.34)
  })

  it('最小到原来比例的 25%（照 Chrome 最小一档）；没量到宽度时不动', () => {
    expect(fitZoom(100, 4000, 1)).toBe(0.25)
    expect(fitZoom(340, 0, 1.1)).toBe(1.1)
    expect(fitZoom(0, 1000, 1)).toBe(1)
  })

  it('出横向滚动条：整页比可见宽度宽 2 个像素以上、而且能横着滚', () => {
    expect(overflows({ cw: 340, sw: 436, scroll: true })).toBe(true)
    expect(overflows({ cw: 340, sw: 341, scroll: true })).toBe(false)
    expect(overflows({ cw: 340, sw: 436, scroll: false })).toBe(false)
  })
})

describe('右栏和占满各记一份网页缩放（task-2avo0）', () => {
  it('现在的写法两份各读各的', () => {
    expect(readSiteZoom({ side: { 'a.example': 0.8 }, wide: { 'a.example': 1.1, 'b.example': 1 } })).toEqual({ side: { 'a.example': 0.8 }, wide: { 'a.example': 1.1 } })
  })
  it('以前只记一份的：当成两处的初始值，不丢', () => {
    expect(readSiteZoom({ sites: { 'a.example': 1.25 } })).toEqual({ side: { 'a.example': 1.25 }, wide: { 'a.example': 1.25 } })
  })
  it('读不懂的当都是 100%', () => {
    expect(readSiteZoom(null)).toEqual({ side: {}, wide: {} })
    expect(readSiteZoom([1, 2])).toEqual({ side: {}, wide: {} })
  })
})
