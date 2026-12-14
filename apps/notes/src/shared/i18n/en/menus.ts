/** 英文表：右键菜单（renderer/ctx/ 里的 file-menu、web-menu、message-menu、link-row-menu、move-menu、board-ops、menu） */
import type { Table } from '../core'

export const MENUS: Table = {
  // ---------- 文件、文件夹的右键（ctx/file-menu.ts） ----------
  单独打开笔记: 'Open note only',
  在白板中打开笔记: 'Open note as board',
  新建笔记并在白板中打开: 'New note as board',
  '只打开笔记，网页不跟着开': 'Open note without web page',
  解除和网页的配对: 'Unpair web page',
  取消置顶: 'Unpin',
  '右键菜单::置顶': 'Pin',
  拷贝双链: 'Copy wiki link',
  // 导出一篇文档（export-doc.tsx）
  '导出为 Markdown…': 'Export as Markdown…',
  '白板 / 数据库暂不支持导出': 'Whiteboards and databases can’t be exported yet',
  '已导出 PDF：{name}': 'Exported PDF: {name}',
  '导出 PDF 失败：{why}': 'Couldn’t export PDF: {why}',
  '已导出为 Markdown：{name}': 'Exported as Markdown: {name}',
  '导出 Markdown 失败：{why}': 'Couldn’t export Markdown: {why}',
  打开首页: 'Open home',
  '在新标签页中打开首页': 'Open home in new tab',

  // ---------- 网页里的右键（ctx/web-menu.ts）、书签和历史一行（ctx/link-row-menu.ts） ----------
  在中间栏打开: 'Open in center',
  拷贝链接: 'Copy link',
  '剪藏到收件箱': 'Clip to Inbox',
  拷贝图片地址: 'Copy image address',
  '保存到附件': 'Save to Attachments',
  '已将图片保存到 {path}': 'Image saved to {path}',
  插进文档: 'Insert into doc',
  '已将图片剪藏到文档光标处': 'Image clipped at the cursor',
  '问 AI 这张图': 'Ask AI about this image',
  '右栏 AI 未打开': 'The AI panel isn’t open',
  '剪藏到文档': 'Clip to doc',
  // 问 AI 时输入框里那块引用的来源
  '网页《{title}》': 'Web page “{title}”',
  重新载入: 'Reload',
  显示原文: 'Show original',
  翻译网页: 'Translate page',
  '删除书签': 'Delete bookmark',

  // ---------- AI 对话里一条消息的右键（ctx/message-menu.ts） ----------
  '拷贝为 Markdown': 'Copy as Markdown',

  // ---------- 「移到」子菜单（ctx/move-menu.ts） ----------
}
