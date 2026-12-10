/**
 * chrome.downloads（developer.chrome.com/docs/extensions/reference/api/downloads）：映射到右栏的下载（main/web/downloads.ts），
 * 放哪照设置 › 网页和视频「下载放在」，和用户在网页里点下载是同一条路。插件看得到软件里所有的下载（Chrome 也是这样）。
 * 做到的：download（filename 只取文件名、conflictAction uniquify / overwrite / prompt、saveAs、headers）、search、pause、resume、cancel、
 * erase、removeFile（放进废纸篓，不直接删）、open、show、showDefaultFolder、getFileIcon（一张通用的文件图标）、acceptDanger（我们不拦危险文件，直接好）、
 * setUiOptions / setShelfEnabled（没有下载栏，收下不做事），事件 onCreated、onChanged、onErased。
 * onDeterminingFilename：有插件挂了时先停下这个下载，等插件 suggest（最多 5 秒，几个插件都起了名字用最后一个），下完改成那个名字（相对下载文件夹，可带子文件夹）。
 * 下载记录存在 <userData>/web/ext-api/downloads.json，重开软件还在（没下完就退出的记成 interrupted / USER_SHUTDOWN，和 Chrome 一样）。
 * 没做到的：
 * method / body（POST 下载）不支持。
 */
import { shell } from 'electron'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname as dirOf } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import type { Events } from './events'
import { rename } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { DownloadsHost } from '../downloads'
import type { Emit, Register } from './index'

export type { DownloadsHost }

type State = 'in_progress' | 'interrupted' | 'complete'

/** Chrome 的 DownloadItem（我们给得出的那些字段） */
export interface DownloadItem {
  id: number
  url: string
  finalUrl: string
  referrer: string
  filename: string
  incognito: false
  danger: 'safe'
  mime: string
  startTime: string
  endTime?: string
  state: State
  paused: boolean
  canResume: boolean
  error?: string
  bytesReceived: number
  totalBytes: number
  fileSize: number
  exists: boolean
  byExtensionId?: string
}

export interface DownloadQuery {
  id?: number
  url?: string
  urlRegex?: string
  filename?: string
  filenameRegex?: string
  query?: string[]
  state?: State
  paused?: boolean
  mime?: string
  exists?: boolean
  startedAfter?: string
  startedBefore?: string
  limit?: number
  orderBy?: string[]
}

/** 按 Chrome 的规矩筛、排、截；纯函数，单元测试直接用 */
export function searchDownloads(items: DownloadItem[], q: DownloadQuery = {}): DownloadItem[] {
  const terms = (q.query ?? []).map((t) => String(t).toLowerCase())
  const re = (s: string | undefined) => (typeof s === 'string' ? new RegExp(s) : null)
  const urlRe = re(q.urlRegex)
  const fileRe = re(q.filenameRegex)
  let out = items.filter((d) => {
    if (q.id !== undefined && d.id !== q.id) return false
    if (q.url !== undefined && d.url !== q.url && d.finalUrl !== q.url) return false
    if (q.filename !== undefined && d.filename !== q.filename) return false
    if (urlRe && !urlRe.test(d.url) && !urlRe.test(d.finalUrl)) return false
    if (fileRe && !fileRe.test(d.filename)) return false
    if (q.state !== undefined && d.state !== q.state) return false
    if (q.paused !== undefined && d.paused !== q.paused) return false
    if (q.mime !== undefined && d.mime !== q.mime) return false
    if (q.exists !== undefined && d.exists !== q.exists) return false
    if (q.startedAfter !== undefined && !(d.startTime > q.startedAfter)) return false
    if (q.startedBefore !== undefined && !(d.startTime < q.startedBefore)) return false
    // 「-词」是不能有
    for (const t of terms) {
      const hay = (d.url + ' ' + d.filename).toLowerCase()
      if (t.startsWith('-') ? hay.includes(t.slice(1)) : !hay.includes(t)) return false
    }
    return true
  })
  for (const key of [...(q.orderBy ?? [])].reverse()) {
    const desc = key.startsWith('-')
    const k = (desc ? key.slice(1) : key) as keyof DownloadItem
    out = [...out].sort((a, b) => {
      const x = a[k] ?? ''
      const y = b[k] ?? ''
      return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1)
    })
  }
  const limit = q.limit === undefined ? 1000 : q.limit
  return limit === 0 ? out : out.slice(0, limit)
}

