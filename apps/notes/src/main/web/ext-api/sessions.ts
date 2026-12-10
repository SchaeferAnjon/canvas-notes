/**
 * chrome.sessions（developer.chrome.com/docs/extensions/reference/api/sessions）：最近关掉的网页标签。
 * 软件以前不记关掉的标签，这里起记：右栏网页标签（webview）关掉时记下网址和标题，最多 25 个（Chrome 也是 25），
 * 存在 <userData>/web/ext-api/sessions.json，重开软件还在（Chrome 也留着）。
 * 做到的：getRecentlyClosed（maxResults）、restore（给 sessionId 重开那一个，不给重开最近一个；重开成新标签）、getDevices（没有别的设备，给空）、
 * 事件 onChanged（关了一个、重开了一个）。
 * 没做到的：只有一个窗口，没有「关掉的窗口」；软件退出时一起关掉的标签不算（Chrome 把它们算一个关掉的窗口）。
 */
import { app, type Session, type WebContents } from 'electron'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { atomicWriteSync } from '@cn/atomic'
import type { Emit, Register } from './index'

export interface ClosedTab {
  sessionId: string
  url: string
  title: string
  favIconUrl?: string
  closedAt: number
}

export const MAX_CLOSED = 25

/** Chrome 的 Session 对象（只有标签，没有窗口） */
export const toSession = (t: ClosedTab, index: number) => ({
  lastModified: Math.floor(t.closedAt / 1000),
  tab: {
    sessionId: t.sessionId,
    url: t.url,
    title: t.title,
    ...(t.favIconUrl ? { favIconUrl: t.favIconUrl } : {}),
    index,
    windowId: 1,
    active: false,
    highlighted: false,
    pinned: false,
    incognito: false,
    selected: false,
    discarded: false,
    autoDiscardable: true,
    groupId: -1,
  },
})

export class SessionsApi {
  private closed: ClosedTab[] = []
  private seq = 0
  private quitting = false

  constructor(
    ses: Session,
    private openTab: (url: string, background: boolean) => Promise<WebContents>,
    private emit: Emit,
    private file?: string,
  ) {
    if (file) {
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
        if (Array.isArray(raw)) this.closed = raw.filter((t): t is ClosedTab => !!t && typeof t.url === 'string' && typeof t.sessionId === 'string').slice(0, MAX_CLOSED)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      }
      this.seq = Math.max(0, ...this.closed.map((t) => Number(t.sessionId) || 0))
    }
    app.on('before-quit', () => (this.quitting = true))
    app.on('web-contents-created', (_e, wc) => {
      if (wc.getType() !== 'webview' || wc.session !== ses) return
      let url = ''
      let title = ''
      let icon: string | undefined
      const note = () => {
        url = wc.getURL()
        title = wc.getTitle()
      }
      wc.on('did-navigate', note)
      wc.on('did-navigate-in-page', note)
      wc.on('page-title-updated', (_e, t) => (title = t))
      wc.on('page-favicon-updated', (_e, icons) => (icon = icons.find((i) => /^https?:/.test(i))))
      wc.once('destroyed', () => {
        if (this.quitting || !/^https?:\/\//i.test(url)) return
        this.push({ url, title, ...(icon ? { favIconUrl: icon } : {}) })
      })
    })
  }

  /** 记下关掉的一个（最近的在前，最多 MAX_CLOSED 个） */
  push(t: Omit<ClosedTab, 'sessionId' | 'closedAt'>, now = Date.now()) {
    this.closed.unshift({ ...t, sessionId: String(++this.seq), closedAt: now })
    if (this.closed.length > MAX_CLOSED) this.closed.length = MAX_CLOSED
    this.save()
    this.emit('sessions', 'sessions.onChanged')
  }

  list(max?: unknown) {
    const n = typeof max === 'number' && max >= 0 ? Math.min(max, MAX_CLOSED) : MAX_CLOSED
    return this.closed.slice(0, n).map(toSession)
  }

  register(handle: Register) {
    handle('sessions.getRecentlyClosed', (_c, filter) => this.list((filter as { maxResults?: unknown } | undefined)?.maxResults))
    handle('sessions.getDevices', () => [])
    handle('sessions.restore', async (_c, sessionId) => {
      const i = sessionId === undefined || sessionId === null ? 0 : this.closed.findIndex((t) => t.sessionId === String(sessionId))
      const t = this.closed[i]
      if (i === -1 || !t) throw new Error(sessionId === undefined ? 'There are no recently closed sessions' : `Invalid session id: "${String(sessionId)}"`)
      this.closed.splice(i, 1)
      this.save()
      const wc = await this.openTab(t.url, false)
      this.emit('sessions', 'sessions.onChanged')
      // 重开成的新标签：标签 id 和 electron-chrome-extensions 给插件看的一样（就是 webContents 的 id）
      const s = toSession({ ...t, closedAt: Date.now() }, 0)
      return { ...s, tab: { ...s.tab, id: wc.id, active: true } }
    })
  }

  private save() {
    if (!this.file) return
    mkdirSync(dirname(this.file), { recursive: true })
    atomicWriteSync(this.file, JSON.stringify(this.closed))
  }
}
