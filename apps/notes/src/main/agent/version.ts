import { textHash } from '../../shared/prompts'

/**
 * 接着聊的会话认哪一版系统提示（AI 对话 AGENT_VERSION、读 PDF TUTOR_VERSION）：版本号加上现在这份系统提示的指纹。
 * 设置 › 个性化里改了、关了一段提示词，开关了记忆，系统提示就变了：Claude Code 接着聊时一直用会话第一次的系统提示，旧会话不再接着聊，开新的、补上最近几轮。
 * 数字：版本 × 一百万 + 指纹取模（和以前只记版本号的对不上，升级后旧会话开新的一次）
 */
export const systemVersion = (base: number, system: string) => base * 1_000_000 + (parseInt(textHash(system), 16) % 1_000_000)
