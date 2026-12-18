/**
 * 画布今日接请求的那一半（规格 task-4wcw1 第 1、2、3 节）：today.sock 上来一条 { id, key, client?, lang?, tool, args }，
 * 认人（MCP 按钥匙；命令自报 client，不带是「命令行」）、定权限（只读 / 读和写），交给 @cn/tasks-vault 的 runTool，
 * 记一行调用记录（mcp-calls/<年-月>.jsonl，和画布笔记同一份），回规格第 4、6 节的 JSON。
 * 画布今日（apps/today/src/main/agent.ts）只交它自己的东西：库、同步、先问用户、提交、状态、日历。纯 Node，不碰 Electron。
 */
import { AgentError, type Lang, say } from '@cn/tasks-vault/agent/errors'
import type { AgentHost, AskRequest, ToolName } from '@cn/tasks-vault/agent/tools'
import { appendCall, clientOfKey, levelFor, readMcpFile } from './store'
import { type CallerId, CLI_CALLER, MCP_CLIENTS, type McpCall, type McpLevel } from './types'
import { callerName, errorOut, logArgs, logToolName, type Out, runLogged } from './today-client'
import type { WireProgress, WireRequest, WireResult } from './wire'

/** 画布今日交进来的：除了谁在调、能做到哪、语言、先问用户，别的都是它的 */
export type HostBase = Omit<AgentHost, 'client' | 'access' | 'lang' | 'ask'>

export interface ServerDeps {
  /** mcp.json、调用记录所在的目录（画布笔记的设置目录；没装画布笔记时是画布今日自己的） */
  access: () => string
  /** 请求没写语言时用的（画布今日的界面语言） */
  lang: () => Lang
  host: () => HostBase
  /** 先问用户：有窗口弹询问框，没窗口发通知；点了「允许」是 true。拿不到用户（不该发生在开着的应用里）是 null */
  ask: ((q: AskRequest) => Promise<boolean>) | null
  /** 记好一行调用记录以后（设置里的调用记录跟着刷新） */
  called?: (c: McpCall) => void
}

const accessFix = (lang: Lang) => say(lang, '告诉用户去 画布今日或画布笔记 › 设置 › 对外接口', 'Ask the user to go to Canvas Today or Canvas Notes › Settings › External access')

/** 命令自报的名字：认得的几家照用，别的都算「命令行」 */
const callerOf = (client: string | undefined): CallerId => ((MCP_CLIENTS as readonly string[]).includes(client ?? '') ? (client as CallerId) : CLI_CALLER)

/** today.sock 每来一条：交给 serveWire */
export function todayHandler(d: ServerDeps): (r: WireRequest, asking: WireProgress) => Promise<WireResult> {
  return async (r, asking) => {
    const lang: Lang = r.lang === 'zh' || r.lang === 'en' ? r.lang : d.lang()
    const at = Date.now()
    const access = d.access()
    const f = readMcpFile(access)
    const via = r.key ? 'mcp' : 'cli'
    const who: CallerId | null = via === 'mcp' ? clientOfKey(f, r.key) : callerOf(r.client)
    const result = (out: Out): WireResult => ({ structured: out, text: JSON.stringify(out, null, 2), isError: out.ok !== true })
    // 开关、钥匙：命令那头已经看过一次；这里再看（开关可能刚关，也不信连上来的程序）
    const refuse = (e: AgentError, client: CallerId | null) => {
      const out = errorOut(e, lang)
      const c: McpCall = { at, client, tool: logToolName(r.tool as ToolName), args: logArgs(r.args), via, ok: false, chars: JSON.stringify(out).length, error: out.error.message, code: out.error.code }
      appendCall(access, c)
      d.called?.(c)
      return result(out)
    }
    if (!f.on) return refuse(new AgentError('ACCESS_OFF', say(lang, '对外接口关着', 'External access is turned off'), accessFix(lang)), who)
    if (!who) return refuse(new AgentError('BAD_KEY', say(lang, '画布今日不认这把钥匙（断开过或重新安装过）', 'Canvas Today does not recognize this key (it was disconnected or replaced)'), accessFix(lang)), null)
    const level: McpLevel = levelFor(f, who, via)
    const ask = d.ask
    let base: HostBase
    try {
      base = d.host()
    } catch (e) {
      if (e instanceof AgentError) return refuse(e, who)
      throw e
    }
    const host: AgentHost = {
      ...base,
      lang,
      client: { id: who, name: callerName(who, lang) },
      access: level,
      // 先告诉那头「在等用户」，它把超时放长到 120 秒
      ask: ask ? (q) => (asking(), ask(q)) : null,
    }
    return result(await runLogged({ tool: r.tool as ToolName, args: r.args, via, host, access, at, called: d.called }))
  }
}
