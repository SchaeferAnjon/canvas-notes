/**
 * 设置 › 对外接口的主进程这半（task-av5t8，方案 46-对外开放MCP 第一批；task-4wcw1 起设置页那半在 @cn/agent-access/settings，画布今日同一份）：
 * - 总开关开着时听本机 socket（设置目录里的 mcp.sock，权限 600），小程序 canvas-notes-mcp 把各家 AI 的调用交过来；
 *   关着时没有 socket 文件。按钥匙认是哪家（mcp.json），跑工具（mcp/tools.ts，用库的全文缓存和意思索引），记调用记录。
 * - 每家一行：Claude Code、Codex「装上」写进它们的 MCP 配置；Claude 桌面版、别的 AI「拷贝配置」；ParaRead、MeetCaption「接上」写一份接法。
 * - open_note 走「打开笔记，到这一行」那条路（note:openAt），库还没打开、界面还没听上时最多等 15 秒。
 * 测试模式：拷贝配置不碰剪贴板、在不在这台 Mac 上只看测试给的临时家目录（CN_CLI_HOME_ONLY），打开时不把窗口拿到前面。
 */
import type { Installed } from '@cn/family'
import { app, type BrowserWindow, clipboard, ipcMain } from 'electron'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { configEnv } from '@cn/agent-access/install'
import { accessSettings, foundOf, registerAccessIpc } from '@cn/agent-access/settings'
import { appendCall, briefArgs, clientOfKey, readMcpFile, socketPath, userDataDir } from '@cn/agent-access/store'
import type { McpCall, McpClientId, McpLaunch } from '@cn/agent-access/types'
import { serveWire, type WireRequest, type WireResult } from '@cn/agent-access/wire'
import type { NoteSource } from '../mcp/notes'
import { runTool, type ToolHost } from '../mcp/tools'
import type { MeaningHit, SearchStatus } from '../shared/search'
import { findCli } from '@cn/ai-engines'
import { E2E } from './test-mode'
import type { Vault } from './vault'

export interface McpExtDeps {
  userData: string
  vault(): Vault | null
  /** 库开着、界面听上了（能交 note:openAt） */
  ready(): boolean
  win(): BrowserWindow | null
  /** 开过的库（settings.json 的 knownVaults，新的在前） */
  knownVaults(): string[]
  /** 设置 › 文档和白板「按意思找」 */
  semantic(): boolean
  meaning(q: string): Promise<MeaningHit[]>
  meaningStatus(): SearchStatus
  /** 软件家族装了哪些（ParaRead、MeetCaption 那两行） */
  familyInstalled(): Promise<Installed>
  /** ~/.local/bin 在不在用户 shell 的 PATH 里（设置 › 对外接口「命令行工具」那一行） */
  onPath(): boolean | null
}

/** 本软件带的那份 canvas-today：装好的软件里是 Resources/bin/canvas-today，开发时没有 */
export const cliSource = (): string | null => (app.isPackaged ? join(process.resourcesPath, 'bin', 'canvas-today') : process.env.CN_CLI_SOURCE || null)

const OFF = 'Canvas Notes’ connection for other AI apps is turned off. Ask the user to turn it on in Canvas Notes › Settings › External access (对外接口).'
const BAD_KEY = 'Canvas Notes does not recognize this key (it was disconnected or replaced). Ask the user to install this app again in Canvas Notes › Settings › External access (对外接口).'

/** 写进各家配置的那一段：装好的软件用包里的 bin/canvas-notes-mcp；开发、测试用同一个 Electron 当 Node 跑 out/main/mcp-stdio.js */
export function launchOf(userData: string): McpLaunch {
  const env: Record<string, string> = userData === userDataDir({}) ? {} : { CN_USER_DATA: userData }
  if (app.isPackaged) return { command: join(process.resourcesPath, 'bin', 'canvas-notes-mcp'), args: [], env }
  return { command: process.execPath, args: [join(__dirname, 'mcp-stdio.js')], env: { ELECTRON_RUN_AS_NODE: '1', ...env } }
}

