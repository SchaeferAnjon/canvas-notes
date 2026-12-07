import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { HEADING_TOP_GAP, jumpToHeading } from '../src/renderer/heading-jump'

/** 只记下发了什么、有没有拿焦点的假编辑器（真滚动在 e2e outline-jump.spec.ts 里量） */
function fakeView(text: string) {
  const sent: TransactionSpec[] = []
  let focused = 0
  const view = { state: EditorState.create({ doc: text }), contentDOM: {}, dispatch: (s: TransactionSpec) => void sent.push(s), focus: () => void focused++ }
  return { view: view as unknown as EditorView, sent, focused: () => focused }
}

/** 滚动那一下的目标（CodeMirror 的 ScrollTarget：range、y、yMargin；它的效果类型没导出，按字段认） */
type Target = { range: { from: number }; y: string; yMargin: number }
const target = (s: TransactionSpec) =>
  ([] as { value: unknown }[]).concat((s.effects ?? []) as never).map((e) => e.value).find((v): v is Target => !!v && typeof v === 'object' && 'yMargin' in v)

// 跳完一秒内盯着正文高度（ResizeObserver、document 上的按键滚轮）：Node 里没有，换成什么都不做的
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {} })
})
afterAll(() => vi.unstubAllGlobals())

describe('跳到标题（大纲跳转同一套）', () => {
  const md = '# 名字\n\n## 一\n\n正文\n\n## 二\n\n正文\n'

  it('标题停在最上方、顶上留 24，光标放到标题末尾，焦点回正文', () => {
    const f = fakeView(md)
    jumpToHeading(f.view, 6) // 「## 二」在第 6 行（从 0 数）
    expect(f.sent).toHaveLength(1)
    const line = f.view.state.doc.line(7)
    expect(line.text).toBe('## 二')
    expect(f.sent[0]!.selection).toEqual({ anchor: line.to })
    const t = target(f.sent[0]!)!
    expect(t.range.from).toBe(line.from)
    expect(t.y).toBe('start')
    expect(t.yMargin).toBe(HEADING_TOP_GAP)
    expect(f.focused()).toBe(1)
  })

  it('行号超出（标题刚被删）：落到最后一行，不报错', () => {
    const f = fakeView(md)
    jumpToHeading(f.view, 99)
    expect(f.sent[0]!.selection).toEqual({ anchor: f.view.state.doc.length })
  })

  it('中间的目录浮层和右栏大纲都叫这一个，不再各写各的滚法', () => {
    const src = (p: string) => readFileSync(join(__dirname, '../src/renderer', p), 'utf8')
    for (const p of ['doc-toc.tsx', 'shell/OutlineView.tsx']) {
      expect(src(p), p).toMatch(/jumpToHeading\(/)
      expect(src(p), p).not.toMatch(/scrollIntoView/)
    }
  })

  it('链接、AI 出处、梦游对照（经 goto-line）跳到标题也叫它；链接预览卡滚到标题用同一个滚法', () => {
    const src = (p: string) => readFileSync(join(__dirname, '../src/renderer', p), 'utf8')
    expect(src('goto-line.ts')).toMatch(/opts\.heading\) jumpToHeading\(/)
    expect(src('cite.tsx')).toMatch(/heading: 'heading' in anchor/)
    expect(src('peek/peek.tsx')).toMatch(/head \? headingScroll\(/)
  })
})
