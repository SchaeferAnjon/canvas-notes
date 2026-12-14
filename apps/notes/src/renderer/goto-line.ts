/**
 * 画布今日和待办详情小卡的「打开笔记，到这一行」（canvas-notes://open?file=<笔记>.md&line=N），
 * AI 回答里引用的「笔记#L12-L18」「笔记#标题」（task-3e53q，cite.tsx）：
 * 等这一篇的编辑器开好（刚开的标签要读文件），光标放到那几行末尾、那几行的顶滚到可视区上方三分之一（同 PDF 跳到段，task-oc3qr；
 * 「笔记#标题」是标题停在最上方）、左边闪一下（同插进文档的那道竖线，贴着那一块）。
 */
import { EditorView } from '@codemirror/view'
import { flashAiRange } from './ai-spot'
import { flashRange } from './insert-flash'
import { NoteDoc } from './note-doc'
import { jumpToHeading } from './heading-jump'

/** el 第一次有了大小（藏着的标签切到前面）时叫 run 一次；已经看得见就马上叫 */
export function whenShown(el: Element, run: () => void) {
  if (el.getClientRects().length) return run()
  const ro = new ResizeObserver(() => {
    if (!el.isConnected) return ro.disconnect()
    if (!el.getClientRects().length) return
    ro.disconnect()
    run()
  })
  ro.observe(el)
}

/**
 * pick：第几行（1 起），或按全文算出哪几行（找不到给 null，只开不跳）。
 * later：标签开在后面（⇧⌘点）：等它切到前面再滚、再闪。
 * heading：pick 找到的头一行是标题（「笔记#标题」）：和目录、大纲同一个跳法，标题停在最上方（heading-jump.ts），再闪那一节；
 * 别的（几行、一段、待办那一行）顶停在可视区上方三分之一。
 * ai：AI 改的那一处（点「AI 正在编辑此笔记」、右栏「修改《…》」，ai-jump.ts）：只滚过去、左边亮 AI 那道竖线（ai-spot.ts），
 * 光标和焦点不动（焦点留在顶上那条上，↓ 接着跳下一处）；pick 可以先去读这次的对比再给。返回找到的那几行（没开成或没找到是 null）
 */
export async function goToLines(
  path: string,
  pick: number | ((text: string) => { from: number; to: number } | null | Promise<{ from: number; to: number } | null>),
  opts: { wait?: number; later?: boolean; heading?: boolean; ai?: boolean } = {},
): Promise<{ from: number; to: number } | null> {
  const t0 = Date.now()
  const wait = opts.wait ?? 4000
  let doc: NoteDoc | undefined
  while (!(doc = [...NoteDoc.open].find((d) => d.path === path)) && Date.now() - t0 < wait) await new Promise((r) => setTimeout(r, 50))
  if (!doc) return null
  // 打开时先放回上次的光标：等它放完再换到这一行
  await new Promise((r) => requestAnimationFrame(() => r(null)))
  const range = typeof pick === 'number' ? { from: pick, to: pick } : await pick(doc.view.state.doc.toString())
  if (!range) return null
  // 这一篇开在任务界面（task-pd1d1，名字叫「待办」的默认）：那一行在任务界面里亮一下；编辑器藏着，不碰它、不给它焦点
  window.dispatchEvent(new CustomEvent('cn:goto-line', { detail: { path, line: range.from } }))
  const view = doc.view
  const go = () => {
    const d = view.state.doc
    const a = d.line(Math.min(Math.max(1, range.from), d.lines))
    const b = d.line(Math.min(Math.max(range.from, range.to), d.lines))
    if (opts.ai) {
      view.dispatch({ effects: EditorView.scrollIntoView(a.from, { y: 'start', yMargin: thirdOf(view) }) })
      return flashAiRange(view, { from: a.from, to: b.to })
    }
    if (opts.heading) jumpToHeading(view, a.number - 1)
    else {
      view.dispatch({ selection: { anchor: b.to }, effects: EditorView.scrollIntoView(a.from, { y: 'start', yMargin: thirdOf(view) }) })
      view.focus()
    }
    flashRange(view, { from: a.from, to: b.to })
  }
  // 那一篇本来就开着、在别的标签后面（⌘点一处链接切过去）：切到前面这一下还没画出来，等它看得见再滚、再闪（以前直接不跳）
  // 只等一会儿：一直藏着的（任务界面里的编辑器）以后再露出来时不再替人跳
  const t1 = Date.now()
  if (view.dom.offsetParent) go()
  else whenShown(view.dom, () => (opts.later || Date.now() - t1 < 1500) && go())
  return range
}

/** 可视区三分之一高（滚的是编辑器外面那层 .body） */
const thirdOf = (view: EditorView) => Math.round((view.dom.closest<HTMLElement>('.body') ?? view.scrollDOM).clientHeight / 3)

export async function goToLine(path: string, line: number, wait = 4000): Promise<boolean> {
  return (await goToLines(path, line, { wait })) !== null
}
