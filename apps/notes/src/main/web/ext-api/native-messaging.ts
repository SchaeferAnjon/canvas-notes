/**
 * 和电脑上的程序通话（chrome.runtime.connectNative / sendNativeMessage，developer.chrome.com/docs/extensions/develop/concepts/native-messaging）。
 * 照 Chrome 的规矩：
 * - 程序清单（NativeMessagingHosts/<名字>.json）先找这个 Chrome 用户资料夹下的（~/Library/Application Support/Google/Chrome/NativeMessagingHosts，
 *   CN_CHROME_ROOT 换得掉），再找整台 Mac 的 /Library/Google/Chrome/NativeMessagingHosts；清单里 type 要是 stdio、path 是绝对路径、
 *   allowed_origins 里要有 chrome-extension://<插件 id>/（我们加载的插件 id 和 Chrome 里一样，manifest 里带 key）；
 * - 起程序：参数是插件的 origin，工作目录是程序所在的文件夹；消息是「4 字节长度（本机字节序，Mac 上是小端）+ UTF-8 的 JSON」，
 *   程序发来的一条最大 1 MB；程序的 stderr 不管；
 * - connectNative：一直连着，插件断开（port.disconnect）或程序退出就断，断的原因放进 runtime.lastError；
 *   sendNativeMessage：起一个程序、发一条、等第一条回答、关掉程序。
 * 出错的说法和 Chrome 一字不差（插件常照字比）。
 * 测试：测试模式下没给 CN_CHROME_ROOT 时一个清单都不读（不会起这台 Mac 上真装着的程序）；给了只读它下面的，不读 /Library 那一份。
 * 起不起得来、程序认不认我们（有的程序只认正牌 Chrome 的签名），看程序自己。
 */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { chromeRoot } from '../chrome-data'
import type { Events } from './events'
import type { Register } from './index'

export const ERR = {
  invalidName: 'Invalid native messaging host name specified.',
  notFound: 'Specified native messaging host not found.',
  forbidden: 'Access to the specified native messaging host is forbidden.',
  exited: 'Native host has exited.',
  failedToStart: 'Failed to start native messaging host.',
  comm: 'Error when communicating with the native messaging host.',
} as const

/** 程序发来的一条最大 1 MB（Chrome 一样） */
export const MAX_FROM_HOST = 1024 * 1024

/** 程序名：小写字母、数字、下划线，用点分段 */
export const HOST_NAME = /^[a-z0-9_]+(\.[a-z0-9_]+)*$/

/** 去哪找清单：这个 Chrome 用户资料夹的在前，整台 Mac 的在后；测试模式照文件开头说的 */
export function hostDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.CN_E2E === '1') return env.CN_CHROME_ROOT ? [join(env.CN_CHROME_ROOT, 'NativeMessagingHosts')] : []
  return [join(env.CN_CHROME_ROOT ?? chromeRoot(), 'NativeMessagingHosts'), '/Library/Google/Chrome/NativeMessagingHosts']
}

export interface HostManifest {
  name: string
  path: string
  allowed_origins: string[]
  /** 清单文件 */
  file: string
}

/** 找一个程序的清单；找不到、写得不对都是 null（Chrome 也是当「没找到」） */
export async function findHost(name: string, dirs: string[]): Promise<HostManifest | null> {
  for (const dir of dirs) {
    const file = join(dir, `${name}.json`)
    let raw: unknown
    try {
      raw = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      continue
    }
    const m = raw as Partial<HostManifest> & { type?: unknown }
    if (m.name !== name || m.type !== 'stdio' || typeof m.path !== 'string' || !isAbsolute(m.path) || !Array.isArray(m.allowed_origins)) continue
    return { name, path: m.path, allowed_origins: m.allowed_origins.filter((o): o is string => typeof o === 'string'), file }
  }
  return null
}

/** 发给程序的一条 */
export function encode(msg: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(msg), 'utf8')
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length, 0)
  return Buffer.concat([head, body])
}

/** 程序发来的字节一段段接上，切成一条条（一段里几条、一条分几段都认）；坏的、太大的抛错 */
export class Decoder {
  private buf = Buffer.alloc(0)
  push(chunk: Buffer): unknown[] {
    this.buf = Buffer.concat([this.buf, chunk])
    const out: unknown[] = []
    while (this.buf.length >= 4) {
      const len = this.buf.readUInt32LE(0)
      if (len > MAX_FROM_HOST) throw new Error('message too large')
      if (this.buf.length < 4 + len) break
      out.push(JSON.parse(this.buf.subarray(4, 4 + len).toString('utf8')))
      this.buf = this.buf.subarray(4 + len)
    }
    return out
  }
}

/** 一次连接：起好的程序和收发 */
class Connection {
  private proc: ChildProcessWithoutNullStreams | null = null
  private decoder = new Decoder()
  private closed = false
  private pending: Buffer[] = []

  constructor(
    private onMessage: (m: unknown) => void,
    private onClose: (error: string | null) => void,
  ) {}

