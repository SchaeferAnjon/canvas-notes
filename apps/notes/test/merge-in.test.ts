/**
 * 别处写的字合进开着的编辑器（src/renderer/merge-in.ts，task-5pgcm）：微信读书划线时光标停在书摘文末空行上，新划线正好插在光标那里，
 * 接着打的字写进了引文中间，划线就不再是原文。每一格：把光标放到每一个能停的地方，合进一段，再打两个字，
 * 新插进来的那几行和原来的那几行都一字不动，打的字也不紧贴在引文下面（那样会连成引文的一部分）。
 */
import { history, undo } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { EditorState, type Extension, Transaction, type TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { textChanges } from '@cn/format'
import { describe, expect, it } from 'vitest'
import { mergeBook } from '../plugins/weread/shared'
import { blockFlow } from '../src/renderer/block-flow'
import { editorHost } from '../src/renderer/editor-host'
import { hiddenGuard } from '../src/renderer/hidden-syntax'
import { mergeIn } from '../src/renderer/merge-in'
import { openTail, provisionalRange, tailLine } from '../src/renderer/tail-line'
import { wysiwyg } from '../src/renderer/wysiwyg'

const extensions: Extension[] = [markdown(), editorHost.of({ path: () => '阅读/书.md', notice: () => {} }), tailLine, wysiwyg, blockFlow, hiddenGuard, history()]

type View = EditorView & { state: EditorState }
/** 只有 state 和 dispatch 的编辑器（Vitest 跑在 node 里，没有屏幕），同 hidden-syntax.test.ts */
function open(doc: string, at = 0): View {
  let s = EditorState.create({ doc, selection: { anchor: at }, extensions })
  const v = Object.create(EditorView.prototype) as View
  Object.defineProperty(v, 'state', { get: () => s })
  Object.defineProperty(v, 'dispatch', {
    value: (...specs: (TransactionSpec | Transaction)[]) => {
      s = (specs[0] instanceof Transaction ? specs[0] : s.update(...(specs as TransactionSpec[]))).state
    },
  })
  return v
}

const saved = (v: View) => {
  const r = provisionalRange(v.state)
  const t = v.state.doc.toString()
  return r ? t.slice(0, r.from) : t
}
const type = (v: View, text: string) => {
  for (const c of text) {
    const r = v.state.selection.main
    v.dispatch({ changes: { from: r.from, to: r.to, insert: c }, selection: { anchor: r.from + c.length }, userEvent: 'input.type' })
  }
}
const ways: [string, TransactionSpec][] = [
  ['插件同步', { annotations: Transaction.addToHistory.of(false), userEvent: 'input.sync' }],
  ['外部改动', { annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] }],
]
function merge(v: View, next: string, how: TransactionSpec) {
  const spec = mergeIn(v.state, next)
  if (spec) v.dispatch({ ...spec, ...how })
}

const BOOK = '---\n类型: 书摘\nbookId: 1\n划线: 1\n想法: 1\n---\n# 书\n\n## 第1章\n\n> 第一句划线。\n\n微信读书的想法：直觉。\n'
const QUOTE = '> 努力是有代价的'
const book = { bookId: '1', title: '书', author: '' }
const mark = (id: string, range: string, text: string) => ({ id, chapterUid: 3, chapter: '第1章', range, text, created: 1 }) as unknown as Parameters<typeof mergeBook>[1]['marks'][number]
const synced = (cur: string) =>
  mergeBook(cur, { book, marks: [mark('a', '5-9', '第一句划线。'), mark('b', '3000-3009', '努力是有代价的')], thoughts: [], url: 'https://x', written: ['a'], now: 0 }).text

