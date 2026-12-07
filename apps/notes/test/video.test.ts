import { attr, content, parseBoard, splitDoc } from '@cn/format'
import { describe, expect, it } from 'vitest'
import { addMomentToBoard, addMomentToDocBoard, boardMomentStats } from '../src/renderer/video/board'
import {
  askAnswerAfter,
  askCalloutEnd,
  biliTracks,
  chaptersFor,
  cueAt,
  cuesAround,
  followMd,
  partialAnswer,
  fillMoments,
  isUntitled,
  fmtTime,
  momentMd,
  parseBiliSubtitle,
  parseJson3,
  parseMoment,
  parseSummary,
  parseVideoCard,
  pickTrack,
  readTranslations,
  relLink,
  subtitleDoc,
  timeParam,
  timeUrl,
  videoCardMd,
  videoOf,
  videoAt,
  videoOfBlock,
  webVideoRef,
  ytTracks,
} from '../src/shared/video'

describe('认视频页', () => {
  it('YouTube 的 watch、shorts、live、youtu.be', () => {
    expect(videoOf('https://www.youtube.com/watch?v=kYB8IZa5AuE&t=10s')).toEqual({ site: 'youtube', id: 'kYB8IZa5AuE', key: 'youtube:kYB8IZa5AuE' })
    expect(videoOf('https://m.youtube.com/shorts/abcDEF12345')?.id).toBe('abcDEF12345')
    expect(videoOf('https://www.youtube.com/live/abcDEF12345')?.id).toBe('abcDEF12345')
    expect(videoOf('https://youtu.be/kYB8IZa5AuE')?.key).toBe('youtube:kYB8IZa5AuE')
    expect(videoOf('https://www.youtube.com/')).toBeNull()
    expect(videoOf('https://www.youtube.com/results?search_query=x')).toBeNull()
  })
  it('B 站的 /video/、英文界面的 /en/video/、分 P、/list/', () => {
    expect(videoOf('https://www.bilibili.com/video/BV1ys411472E')).toEqual({ site: 'bilibili', id: 'BV1ys411472E', key: 'bilibili:BV1ys411472E' })
    expect(videoOf('https://www.bilibili.com/en/video/BV1ys411472E?p=3')).toEqual({ site: 'bilibili', id: 'BV1ys411472E', p: 3, key: 'bilibili:BV1ys411472E:3' })
    expect(videoOf('https://www.bilibili.com/list/123?bvid=BV1ys411472E')?.id).toBe('BV1ys411472E')
    // 中文界面现在跳到 /zh-Hans/video/（2026-11-26 真网站上看到的；以前认不出，视频条不出来）
    expect(videoOf('https://www.bilibili.com/zh-Hans/video/BV1ys411472E/')?.key).toBe('bilibili:BV1ys411472E')
    expect(videoOf('https://www.bilibili.com/zh-Hant/video/BV1ys411472E?p=2')?.key).toBe('bilibili:BV1ys411472E:2')
    expect(videoOf('https://www.bilibili.com/')).toBeNull()
    expect(videoOf('https://example.com/watch?v=kYB8IZa5AuE')).toBeNull()
  })
  it('带时间的链接：YouTube 用秒加 s，B 站带 p', () => {
    expect(timeUrl({ site: 'youtube', id: 'kYB8IZa5AuE' }, 222.4)).toBe('https://www.youtube.com/watch?v=kYB8IZa5AuE&t=222s')
    expect(timeUrl({ site: 'bilibili', id: 'BV1ys411472E' }, 222.9)).toBe('https://www.bilibili.com/video/BV1ys411472E?p=1&t=222')
    expect(timeParam('https://www.youtube.com/watch?v=x&t=222s')).toBe(222)
    expect(timeParam('https://www.youtube.com/watch?v=x&t=3m42s')).toBe(222)
    expect(timeParam('https://www.bilibili.com/video/BV1?p=1&t=90')).toBe(90)
    expect(timeParam('https://www.youtube.com/watch?v=x')).toBeNull()
    // 别的网站的视频：时间写在 # 后面（timeUrl 写的）
    expect(timeParam('https://example.com/lecture#t=7')).toBe(7)
    expect(fmtTime(222.4)).toBe('03:42')
    expect(fmtTime(3723)).toBe('1:02:03')
  })
})

