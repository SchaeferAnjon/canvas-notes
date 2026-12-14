/**
 * 全能模式下命令行自己的一步要不要先点头（手机全能模式、画布今日：给了 confirm 的场合）：四家同一道。
 * Claude Code 的 PreToolUse 钩子、Codex / Gemini / OpenCode 的审批请求（@cn/ai-engines 的 gate-map.ts 先换成 Claude Code 的叫法）
 * 都交到这里：stepDanger 判，安全的直接放行，删、推送、发消息、上传、改库外东西的先问（两颗按钮），没点头的返回交给 AI 的那句话。
 * 删、整篇覆盖有手写、图片的笔记（content-gate.ts 的 stepHit，task-7e7ls）也在这里先问。
 * Mac 桌面不给 confirm：只有手写、图片那一样先问（contentStepGate，在对话里问、下一轮再做），别的照旧不问
 */
import { type DangerKind, stepDanger } from '../mobile-ai/danger'
import { stepLabel } from './tools'
import { type ContentHit, hitAsk, hitLabel, passAsked, stepHit } from './content-gate'
import { vaultAt } from '../note-content'

export type StepConfirm = (s: { id: string; label: string; code?: string; kind: DangerKind }) => Promise<boolean>

/** EngineRun.beforeTool：turn 是这一轮的编号（步骤行的 id 是「turn-这一步的 id」，问的那一行和步骤行是同一行）；no 是没点头时交给 AI 的话 */
export function stepGate(root: string, turn: number, confirm: StepConfirm, no: () => string) {
  const v = vaultAt(root)
  return async (tool: string, input: Record<string, unknown>, id?: string): Promise<string | null> => {
    const d = stepDanger(tool, input, v.root)
    const hit = d && d.kind !== 'delete' ? null : await stepHit(v, tool, input)
    const kind = hit?.kind ?? d?.kind
    if (!kind) return null
    const shown = stepLabel(tool, input, v.root)
    const ok = await confirm({ id: `${turn}-${id ?? Math.random().toString(36).slice(2, 8)}`, label: `等你点头：${hit ? hitLabel(hit) : d!.label}`, ...(shown.code ? { code: shown.code } : {}), kind })
    return ok ? null : no()
  }
}

/**
 * Mac 桌面全能模式的 EngineRun.beforeTool：只管删、整篇覆盖有手写、图片的笔记。不放行时返回「先问」那句（AI 在对话里问、停下），
 * asked(这一步的 id, hit) 让调的人把这一步的步骤行画成「等你点头」；问过、用户回了话的下一轮同一步放行
 */
export function contentStepGate(root: string, turn: number, asked: (id: string, hit: ContentHit) => void) {
  const v = vaultAt(root)
  return async (tool: string, input: Record<string, unknown>, id?: string): Promise<string | null> => {
    const hit = await stepHit(v, tool, input)
    if (!hit || passAsked(turn, hit)) return null
    asked(`${turn}-${id ?? ''}`, hit)
    return hitAsk(hit, false)
  }
}
