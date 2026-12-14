/** 闪烁记录（task-47ku6）：只在「来回」时记、同一处 10 秒一次、一分钟最多 30 行 */
import { describe, expect, it } from 'vitest'
import { AwayWatch, checkFlickerNote, FlickerGate, secs, ValueFlip } from '../src/shared/flicker'
import { siteOf } from '../src/renderer/crash/flicker'

const clock = () => {
  let t = 1_000_000
  return { now: () => t, go: (ms: number) => (t += ms) }
}

describe('AwayWatch：离开正常又回来', () => {
  it('宽 412 → 0 → 412 在一秒内：回用了多久', () => {
    const c = clock()
    const w = new AwayWatch(c.now)
    expect(w.see(false)).toBeNull()
    expect(w.see(true)).toBeNull()
    c.go(180)
    expect(w.see(false)).toBe(180)
  })
  it('一开始就是 0 宽（还没排版好）再变宽：不算', () => {
    const w = new AwayWatch(clock().now)
    expect(w.see(true)).toBeNull()
    expect(w.see(false)).toBeNull()
  })
  it('藏了超过一秒才回来（切走的栏过一会儿切回来）：不算', () => {
    const c = clock()
    const w = new AwayWatch(c.now)
    w.see(false)
    w.see(true)
    c.go(1500)
    expect(w.see(false)).toBeNull()
  })
  it('一直正常、宽度变来变去：不算', () => {
    const w = new AwayWatch(clock().now)
    for (let i = 0; i < 5; i++) expect(w.see(false)).toBeNull()
  })
})

describe('ValueFlip：主题变了又变回来', () => {
  it('lilac → mint → lilac 在一秒内', () => {
    const c = clock()
    const f = new ValueFlip<string | null>('lilac', c.now)
    expect(f.see('mint')).toBeNull()
    c.go(40)
    expect(f.see('lilac')).toEqual({ from: 'lilac', via: 'mint', ms: 40 })
  })
  it('换了主题就不换回来、或者换到第三套：不算', () => {
    const c = clock()
    const f = new ValueFlip<string | null>('lilac', c.now)
    expect(f.see('mint')).toBeNull()
    expect(f.see('pine')).toBeNull()
    c.go(2000)
    expect(f.see('mint')).toBeNull()
  })
  it('同一个值写了又写：不算', () => {
    const f = new ValueFlip<string | null>('lilac', clock().now)
    expect(f.see('lilac')).toBeNull()
  })
})

describe('FlickerGate：日志量小', () => {
  it('同一处 10 秒内只写一行，下一行带上压下的次数', () => {
    const c = clock()
    const out: string[] = []
    const g = new FlickerGate((t) => out.push(t), c.now)
    for (let i = 0; i < 50; i++) {
      g.note('zero-width', `div.wbody 宽度读到 0、${secs(100 + i)}后回来`)
      c.go(100)
    }
    // 5 秒里 50 次：只写第一行
    expect(out).toEqual(['zero-width div.wbody 宽度读到 0、0.1 秒后回来'])
    c.go(6000)
    g.note('zero-width', 'div.wbody 宽度读到 0、0.2 秒后回来')
    expect(out[1]).toBe('zero-width div.wbody 宽度读到 0、0.2 秒后回来（前 10 秒里还有 49 次）')
  })
  it('不同的事各写各的，一分钟最多 30 行', () => {
    const c = clock()
    const out: string[] = []
    const g = new FlickerGate((t) => out.push(t), c.now)
    for (let i = 0; i < 100; i++) g.note('remount', `div.x${i} 整块卸下又挂上`)
    expect(out).toHaveLength(30)
    c.go(60_000)
    g.note('remount', 'div.y 整块卸下又挂上')
    expect(out).toHaveLength(31)
  })
})

describe('checkFlickerNote：界面、网页报上来的先看一眼', () => {
  it('不认识的种类、不是字的说明不要；说明压成一行、最长 200 字', () => {
    expect(checkFlickerNote('boom', 'x')).toBeNull()
    expect(checkFlickerNote('reload', 3)).toBeNull()
    expect(checkFlickerNote('view-hidden', 'a\n  b')).toEqual({ kind: 'view-hidden', detail: 'a b' })
    expect(checkFlickerNote('reload', 'x'.repeat(500))!.detail).toHaveLength(200)
  })
  it('秒数照人看的写：0.18 秒、1 秒', () => {
    expect(secs(180)).toBe('0.18 秒')
    expect(secs(100)).toBe('0.1 秒')
    expect(secs(1000)).toBe('1 秒')
  })
})

describe('ro-loop：记是哪个布局观察器（task-b1xpz）', () => {
  it('回调名 @ 建它的那一行（打包后的文件:行），跳过闪烁记录自己那一层', () => {
    const stack = [
      'Error',
      '    at new Watched (file:///Applications/Canvas%20Notes.app/Contents/Resources/app.asar/out/renderer/assets/index-BozxPD1M.js:40:20)',
      '    at file:///Applications/Canvas%20Notes.app/Contents/Resources/app.asar/out/renderer/assets/index-BozxPD1M.js:81479:56',
      '    at commitHookEffectListMount (file:///x/skin-7Bn8MxjK.js:9000:1)',
    ].join('\n')
    expect(siteOf(function measure() {}, stack)).toBe('measure@index-BozxPD1M.js:81479')
    expect(siteOf(() => undefined, undefined)).toBe('匿名')
    expect(checkFlickerNote('ro-loop', 'measure@index.js:1 ×3')).toEqual({ kind: 'ro-loop', detail: 'measure@index.js:1 ×3' })
  })
})