describe('字幕', () => {
  it('YouTube 人工字幕：一个事件一条', () => {
    const cues = parseJson3({ events: [{ tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: 'Hello ' }, { utf8: 'world' }] }, { tStartMs: 2000, dDurationMs: 10, aAppend: 1, segs: [{ utf8: '\n' }] }, { tStartMs: 3000, dDurationMs: 1500, segs: [{ utf8: 'Second\nline' }] }] }, false)
    expect(cues).toEqual([
      { start: 0, end: 2, text: 'Hello world' },
      { start: 3, end: 4.5, text: 'Second line' },
    ])
  })
  it('自动生成的：词按停顿和句末合成句子，留着开始时间', () => {
    const cues = parseJson3(
      {
        events: [
          { tStartMs: 0, dDurationMs: 4000, segs: [{ utf8: 'so' }, { utf8: ' this', tOffsetMs: 300 }, { utf8: ' is', tOffsetMs: 600 }, { utf8: ' it.', tOffsetMs: 900 }] },
          { tStartMs: 1500, dDurationMs: 10, aAppend: 1, segs: [{ utf8: '\n' }] },
          { tStartMs: 4000, dDurationMs: 2000, segs: [{ utf8: 'next' }, { utf8: ' one', tOffsetMs: 200 }] },
        ],
      },
      true,
    )
    expect(cues.map((c) => [c.start, c.text])).toEqual([
      [0, 'so this is it.'],
      [4, 'next one'],
    ])
  })
  it('B 站字幕和字幕列表；没登录拿不到列表时说要登录', () => {
    expect(parseBiliSubtitle('{"body":[{"from":1.2,"to":3,"content":"你好"},{"from":3,"to":4,"content":" "}]}')).toEqual([{ start: 1.2, end: 3, text: '你好' }])
    const r = biliTracks({ data: { login_mid: 1, subtitle: { subtitles: [{ lan: 'ai-zh', lan_doc: '中文（自动生成）', subtitle_url: '//aisubtitle.hdslb.com/a.json' }, { lan: 'en-US', lan_doc: '英语', subtitle_url: 'https://x/b.json' }] } } })
    expect(r.tracks.map((t) => [t.lang, t.auto, t.url])).toEqual([
      ['en-US', false, 'https://x/b.json'],
      ['ai-zh', true, 'https://aisubtitle.hdslb.com/a.json'],
    ])
    expect(biliTracks({ data: { login_mid: 0, subtitle: { subtitles: [] } } }).needLogin).toBe(true)
  })
  it('YouTube 的字幕列表：人工在前，上次选的还在就用它', () => {
    const t = ytTracks([{ languageCode: 'en', kind: 'asr', name: { simpleText: 'English (auto-generated)' } }, { languageCode: 'en', name: { simpleText: 'English' } }, { languageCode: 'de', name: { runs: [{ text: 'German' }] } }])
    expect(t.map((x) => [x.lang, x.auto])).toEqual([
      ['en', false],
      ['de', false],
      ['en', true],
    ])
    expect(pickTrack(t, 'de')?.lang).toBe('de')
    expect(pickTrack(t, 'fr')).toEqual(t[0])
    expect(pickTrack([], null)).toBeNull()
  })
  it('正在播的那条、前后几条', () => {
    const cues = [0, 5, 10, 15, 20, 25].map((s) => ({ start: s, end: s + 3, text: `c${s}` }))
    expect(cueAt(cues, 11)).toBe(2)
    expect(cueAt(cues, 14)).toBe(2)
    expect(cueAt(cues, 14.9)).toBe(-1)
    const a = cuesAround(cues, 11)
    expect(a.list.map((c) => c.text)).toEqual(['c0', 'c5', 'c10', 'c15', 'c20'])
    expect(a.current).toBe(2)
    expect(cuesAround(cues, 1).current).toBe(0)
  })
})

