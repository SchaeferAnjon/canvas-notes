/**
 * 设置 › 对外接口的主进程这半（task-av5t8 起在画布笔记 main/mcp-ext.ts；task-4wcw1 搬来，画布今日同一份）：
 * 页面上的样子（view）、总开关、各家装上 / 断开 / 拷贝配置 / 权限、命令 canvas-today 装上 / 移除、调用记录。
 * 两个软件读写同一份 mcp.json（accessDir），所以两边设置页看到的一样。IPC 频道两边同名（mcp:*），
 * 界面那半是 ./ui 的 AccessPage，预加载是 ./preload 的 mcpApi。纯 Node：IPC、剪贴板由软件交进来。
 */
import { type ConfigEnv, cliInstall, cliRemove, cliState, configPath, configSnippet, install, installedKey, uninstall } from './install'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { newKey, readCalls, readMcpFile, writeMcpFile } from './store'
import { CLI_CALLER, MCP_CLIENTS, type CallerId, type McpCall, type McpCallsQuery, type McpClientId, type McpLaunch, type McpLevel, type McpRow, type McpView } from './types'

export interface AccessDeps {
  /** mcp.json、mcp-calls/ 在哪（store.accessDir） */
  dir: string
  env(): ConfigEnv
  /** 写进各家配置的 canvas-notes-mcp 那一段；画布今日找不到画布笔记时是 null（这几行装不了） */
  launch(): McpLaunch | null
  /** 这家在不在这台 Mac 上 */
  found(id: McpClientId): Promise<{ found: boolean; version?: string }>
  /** 本软件带的那份 canvas-today（开发时是 null：装不了） */
  cliSource(): string | null
  /** ~/.local/bin 在不在用户 shell 的 PATH 里（不知道是 null） */
  onPath(): boolean | null
  /** 拷这一家的配置进剪贴板（测试模式里只记下来） */
  copy(text: string, id: McpClientId): void
  /** 总开关拨了以后（画布笔记：开、关 mcp.sock） */
  onSwitch?(on: boolean): Promise<void>
}

/** 各家在不在这台 Mac 上（命令行、App、软件家族）：两个软件同一段；findCli 来自 @cn/ai-engines，family 是软件家族装了哪些 */
export function foundOf(o: { findCli(id: 'claude' | 'codex'): string | null; family(): Promise<Partial<Record<'pararead' | 'meetcaption', { version?: string | null }>>>; home: string; homeOnly: boolean }) {
  const appFound = (name: string) => (o.homeOnly ? [join(o.home, 'Applications')] : ['/Applications', join(o.home, 'Applications')]).some((r) => existsSync(join(r, name)))
  return async (id: McpClientId): Promise<{ found: boolean; version?: string }> => {
    switch (id) {
      case 'claude-code':
        return { found: !!o.findCli('claude') }
      case 'codex':
        return { found: !!o.findCli('codex') }
      case 'claude-desktop':
        return { found: appFound('Claude.app') }
      case 'pararead':
      case 'meetcaption': {
        const hit = (await o.family())[id]
        return hit ? { found: true, ...(hit.version ? { version: hit.version } : {}) } : { found: false }
      }
      case 'other':
        return { found: true }
    }
  }
}

/** ~/.local/bin 在不在登录 shell 的 PATH 里（还没取到是 null） */
export const localBinOnPath = (dirs: string[] | null, home: string): boolean | null => (dirs ? dirs.includes(join(home, '.local', 'bin')) : null)

export type AccessSettings = ReturnType<typeof accessSettings>

