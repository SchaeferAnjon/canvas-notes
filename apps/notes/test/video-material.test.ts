// 共享的「视频资料」一层（task-29yit）：同一个视频第二次要字幕不再抓、不再听写；同时要的只抓一次；超上限先清最久没用的；
// 拷进库里的画面在这一层清掉以后照样在（笔记只引用库里的那张）
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type CueSet, VideoMaterial } from '../src/main/video/material'

const tmp = () => mkdtempSync(join(tmpdir(), 'cn-vm-'))
const set = (track: string, source: CueSet['source'], n = 3): CueSet => ({ track, lang: track.split('#')[0]!, source, cues: Array.from({ length: n }, (_, i) => ({ start: i * 3, end: i * 3 + 2.8, text: `line ${i}`, tr: '译文不存' })) })
const jpeg = (kb: number) => Buffer.alloc(kb * 1024, 7)

describe('视频资料：字幕', () => {
  it('第二次要同一个视频的字幕不再抓；听写的也一样（听写一次就是一次钱）', async () => {
    const m = new VideoMaterial({ dir: tmp(), maxBytes: 50 * 1024 * 1024 })
    let site = 0
    let stt = 0
    const a = await m.cuesOr('web:abc', 'en', async () => (site++, set('en', 'manual')))
    const b = await m.cuesOr('web:abc', 'en', async () => (site++, set('en', 'manual')))
    expect(site).toBe(1)
    expect(b?.cues).toEqual(a?.cues)
    // 译文不进这一层
    expect(b?.cues[0]).not.toHaveProperty('tr')
    await m.cuesOr('youtube:x', 'en#stt', async () => (stt++, set('en#stt', 'stt')))
    await m.cuesOr('youtube:x', 'en#stt', async () => (stt++, set('en#stt', 'stt')))
    expect(stt).toBe(1)
    expect(m.fetched.cues).toBe(2)
  })

  it('同时要的（视频插件和课程笔记一起要）只抓一次，第二个等第一个的结果', async () => {
    const m = new VideoMaterial({ dir: tmp(), maxBytes: 50 * 1024 * 1024 })
    let n = 0
    const slow = () => new Promise<CueSet>((r) => setTimeout(() => (n++, r(set('en', 'manual'))), 30))
    const [a, b] = await Promise.all([m.cuesOr('web:k', 'en', slow), m.cuesOr('web:k', 'en', slow)])
    expect(n).toBe(1)
    expect(a).toEqual(b)
  })

  it('不指定哪一条：人工 > 网站 AI 字幕 > 自己听写；重开软件（新的一份）照样读得到', () => {
    const dir = tmp()
    const m = new VideoMaterial({ dir, maxBytes: 50 * 1024 * 1024 })
    m.putCues('bilibili:BV1', set('ai-zh#auto', 'site-ai'))
    m.putCues('bilibili:BV1', set('zh#stt', 'stt'))
    expect(m.cues('bilibili:BV1')?.source).toBe('site-ai')
    m.putCues('bilibili:BV1', set('zh-CN', 'manual'))
    const again = new VideoMaterial({ dir, maxBytes: 50 * 1024 * 1024 })
    expect(again.cues('bilibili:BV1')?.track).toBe('zh-CN')
    expect(again.cues('bilibili:BV1', 'zh#stt')?.source).toBe('stt')
    expect(again.cues('bilibili:BV2')).toBeNull()
  })

  it('抓不到（没字幕）不存，下次还会再试', async () => {
    const m = new VideoMaterial({ dir: tmp(), maxBytes: 50 * 1024 * 1024 })
    let n = 0
    expect(await m.cuesOr('web:none', undefined, async () => (n++, null))).toBeNull()
    await m.cuesOr('web:none', undefined, async () => (n++, null))
    expect(n).toBe(2)
  })
})

describe('视频资料：画面和上限', () => {
  it('同一秒的画面只截一次', async () => {
    const m = new VideoMaterial({ dir: tmp(), maxBytes: 50 * 1024 * 1024 })
    let n = 0
    const f1 = await m.frameOr('web:v', 12.4, async () => (n++, jpeg(2)))
    const f2 = await m.frameOr('web:v', 12, async () => (n++, jpeg(2)))
    expect(n).toBe(1)
    expect(f1).toBe(f2)
    expect(m.frames('web:v')).toEqual([{ t: 12, bytes: 2048 }])
  })

  it('超了上限先清最久没用的视频，刚写的那个不清', () => {
    let clock = 1000
    const m = new VideoMaterial({ dir: tmp(), maxBytes: 100 * 1024, now: () => clock })
    m.putFrame('web:old', 1, jpeg(40))
    clock++
    m.putFrame('web:mid', 1, jpeg(40))
    clock++
    // 用一下 old：它变成最近用过的，下一次超了先清 mid
    expect(m.frame('web:old', 1)).not.toBeNull()
    clock++
    m.putFrame('web:new', 1, jpeg(40))
    expect(m.frame('web:mid', 1)).toBeNull()
    expect(m.frame('web:old', 1)).not.toBeNull()
    expect(m.frame('web:new', 1)).not.toBeNull()
    expect(m.bytes()).toBeLessThanOrEqual(100 * 1024)
  })

  it('拷进库里的画面在这一层清掉以后照样在', () => {
    let clock = 1
    const m = new VideoMaterial({ dir: tmp(), maxBytes: 60 * 1024, now: () => clock++ })
    m.putFrame('web:a', 5, jpeg(40))
    const vault = tmp()
    const dest = join(vault, '附件', '课程', 'a-00-05.jpg')
    expect(m.copyFrame('web:a', 5, dest)).toBe(true)
    // 另一个视频把上限撑破：a 被清掉
    m.putFrame('web:b', 1, jpeg(40))
    expect(m.frame('web:a', 5)).toBeNull()
    expect(existsSync(dest)).toBe(true)
    expect(readFileSync(dest).length).toBe(40 * 1024)
    // 没有的那一秒拷不了
    expect(m.copyFrame('web:a', 5, join(vault, 'x.jpg'))).toBe(false)
  })
})

describe('视频资料：选集', () => {
  it('存下这个视频所在的那一组（B站合集），重开软件读得回来；没存过是 null', () => {
    const dir = tmp()
    const m = new VideoMaterial({ dir, maxBytes: 50 * 1024 * 1024 })
    expect(m.episodes('bilibili:BV1')).toBeNull()
    const eps = { site: 'bilibili', kind: 'season' as const, title: '线性代数的本质', current: 2, items: [1, 2].map((i) => ({ id: `BV${i}`, index: i, title: `第 ${i} 集`, duration: 600, url: `https://www.bilibili.com/video/BV${i}`, current: i === 2 })) }
    m.putEpisodes('bilibili:BV1', eps)
    expect(new VideoMaterial({ dir, maxBytes: 50 * 1024 * 1024 }).episodes('bilibili:BV1')).toEqual(eps)
  })
})
