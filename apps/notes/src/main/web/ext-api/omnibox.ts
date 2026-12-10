/**
 * chrome.omnibox：插件在 manifest 里写 omnibox.keyword，用户在地址栏打「关键词 + 空格」进这个插件的关键词模式（照 Chrome）。
 * 界面（renderer/web/Omnibox.tsx）问这里有哪些关键词；进了模式后每打一个字发 onInputChanged，插件 suggest 回来的建议在地址栏下面列出；
 * 回车发 onInputEntered，Esc、离开地址栏发 onInputCancelled。插件 0.6 秒内没回建议就只列它的默认建议。
 */
import { ipcMain, type Session } from 'electron'
import type { Events } from './events'
import type { Register } from './index'

export interface OmniboxKeyword {
  extId: string
  keyword: string
  name: string
}

export interface OmniboxSuggestion {
  content: string
  description: string
}

/** 建议里的 <match>、<url>、<dim> 这类标记去掉，只留字 */
const plain = (s: unknown) => (typeof s === 'string' ? s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'") : '')

export class Omnibox {
  private defaults = new Map<string, string>()
  private pending = new Map<number, (s: OmniboxSuggestion[]) => void>()
  private seq = 0

  constructor(
    private ses: Session,
    private events: Events,
    private nameOf: (id: string) => string,
  ) {
    ipcMain.handle('web:omnibox-keywords', () => this.keywords())
    ipcMain.handle('web:omnibox', (_e, action: unknown, extId: unknown, text: unknown, disposition: unknown) => {
      if (typeof extId !== 'string' || !this.keywords().some((k) => k.extId === extId)) throw new Error('没有这个关键词')
      const t = typeof text === 'string' ? text : ''
      if (action === 'start') return void this.events.emit(extId, 'omnibox.onInputStarted')
      if (action === 'input') return this.input(extId, t)
      if (action === 'enter') return void this.events.emit(extId, 'omnibox.onInputEntered', t, disposition === 'newForegroundTab' ? 'newForegroundTab' : 'currentTab')
      if (action === 'cancel') return void this.events.emit(extId, 'omnibox.onInputCancelled')
      throw new Error('参数不对')
    })
  }

  keywords(): OmniboxKeyword[] {
    return this.ses.extensions.getAllExtensions().flatMap((e) => {
      const k = (e.manifest as { omnibox?: { keyword?: unknown } }).omnibox?.keyword
      return typeof k === 'string' && k.trim() ? [{ extId: e.id, keyword: k.trim(), name: this.nameOf(e.id) || e.name }] : []
    })
  }

  private input(extId: string, text: string): Promise<{ default: string; suggestions: OmniboxSuggestion[] }> {
    const id = ++this.seq
    return new Promise((done) => {
      const finish = (s: OmniboxSuggestion[]) => {
        clearTimeout(timer)
        this.pending.delete(id)
        done({ default: this.defaults.get(extId) ?? '', suggestions: s })
      }
      const timer = setTimeout(() => finish([]), 600)
      this.pending.set(id, finish)
      if (!this.events.emit(extId, 'omnibox.onInputChanged', text, id)) finish([])
    })
  }

  register(handle: Register) {
    handle('omnibox.suggest', (_ctx, id, list) => {
      const f = typeof id === 'number' ? this.pending.get(id) : undefined
      if (!f) return
      f((Array.isArray(list) ? list : []).slice(0, 8).map((x) => ({ content: String((x as { content?: unknown }).content ?? ''), description: plain((x as { description?: unknown }).description) })))
    })
    handle('omnibox.setDefaultSuggestion', ({ extId }, s) => {
      this.defaults.set(extId, plain((s as { description?: unknown } | null)?.description))
    })
  }
}
