/**
 * 写在讲解块下面的旁支（笔记里展开的 doc-side、HTML 和视频问框里的 file-side）在答时的立即发送和排队（task-irkps 第二轮）。
 * 这两处的一问记在各自的 pend 里（答好写进文件），插进去的那几句、这一问做了几步、排着的几句记在这里：
 * 按这一问的编号（ai:side 的 id）记 mids，按这条旁支的 key 记排队。和 AI 对话那边同一套做法（ai-steer.ts、ai-chats.ts 的 mid-seen、mid-back），
 * 只是问答不在 ai-chats 里。SideInline 的 ways、每条回答的 mids 从这里取，useSideSteer 跟着变
 */
import { useSyncExternalStore } from 'react'
import { midSeen, midSendable, midsDone, type Mid, newMid } from '@cn/ai-chat/mid'
import type { Material } from '@cn/ai-chat/materials'
import type { SideWays } from '@cn/ai-chat/side/SideInline'
import type { Ask } from '../ai-chats'
import type { SteerCan } from '../ai-steer'
import { ipcOn } from '../crash/ipc'

/** 这一问（编号 →）：插进去的几句、做过的几步（步骤行不画，「第 N 步后」照它数）、它是哪条旁支 */
const turns = new Map<number, { key: string; mids: Mid[]; steps: Set<string> }>()
/** 这条旁支（key →）排着的几句 */
const queues = new Map<string, Ask[]>()
const subs = new Set<() => void>()
let version = 0
const emit = () => {
  version++
  for (const f of subs) f()
}
export const useSideSteer = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => version)

let listening = false
function listen() {
  if (listening) return
  listening = true
  ipcOn(window.cn.onAiEvent, 'cn.onAiEvent')((id, e) => {
    const t = turns.get(id)
    if (!t) return
    if (e.type === 'tool') {
      if (!t.steps.has(e.id)) (t.steps.add(e.id), emit())
    } else if (e.type === 'mid-seen') {
      t.mids = midSeen(t.mids, e.id, t.steps.size) ?? []
      emit()
    } else if (e.type === 'mid-back') {
      // 没来得及交给 AI 的：拿掉，排到这条旁支的最前面，这一问答完就发
      const back = t.mids.filter((m) => e.ids.includes(m.id))
      t.mids = t.mids.filter((m) => !e.ids.includes(m.id))
      queues.set(t.key, [...back.map((m) => ({ text: m.text, mats: m.mats ?? [] })), ...(queues.get(t.key) ?? [])])
      emit()
    }
  })
}

/** 这条旁支开始问一问（编号是 ai:side 的 id） */
export function sideTurnStart(id: number, key: string) {
  listen()
  turns.set(id, { key, mids: [], steps: new Set() })
}

/** 这一问答完：交出去了、没回报读到的算读到了（mids 留着画在那条回答上，直到写进文件） */
export function sideTurnEnd(id: number) {
  const t = turns.get(id)
  if (!t) return
  t.mids = midsDone(t.mids, t.steps.size) ?? []
  emit()
}

/** 这一问的插话（画在回答里） */
export const sideMids = (id: number): Mid[] | undefined => {
  const m = turns.get(id)?.mids
  return m?.length ? m : undefined
}

/** 排在最前的那句（答完接着发） */
export function sideNext(key: string): Ask | null {
  const [a, ...rest] = queues.get(key) ?? []
  if (!a) return null
  queues.set(key, rest)
  emit()
  return a
}

async function steer(id: number, text: string, mats: Material[]): Promise<boolean> {
  const t = turns.get(id)
  if (!t) return false
  const mid = newMid(text, t.steps.size, mats)
  t.mids = [...t.mids, mid]
  emit()
  const ok = await window.cn.aiTurnInterject(id, { id: mid.id, text, ...(mats.length ? { mats } : {}) }).catch(() => false)
  if (!ok) {
    t.mids = t.mids.filter((m) => m.id !== mid.id)
    emit()
  }
  return ok
}

const queue = (key: string, a: Ask) => {
  queues.set(key, [...(queues.get(key) ?? []), a])
  emit()
}

/** 在答（running 是这一问的编号）时发一句：能立即发送就插进去，不能、带图这家收不了、刚好答完的排队 */
export function sideSteer(key: string, running: number, text: string, mats: Material[], can: SteerCan) {
  if (!text.trim() && !mats.length) return
  if (can.only || !midSendable(mats, can.images)) return queue(key, { text, mats })
  void steer(running, text, mats).then((ok) => ok || queue(key, { text, mats }))
}

/** 这条旁支的 SideInline ways（running：在答的那一问的编号） */
export function sideWays(key: string, running: number | undefined, can: SteerCan): SideWays {
  const qs = queues.get(key) ?? []
  const drop = (i: number) => {
    const a = qs[i]
    if (!a) return null
    queues.set(key, qs.filter((_, j) => j !== i))
    emit()
    return a
  }
  return {
    only: can.only,
    images: can.images,
    noImages: can.noImages,
    queued: qs,
    onQueue: (text, mats) => void ((text.trim() || mats.length) && queue(key, { text, mats })),
    onNow:
      can.only || running === undefined
        ? null
        : (i) => {
            const a = drop(i)
            if (a) sideSteer(key, running, a.text, a.mats, can)
          },
    onUndo: drop,
    takeBack: () => {
      const t = running === undefined ? undefined : turns.get(running)
      const pending = t ? t.mids.filter((m) => !m.seen) : []
      if (t) t.mids = t.mids.filter((m) => m.seen)
      const all = [...pending.map((m) => ({ text: m.text, mats: m.mats ?? [] })), ...(queues.get(key) ?? [])]
      queues.delete(key)
      emit()
      return all
    },
  }
}