  start(host: HostManifest, origin: string) {
    const proc = spawn(host.path, [origin], { cwd: dirname(host.path), stdio: 'pipe' })
    this.proc = proc
    proc.on('error', () => this.close(ERR.failedToStart))
    proc.on('exit', () => this.close(ERR.exited))
    proc.stdin.on('error', () => undefined) // 程序先退了，写不进去：exit 那边会报
    proc.stdout.on('data', (chunk: Buffer) => {
      try {
        for (const m of this.decoder.push(chunk)) this.onMessage(m)
      } catch {
        this.close(ERR.comm)
      }
    })
    proc.stderr.resume()
    for (const b of this.pending) proc.stdin.write(b)
    this.pending = []
  }

  post(msg: unknown) {
    if (this.closed) return
    const b = encode(msg)
    if (this.proc) this.proc.stdin.write(b)
    else this.pending.push(b)
  }

  /** 断开：关掉程序的输入，2 秒还没自己退就结束它（Chrome 也是先关管道再结束） */
  close(error: string | null) {
    if (this.closed) return
    this.closed = true
    const p = this.proc
    if (p && p.exitCode === null) {
      p.stdin.end()
      const t = setTimeout(() => p.exitCode === null && p.kill('SIGTERM'), 2000)
      t.unref?.()
    }
    this.onClose(error)
  }
}

export class NativeMessaging {
  /** 插件 id → 它开着的连接（连接号 → 连接） */
  private ports = new Map<string, Map<string, Connection>>()

  constructor(
    private events: Events,
    private dirs: () => string[] = () => hostDirs(),
  ) {}

  register(handle: Register) {
    // 连着：连接号由插件那边定（预加载），程序的消息和断开走事件 runtime.nativePort
    handle('runtime.connectNative', async ({ extId }, portId, name) => {
      if (typeof portId !== 'string' || !portId) throw new Error('参数不对')
      const emit = (kind: 'message' | 'disconnect', payload: unknown) => this.events.emit(extId, 'runtime.nativePort', portId, kind, payload)
      const conn = new Connection(
        (m) => emit('message', m),
        (error) => {
          this.ports.get(extId)?.delete(portId)
          emit('disconnect', error)
        },
      )
      const mine = this.ports.get(extId) ?? new Map<string, Connection>()
      this.ports.set(extId, mine)
      mine.set(portId, conn)
      const err = await this.open(conn, extId, name)
      if (err) conn.close(err)
    })
    handle('runtime.postNativeMessage', ({ extId }, portId, msg) => {
      this.ports.get(extId)?.get(String(portId))?.post(msg)
    })
    handle('runtime.disconnectNative', ({ extId }, portId) => {
      const conn = this.ports.get(extId)?.get(String(portId))
      this.ports.get(extId)?.delete(String(portId))
      conn?.close(null)
    })
    // 一问一答：第一条回答回来就关掉程序
    handle(
      'runtime.sendNativeMessage',
      ({ extId }, name, msg) =>
        new Promise((resolve, reject) => {
          let answered = false
          const conn = new Connection(
            (m) => {
              if (answered) return
              answered = true
              resolve(m)
              conn.close(null)
            },
            (error) => {
              if (!answered) reject(new Error(error ?? ERR.exited))
              answered = true
            },
          )
          conn.post(msg)
          void this.open(conn, extId, name).then((err) => err && conn.close(err))
        }),
    )
  }

  /** 照 Chrome 查名字、找清单、查 allowed_origins、起程序；不行就给出错的那句 */
  private async open(conn: Connection, extId: string, name: unknown): Promise<string | null> {
    if (typeof name !== 'string' || !HOST_NAME.test(name)) return ERR.invalidName
    const host = await findHost(name, this.dirs())
    if (!host) return ERR.notFound
    const origin = `chrome-extension://${extId}/`
    if (!host.allowed_origins.includes(origin)) return ERR.forbidden
    try {
      if (!(await stat(host.path)).isFile()) return ERR.notFound
    } catch {
      return ERR.notFound
    }
    conn.start(host, origin)
    return null
  }

  /** 插件关掉、移除了：它开着的程序都断开 */
  forget(extId: string) {
    for (const c of this.ports.get(extId)?.values() ?? []) c.close(null)
    this.ports.delete(extId)
  }

  /** 软件退出：全断开 */
  closeAll() {
    for (const id of [...this.ports.keys()]) this.forget(id)
  }
}

/** 这台 Mac 上有哪些程序清单（只读清单，不起程序）：名字、指向的程序、认哪些插件 */
export async function listHosts(dirs: string[]): Promise<{ dir: string; name: string; path: string; allowed: string[] }[]> {
  const { readdir } = await import('node:fs/promises')
  const out: { dir: string; name: string; path: string; allowed: string[] }[] = []
  for (const dir of dirs) {
    let files: string[]
    try {
      files = await readdir(dir)
    } catch {
      continue
    }
    for (const f of files.filter((x) => x.endsWith('.json'))) {
      const h = await findHost(f.slice(0, -5), [dir])
      if (h) out.push({ dir, name: h.name, path: h.path, allowed: h.allowed_origins })
    }
  }
  return out
}
