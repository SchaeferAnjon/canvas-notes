// 剪藏去处：配对写什么、这个网址算哪几篇配的（2026-11-27 晚用户定：视频网站一个视频一篇，别的网站整个网站一篇）
import { describe, expect, it } from 'vitest'
import { setPairNow } from '../src/renderer/read-along/store'
import { pairedNotes, pairKey } from '../src/renderer/web-notes/target'

describe('剪藏配对', () => {
  it('视频网站按每个视频，别的网站按网站根', () => {
    expect(pairKey('https://www.youtube.com/watch?v=abcdefghijk&t=42s')).toBe('https://www.youtube.com/watch?v=abcdefghijk')
    expect(pairKey('https://youtu.be/abcdefghijk')).toBe('https://www.youtube.com/watch?v=abcdefghijk')
    expect(pairKey('https://www.bilibili.com/video/BV1xx411c7mD?p=2')).toBe('https://www.bilibili.com/video/BV1xx411c7mD?p=2')
    expect(pairKey('https://zh.d2l.ai/chapter_preliminaries/pandas.html')).toBe('https://zh.d2l.ai/')
  })

  it('同一个频道的两个视频各进各的一篇；以前整个视频网站配的那篇不算', () => {
    setPairNow('课程/线代 第 1 集.md', 'https://www.youtube.com/watch?v=aaaaaaaaaaa')
    setPairNow('课程/线代 第 2 集.md', 'https://www.youtube.com/watch?v=bbbbbbbbbbb')
    setPairNow('收件箱/以前的 YouTube.md', 'https://www.youtube.com/')
    setPairNow('阅读/d2l.md', 'https://zh.d2l.ai/')
    expect(pairedNotes('https://youtube.com/watch?v=aaaaaaaaaaa&t=10s')).toEqual(['课程/线代 第 1 集.md'])
    expect(pairedNotes('https://youtu.be/bbbbbbbbbbb')).toEqual(['课程/线代 第 2 集.md'])
    expect(pairedNotes('https://www.youtube.com/watch?v=ccccccccccc')).toEqual([])
    expect(pairedNotes('https://zh.d2l.ai/chapter_x.html')).toEqual(['阅读/d2l.md'])
  })
})