/** 两次快照之间变了的字段，照 Chrome 的 DownloadDelta 写成 { 字段: { previous, current } } */
export function downloadDelta(prev: DownloadItem, cur: DownloadItem): Record<string, unknown> | null {
  const delta: Record<string, unknown> = { id: cur.id }
  let changed = false
  for (const k of ['url', 'finalUrl', 'filename', 'danger', 'mime', 'startTime', 'endTime', 'state', 'canResume', 'paused', 'error', 'totalBytes', 'fileSize', 'exists'] as const) {
    if (prev[k] === cur[k]) continue
    delta[k] = { ...(prev[k] !== undefined ? { previous: prev[k] } : {}), ...(cur[k] !== undefined ? { current: cur[k] } : {}) }
    changed = true
  }
  return changed ? delta : null
}

/** 一张通用的文件图标（Chrome 给的是系统的文件图标；这里不读系统图标） */
const FILE_ICON =
  'data:image/svg+xml;base64,' +
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 16 16"><path fill="#8E8E93" d="M4 1h5l4 4v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1zm5 1v3h3"/></svg>').toString('base64')

export class DownloadsApi {
  private items = new Map<number, { item: DownloadItem; native: Electron.DownloadItem | null }>()
  private seq = 0
  /** 插件 download() 了、还在等它开始的：网址 → 回 id */
  private waiting = new Map<string, { extId: string; resolve(id: number): void }[]>()

  /** onDeterminingFilename 等着的：建议号 → 还没回的插件、收到的名字 */
  private suggesting = new Map<string, { left: Set<string>; picked: { filename: string; overwrite: boolean } | null; done(): void }>()

