// B站 AI 字幕（task-lvq7a）：播放器接口各种回答（录的不登录那份、照公开资料编的登录后几种）认成什么字幕、选哪条、字幕全文怎么标来源
import { describe, expect, it } from 'vitest'
import { aiSub, guest, humanSub, signedIn } from '../e2e/fixtures/bili-player'
import { showValue } from '../src/shared/prop-view'
import { biliTracks, mergeBiliTracks, parseBiliSubtitle, pickTrack, subtitleDoc, type Track, trackId, trackSource, videoOf } from '../src/shared/video'

const V = { aid: 117215781262882, cid: 41595112244, bvid: 'BV1jxtC6pEuU' }
const row = (t: Track) => [trackId(t), t.name, t.url ?? null]

describe('B站播放器接口的字幕列表', () => {
  it('不登录（录的回答）：没有字幕轨，说要登录', () => {
    expect(biliTracks(guest(V))).toEqual({ tracks: [], needLogin: true })
  })

  it('登录了、真没字幕：没有字幕轨，不说要登录', () => {
    expect(biliTracks(signedIn(V, []))).toEqual({ tracks: [], needLogin: false })
  })

  it('登录了、只有 B站 AI 字幕（中文听出来的 + AI 翻成英文、日文的）：都在，听出来的原文排前面，地址补上 https:', () => {
    const r = biliTracks(signedIn(V, [aiSub('ai-en', 'English', 2, 1), aiSub('ai-zh', '中文', 1, 0), aiSub('ai-ja', '日本語', 3, 1)]))
    expect(r.needLogin).toBe(false)
    expect(r.tracks.map(row)).toEqual([
      ['ai-zh#auto', '中文', 'https://aisubtitle.hdslb.com/bfs/ai_subtitle/prod/19f3e5a7c?auth_key=1797100000-b28028bb44144abc-0-2c79b826debb9ccff4bf4fd17793e055'],
      ['ai-en#auto', 'English', expect.stringMatching(/^https:\/\/aisubtitle\.hdslb\.com\/bfs\/ai_subtitle\/prod\/2/)],
      ['ai-ja#auto', '日本語', expect.stringMatching(/^https:\/\/aisubtitle\.hdslb\.com\/bfs\/ai_subtitle\/prod\/3/)],
    ])
    expect(r.tracks.every((t) => t.auto)).toBe(true)
  })

  it('AI 字幕的 subtitle_url 是空串（只有编码过的 subtitle_url_v2）：轨道留着、先不带地址（用的时候再问）；以前整条丢掉', () => {
    const r = biliTracks(signedIn(V, [aiSub('ai-zh', '中文', 1, 0, { url: false }), aiSub('ai-en', 'English', 2, 1, { url: false })]))
    expect(r.tracks.map(row)).toEqual([
      ['ai-zh#auto', '中文', null],
      ['ai-en#auto', 'English', null],
    ])
    expect(r.needLogin).toBe(false)
  })

  it('只有人工字幕：一条人工的', () => {
    const r = biliTracks(signedIn(V, [humanSub('zh-Hans', '中文（简体）', 9)]))
    expect(r.tracks.map(row)).toEqual([['zh-Hans', '中文（简体）', expect.stringMatching(/^https:\/\/aisubtitle\.hdslb\.com\/bfs\/subtitle\/9/)]])
    expect(r.tracks[0]!.auto).toBe(false)
  })

  it('人工加 AI：人工在前，B站 AI 字幕其次；同一条出现两次只留一条', () => {
    const r = biliTracks(signedIn(V, [aiSub('ai-zh', '中文', 1, 0), aiSub('ai-en', 'English', 2, 1), humanSub('zh-Hans', '中文（简体）', 9), aiSub('ai-zh', '中文', 1, 0)]))
    expect(r.tracks.map(trackId)).toEqual(['zh-Hans', 'ai-zh#auto', 'ai-en#auto'])
  })

  it('老接口的 AI 字幕名字带「（自动生成）」：去掉（旁边另写「B站 AI 字幕」）；type 1 的也算 AI 字幕', () => {
    const r = biliTracks({ data: { login_mid: 1, subtitle: { subtitles: [{ lan: 'ai-zh', lan_doc: '中文（自动生成）', subtitle_url: '//aisubtitle.hdslb.com/a.json' }, { lan: 'zh-CN', lan_doc: '中文', type: 1, subtitle_url: '' }] } } })
    expect(r.tracks.map((t) => [t.name, t.auto])).toEqual([
      ['中文', true],
      ['中文', true],
    ])
  })

  it('同一个视频又拿到一份（老接口 /x/player/v2 地址是空的）：合起来，地址留着，不被盖掉', () => {
    const full = biliTracks(signedIn(V, [aiSub('ai-zh', '中文', 1, 0), aiSub('ai-en', 'English', 2, 1)]))
    const empty = biliTracks(signedIn(V, [aiSub('ai-zh', '中文', 1, 0, { url: false })]))
    const m = mergeBiliTracks(full, empty)
    expect(m.tracks.map(row)).toEqual([
      ['ai-zh#auto', '中文', full.tracks[0]!.url],
      ['ai-en#auto', 'English', full.tracks[1]!.url],
    ])
    expect(m.needLogin).toBe(false)
    // 先拿到的是登录前那份（空的）：用后来的
    expect(mergeBiliTracks(biliTracks(guest(V)), full)).toEqual(full)
    expect(mergeBiliTracks(undefined, full)).toEqual(full)
  })

  it('字幕文件（AI 字幕那种字段）读成句子', () => {
    expect(parseBiliSubtitle({ body: [{ from: 0, to: 2.8, content: '今天我们来讲支持向量机' }, { from: 3, to: 5.8, content: '  ' }] })).toEqual([{ start: 0, end: 2.8, text: '今天我们来讲支持向量机' }])
  })
})

