// 选集（task-9cgge）：B站合集（ugc_season）、分 P（pages）、YouTube 播放列表解析成一份，哪一集是现在这一集。
// 字段照真网页、真接口（2026-12-12 不登录看公开页量的：videoData.ugc_season.sections[].episodes[] 有 bvid、title、arc.duration；pages[] 有 page、part、duration），内容是编的
import { describe, expect, it } from 'vitest'
import { biliEpisodes, clockSeconds, playlistOf, ytEpisodes } from '../src/shared/episodes'

const season = (n: number) => ({
  title: '【数之道】机器学习',
  sections: [
    { title: '正片', episodes: Array.from({ length: n - 1 }, (_, i) => ({ bvid: `BV1Sd411c7m${i + 1}`, title: `第 ${i + 1} 集`, arc: { duration: 60 * (i + 1) } })) },
    { title: '番外', episodes: [{ bvid: `BV1Sd411c7m${n}`, title: '番外', page: { duration: 30 } }] },
  ],
})

describe('B站选集', () => {
  it('合集：几个小节连成一列，现在这一集按播放器报的 BV 号认（网页的 __INITIAL_STATE__ 停在第 1 集也不影响）', () => {
    const e = biliEpisodes({ bvid: 'BV1Sd411c7m1', title: '第 1 集', ugc_season: season(4), pages: [{ page: 1, part: '第 1 集', duration: 60 }] }, { bvid: 'BV1Sd411c7m3' })!
    expect(e.kind).toBe('season')
    expect(e.title).toBe('【数之道】机器学习')
    expect(e.current).toBe(3)
    expect(e.items.map((x) => [x.index, x.id, x.title, x.duration, x.current])).toEqual([
      [1, 'BV1Sd411c7m1', '第 1 集', 60, false],
      [2, 'BV1Sd411c7m2', '第 2 集', 120, false],
      [3, 'BV1Sd411c7m3', '第 3 集', 180, true],
      [4, 'BV1Sd411c7m4', '番外', 30, false],
    ])
    expect(e.items[2]!.url).toBe('https://www.bilibili.com/video/BV1Sd411c7m3')
  })
  it('网址照网页的网站拼（测试时的本机假网站）', () => {
    expect(biliEpisodes({ ugc_season: season(2) }, { bvid: 'BV1Sd411c7m2' }, 'http://127.0.0.1:9')!.items[1]!.url).toBe('http://127.0.0.1:9/video/BV1Sd411c7m2')
  })
  it('分 P：两个以上分 P 才算，现在是第几 P 按播放器报的；P1 的网址不带 ?p=', () => {
    const v = { bvid: 'BV1Pt411c7mP', title: '线性代数的本质', pages: [{ page: 1, part: '01 向量', duration: 309 }, { page: 2, part: '02 基', duration: 597 }, { page: 3, part: '', duration: 655 }] }
    const e = biliEpisodes(v, { bvid: 'BV1Pt411c7mP', p: 2 })!
    expect(e.kind).toBe('parts')
    expect(e.title).toBe('线性代数的本质')
    expect(e.current).toBe(2)
    expect(e.items.map((x) => [x.id, x.title, x.url])).toEqual([
      ['p1', '01 向量', 'https://www.bilibili.com/video/BV1Pt411c7mP'],
      ['p2', '02 基', 'https://www.bilibili.com/video/BV1Pt411c7mP?p=2'],
      ['p3', 'P3', 'https://www.bilibili.com/video/BV1Pt411c7mP?p=3'],
    ])
  })
  it('合集和分 P 都有时列合集', () => {
    expect(biliEpisodes({ bvid: 'BV1Sd411c7m1', ugc_season: season(3), pages: [{ page: 1 }, { page: 2 }] }, { bvid: 'BV1Sd411c7m1' })!.kind).toBe('season')
  })
  it('不算选集：只有一集的合集、一个分 P、没数据；分 P 的视频信息不是现在放的这个（换到别的视频那一下）', () => {
    expect(biliEpisodes({ bvid: 'BV1Sg411c7mS', ugc_season: season(1), pages: [{ page: 1 }] }, { bvid: 'BV1Sg411c7mS' })).toBeNull()
    expect(biliEpisodes(null, { bvid: 'BV1Sg411c7mS' })).toBeNull()
    expect(biliEpisodes({ bvid: 'BV1Pt411c7mP', pages: [{ page: 1 }, { page: 2 }] }, { bvid: 'BV1Sg411c7mS' })).toBeNull()
  })
  it('现在放的不在这个合集里：哪一集都不亮，current 是 0', () => {
    const e = biliEpisodes({ ugc_season: season(3) }, { bvid: 'BV1Zz411c7mZ' })!
    expect(e.current).toBe(0)
    expect(e.items.some((x) => x.current)).toBe(false)
  })
  it('BV 号不对的一项不要', () => {
    const e = biliEpisodes({ ugc_season: { title: 'x', sections: [{ episodes: [{ bvid: 'BV1Sd411c7m1' }, { bvid: 'av123' }, { bvid: 'BV1Sd411c7m2' }] }] } }, { bvid: 'BV1Sd411c7m2' })!
    expect(e.items.map((x) => x.id)).toEqual(['BV1Sd411c7m1', 'BV1Sd411c7m2'])
  })
})

describe('YouTube 播放列表', () => {
  const pl = { title: 'Essence of linear algebra', playlistId: 'PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab', items: [{ videoId: 'fNk_zzaMoSs', title: 'Vectors', length: '9:52' }, { videoId: 'k7RM-ot2NWY', title: 'Span', length: '1:02:03' }, { videoId: 'kYB8IZa5AuE', title: 'Matrices', length: '' }] }
  it('列表、现在放的、时长、每一集的网址（带 list= 和第几个）', () => {
    const e = ytEpisodes(pl, 'k7RM-ot2NWY')!
    expect(e.kind).toBe('playlist')
    expect(e.current).toBe(2)
    expect(e.items.map((x) => [x.id, x.duration, x.current])).toEqual([
      ['fNk_zzaMoSs', 592, false],
      ['k7RM-ot2NWY', 3723, true],
      ['kYB8IZa5AuE', 0, false],
    ])
    expect(e.items[2]!.url).toBe('https://www.youtube.com/watch?v=kYB8IZa5AuE&list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab&index=3')
  })
  it('只有一个视频、没有列表：不算', () => {
    expect(ytEpisodes({ items: [pl.items[0]!] }, 'fNk_zzaMoSs')).toBeNull()
    expect(ytEpisodes(null, 'fNk_zzaMoSs')).toBeNull()
  })
  it('网址里的 list=；B站、别的网站没有', () => {
    expect(playlistOf('https://www.youtube.com/watch?v=fNk_zzaMoSs&list=PL1')).toBe('PL1')
    expect(playlistOf('https://www.youtube.com/watch?v=fNk_zzaMoSs')).toBeNull()
    expect(playlistOf('https://www.bilibili.com/video/BV1Sd411c7m1?list=x')).toBeNull()
    expect(playlistOf('不是网址')).toBeNull()
  })
  it('时长：mm:ss、h:mm:ss；认不出是 0', () => {
    expect([clockSeconds('4:15'), clockSeconds('1:02:03'), clockSeconds(''), clockSeconds('LIVE'), clockSeconds(undefined)]).toEqual([255, 3723, 0, 0, 0])
  })
})
