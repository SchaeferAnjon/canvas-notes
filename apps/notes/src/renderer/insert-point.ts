/**
 * 插入点（CN-66 A）和插一块落在哪（task-b9xuk）。
 *
 * 画法：不用 CodeMirror 的 drawSelection（它把整行铺满一块底），用系统选区，只涂选中的字，
 * 颜色是这套主题的强调色 24%（app.css 的 ::selection）。系统光标在文档有焦点时才画，
 * 所以文档没焦点（焦点在右栏网页）时自己画一条「插入点」：2px 强调色、45% 透明、不闪，标出剪进来会落在哪；
 * 只有网页开着时显示（app.css 里 .web-open 才放出来）。
 *
 * 落在哪（blockInsertPos）：所有「往光标处插一块」的入口（剪进文档、AI 回答、记下这一刻、问答块、微信读书划线、网页剪藏、导图）
 * 都经 note-doc 的 insertAtCursor 走这里，不拆开任何一块。以前插在光标所在那一「行」后面：光标在 AI 回答的提示块、引用、列表、
 * 表格里时把那块劈成两半（用户 1209 的视频笔记：记下 01:47 插进了 [!ai] 块中间）。
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorSelection, type EditorState } from '@codemirror/state'
import { layer, RectangleMarker } from '@codemirror/view'
import { blockMarkEnd } from './wysiwyg'

export const insertPoint = layer({
  above: true,
  class: 'cm-insertLayer',
  markers(view) {
    if (view.hasFocus) return []
    const head = view.state.selection.main.head
    return RectangleMarker.forRange(view, 'cm-insertpoint', EditorSelection.cursor(head))
  },
  update: (u) => u.focusChanged || u.selectionSet || u.docChanged || u.geometryChanged,
})

type Tree = ReturnType<typeof syntaxTree>

/** 盖住第 n 行的顶层语法块（段落、标题、引用和提示块、列表、代码块、表格、HTML 注释……）；空行在块和块之间时是 null */
function topAt(state: EditorState, tree: Tree, n: number): { from: number; to: number } | null {
  const line = state.doc.line(n)
  const blank = line.text.trim() === ''
  for (let c = tree.topNode.firstChild; c; c = c.nextSibling) {
    if (c.from > line.to) break
    if (c.to < line.from) continue
    // 空行只挨着一块的头或尾：它在两块之间，不算块里（列表、代码块里面的空行算）
    if (blank && (c.to <= line.from || c.from >= line.to)) continue
    return { from: c.from, to: c.to }
  }
  return null
}

const blankAt = (state: EditorState, n: number) => state.doc.line(n).text.trim() === ''

/**
 * 光标在 pos 时，插一块该放在哪（给 insertBlockAt 的位置：它插在这个位置所在那一行后面）：
 * - 光标在块和块之间的空行上：就在这里；
 * - 光标在一块开头（看得见的第一个字前面，标题、列表、引用的记号不算）：插在这块前面；
 * - 光标在一块里别的地方：插在这块后面，不拆开它。
 * 一块 = 顶层的一个语法块，连同上下不隔空行紧挨着的几块（视频卡、时刻块是一行注释接图片、链接、引文几块拼成的）。
 * from 是 'drop'（拖进来，pos 是松手处）时没有「在一块开头插在它前面」这一条：落在松手那一块后面，松在一行最左边也一样
 * （web-drag-real：松在版心左边的空白里，落点算到「第二段」行首，图跑到了第二段前面）。
 */
export function blockInsertPos(state: EditorState, pos: number, from: 'caret' | 'drop' = 'caret'): number {
  const doc = state.doc
  const p = Math.max(0, Math.min(pos, doc.length))
  const tree = ensureSyntaxTree(state, doc.length, 200) ?? syntaxTree(state)
  const n = doc.lineAt(p).number
  const hit = topAt(state, tree, n)
  if (!hit && blankAt(state, n)) return p
  let first = hit ? doc.lineAt(hit.from).number : n
  let last = hit ? doc.lineAt(hit.to).number : n
  while (first > 1 && !blankAt(state, first - 1)) {
    const up = topAt(state, tree, first - 1)
    first = up ? Math.min(first - 1, doc.lineAt(up.from).number) : first - 1
  }
  while (last < doc.lines && !blankAt(state, last + 1)) {
    const down = topAt(state, tree, last + 1)
    last = down ? Math.max(last + 1, doc.lineAt(down.to).number) : last + 1
  }
  const head = doc.line(first)
  const start = blockMarkEnd(state, head.from) ?? head.from + (/^\s*/.exec(head.text)?.[0].length ?? 0)
  // 光标在一块开头：插在它前面（它上面那一行行尾）。文首那一块没有上一行，照旧插在它后面
  if (from === 'caret' && first > 1 && p <= start) return doc.line(first - 1).to
  return doc.line(last).to
}