  constructor(
    private host: DownloadsHost,
    private emit: Emit,
    private file?: string,
    private events?: Events,
  ) {
    if (file) {
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
        for (const it of Array.isArray(raw) ? (raw as DownloadItem[]) : []) {
          if (typeof it?.id !== 'number' || typeof it.url !== 'string') continue
          const item: DownloadItem =
            it.state === 'in_progress' ? { ...it, state: 'interrupted', error: 'USER_SHUTDOWN', paused: false, canResume: false, exists: false } : { ...it, exists: it.state === 'complete' && existsSync(it.filename) }
          this.items.set(item.id, { item, native: null })
          this.seq = Math.max(this.seq, item.id)
        }
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      }
    }
    host.onStart((native, path) => this.started(native, path))
  }

  private save() {
    if (!this.file) return
    mkdirSync(dirOf(this.file), { recursive: true })
    atomicWriteSync(this.file, JSON.stringify([...this.items.values()].map((r) => r.item)))
  }

  /** 挂了 onDeterminingFilename 的插件起名字：都回了（或等满 5 秒）再接着下 */
  private determine(native: Electron.DownloadItem, item: DownloadItem) {
    const exts = this.events?.listening('downloads.onDeterminingFilename') ?? []
    if (!exts.length) return
    this.host.hold(native)
    const sid = `${item.id}-${Date.now()}`
    let timer: NodeJS.Timeout | undefined
    const st = {
      left: new Set(exts),
      picked: null as { filename: string; overwrite: boolean } | null,
      done: () => {
        clearTimeout(timer)
        this.suggesting.delete(sid)
        this.host.release(native, st.picked)
      },
    }
    this.suggesting.set(sid, st)
    timer = setTimeout(st.done, 5000)
    for (const ext of exts) if (!this.events!.emit(ext, 'downloads.onDeterminingFilename', item, sid)) st.left.delete(ext)
    if (!st.left.size) st.done()
  }

  register(handle: Register) {
    handle('downloads.download', ({ extId }, options) => this.download(extId, options))
    // onDeterminingFilename 里插件的 suggest：filename 相对下载文件夹，不能是绝对路径、不能有 ..
    handle('downloads.suggest', ({ extId }, sid, suggestion) => {
      const st = this.suggesting.get(String(sid))
      if (!st || !st.left.has(extId)) return
      st.left.delete(extId)
      const sg = (suggestion ?? {}) as { filename?: unknown; conflictAction?: unknown }
      if (typeof sg.filename === 'string' && sg.filename) {
        if (sg.filename.startsWith('/') || sg.filename.split(/[/\\]/).includes('..')) throw new Error('Invalid filename')
        st.picked = { filename: sg.filename, overwrite: sg.conflictAction === 'overwrite' }
      }
      if (!st.left.size) st.done()
    })
    handle('downloads.search', (_c, q) => this.search((q ?? {}) as DownloadQuery))
    handle('downloads.pause', (_c, id) => this.native(id).pause())
    handle('downloads.resume', (_c, id) => {
      const n = this.native(id)
      if (!n.canResume()) throw new Error('Download must be in progress')
      n.resume()
    })
    handle('downloads.cancel', (_c, id) => {
      // 下完了、没有这个下载：Chrome 都是不报错
      const rec = this.items.get(Number(id))
      if (rec?.native && rec.item.state === 'in_progress') rec.native.cancel()
    })
    handle('downloads.erase', (_c, q) => this.erase((q ?? {}) as DownloadQuery))
    handle('downloads.removeFile', (_c, id) => this.removeFile(id))
    handle('downloads.open', (_c, id) => {
      const it = this.get(id)
      if (it.state !== 'complete') throw new Error('Download must be complete')
      void shell.openPath(it.filename)
    })
    handle('downloads.show', (_c, id) => {
      shell.showItemInFolder(this.get(id).filename)
      return true
    })
    handle('downloads.showDefaultFolder', () => void shell.openPath(this.host.folder()))
    handle('downloads.getFileIcon', (_c, id) => (this.get(id), FILE_ICON))
    handle('downloads.acceptDanger', () => undefined)
    handle('downloads.setUiOptions', () => undefined)
    handle('downloads.setShelfEnabled', () => undefined)
  }

  private get(id: unknown): DownloadItem {
    const rec = this.items.get(Number(id))
    if (!rec) throw new Error(`Invalid download id ${String(id)}`)
    return rec.item
  }

  private native(id: unknown): Electron.DownloadItem {
    const rec = this.items.get(Number(id))
    if (!rec?.native || rec.item.state !== 'in_progress') throw new Error('Download must be in progress')
    return rec.native
  }

  private search(q: DownloadQuery): DownloadItem[] {
    return searchDownloads(
      [...this.items.values()].map((r) => r.item),
      { orderBy: ['-startTime'], ...q },
    )
  }

  private download(extId: string, raw: unknown): Promise<number> {
    const o = (raw ?? {}) as { url?: unknown; filename?: unknown; conflictAction?: unknown; saveAs?: unknown; headers?: unknown; method?: unknown; body?: unknown }
    if (typeof o.url !== 'string') throw new Error('Invalid URL')
    let url: URL
    try {
      url = new URL(o.url)
    } catch {
      throw new Error('Invalid URL')
    }
    if (!/^(https?|data|blob):$/.test(url.protocol)) throw new Error('Invalid URL')
    if (o.method === 'POST' || o.body !== undefined) throw new Error('POST downloads are not supported')
    if (typeof o.filename === 'string' && (o.filename.startsWith('/') || o.filename.split(/[/\\]/).includes('..'))) throw new Error('Invalid filename')
    const headers = Array.isArray(o.headers)
      ? Object.fromEntries((o.headers as { name?: unknown; value?: unknown }[]).filter((h) => typeof h?.name === 'string' && typeof h.value === 'string').map((h) => [h.name as string, h.value as string]))
      : undefined
    return new Promise((resolve, reject) => {
      const list = this.waiting.get(o.url as string) ?? []
      const entry = { extId, resolve }
      list.push(entry)
      this.waiting.set(o.url as string, list)
      // 30 秒还没开始（网站不回、被拦了）：算失败
      setTimeout(() => {
        const l = this.waiting.get(o.url as string)
        if (!l?.includes(entry)) return
        l.splice(l.indexOf(entry), 1)
        reject(new Error('Download did not start'))
      }, 30_000)
      this.host.start(o.url as string, {
        ...(typeof o.filename === 'string' && o.filename ? { name: o.filename } : {}),
        ...(o.saveAs === true || o.conflictAction === 'prompt' ? { ask: true } : {}),
        ...(o.conflictAction === 'overwrite' ? { overwrite: true } : {}),
        ...(headers && Object.keys(headers).length ? { headers } : {}),
      })
    })
  }

  private started(native: Electron.DownloadItem, path: string) {
    const id = ++this.seq
    const url = native.getURL()
    const w = this.waiting.get(url)
    const by = w?.shift()
    if (w && !w.length) this.waiting.delete(url)
    const item = this.snapshot(id, native, path, by?.extId)
    this.items.set(id, { item, native })
    by?.resolve(id)
    this.emit('downloads', 'downloads.onCreated', item)
    this.save()
    this.determine(native, item)
    let where = path
    const changed = () => {
      const rec = this.items.get(id)
      if (!rec) return
      const next = this.snapshot(id, native, where, by?.extId, rec.item)
      const delta = downloadDelta(rec.item, next)
      rec.item = next
      if (delta) this.emit('downloads', 'downloads.onChanged', delta)
    }
    native.on('updated', changed)
    // 下完、改好名以后（web/downloads.ts 先改名再叫）
    this.host.onDone((it, final) => {
      if (it !== native) return
      where = final
      changed()
      const rec = this.items.get(id)
      if (rec) rec.native = null
      this.save()
    })
  }

  private snapshot(id: number, n: Electron.DownloadItem, path: string, byExtensionId: string | undefined, prev?: DownloadItem): DownloadItem {
    const st = n.getState()
    const state: State = st === 'completed' ? 'complete' : st === 'progressing' ? 'in_progress' : 'interrupted'
    const chain = n.getURLChain()
    const received = n.getReceivedBytes()
    const total = n.getTotalBytes()
    const ended = state !== 'in_progress'
    return {
      id,
      url: n.getURL(),
      finalUrl: chain[chain.length - 1] ?? n.getURL(),
      referrer: '',
      filename: path,
      incognito: false,
      danger: 'safe',
      mime: n.getMimeType(),
      startTime: new Date(n.getStartTime() * 1000).toISOString(),
      ...(ended ? { endTime: prev?.endTime ?? new Date().toISOString() } : {}),
      state,
      paused: n.isPaused(),
      canResume: state !== 'complete' && n.canResume(),
      ...(st === 'cancelled' ? { error: 'USER_CANCELED' } : st === 'interrupted' ? { error: 'NETWORK_FAILED' } : {}),
      bytesReceived: received,
      totalBytes: total,
      fileSize: state === 'complete' ? received : total,
      exists: state === 'complete' ? existsSync(path) : false,
      ...(byExtensionId ? { byExtensionId } : {}),
    }
  }

  private erase(q: DownloadQuery): number[] {
    const ids = this.search({ ...q, limit: 0 }).map((d) => d.id)
    for (const id of ids) {
      this.items.delete(id)
      this.emit('downloads', 'downloads.onErased', id)
    }
    if (ids.length) this.save()
    return ids
  }

  /** 下好的文件放进废纸篓（不直接删，删错了还能捡回来）；测试用 CN_TRASH_DIR 换成临时文件夹 */
  private async removeFile(id: unknown) {
    const rec = this.items.get(Number(id))
    if (!rec) throw new Error(`Invalid download id ${String(id)}`)
    if (rec.item.state !== 'complete') throw new Error('Download must be complete')
    const p = rec.item.filename
    if (!existsSync(p)) throw new Error('Download file already deleted')
    const dir = process.env.CN_TRASH_DIR
    if (dir) await rename(p, join(dir, `${Date.now()}-${basename(p)}`))
    else await shell.trashItem(p)
    const prev = rec.item
    rec.item = { ...prev, exists: false }
    this.save()
    this.emit('downloads', 'downloads.onChanged', { id: prev.id, exists: { previous: true, current: false } })
  }
}
