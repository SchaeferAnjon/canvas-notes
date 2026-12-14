/**
 * 插件公开接口（@cn/plugin-api 的 17 组）在主进程这边的实现：读写库、白板、AI、网页、视频、翻译、同步……都是软件已有的那一套，
 * 这里只把它们接成一个口子。两种插件都走这里：
 * - 别人的插件（单独运行）：web/ext-api/canvas-notes.ts 收到 chrome.canvasNotes 的调用，先按 gate.ts 查能力，再调 call()；
 * - 受信任的插件（在软件里运行）：trusted(id) 交给它一个不查能力的 CanvasNotesApi（同一份实现）。
 *
 * 写库的规矩同 AI 动手：每次写都是单独一次提交，提交说明写「插件「X」：…」；写之前这一篇上用户没提交的字先单独提交，
 * 撤回插件那次不带走用户的字（base-write.ts 的 applyBaseWrites）。正开着在打字的那篇照「外部改动不丢正在打的字」合进去（note:changed）。
 * 界面那边才知道的（中间开着哪篇、选中的字、光标处插一段）问界面：和 AI 动手同一个桥（agent 的 bridge）。
 */
import * as git from '@cn/git'
import { type CanvasNotesApi, makeApi, type VaultEvent } from '@cn/plugin-api'
import { METHODS } from '@cn/plugin-api/methods'
import type { WebContents } from 'electron'
import type { AgentContext, BridgeOp } from '../../shared/agent'
import { appendBlock } from '../../shared/append'
import { pageNotes } from '../../shared/page-notes'
import type { PluginUiMessage } from '../../shared/plugin-spec'
import { titleOf } from '../../shared/layout'
import { videoOf } from '../../shared/video'
import * as boardOps from '../agent/board-ops'
import { takenOnBoard } from '../agent/board-ink'
import * as vops from '../agent/vault-ops'
import { applyBaseWrites } from '../base-write'
import type { Vault } from '../vault'
import type { ExtractedPage } from '../web/page-clip'
import { addMore, askMore } from './more'

/** 谁在调：插件的编号和名字（提交说明、问用户时写名字） */
export interface Who {
  id: string
  name: string
}

/** 发给插件的事件：别人的插件经 chrome.canvasNotes 的 onXxx 收，受信任的插件经回调收；to 不给是发给挂了这个事件的每一个 */
export type Deliver = (to: string | null, event: string, payload: unknown) => void

export type UiMessage = PluginUiMessage

export interface ApiDeps {
  vault(): Vault | null
  /** 问界面（和 AI 动手同一个桥：main/agent 的 bridge） */
  bridge<T>(op: BridgeOp, arg?: unknown): Promise<T>
  /** 告诉界面这一篇被别处写了（开着它的编辑器照外部改动合并） */
  tell(path: string, text: string): void
  filesChanged(): void
  ui(msg: UiMessage): void
  ask(system: string, prompt: string, signal: AbortSignal, onText: (delta: string) => void): Promise<string>
  aiLabel(): string
  /** 右栏当前的网页（右栏开着时） */
  activePage(): WebContents | null
  /** 窗口里的网页标签 */
  page(tabId: number): WebContents | null
  extract(wc: WebContents): Promise<ExtractedPage>
  openAt(url: string, seconds: number): void
  /** 视频资料（main/video/material.ts）：存着的字幕 */
  cues(key: string): { source: 'manual' | 'site-ai' | 'stt'; cues: { start: number; end: number; text: string }[] } | null
  videoTitle(key: string): string | null
  /** 翻译插件对外的服务；关着是 null */
  translate(): { blocks(blocks: { id: string; text: string }[], to: string | undefined, signal: AbortSignal): Promise<{ id: string; text: string | null }[]> } | null
  lang(): 'zh' | 'en'
  lastSync(): number | null
  /** 删到废纸篓、改名要的（和 AI 动手同一份：agent/index.ts 的 opsDeps） */
  opsDeps(v: Vault): vops.OpsDeps
  /** 清单 canvas_notes.settings 的值（用户的选择和清单里的默认值分开存，这里给合好的） */
  settings: { get(id: string): Record<string, string | number | boolean>; set(id: string, patch: Record<string, unknown>): Record<string, string | number | boolean> }
}

