/**
 * 中文标点挨着 ** 也能加粗、挨着 ~~ 也出删除线（task-87ztb）：编辑器（Lezer，md-lang.ts）、回答和卡片（md-render）、表格格子（table-cell）都照 @cn/format 的同一份规则。
 * 样本和 @cn/format 的单测同一份（packages/format/test/emphasis-samples.ts）。
 */
import { syntaxTree } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CJK_BOLD, CJK_STRIKE, CM_KEEP, CM_KEEP_STRIKE } from '../../../packages/format/test/emphasis-samples'
import { mdLang } from '../src/renderer/md-lang'
import { Markdown } from '../src/renderer/md-render'
import { cellTokens } from '../src/renderer/table-cell'

/** 编辑器认出来的加粗、斜体：[节点名, 盖住的原文] */
function marks(md: string, lang = mdLang()) {
  const state = EditorState.create({ doc: md, extensions: [lang] })
  const out: [string, string][] = []
  syntaxTree(state).iterate({ enter: (n) => void ((n.name === 'StrongEmphasis' || n.name === 'Emphasis' || n.name === 'Strikethrough') && out.push([n.name, md.slice(n.from, n.to)])) })
  return out
}

const italic = (s: string) => s.replace(/\*\*/g, '*')

describe('编辑器（Lezer）', () => {
  it.each(CJK_BOLD)('加粗：%s', (md) => {
    const bold = md.slice(md.indexOf('**'), md.lastIndexOf('**') + 2)
    expect(marks(md)).toEqual([['StrongEmphasis', bold]])
  })
  it.each(CJK_BOLD.map(italic))('斜体：%s', (md) => {
    expect(marks(md)).toEqual([['Emphasis', md.slice(md.indexOf('*'), md.lastIndexOf('*') + 1)]])
  })
  it('修之前（Lezer 原样）用户那两句关不上：确认根因在开关规则', () => {
    const plain = markdown({ base: markdownLanguage })
    expect(marks('**离跑出第一组结果大概走了一半。**基础够了', plain)).toEqual([])
    expect(marks('**下一步：**读 14 ASCERTAIN', plain)).toEqual([])
    expect(marks('**下一步**：读 14 ASCERTAIN', plain)).toEqual([['StrongEmphasis', '**下一步**']])
  })
  it.each(CM_KEEP)('CommonMark 原来的结果不变：$md 加粗 $bold', ({ md, bold }) => {
    const plain = markdown({ base: markdownLanguage })
    expect(marks(md).some(([n]) => n === 'StrongEmphasis')).toBe(bold)
    expect(marks(md)).toEqual(marks(md, plain))
  })
  it.each(CJK_STRIKE)('删除线：%s', (md) => {
    expect(marks(md)).toEqual([['Strikethrough', md.slice(md.indexOf('~~'), md.lastIndexOf('~~') + 2)]])
  })
  it('修之前（Lezer 原样）删除线也关不上', () => {
    expect(marks('~~删掉。~~后面', markdown({ base: markdownLanguage }))).toEqual([])
  })
  it.each(CM_KEEP_STRIKE)('删除线照 GFM 原来的结果：$md 删除线 $strike', ({ md, strike }) => {
    const plain = markdown({ base: markdownLanguage })
    expect(marks(md).some(([n]) => n === 'Strikethrough')).toBe(strike)
    expect(marks(md)).toEqual(marks(md, plain))
  })
  it('同一段里几处、和链接代码混排', () => {
    const md = '**下一步：**读 [论文](https://x.y)，**再说：**`code` 和 *斜体。*后面'
    expect(marks(md)).toEqual([
      ['StrongEmphasis', '**下一步：**'],
      ['StrongEmphasis', '**再说：**'],
      ['Emphasis', '*斜体。*'],
    ])
  })
})

describe('回答、卡片、导出 PDF（md-render）', () => {
  it.each(CJK_BOLD)('加粗、不露 **：%s', (md) => {
    const html = renderToStaticMarkup(<Markdown text={md} />)
    expect(html).toContain(`<b>${md.slice(md.indexOf('**') + 2, md.lastIndexOf('**')).replace(/"/g, '&quot;')}</b>`)
    expect(html).not.toContain('*')
  })
  it.each(CJK_BOLD.map(italic))('斜体：%s', (md) => {
    const html = renderToStaticMarkup(<Markdown text={md} />)
    expect(html).toContain(`<i>${md.slice(md.indexOf('*') + 1, md.lastIndexOf('*'))}</i>`)
  })
  it.each(CM_KEEP.filter((x) => x.md.includes('**')))('和编辑器同一个结果：$md 加粗 $bold', ({ md, bold }) => {
    expect(renderToStaticMarkup(<Markdown text={md} />).includes('<b>')).toBe(bold)
  })
})

describe('回答里的删除线（md-render）', () => {
  it.each(CJK_STRIKE)('删除线、不露 ~~：%s', (md) => {
    const html = renderToStaticMarkup(<Markdown text={md} />)
    expect(html).toContain(`<s>${md.slice(md.indexOf('~~') + 2, md.lastIndexOf('~~')).replace(/"/g, '&quot;')}</s>`)
    expect(html).not.toContain('~')
  })
  it.each(CM_KEEP_STRIKE)('和编辑器同一个结果：$md 删除线 $strike', ({ md, strike }) => {
    expect(renderToStaticMarkup(<Markdown text={md} />).includes('<s>')).toBe(strike)
  })
})

describe('表格格子（table-cell）', () => {
  it.each(CJK_BOLD)('加粗：%s', (md) => {
    expect(cellTokens(md).map((t) => [t.kind, md.slice(t.from, t.to)])).toEqual([['bold', md.slice(md.indexOf('**'), md.lastIndexOf('**') + 2)]])
  })
  it.each(CJK_STRIKE)('删除线：%s', (md) => {
    expect(cellTokens(md).map((t) => [t.kind, md.slice(t.from, t.to)])).toEqual([['strike', md.slice(md.indexOf('~~'), md.lastIndexOf('~~') + 2)]])
  })
  it('认不上的不算：** foo ** 照原样', () => {
    expect(cellTokens('** foo **')).toEqual([])
    expect(cellTokens('a**"foo"**')).toEqual([])
    expect(cellTokens('a~~"foo"~~')).toEqual([])
  })
})
