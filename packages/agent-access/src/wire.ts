/**
 * 小程序、命令和开着的软件之间的本机 socket（task-av5t8；画布今日的 today.sock 同一个协议，task-4wcw1）：一行一条 JSON。
 * 小程序发 { id, key, client?, tool, args }，软件回 { id, ok: true, result } 或 { id, ok: false, error }；
 * 要等用户点头时先回一行 { id, asking: true }，等的那头把超时放长到 120 秒。
 * socket 文件权限 600（只有这个账号的程序连得上）；MCP 每次都带钥匙，软件按钥匙认是哪家。命令 canvas-today 没有钥匙，
 * client 是它自报的（--as），只用来署名和定权限，不当安全边界（同一个账号下的程序本来就能直接改文件）。纯 Node。
 */
import { chmodSync, existsSync, unlinkSync } from 'node:fs'
import { createConnection, createServer, type Server, type Socket } from 'node:net'

export interface WireRequest {
  id: number
  key: string
  /** 命令 canvas-today 自报的（--as claude-code；不带是 cli）；MCP 不写 */
  client?: string
  /** 界面语言以外要的提示语言（命令跟着用户的界面语言，见 today-client） */
  lang?: string
  tool: string
  args: Record<string, unknown>
}

/** handle 里要先问用户时调：告诉那头「在等用户」，它把超时放长 */
export type WireProgress = () => void

export interface WireResult {
  structured?: Record<string, unknown>
  text: string
  isError: boolean
}

type WireReply = { id: number; ok: true; result: WireResult } | { id: number; ok: false; error: string } | { id: number; asking: true }

const MAX_LINE = 4 * 1024 * 1024

/** 读一行一条：攒到换行就交出去；一行太长的断开 */
function lines(sock: Socket, onLine: (l: string) => void) {
  let buf = ''
  sock.setEncoding('utf8')
  sock.on('data', (d: string) => {
    buf += d
    if (buf.length > MAX_LINE) return sock.destroy()
    let nl: number
    while ((nl = buf.indexOf('\n')) !== -1) {
      const l = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (l) onLine(l)
    }
  })
}

/** 软件这边：听 socket，每条交给 handle。旧的（上次没退干净留下的）socket 文件先删掉 */
export async function serveWire(path: string, handle: (r: WireRequest, asking: WireProgress) => Promise<WireResult>): Promise<{ close(): Promise<void> }> {
  if (existsSync(path)) unlinkSync(path)
  const server: Server = createServer((sock) => {
    sock.on('error', () => undefined)
    lines(sock, (l) => {
      let r: WireRequest
      try {
        r = JSON.parse(l) as WireRequest
      } catch {
        return sock.end(JSON.stringify({ id: 0, ok: false, error: 'bad request' }) + '\n')
      }
      if (typeof r.id !== 'number' || typeof r.tool !== 'string' || typeof r.key !== 'string') return sock.end(JSON.stringify({ id: r.id ?? 0, ok: false, error: 'bad request' }) + '\n')
      const asking = () => void (sock.writable && sock.write(JSON.stringify({ id: r.id, asking: true }) + '\n'))
      handle({ id: r.id, key: r.key, ...(typeof r.client === 'string' ? { client: r.client } : {}), ...(typeof r.lang === 'string' ? { lang: r.lang } : {}), tool: r.tool, args: r.args && typeof r.args === 'object' ? r.args : {} }, asking)
        .then((result): WireReply => ({ id: r.id, ok: true, result }))
        .catch((e: unknown): WireReply => ({ id: r.id, ok: false, error: String((e as Error)?.message ?? e) }))
        .then((reply) => sock.writable && sock.write(JSON.stringify(reply) + '\n'))
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(path, () => resolve())
  })
  chmodSync(path, 0o600)
  return {
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        if (existsSync(path)) unlinkSync(path)
      }),
  }
}

/** 连不上的几种：没有 socket 文件（软件没开、对外接口关着）、文件在但没人听（软件上次没退干净） */
export const notListening = (e: unknown) => ['ENOENT', 'ECONNREFUSED'].includes((e as NodeJS.ErrnoException)?.code ?? '')

/** 等回音等过了头 */
export class WireTimeoutError extends Error {
  readonly code = 'ETIMEDOUT'
  readonly asking: boolean
  constructor(name: string, seconds: number, asking: boolean) {
    super(`${name} did not answer within ${seconds} s`)
    this.asking = asking
  }
}

/**
 * 小程序这边：连上、发一条、等回音（timeoutMs 没回就算失败）、断开。
 * 那头回「在等用户」时超时改成 askMs（从那一刻算）
 */
export function callWire(path: string, req: WireRequest, timeoutMs = 60_000, o: { askMs?: number; name?: string } = {}): Promise<WireResult> {
  const name = o.name ?? 'Canvas Notes'
  return new Promise((resolve, reject) => {
    const sock = createConnection(path)
    let asking = false
    let timer: NodeJS.Timeout
    const arm = (ms: number) => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        sock.destroy()
        reject(new WireTimeoutError(name, Math.round(ms / 1000), asking))
      }, ms)
    }
    arm(timeoutMs)
    sock.once('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    sock.once('connect', () => sock.write(JSON.stringify(req) + '\n'))
    lines(sock, (l) => {
      const r = JSON.parse(l) as WireReply
      if ('asking' in r) {
        asking = true
        return arm(o.askMs ?? 120_000)
      }
      clearTimeout(timer)
      sock.end()
      if (r.ok) resolve(r.result)
      else reject(new Error(r.error))
    })
  })
}
