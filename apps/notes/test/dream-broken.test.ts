// 梦游找失效链接（梦游预览和失效链接一轮，用户截图里「!Geography of Iceland」指着库里没有的笔记，梦游没报）：
// 每种双链写法都认，库里有的（大小写、NFD 写法的中文韩文名字、文件名、路径后几截、别名）不报
import { describe, expect, it } from 'vitest'
import { brokenInVault, brokenItem, brokenLinks, linkKeys } from '../src/main/dream-broken'

const FILES = ['课程/冰岛.md', '剪藏/旅行/极光预报.md', '附件/封面.png', '课程/한국어 노트.md', '资料/论文.pdf']
const keys = linkKeys(FILES)
const names = (text: string) => brokenLinks('收件箱/起点.md', text, keys).map((b) => b.name)

describe('失效链接', () => {
  it('六种写法指着库里没有的都报：[[x]]、![[x]]、[[x|别名]]、[[x#段]]、[[x#^块]]、[[x^块]]', () => {
    const text = ['# 起点', '', '[[没有一]]', '![[Geography of Iceland]]', '看 [[没有三|别名]] 和 [[没有四#某一段]]', '[[没有五#^b7]] [[没有六^b8]]', ''].join('\n')
    const got = brokenLinks('收件箱/起点.md', text, keys)
    expect(got.map((b) => b.name)).toEqual(['没有一', 'Geography of Iceland', '没有三', '没有四', '没有五', '没有六'])
    expect(got.map((b) => b.line)).toEqual([3, 4, 5, 5, 6, 6])
    expect(got[1]!.text).toBe('![[Geography of Iceland]]')
  })

  it('同样六种写法指着库里有的都不报', () => {
    expect(names(['[[冰岛]]', '![[冰岛]]', '[[冰岛|那篇]]', '[[冰岛#第一段]]', '[[冰岛#^b7]]', '[[冰岛^b7]]'].join('\n'))).toEqual([])
  })

  it('大小写不同、写了 .md、写了路径或路径后几截、附件和 PDF 都算找到', () => {
    expect(names(['[[极光预报.md]]', '[[剪藏/旅行/极光预报]]', '[[旅行/极光预报]]', '![[封面.png]]', '![[附件/封面.png]]', '[[论文.pdf#page=3]]', '[[冰岛]]'.toUpperCase()].join('\n'))).toEqual([])
  })

  it('中文、韩文名字：文件名是 NFD（Mac 上拆开的写法）、链接是 NFC，也算找到；反过来也一样', () => {
    const nfd = linkKeys(['课程/한국어 노트.md'.normalize('NFD'), '课程/café.md'.normalize('NFD')])
    expect(brokenLinks('a.md', '[[한국어 노트]] [[café]]'.normalize('NFC'), nfd)).toEqual([])
    expect(brokenLinks('a.md', '[[한국어 노트]] [[café]]'.normalize('NFD'), linkKeys(['한국어 노트.md', 'café.md']))).toEqual([])
    // 库里没有的韩文名字照样报，名字写成 NFC
    const got = brokenLinks('a.md', '[[없는 노트]]'.normalize('NFD'), nfd)
    expect(got.map((b) => b.name)).toEqual(['없는 노트'.normalize('NFC')])
  })

  it('[字](路径.md) 指着没有的也报；代码块、行内代码里的不算', () => {
    const text = ['[那篇](../课程/没有.md)', '[有的](../课程/冰岛.md)', '```', '[[代码块里]]', '```', '写法是 `[[行内代码]]`，真链接 [[真的没有]]'].join('\n')
    expect(names(text)).toEqual(['课程/没有', '真的没有'])
  })

  it('别名指着的算找到', () => {
    const texts = new Map([['课程/冰岛.md', '---\naliases: [Iceland]\n---\n# 冰岛\n'], ['收件箱/起点.md', '[[Iceland]] [[Geography of Iceland]]\n']])
    const got = brokenInVault(texts, [...texts.keys()])
    expect(got).toEqual([{ path: '收件箱/起点.md', links: [{ line: 1, text: '[[Geography of Iceland]]', name: 'Geography of Iceland' }] }])
  })

  it('报告里一篇一条：只是提醒、没有提交，写清楚哪几处', () => {
    const it = brokenItem('收件箱/起点.md', [
      { line: 3, text: '[[A]]', name: 'A' },
      { line: 4, text: '![[B]]', name: 'B' },
      { line: 5, text: '[[C]]', name: 'C' },
    ])
    expect(it.commit).toBeNull()
    expect(it.files).toEqual(['收件箱/起点.md'])
    expect(it.title).toBe('起点')
    expect(it.sub).toBe('「A」「B」 · 3')
    expect(it.broken).toHaveLength(3)
  })
})