describe('存进笔记', () => {
  const v = videoOf('https://www.youtube.com/watch?v=kYB8IZa5AuE')!
  const around = {
    list: [
      { start: 214, end: 218, text: 'i-hat, pointing one unit to the right,', tr: 'i 帽，向右一个单位；' },
      { start: 222, end: 227, text: "It's all about where those two basis vectors land.", tr: '关键就在于这两个基向量落到了哪里。' },
      { start: 227, end: 230, text: 'Take any vector.' },
    ],
    current: 1,
  }
  it('时刻写成普通 md，读回来一样', () => {
    const md = momentMd(v, { title: 'Linear transformations [and] matrices' }, 222.4, '附件/视频/youtube-kYB8IZa5AuE/03-42.jpg', around)
    expect(md).toBe(
      [
        '<!-- moment video=youtube:kYB8IZa5AuE t=222.4 -->',
        '![03:42](附件/视频/youtube-kYB8IZa5AuE/03-42.jpg)',
        '[▶ 03:42 · Linear transformations ［and］ matrices](https://www.youtube.com/watch?v=kYB8IZa5AuE&t=222s)',
        '> 03:34 i-hat, pointing one unit to the right, / i 帽，向右一个单位；',
        "> **03:42 It's all about where those two basis vectors land. / 关键就在于这两个基向量落到了哪里。**",
        '> 03:47 Take any vector.',
      ].join('\n'),
    )
    const m = parseMoment(md)!
    expect(m.key).toBe('youtube:kYB8IZa5AuE')
    expect(m.t).toBe(222.4)
    expect(m.image).toBe('附件/视频/youtube-kYB8IZa5AuE/03-42.jpg')
    expect(m.lines.map((l) => [l.time, l.tr, l.current])).toEqual([
      ['03:34', 'i 帽，向右一个单位；', false],
      ['03:42', '关键就在于这两个基向量落到了哪里。', true],
      ['03:47', '', false],
    ])
    expect(parseMoment('普通的一段')).toBeNull()
  })
  it('视频卡：白板卡片认得出，文档里多一行注释也认得出', () => {
    const meta = { title: 'Linear transformations and matrices', channel: '3Blue1Brown', duration: 658 }
    const card = videoCardMd(v, meta, '附件/视频/youtube-kYB8IZa5AuE/cover.jpg', { comment: false })
    expect(card).toBe('![Linear transformations and matrices](附件/视频/youtube-kYB8IZa5AuE/cover.jpg)\n[Linear transformations and matrices](https://www.youtube.com/watch?v=kYB8IZa5AuE)\n3Blue1Brown · 10:58')
    expect(parseVideoCard(card)).toMatchObject({ title: meta.title, meta: '3Blue1Brown · 10:58', cover: '附件/视频/youtube-kYB8IZa5AuE/cover.jpg' })
    expect(parseVideoCard(videoCardMd(v, meta, null, { comment: true }))?.ref.key).toBe('youtube:kYB8IZa5AuE')
    // 光秃秃的一个视频链接也算（白板上原来只显示域名的那种）
    expect(parseVideoCard('https://www.youtube.com/watch?v=kYB8IZa5AuE')).toBeNull()
    expect(parseVideoCard('[看这个](https://www.youtube.com/watch?v=kYB8IZa5AuE)')?.title).toBe('看这个')
    expect(parseVideoCard('[一个网页](https://example.com/)')).toBeNull()
  })
  it('别的网站的视频卡：网址本身认不出，块头的 web:<号> 和网址对得上才是视频卡（新建那篇顶上露出注释原文的那次）', () => {
    const page = 'https://courses.example.com/lecture/3?id=9'
    const w = webVideoRef(page)
    const meta = { title: 'Lecture 3', channel: 'courses.example.com', duration: 24 }
    const md = videoCardMd(w, meta, null, { comment: true })
    expect(md.split('\n')[0]).toBe(`<!-- video video=${w.key} -->`)
    expect(parseVideoCard(md)).toMatchObject({ ref: { site: 'web', key: w.key, url: page }, url: page, title: 'Lecture 3', meta: 'courses.example.com · 00:24' })
    // 块头的号对不上（别的网页）、没有块头：不是视频卡
    expect(parseVideoCard(md.replace(w.key, 'web:zzz'))).toBeNull()
    expect(parseVideoCard(md.split('\n').slice(1).join('\n'))).toBeNull()
    // 时刻的链接带 #t=：去掉 # 后面的还是这个视频
    expect(videoOfBlock(timeUrl(w, 7), w.key)?.key).toBe(w.key)
    expect(videoOfBlock('https://other.example.com/', w.key)).toBeNull()
    expect(videoOfBlock('not a url', w.key)).toBeNull()
    // 已经知道是视频的网址（问框、带时间的那一问、属性「视频: 网址」）：别的网站按网页地址认，和视频条同一个号
    expect(videoAt(timeUrl(w, 7))?.key).toBe(w.key)
    expect(videoAt('https://www.youtube.com/watch?v=kYB8IZa5AuE&t=3s')?.key).toBe('youtube:kYB8IZa5AuE')
    expect(videoAt('')).toBeNull()
    expect(videoAt('file:///x.mp4')).toBeNull()
    // YouTube、B 站照旧按网址认，块头写什么都一样
    expect(videoOfBlock('https://www.youtube.com/watch?v=kYB8IZa5AuE', undefined)?.key).toBe('youtube:kYB8IZa5AuE')
    expect(videoOfBlock('https://www.bilibili.com/video/BV1xx411c7mD?p=2', 'bilibili:BV1xx411c7mD:2')?.key).toBe('bilibili:BV1xx411c7mD:2')
  })
  it('字幕全文：摘要带时间链接、按章节、下一行译文；读回译文', () => {
    const cues = [
      { start: 0, end: 4, text: 'Hello.', tr: '你好。' },
      { start: 320, end: 324, text: 'Later.', tr: '后来。' },
    ]
    const doc = subtitleDoc({
      ref: v,
      meta: { title: 'T', channel: 'C', duration: 658 },
      track: { lang: 'en', name: 'English', auto: false },
      target: 'zh-CN',
      cues,
      chapters: [],
      summary: [{ t: 52, text: '矩阵是空间的变换。' }],
      moments: [{ t: 222, text: '基向量落到哪', note: '第3讲 笔记' }],
      withTranslation: true,
    })
    expect(doc).toContain('type: video\nsource: https://www.youtube.com/watch?v=kYB8IZa5AuE\n')
    expect(doc).toContain('- [00:52](https://www.youtube.com/watch?v=kYB8IZa5AuE&t=52s) 矩阵是空间的变换。')
    expect(doc).toContain('- [03:42](https://www.youtube.com/watch?v=kYB8IZa5AuE&t=222s) 基向量落到哪 · [[第3讲 笔记]]')
    expect(doc).toContain('## 00:00 00:00 起\n[00:00](https://www.youtube.com/watch?v=kYB8IZa5AuE&t=0s) Hello.\n你好。')
    expect(doc).toContain('## 05:00 05:00 起\n[05:20]')
    expect(readTranslations(doc).get('05:20 Later.')).toBe('后来。')
    expect(chaptersFor(cues, [{ start: 0, title: '开场' }])).toEqual([{ start: 0, title: '开场' }])
  })
  it('图片链接按笔记所在文件夹算', () => {
    expect(relLink('第3讲.md', '附件/视频/youtube-x/03-42.jpg')).toBe('附件/视频/youtube-x/03-42.jpg')
    expect(relLink('课程/线性代数/第3讲.md', '附件/视频/youtube-x/03-42.jpg')).toBe('../../附件/视频/youtube-x/03-42.jpg')
    expect(relLink('附件/a.md', '附件/视频/a b.jpg')).toBe('视频/a%20b.jpg')
  })
  it('AI 摘要的回答：每行一个时间一句话', () => {
    expect(parseSummary('- 00:52 矩阵是变换\n[03:00] 线性\n乱写一行\n1:02:03 — 结尾')).toEqual([
      { t: 52, text: '矩阵是变换' },
      { t: 180, text: '线性' },
      { t: 3723, text: '结尾' },
    ])
  })
  it('「未命名」「未命名 3」算没起过名字；别的不算（CN-80）', () => {
    expect(['未命名', '未命名 3', ' 未命名 12 '].map(isUntitled)).toEqual([true, true, true])
    expect(['未命名的想法', '第3讲 笔记', '未命名3'].map(isUntitled)).toEqual([false, false, false])
  })
})

