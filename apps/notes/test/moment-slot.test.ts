/**
 * 记下这一刻放进文档的哪里（task-b9xuk）：同一个视频的时刻按时间先后排在视频卡下面，
 * 新的一刻放在比它早的那条（连同那条后面自己写的字）之后、比它晚的那条之前；同一秒重记换掉原来那条。
 */
import { describe, expect, it } from 'vitest'
import { hasMomentAt, momentSlot } from '../src/shared/video'
import { insertBlockAt } from '../src/shared/insert-block'

const K = 'youtube:abc'
const card = `<!-- video video=${K} -->\n[V](https://www.youtube.com/watch?v=abc)\nch · 10:00`
const m = (t: number, extra = '') => `<!-- moment video=${K} t=${t} -->\n![${t}](附件/视频/youtube-abc/${t}.jpg)\n[▶ ${t} · V](https://x)${extra}`

/** 按 momentSlot 放进去（和编辑器、主进程一样：same 换掉，at 用 insertBlockAt 插） */
function record(text: string, t: number): string {
  const block = m(t, '\n> 新的')
  const s = momentSlot(text, K, t)
  if (!s) return text + '\n' + card + '\n\n' + block + '\n'
  if ('same' in s) return text.slice(0, s.same.from) + block + text.slice(s.same.to)
  const r = insertBlockAt(text, s.at, block, false)
  return text.slice(0, r.from) + r.insert + text.slice(r.to)
}
const times = (text: string) => [...text.matchAll(/<!-- moment video=\S+ t=([\d.]+)/g)].map((x) => Number(x[1]))

describe('记下这一刻按时间排', () => {
  it('这篇里还没有这个视频：null（视频卡和这一刻插在光标处）', () => {
    expect(momentSlot('# 笔记\n\n一段\n', K, 107)).toBeNull()
    // 别的视频的不算
    expect(momentSlot(`# 笔记\n\n<!-- video video=youtube:zzz -->\n[W](https://x)\n`, K, 107)).toBeNull()
  })

  it('用户那一串：01:47、02:05，再记 02:13 不插到中间；时刻之间自己写的字跟着前一条', () => {
    let doc = `# ROC\n\n${card}\n\n${m(107)}\n\n记完 01:47 写的想法。\n\n${m(125)}\n`
    doc = record(doc, 133)
    expect(times(doc)).toEqual([107, 125, 133])
    // 比两条都早的放最前面（视频卡后面），比 02:05 早、比 01:47 晚的放在 01:47 的想法后面
    doc = record(doc, 60)
    doc = record(doc, 110)
    expect(times(doc)).toEqual([60, 107, 110, 125, 133])
    expect(doc.indexOf('记完 01:47 写的想法。')).toBeLessThan(doc.indexOf('t=110'))
    expect(doc.indexOf('记完 01:47 写的想法。')).toBeGreaterThan(doc.indexOf('t=107'))
    expect(doc.indexOf(card)).toBeLessThan(doc.indexOf('t=60'))
    // 块和块之间都隔一个空行，没有多出的空行
    expect(doc).not.toMatch(/\n\n\n/)
  })

  it('同一秒重记：换掉原来那条（107.2 和 107.8 都是 01:47），后面自己写的字不动', () => {
    const doc = `${card}\n\n${m(107.2, '\n> 旧的')}\n\n我的想法。\n`
    const s = momentSlot(doc, K, 107.8)
    expect(s && 'same' in s).toBe(true)
    const out = record(doc, 107.8)
    expect(times(out)).toEqual([107.8])
    expect(out).toContain('> 新的\n\n我的想法。\n')
    expect(out).not.toContain('旧的')
  })

  it('最晚的一条接在最后一条后面自己写的字之后，到下一个视频的块为止', () => {
    const other = `<!-- video video=youtube:zzz -->\n[W](https://x)\nch`
    const doc = `${card}\n\n${m(10)}\n\n想法。\n\n${other}\n`
    const out = record(doc, 20)
    expect(out.indexOf('t=20')).toBeGreaterThan(out.indexOf('想法。'))
    expect(out.indexOf('t=20')).toBeLessThan(out.indexOf('video=youtube:zzz'))
  })

  it('问答块（moment-ask）也按秒数排', () => {
    const ask = `<!-- moment-ask video=${K} t=50 -->\n![00:50](a.jpg)\n\n> [!ai] Claude\n> 回答`
    const doc = `${card}\n\n${m(10)}\n\n${ask}\n`
    expect(times(record(doc, 30))).toEqual([10, 30])
    const out = record(doc, 30)
    expect(out.indexOf('t=30')).toBeLessThan(out.indexOf('moment-ask'))
  })

  it('块头的秒数是四舍五入的（106.96 写成 t=107），认的是块里显示的那一秒（01:46）', () => {
    const doc = `${card}\n\n<!-- moment video=${K} t=107 -->\n![01:46](附件/视频/youtube-abc/01-46.jpg)\n[▶ 01:46 · V](https://x)\n`
    expect(hasMomentAt(doc, K, 106.96)).toBe(true)
    const s = momentSlot(doc, K, 106.2)
    expect(s && 'same' in s).toBe(true)
    expect(momentSlot(doc, K, 107.3)).toEqual({ at: doc.length })
  })

  it('hasMomentAt：按秒认（列表和笔记对账）', () => {
    const doc = `${card}\n\n${m(133.4)}\n`
    expect(hasMomentAt(doc, K, 133.9)).toBe(true)
    expect(hasMomentAt(doc, K, 134)).toBe(false)
    expect(hasMomentAt(doc, 'youtube:zzz', 133)).toBe(false)
  })
})
