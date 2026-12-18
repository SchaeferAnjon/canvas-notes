/**
 * 对外接口（task-av5t8；task-4wcw1 起画布今日也用）：两个软件的设置页、主进程、小程序 canvas-notes-mcp、命令 canvas-today
 * 都用的名字和形状。只有类型和常量，界面也能引。画布笔记 preload 暴露成 window.cnMcp，画布今日同一套。
 */

/** 每家一把钥匙。claude-desktop、other 这一批只「拷贝配置」；pararead、meetcaption 接上时写一份接法给它们读 */
export const MCP_CLIENTS = ['claude-code', 'claude-desktop', 'codex', 'pararead', 'meetcaption', 'other'] as const
export type McpClientId = (typeof MCP_CLIENTS)[number]

/** 给到哪一档：只读；读和写（画布今日的加、改、勾、删……）。新装的默认只读 */
export type McpLevel = 'read' | 'read_write'
export const MCP_LEVELS: readonly McpLevel[] = ['read', 'read_write']

/** 命令 canvas-today 不带 --as 时记成这个（「命令行」），权限照命令行工具那一行 */
export const CLI_CALLER = 'cli'
/** 谁调的：按钥匙认的那家；命令行自报的（--as claude-code）也是这几个；不带 --as 是 cli */
export type CallerId = McpClientId | typeof CLI_CALLER

/** 各家的名字（专有名，不翻） */
export const MCP_CLIENT_NAMES: Record<McpClientId, string> = {
  'claude-code': 'Claude Code',
  'claude-desktop': 'Claude Desktop',
  codex: 'Codex',
  pararead: 'ParaRead',
  meetcaption: 'MeetCaption',
  other: 'Other',
}

/** 配置里登记的名字（各家的 MCP 设置里叫这个） */
export const MCP_SERVER_NAME = 'canvas-notes'

export const MCP_TOOL_NAMES = ['search_notes', 'read_note', 'list_recent', 'list_tasks', 'list_vaults', 'open_note'] as const
export type McpToolName = (typeof MCP_TOOL_NAMES)[number]

/** 调用记录的一行（userData/mcp-calls/<年-月>.jsonl） */
export interface McpCall {
  at: number
  /** 按钥匙认的哪家（命令行是自报的、不带 --as 是 cli）；钥匙不对是 null */
  client: CallerId | null
  /** 经哪条路来的：MCP 工具、命令 canvas-today（没写是 MCP） */
  via?: 'mcp' | 'cli'
  tool: string
  /** 参数（长的截短，记录里看得懂就行） */
  args: Record<string, unknown>
  ok: boolean
  /** 回了多少字 */
  chars: number
  /** 回了几条（搜到几篇、几条待办、几节） */
  n?: number
  /** 读的那篇的标题、打开到第几行 */
  title?: string
  line?: number
  /** 没做成的原因（回给 AI 的那句） */
  error?: string
  /** 画布笔记没开着，小程序直接读的文件 */
  offline?: boolean
  /** 写入的动作：撤销编号、改了几条（不记标题全文） */
  undo?: string
  count?: number
  /** 出错时的错误代码（画布今日的动作，见 @cn/tasks-vault/agent/errors） */
  code?: string
}

/** 起小程序的那一段（写进各家配置） */
export interface McpLaunch {
  command: string
  args: string[]
  env: Record<string, string>
}

export interface McpRow {
  id: McpClientId
  /** 有没有钥匙（装上 / 拷过配置 / 接上过） */
  keyed: boolean
  /** 各家配置里登记着、钥匙对得上（Claude Code、Codex、Claude 桌面版看配置文件；ParaRead、MeetCaption 看接法文件） */
  installed: boolean
  /** 这台 Mac 上有没有这家（命令行找得到、App 装着）；other 一直是 true */
  found: boolean
  /** 装着的版本（家族软件） */
  version?: string
  /** 配置文件在哪（界面上说一句写到了哪） */
  configPath?: string
  /** 最近 7 天：上次用、调了几次 */
  lastUsed: number | null
  calls7: number
  /** 给到哪一档（没有钥匙的是只读） */
  level: McpLevel
}

/** 命令 canvas-today 装没装（~/.local/bin 里那个链接指着本软件带的那份） */
export interface CliView {
  installed: boolean
  /** 链接放在哪（~/.local/bin/canvas-today） */
  path: string
  /** 链接在，但指着别处（另一个软件装的、挪走了的） */
  elsewhere?: string
  /** ~/.local/bin 不在 PATH 里：装了也要写全路径 */
  notOnPath?: boolean
  level: McpLevel
}

export interface McpView {
  on: boolean
  rows: McpRow[]
  cli: CliView
  /** 最近 7 天一共几次、几次没成 */
  calls7: number
  failed7: number
}

export interface McpCallsQuery {
  days: number
  client?: CallerId | null
}

export interface CnMcpApi {
  get(): Promise<McpView>
  setOn(on: boolean): Promise<McpView>
  /** Claude Code、Codex：发一把钥匙写进它的配置；ParaRead、MeetCaption：写接法文件 */
  install(id: McpClientId): Promise<McpView>
  /** 作废钥匙、从配置里拿掉 */
  remove(id: McpClientId): Promise<McpView>
  /** 改这家的权限：只读、读和写 */
  setLevel(id: McpClientId | typeof CLI_CALLER, level: McpLevel): Promise<McpView>
  /** 装上、移除命令 canvas-today（连同 Claude Code、Codex 的用法说明） */
  cliInstall(): Promise<McpView>
  cliRemove(): Promise<McpView>
  /** 拷贝配置（没有钥匙先发一把）：回拷进剪贴板的那段 */
  copyConfig(id: McpClientId): Promise<string>
  /** 拷一段字（自动化的深链）；测试模式里只记下来 */
  copyText(text: string): Promise<void>
  /** 再看一下装没装（命令行、App） */
  recheck(): Promise<McpView>
  calls(q: McpCallsQuery): Promise<McpCall[]>
  /** 外面调了一次（软件开着时）：设置页的次数、记录跟着变 */
  onCalled(f: (c: McpCall) => void): () => void
}
