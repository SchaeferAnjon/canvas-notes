/**
 * 问 AI 带图、选模型（A 线，task-ubzwo）：
 * - chrome.canvasNotes.ai.ask 的问题里能带几张图（images），能指定用哪个模型（model，取自 models()）；
 * - chrome.canvasNotes.ai.models()：这台 Mac 上能用的模型（和设置 › AI 里列的同一份），没登录的写 login；
 * - 受信任的插件在主进程里拿 ctx.ai：同样这几样，另有不带「来自插件」那句的问法（软件自带的插件和软件自己问的一样）。
 */

/** 问题里带的一张图 */
export interface AiImage {
  /** image/png、image/jpeg */
  type: string
  /** base64 */
  data: string
}

/** 一个能用的模型 */
export interface AiModel {
  /** 「claude:sonnet」这样：问的时候写进 model */
  id: string
  /** 哪一家（claude、codex、gemini、anthropic……） */
  engine: string
  /** 这一家里的哪个模型；用这一家默认的是空字 */
  model: string
  /** 给人看的名字（「Claude Code · Sonnet」） */
  label: string
  /** ok 能用；login 本机命令行没登录 */
  state: 'ok' | 'login'
}

declare module './api' {
  interface AiApi {
    /** 这台 Mac 上能用的模型（设置 › AI 里找到的每一家） */
    models(): Promise<AiModel[]>
    /** 问一次，带图、指定模型（images、model 见 AiAskMore；要 ai） */
    ask(q: { prompt: string; system?: string } & AiAskMore, opts?: { onText?: (delta: string) => void }): Promise<string>
  }
}

/** ai.ask 的问题多出来的两样（chrome.canvasNotes.ai.ask(q) 的 q 照样写，多写 images、model） */
export interface AiAskMore {
  /** 带的图（框一块问、截图问）；要用的那家看得懂图 */
  images?: AiImage[]
  /** 用哪个模型（AiModel.id）；不给用设置 › AI 里选的 */
  model?: string
}

/** 受信任的插件在主进程里拿到的 AI（ctx.ai） */
export interface MainAi {
  /** 设置 › AI 里「AI 对话」选的那一家 */
  chat(): { engine: string; model: string; label: string }
  /** 快模型那一家的名字（「用哪家 AI」那一行） */
  label(): string
  models(): AiModel[]
  /** 问一次（不给工具）：model 不给用 AI 对话选的那一家；images 一起交过去 */
  ask(q: { system: string; prompt: string } & AiAskMore, signal: AbortSignal, onText?: (delta: string) => void): Promise<string>
  /** 用快模型问一次（摘要、核对这类短活） */
  fast(system: string, prompt: string, signal: AbortSignal): Promise<string>
  /**
   * 一段提示词现在生效的字（设置 › 个性化，task-9pkxa）：插件在清单 canvas_notes.prompts 里登记的写「<插件 id>:<id>」，
   * 软件自带的写它的 id（翻译是 translate）。用户关了是空串，改过的是用户那份
   */
  prompt(id: string): string
  /**
   * 自定义指令带进这个功能时接在系统提示后面的那一段（前面带空行）；「用于」没勾、没写是空串。
   * feature：chat、pdf、video、selbar、cmd、dream、course、cards、translate
   */
  custom(feature: string): string
}

declare module './main' {
  interface MainContext<S> {
    ai: MainAi
  }
}
