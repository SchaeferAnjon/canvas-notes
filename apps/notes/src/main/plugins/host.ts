/**
 * 内置插件在主进程这边的接口和运行：每个插件是一个 MainPlugin，主进程按它声明的权限给它一个 PluginHost。
 *
 * 界面调插件：window.cnPlugins.call(id, 方法, ...参数) → 'plugins:call'；网页预加载也走 'plugins:call'，
 * 但只能调注册时写了 page: true 的方法。插件关着时它的方法一律不让调。
 * 装着没有、开关和设置存在 <userData>/plugins/state.json（「装着」和「开着」分开：移除只记一笔没装着，开关和设置都留着，装回来照旧），声明了 fileKeys 的长字段各存 <userData>/plugins/<id>/<key>.txt；都在后台写（main/plugins/index.ts 的 latestWriter），
 * 退出时同步写掉还没落盘的。插件自己的东西（缓存之类）放 <userData>/plugins/<id>/。
 */
import type { WebContents } from 'electron'
import type { CliId as EngineId } from '@cn/ai-engines/shared'
import type { PageState, PluginInfo, PluginManifest, PluginPermission } from '../../shared/plugins'
import type { Vault } from '../vault'

export interface CallContext {
  /** 谁调的：主窗口的界面，还是右栏某个网页的预加载 */
  from: 'app' | 'page'
  sender: WebContents
}

export type Handler = (ctx: CallContext, ...args: unknown[]) => unknown

/** 本机的 AI 命令行：在不在、登录没有（不真的问），问一次（不给工具） */
export interface CliBackend {
  state(id: EngineId): 'ok' | 'login' | 'missing'
  /** pick：只用这一家时设置里选的模型、想多久（不给：Claude Code 用 Haiku，别家用它自己的默认） */
  ask(id: EngineId, system: string, prompt: string, signal: AbortSignal, onText: (delta: string) => void, pick?: { model?: string; effort?: string }): Promise<string>
}

export interface PluginHost<S> {
  readonly id: string
  /** 这个插件自己的文件夹：<userData>/plugins/<id>/ */
  readonly dir: string
  settings(): S
  /** 插件现在开着没有（关掉时插件自己的钩子要放行，比如拦广告）*/
  enabled(): boolean
  /** 注册一个能被调的方法；page: true 时网页预加载也能调（默认只有界面能调） */
  handle(method: string, fn: Handler, opts?: { page?: boolean }): void
  /** 发一个事件给界面（window.cnPlugins.on(id, event, cb) 收） */
  emit(event: string, payload?: unknown): void
  /** 发一个事件给某个网页的预加载 */
  emitToPage(wc: WebContents, event: string, payload?: unknown): void
  /** 打开着的库：要声明「读笔记」或「写笔记」 */
  vault(): Vault
  /** 问一次快模型（不给工具）：要声明「联网」 */
  ai(system: string, prompt: string, signal: AbortSignal, onText?: (delta: string) => void): Promise<string>
  /** 用哪家 AI 答（设置页里显示） */
  aiLabel(): string
  /** 自己挑用哪个本机 AI 命令行（翻译）：要声明「联网」 */
  cli(): CliBackend
  /** 告诉界面库里的文件变了 */
  filesChanged(): void
  /** 插件写了一篇笔记：开着它的编辑器照外部改动合并（主进程自己写的，监听不报） */
  noteChanged(path: string, text: string): void
  /** 界面窗口还在、界面进程活着（发给界面的事件有人收） */
  appAlive(): boolean
  /** 退出前要做的（存缓存之类） */
  onQuit(fn: () => void): void
}

export interface MainPlugin<S = Record<string, unknown>> {
  manifest: PluginManifest
  /** 读出来的设置可能是旧的或被手改坏的：一项一项检查，不对的用默认值 */
  normalizeSettings(raw: unknown): S
  setup(host: PluginHost<S>): void
  /**
   * 设置里这几项（字符串，可能很长：拦广告的自定义规则最多 20 万字）单独存一个文件 <userData>/plugins/<id>/<key>.txt，
   * 改别的设置时不跟着写；也不发给网页（pageState 里没有）
   */
  fileKeys?: string[]
}

/** 开关和设置存在哪：写都在后台（主进程不等磁盘），退出时由存的那一方同步写掉没落盘的（main/plugins/index.ts） */
export interface PluginStore {
  read(): unknown
  write(s: State): void
  /** fileKeys 那几项：读（没有是 null）、后台写（写完 resolve） */
  readText(id: string, key: string): string | null
  writeText(id: string, key: string, text: string): Promise<void>
}

