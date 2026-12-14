/**
 * AI 对话里的旁支问一句（task-4edsc 方向 A「就地展开」）：右栏 AI 对话（AiPanel）和笔记里展开的同一条旁支（doc-side.tsx，task-63npl）共用这一套，
 * 问答都进这个地方那段对话里的同一条旁支（ai-chats.ts），两边画的是同一份，所以哪边问另一边都跟着变。
 * 第一问从这个地方主对话的会话分叉，之后接着旁支自己的会话；旁支的问答和主对话分开存，不往主对话里加东西。
 * 发问那一刻「旁支」开着（noteAt）就记进那篇，挂在被问那一问的 AI 回答下面（ai-note-chat.ts noteOne）
 */
import type { AgentContext, EngineId } from '../../shared/agent'
import type { Mention } from '@cn/ai-chat/mentions'
import type { NoteTarget } from '../../shared/ai-note'
import { imageNames, type Material } from '../../shared/materials'
import * as C from '../ai-chats'
import { noteOne } from '../ai-note-chat'
import { ASK_THIS } from './name'

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export interface ChatSideAsk {
  /** 哪段对话（地方的 key、名字） */
  place: { key: string; label: string }
  /** 哪条旁支 */
  id: string
  /** 问的话（空着是「讲讲这句」，只在第一问） */
  text: string
  mats: Material[]
  /** 旁支输入框里 @ 点名的文档：交给 AI（并进这一轮的「@ 点名的笔记」），问的那条里画成胶囊 */
  mentions?: Mention[]
  engine: EngineId
  /** 「Claude Code · Opus 5.5」：回答头上写谁答的 */
  by: string
  req: { model?: string; effort?: string }
  context: AgentContext
  /** 「旁支」开着时记进哪篇 */
  noteAt: NoteTarget | null
  /** 这段对话挂着的那篇（【出图存哪】照它写，task-009pm） */
  figNote?: string | null
  /** 新消息的编号（全软件不重） */
  newId(): number
  /** AI 动了库里的文件（提交了、没提交上） */
  onChanged?(): void
}

/** 这一问 @ 点名的并进这一轮交给 AI 的「@ 点名的笔记」（对话里点过的在前，不重） */
export function withMentions(c: AgentContext, named: readonly Mention[]): AgentContext {
  if (!named.length) return c
  const had = c.mentions ?? []
  return { ...c, mentions: [...had, ...named.map((m) => m.path).filter((p) => !had.includes(p))] }
}

export async function askChatSide(o: ChatSideAsk): Promise<void> {
  const key = o.place.key
  const side = C.chatOf(key).sides.find((s) => s.id === o.id)
  if (!side || C.sideRunning(o.id) !== undefined) return
  const q = o.text.trim() || (side.msgs.some((m) => m.role === 'user') ? '' : ASK_THIS)
  if (!q) return
  const uid = o.newId()
  const aid = o.newId()
  const now = Date.now()
  const { mats, noteAt } = o
  const named = o.mentions ?? []
  C.updateSides(key, (all) => all.map((s) => (s.id === o.id ? { ...s, msgs: [...s.msgs, { id: uid, role: 'user', text: q, time: now, ...(mats.length ? { mats } : {}), ...(named.length ? { mentions: named } : {}), ...(noteAt ? { noteAt } : {}) }, { id: aid, role: 'ai', text: '', time: now, pending: true, live: true, engine: o.engine, by: o.by }] } : s)))
  C.setSideRunning(o.id, aid)
  // 被问的那一轮：那条回答和它前面那一问（分叉不了时放在第一问前面）
  const all = C.chatOf(key).msgs
  const i = all.findIndex((m) => m.id === side.msg)
  const answer = all[i]?.text ?? ''
  const ask = all
    .slice(0, Math.max(0, i))
    .reverse()
    .find((m) => m.role === 'user')?.text
  const pasted = imageNames(mats)
  try {
    const r = await window.cn.aiSide({
      id: aid,
      engine: o.engine,
      place: o.place,
      text: q,
      side: { id: o.id, quote: side.quote, ...(ask ? { ask } : {}), history: `【那一轮】\n${ask ? `他问：${ask}\n` : ''}你答：${answer.slice(0, 3000)}` },
      context: withMentions(o.context, named),
      ...(o.figNote ? { figNote: o.figNote } : {}),
      ...o.req,
      ...(pasted.length ? { pasted } : {}),
      ...(mats.length ? { mats } : {}),
    })
    C.patch(aid, (m) => ({ ...m, pending: false, live: false, text: r.text || m.text || '', ...(r.error ? { error: r.error } : {}), ...(r.commit ? { change: { commit: r.commit, kinds: r.kinds, ...(r.only ? { only: r.only } : {}), ...(r.moved ? { moved: r.moved } : {}) } } : {}), ...(r.only ? { done: '已修改，已记入历史（和别的改动在同一次提交里）' } : {}) }))
    if (r.commit || r.failed) o.onChanged?.()
    if (noteAt && !r.error) void noteOne(key, aid, noteAt, o.place.label)
  } catch (e) {
    C.patch(aid, { pending: false, live: false, error: errText(e) })
  } finally {
    C.setSideRunning(o.id, null)
  }
}