describe('选哪条：人工字幕在前，B站 AI 字幕其次，自己听写的最后', () => {
  const ai = biliTracks(signedIn(V, [aiSub('ai-zh', '中文', 1, 0), aiSub('ai-en', 'English', 2, 1)])).tracks
  const human = biliTracks(signedIn(V, [humanSub('zh-Hans', '中文（简体）', 9)])).tracks
  const stt: Track = { lang: 'zh', name: '中文（听写 · Soniox）', auto: false, stt: true }

  it('只有 AI 字幕：用听出来的原文那条', () => {
    expect(trackId(pickTrack(ai)!)).toBe('ai-zh#auto')
  })
  it('人工加 AI：用人工的', () => {
    expect(trackId(pickTrack([...human, ...ai])!)).toBe('zh-Hans')
  })
  it('AI 字幕和以前听写好的那条都在：用 AI 字幕，不用听写的', () => {
    expect(trackId(pickTrack([...ai, stt])!)).toBe('ai-zh#auto')
    expect(trackId(pickTrack([...ai, stt], null, 'zh-CN')!)).toBe('ai-zh#auto')
  })
  it('只剩听写的：用它', () => {
    expect(trackId(pickTrack([stt])!)).toBe('zh#stt')
  })
  it('多种语言能选：上次选的 AI 英文还在就用它；设置里原文语言定了英文先用英文那条', () => {
    expect(trackId(pickTrack(ai, 'ai-en#auto')!)).toBe('ai-en#auto')
    expect(trackId(pickTrack(ai, null, 'en')!)).toBe('ai-en#auto')
    expect(trackId(pickTrack([...human, ...ai], null, 'zh-CN')!)).toBe('zh-Hans')
  })
})

describe('字幕全文那篇标来源', () => {
  const doc = (site: 'bilibili' | 'youtube', track: Track) =>
    subtitleDoc({ ref: videoOf(site === 'bilibili' ? 'https://www.bilibili.com/video/BV1jxtC6pEuU' : 'https://www.youtube.com/watch?v=kYB8IZa5AuE')!, meta: { title: 'T', channel: 'C', duration: 60 }, track, target: null, cues: [{ start: 0, end: 2, text: '今天我们来讲支持向量机' }], chapters: [], summary: null, moments: [], withTranslation: false })
  it('B站 AI 字幕、YouTube 自动生成、人工字幕、听写的各写各的', () => {
    expect(doc('bilibili', { lang: 'ai-zh', name: '中文', auto: true })).toContain('\nsubtitles: ai-zh · B站 AI 字幕\n')
    expect(doc('youtube', { lang: 'en', name: 'English', auto: true })).toContain('\nsubtitles: en · 自动生成\n')
    expect(doc('bilibili', { lang: 'zh-Hans', name: '中文', auto: false })).toContain('\nsubtitles: zh-Hans · 人工字幕\n')
    expect(trackSource('bilibili', { auto: false, stt: true })).toBe('听写 · Soniox')
  })
  it('笔记属性里显示成「中文 · B站 AI 字幕」', () => {
    expect(showValue('subtitles', 'ai-zh · B站 AI 字幕')).toBe('中文 · B站 AI 字幕')
  })
})