export function setupMcpExt(d: McpExtDeps) {
  const userData = d.userData
  let wire: { close(): Promise<void> } | null = null
  const send = (ch: string, ...a: unknown[]) => d.win()?.webContents.send(ch, ...a)

  const source = (v: Vault): NoteSource => ({
    root: v.root,
    files: async () => (await v.list()).map((f) => ({ path: f.path, mtimeMs: f.mtimeMs })),
    texts: () => v.texts(),
  })

  const waitReady = async (ms: number) => {
    const until = Date.now() + ms
    while (!d.ready() && Date.now() < until) await new Promise((r) => setTimeout(r, 200))
    return d.ready()
  }

  const host = (): ToolHost => {
    const v = d.vault()
    return {
      src: v ? source(v) : null,
      appRunning: true,
      vaults: () =>
        d
          .knownVaults()
          .filter((p) => existsSync(p))
          .map((p) => ({ name: basename(p), path: p, open: p === v?.root })),
      meaning: async (q, limit) => {
        if (!d.semantic()) return { off: 'meaning search is turned off in Canvas Notes (Settings › Documents › Search by meaning)' }
        const st = d.meaningStatus()
        if (st.phase === 'off') return { off: 'the meaning model is not on this Mac' }
        if (st.phase === 'error') return { off: `the meaning index has a problem: ${st.error ?? ''}` }
        if (st.phase !== 'ready') return { off: `the meaning index is still being built (${st.done}/${st.total})` }
        return { hits: (await d.meaning(q)).slice(0, limit * 2) }
      },
      open: async (path, line) => {
        if (!(await waitReady(15_000))) throw new Error('Canvas Notes has not finished opening the vault; try again in a moment.')
        const w = d.win()!
        w.webContents.send('note:openAt', { file: path, line })
        if (!E2E) {
          w.show()
          app.focus({ steal: true })
        }
      },
    }
  }

  const handle = async (r: WireRequest): Promise<WireResult> => {
    const f = readMcpFile(userData)
    const at = Date.now()
    const log = (c: Omit<McpCall, 'at' | 'tool' | 'args'>) => {
      const call: McpCall = { at, tool: r.tool, args: briefArgs(r.args), ...c }
      appendCall(userData, call)
      send('mcp:called', call)
    }
    if (!f.on) return { text: OFF, isError: true }
    const client = clientOfKey(f, r.key)
    if (!client) {
      log({ client: null, ok: false, chars: BAD_KEY.length, error: BAD_KEY })
      return { text: BAD_KEY, isError: true }
    }
    const out = await runTool(r.tool, r.args, host())
    log({ client, ok: !out.isError, chars: out.text.length, ...out.log })
    return { structured: out.structured, text: out.text, isError: out.isError }
  }

  const start = async () => {
    if (wire) return
    wire = await serveWire(socketPath(userData), handle)
  }
  const stop = async () => {
    const w = wire
    wire = null
    await w?.close()
  }

  // ---------- 设置页（@cn/agent-access/settings，画布今日同一份） ----------

  const found = foundOf({ findCli: (id) => findCli(id), family: d.familyInstalled, home: homedir(), homeOnly: process.env.CN_CLI_HOME_ONLY === '1' })
  const copy = (text: string, what: string) => {
    if (E2E) (globalThis as unknown as { cnScreen?: string[] }).cnScreen?.push(what)
    else clipboard.writeText(text)
  }
  const settings = accessSettings({
    dir: userData,
    env: () => configEnv(),
    launch: () => launchOf(userData),
    found,
    cliSource,
    onPath: d.onPath,
    copy: (text, id) => copy(text, `拷贝配置 ${id}`),
    onSwitch: (on) => (on ? start() : stop()),
  })
  registerAccessIpc(ipcMain, settings, (text) => copy(text, `拷贝 ${text}`))

  app.on('will-quit', () => void stop())

  return {
    /** 打开软件时：开着就听 socket */
    async open() {
      if (readMcpFile(userData).on) await start()
    },
  }
}
