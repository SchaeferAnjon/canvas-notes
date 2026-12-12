// task-r79us：笔记链接带括号、从库根写的路径也能点开。软件里认 [字](目标) 的几处以前各用一条正则，在第一个「)」断开；
// 现在都走 @cn/format 的 note-link.ts。这里把每一处各认一遍用户库里那两条（文件名、文件夹层级照用户库编的）。
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { brokenLinks, linkKeys } from '../src/main/dream-broken'
import { LinkIndex, parseLinks } from '../src/main/related'
import { hitSnippet, mdPlain } from '../src/main/search/chunks'
import { linkAt } from '../src/renderer/link-at'
import { mdLinkAt } from '../src/renderer/md-link'
import { Markdown } from '../src/renderer/md-render'
import { cellTokens } from '../src/renderer/table-cell'

const P1 = '剪藏/视频/P1 机器学习的应用【2024公认最好的 吴恩达机器学习 教程 Machine Learning Specialization(超爽中英!)】.md'
const P43 = '剪藏/视频/(强推 双字)最新吴恩达机器学习Deeplearning.ai课程 P43 第二课 第一周1.1 欢迎.md'
const SVM = '项目/study project 2/【SVM支持向量机】吴恩达大佬带你啃透机器学习支持向量机 P1 81优化目标.md'
const P1_HREF = '剪藏/视频/P1%20机器学习的应用【2024公认最好的%20吴恩达机器学习%20教程%20Machine%20Learning%20Specialization(超爽中英!)】.md'
const P43_HREF = '剪藏/视频/(强推%20双字)最新吴恩达机器学习Deeplearning.ai课程%20P43%20第二课%20第一周1.1%20欢迎.md'
const LINE = `你库里剪过的新版有 [P1 机器学习的应用](${P1_HREF}) 和 [第二课 1.1 欢迎](${P43_HREF})，先看着。`

describe('每一处认 [字](目标) 都到成对的「)」为止', () => {
  it('文档里 ⌘点、右键菜单、表格格子（link-at.ts）', () => {
    expect(linkAt(LINE, LINE.indexOf('P1 机器'))).toEqual({ kind: 'url', url: P1_HREF, text: 'P1 机器学习的应用' })
    expect(linkAt(LINE, LINE.indexOf('第二课 1.1'))).toEqual({ kind: 'url', url: P43_HREF, text: '第二课 1.1 欢迎' })
    // 点在链接目标的后半截（以前断开以后那截是光秃秃的字）
    expect(linkAt(LINE, LINE.indexOf('】.md)'))).toMatchObject({ url: P1_HREF })
  })
  it('链接卡（md-link.ts）：网址那一截的位置照整条算，改链接只换它', () => {
    const l = mdLinkAt({ lineAt: () => ({ from: 0, text: LINE }) }, LINE.indexOf('P1 机器'))!
    expect(l.url).toBe(P1_HREF)
    expect(LINE.slice(l.urlFrom, l.urlTo)).toBe(P1_HREF)
    expect(LINE.slice(l.to, l.to + 3)).toBe(' 和 ')
  })
  it('表格格子里画链接（table-cell.ts）', () => {
    const toks = cellTokens(`见 [P1](${P1_HREF}) 后面`)
    expect(toks).toHaveLength(1)
    expect(toks[0]).toMatchObject({ kind: 'link' })
    expect(`见 [P1](${P1_HREF}) 后面`.slice(toks[0]!.to)).toBe(' 后面')
  })
  it('AI 回答、白板卡里画的 md（md-render.tsx）：整条画成一个链接，后面不漏半截路径', () => {
    const html = renderToStaticMarkup(<Markdown text={LINE} />)
    expect(html).toContain(`<a class="cite" data-href="${P1_HREF}">P1 机器学习的应用</a>`)
    expect(html).toContain(`<a class="cite" data-href="${P43_HREF}">第二课 1.1 欢迎</a>`)
    expect(html).not.toContain('】.md)')
    expect(html).toContain('，先看着。')
  })
  it('右栏「相关」的反向链接（related.ts）：从库根写的路径也算指着那篇；梦游找失效链接不报它', () => {
    const text = `# SVM\n\n${LINE}\n`
    const refs = parseLinks(SVM, text)
    expect(refs.map((r) => r.label)).toEqual(['P1 机器学习的应用', '第二课 1.1 欢迎'])
    const ix = new LinkIndex()
    ix.sync(new Map([[SVM, text], [P1, '# P1\n'], [P43, '# P43\n']]))
    expect(ix.refsTo(P1).map((r) => r.from)).toEqual([SVM])
    expect(ix.refsTo(P43).map((r) => r.from)).toEqual([SVM])
    expect(brokenLinks(SVM, text, linkKeys([SVM, P1, P43]))).toEqual([])
    // 真没有的照样报
    expect(brokenLinks(SVM, '[没有](剪藏/视频/没有这篇.md)', linkKeys([SVM, P1, P43])).map((b) => b.text)).toEqual(['[没有](剪藏/视频/没有这篇.md)'])
  })
  it('搜索结果那一小段（search/chunks.ts）：只露链接的字，不露 %20、「】.md)」；存的原文不变', () => {
    const md = `# SVM\n\n${LINE}\n\n![截图](附件/图(1).png)\n`
    const snip = hitSnippet(md, ['先看着'])
    expect(snip).toContain('P1 机器学习的应用 和 第二课 1.1 欢迎，先看着。')
    expect(snip).not.toMatch(/%20|\.md\)|附件/)
    expect(mdPlain(md)).toContain('截图')
  })
})
