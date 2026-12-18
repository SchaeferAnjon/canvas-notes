/**
 * 命令 canvas-today 和 MCP 小程序 canvas-notes-mcp 交给画布今日的那一段（规格 task-4wcw1 第 2、3 节），两边同一份：
 * 1. 先看总开关、认人（MCP 按钥匙；命令行自报 --as）。关着、钥匙不对：直接回，不去拉起画布今日。
 * 2. 连画布今日设置目录里的 today.sock：连上就交给它（它写文件、同步、先问用户、记撤销和调用记录）。
 * 3. 连不上：用 open -g -j 在后台拉起画布今日（--background，不建窗口、不抢前台），最多等 10 秒。
 * 4. 还连不上：读和不用先问的写自己用 @cn/tasks-vault 做，sync 回 waiting_app；要先问用户的回 NEEDS_APP。
 * 5. 连 socket 被系统拒绝（EPERM，沙盒）：回 SANDBOXED，不做 3、4。
 * 超时：读 5 秒；写 15 秒；画布今日在问用户时 120 秒（到时算拒绝）。命令和小程序都不碰提醒事项和日历。
 */
import { Committer } from '@cn/tasks-vault'
import { AgentError, ERROR_EXIT, type ErrorBody, type ErrorCode, type Lang, say } from '@cn/tasks-vault/agent/errors'
import { deviceName, notesDataDirOf, todayDataDir, todayVault } from '@cn/tasks-vault/agent/local'
import { type AgentHost, READ_TOOLS, runTool, type SyncState, type ToolName } from '@cn/tasks-vault/agent/tools'
import { UndoLog } from '@cn/tasks-vault/agent/undo-log'
import { TaskVault } from '@cn/tasks-vault'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { accessDir, appendCall, clientOfKey, levelFor, readMcpFile, socketPath } from './store'
import { type CallerId, CLI_CALLER, MCP_CLIENT_NAMES, type McpCall } from './types'
import { TODAY_TOOL_DEFS } from './today-tools'
import { callWire, notListening, WireTimeoutError } from './wire'

export type Out = Record<string, unknown>

export interface TodayCall {
  /** 动作名（命令的子命令；MCP 工具由 today-tools 换成它） */
  tool: ToolName
  args: Record<string, unknown>
  via: 'cli' | 'mcp'
  /** MCP 的钥匙（命令行没有） */
  key?: string
  /** 命令行自报的（--as）；不带是 cli */
  as?: CallerId
}

export interface ClientEnv {
  env: NodeJS.ProcessEnv
  home: string
  /** 带这个命令的软件的版本（status 里写；画布今日开着时写它自己的） */
  version: string
  now?: () => Date
  /** 这份命令在哪个 .app 里（拉起画布今日时先看同一个包是不是它） */
  selfBundle?: string | null
}

export const READ_MS = 5_000
export const WRITE_MS = 15_000
export const ASK_MS = 120_000
const LAUNCH_WAIT_MS = 10_000

export interface Paths {
  todayDir: string
  notesDir: string
  access: string
  sock: string
}

export function pathsOf(e: Pick<ClientEnv, 'env' | 'home'>): Paths {
  const todayDir = todayDataDir(e.env, e.home)
  const notesDir = notesDataDirOf(e.env, e.home)
  return { todayDir, notesDir, access: accessDir(notesDir, todayDir), sock: socketPath(todayDir, 'today') }
}

/** 提示用哪种语言：画布今日设置里选的；没选跟系统 */
export function langOf(e: Pick<ClientEnv, 'env' | 'home'>, todayDir: string): Lang {
  try {
    const s = JSON.parse(readFileSync(join(todayDir, 'settings.json'), 'utf8')) as { lang?: unknown }
    if (s.lang === 'zh' || s.lang === 'en') return s.lang
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT' && !(err instanceof SyntaxError)) throw err
  }
  const loc = e.env.LC_ALL || e.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale
  return /^zh/i.test(loc) ? 'zh' : 'en'
}

