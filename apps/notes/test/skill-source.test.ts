// 存储为技能「照什么起草」（task-xk4yl，shared/skill-source.ts）：用户在混着几个话题的对话里说「把这个 Jupyter notebook 创建成 skill」，
// 存出来的却是别的话题。认出「这个」是哪一份，交给起草的 AI 只有那一份；认不准的问用户，不猜。
import { describe, expect, it } from 'vitest'
import { candidatesOf, decide, filesIn, goneOf, namedFiles, notebookText, parsePick, pickPrompt, readSaid, roundsOf, type SourceMsg } from '../src/shared/skill-source'
import { draftPrompt, sayLeft, sayRef, sayToSkill } from '../src/shared/skills'

const NB = '/Users/a/study data/课程练习/实验3-补课-SVM.ipynb'
const PDF = '项目/实验/基线思路.pdf'
/** 一段混着两个话题的文件夹对话：前面在帮着回学姐的消息，最后几轮在谈库外的 notebook；中间栏开着一篇 PDF */
const MSGS: SourceMsg[] = [
  { role: 'user', text: '帮我回学姐：周四的组会能不能改到周五' },
  { role: 'ai', text: '可以这样回：「学姐，周四我有课，组会改到周五下午可以吗？」' },
  { role: 'user', text: '学姐回了，说周五三点，怎么接' },
  { role: 'ai', text: '回「好的学姐，周五三点见」就行。' },
  { role: 'user', text: '给 SVM 那一课做个补课的 notebook，一格一格讲' },
  { role: 'ai', text: '做好了，每格先讲再跑。', steps: [{ label: '写入文件', code: NB }] },
  { role: 'user', text: '在哪呢' },
  { role: 'ai', text: `它不在画布笔记里。完整位置是：\n\n\`${NB}\`` },
]
const rounds = roundsOf(MSGS, (a) => !!sayToSkill(a))
const cands = (o: { exists?: string[]; open?: string | null } = {}) => candidatesOf({ rounds, open: o.open === undefined ? PDF : o.open, exists: new Set(o.exists ?? [NB, PDF]) })
const verdict = (say: string, c = cands(), ex = [NB, PDF]) => decide(readSaid(sayRef(say)), c, sayLeft(say), goneOf(rounds, new Set(ex)))

describe('从字里认出文件', () => {
  it.each([
    [`完整位置是 \`${NB}\``, [NB]],
    ['在 /Users/a/b/实验3.ipynb，点开它', ['/Users/a/b/实验3.ipynb']],
    ['open -a "Visual Studio Code" "/Users/a/我的 文件/x.ipynb"', ['/Users/a/我的 文件/x.ipynb']],
    ['见 [讲义](课程/第 3 周/讲义.pdf) 和 `a.py`', ['课程/第 3 周/讲义.pdf', 'a.py']],
    ['网址 https://example.com/a.html 不算', []],
    ['没有文件，版本 2.5 也不算', []],
  ])('%s', (text, want) => expect(filesIn(text)).toEqual(want))
  it('只写了文件名的，换成对话里写过的全路径', () => {
    const r = roundsOf([{ role: 'user', text: '做一份' }, { role: 'ai', text: `在 \`${NB}\`` }, { role: 'user', text: '讲讲 `实验3-补课-SVM.ipynb`' }, { role: 'ai', text: '好' }], () => false)
    expect(r[1]!.files).toEqual([NB])
  })
})