describe('光标停在文末空行上时合进一段', () => {
  for (const [name, how] of ways) {
    it(`${name}：新划线插在光标上面，接着打的字是下面新的一段，文末暂时的空行不存进文件`, () => {
      const v = open(BOOK)
      openTail(v)
      expect(saved(v)).toBe(BOOK)
      const next = synced(BOOK)
      merge(v, next, how)
      expect(saved(v)).toBe(next)
      expect(provisionalRange(v.state)).not.toBeNull()
      type(v, '边读边写')
      expect(saved(v)).toBe(next + '\n边读边写\n')
      // 撤销打的字，文件回到合进来以后的样子
      while (undo(v)) if (!v.state.doc.toString().includes('边')) break
      expect(saved(v)).toBe(next)
    })

    it(`${name}：文件结尾没有换行、有两个换行、合进来以后结尾换行变少，都隔着一个空行`, () => {
      for (const [a, b] of [
        ['一段', `一段\n\n${QUOTE}`],
        ['一段\n\n', `一段\n\n${QUOTE}\n\n`],
        ['一段\n', `一段\n\n${QUOTE}`],
        ['一段\n\n', `一段\n\n${QUOTE}\n`],
        ['一段\n', `一段\n\n${QUOTE}\n`],
      ] as const) {
        const v = open(a)
        openTail(v)
        merge(v, b, how)
        expect(saved(v), JSON.stringify([a, b])).toBe(b)
        type(v, '我写')
        const lines = v.state.doc.toString().split('\n')
        expect(lines).toContain(QUOTE)
        expect(lines[lines.indexOf('我写') - 1], JSON.stringify(lines)).toBe('')
      }
    })
  }
})

describe('光标在每一个能停的地方，合进一段引文，再打两个字', () => {
  const docs: [string, string][] = [
    ['书摘（文末一个换行）', BOOK],
    ['书摘（中间有空块）', BOOK + '\n\n\n## 想法\n\n末段\n'],
    ['文末两个空行', '# 题\n\n甲\n\n乙\n\n\n'],
    ['段落之间有空块', '# 题\n\n甲\n\n\n\n乙\n\n丙'],
  ]
  for (const [name, how] of ways)
    for (const [title, doc] of docs)
      it(`${name} · ${title}`, () => {
        const lines = doc.split('\n')
        const start = lines.indexOf('---', 1) + 1
        const nexts = doc.startsWith('---') ? [synced(doc)] : []
        // 新的一段插在每一个空行处（前后各隔一个空行）
        for (let i = start; i < lines.length; i++) if (lines[i] === '') nexts.push([...lines.slice(0, i), '', QUOTE, '', ...lines.slice(i + 1)].join('\n'))
        let n = 0
        for (const next of nexts)
          for (let at = lines.slice(0, start).join('\n').length; at <= doc.length; at++) {
            const v = open(doc)
            v.dispatch({ selection: { anchor: at }, userEvent: 'select' })
            // 光标到了文件最后那个换行后面：真编辑器（TailView）会在文末新起一段
            if (at === doc.length && doc.endsWith('\n')) openTail(v)
            const here = v.state.doc.lineAt(v.state.selection.main.head).text
            merge(v, next, how)
            expect(saved(v)).toBe(next)
            type(v, '我写')
            const out = v.state.doc.toString().split('\n')
            const where = JSON.stringify({ at, here, next, out })
            expect(out.filter((l) => l === QUOTE).length, where).toBe(1)
            expect(out[out.indexOf(QUOTE) + 1]?.includes('我写') ?? false, where).toBe(false)
            // 别的行也都在（打字的那一行除外）
            for (const l of next.split('\n')) if (l && l !== here) expect(out, where).toContain(l)
            n++
          }
        expect(n).toBeGreaterThan(20)
      })
})

it('光标没被插进来的字碰到时不写选区（写了会当成光标离开标题，去改文件名）', () => {
  const v = open('# 标题\n\n甲\n', 4)
  expect(mergeIn(v.state, '---\n类型: 书摘\n---\n# 标题\n\n甲\n')).toEqual({ changes: textChanges('# 标题\n\n甲\n', '---\n类型: 书摘\n---\n# 标题\n\n甲\n') })
  expect(mergeIn(v.state, '# 标题\n\n甲\n')).toBeNull()
})
