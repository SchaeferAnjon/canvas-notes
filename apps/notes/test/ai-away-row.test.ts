/**
 * bug 一批 1125b 之 10 那一行（右栏 AI 顶上「这是在《s》问的 · 切到《情绪识别…》」，地方名只露一个字母）2026-12-12 去掉了
 * （偏好「AI 看得到跟着眼前文档」，task-fhmnp）：在哪问的看对话胶囊，中间这篇写在「看得到」那一行，「切换到《X》的 AI ⌥⌘J」在 ⌄ 单子里。
 * 这里守着：地方名取的是全名；那条横条的样子不再留着；「看得到」那句名字放不下才截、带省略号；⌄ 单子里的动作折行不截；
 * 中间换了一篇名字淡入，「减弱动态效果」时不动；PDF、HTML 在两种对话里写成同一句。真排出来露多宽在 e2e/ai-away-name.spec.ts 量。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { placeOf, seenOf } from '../src/renderer/ai-place'

const aiCss = readFileSync(join(__dirname, '../src/renderer/ai.css'), 'utf8')
const seenCss = readFileSync(join(__dirname, '../../../packages/ai-chat/src/seen.css'), 'utf8')
/** 这个选择器那一块里写的声明（同一个选择器写了几块的都算上，后写的盖前面的） */
function rule(css: string, sel: string): Record<string, string> {
  const out: Record<string, string> = {}
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const m of css.matchAll(new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`, 'g')))
    for (const d of m[1]!.replace(/\/\*[\s\S]*?\*\//g, '').split(';')) {
      const i = d.indexOf(':')
      if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim()
    }
  return out
}
const opts = { board: false, inbox: 0, count: () => 0 }

describe('「这是在《X》问的」那一行去掉以后', () => {
  it('地方名取的是全名，不在取名时截', () => {
    expect(placeOf({ id: 'a', type: 'folder', folder: '项目/study project 2' }).label).toBe('study project 2')
    const long = '情绪识别与可穿戴生理信号多模态数据集调研笔记第二版'
    expect(placeOf({ id: 'a', type: 'note', path: `项目/study project 2/${long}.md` }).label).toBe(long)
  })

  it('那条横条的样子不再留着（.away 一条规则都没有）', () => {
    expect(aiCss).not.toMatch(/(^|\n)\.away\b/)
  })

  it('「看得到」那句名字放不下才截、带省略号；⌄ 单子里的动作折行不截', () => {
    expect(rule(seenCss, '.seen-nm')).toMatchObject({ overflow: 'hidden', 'text-overflow': 'ellipsis', 'min-width': '0', 'white-space': 'nowrap' })
    expect(rule(seenCss, '.seen-lt')['overflow-wrap']).toBe('anywhere')
    expect(rule(seenCss, '.seen-act button')['min-width']).toBe('0')
    expect(rule(seenCss, '.seen-act kbd').flex).toBe('none')
  })

  it('中间换了一篇：名字淡入，系统「减弱动态效果」开着时不动', () => {
    expect(rule(seenCss, '.seen-nm.fresh').animation).toMatch(/^seen-fresh /)
    const reduce = [...seenCss.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('\n')
    expect(reduce).toMatch(/\.seen-nm\.fresh\s*\{\s*animation: none/)
  })

  it('PDF、HTML 写法和读 PDF 那一格一样：名字不带后缀，全称带；PDF 读进来了写第几页', () => {
    const pdf = { id: 'a', type: 'pdf', path: '课程/第3讲.pdf' } as const
    expect(seenOf(pdf, opts).main).toEqual({ icon: 'file-pdf', label: '第3讲', full: '第3讲.pdf' })
    expect(seenOf(pdf, { ...opts, pdfAt: { page: 2, pages: 5 } }).main).toEqual({ icon: 'file-pdf', label: '第3讲', tail: ' · 第 2 / 5 页', full: '第3讲.pdf · 第 2 / 5 页' })
    expect(seenOf({ id: 'a', type: 'html', path: '项目/SVM 大白话讲解.html' }, opts).main).toEqual({ icon: 'file-code', label: 'SVM 大白话讲解', full: 'SVM 大白话讲解.html' })
  })
})
