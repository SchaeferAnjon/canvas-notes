import { type Extension, Prec } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { layoutLines } from './layout-lines'
import { livePreview } from './live-preview'
import { mdLang } from './md-lang'
import { propsBlock } from './mindmap/props-block'
import { docSides } from './side/doc-side'
import { materialFold } from './video/material-fold'
import { videoDocWidgets } from './video/doc-widgets'
import { atomicBlocks } from './atomic-blocks'
import { baseBlock } from './base/base-block'
import { blockFlow } from './block-flow'
import { blockGaps } from './block-gaps'
import { blockHandles } from './block-handles'
import { blockSelect } from './block-select'
import { blockSource } from './block-source'
import { boardLink, boardsOf, setBoards } from './board-link'
import { docEmbeds, setNoteIndex } from './doc-embeds'
import { docKeys } from './doc-keys'
import { foldBlock } from './fold-block'
import { hiddenGuard } from './hidden-syntax'
import { highlightKeys } from './highlight'
import { blocksField, type EditorHost, editorHost, inCard } from './editor-host'
import { mdWidgets } from './md-widgets'
import { pasteHtml } from './paste-html'
import { slashMenu } from './slash-menu'
import { tailLine } from './tail-line'
import { tidyBlocks } from './tidy-blocks'
import { wysiwyg } from './wysiwyg'
import { docDates } from './todo/doc-dates'
import { whenAssist } from './todo/when-assist'
import './editor-blocks.css'

/**
 * 文档画成什么样（只看的那一半）：打开文档（note-doc.ts）、链接预览浮窗（peek/peek.tsx）、梦游对照（dream/DreamTab.tsx）都用这一套（task-nxz77）。
 * 认 Markdown 的语言（mdLang）、标题、提示块、公式、图片、表格、视频卡和时刻块、位置行藏起来、属性、数据库、折叠块、待办日子、白板链接、嵌入、AI 讲解的旁支小标、块间距。
 * 新加一种块加在这里，几处一起有，不用各处再补一份清单。只读时（EditorState.readOnly）各块自己不让改。
 * 编辑的手感（块把手、/ 菜单、看守藏着的语法、回车退格的块逻辑）在 docEditing。
 */
export function docLook(host: EditorHost): Extension {
  // docDates：待办行尾的日子画成小块、悬停「定日子」（task-kzr3n）
  // mdLang：认 Markdown 的语言（中文标点挨着 ** 也能加粗，task-87ztb），放在这里，几处认法也一样
  return [mdLang(), livePreview, layoutLines, propsBlock, videoDocWidgets, materialFold, docSides, editorHost.of(host), blocksField, baseBlock, foldBlock, mdWidgets, docDates, boardLink, docEmbeds(() => host.path()), blockGaps]
}

/**
 * 白板链接、嵌入要知道库里有哪些笔记：打开的文档由 NoteTab 告诉编辑器；预览浮窗、梦游对照这种只读的自己读一次
 * （有独占一行的 [[…]]、![[…]] 才读），读到了照打开时一样画白板卡、嵌入的白板和那一节
 */
export const noteIndexFeed = ViewPlugin.define((view) => {
  let live = true
  if (/^[ \t]*!?\[\[/m.test(view.state.doc.toString()))
    void window.cn.listNotes().then((notes) => live && view.dispatch({ effects: [setNoteIndex.of(notes), setBoards.of(boardsOf(notes))] }))
  return { destroy: () => void (live = false) }
})

/** 文档模式的块编辑：块把手和菜单、/ 菜单、待办勾选、表格和图片（画成什么样在 docLook，和它一起用） */
export function docEditing(): Extension {
  // whenAssist：写时间认成灰字预览、打 @ 和 ⌥⌘T 弹选择器（task-pd289）
  // tidyBlocks（改完规整，task-axoxy）排在 hiddenGuard 前面、同为最高优先级：过滤器倒着跑，它在看守挪完光标以后最后一个跑
  return [Prec.highest(tidyBlocks), whenAssist, atomicBlocks, blockHandles, blockSelect, blockSource, slashMenu, tailLine, wysiwyg, docKeys, highlightKeys, hiddenGuard, blockFlow, pasteHtml]
}

/**
 * 白板上一张卡（文档里的一段）就地改、在「看全文」里改：和文档一样排好、记号藏着。
 * 打 / 出和文档同一个插入菜单（偏好「白板卡别挂位置行」：空白卡片也能打 /；卡里的标题插 ####，inCard）；
 * 不要块把手、改写法、文末那一行（这些是整篇文档的事，卡里只有这一段）
 */
export function cardEditing(host: EditorHost): Extension {
  return [editorHost.of(host), inCard.of(true), blocksField, baseBlock, foldBlock, mdWidgets, whenAssist, boardLink, atomicBlocks, blockGaps, slashMenu, wysiwyg, docKeys, highlightKeys, hiddenGuard]
}