/** 署名：Claude Code、Codex……；命令行不带 --as 是「命令行」 */
export const callerName = (who: CallerId, lang: Lang): string => (who === CLI_CALLER ? say(lang, '命令行', 'Command line') : MCP_CLIENT_NAMES[who])

/** 记进调用记录的参数：写入的不记标题全文（规格第 9 节），只留编号、日期这些 */
export function logArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(args ?? {}).slice(0, 12)) {
    if (['title', 'items', 'subtask', 'location'].includes(k)) continue
    out[k] = typeof v === 'string' ? (v.length > 60 ? v.slice(0, 60) + '…' : v) : Array.isArray(v) ? `${v.length}` : typeof v === 'object' && v !== null ? '…' : v
  }
  return out
}

/** 动作名 → 调用记录里写的工具名（MCP 的名字；命令和 MCP 一样记） */
export const logToolName = (a: ToolName): string => (a === 'habits' ? 'check_in_habit' : (TODAY_TOOL_DEFS.find((t) => t.action === a)?.name ?? a))

/** 改了几条：调用记录里只记条数 */
export function countOf(out: Out): number | undefined {
  if (Array.isArray(out.items)) return out.items.length
  if (Array.isArray(out.deleted)) return out.deleted.length
  return undefined
}

/** 把出错写成规格第 6 节的样子；意料外的错是 INTERNAL */
export function errorOut(e: unknown, lang: Lang): Out & { ok: false; error: ErrorBody } {
  if (e instanceof AgentError) return { ok: false, error: e.body() }
  const msg = String((e as Error)?.message ?? e)
  return { ok: false, error: { code: 'INTERNAL', message: msg, fix: say(lang, '把这句原样告诉用户', 'Tell the user this message as it is') } }
}

export const exitCodeOf = (out: Out): number => (out.ok === true ? 0 : (ERROR_EXIT[((out.error as ErrorBody | undefined)?.code ?? 'INTERNAL') as ErrorCode] ?? 1))

/** 连得上 socket 吗 */
function reachable(sock: string): Promise<'yes' | 'no' | 'denied'> {
  return new Promise((resolve) => {
    const s = createConnection(sock)
    s.once('connect', () => (s.end(), resolve('yes')))
    s.once('error', (e: NodeJS.ErrnoException) => resolve(e.code === 'EPERM' || e.code === 'EACCES' ? 'denied' : 'no'))
  })
}

/** 画布今日的 .app 在哪：测试指定的 → 这份命令所在的包（画布今日自己带的那份）→ /Applications、~/Applications */
export function todayBundle(e: ClientEnv): string | null {
  if (e.env.CT_APP_BUNDLE) return e.env.CT_APP_BUNDLE
  if (e.selfBundle && /Canvas Today\.app$/.test(e.selfBundle)) return e.selfBundle
  for (const d of ['/Applications', join(e.home, 'Applications')]) {
    const p = join(d, 'Canvas Today.app')
    if (existsSync(p)) return p
  }
  return null
}

/** 在后台拉起画布今日：open -g -j（不抢前台、拉起来先藏着），带 --background；CT_LAUNCH 能换（测试用） */
function launch(e: ClientEnv): boolean {
  const custom = e.env.CT_LAUNCH
  if (custom) {
    spawn('/bin/sh', ['-c', custom], { detached: true, stdio: 'ignore' }).unref()
    return true
  }
  const bundle = todayBundle(e)
  if (!bundle) return false
  spawn('/usr/bin/open', ['-g', '-j', '-a', bundle, '--args', '--background'], { detached: true, stdio: 'ignore' }).unref()
  return true
}

async function waitUp(sock: string, ms: number): Promise<boolean> {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (existsSync(sock) && (await reachable(sock)) === 'yes') return true
    await new Promise((r) => setTimeout(r, 200))
  }
  return false
}