describe('白板的「时刻」列', () => {
  const key = 'youtube:kYB8IZa5AuE'
  const card = '![T](附件/视频/youtube-kYB8IZa5AuE/cover.jpg)\n[T](https://www.youtube.com/watch?v=kYB8IZa5AuE)\n3B1B · 10:58'
  const m1 = '<!-- moment video=youtube:kYB8IZa5AuE t=10 -->\n[▶ 00:10 · T](https://www.youtube.com/watch?v=kYB8IZa5AuE&t=10s)'
  const m2 = '<!-- moment video=youtube:kYB8IZa5AuE t=20 -->\n[▶ 00:20 · T](https://www.youtube.com/watch?v=kYB8IZa5AuE&t=20s)'
  it('没有视频卡：先放一张，右边建「时刻」列，时刻进列；再记一个排在最上面', () => {
    const start = '---\ntype: board\n---\n# 线性代数\n\n<!-- card id=a1 x=60 y=60 w=280 -->\n别的卡片\n'
    const one = addMomentToBoard(start, key, m1, card)
    const two = addMomentToBoard(one.text, key, m2, card)
    const doc = parseBoard(two.text)
    const video = doc.blocks.find((b) => content(b).startsWith('![T]'))!
    expect(attr(video, 'x')).toBe('380')
    const col = doc.blocks.find((b) => b.kind === 'column')!
    expect(attr(col, 'title')).toBe('时刻')
    expect(attr(col, 'moments')).toBe(key)
    const inCol = doc.blocks.filter((b) => attr(b, 'in') === attr(col, 'id')).map((b) => content(b))
    expect(inCol).toEqual([m2, m1])
    expect(boardMomentStats(two.text, key)).toEqual({ moments: 2, asked: 0 })
    // 别的卡片原样
    expect(two.text.startsWith('---\ntype: board\n---\n# 线性代数\n\n<!-- card id=a1 x=60 y=60 w=280 -->\n别的卡片\n\n')).toBe(true)
  })
  it('2026-11-21 起的白板（就是这篇文档）：时刻紧跟在视频卡后面，挂在视频卡下面；没有视频卡就在文末先放一张', () => {
    const vcard = `<!-- video video=${key} -->\n${card}`
    const start = `---\ntype: board\n---\n# 线性代数\n\n## 看的\n\n${vcard}\n\n## 别的\n\n一段\n`
    const one = addMomentToDocBoard(start, key, m1, vcard)
    const two = addMomentToDocBoard(one, key, m2, vcard)
    expect(two).toBe(`---\ntype: board\n---\n# 线性代数\n\n## 看的\n\n${vcard}\n\n${m1}\n\n${m2}\n\n## 别的\n\n一段\n`)
    const unit = splitDoc(two).columns[0]!.cards[0]!
    expect(unit.kind).toBe('video')
    expect(unit.moments).toHaveLength(2)
    // 主进程给白板的视频卡不带注释：放进来时补上，第二个时刻照样挂在它下面
    const fresh = addMomentToDocBoard('---\ntype: board\n---\n# 空的\n', key, m1, card)
    expect(fresh).toBe(`---\ntype: board\n---\n# 空的\n\n${vcard}\n\n${m1}\n`)
    expect(addMomentToDocBoard(fresh, key, m2, card)).toBe(`---\ntype: board\n---\n# 空的\n\n${vcard}\n\n${m1}\n\n${m2}\n`)
  })
  it('白板上已经有这个视频的卡：列建在它右边', () => {
    const start = `---\ntype: board\n---\n<!-- card id=v1 x=100 y=200 w=262 -->\n${card}\n`
    const r = addMomentToBoard(start, key, m1, card)
    const col = parseBoard(r.text).blocks.find((b) => b.kind === 'column')!
    expect([attr(col, 'x'), attr(col, 'y')]).toEqual(['386', '200'])
    expect(parseBoard(r.text).blocks.filter((b) => content(b).startsWith('![T]'))).toHaveLength(1)
  })
})

