/**
 * AI 干活时立即发送（task-irkps 方向 A）：AI 对话、旁支（右栏里的、笔记里展开的）共用这一段。
 * 先把这一句插进正在答的那条回答（发送中，排在正在做的那一步后面），再交给主进程那一问的收件箱；
 * 主进程不收（这一问刚好结束、这家只能排队）就拿掉、返回 false，调的人照旧排队。读到了、没来得及交出去的由 ai-chats 的事件处理（mid-seen、mid-back）
 */
import { midSendable, newMid } from '@cn/ai-chat/mid'
import type { Material } from '@cn/ai-chat/materials'
import type { SideWays } from '@cn/ai-chat/side/SideInline'
import { canInterject, canInterjectImages, type EngineId } from '@cn/ai-engines/shared'
import * as C from './ai-chats'

/** mats：带的引用、图（task-irkps 第二轮；图只在这家能收图时给，调的人先看 midSendable） */
export async function steerInto(ai: number, text: string, mats: Material[] = []): Promise<boolean> {
  const mid = newMid(text, 0, mats)
  C.patch(ai, (m) => ({ ...m, mids: [...(m.mids ?? []), { ...mid, after: m.steps?.length ?? 0 }] }))
  const ok = await window.cn.aiTurnInterject(ai, { id: mid.id, text, ...(mats.length ? { mats } : {}) }).catch(() => false)
  if (!ok) C.patch(ai, (m) => ({ ...m, mids: m.mids?.filter((x) => x.id !== mid.id) }))
  return ok
}

/** 停下时：AI 还没读到的那几句从回答里拿掉，返回它们的字（和排着的一起退回问框） */
export function takePending(ai: number): C.Ask[] {
  const out: C.Ask[] = []
  C.patch(ai, (m) => {
    const keep = (m.mids ?? []).filter((x) => x.seen || (out.push({ text: x.text, mats: x.mats ?? [] }), false))
    return { ...m, mids: keep.length ? keep : undefined }
  })
  return out
}

/** 这家在答时能怎么发（问框顶上那一行、能不能带图），宿主按选的引擎算一次 */
export interface SteerCan {
  /** 只能排队时这家的名字（Gemini） */
  only: string | null
  /** 立即发送能带图（Claude Code） */
  images: boolean
  /** 带图时只能排队的这家的名字 */
  noImages: string | null
}

export function steerCan(engine: EngineId, label: string): SteerCan {
  const can = canInterject(engine, { tools: true })
  const images = canInterjectImages(engine, { tools: true })
  return { only: can ? null : label, images, noImages: can && !images ? label : null }
}

/**
 * 对话里的那条旁支（右栏 AI、笔记里展开的「问进那段对话」那一种，旁支的问答在 ai-chats 里）：在答时发一句。
 * 返回 false 是旁支没在答（调的人照常问）；在答时能立即发送就插进去，不能、带图这家收不了、刚好答完的排在这条旁支的队里（side:<编号>）
 */
export function chatSideSteer(id: string, text: string, mats: Material[], can: SteerCan): boolean {
  const ai = C.sideRunning(id)
  if (ai === undefined) return false
  if (!text.trim() && !mats.length) return true
  const q = `side:${id}`
  if (can.only || !midSendable(mats, can.images)) return (C.queueAsk(q, { text, mats }), true)
  void steerInto(ai, text, mats).then((ok) => ok || C.queueAsk(q, { text, mats }))
  return true
}

/** 对话里那条旁支的 SideInline ways */
export function chatSideWays(id: string, can: SteerCan): SideWays {
  const q = `side:${id}`
  const ai = C.sideRunning(id)
  return {
    only: can.only,
    images: can.images,
    noImages: can.noImages,
    queued: C.asksAt(q),
    onQueue: (text, mats) => void ((text.trim() || mats.length) && C.queueAsk(q, { text, mats })),
    onNow:
      can.only || ai === undefined
        ? null
        : (i) => {
            const a = C.dropAsk(q, i)
            if (a) void steerInto(ai, a.text, a.mats).then((ok) => ok || C.queueAsk(q, a))
          },
    onUndo: (i) => C.dropAsk(q, i),
    takeBack: () => [...(ai === undefined ? [] : takePending(ai)), ...C.takeAllAsks(q)],
  }
}