/** 记一行调用记录；沙盒里写不进设置目录就不记（这次本来也没做成） */
function log(access: string, c: McpCall) {
  try {
    appendCall(access, c)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code !== 'EPERM' && code !== 'EACCES') throw err
  }
}

const sandboxed = (lang: Lang) =>
  new AgentError('SANDBOXED', say(lang, '沙盒挡住了：连不上画布今日', 'Blocked by a sandbox: cannot reach Canvas Today'), say(lang, '改用 MCP 工具（today_status、add_tasks……），或申请在沙盒外运行这个命令', 'Use the MCP tools (today_status, add_tasks, …) instead, or ask to run this command outside the sandbox'))

/** 跑一次：回规格第 4、6 节的 JSON（ok: true / ok: false） */
export async function callToday(c: TodayCall, e: ClientEnv): Promise<Out> {
  const p = pathsOf(e)
  const lang = langOf(e, p.todayDir)
  const now = e.now ?? (() => new Date())
  const at = now().getTime()
  const base = { at, tool: logToolName(c.tool), args: logArgs(c.args), via: c.via } as const
  const fail = (err: unknown, who: CallerId | null, extra: Partial<McpCall> = {}): Out => {
    const out = errorOut(err, lang)
    log(p.access, { ...base, client: who, ok: false, chars: JSON.stringify(out).length, error: out.error.message, code: out.error.code, ...extra })
    return out
  }

  let f
  try {
    f = readMcpFile(p.access)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'EPERM' || code === 'EACCES') return errorOut(sandboxed(lang), lang)
    throw err
  }
  let who: CallerId
  if (c.via === 'mcp') {
    const k = clientOfKey(f, c.key)
    if (!f.on) return fail(new AgentError('ACCESS_OFF', say(lang, '对外接口关着', 'External access is turned off'), accessFix(lang)), k)
    if (!k) return fail(new AgentError('BAD_KEY', say(lang, '画布今日不认这把钥匙（断开过或重新安装过）', 'Canvas Today does not recognize this key (it was disconnected or replaced)'), accessFix(lang)), null)
    who = k
  } else {
    who = c.as ?? CLI_CALLER
    if (!f.on) return fail(new AgentError('ACCESS_OFF', say(lang, '对外接口关着', 'External access is turned off'), accessFix(lang)), who)
  }

  // 2. 交给开着的画布今日
  const viaSocket = async (): Promise<Out | null> => {
    const req = { id: 1, key: c.key ?? '', ...(c.via === 'cli' ? { client: who } : {}), lang, tool: c.tool, args: c.args }
    try {
      const r = await callWire(p.sock, req, READ_TOOLS.has(c.tool) ? READ_MS : WRITE_MS, { askMs: ASK_MS + 5_000, name: 'Canvas Today' })
      return (r.structured ?? JSON.parse(r.text)) as Out
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'EPERM' || code === 'EACCES') return fail(sandboxed(lang), who)
      if (notListening(err)) return null
      if (err instanceof WireTimeoutError && err.asking) return fail(new AgentError('USER_DECLINED', say(lang, '用户 120 秒内没有点', 'The user did not answer within 120 seconds'), say(lang, '不要再试，也不要换别的办法做', 'Do not try again or another way')), who)
      return fail(err, who)
    }
  }
  const first = await viaSocket()
  if (first) return first
  if (existsSync(p.sock) && (await reachable(p.sock)) === 'denied') return fail(sandboxed(lang), who)

  // 3. 在后台拉起画布今日
  if (launch(e) && (await waitUp(p.sock, Number(e.env.CT_LAUNCH_WAIT_MS) || LAUNCH_WAIT_MS))) {
    const second = await viaSocket()
    if (second) return second
  }

  // 4. 自己读写
  const level = levelFor(f, who, c.via)
  return offline(c, e, p, { who, lang, level, base, fail })
}

const accessFix = (lang: Lang) => say(lang, '告诉用户去 画布今日或画布笔记 › 设置 › 对外接口', 'Ask the user to go to Canvas Today or Canvas Notes › Settings › External access')