describe('字幕生成好以后补时刻块（CN-74）', () => {
  it('没带字幕的时刻块补上前后的原文和译文；问答块、已经有字幕的、别的视频的不动；文字别处一个字不改', () => {
    const cues = [0, 3, 6, 9, 12].map((s, i) => ({ start: s, end: s + 2.5, text: `第 ${i} 句`, tr: `line ${i}` }))
    const doc = [
      '# 赛百味',
      '',
      '<!-- moment video=youtube:abcdefghijk t=6 -->',
      '![00:06](附件/视频/youtube-abcdefghijk/00-06.jpg)',
      '[▶ 00:06 · 赛百味](https://www.youtube.com/watch?v=abcdefghijk&t=6s)',
      '',
      '<!-- moment video=youtube:abcdefghijk t=9 -->',
      '[▶ 00:09 · 赛百味](https://www.youtube.com/watch?v=abcdefghijk&t=9s)',
      '> 00:09 已经有了',
      '',
      '<!-- moment video=youtube:zzzzzzzzzzz t=6 -->',
      '[▶ 00:06 · 别的](https://www.youtube.com/watch?v=zzzzzzzzzzz&t=6s)',
      '',
      '<!-- moment-ask video=youtube:abcdefghijk t=3 -->',
      '[▶ 00:03 · 赛百味](https://www.youtube.com/watch?v=abcdefghijk&t=3s)',
      '',
    ].join('\n')
    const r = fillMoments(doc, 'youtube:abcdefghijk', cues)
    expect(r.filled).toBe(1)
    expect(r.text).toBe(
      doc.replace(
        '(https://www.youtube.com/watch?v=abcdefghijk&t=6s)\n',
        '(https://www.youtube.com/watch?v=abcdefghijk&t=6s)\n> 00:00 第 0 句 / line 0\n> 00:03 第 1 句 / line 1\n> **00:06 第 2 句 / line 2**\n> 00:09 第 3 句 / line 3\n> 00:12 第 4 句 / line 4\n',
      ),
    )
    expect(parseMoment(r.text.split('\n').slice(2, 11).join('\n'))!.lines.find((l) => l.current)).toEqual({ time: '00:06', text: '第 2 句', tr: 'line 2', current: true })
    expect(fillMoments(r.text, 'youtube:abcdefghijk', cues).filled).toBe(0)
  })
})


