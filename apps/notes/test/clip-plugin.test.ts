// 剪藏插件（task-m73jf）不碰界面的那几样：设置读坏了用默认、小窗停在哪种剪法、新建那篇叫什么写什么属性（主进程写、设置页预览同一份）、
// AI 挑回来的标签和摘要怎么收拾、小窗「这个网站」从配对那篇里认回来的几条
import { describe, expect, it } from 'vitest'
import { cleanSummary, clipName, clipPageText, DEFAULT_CLIP, DEFAULT_PROPS, normalizeClip, pickTags, siteRoot, startMode } from '../src/shared/plugins/clip'
import { mdUrl } from '../src/shared/layout'
import { siteItems } from '../src/renderer/plugins/clip/history'

describe('剪藏设置', () => {
  it('读坏了、旧的、没有的一项项用默认；按网站只认网站根和认得的剪法', () => {
    expect(normalizeClip(undefined)).toEqual(DEFAULT_CLIP)
    expect(normalizeClip({ click: 'x', shot: 'full', props: { author: true }, sites: { 'https://a.example/': 'link', 'https://b.example/x': 'link', 'https://c.example': 'nope' }, inbox: '../外面' })).toMatchObject({
      click: 'popup',
      shot: 'full',
      props: { ...DEFAULT_PROPS, author: true },
      sites: { 'https://a.example': 'link' },
      inbox: '',
    })
    // 上次用的不会是字幕全文（文章页没有这一种）
    expect(normalizeClip({ lastMode: 'subs' }).lastMode).toBe('text')
  })

  it('小窗停在哪种：按网站定了的 → 设置里固定的 → 上次用的；视频页只在链接、字幕全文、截图里挑；没选着字时选中的内容落回正文', () => {
    const s = normalizeClip({ lastMode: 'shot', lastVideoMode: 'subs', sites: { 'https://deeplearn.example': 'link' } })
    expect(startMode(s, 'https://deeplearn.example/backprop', false, false)).toBe('link')
    expect(startMode(s, 'https://docs.example/a', false, false)).toBe('shot')
    expect(startMode({ ...s, defMode: 'sel' }, 'https://docs.example/a', false, false)).toBe('text')
    expect(startMode({ ...s, defMode: 'sel' }, 'https://docs.example/a', false, true)).toBe('sel')
    expect(startMode(s, 'https://www.youtube.com/watch?v=abcdefghijk', true, false)).toBe('subs')
    expect(startMode({ ...s, defMode: 'text' }, 'https://www.youtube.com/watch?v=abcdefghijk', true, false)).toBe('subs')
    expect(siteRoot('https://deeplearn.example/a/b?x=1#y')).toBe('https://deeplearn.example')
    expect(siteRoot('file:///x')).toBe('')
  })
})

describe('新建那篇', () => {
  const page = { url: 'https://deeplearn.example/backprop', title: 'Backpropagation, one step at a time', byline: 'J. Rivera', published: '2026-03-03', markdown: '# Backpropagation, one step at a time\n\n正文。' }
  const now = new Date(2026, 11, 11, 14, 32)

  it('名字：网页标题 / 标题 · 日期 / 日期 标题', () => {
    expect(clipName('title', page.title, now)).toBe(page.title)
    expect(clipName('title-date', page.title, now)).toBe(`${page.title} · 2026-12-11`)
    expect(clipName('date-title', page.title, now)).toBe(`2026-12-11 ${page.title}`)
  })

  it('属性照勾的写：默认剪藏时间、来源（和画布订阅、分享扩展一字不差）；勾了作者、发布日期也写；摘要写在标题下面一句；都不勾就没有属性那一段', () => {
    expect(clipPageText(page, { props: DEFAULT_PROPS, stamp: '2026-12-11 14:32' }, mdUrl)).toBe(
      '---\ncreated: 2026-12-11 14:32\nsource: https://deeplearn.example/backprop\n---\n# Backpropagation, one step at a time\n\n—— [Backpropagation, one step at a time](https://deeplearn.example/backprop) · J. Rivera\n\n正文。\n',
    )
    expect(clipPageText(page, { props: { ...DEFAULT_PROPS, author: true, published: true }, stamp: '2026-12-11 14:32' }, mdUrl)).toBe(
      '---\ncreated: 2026-12-11 14:32\nsource: https://deeplearn.example/backprop\nauthor: J. Rivera\npublished: 2026-03-03\n---\n# Backpropagation, one step at a time\n\n—— [Backpropagation, one step at a time](https://deeplearn.example/backprop) · J. Rivera\n\n正文。\n',
    )
    const all = clipPageText(page, { props: { ...DEFAULT_PROPS, author: true, published: true, tags: true, summary: true }, stamp: 's', summary: '讲反向传播。', tags: ['深度学习', 'a: b'] }, mdUrl)
    expect(all).toContain('tags:\n  - 深度学习\n  - "a: b"\nsummary: 讲反向传播。\n---\n# Backpropagation, one step at a time\n\n> 讲反向传播。\n\n—— ')
    const none = clipPageText(page, { props: { source: false, author: false, published: false, clipped: false, tags: false, summary: false }, stamp: 's' }, mdUrl)
    expect(none.startsWith('# Backpropagation')).toBe(true)
  })

  it('AI 挑回来的标签只留库里有的、最多三个；摘要一行、去掉前缀和引号', () => {
    expect(pickTags('- 深度学习\n数学、新造的\n#读书', ['深度学习', '数学', '读书', '旅行'])).toEqual(['深度学习', '数学', '读书'])
    expect(cleanSummary('摘要：「这一页讲\n反向传播。」')).toBe('这一页讲 反向传播。')
  })
})

describe('小窗「这个网站」', () => {
  const note = '学习/反向传播.md'
  const text = [
    '# 反向传播',
    '',
    '[[Backpropagation, one step at a time]]',
    '',
    '> Each node stores the derivative.',
    '—— [Backpropagation · deeplearn.example](https://deeplearn.example/backprop#:~:text=Each%20node)',
    '',
    '![](附件/截图%201.png)',
    '',
    '—— [Backpropagation · deeplearn.example](https://deeplearn.example/backprop)',
    '',
    '[Backpropagation](https://deeplearn.example/backprop)',
    '[别的网站](https://other.example/x)',
    '> Other site.',
    '—— [x · other.example](https://other.example/x)',
  ].join('\n')

  it('认出整页剪藏那篇（读它的 source、created）、剪的一段、截图、保存的链接；别的网站的不算；按在那篇里的先后', async () => {
    const meta = async (p: string) => (p === '学习/Backpropagation, one step at a time.md' ? { source: 'https://deeplearn.example/backprop', created: '2026-12-11 14:32' } : null)
    const items = await siteItems(note, text, 'https://deeplearn.example/other', [note, '学习/Backpropagation, one step at a time.md'], meta)
    expect(items.map((x) => x.kind)).toEqual(['page', 'clip', 'shot', 'link'])
    expect(items[0]).toMatchObject({ title: 'Backpropagation, one step at a time', path: '学习/Backpropagation, one step at a time.md', source: 'https://deeplearn.example/backprop', at: new Date(2026, 11, 11, 14, 32).getTime() })
    expect(items[1]!.title).toBe('“Each node stores the derivative.”')
    expect(items[2]!.title).toContain('Backpropagation · deeplearn.example')
    expect(items[3]).toMatchObject({ title: 'Backpropagation', md: '[Backpropagation](https://deeplearn.example/backprop)' })
  })
})
