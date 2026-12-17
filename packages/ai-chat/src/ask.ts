/**
 * AI 停下来等用户（纯类型和函数，主进程、存对话的类型也引）：要先问用户的那几下、AI 问用户的选择题。
 * 画出来的按钮在 ask-bar.tsx；2026-12-17 从画布笔记搬来（task-hamet），画布笔记右栏、画布今日右栏共用。
 */

/** 网页上提交表单、登录、付款、上传文件；删除、整篇替换有手写、图片的笔记（task-7e7ls，画布笔记 agent/content-gate.ts） */
export type WebRisk = 'submit' | 'login' | 'pay' | 'upload' | 'delete' | 'replace'
/**
 * 要先问用户的那一下是什么：上面那几样，或者 AI 一轮要挪 6 样以上（move，task-6uzxt）；
 * 跟着这台电脑走时（task-yt3kj）Claude Code 自己的权限设置要问的那一步（tool），AI 问用户的选择题（question，AskUserQuestion）
 */
export type AskRisk = WebRisk | 'move' | 'tool' | 'question'
/** AI 问用户的一道选择题（AskUserQuestion）：题目、短标题、几个选项（选项的 label） */
export interface AskChoice {
  question: string
  header?: string
  options: string[]
}

/** 步骤里和等用户有关的几样：status 是 ask 的那一步没做，risk 是哪一种，choices 是选择题 */
export interface AskStep {
  status: 'run' | 'ok' | 'err' | 'ask'
  risk?: AskRisk
  choices?: AskChoice[]
}

/** 这条回答停在哪一下等用户：最后一个要先问的步骤；没有是 null */
export function askOf<S extends AskStep>(steps: readonly S[] | undefined): (S & { risk: AskRisk }) | null {
  const s = steps?.findLast((x) => x.status === 'ask')
  return s?.risk ? (s as S & { risk: AskRisk }) : null
}
