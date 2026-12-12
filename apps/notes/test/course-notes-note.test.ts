// 课程笔记一篇怎么读、怎么查、怎么写进库（task-29yit）：AI 写的清单读成一段一段、写完的第一层核对（规范第 4 节）、第二层的回答、
// Notebook 和阅读分节、挑出来的代码照原样；Coursera 的网址和目录接口读成一门课
import { describe, expect, it } from 'vitest'
import { courseOfUrl, kindOf, outlineFrom, outlineOf, outlineUrls } from '../src/main/plugins/course-notes/coursera'
import { htmlSections, keyLines, notebookSections, parseDoc } from '../src/main/plugins/course-notes/doc'
import { checkNote, parseJudge, parseNote, renderDocNote, renderVideoNote, termsOf } from '../src/main/plugins/course-notes/note'
import type { Cue } from '../src/shared/video'

// 设计页「同一集三版对比」里照规范写的那一版（Sonnet），时间写成了 0:02、有 4 段超长：核对要查出来
const SONNET = `这一集讲：神经网络为什么需要 activation function（激活函数）？如果每个神经元都用 linear activation function，整个网络等价于 linear regression，所以 hidden layer 不要用它，一般用 ReLU 就可以。

- Why do we need activation functions?
  - [0:02] 全用 linear activation 等于 linear regression
    在 demand prediction（需求预测）的例子里，如果所有节点都用 linear activation function，这个大网络和 linear regression 没有区别，拟合不了更复杂的东西，用 neural network 就失去了意义。
    - linear activation function（线性激活函数）
    - neural network（神经网络）
    - linear regression（线性回归）
  - [0:31] 两层单神经元网络的推导
    输入 $x$ 是一个数，hidden layer 和 output layer 各 1 个单元，取 $g(z)=z$ 代入后 $a_2$ 仍是 $x$ 的线性函数。
    - hidden unit（隐藏单元）
    - $a_2 = w_2 a_1 + b_2$
  - [4:10] 经验法则：hidden layer 用 ReLU
    常见的经验法则是 hidden layer 不要用 linear activation function，老师建议一般用 ReLU 就可以。
    - ReLU
`

const cues: Cue[] = [
  { start: 2, end: 10, text: 'If we use a linear activation function in every neuron, this demand prediction network is just linear regression.' },
  { start: 31, end: 40, text: 'a2 equals w2 times a1 plus b2.' },
  { start: 250, end: 260, text: 'So do not use the linear activation function in the hidden layer; use ReLU.' },
]

describe('读 AI 写的清单', () => {
  it('开头一句、标题、一段一段（时间、短标题、一句话、术语和公式）', () => {
    const p = parseNote(SONNET)!
    expect(p.summary.startsWith('神经网络为什么需要')).toBe(true)
    expect(p.title).toBe('Why do we need activation functions?')
    expect(p.segs.map((s) => s.t)).toEqual([2, 31, 250])
    expect(p.segs[1]!.title).toBe('两层单神经元网络的推导')
    expect(p.segs[1]!.terms).toEqual(['hidden unit（隐藏单元）', '$a_2 = w_2 a_1 + b_2$'])
    expect(termsOf(p)).toEqual(['linear activation function', 'neural network', 'linear regression', 'hidden unit', 'ReLU'])
    expect(parseNote('没照格式写')).toBeNull()
  })
})

