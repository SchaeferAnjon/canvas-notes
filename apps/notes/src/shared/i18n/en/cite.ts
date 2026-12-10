import type { Table } from '../core'

/** AI 回答里的引用（task-3e53q）：预览卡、七种东西、⌘点以后右栏留在原来那段对话 */
export const CITE: Table = {
  // ---------- 点链接、⌘ 悬停弹出的预览（cite.tsx、peek/peek.tsx） ----------
  '第 {from}–{to} 行': 'Lines {from}–{to}',
  '第 {line} 行': 'Line {line}',
  '^{block} 那一段': 'Block ^{block}',
  '「{heading}」那一段': 'Section “{heading}”',
  '已在后台标签页中打开《{name}》': '“{name}” opened in a background tab',
  '库中未找到「{label}」': 'Couldn’t find “{label}” in your vault',
  '这个文件不在库里：{path}': 'This file isn’t in your vault: {path}',
  '历史里没有这次提交：{hash}': 'No commit {hash} in your history',
  '已在后台标签页中打开此次改动': 'The change opened in a background tab',
  '《{name}》中未找到 {where}，已打开上次查看的位置': 'Couldn’t find {where} in “{name}”; opened where you left off',
  库根目录: 'Vault root',
  翻到这页: 'Go to page',
  翻到这段: 'Go to passage',
  白板里的一张卡: 'A card on the board',
  打开白板: 'Open board',
  '数据库::一行': 'One row',
  '查看此次改动': 'View change',
  '不在库里：{path}': 'Not in your vault: {path}',
  '库中未找到此笔记': 'Not found in your vault',
  '未找到{where}，打开后定位到上次查看的位置': 'Couldn’t find {where}; opens where you left off',

  // ---------- ⌘点以后右栏留在原来那段对话（ai-head.tsx、命令表） ----------
  '切换到《{name}》的 AI': 'Switch to AI for “{name}”',
  '右栏切到这篇的 AI': 'Switch AI to this note',
  '切换页面后右栏仍为原对话时': 'When you switched pages and the AI sidebar is still on the earlier chat',

  // ---------- 按住 ⌘ 悬停弹出那一篇（peek/peek.tsx，task-hqula） ----------
  '此类文件无法在浮窗中预览，请打开后查看': 'This kind of file can’t be previewed here; open it to see it',
  '预览「{title}」': 'Preview of “{title}”',
}