describe('问答块「接着问」带上那一问的回答', () => {
  const doc = '# 笔记\n\n<!-- moment-ask video=youtube:abc t=6 -->\n![00:06 框住的地方](附件/视频/youtube-abc/00-06-问.jpg)\n[▶ 00:06 · 线性变换](https://www.youtube.com/watch?v=abc&t=6s)\n> **我的疑惑**：两个箭头？\n\n> [!ai] AI 讲解 · Claude Code · 看了 00:06 这一帧\n> 框里是 i 帽和 j 帽。\n>\n> - 要点一\n\n后面的字。\n'
  it('块后面紧跟的 [!ai] 提示块：去掉头一行和「> 」', () => {
    expect(askAnswerAfter(doc, doc.indexOf('<!-- moment-ask'))).toBe('框里是 i 帽和 j 帽。\n\n- 要点一')
  })
  it('后面不是 AI 提示块：空串', () => {
    const d = doc.replace('> [!ai]', '> [!note]')
    expect(askAnswerAfter(d, d.indexOf('<!-- moment-ask'))).toBe('')
  })
})

describe('问框（task-sta8n）：接着问写进同一块讲解、边答边认出回答', () => {
  const doc = '# 笔记\n\n<!-- moment-ask video=youtube:abc t=6.2 -->\n![00:06 框住的地方](附件/视频/youtube-abc/00-06-问.jpg)\n[▶ 00:06 · 线性变换](https://www.youtube.com/watch?v=abc&t=6s)\n> **我的疑惑**：两个箭头？\n\n> [!ai] AI 讲解 · Claude Code · 看了 00:06 这一帧\n> 框里是 i 帽和 j 帽。\n>\n> - 要点一\n\n后面的字。\n'
  it('接着问：接在那块讲解的最后一行后面，同一个提示块；找不到那块给 -1', () => {
    const at = askCalloutEnd(doc, 'youtube:abc', 6.2)
    expect(doc.slice(0, at).endsWith('> - 要点一')).toBe(true)
    const next = doc.slice(0, at) + '\n' + followMd('那网格线呢？', '还平行。\n\n因为是线性的。', ['点一']) + doc.slice(at)
    expect(next).toContain('> - 要点一\n>\n> **接着问**：那网格线呢？\n> 还平行。\n>\n> 因为是线性的。\n>\n> - 点一\n\n后面的字。')
    // 接着问也算那一问的回答：文档里「接着问」时一起交给 AI
    expect(askAnswerAfter(next, next.indexOf('<!-- moment-ask'))).toContain('**接着问**：那网格线呢？')
    // 接两次：第二次接在第一次后面
    const at2 = askCalloutEnd(next, 'youtube:abc', 6.2)
    expect(next.slice(0, at2).endsWith('> - 点一')).toBe(true)
    expect(askCalloutEnd(doc, 'youtube:abc', 9)).toBe(-1)
    expect(askCalloutEnd(doc.replace('> [!ai]', '> [!note]'), 'youtube:abc', 6.2)).toBe(-1)
  })
  it('边答边来的 JSON：只认 answer 那一截，转义照 JSON 认，半截的转义不出来', () => {
    expect(partialAnswer('{"doubt":"两个箭头')).toBe('')
    expect(partialAnswer('{"doubt":"x","answer":"框里是')).toBe('框里是')
    expect(partialAnswer('{"doubt":"x","answer":"第一句\\n第二句 \\"引号\\"')).toBe('第一句\n第二句 "引号"')
    expect(partialAnswer('{"answer":"a\\')).toBe('a')
    expect(partialAnswer('{"answer":"a\\u4e2')).toBe('a')
    expect(partialAnswer('{"answer":"a\\u4e2d文","points":["p"]}')).toBe('a中文')
    expect(partialAnswer('不是 JSON 的回答')).toBe('')
  })
})
