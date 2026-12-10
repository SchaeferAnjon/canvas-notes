/** 英文表：旁支（第三批，renderer/side/）：问这句的小框、就地展开的旁支、文档和白板卡里的旁支 */
import { count, type Table } from '../core'

export const SIDE: Table = {
  // 旁支里空着回车问的那句（side/name.ts 的 ASK_THIS，发出去照界面语言）
  '讲讲这句': 'Explain this',
  新旁支: 'New side thread',
  // ---------- 选中一句的小框（side/AskBox.tsx；英文提示字只留 Ask about this…，后半句进悬停提示） ----------
  '选中内容': 'Selected sentence',
  '询问 AI': 'Ask about this',
  '更多操作': 'More for this sentence',
  // ---------- 就地展开的旁支（side/SideInline.tsx） ----------
  旁支: 'Side thread',
  '{i} / {n}': '· {i} of {n}',
  收起旁支: 'Close side thread',
  '收起 esc': 'Collapse (esc)',
  旁支的名字: 'Side thread name',
  '新建旁支': 'New side thread on this sentence',
  旁支菜单: 'Side thread menu',
  '回答中…': 'Answering…',
  这条回答: 'This answer',
  插进主对话: 'Insert into main chat',
  '移到主对话': 'Add to main chat',
  '继续提问…': 'Ask more in this side thread…',
  '提问…（↵ 发送「{q}」）': 'Ask about this… (↵ alone: “{q}”)',
  '↵ 发送': '↵ send',
  '删除旁支': 'Delete this side thread',
  // ---------- 文档、白板卡、问框里的旁支（side/doc-side.tsx、file-side.tsx、@cn/ai-chat 的 side/marks.ts） ----------
  '无回答': 'No reply',
  '{n} 问': (p) => count(p.n, 'question'),
  '旁支 · {name}': 'Side thread · {name}',
  '已插入主对话输入框，未发送': 'Inserted into the main chat input; not sent',
  这篇文档的旁支: 'Side threads in this doc',
  '提问后才能重命名此旁支': 'Ask something first, then rename this side thread',
  '原讲解已不存在，此回答未写入文档': 'That explanation is gone, so this answer wasn’t saved to the doc',
  '原讲解已不存在': 'That explanation is gone',
  '原讲解已不存在，此回答未写入': 'That explanation is gone, so this answer wasn’t saved',
  '这句有 {n} 条旁支': (p) => `${count(p.n, 'side thread')} on this sentence`,
  这段总结的旁支: 'Side threads on this summary',
  这段讲解的旁支: 'Side threads on this explanation',
  这个问框的旁支: 'Side threads in this question box',
  '只问不记的旁支无法重命名': 'Side threads that aren’t saved can’t be renamed',
  '{title}（小标 {n}）': '{title} (badge {n})',
  // ---------- 旁支头上的「全能 / 只在库里」（side/SideInline.tsx，task-3e53q） ----------
  全能: 'Full access',
  只在库里: 'Vault only',
  '全能：可读写本机文件、运行命令、联网。': 'Full access: can read and write files on this Mac, run commands and go online.',
  '仅限库内：可读取库中笔记，可在库中新建、重命名、移动、删除笔记；不访问库外文件，不运行命令，不联网。': 'Vault only: can read notes and create, rename, move and delete them in the vault; no files outside it, no commands, no web.',
  '和主对话同一个开关；{where}。': 'Same switch as the main chat; {where}.',
  '在 AI 输入框下方或设置 › AI 中更改': 'change it under the AI input in the right panel, or in Settings › AI',
  '收起旁支后在输入框下方更改': 'close the side thread and change it under the input',
  '从最近里去掉': 'Remove from Recent',
  '开配对的笔记「{name}」': 'Open the paired note “{name}”',
  // ---------- AI 输入框里 @ 点名的文档（@cn/ai-chat 的 mention.tsx，@文档胶囊） ----------
  引用笔记: 'Mention a note',
  'Tab 或 ↵ 选中': 'Finish typing, then press Tab or ↵ to pick',
  '↑↓ 选择 · Tab / ↵ 选中 · esc 关闭': '↑↓ select · Tab / ↵ pick · esc close',
  剪藏的网页: 'Clipped web page',
}
