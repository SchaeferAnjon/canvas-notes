import { describe, expect, it } from 'vitest'
import { linkAt } from '../src/renderer/ctx/editor-menu'

describe('右键点着的链接', () => {
  const line = '看 [[另一篇|别名]] 和 [官网](https://example.com/x "t") 还有 ![图](附件/a.png) <https://a.cn/b> 以及 https://b.cn/c。'
  const at = (s: string) => line.indexOf(s) + 1
  it('双链：取名字，不带别名；inner 是 [[ ]] 里的整截', () => expect(linkAt(line, at('另一篇'))).toEqual({ kind: 'wiki', target: '另一篇', inner: '另一篇|别名' }))
  it('带标题带别名的双链（表格格子里「\\|」显示成「|」以后）：⌘点滚到那一节要的整截', () =>
    expect(linkAt('论文引言（[[综述#第 7 页|综述第 7 页]]）', 8)).toEqual({ kind: 'wiki', target: '综述', inner: '综述#第 7 页|综述第 7 页' }))
  it('光秃秃的网址碰到中文逗号、括号停下（AI、表格里常连着写）', () => {
    const s = '视频（https://e.com/v?x=1），看完 https://e.com/a#b，再看'
    expect(linkAt(s, s.indexOf('e.com/v'))).toEqual({ kind: 'url', url: 'https://e.com/v?x=1', text: 'https://e.com/v?x=1' })
    expect(linkAt(s, s.indexOf('e.com/a'))).toEqual({ kind: 'url', url: 'https://e.com/a#b', text: 'https://e.com/a#b' })
  })
  it('[文字](网址)', () => expect(linkAt(line, at('官网'))).toEqual({ kind: 'url', url: 'https://example.com/x', text: '官网' }))
  it('图', () => expect(linkAt(line, at('图]'))).toEqual({ kind: 'image', url: '附件/a.png' }))
  it('<网址>', () => expect(linkAt(line, at('a.cn'))).toEqual({ kind: 'url', url: 'https://a.cn/b', text: 'https://a.cn/b' }))
  it('光秃秃的网址，句号不算', () => expect(linkAt(line, at('b.cn'))).toEqual({ kind: 'url', url: 'https://b.cn/c', text: 'https://b.cn/c' }))
  it('不在链接上', () => expect(linkAt(line, 0)).toBeNull())
})
