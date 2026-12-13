/**
 * 全能模式（2026-11-19 用户要的，默认开，AI 输入框下面一键切换，AI 对话和读 PDF 共用）怎么告诉 AI。
 * 系统提示在一个会话里定死（Claude Code 接着聊时一直用会话第一次的，--system-prompt-snapshot；Gemini、OpenCode 只在会话第一段话前面），
 * 开关随时会换：系统提示里两种都写（MODES_RULE），现在是哪种写在每条消息开头（modeLine）
 */
import type { EngineId } from '../../shared/agent'
import { LABELS } from '@cn/ai-engines'
import { BG_AGENT_RULE } from '@cn/ai-engines/shared'
import { answerLine } from '../../shared/answer-lang'

/** 两种模式都写进系统提示的那一段在提示词登记表里（shared/prompts.ts 的 MODES_RULE，设置 › 个性化「全能模式」只能查看） */
export { AI_BLOCK_RULE, MODES_RULE, TODO_REMIND_RULE } from '../../shared/prompts'

/**
 * 每条消息开头的【模式】：现在开没开全能模式、能做什么；下一行【语言】：这一问用哪种语言答（task-zojmg：默认跟界面语言，
 * 用户用别的语言问就跟着问的语言答；界面语言随时会换，所以和模式一样写在每条消息开头，不写死在系统提示里）。
 * said 是用户自己打的那句话，由 answer-lang 看字定用哪种语言
 */
export function modeLine(omni: boolean, engine: EngineId, root: string, said?: string): string {
  const mode = omni
    // ui-text-keep：写给 AI 的提示词，不在界面上
    ? `【模式】全能模式开着：和在终端里用 ${LABELS[engine]} 一样，能读写这台 Mac 上的文件、跑命令、上网、开子 Agent，不用先问；工作目录是库（${root}）。${engine === 'claude' ? BG_AGENT_RULE : ''}`
    // ui-text-keep：写给 AI 的提示词，不在界面上
    : '【模式】全能模式关着：只在库里动手（canvas 这组工具：新建、改写、改名、挪动、删笔记，建文件夹，白板、文档、右栏网页）；看库外的文件、跑命令、上网搜都做不了，用户要这些就请他在 AI 输入框下面打开「全能模式」，不要建议改命令行的权限设置。'
  return `${mode}\n${answerLine(said)}`
}

/**
 * 消息最后再写一遍【语言】（AI 对话、旁支、读 PDF 都接在用户的话后面）：前面软件加的字都是中文，只写在开头时，
 * 真 Claude（Sonnet · Low）在英文界面 9 次里有 1 次照样用中文答「123」；最后读到的那句最管用
 */
export const langTail = (said?: string): string => `\n\n${answerLine(said)}`

/**
 * AI 往笔记里新加的内容一律写成 [!ai] 块（task-dtc34，用户：一眼看得出是 AI 写的，不和自己写的正文混在一起）。
 * 头一行（哪家哪个模型、链回这段对话）每一问不一样，写在每条消息开头的【AI 块】（aiBlockLine）；没包的这一轮结束软件补包（wrapNewBlocks）
 */
/** 每条消息开头的【AI 块】：这一问往笔记里新加的段落包成的头一行 */
export function aiBlockLine(head: string): string {
  // ui-text-keep：写给 AI 的提示词，不在界面上
  return `【AI 块】往笔记里新加的段落写成：> [!ai] ${head}`
}

/**
 * 待办默认提醒（2026-11-24 用户定）：AI 建带钟点的待办默认写「🔔 准时」，用户说了提前多久照说的写。
 * AI 忘了写的这一轮结束软件补（index.ts remindTurn）；用户这一问说了不要提醒（NO_REMIND_RE）就不补
 */
export const NO_REMIND_RE = /不(?:用|要|必)?提醒|别提醒|no reminders?|without (?:a )?reminder|don'?t remind/i
