import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lineWhen, textWhen } from '../src/shared/line-when'
import { blameAt, parseAddedOnce, whenAt } from '../src/main/dream-when'
import { parseBlame } from '@cn/git'
import { DAY24, DREAM205_LAST, MEET24, PLAN, prepareDream205, RECIPE } from '../e2e/fixtures/dream205'

const t = (mo: number, d: number, h = 0, mi = 0) => new Date(2026, mo - 1, d, h, mi).getTime()
const fmt = (x: number | undefined) => {
  if (x === undefined) return 'undefined'
  const d = new Date(x)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

describe('正文里自己写的时间（纯函数）', () => {
  it('标题的钟点 + 文件名的月日，年份照 git 历史', () => {
    const lines = ['# 组会 11.24', '', '## 12:06', '', '想先用卫星。', '', '## 13:05', '', '周老师说先用地面站。']
    expect(fmt(lineWhen('项目/组会 11.24.md', lines, 4, t(11, 24, 12, 7)))).toBe('11-24 12:06')
    expect(fmt(lineWhen('项目/组会 11.24.md', lines, 8, t(11, 24, 13, 9)))).toBe('11-24 13:05')
    // 隔天才提交：照正文写的那一天、那个钟点
    expect(fmt(lineWhen('项目/组会 11.24.md', lines, 8, t(11, 26, 9, 0)))).toBe('11-24 13:05')
  })
  it('日记文件名 + 标题钟点；没有钟点时 git 历史是同一天就用它，不是就用那天 0 点', () => {
    const lines = ['# 2026-11-24', '早上跑步。', '## 21:30', '晚上读书。']
    expect(fmt(lineWhen('日记/2026-11-24.md', lines, 3, t(11, 25, 8)))).toBe('11-24 21:30')
    expect(fmt(lineWhen('日记/2026-11-24.md', lines, 1, t(11, 24, 16, 20)))).toBe('11-24 16:20')
    expect(fmt(lineWhen('日记/2026-11-24.md', lines, 1, t(11, 27, 9)))).toBe('11-24 00:00')
  })
  it('句子自带的日期、钟点优先于标题和文件名', () => {
    const lines = ['# 2026-11-24', '## 09:00', '补记：2026-11-20 14:30 和周老师通了电话。']
    expect(fmt(lineWhen('日记/2026-11-24.md', lines, 2, t(11, 24, 9)))).toBe('11-20 14:30')
    expect(textWhen('a.md', ['会定在 11月27日'], 0).day).toEqual({ m: 11, d: 27 })
  })
  it('节号、比例、版本号不当日子和钟点', () => {
    expect(textWhen('阅读/综述.md', ['# 综述', '## §3.2 留一站点验证', '每次留出一个站。'], 2)).toEqual({ day: null, clock: null })
    expect(textWhen('课程/第 3.2 讲.md', ['面粉和水 1:1，版本 2.10.3'], 0)).toEqual({ day: null, clock: null })
    expect(fmt(lineWhen('阅读/综述.md', ['## §3.2 留一站点验证', '每次留出一个站。'], 1, t(11, 19, 21)))).toBe('11-19 21:00')
  })
  it('什么都查不到给 undefined；只有钟点没有 git 历史也给 undefined', () => {
    expect(lineWhen('a.md', ['随手一句'], 0)).toBeUndefined()
    expect(lineWhen('a.md', ['## 13:05', '随手一句'], 1, 0)).toBeUndefined()
  })
})

describe('git 历史逐行查（dream205 样本库）', () => {
  let base: string
  let root: string
  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'cn-when-'))
    root = join(base, '库')
    execFileSync('git', ['init', '-q', '-b', 'main', root])
    for (const [p, x] of Object.entries(DREAM205_LAST)) {
      execFileSync('mkdir', ['-p', join(root, p, '..')])
      writeFileSync(join(root, p), x)
    }
    prepareDream205(root)
  })
  afterAll(() => rmSync(base, { recursive: true, force: true }))

  it('组会 11.24 第 5 行 11-24 12:06、第 9 行 13:05；小论文计划第 3 行 11-25 22:10、第 4 行 11-24 12:30；配方第 3 行 11-02 18:00', async () => {
    const rev = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const texts = new Map([MEET24, PLAN, RECIPE, DAY24].map((p) => [p, readFileSync(join(root, p), 'utf8')] as const))
    const w = whenAt(root, rev, texts)
    expect(fmt(await w.when(MEET24, 5))).toBe('11-24 12:06')
    expect(fmt(await w.when(MEET24, 9))).toBe('11-24 13:05')
    expect(fmt(await w.when(PLAN, 3))).toBe('11-25 22:10')
    expect(fmt(await w.when(PLAN, 4))).toBe('11-24 12:30')
    expect(fmt(await w.when(RECIPE, 3))).toBe('11-02 18:00')
    expect(fmt(await w.when(DAY24, 3))).toBe('11-24 16:20')
    const lines = await w.fill([{ path: PLAN, line: 4, text: '先读完城市热岛综述再定用卫星还是站点。' }])
    expect(fmt(lines[0]!.when)).toBe('11-24 12:30')
  })

  it('一篇只起一次 git blame（查过的记着）；那次提交里没有的篇给 null', async () => {
    const rev = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const a = blameAt(root, rev, PLAN)
    expect(blameAt(root, rev, PLAN)).toBe(a)
    expect((await a)!.length).toBe(5)
    expect(await blameAt(root, rev, '没有这篇.md')).toBeNull()
  })

  it('只被一次提交新加的篇不起 blame，直接填那次的时间：每一篇都和真 blame 出来的一样', async () => {
    const rev = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    // 每篇在一个新提交上另起一份路径（「副本/」下，一次提交新加），这样它们只被碰过一次
    const copies = Object.keys(DREAM205_LAST).map((p) => `副本/${p}`)
    for (const [p, x] of Object.entries(DREAM205_LAST)) {
      execFileSync('mkdir', ['-p', join(root, '副本', p, '..')])
      writeFileSync(join(root, '副本', p), x)
    }
    execFileSync('git', ['-C', root, 'add', '-A'])
    execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', '副本'])
    const rev2 = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const once = parseAddedOnce(execFileSync('git', ['-C', root, '-c', 'core.quotepath=false', 'log', '-m', '-M', '--format=%x01%at', '--name-status', rev2], { encoding: 'utf8' }))
    for (const p of copies) expect(once.has(p), p).toBe(true)
    // 样本库里改过几次的那几篇不算（照旧 blame）
    expect(once.has(PLAN)).toBe(false)
    for (const p of [...copies, ...Object.keys(DREAM205_LAST)]) {
      const lines = readFileSync(join(root, p), 'utf8').split('\n').length
      const real = parseBlame(execFileSync('git', ['-C', root, 'blame', '--porcelain', rev2, '--', p], { encoding: 'utf8' })).at
      const got = (await blameAt(root, rev2, p, lines))!
      expect(got.slice(0, real.length), p).toEqual(real)
    }
    expect(rev2).not.toBe(rev)
  })
})
