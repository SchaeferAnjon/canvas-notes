import { describe, expect, it } from 'vitest'
import { dupSay, findLine, firstBodyLine, headingAbove, plainLine, sameSentences, sentencesOf, targetLine } from '../src/shared/dream-line'
import { SAY_MAX, shortSay } from '../src/shared/dream-say'

describe('报告里的一句原话（shared/dream-line）', () => {
  it('一行变成看得见的字：任务框、列表、引用、链接记号、块编号都去掉', () => {
    expect(plainLine('- [ ] 用站点数据跑基线：按[[城市热岛综述 笔记#§3.2 留一站点验证|留一站点验证]]划分。 ^abc123')).toBe('用站点数据跑基线：按留一站点验证划分。')
    expect(plainLine('> **重点** 见 [文档](https://x.y)')).toBe('重点 见 文档')
  })
  it('找哪一行有这句（不管标点空白和链接记号），near 先认近的；标题行不算', () => {
    const lines = ['# 小论文计划', '', '- [ ] 用站点数据跑基线。', '- 先读完综述再定。', '', '先读完综述再定。']
    expect(findLine(lines, '先读完综述再定')).toBe(3)
    expect(findLine(lines, '先读完综述再定', 5)).toBe(5)
    expect(findLine(lines, '小论文计划')).toBe(-1)
    expect(findLine(lines, '短')).toBe(-1)
  })
  it('所在那一节：开头的一级标题是题目不算', () => {
    const lines = ['# 综述', '', '## §3.2 留一站点验证', '', '每次留出一个站。']
    expect(headingAbove(lines, 4)).toBe('§3.2 留一站点验证')
    expect(headingAbove(['# 计划', '', '- [ ] a'], 2)).toBe('')
    expect(firstBodyLine(['---', 'a: 1', '---', '# 题', '', '正文'], 3)).toBe(5)
  })
  it('链到的那一句：引的那句所在一行；引的是标题时取那一节正文第一行；找不到取正文第一行', () => {
    const b = '# 城市热岛综述 笔记\n\n## §3.2 留一站点验证\n\n每次留出一个气象站做测试。\n\n## §4 地表温度和气温\n\n卫星看到的是地表温度。\n'
    expect(targetLine('a.md', b, '卫星看到的是地表温度')).toEqual({ path: 'a.md', line: 9, quote: '卫星看到的是地表温度。', heading: '§4 地表温度和气温' })
    expect(targetLine('a.md', b, '§3.2 留一站点验证', '§3.2 留一站点验证')).toEqual({ path: 'a.md', line: 5, quote: '每次留出一个气象站做测试。', heading: '§3.2 留一站点验证' })
    expect(targetLine('a.md', b, '没有这句话的话')).toMatchObject({ line: 5 })
    expect(targetLine('a.md', '# 空\n', 'x')).toBeNull()
  })
  it('重复的两篇逐句比：一样的、各自多的；只有链接的行不算句子', () => {
    const a = '# 巴塞罗那三日\n\n第一天去圣家堂。\n第二天走哥特区。\n'
    const b = '---\nsource: x\n---\n# 攻略\n\n第一天去圣家堂。\n第二天走哥特区。\n第三天去奎尔公园。\n\n另见 [[圣家堂订票]]、[[马德里美术馆]]。\n'
    expect(sentencesOf(b)).toEqual(['第一天去圣家堂。', '第二天走哥特区。', '第三天去奎尔公园。'])
    const d = sameSentences(a, b)
    expect(d).toEqual({ same: ['第一天去圣家堂。', '第二天走哥特区。'], onlyA: [], onlyB: ['第三天去奎尔公园。'] })
    expect(dupSay(d)).toBe('2 句相同 · 1 句不同')
    expect(dupSay(sameSentences(a, a))).toBe('2 句相同')
  })
})

describe('AI 的一句（shared/dream-say）', () => {
  it('去掉整句的引号和句号；20 字以内原样', () => {
    expect(shortSay('「就是这篇」')).toEqual({ say: '就是这篇', cut: false })
    expect(shortSay('「留一站点验证」专讲它。')).toEqual({ say: '「留一站点验证」专讲它', cut: false })
    expect(shortSay('')).toBeNull()
    expect(shortSay(3)).toBeNull()
  })
  it('超过 20 个字截掉，记成截短了', () => {
    const s = shortSay('这两篇都在讲城市热岛里地表温度和气温的区别以及该用哪套数据')!
    expect([...s.say].length).toBeLessThanOrEqual(SAY_MAX)
    expect(s.cut).toBe(true)
    expect(s.say.startsWith('这两篇都在讲城市热岛')).toBe(true)
  })
})
