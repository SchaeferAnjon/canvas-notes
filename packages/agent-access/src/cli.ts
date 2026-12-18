/**
 * 命令 canvas-today（规格 task-4wcw1 第 4、5 节）：把命令行参数换成和 MCP 工具同名的参数（--include-done → include_done），
 * 交给 today-client（和 MCP 同一份），标准输出只有一个 JSON，退出码照错误代码（0 成功；1 意外；2 参数；3 找不到；4 用户拒绝或要用户在场；5 没权限或沙盒）。
 * 不提供 --yes：要用户点头的只能在画布今日里点。
 */
import { AgentError, type Lang, say } from '@cn/tasks-vault/agent/errors'
import type { ToolName } from '@cn/tasks-vault/agent/tools'
import { type ClientEnv, callToday, errorOut, exitCodeOf, langOf, type Out, pathsOf } from './today-client'
import { type CallerId, MCP_CLIENTS } from './types'

export interface Parsed {
  tool: ToolName
  args: Record<string, unknown>
  as?: CallerId
  /** --json -：从标准输入读参数 */
  stdin: boolean
}

const BOOL = new Set(['include-done', 'all-day', 'reopen', 'cancel', 'undo', 'list'])
const MANY = new Set(['subtask'])
const FLAGS: Record<string, readonly string[]> = {
  status: [],
  list: ['range', 'date', 'note', 'folder', 'query', 'include-done', 'limit'],
  agenda: ['date', 'to', 'minutes'],
  add: ['title', 'date', 'time', 'remind', 'repeat', 'priority', 'minutes', 'note', 'parent', 'subtask'],
  event_add: ['title', 'date', 'time', 'end', 'end-date', 'all-day', 'location', 'remind', 'repeat', 'note'],
  update: ['title', 'date', 'time', 'end', 'end-date', 'all-day', 'location', 'remind', 'repeat', 'priority', 'minutes', 'move-to', 'occurrence'],
  done: ['reopen', 'cancel'],
  snooze: ['for', 'until'],
  habits: ['date'],
  habit: ['date', 'undo'],
  delete: [],
  undo: ['list'],
}

const bad = (lang: Lang, zh: string, en: string) => new AgentError('BAD_ARGS', say(lang, zh, en), say(lang, '照 canvas-today help 的写法改参数', 'Fix the arguments as described in canvas-today help'))

/** 认命令行；认不出抛 BAD_ARGS。help、--version 不在这里 */
export function parseArgs(argv: readonly string[], lang: Lang): Parsed {
  const rest = [...argv]
  let as: CallerId | undefined
  let stdin = false
  // 全局的 --as、--json -（放在哪都认）
  for (let i = 0; i < rest.length; ) {
    if (rest[i] === '--as') {
      const v = rest[i + 1]
      if (!v || !(MCP_CLIENTS as readonly string[]).includes(v) || v === 'other') throw bad(lang, `--as 要写 ${MCP_CLIENTS.filter((x) => x !== 'other').join('、')} 之一`, `--as must be one of ${MCP_CLIENTS.filter((x) => x !== 'other').join(', ')}`)
      as = v as CallerId
      rest.splice(i, 2)
    } else if (rest[i] === '--json') {
      if (rest[i + 1] !== '-') throw bad(lang, '--json 后面写 -（从标准输入读）', '--json takes - (read from standard input)')
      stdin = true
      rest.splice(i, 2)
    } else i++
  }
  let cmd = rest.shift()
  if (!cmd) throw bad(lang, '少了动作，比如 canvas-today list', 'Missing a command, e.g. canvas-today list')
  if (cmd === 'event') {
    if (rest.shift() !== 'add') throw bad(lang, '日程只有 event add', 'The only event command is event add')
    cmd = 'event_add'
  }
  const allowed = FLAGS[cmd]
  if (!allowed) throw bad(lang, `没有「${cmd}」这个动作`, `No command named “${cmd}”`)
  const tool = cmd as ToolName
  const args: Record<string, unknown> = {}
  const pos: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!
    if (!a.startsWith('--')) {
      pos.push(a)
      continue
    }
    const eq = a.indexOf('=')
    const name = eq > 0 ? a.slice(2, eq) : a.slice(2)
    if (!allowed.includes(name)) throw bad(lang, `${cmd === 'event_add' ? 'event add' : cmd} 没有 --${name}`, `${cmd === 'event_add' ? 'event add' : cmd} has no --${name}`)
    const key = name.replace(/-/g, '_')
    if (BOOL.has(name)) {
      args[key] = eq > 0 ? a.slice(eq + 1) !== 'false' : true
      continue
    }
    const v = eq > 0 ? a.slice(eq + 1) : rest[++i]
    if (v === undefined) throw bad(lang, `--${name} 后面少了值`, `--${name} needs a value`)
    if (MANY.has(name)) args[key] = [...((args[key] as string[] | undefined) ?? []), v]
    else args[key] = v
  }
  switch (tool) {
    case 'update':
    case 'snooze':
      if (pos.length !== 1) throw bad(lang, `${tool} 后面写一个编号`, `${tool} takes one id`)
      args.id = pos[0]
      break
    case 'done':
    case 'delete':
      if (!pos.length) throw bad(lang, `${tool} 后面写一个或几个编号`, `${tool} takes one or more ids`)
      args.ids = pos
      break
    case 'habit':
      if (!pos.length) throw bad(lang, 'habit 后面写习惯的名字', 'habit takes the habit name')
      args.name = pos.join(' ')
      break
    case 'undo':
      if (pos.length > 1) throw bad(lang, 'undo 后面最多一个撤销编号', 'undo takes at most one undo id')
      if (pos[0]) args.undo_id = pos[0]
      break
    default:
      if (pos.length) throw bad(lang, `多出来的「${pos.join(' ')}」：参数要写成 --名字 值`, `Unexpected “${pos.join(' ')}”: write arguments as --name value`)
  }
  return { tool, args, ...(as ? { as } : {}), stdin }
}

