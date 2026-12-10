/** 英文表：在这一页里找（⇧⌘F，renderer/find/：找的条，和文档、网页、PDF、白板里接它的那几处） */
import type { Table } from '../core'

export const FIND: Table = {
  // ---------- 找的条（FindBar） ----------
  上一个: 'Previous',
  下一个: 'Next',
  换成: 'Replace with',
  替换: 'Replace',
  全部替换: 'Replace all',
  '未找到 · 在全库中查找 {key}': 'No matches · Search the whole vault with {key}',

  // ---------- 各页面的找的条 ----------
  '在此笔记中查找': 'Find in this note',
  区分大小写: 'Match case',
  '在此白板中查找': 'Find on this board',
  '在此 PDF 中查找': 'Find in this PDF',
  '正在逐页查找…': 'Searching page by page…',
  '在此网页中查找': 'Find on this page',
  '在对话中查找': 'Find in this chat',

  // ---------- 菜单栏「编辑」 ----------
  '菜单栏::编辑': 'Edit',
  '菜单栏::查找': 'Find in Page',
  '菜单栏::朗读': 'Speech',

  // ---------- 命令表 ----------
  '在此页中查找': 'Find in page',
  '在文档、网页、PDF、白板、导图、AI 对话中查找；全库搜索 ⌘K / ⌘F': 'Find text in the doc, web page, PDF, board, mind map or AI chat; ⌘K / ⌘F searches the whole vault',
}