describe('「这个」指什么', () => {
  it('说了 notebook：就是对话刚谈的那份库外 notebook，不是开着的 PDF', () => {
    const v = verdict('把这个 Jupyter notebook 创建成 skill')
    expect(v).toEqual({ do: 'use', ids: [cands().find((c) => c.kind === 'file' && c.path === NB)!.id] })
  })
  it('说了 PDF：是开着的那篇', () => {
    const v = verdict('把这个 PDF 创建成 skill')
    expect(v).toEqual({ do: 'use', ids: [cands().find((c) => c.kind === 'file' && c.path === PDF)!.id] })
  })
  it('说的那种文件盘上没有：问，不拿对话或别的文件顶上', () => {
    expect(verdict('把这个 notebook 创建成 skill', cands({ exists: [PDF] }), [PDF])).toMatchObject({ do: 'ask', none: true })
  })
  it('更近一轮谈的 notebook 找不到、只剩旧的一份：问', () => {
    const r = roundsOf([...MSGS, { role: 'user', text: '再看 `/tmp/另一份.ipynb`' }, { role: 'ai', text: '好' }], () => false)
    const c = candidatesOf({ rounds: r, open: null, exists: new Set([NB]) })
    expect(decide(readSaid(sayRef('把这个 notebook 创建成 skill')), c, '', goneOf(r, new Set([NB])))).toMatchObject({ do: 'ask', none: true })
  })
  it('只说「这个」、说「刚才这个做法」：不替用户定，先认；做法只在对话的几轮里认', () => {
    expect(verdict('把这个创建成 skill').do).toBe('pick')
    const v = verdict('把刚才这个做法存成技能')
    expect(v.do === 'pick' && v.among.every((c) => c.kind === 'round')).toBe(true)
  })
  it('说了整段对话才是整段；从头要一个的照那句话；什么都没说的问', () => {
    expect(verdict('把整段对话存成技能')).toEqual({ do: 'whole' })
    expect(verdict('帮我创建一个 skill，用来整理论文')).toEqual({ do: 'say' })
    expect(verdict('创建一个 skill').do).toBe('ask')
  })
  it('起的名字、后面跟的要求不算在指东西', () => {
    // 名字里的「论文」不是在说 PDF；要求里的「步骤」不是在说对话里的做法
    expect(verdict('把这个存成技能叫论文三问').do).toBe('pick')
    expect(verdict('把这个 notebook 创建成 skill，步骤写细一点').do).toBe('use')
    expect(verdict('帮我创建一个 skill，用来把论文整理成卡片')).toEqual({ do: 'say' })
    expect(verdict('保存这个做法，叫论文三问').do).toBe('pick')
    expect(sayToSkill('把名字叫 a.ipynb 的那份存成技能')).toEqual({ name: '' })
    expect(namedFiles(sayRef('把名字叫 a.ipynb 的那份存成技能'), ['/x/a.ipynb'])).toEqual([['/x/a.ipynb']])
  })
  it('写了名字的：对话里的、库里的标题都认', () => {
    expect(namedFiles('把 实验3-补课-SVM.ipynb 创建成 skill', [NB, PDF])).toEqual([[NB]])
    expect(namedFiles('把基线思路创建成 skill', [NB, PDF])).toEqual([[PDF]])
    expect(namedFiles('把这个 Jupyter notebook 创建成 skill', [NB, PDF, '笔记.md', 'notebook.md'])).toEqual([])
  })
})

describe('文件名紧跟在汉字后面（没有空格和引号）', () => {
  const known = [NB, PDF, '/w/lab3.ipynb', '项目/实验/讲义 第3周.pdf']
  const named = (say: string, k: readonly string[] = known) => namedFiles(sayRef(say), k)
  it.each([
    ['把实验3-补课-SVM.ipynb 创建成 skill', NB],
    ['帮我把实验3-补课-SVM.ipynb做成技能', NB],
    ['请将实验3-补课-SVM.ipynb存成技能', NB],
    ['照实验3-补课-SVM.ipynb创建一个 skill', NB],
    ['把lab3.ipynb 创建成 skill', '/w/lab3.ipynb'],
    [`把${NB} 创建成 skill`, NB],
    ['把 实验3-补课-SVM.ipynb 创建成 skill', NB],
    ['把「实验3-补课-SVM.ipynb」创建成 skill', NB],
    ['把实验3-补课-SVM 创建成 skill', NB],
    ['把这份讲义 第3周.pdf创建成 skill', '项目/实验/讲义 第3周.pdf'],
  ])('%s', (say, want) => {
    expect(sayToSkill(say)).not.toBeNull()
    expect(named(say)).toEqual([[want]])
  })
  it('没见过的整条路径，紧跟在字后面、里面有空格也认', () => {
    expect(named('把/Users/b/课程练习/新的.ipynb 创建成 skill')).toEqual([['/Users/b/课程练习/新的.ipynb']])
    expect(named('把/Users/b/study project 2/新的.ipynb创建成 skill')).toEqual([['/Users/b/study project 2/新的.ipynb']])
    expect(named('把~/下载/新的.ipynb 创建成 skill')).toEqual([['~/下载/新的.ipynb']])
  })
  it('文件名自己以「把」「照」开头：不会被切掉；切不切都有这个文件时两个都给，要问', () => {
    expect(named('把把手.ipynb 创建成 skill', ['/w/把手.ipynb'])).toEqual([['/w/把手.ipynb']])
    expect(named('把把手.ipynb 创建成 skill', ['/w/把手.ipynb', '/w/手.ipynb'])).toEqual([['/w/把手.ipynb']])
    expect(named('把照片分类.ipynb创建成 skill', ['/w/照片分类.ipynb'])).toEqual([['/w/照片分类.ipynb']])
    expect(named('照照片分类.ipynb创建一个 skill', ['/w/照片分类.ipynb'])).toEqual([['/w/照片分类.ipynb']])
    expect(named('把手.ipynb 创建成 skill', ['/w/把手.ipynb', '/w/手.ipynb'])).toEqual([['/w/把手.ipynb', '/w/手.ipynb']])
    expect(named('把手.ipynb 创建成 skill', [])).toEqual([['把手.ipynb', '手.ipynb']])
  })
  it('只对上名字的后半截：是另一个文件，不拿来顶', () => {
    expect(named('把补课实验3.ipynb 创建成 skill', ['/w/实验3.ipynb']).flat()).not.toContain('/w/实验3.ipynb')
    expect(named('把my-lab3.ipynb 创建成 skill', ['/w/lab3.ipynb']).flat()).not.toContain('/w/lab3.ipynb')
  })
  it('一句里写了两份；同名的有两份', () => {
    expect(named('把实验3-补课-SVM.ipynb和lab3.ipynb创建成一个 skill')).toEqual([[NB], ['/w/lab3.ipynb']])
    expect(named('把lab3.ipynb创建成 skill', ['/w/lab3.ipynb', '/v/lab3.ipynb'])).toEqual([['/w/lab3.ipynb', '/v/lab3.ipynb']])
  })
  it('对话正文里的也一样：「打开了/Users/…」、「写进了实验3.ipynb」、「放在课程/线代/讲义.pdf」', () => {
    expect(filesIn('我刚打开了/Users/a/b/实验3.ipynb，看第一格')).toEqual(['/Users/a/b/实验3.ipynb'])
    expect(filesIn('在课程/第3周/讲义.pdf 里')).toEqual(['在课程/第3周/讲义.pdf'])
    const r = roundsOf(
      [
        { role: 'user', text: '做一份' },
        { role: 'ai', text: '打开了/Users/a/b/实验3.ipynb' },
        { role: 'user', text: '放哪了' },
        { role: 'ai', text: '结果写进了实验3.ipynb，讲义放在课程/线代/讲义.pdf，还有汇报.pdf' },
      ],
      () => false,
      ['课程/线代/讲义.pdf', '项目/汇报.pdf'],
    )
    expect(r[0]!.files).toEqual(['/Users/a/b/实验3.ipynb'])
    expect(r[1]!.files).toEqual(['/Users/a/b/实验3.ipynb', '课程/线代/讲义.pdf', '项目/汇报.pdf'])
  })
})