async function offline(c: TodayCall, e: ClientEnv, p: Paths, o: { who: CallerId; lang: Lang; level: 'read' | 'read_write'; base: Omit<McpCall, 'client' | 'ok' | 'chars'>; fail: (err: unknown, who: CallerId | null) => Out }): Promise<Out> {
  const root = todayVault({ env: e.env, todayDir: p.todayDir, notesDir: existsSync(p.notesDir) ? p.notesDir : null })
  if (!root) return o.fail(new AgentError('NEEDS_APP', say(o.lang, '画布今日还没打开过笔记库，也拉不起来', 'Canvas Today has not opened a vault yet and could not be started'), say(o.lang, '请用户打开画布今日、选好笔记库', 'Ask the user to open Canvas Today and choose the notes folder')), o.who)
  const vault = new TaskVault(root)
  await vault.scan()
  const committer = new Committer(root, 0)
  // 提交没成（不是 Git 仓库、Git 出错）：改动已经在文件里，画布笔记的自动提交会带上；这次回 commit: pending
  let commitFailed = false
  committer.onError = () => {
    commitFailed = true
  }
  vault.onWrote = (paths, msg) => committer.add(paths, msg)
  const now = e.now ?? (() => new Date())
  const waiting = (need: boolean): SyncState['reminders'] => (need ? 'waiting_app' : 'not_needed')
  const host: AgentHost = {
    vault,
    lang: o.lang,
    now,
    version: e.version,
    device: deviceName(e.env),
    client: { id: o.who, name: callerName(o.who, o.lang) },
    access: o.level,
    app: { running: false, window: false },
    undo: new UndoLog(p.todayDir),
    sync: async (need) => ({ reminders: waiting(need.reminders), calendar: waiting(need.calendar) }),
    ask: null,
    flush: async () => {
      await committer.flush()
      return committer.pending() || commitFailed ? 'pending' : 'done'
    },
    status: async () => ({ reminders: { state: 'waiting_app' }, calendar: { state: 'waiting_app' } }),
    calendar: async () => [],
  }
  try {
    return await runLogged({ tool: c.tool, args: c.args, via: c.via, host, access: p.access, at: o.base.at, offline: true })
  } finally {
    vault.close()
  }
}

/** 跑一个动作并记一行调用记录：开着的画布今日和命令自己读写（today-client 的 offline）同一段 */
export async function runLogged(o: { tool: ToolName; args: Record<string, unknown>; via: 'cli' | 'mcp'; host: AgentHost; access: string; at: number; offline?: boolean; called?: (c: McpCall) => void }): Promise<Out> {
  let out: Out
  try {
    out = await runTool(o.tool, o.args, o.host)
  } catch (err) {
    out = errorOut(err, o.host.lang)
  }
  const c: McpCall = {
    at: o.at,
    client: o.host.client.id as CallerId,
    tool: logToolName(o.tool),
    args: logArgs(o.args),
    via: o.via,
    ok: out.ok === true,
    chars: JSON.stringify(out).length,
    ...(o.offline ? { offline: true } : {}),
    ...(typeof out.undo === 'string' ? { undo: out.undo } : {}),
    ...(countOf(out) !== undefined ? { count: countOf(out) } : {}),
    ...(out.ok === true ? {} : { error: (out.error as { message: string }).message, code: (out.error as { code: string }).code }),
  }
  log(o.access, c)
  o.called?.(c)
  return out
}

/** 同一个请求回给 MCP 的样子：一段 JSON 字，结构化的放 structuredContent */
export const mcpResult = (out: Out) => ({ content: [{ type: 'text' as const, text: JSON.stringify(out, null, 2) }], structuredContent: out, isError: out.ok !== true })

export const defaultClientEnv = (version: string, selfBundle: string | null = null): ClientEnv => ({ env: process.env, home: homedir(), version, selfBundle })