export function accessSettings(d: AccessDeps) {
  const dir = d.dir
  const view = async (): Promise<McpView> => {
    const f = readMcpFile(dir)
    const since = Date.now() - 7 * 86_400_000
    const calls = readCalls(dir, { since })
    const rows: McpRow[] = []
    const env = d.env()
    // 界面上的路径：家目录写成 ~
    const short = (p: string) => (p.startsWith(env.home + '/') ? '~' + p.slice(env.home.length) : p)
    for (const id of MCP_CLIENTS) {
      const key = f.clients[id]?.key
      const mine = calls.filter((c) => c.client === id)
      const inConfig = installedKey(id, env, dir)
      const cp = configPath(id, env, dir)
      rows.push({
        id,
        keyed: !!key,
        installed: id === 'other' ? !!key : !!key && inConfig === key,
        ...(await d.found(id)),
        ...(cp ? { configPath: short(cp) } : {}),
        lastUsed: mine[0]?.at ?? null,
        calls7: mine.length,
        level: f.clients[id]?.level ?? 'read',
      })
    }
    const raw = cliState(env, d.cliSource())
    const cs = { ...raw, path: short(raw.path), ...(raw.elsewhere ? { elsewhere: short(raw.elsewhere) } : {}) }
    const onPath = d.onPath()
    return {
      on: f.on,
      rows,
      cli: { ...cs, ...(cs.installed && onPath === false ? { notOnPath: true } : {}), level: f.cli?.level ?? 'read' },
      calls7: calls.length,
      failed7: calls.filter((c) => !c.ok).length,
    }
  }

  const needId = (id: unknown): McpClientId => {
    if (typeof id !== 'string' || !(MCP_CLIENTS as readonly string[]).includes(id)) throw new Error('不认识这一家')
    return id as McpClientId
  }
  const needLaunch = (): McpLaunch => {
    const l = d.launch()
    if (!l) throw new Error('未找到画布笔记')
    return l
  }

  return {
    view,
    async setOn(on: unknown) {
      if (typeof on !== 'boolean') throw new Error('开关的参数不对')
      writeMcpFile(dir, { ...readMcpFile(dir), on })
      await d.onSwitch?.(on)
      return view()
    },
    async install(raw: unknown) {
      const id = needId(raw)
      if (id === 'claude-desktop' || id === 'other') throw new Error('这一家用「拷贝配置」')
      const f = readMcpFile(dir)
      const key = newKey()
      install(id, d.env(), dir, needLaunch(), key)
      writeMcpFile(dir, { ...f, clients: { ...f.clients, [id]: { key, level: f.clients[id]?.level ?? 'read', at: Date.now() } } })
      return view()
    },
    async remove(raw: unknown) {
      const id = needId(raw)
      uninstall(id, d.env(), dir)
      const f = readMcpFile(dir)
      const clients = { ...f.clients }
      delete clients[id]
      writeMcpFile(dir, { ...f, clients })
      return view()
    },
    async copyConfig(raw: unknown) {
      const id = needId(raw)
      const f = readMcpFile(dir)
      let key = f.clients[id]?.key
      if (!key) {
        key = newKey()
        writeMcpFile(dir, { ...f, clients: { ...f.clients, [id]: { key, level: 'read', at: Date.now() } } })
      }
      const text = configSnippet(needLaunch(), key)
      d.copy(text, id)
      return text
    },
    async setLevel(raw: unknown, level: unknown) {
      if (level !== 'read' && level !== 'read_write') throw new Error('权限的参数不对')
      const f = readMcpFile(dir)
      if (raw === CLI_CALLER) {
        writeMcpFile(dir, { ...f, cli: { level: level as McpLevel } })
        return view()
      }
      const id = needId(raw)
      const c = f.clients[id]
      if (!c) throw new Error('这一家还没有接上')
      writeMcpFile(dir, { ...f, clients: { ...f.clients, [id]: { ...c, level: level as McpLevel } } })
      return view()
    },
    async cliInstall() {
      const src = d.cliSource()
      if (!src) throw new Error('开发版不带 canvas-today，打包后再装')
      cliInstall(d.env(), src)
      return view()
    },
    async cliRemove() {
      cliRemove(d.env())
      return view()
    },
    calls(q: unknown): McpCall[] {
      const o = (q ?? {}) as McpCallsQuery & { days?: unknown; client?: unknown }
      const days = typeof o.days === 'number' && o.days > 0 && o.days <= 366 ? o.days : 7
      const client = o.client === undefined ? undefined : o.client === null ? null : o.client === CLI_CALLER ? (CLI_CALLER as CallerId) : needId(o.client)
      return readCalls(dir, { since: Date.now() - days * 86_400_000, client, limit: 500 })
    },
  }
}

/** 两个软件同一套频道（预加载 ./preload 的 mcpApi 照这几个名字调） */
export interface IpcLike {
  handle(channel: string, f: (e: unknown, ...a: unknown[]) => unknown): void
}

export function registerAccessIpc(ipc: IpcLike, s: AccessSettings, copyText: (text: string) => void) {
  ipc.handle('mcp:get', () => s.view())
  ipc.handle('mcp:recheck', () => s.view())
  ipc.handle('mcp:setOn', (_e, on) => s.setOn(on))
  ipc.handle('mcp:install', (_e, id) => s.install(id))
  ipc.handle('mcp:remove', (_e, id) => s.remove(id))
  ipc.handle('mcp:copyConfig', (_e, id) => s.copyConfig(id))
  ipc.handle('mcp:setLevel', (_e, id, level) => s.setLevel(id, level))
  ipc.handle('mcp:cliInstall', () => s.cliInstall())
  ipc.handle('mcp:cliRemove', () => s.cliRemove())
  ipc.handle('mcp:calls', (_e, q) => s.calls(q))
  ipc.handle('mcp:copyText', (_e, text) => {
    if (typeof text !== 'string' || text.length > 4000) throw new Error('参数不对')
    copyText(text)
  })
}
