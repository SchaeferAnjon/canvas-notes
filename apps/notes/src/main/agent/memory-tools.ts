/**
 * 记忆的三个 AI 工具（task-9pkxa，设计页「施工要改的地方 › 记忆」）：记一条（memory_add）、忘一条（memory_forget）、搜以前的对话（chats_search）。
 * 开关照设置 › 个性化：「从对话中生成记忆」关着不给前两个，「参考以前的对话」关着不给第三个（这一轮的工具单里就没有）。
 * 记下的写进库里的记忆文件（main/personal.ts），这一轮记了哪几条交回给界面，回答下面说一句「已记住：……」，能当场撤销。
 */
import type { Remembered } from '@cn/ai-chat/host'
import { chatsSearch, memoryAdd, memoryForget, personalSettings } from '../personal'
import type { ToolResult, ToolSpec } from './mcp-server'

type Spec = ToolSpec & { label(a: Record<string, unknown>): string; need: 'gen' | 'ref' }

const short = (s: unknown, n = 24) => {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim()
  return one.length > n ? one.slice(0, n) + '…' : one
}

// ui-text-keep-start：工具的说明写给 AI；label 是步骤行，和别的工具一样
const SPECS: Spec[] = [
  {
    name: 'memory_add',
    description: '记下一条以后对话里用得上的事（用户说「记住……」，或聊出了他在学什么、偏好的讲法、要交的作业和考试日期）。text：一句话，写成第三人称的事实，不带「用户说」。',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: '要记的那一句' } }, required: ['text'] },
    label: (a) => `记住「${short(a.text)}」`,
    need: 'gen',
  },
  {
    name: 'memory_forget',
    description: '删掉一条记忆（用户说「忘掉……」「别记……」）。text：那一条的原话，或里面的几个字。',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: '要忘的那一条（原话或其中几个字）' } }, required: ['text'] },
    label: (a) => `忘掉「${short(a.text)}」`,
    need: 'gen',
  },
  {
    name: 'chats_search',
    description: '搜用户以前在这个库里的 AI 对话（AI 对话、读 PDF），给出最像的几段：在哪段对话、哪天、他问的和回答的开头。用户提到「上次说过的」「以前问过的」时用。',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: '要找的几个词' } }, required: ['query'] },
    label: (a) => `搜索以前的对话「${short(a.query)}」`,
    need: 'ref',
  },
]
// ui-text-keep-end

export const isMemoryTool = (name: string) => SPECS.some((s) => s.name === name)

/** 这一轮给 AI 的记忆工具（照开关） */
export function memorySpecs(): ToolSpec[] {
  const m = personalSettings().memory
  return SPECS.filter((s) => (s.need === 'gen' ? m.gen : m.ref)).map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
}

export const memoryLabel = (name: string, a: Record<string, unknown>) => SPECS.find((s) => s.name === name)?.label(a) ?? name

const day = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 跑一个记忆工具；记下的那条放进这一轮的 remembered。from：从哪记的（「对话《随手记》」） */
export async function runMemoryTool(name: string, args: Record<string, unknown>, turn: { remembered: Remembered[]; from?: string }): Promise<ToolResult> {
  const spec = SPECS.find((s) => s.name === name)
  if (!spec || !memorySpecs().some((s) => s.name === name)) return { text: '这个功能在设置 › 个性化里关着', isError: true }
  try {
    if (name === 'memory_add') {
      const m = await memoryAdd(String(args.text ?? ''), turn.from ?? '对话')
      turn.remembered.push({ id: m.id, text: m.text })
      return { text: `记下了：${m.text}` } // ui-text-keep：回给 AI 的话，不在界面上
    }
    if (name === 'memory_forget') {
      const m = await memoryForget(String(args.text ?? ''))
      return m ? { text: `已删除：${m.text}` } : { text: '没有这一条记忆', isError: true }
    }
    const hits = chatsSearch(String(args.query ?? ''))
    if (!hits.length) return { text: '以前的对话里没找到' }
    return { text: hits.map((h) => `《${h.label}》${day(h.at)}\n问：${h.ask}\n答：${h.answer}`).join('\n\n') }
  } catch (e) {
    return { text: String((e as Error).message ?? e), isError: true }
  }
}