/** 主进程给插件的东西 */
export interface HostDeps {
  dir: string
  vault(): Vault | null
  ai(system: string, prompt: string, signal: AbortSignal, onText: (delta: string) => void): Promise<string>
  aiLabel(): string
  cli: CliBackend
  sendApp(channel: string, ...args: unknown[]): void
  filesChanged(): void
  appAlive(): boolean
  onQuit(fn: () => void): void
}

export interface State {
  enabled: Record<string, boolean>
  settings: Record<string, unknown>
  /** 移除了的自带插件（插件页「我的插件」里点了「移除」）：没写的都装着 */
  removed?: string[]
}

interface Entry {
  plugin: MainPlugin<unknown>
  handlers: Map<string, { fn: Handler; page: boolean }>
}

/** 插件表：开关、设置、方法（不碰 Electron 的 ipc，好单独测） */
export class PluginRegistry {
  private entries = new Map<string, Entry>()
  private state: State
  /** fileKeys 那几项现在的字（插件 id → 项 → 字） */
  private texts = new Map<string, Record<string, string>>()
  /** 查过的设置（主进程每个请求都读设置，同一份只查一次）；改了就丢 */
  private normalized = new Map<string, unknown>()

  constructor(
    private deps: HostDeps,
    private store: PluginStore,
  ) {
    const raw = (store.read() ?? {}) as Partial<State>
    this.state = {
      enabled: raw.enabled && typeof raw.enabled === 'object' ? { ...raw.enabled } : {},
      settings: raw.settings && typeof raw.settings === 'object' ? { ...raw.settings } : {},
    }
    const removed = Array.isArray(raw.removed) ? raw.removed.filter((x): x is string => typeof x === 'string') : []
    if (removed.length) this.state.removed = removed
  }

  add<S>(plugin: MainPlugin<S>) {
    const id = plugin.manifest.id
    if (this.entries.has(id)) throw new Error(`插件 ${id} 已经有了`)
    const entry: Entry = { plugin: plugin as MainPlugin<unknown>, handlers: new Map() }
    this.entries.set(id, entry)
    this.loadTexts(id, plugin.fileKeys ?? [])
    const has = (p: PluginPermission) => plugin.manifest.permissions.includes(p)
    const deps = this.deps
    const host: PluginHost<S> = {
      id,
      dir: `${deps.dir}/${id}`,
      settings: () => this.settingsOf(id) as S,
      enabled: () => this.enabled(id),
      handle(method, fn, opts) {
        entry.handlers.set(method, { fn, page: !!opts?.page })
      },
      emit: (event, payload) => deps.sendApp('plugins:event', id, event, payload),
      emitToPage(wc, event, payload) {
        if (!wc.isDestroyed()) wc.send('plugins:page-event', id, event, payload)
      },
      vault() {
        if (!has('notes:read') && !has('notes:write')) throw new Error(`插件「${plugin.manifest.name}」没有声明读写笔记的权限`)
        const v = deps.vault()
        if (!v) throw new Error('未打开库')
        return v
      },
      ai(system, prompt, signal, onText = () => {}) {
        if (!has('net')) return Promise.reject(new Error(`插件「${plugin.manifest.name}」没有声明联网的权限`))
        return deps.ai(system, prompt, signal, onText)
      },
      aiLabel: () => deps.aiLabel(),
      cli() {
        if (!has('net')) throw new Error(`插件「${plugin.manifest.name}」没有声明联网的权限`)
        return deps.cli
      },
      filesChanged: () => deps.filesChanged(),
      noteChanged: (path, text) => deps.sendApp('note:changed', path, text),
      appAlive: () => deps.appAlive(),
      onQuit: (fn) => deps.onQuit(fn),
    }
    plugin.setup(host)
  }