describe('问 AI 是哪几个', () => {
  const among = cands()
  it('认得的才算；混着给、给了没有的编号、好几份文件、读不出来，都算说不准', () => {
    expect(parsePick('{"sure":true,"pick":["R3","R4"]}', among)).toEqual({ sure: true, ids: ['R3', 'R4'] })
    for (const bad of ['{"sure":true,"pick":["F1","R1"]}', '{"sure":true,"pick":["F9"]}', '{"sure":true,"pick":["F1","F2"]}', '{"sure":true,"pick":[]}', '不知道']) expect(parsePick(bad, among).sure).toBe(false)
  })
  it('提示里有那句话、文件和轮次', () => {
    const p = pickPrompt({ say: '把这个创建成 skill', rounds, among })
    expect(p).toContain('「把这个创建成 skill」')
    expect(p).toContain(`${NB}（第 4 轮谈到）`)
    expect(p).toContain(`${PDF}（正开着）`)
    expect(p).toContain('R4 问：在哪呢')
  })
})

describe('交给起草 AI 的只有认出来的那一份', () => {
  it('照文件：有文件的字和用户那句话，没有对话里别的话题', () => {
    const p = draftPrompt({ source: { kind: 'file', files: [{ path: NB, name: '实验3-补课-SVM.ipynb', text: '# 补课：SVM\n\n先画两堆点' }] }, say: '把这个 notebook 创建成 skill，每格都要先讲再跑' })
    expect(p).toContain('先画两堆点')
    expect(p).toContain('每格都要先讲再跑')
    expect(p).not.toContain('学姐')
  })
  it('照几轮：每轮都在，前面的长回答挤不掉最后一轮', () => {
    const p = draftPrompt({ source: { kind: 'rounds', rounds: [{ ask: '第一问', answer: '长'.repeat(60_000) }, { ask: '最后一问', answer: '最后的做法' }] } })
    expect(p).toContain('最后的做法')
    expect(p.length).toBeLessThan(25_000)
  })
})

describe('notebook 读成字', () => {
  const nb = (out: string) =>
    JSON.stringify({
      metadata: { language_info: { name: 'python' } },
      cells: [
        { cell_type: 'markdown', source: ['# 补课\n', '先讲间隔'] },
        { cell_type: 'code', source: 'print(1)', outputs: [{ text: [out] }, { data: { 'image/png': 'AAAA' } }] },
      ],
    })
  it('说明、代码、文字输出都在，图不在；太长先去掉输出', () => {
    const s = notebookText(nb('1\n'))
    expect(s).toBe('# 补课\n先讲间隔\n\n```python\nprint(1)\n```\n输出：\n1')
    expect(notebookText(nb('1\n'), 30)).not.toContain('输出')
  })
  it('不是 notebook 的 JSON：抛错', () => expect(() => notebookText('{}')).toThrow())
})
