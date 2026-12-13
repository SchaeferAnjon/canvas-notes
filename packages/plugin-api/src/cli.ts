/**
 * 本机 AI 命令行（task-ubzwo B 线）：只给画布笔记自带的插件（清单 canvas_notes.privileged 写 "ai.cli"）。
 * 插件自己挑用哪家命令行（Claude Code、Codex、Gemini CLI、OpenCode）问一次，不给工具；看在不在、登录没有不真的问。
 * 翻译用它：用户在翻译设置里选的那一家，不跟着 AI 对话走。和 AI 浮窗同一套接法，各起各的进程，工作目录是插件自己的文件夹。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './main'
export type CliEngineId = 'claude' | 'codex' | 'gemini' | 'opencode'

export interface CliApi {
  /** 不挑模型时 Claude Code 用的快模型（翻译服务那一行写它） */
  readonly fastModel: string
  /** 这一家能不能用：能用、没登录、没装 */
  state(id: CliEngineId): 'ok' | 'login' | 'missing'
  /** 问一次（不给工具）；pick：用户选的模型、想多久（不给：Claude Code 用快模型，别家用它自己的默认） */
  ask(id: CliEngineId, system: string, prompt: string, signal: AbortSignal, onText: (delta: string) => void, pick?: { model?: string; effort?: string }): Promise<string>
}

declare module './main' {
  interface MainContext<S> {
    /** 只给清单里写了 privileged: "ai.cli" 的自带插件；没写的一用就报错 */
    cli(): CliApi
    /** AI 没答出来时的原话认成哪一种（和 AI 对话、边读边问同一套）：status 是 API 回的 HTTP 状态码 */
    aiErrorCode(raw: string, status?: number): string
  }
}
