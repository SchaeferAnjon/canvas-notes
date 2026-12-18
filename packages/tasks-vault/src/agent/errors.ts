/**
 * Agent 接口的出错（规格第 6 节）：{ ok: false, error: { code, message, fix, choices? } }，命令的退出码跟着代码走。
 * fix 是 Agent 能照着做的一句话。提示文字跟界面语言（zh / en）。
 */
export const ERROR_EXIT = {
  BAD_DATE: 2,
  BAD_TIME: 2,
  BAD_REPEAT: 2,
  BAD_ARGS: 2,
  MISSING_TITLE: 2,
  MISSING_TIME: 2,
  NEEDS_DATE: 2,
  NEEDS_END: 2,
  TOO_MANY: 2,
  NOT_FOUND: 3,
  NOTE_NOT_FOUND: 3,
  AMBIGUOUS_NOTE: 3,
  HABIT_NOT_FOUND: 3,
  CHANGED: 3,
  UNDO_GONE: 3,
  USER_DECLINED: 4,
  NEEDS_APP: 4,
  READ_ONLY_NOTE: 5,
  READ_ONLY_CALENDAR: 5,
  SANDBOXED: 5,
  ACCESS_OFF: 5,
  READ_ONLY_ACCESS: 5,
  BAD_KEY: 5,
  INTERNAL: 1,
} as const

export type ErrorCode = keyof typeof ERROR_EXIT
export const ERROR_CODES = Object.keys(ERROR_EXIT) as ErrorCode[]

export type Lang = 'zh' | 'en'

export interface ErrorBody {
  code: ErrorCode
  message: string
  fix: string
  choices?: string[]
}

export class AgentError extends Error {
  readonly code: ErrorCode
  readonly fix: string
  readonly choices?: string[]
  constructor(code: ErrorCode, message: string, fix: string, choices?: string[]) {
    super(message)
    this.code = code
    this.fix = fix
    if (choices?.length) this.choices = choices
  }
  body(): ErrorBody {
    return { code: this.code, message: this.message, fix: this.fix, ...(this.choices ? { choices: this.choices } : {}) }
  }
}

export const exitOf = (code: ErrorCode): number => ERROR_EXIT[code] ?? 1

/** 中英两句挑一句 */
export const say = (lang: Lang, zh: string, en: string): string => (lang === 'en' ? en : zh)

/** 访问不让的几种（第 6 节最后一行）：总开关关着、这家只读、密钥不对 */
export function accessError(lang: Lang, code: 'ACCESS_OFF' | 'READ_ONLY_ACCESS' | 'BAD_KEY', who: string): AgentError {
  const fix = say(lang, '告诉用户去 设置 › 对外接口 打开', 'Ask the user to change it in Settings › External access')
  if (code === 'ACCESS_OFF') return new AgentError(code, say(lang, '画布今日的对外接口关着', 'Canvas Today’s external access is turned off'), fix)
  if (code === 'READ_ONLY_ACCESS') return new AgentError(code, say(lang, `${who} 只能读，不能改`, `${who} has read-only access`), say(lang, '告诉用户去 设置 › 对外接口 把它改成「读和写」', 'Ask the user to set it to “Read and write” in Settings › External access'))
  return new AgentError(code, say(lang, '密钥不对（断开过或换过）', 'The key is not recognized (it was disconnected or replaced)'), say(lang, '告诉用户去 设置 › 对外接口 重新安装这一家', 'Ask the user to install this app again in Settings › External access'))
}

export function declined(lang: Lang): AgentError {
  return new AgentError('USER_DECLINED', say(lang, '用户拒绝了，或 120 秒内没有回答', 'The user declined, or did not answer within 120 seconds'), say(lang, '不要再试，也不要换别的办法做', 'Do not retry and do not try another way to do it'))
}

export function needsApp(lang: Lang): AgentError {
  return new AgentError('NEEDS_APP', say(lang, '这一步要用户在画布今日里确认，但画布今日打不开', 'This needs the user to confirm in Canvas Today, but Canvas Today could not be opened'), say(lang, '请用户打开画布今日，再试一次', 'Ask the user to open Canvas Today, then try again'))
}

export function sandboxed(lang: Lang): AgentError {
  return new AgentError('SANDBOXED', say(lang, '沙盒挡住了，连不上画布今日', 'The sandbox blocked the connection to Canvas Today'), say(lang, '改用 MCP 工具，或申请在沙盒外运行这条命令', 'Use the MCP tools instead, or ask to run this command outside the sandbox'))
}