describe('写完核对（第一层，不问 AI）', () => {
  it('照规范写的那一版：第一段一句话超过 80 个字；别的都过', () => {
    const p = parseNote(SONNET)!
    const out = checkNote(p, { cues, duration: 300, glossary: ['demand prediction', 'linear regression'] })
    expect(out.map((x) => x.what)).toEqual(['00:02 这一段的一句话超过 2 句或 80 个字'])
  })
  it('没漏：开头 30 秒、段间 4 分钟、最后 3 分钟；顺序、时间在这一集里、那一秒有话', () => {
    const p = parseNote('这一集讲：x\n\n- T\n  - [0:40] a\n    一句。\n    - ReLU\n  - [0:20] b\n    一句。\n    - ReLU\n  - [6:00] c\n    一句。\n    - ReLU\n')!
    const what = checkNote(p, { cues: [{ start: 40, end: 45, text: 'x' }, { start: 20, end: 22, text: 'y' }], duration: 700, glossary: [] }).map((x) => x.what)
    expect(what).toContain('第一段从 00:40 开始，开头 30 秒没有分进段里')
    expect(what).toContain('00:20 到 06:00 之间超过 4 分钟没有分段')
    expect(what).toContain('最后一段之后还有 6 分钟没有分进段里')
    expect(what).toContain('00:20 这一段的时间没有排在上一段后面')
    expect(what).toContain('06:00 这一秒字幕里没有话')
  })
  it('术语照抄：字幕里说了、笔记里没有原词；术语只写了中文；公式没写；AI 腔；中文和数字挨着', () => {
    const p = parseNote('这一集讲：值得注意的是 x\n\n- T\n  - [0:02] 第1段\n    这一段讲需求预测。\n    - 线性回归\n  - [0:31] b\n    代入得到结果。\n    - ReLU\n')!
    const what = checkNote(p, { cues, duration: 260, glossary: ['demand prediction'] }).map((x) => x.what)
    expect(what).toContain('字幕里说了、笔记里没有原词：demand prediction')
    expect(what).toContain('00:02 这一段的术语只写了中文：线性回归')
    expect(what).toContain('00:31 这一段老师念了式子或代码，笔记里没有')
    expect(what).toContain('有 AI 腔的说法：值得注意的是')
    expect(what).toContain('00:02 这一段中文和数字之间没有空格')
  })
  it('第二层的回答：没过的那几段，附原因；读不出来当都过', () => {
    const p = parseNote(SONNET)!
    expect(parseJudge('[{"n":1,"ok":true},{"n":2,"ok":false,"why":"字幕里没说 output layer 各 1 个单元"}]', p)).toEqual([{ t: 31, what: '00:31 这一段字幕里找不到依据：字幕里没说 output layer 各 1 个单元' }])
    expect(parseJudge('好的', p)).toEqual([])
  })
})

describe('写进库里的样子', () => {
  const item = { id: 'w2i05', kind: 'video' as const, title: 'Why do we need activation functions?', min: 6, url: 'https://learn.example/l/w2i05' }
  const meta = { course: 'C', courseUrl: 'https://learn.example/c', week: 2, item, id: 'coursera:c:w2i05', duration: 300, model: 'Claude Code · Sonnet' }
  it('视频：属性、视频卡、待核对那一块、一段一个标题（时间是回到那一秒的链接）、一张画面、一句话、术语', () => {
    const p = parseNote(SONNET)!
    const md = renderVideoNote(meta, p, { at: (t) => `${item.url}#t=${t}`, frame: (t) => (t === 2 ? '../附件/a.jpg' : null), problems: [{ t: 2, what: '00:02 这一段的一句话超过 2 句或 80 个字' }], card: '<!-- video video=web:x -->\n[T](u)\nC' })
    expect(md).toContain('course-item: coursera:c:w2i05\n')
    expect(md).toContain('review: 1\n')
    expect(md).toContain('# Why do we need activation functions?\n\n<!-- video video=web:x -->\n[T](u)\nC\n\n> [!warning]- 待核对 · 1 处\n> - [00:02](https://learn.example/l/w2i05#t=2) 这一段的一句话超过 2 句或 80 个字\n')
    expect(md).toContain('## [00:02](https://learn.example/l/w2i05#t=2) 全用 linear activation 等于 linear regression\n\n![00:02](../附件/a.jpg)\n\n在 demand prediction')
    expect(md).toContain('## [00:31](https://learn.example/l/w2i05#t=31) 两层单神经元网络的推导\n\n输入 $x$')
  })
  it('Notebook：一节一个标题，代码照原样、没运行的标「未运行」、图，最后「我的改动」', () => {
    const md = renderDocNote({ ...meta, item: { ...item, kind: 'lab', title: 'ReLU activation' } }, '比较 ReLU 和 linear。', [{ title: 'Packages', say: '导入。', code: 'import numpy as np', ran: false, terms: [] }, { title: 'Plot', say: '画图。', code: 'plt.plot(x)', ran: true, images: ['../附件/p.png'], terms: ['ReLU（修正线性单元）'] }], { problems: [] })
    expect(md).toContain('这一个 Notebook 讲：比较 ReLU 和 linear。\n\n## 第 1 节 · Packages\n\n导入。\n\n```python\nimport numpy as np\n```\n\n*未运行*\n\n## 第 2 节 · Plot\n\n画图。\n\n```python\nplt.plot(x)\n```\n\n![](../附件/p.png)\n\n- ReLU（修正线性单元）\n\n## 我的改动\n')
  })
})

