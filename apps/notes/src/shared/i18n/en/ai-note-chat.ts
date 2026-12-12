/** 英文表：别处的 AI 对话记笔记开关（2026-11-24 方向 A，renderer/AiPanel.tsx、ai-note-target.tsx）：记进哪篇、补进去、⋯ 记进 / 拿掉 */
import { count, type Table } from '../core'

export const AI_NOTE_CHAT: Table = {
  '无法保存开关：{why}': (p) => `Switch not saved: ${p.why}`,
  '前 {n} 条旁支未记录': (p) => `${count(p.n, 'earlier side thread')} not noted`,
  '仅移除这一问写入的内容': 'Removes only the lines written for this question',
  '记录到笔记…': 'Note it…',
  '选择要记录到的笔记': 'Pick a note first, then note this answer',
  '仅记录这一条（开关关闭时也可用）': 'Notes just this answer, even with the switch off',
  '回答后记录到《{name}》': (p) => `Answers go into “${p.name}”`,
  '被问的那条回答不在《{name}》里，旁支没记': (p) => `The answer this side thread branched from isn’t in “${p.name}”, so it wasn’t noted`,
  '阅读文档时的默认：记录关、旁支关。更改后下次照此设置。': 'Default for documents: notes off, side threads off. Change them and the next document chat follows your choice.',
  '以后在{place}对话时，每次打开「记笔记」都先询问。': (p) => `Chats in ${p.place} ask this each time you turn on “Take notes”.`,
  这篇本身: 'This note itself',
  选的: 'Picked',
  选着的: 'Current',
  收件箱新建一篇: 'New note in Inbox',
  '搜索笔记…': 'Find a note…',
  '搜索笔记': 'Find a note',
  '输入名称搜索笔记': 'Type a name to find a note',
  '没有名字里带「{q}」的笔记': (p) => `No note named with “${p.q}”`,
  '库中尚无笔记': 'No notes in this vault yet',
}
