/** 回答下面那排换到各处（task-eavzx B 线）：读 PDF、旁支、视频问框、收不收那一套、梦游 */
import type { Table } from '../core'

export const ANSWER_SITES: Table = {
  '查看改动': 'View changes',
  '仍然收下': 'Accept anyway',
  '跟 AI 说': 'Tell AI',
  '说明问题所在，AI 按说明重做此项': 'Tell AI what is off; it redoes this item your way',
  '此对话中未找到该回答（已点击「新对话」）': 'That answer is no longer in this chat (a new chat was started)',
  '将此回答作为引用添加到主对话输入框，不发送': 'Puts this answer into the main chat input as a quote, without sending',
  '到 AI 对话里接着聊': 'Continue in AI chat',
  '将这些问答带到右栏 AI 对话，AI 可读取此帧': 'Takes these questions and answers to the AI chat on the right; AI can see this frame',
  接着问: 'Ask more',
}
