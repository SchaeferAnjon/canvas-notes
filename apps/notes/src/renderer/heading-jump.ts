/**
 * 跳到这篇文档里的一个标题：标题停在文档可视区最上方（顶上留 24），光标放到标题末尾，焦点回到正文。
 * 全软件跳到标题都走这里（2026-11-26 用户定「大纲跳转同一套」，11-27 定链接也照这样）：
 * 中间的目录浮层（doc-toc.tsx）、右栏「大纲」（shell/OutlineView.tsx）、
 * 点「笔记#标题」的链接、AI 回答里的出处、梦游对照里的链接、嵌进来的一节「去原文」（都经 cite.tsx 的 openCite → goto-line.ts）；
 * 链接悬停预览卡里滚到标题也用同一个滚法（peek/peek.tsx 的 headingScroll）。
 */
import { EditorView } from '@codemirror/view'

/** 标题离文档可视区顶的空 */
export const HEADING_TOP_GAP = 24

/** 把 pos 所在的标题滚到可视区最上方（只滚，不动光标和焦点） */
export const headingScroll = (pos: number) => EditorView.scrollIntoView(pos, { y: 'start', yMargin: HEADING_TOP_GAP })

/** line：标题在第几行（从 0 数，同 docOutline 给的） */
export function jumpToHeading(view: EditorView, line: number) {
  const doc = view.state.doc
  const l = doc.line(Math.min(doc.lines, Math.max(0, line) + 1))
  view.dispatch({ selection: { anchor: l.to }, effects: headingScroll(l.from) })
  view.focus()
  hold(view, l.from)
}

/**
 * 刚打开的一篇（点链接过来）：标题上面那些行的高度先是估的，一两百毫秒里才量准（实测正文总高少了 2.4 像素）；
 * 正文滚在编辑器外面那层（.body），编辑器量准以后不替外层找补，标题就停得比目录点的高两三像素。
 * 跳完一秒内正文高度一变就再把标题对到顶上一次；用户自己滚、按键、点了就不管。
 */
let release: (() => void) | null = null
const STOP_ON = ['wheel', 'keydown', 'mousedown', 'touchstart'] as const
function hold(view: EditorView, at: number) {
  release?.()
  const ro = new ResizeObserver(() => at <= view.state.doc.length && view.dispatch({ effects: headingScroll(at) }))
  const stop = () => {
    ro.disconnect()
    clearTimeout(timer)
    for (const e of STOP_ON) document.removeEventListener(e, stop, true)
    if (release === stop) release = null
  }
  const timer = setTimeout(stop, 1000)
  release = stop
  for (const e of STOP_ON) document.addEventListener(e, stop, true)
  ro.observe(view.contentDOM)
}