/** --json - 读进来的：add 收一个数组（几条）或一个对象；别的动作收一个对象，和命令行上写的合起来 */
export function withStdin(p: Parsed, text: string, lang: Lang): Parsed {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch (e) {
    throw bad(lang, `标准输入不是 JSON：${(e as Error).message}`, `Standard input is not JSON: ${(e as Error).message}`)
  }
  if (Array.isArray(v)) {
    if (p.tool !== 'add') throw bad(lang, '只有 add 能收一个数组', 'Only add takes an array')
    return { ...p, args: { ...p.args, items: v } }
  }
  if (!v || typeof v !== 'object') throw bad(lang, '标准输入要是一个 JSON 对象或数组', 'Standard input must be a JSON object or array')
  return { ...p, args: { ...p.args, ...(v as Record<string, unknown>) } }
}

export function helpText(lang: Lang): string {
  const zh = `canvas-today：读写画布今日的待办和日程（写在笔记里的 - [ ] 行）。输出一个 JSON。

  canvas-today status
  canvas-today list [--range today|tomorrow|week|overdue|all] [--date YYYY-MM-DD] [--note 笔记] [--query 词] [--include-done] [--limit N]
  canvas-today agenda [--date YYYY-MM-DD] [--to YYYY-MM-DD] [--minutes 30]
  canvas-today add --title 标题 [--date] [--time HH:MM] [--remind 准时] [--repeat 每天] [--priority highest|high|low] [--minutes N] [--note 笔记] [--parent 编号] [--subtask 标题]...
  canvas-today add --json -            （标准输入给一个数组，一次几条）
  canvas-today event add --title 标题 --date YYYY-MM-DD --time HH:MM --end HH:MM [--all-day] [--location] [--remind] [--repeat]
  canvas-today update 编号 [--title] [--date|none] [--time|none] [--remind|none] [--repeat|none] [--priority|none] [--move-to 笔记] [--occurrence 日期]
  canvas-today done 编号... [--reopen | --cancel]
  canvas-today snooze 编号 --for 10m|1h|1d | --until "YYYY-MM-DD HH:MM"
  canvas-today habits [--date]
  canvas-today habit 名字 [--date] [--undo]
  canvas-today delete 编号...          （先在画布今日里问用户）
  canvas-today undo [撤销编号] [--list]

  --as claude-code|codex  写明是谁在用（记进撤销记录和调用记录，权限照那一家）`
  const en = `canvas-today: read and change Canvas Today’s to-dos and events (the - [ ] lines in your notes). Prints one JSON object.

  canvas-today status
  canvas-today list [--range today|tomorrow|week|overdue|all] [--date YYYY-MM-DD] [--note NOTE] [--query WORDS] [--include-done] [--limit N]
  canvas-today agenda [--date YYYY-MM-DD] [--to YYYY-MM-DD] [--minutes 30]
  canvas-today add --title TITLE [--date] [--time HH:MM] [--remind 准时] [--repeat 每天] [--priority highest|high|low] [--minutes N] [--note NOTE] [--parent ID] [--subtask TITLE]...
  canvas-today add --json -            (an array on standard input adds several)
  canvas-today event add --title TITLE --date YYYY-MM-DD --time HH:MM --end HH:MM [--all-day] [--location] [--remind] [--repeat]
  canvas-today update ID [--title] [--date|none] [--time|none] [--remind|none] [--repeat|none] [--priority|none] [--move-to NOTE] [--occurrence DATE]
  canvas-today done ID... [--reopen | --cancel]
  canvas-today snooze ID --for 10m|1h|1d | --until "YYYY-MM-DD HH:MM"
  canvas-today habits [--date]
  canvas-today habit NAME [--date] [--undo]
  canvas-today delete ID...            (asks the user in Canvas Today first)
  canvas-today undo [UNDO-ID] [--list]

  --as claude-code|codex  Say who is calling (recorded in undo and call logs; access follows that app)`
  return say(lang, zh, en)
}

/** 跑一次命令：回要打的字和退出码（main 打出来、退出） */
export async function runCli(argv: readonly string[], e: ClientEnv, readStdin: () => Promise<string>): Promise<{ text: string; code: number }> {
  const lang = langOf(e, pathsOf(e).todayDir)
  if (!argv.length || argv[0] === 'help' || argv[0] === '--help' || argv[0] === '-h') return { text: helpText(lang), code: argv.length ? 0 : 2 }
  if (argv[0] === '--version') return { text: e.version, code: 0 }
  let out: Out
  try {
    let p = parseArgs(argv, lang)
    if (p.stdin) p = withStdin(p, await readStdin(), lang)
    out = await callToday({ tool: p.tool, args: p.args, via: 'cli', ...(p.as ? { as: p.as } : {}) }, e)
  } catch (err) {
    out = errorOut(err, lang)
  }
  return { text: JSON.stringify(out, null, 2), code: exitCodeOf(out) }
}
