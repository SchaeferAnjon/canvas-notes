/**
 * 梦游的账和日志（task-k0v8u 梦游界面重新设计，用户定「大段统计折进左栏底部『统计』」）：
 * 每次问 AI 数一次（按模型分）、记一行日志：几点、做什么用、哪家哪个模型、用了多久、回了几条、出没出错。
 * 不记问的话、不记回答、不记任何 key。日志每晚一个文件，在软件设置目录里（dream-main.ts 给路径），统计弹层「查看日志」在访达里显示它。
 * 不碰 Electron。
 */
import { mkdir } from 'node:fs/promises'
import { atomicAppend } from '@cn/atomic'
import { dirname } from 'node:path'
import { isClashPrompt } from '../shared/clash'
import { jsonArrayIn } from '../shared/dream-judge'
import { isTimelinePrompt } from '../shared/timeline'
import { isWikiPrompt } from '../shared/wiki-judge'
import { isEntryLinkPrompt, isEntryPrompt } from '../shared/wiki-entry'
import { isJudgePrompt } from './dream-judge'

type AskFn = (system: string, prompt: string, signal?: AbortSignal) => Promise<string>

/** 这一问做什么用（日志里那一列；照提示词开头认，不记提示词本身） */
export function purposeOf(prompt: string): string {
  if (isJudgePrompt(prompt)) return '补双链判断'
  if (isWikiPrompt(prompt)) return 'Wiki 链接判断'
  if (isClashPrompt(prompt)) return '检查冲突'
  if (isTimelinePrompt(prompt)) return '排时间线'
  if (isEntryPrompt(prompt) || isEntryLinkPrompt(prompt)) return '词条页'
  return /^命令：(\S+)/.exec(prompt)?.[1] ?? '其他'
}

/** 回了几条：JSON 数组几项（时间线是几处），不是 JSON 的算 1 条，空的算 0 */
export function resultCount(reply: string): number {
  const nodes = /"nodes"\s*:\s*\[([\s\S]*?)\]\s*\}/.exec(reply)
  if (nodes) return (nodes[1]!.match(/"l"\s*:/g) ?? []).length
  const arr = jsonArrayIn(reply)
  if (arr) return arr.length
  return reply.trim() ? 1 : 0
}

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (t: number) => {
  const d = new Date(t)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** 一晚的账：wrap 包一层问 AI 的函数，问一次数一次、记一行 */
export class DreamMeter {
  calls = 0
  private by = new Map<string, number>()
  private writing: Promise<void> = Promise.resolve()
  constructor(private readonly logFile?: string) {}

  wrap<F extends AskFn>(ask: F, by: string): F {
    return (async (system: string, prompt: string, signal?: AbortSignal) => {
      const start = Date.now()
      this.calls++
      this.by.set(by, (this.by.get(by) ?? 0) + 1)
      try {
        const out = await ask(system, prompt, signal)
        this.log(start, purposeOf(prompt), by, resultCount(out), null)
        return out
      } catch (e) {
        this.log(start, purposeOf(prompt), by, 0, (e as Error).name === 'AbortError' ? '停下了' : '出错')
        throw e
      }
    }) as F
  }

  byModel(): { by: string; n: number }[] {
    return [...this.by].map(([by, n]) => ({ by, n })).sort((a, b) => b.n - a.n || a.by.localeCompare(b.by))
  }

  /** 等日志都写完（梦游结束前） */
  flush(): Promise<void> {
    return this.writing
  }

  private log(start: number, purpose: string, by: string, n: number, err: string | null) {
    if (!this.logFile) return
    const file = this.logFile
    const line = [clock(start), purpose, by, `${((Date.now() - start) / 1000).toFixed(1)} 秒`, `${n} 条`, ...(err ? [err] : [])].join('\t') + '\n'
    this.writing = this.writing.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      await atomicAppend(file, line)
    })
  }
}