describe('Notebook 和阅读分节', () => {
  it('按 markdown 的 # 小标题分；代码几格接在一起；有输出算运行过，图取出来', () => {
    const secs = notebookSections(
      {
        cells: [
          { cell_type: 'markdown', source: ['# Lab\n', 'Intro'] },
          { cell_type: 'markdown', source: '## 1 - Packages\nImport.' },
          { cell_type: 'code', source: ['import numpy as np'], outputs: [] },
          { cell_type: 'code', source: 'import tensorflow as tf', outputs: [] },
          { cell_type: 'markdown', source: '## 2 - Plot' },
          { cell_type: 'code', source: 'plot()', outputs: [{ output_type: 'display_data', data: { 'image/png': 'AAAA\n' } }] },
        ],
      },
      'Lab',
    )!
    expect(secs.map((s) => [s.title, s.code ?? '', s.ran ?? null, s.images ?? []])).toEqual([
      ['Lab', '', null, []],
      ['1 - Packages', 'import numpy as np\n\nimport tensorflow as tf', false, []],
      ['2 - Plot', 'plot()', true, ['AAAA']],
    ])
    expect(notebookSections({ nope: 1 }, 'x')).toBeNull()
  })
  it('阅读按 h1–h3 分，去掉标签', () => {
    expect(htmlSections('<p>Before</p><h2>A &amp; B</h2><p>one<br>two</p><h3>C</h3><p>three</p>', 'T')).toEqual([
      { title: 'T', text: 'Before' },
      { title: 'A & B', text: 'one\ntwo' },
      { title: 'C', text: 'three' },
    ])
  })
  it('AI 挑的行照原样取；行号不对整段（最多 12 行）；回答读成每节', () => {
    expect(keyLines('a\nb\nc\nd', [2, 3])).toBe('b\nc')
    expect(keyLines('a\nb', [5, 9])).toBe('a\nb')
    expect(parseDoc('好的：{"summary":"s","sections":[{"n":1,"say":"x","terms":["ReLU"],"lines":[1,2]},{"n":2,"say":"y","terms":[],"lines":null}]}')).toEqual({
      summary: 's',
      sections: [
        { n: 1, say: 'x', terms: ['ReLU'], lines: [1, 2] },
        { n: 2, say: 'y', terms: [], lines: null },
      ],
    })
  })
})