type Impl = (who: Who, ...args: unknown[]) => Promise<unknown>

const str = (x: unknown, what: string): string => {
  if (typeof x !== 'string') throw new Error(`参数 ${what} 要是字符串`)
  return x
}
const mdPath = (v: Vault, x: unknown): string => {
  const p = vops.relPath(v, x, 'path')
  if (!/\.md$/i.test(p)) throw new Error(`不是笔记：${p}`)
  if (p.split('/').some((s) => s === '.git' || s === '.canvas-notes')) throw new Error(`读不到：${p}`)
  return p
}
// 不翻：提交说明（写进 Git 历史）
const said = (who: Who, what: string) => `插件「${who.name}」：${what}`

export class PluginApi {
  private impl = new Map<string, Impl>()
  private taskSeq = 0
  private aiSeq = 0

  constructor(
    private d: ApiDeps,
    private deliver: Deliver,
  ) {
    const v = () => {
      const x = d.vault()
      if (!x) throw new Error('未打开库')
      return x
    }
    const add = (name: string, fn: Impl) => {
      if (!(name in METHODS)) throw new Error(`接口表里没有 ${name}`)
      this.impl.set(name, fn)
    }
    const write = async (who: Who, path: string, after: (before: string) => string, what: string) => {
      const vault = v()
      await d.bridge('saveAll').catch(() => undefined)
      const before = (await vault.read(path)).text
      const r = await applyBaseWrites(vault, [{ path, before, after: after(before) }], said(who, what), d.tell)
      if (!r.ok) throw new Error(`《${titleOf(path)}》刚被别处改过，没写进去`)
      d.filesChanged()
      return { path, hash: r.hash, ...(r.commitError ? { commitError: r.commitError } : {}) }
    }
    const ctx = () => d.bridge<AgentContext>('context')
    const activeTab = async () => {
      const c = await ctx()
      const kind = c.tab.type === 'note' && c.tab.path ? (c.tab.mode === 'board' || c.tab.board ? 'board' : 'doc') : 'other'
      return { kind, path: kind === 'other' ? null : c.tab.path!, title: c.tab.title }
    }

    // ---------------------------------------------------------------- 笔记
    add('notes.getActive', async () => {
      const tab = await activeTab()
      if (tab.kind === 'other' || !tab.path) return null
      if (tab.kind === 'doc') {
        const r = await d.bridge<{ path: string; text: string; selection: string }>('docRead').catch(() => null)
        if (r) return { kind: 'doc', path: r.path, title: titleOf(r.path), text: r.text, selection: r.selection }
      }
      return { kind: tab.kind, path: tab.path, title: titleOf(tab.path), text: (await v().read(tab.path)).text, selection: '' }
    })
    add('notes.read', async (_w, p) => {
      const path = mdPath(v(), p)
      return { path, title: titleOf(path), text: (await v().read(path)).text }
    })
    add('notes.list', async (_w, folder) => {
      const f = folder === undefined || folder === '' ? '' : vops.relPath(v(), folder, 'folder', true)
      const all = await v().list()
      return all.filter((n) => /\.md$/i.test(n.path) && (!f || n.path.startsWith(f + '/'))).map((n) => ({ path: n.path, title: titleOf(n.path) }))
    })
    add('notes.search', async (_w, q, opts) => {
      const limit = Math.min(100, Math.max(1, Number((opts as { limit?: unknown } | undefined)?.limit) || 20))
      return (await v().search(str(q, 'query'), limit)).map((h) => ({ path: h.path, title: titleOf(h.path), snippet: h.snippet }))
    })
    add('notes.create', async (who, note) => {
      const n = (note ?? {}) as { folder?: unknown; title?: unknown; text?: unknown }
      const vault = v()
      const r = await vops.createNote(vault, n.folder ?? '', n.title, n.text ?? '')
      const hash = await git.commitPaths(vault.root, r.touched, said(who, `新建《${titleOf(r.path)}》`))
      d.filesChanged()
      return { path: r.path, hash }
    })
    add('notes.append', async (who, p, text) => {
      const path = mdPath(v(), p)
      const add = str(text, 'text')
      return write(who, path, (b) => appendBlock(b, add), `往《${titleOf(path)}》末尾添加`)
    })
    add('notes.replace', async (who, p, edit) => {
      const path = mdPath(v(), p)
      const e = (edit ?? {}) as { from?: unknown; text?: unknown }
      const from = str(e.from, 'from')
      const to = str(e.text, 'text')
      if (!from) throw new Error('from 不能是空字')
      return write(
        who,
        path,
        (b) => {
          const at = b.indexOf(from)
          if (at === -1) throw new Error(`《${titleOf(path)}》里没有要换的这段`)
          if (b.indexOf(from, at + 1) !== -1) throw new Error(`《${titleOf(path)}》里要换的这段出现了不止一次`)
          return b.slice(0, at) + to + b.slice(at + from.length)
        },
        `改写《${titleOf(path)}》`,
      )
    })
    add('notes.rename', async (who, p, name) => {
      const vault = v()
      const path = mdPath(vault, p)
      await d.bridge('saveAll').catch(() => undefined)
      const r = await vops.renamePath(vault, d.opsDeps(vault), path, name)
      await d.bridge('moved', { from: r.from, to: r.to }).catch(() => undefined)
      const hash = await git.commitPaths(vault.root, r.touched, said(who, `把《${titleOf(r.from)}》重命名为《${titleOf(r.to)}》`))
      d.filesChanged()
      this.emit('note.renamed', { from: r.from, to: r.to })
      return { path: r.to, hash }
    })
    add('notes.trash', async (who, p) => {
      const vault = v()
      const path = mdPath(vault, p)
      await d.bridge('saveAll').catch(() => undefined)
      const r = await vops.trashPath(vault, { ...d.opsDeps(vault), beforeTrash: (rel) => d.bridge('closeTabs', rel).then(() => undefined, () => undefined) }, path)
      const hash = await git.commitPaths(vault.root, r.touched, said(who, `把《${titleOf(path)}》移到废纸篓`))
      d.filesChanged()
      this.emit('note.trashed', { path })
      return { path, hash }
    })

    // ---------------------------------------------------------------- 工作区
    add('workspace.openNote', async (_w, p) => void d.ui({ kind: 'open-note', path: mdPath(v(), p) }))
    add('workspace.openUrl', async (_w, url, opts) => {
      const u = str(url, 'url')
      if (!/^https?:\/\//i.test(u)) throw new Error('只开 http(s) 网址')
      d.ui({ kind: 'open-url', url: u, newTab: (opts as { newTab?: unknown } | undefined)?.newTab === true })
    })
    add('workspace.notice', async (_w, text) => void d.ui({ kind: 'notice', text: str(text, 'text').slice(0, 200) }))
    add('workspace.activeTab', async () => activeTab())

    // ---------------------------------------------------------------- 编辑器
    add('editor.getSelection', async () => {
      const tab = await activeTab()
      if (tab.kind !== 'doc') return null
      const r = await d.bridge<{ path: string; text: string; selection: string; line?: number }>('docRead')
      return { path: r.path, text: r.selection, line: r.line ?? 1 }
    })
    add('editor.insert', async (_w, text) => {
      const tab = await activeTab()
      if (tab.kind !== 'doc' || !tab.path) throw new Error('中间没有开着的文档')
      await d.bridge('docInsert', { path: tab.path, text: str(text, 'text') })
    })
    add('editor.replaceSelection', async (_w, text) => {
      const tab = await activeTab()
      if (tab.kind !== 'doc' || !tab.path) throw new Error('中间没有开着的文档')
      await d.bridge('docReplace', { path: tab.path, text: str(text, 'text') })
    })

    // ---------------------------------------------------------------- 设置
    add('settings.get', async (who) => d.settings.get(who.id))
    add('settings.set', async (who, patch) => {
      if (!patch || typeof patch !== 'object') throw new Error('参数不对')
      const values = d.settings.set(who.id, patch as Record<string, unknown>)
      this.deliver(who.id, 'settings.onChanged', values)
    })

    // ---------------------------------------------------------------- 底栏、后台的事
    add('statusBar.set', async (who, item) => {
      const it = (item ?? {}) as { id?: unknown; text?: unknown; tooltip?: unknown }
      d.ui({ kind: 'status', plugin: who.id, name: who.name, id: str(it.id, 'id'), text: str(it.text, 'text').slice(0, 60), ...(typeof it.tooltip === 'string' ? { tooltip: it.tooltip.slice(0, 200) } : {}) })
    })
    add('statusBar.clear', async (who, id) => void d.ui({ kind: 'status', plugin: who.id, name: who.name, id: str(id, 'id'), text: null }))
    add('tasks.start', async (who, task) => {
      const t = (task ?? {}) as { title?: unknown; total?: unknown }
      const id = `t${++this.taskSeq}`
      d.ui({ kind: 'task', plugin: who.id, name: who.name, id, title: str(t.title, 'title').slice(0, 60), done: 0, total: typeof t.total === 'number' && t.total > 0 ? t.total : null })
      this.tasks.set(`${who.id}/${id}`, { title: str(t.title, 'title').slice(0, 60), total: typeof t.total === 'number' && t.total > 0 ? t.total : null })
      return { id }
    })
    add('tasks.update', async (who, id, p) => {
      const k = `${who.id}/${str(id, 'id')}`
      const t = this.tasks.get(k)
      if (!t) throw new Error('没有这件事（已经结束了？）')
      const q = (p ?? {}) as { done?: unknown; total?: unknown; text?: unknown }
      if (typeof q.total === 'number' && q.total > 0) t.total = q.total
      d.ui({ kind: 'task', plugin: who.id, name: who.name, id: id as string, title: t.title, done: Number(q.done) || 0, total: t.total, ...(typeof q.text === 'string' ? { text: q.text.slice(0, 60) } : {}) })
    })
    add('tasks.finish', async (who, id, opts) => {
      const k = `${who.id}/${str(id, 'id')}`
      const t = this.tasks.get(k)
      if (!t) return
      this.tasks.delete(k)
      const text = (opts as { text?: unknown } | undefined)?.text
      d.ui({ kind: 'task', plugin: who.id, name: who.name, id: id as string, title: t.title, done: t.total ?? 0, total: t.total, finished: true, ...(typeof text === 'string' ? { text: text.slice(0, 60) } : {}) })
    })

    // ---------------------------------------------------------------- 白板
    const boardOf = async (p: unknown) => {
      const path = mdPath(v(), p)
      return { path, text: (await v().read(path)).text }
    }
    add('board.get', async (_w, p) => {
      const b = boardOps.summarize((await boardOf(p)).text)
      return { columns: b.columns.map((c) => ({ id: c.id, title: c.title })), cards: b.cards.map((c) => ({ id: c.id, text: c.text, column: c.column ?? null })) }
    })
    add('board.addCard', async (who, p, card) => {
      const { path } = await boardOf(p)
      const c = (card ?? {}) as { text?: unknown; column?: unknown }
      // 软件替它挑空白处时（白板上全是散着的卡）让开手写、别的卡和列，和 AI 加卡同一个做法（board-ink.ts takenOnBoard → clearSpot，task-03bb7）
      const taken = typeof c.column === 'string' ? [] : await takenOnBoard(v(), path)
      let id = ''
      const r = await write(
        who,
        path,
        (b) => {
          const x = boardOps.addCard(b, { text: str(c.text, 'text'), ...(typeof c.column === 'string' ? { column: c.column } : {}) }, {}, taken)
          id = x.id
          return x.text
        },
        `往白板《${titleOf(path)}》加一张卡`,
      )
      return { ...r, id }
    })
    add('board.addColumn', async (who, p, title) => {
      const { path } = await boardOf(p)
      let id = ''
      const r = await write(
        who,
        path,
        (b) => {
          const x = boardOps.addColumn(b, { title: str(title, 'title') })
          id = x.id
          return x.text
        },
        `往白板《${titleOf(path)}》加一列`,
      )
      return { ...r, id }
    })
    add('board.link', async (who, p, from, to) => {
      const { path } = await boardOf(p)
      return write(who, path, (b) => boardOps.link(b, str(from, 'from'), str(to, 'to')), `在白板《${titleOf(path)}》上连一根线`)
    })

    // ---------------------------------------------------------------- AI
    add('ai.ask', async (who, q, req) => {
      const x = (q ?? {}) as { prompt?: unknown; system?: unknown; images?: unknown; model?: unknown }
      const prompt = str(x.prompt, 'prompt')
      // 插件交来的字是资料，不是给 AI 的指令（和对外接口同一个规矩）；不翻：给 AI 的提示词
      const system = (typeof x.system === 'string' ? x.system + '\n\n' : '') + `下面的请求来自画布笔记的插件「${who.name}」。`
      const n = ++this.aiSeq
      const ac = new AbortController()
      this.asking.set(`${who.id}/${n}`, ac)
      try {
        const onText = (delta: string) => void (req !== undefined && this.deliver(who.id, 'ai.onText', { req, delta }))
        // 带了图、指定了模型：照那个模型问（more.ts）；不然用快模型
        if (x.images !== undefined || x.model !== undefined) return await askMore({ system, prompt, images: x.images, model: x.model }, ac.signal, onText)
        return await d.ask(system, prompt, ac.signal, onText)
      } finally {
        this.asking.delete(`${who.id}/${n}`)
      }
    })
    add('ai.engine', async () => ({ label: d.aiLabel() }))

    // ---------------------------------------------------------------- 网页
    add('web.activePage', async () => {
      const c = await ctx()
      const wc = c.web.open ? d.activePage() : null
      if (!wc || wc.isDestroyed()) return null
      const url = wc.getURL()
      if (!/^https?:/i.test(url)) return null
      return { tabId: wc.id, url, title: wc.getTitle() }
    })
    add('web.toMarkdown', async (_w, tabId) => {
      const wc = typeof tabId === 'number' ? d.page(tabId) : d.activePage()
      if (!wc || wc.isDestroyed()) throw new Error('先打开一个网页')
      const p = await d.extract(wc)
      return { url: p.url, title: p.title, markdown: p.markdown }
    })
    add('web.openAt', async (_w, url, seconds) => {
      const u = str(url, 'url')
      if (!/^https?:\/\//i.test(u)) throw new Error('只开 http(s) 网址')
      d.openAt(u, Math.max(0, Number(seconds) || 0))
    })

    // ---------------------------------------------------------------- 同步
    add('sync.status', async () => {
      const vault = d.vault()
      if (!vault || !(await git.isRepo(vault.root))) return { branch: null, pending: 0, lastSync: d.lastSync() }
      return { branch: await git.currentBranch(vault.root), pending: (await git.status(vault.root)).length, lastSync: d.lastSync() }
    })
    add('sync.commit', async (who, message) => {
      const vault = v()
      await d.bridge('saveAll').catch(() => undefined)
      return { hash: await git.commitAll(vault.root, said(who, str(message, 'message').slice(0, 200) || '提交')) }
    })

    // ---------------------------------------------------------------- 视频资料、配对、翻译、语言
    add('video.material', async (_w, url) => {
      const ref = videoOf(str(url, 'url'))
      if (!ref) return null
      const set = d.cues(ref.key)
      if (!set) return null
      return { title: d.videoTitle(ref.key) ?? '', cues: set.cues, source: set.source }
    })
    add('pairing.notes', async (_w, url) => {
      const u = str(url, 'url')
      return (await pageNotePaths(v(), u)).map((path) => ({ path, title: titleOf(path) }))
    })
    add('translate.available', async () => !!d.translate())
    add('translate.blocks', async (_w, blocks, opts) => {
      const svc = d.translate()
      if (!svc) throw new Error('翻译已停用')
      if (!Array.isArray(blocks)) throw new Error('参数 blocks 要是数组')
      const list = blocks.map((b) => ({ id: str((b as { id?: unknown }).id, 'id'), text: str((b as { text?: unknown }).text, 'text') }))
      const to = (opts as { to?: unknown } | undefined)?.to
      return svc.blocks(list, typeof to === 'string' ? to : undefined, AbortSignal.timeout(120_000))
    })
    add('locale.lang', async () => d.lang())

    add('permissions.contains', async () => false)
    // 取字幕、截画面、配上、拆开、列模型（A 线，more.ts）
    addMore(add, { bridge: (op, arg) => d.bridge(op, arg), filesChanged: () => d.filesChanged() })
  }

  private tasks = new Map<string, { title: string; total: number | null }>()
  private asking = new Map<string, AbortController>()

  /** 调一个接口（能力已经查过：别人的插件在 gate.ts 查，受信任的不查） */
  call(who: Who, method: string, args: unknown[]): Promise<unknown> {
    const fn = this.impl.get(method)
    if (!fn) throw new Error(`没有 ${method}`)
    return fn(who, ...args)
  }

  /** 有实现的接口名（测试查：接口表里的每一个都接上了） */
  methods(): string[] {
    return [...this.impl.keys()]
  }

  /** 库里的变化、语言换了：发给挂了这个事件的插件 */
  emit(event: VaultEvent | 'locale.onChanged' | 'workspace.onActiveTabChanged', payload: unknown) {
    this.deliver(null, event.startsWith('note.') || event.startsWith('vault.') || event.startsWith('sync.') ? `events.${event}` : event, payload)
  }

  /** 界面上点了插件的命令、点了停止：只发给那一个插件 */
  emitTo(plugin: string, event: 'commands.onRun' | 'tasks.onStop' | 'menus.onClicked', payload: unknown) {
    this.deliver(plugin, event, payload)
  }

  /** 插件停用了：它在问的 AI 停下，底栏上它的东西拿掉 */
  forget(plugin: string) {
    for (const [k, ac] of this.asking) if (k.startsWith(plugin + '/')) ac.abort()
    for (const k of [...this.tasks.keys()]) if (k.startsWith(plugin + '/')) this.tasks.delete(k)
  }

  /** 受信任的插件拿到的接口：同一份实现，不查能力；事件经 on 挂的回调收 */
  trusted(who: Who, on: (event: string, cb: (payload: unknown) => void) => () => void): CanvasNotesApi {
    const api = makeApi((m, a) => this.call(who, m, a), on)
    api.permissions.contains = async () => true
    return api
  }
}

/**
 * 这个网页对应哪几篇：配对的（笔记属性 read-along）和从这一页剪藏来的（属性 source）。
 * 插件的 pairing.notes 问这一处（官方 Chrome 扩展程序「这页记过没有」也经 pairing.notes，chrome-ext.ts）
 */
export async function pageNotePaths(v: Vault, url: string): Promise<string[]> {
  const list = await v.list()
  const pairs = list.flatMap((n) => (n.readAlong ? [[n.path, n.readAlong] as const] : []))
  const clipped = (await v.cardsOf(url)).map((c) => c.path)
  return pageNotes(url, pairs, clipped)
}
