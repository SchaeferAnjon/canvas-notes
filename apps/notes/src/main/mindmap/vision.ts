/**
 * 让 Claude Code 看一张照片：claude -p --input-format stream-json，用户消息里放一张 base64 的图和一段话。
 * 不给任何工具、答一次、不留会话记录（参数和 / 命令的一次性问答一样，见 @cn/ai-engines 的 engines.ts 里的 claudeArgs）。
 */
import { spawn } from 'node:child_process'
import { baseGone, CLAUDE_MODEL, claudeArgs, ClaudeBases, claudeNeedsPrime, claudePrime, ClaudeText, type ClaudeTextLine, cliEnv, primeBase } from '@cn/ai-engines'

export interface VisionRun {
  exe: string
  /** 测试时给假的 claude（node 脚本）用 */
  prefix?: string[]
  cwd: string
  system: string
  prompt: string
  image: { mime: string; base64: string }
  model?: string
  /** 想多久（Claude Code 的 --effort）；不给是命令行自己的默认 */
  effort?: string
  signal: AbortSignal
  timeoutMs?: number
  /** 边答边给字（视频框一块问的问框里就地长出来） */
  onText?(delta: string): void
}

/** 认导图默认用的模型：手写字要看得准，用浮窗同一个（CN_MAP_MODEL 能换） */
export const MAP_MODEL = process.env.CN_MAP_MODEL || CLAUDE_MODEL

export function visionMessage(prompt: string, image: VisionRun['image']): string {
  return (
    JSON.stringify({
      type: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: image.mime, data: image.base64 } },
          { type: 'text', text: prompt },
        ],
      },
    }) + '\n'
  )
}

const aborted = () => Object.assign(new Error('停下了'), { name: 'AbortError' })

/** 垫好的底（@cn/ai-engines 的 claude-prime.ts，task-42rth）：一个模型、一份系统提示词每天一个 */
const bases = new ClaudeBases()

export async function askWithImage(r: VisionRun): Promise<string> {
  if (r.signal.aborted) throw aborted()
  const model = r.model ?? MAP_MODEL
  const fresh = [...(r.prefix ?? []), ...claudeArgs({ system: r.system, model, ...(r.effort ? { effort: r.effort } : {}) }), '--input-format', 'stream-json']
  // 会漏的模型（Opus）从垫好的底分出去，一次请求就答；垫不成当场垫一句
  const key = ClaudeBases.key(['vision', r.exe, model, r.system, r.cwd])
  const base = claudeNeedsPrime(model) ? await bases.get(key, () => primeBase(r.exe, fresh, r.cwd, cliEnv())) : null
  if (r.signal.aborted) throw aborted()
  const args = base ? [...fresh, '--resume', base, '--fork-session'] : fresh
  return new Promise((resolve, reject) => {
    const child = spawn(r.exe, args, { cwd: r.cwd, env: cliEnv(), stdio: ['pipe', 'pipe', 'pipe'] })
    let buf = ''
    let stderr = ''
    let result: string | null = null
    let error: string | null = null
    // 正文怎么拼和 AI 对话、ParaRead 同一份（@cn/ai-engines 的 ClaudeText：漏出来的开头、档位标记、中途断了补的那句都在这里处理）
    let streamed = false
    const text = new ClaudeText((d) => {
      streamed = true
      r.onText?.(d)
    })
    let settled = false
    let timedOut = false
    const stop = () => child.kill('SIGTERM')
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, r.timeoutMs ?? 180_000)
    r.signal.addEventListener('abort', stop)
    const finish = (f: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      r.signal.removeEventListener('abort', stop)
      f()
    }
    // 底垫不成时当场先垫一句（@cn/ai-engines 的 claude-prime.ts，task-42rth）：垫的那一轮的行不管，它答完再写真正的那一问
    let primed: (m: { type?: string; subtype?: string; is_error?: boolean }) => boolean = () => false
    const onLine = (line: string) => {
      if (!line.trim()) return
      let m: ClaudeTextLine & { subtype?: string; is_error?: boolean; result?: string }
      try {
        m = JSON.parse(line)
      } catch {
        return
      }
      if (primed(m)) return
      if (m.type !== 'result') return text.line(m)
      // 边出边给过字的交拼好的整段（final），没给过的（命令行只给了 result）交 result
      if (m.subtype === 'success' && !m.is_error) result = streamed ? text.final() : (m.result ?? '')
      else error = (m.subtype === 'success' ? m.result : m.subtype) || '未知原因'
    }
    child.stdout!.setEncoding('utf8')
    child.stdout!.on('data', (d: string) => {
      buf += d
      let nl: number
      while ((nl = buf.indexOf('\n')) !== -1) {
        onLine(buf.slice(0, nl))
        buf = buf.slice(nl + 1)
      }
    })
    child.stderr!.setEncoding('utf8')
    child.stderr!.on('data', (d: string) => (stderr = (stderr + d).slice(-4000)))
    child.on('error', (e) => finish(() => reject(new Error(`claude 启动不了：${e.message}`))))
    child.on('close', (code) =>
      finish(() => {
        onLine(buf)
        if (r.signal.aborted) return reject(aborted())
        if (timedOut) return reject(new Error('AI 识别超过三分钟，已停止。照片太大或网络慢，请再试一次'))
        const why = stderr.trim().split('\n').slice(-3).join(' ')
        // 底的会话文件没了（分出去报找不到会话）：丢掉它，重垫一个再问一次
        if (base && result === null && baseGone(`${error ?? ''} ${why}`)) {
          bases.drop(key)
          return resolve(askWithImage(r))
        }
        if (error) return reject(new Error(`Claude Code 没认完：${error}${why ? `（${why}）` : ''}`))
        if (result === null) return reject(new Error(code ? `Claude Code 退出了（${code}）${why ? `：${why}` : ''}` : 'Claude Code 没有返回回答。请确认本机 Claude Code 已登录（在终端运行 claude）。'))
        resolve(result)
      }),
    )
    child.stdin!.on('error', () => undefined)
    const ask = () => void child.stdin!.end(visionMessage(r.prompt, r.image))
    if (base || !claudeNeedsPrime(model)) ask()
    else primed = claudePrime((l) => child.stdin!.write(l), ask)
  })
}