describe('Coursera 那一小段', () => {
  it('认网址：课程目录、某一周、某一项；别的网站不认', () => {
    expect(courseOfUrl('https://www.coursera.org/learn/advanced-learning-algorithms/home/week/2')).toEqual({ slug: 'advanced-learning-algorithms', week: 2 })
    expect(courseOfUrl('https://www.coursera.org/learn/ml/lecture/abc12/why')).toEqual({ slug: 'ml', itemId: 'abc12' })
    expect(courseOfUrl('https://www.coursera.org/learn/ml')).toEqual({ slug: 'ml' })
    expect(courseOfUrl('https://www.coursera.org/browse')).toBeNull()
    expect(courseOfUrl('https://example.com/learn/ml')).toBeNull()
  })
  it('哪一类：视频、阅读、Notebook（计分的另标）；测验只数；别的不列', () => {
    expect(kindOf('lecture')).toEqual({ kind: 'video' })
    expect(kindOf('supplement')).toEqual({ kind: 'reading' })
    expect(kindOf('ungradedLab')).toEqual({ kind: 'lab' })
    expect(kindOf('gradedLti')).toEqual({ kind: 'lab', graded: true })
    expect(kindOf('exam')).toBe('quiz')
    expect(kindOf('discussionPrompt')).toBeNull()
  })
  it('目录接口（公开页那份的样子）→ 一周一组，测验数着，时长是分钟，地址能打开那一项', () => {
    const mat = {
      elements: [{ id: 'C1', moduleIds: ['m1', 'm2'] }],
      linked: {
        'onDemandCourseMaterialModules.v1': [
          { id: 'm1', name: 'Neural Networks', lessonIds: ['l1'] },
          { id: 'm2', name: 'Neural network training', lessonIds: ['l2'] },
        ],
        'onDemandCourseMaterialLessons.v1': [
          { id: 'l1', itemIds: ['a', 'b', 'q'] },
          { id: 'l2', itemIds: ['c'] },
        ],
        'onDemandCourseMaterialItems.v2': [
          { id: 'a', slug: 'welcome', name: 'Welcome!', timeCommitment: 173000, contentSummary: { typeName: 'lecture', definition: { duration: 173000 } } },
          { id: 'b', slug: 'forum', name: 'Forum', timeCommitment: 120000, contentSummary: { typeName: 'supplement' } },
          { id: 'q', slug: 'quiz', name: 'Quiz', contentSummary: { typeName: 'exam' } },
          { id: 'c', slug: 'relu', name: 'ReLU activation', timeCommitment: 3600000, contentSummary: { typeName: 'ungradedLab' } },
        ],
      },
    }
    const o = outlineOf('ml', mat, { name: 'Advanced Learning Algorithms' }, { itemId: 'c' })
    expect(o.key).toBe('coursera:ml')
    expect(o.title).toBe('Advanced Learning Algorithms')
    expect(o.week).toBe(2)
    expect(o.weeks.map((w) => [w.title, w.items.length, w.quizzes])).toEqual([
      ['Neural Networks', 2, 1],
      ['Neural network training', 1, 0],
    ])
    expect(o.weeks[0]!.items[0]).toEqual({ id: 'a', kind: 'video', title: 'Welcome!', min: 3, url: 'https://www.coursera.org/learn/ml/lecture/a/welcome' })
  })
  it('Chrome 扩展程序那条路：先说要取哪两个网址（目录、课名），取到的交回来照样认；不是课程页不取', async () => {
    expect(outlineUrls('https://www.coursera.org/browse')).toBeNull()
    const urls = outlineUrls('https://www.coursera.org/learn/ml/home/week/1')!
    expect(urls).toHaveLength(2)
    expect(urls[0]).toMatch(/^https:\/\/www\.coursera\.org\/api\/onDemandCourseMaterials\.v2\/\?q=slug&slug=ml&/)
    expect(urls[1]).toMatch(/^https:\/\/www\.coursera\.org\/api\/onDemandCourses\.v1\?q=slug&slug=ml&/)
    const mat = {
      elements: [{ id: 'C1', moduleIds: ['m1'] }],
      linked: {
        'onDemandCourseMaterialModules.v1': [{ id: 'm1', name: 'Week one', lessonIds: ['l1'] }],
        'onDemandCourseMaterialLessons.v1': [{ id: 'l1', itemIds: ['a'] }],
        'onDemandCourseMaterialItems.v2': [{ id: 'a', slug: 'welcome', name: 'Welcome!', contentSummary: { typeName: 'lecture', definition: { duration: 60000 } } }],
      },
    }
    const got = { [urls[0]!]: JSON.stringify(mat), [urls[1]!]: JSON.stringify({ elements: [{ name: 'ML' }] }) }
    const o = await outlineFrom('https://www.coursera.org/learn/ml/home/week/1', async (u) => got[u] ?? '')
    expect(o).toMatchObject({ key: 'coursera:ml', title: 'ML', courseId: 'C1', week: 1 })
    // 取不到（网站不给、没登录拿不到）：不是一门课
    expect(await outlineFrom('https://www.coursera.org/learn/ml', async () => '')).toBeNull()
  })
})