  /**
   * fileKeys 那几项从各自的文件读进来。旧版存在 state.json 里的（2026-12 以前拦广告的自定义规则）：先写进新文件，读回来一样了再从 state.json 里去掉
   */
  private loadTexts(id: string, keys: string[]) {
    const t: Record<string, string> = {}
    this.texts.set(id, t)
    const old = (this.state.settings[id] ?? {}) as Record<string, unknown>
    for (const k of keys) {
      const file = this.store.readText(id, k)
      if (file !== null) t[k] = file
      else if (typeof old[k] === 'string') {
        const text = old[k] as string
        t[k] = text
        void this.store.writeText(id, k, text).then(() => {
          if (this.store.readText(id, k) !== text) return console.error(`[plugins] ${id} 的 ${k} 搬到单独的文件以后读回来不一样，先留在 state.json 里`)
          const cur = this.state.settings[id] as Record<string, unknown> | undefined
          if (!cur || !(k in cur)) return
          const rest = { ...cur }
          delete rest[k]
          this.state.settings[id] = rest
          this.store.write(this.state)
        })
      }
    }
  }

  private fileKeys(id: string): string[] {
    return this.entries.get(id)!.plugin.fileKeys ?? []
  }

  private settingsOf(id: string): unknown {
    if (!this.normalized.has(id)) this.normalized.set(id, this.entries.get(id)!.plugin.normalizeSettings({ ...((this.state.settings[id] as object) ?? {}), ...this.texts.get(id) }))
    return this.normalized.get(id)
  }

  /** 开着：装着、开关没关 */
  enabled(id: string): boolean {
    return this.installed(id) && this.state.enabled[id] !== false
  }

  /** 装着：没在插件页里移除 */
  installed(id: string): boolean {
    return this.entries.has(id) && !this.state.removed?.includes(id)
  }

  /**
   * 移除（取消登记）、装回来：只动「装着没有」这一笔，开关、设置、插件自己的文件夹和库里的东西都不动，装回来照旧。
   * enable：装回来时顺手打开（「发现」里点「安装」）；撤销移除不给，回到移除前的样子
   */
  setInstalled(id: string, on: boolean, opts: { enable?: boolean } = {}): PluginInfo[] {
    this.need(id)
    const rest = (this.state.removed ?? []).filter((x) => x !== id)
    const removed = on ? rest : [...rest, id]
    if (removed.length) this.state.removed = removed
    else delete this.state.removed
    if (on && opts.enable) this.state.enabled[id] = true
    this.store.write(this.state)
    return this.list()
  }

  list(): PluginInfo[] {
    return [...this.entries.values()].map(({ plugin }) => ({
      ...plugin.manifest,
      installed: this.installed(plugin.manifest.id),
      enabled: this.enabled(plugin.manifest.id),
      settings: this.settingsOf(plugin.manifest.id) as Record<string, unknown>,
    }))
  }

  pageState(): PageState {
    return Object.fromEntries(
      this.list().map((p) => {
        const keys = this.fileKeys(p.id)
        return [p.id, { enabled: p.enabled, settings: keys.length ? Object.fromEntries(Object.entries(p.settings).filter(([k]) => !keys.includes(k))) : p.settings }]
      }),
    )
  }

  setEnabled(id: string, on: boolean): PluginInfo[] {
    this.need(id)
    this.state.enabled[id] = on
    this.store.write(this.state)
    return this.list()
  }

  setSettings(id: string, patch: Record<string, unknown>): PluginInfo[] {
    const e = this.need(id)
    const cur = this.settingsOf(id) as Record<string, unknown>
    const next = e.plugin.normalizeSettings({ ...cur, ...patch }) as Record<string, unknown>
    const keys = this.fileKeys(id)
    const t = this.texts.get(id)!
    for (const k of keys) {
      if (typeof next[k] !== 'string' || next[k] === t[k]) continue
      t[k] = next[k] as string
      void this.store.writeText(id, k, t[k])
    }
    this.state.settings[id] = keys.length ? Object.fromEntries(Object.entries(next).filter(([k]) => !keys.includes(k))) : next
    this.normalized.delete(id)
    this.store.write(this.state)
    return this.list()
  }

  async call(ctx: CallContext, id: string, method: string, args: unknown[]): Promise<unknown> {
    const e = this.need(id)
    const h = e.handlers.get(method)
    if (!h) throw new Error(`插件「${e.plugin.manifest.name}」没有 ${method}`)
    if (ctx.from === 'page' && !h.page) throw new Error('网页里不能调这个')
    if (!this.enabled(id)) throw new Error(`插件「${e.plugin.manifest.name}」关着，先在插件面板里打开`)
    return h.fn(ctx, ...args)
  }

  private need(id: string): Entry {
    const e = typeof id === 'string' ? this.entries.get(id) : undefined
    if (!e) throw new Error('没有这个插件')
    return e
  }
}
