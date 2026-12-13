/**
 * 照插件规范装、跑插件（主进程）：一张插件表（自带的、本机文件夹装的、从 Chrome 来的）、装插件时那一张、用的那一刻问一句、
 * 别人的插件经 chrome.canvasNotes 调公开接口、受信任插件的看门和自动停用。
 *
 * - 别人的插件（单独运行）就是 Chrome 插件：后台在它自己的进程（service worker），小窗、面板是它自己的网页，嵌进窗口也各自一个进程；
 *   它只能经 chrome.canvasNotes 请软件办事（web/ext-api/canvas-notes.ts → main/plugin-api/gate.ts 查能力 → main/plugin-api 做事）。
 *   它的页面没有响应、崩了，界面报上来（fault），连着 3 次自动停用，插件表那一行写「已停用：出错」和原话；好好调成一次接口就从 0 数起。
 * - 受信任的插件（run: "in-app"）在软件里跑：自带的（拦广告）编进软件；别人写的，装时勾了「我信任这个插件的作者」才装，
 *   它清单里 canvas_notes.main 那个文件在主进程里跑。它们的代码都经看门（watchdog.ts）：卡住主进程、软件被强制退出后，下次打开自动停用，
 *   左栏底下说一句「上次「X」卡住了画布笔记，已停用」。
 * 自己的状态（谁被自动停用了、为什么，连着出错几次，信任过哪些，清单里设置项的值）存 <userData>/plugins/spec.json；
 * 用户改过的位置不在这里（顶栏线另存），清单里的默认位置每次从清单读，两样分开。
 */
import { readManifest, type PluginSpec, defaultPlacement, canvasLines } from '@cn/plugin-api/manifest'
import type { CanvasNotesApi } from '@cn/plugin-api'
import { atomicWriteSync } from '@cn/atomic'
import { app, type BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent, session, webContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { installWebLines } from '../../../shared/extension-apis'
import { t, uiLang } from '../../../shared/i18n'
import type { PluginInfo } from '../../../shared/plugins'
import { catalogItem } from '../../../shared/plugin-catalog'
import type { InstallPreview, InstallRefused, PluginRow } from '../../../shared/plugin-spec'
import { videoOf } from '../../../shared/video'
import { fastEngine, bridge, opsDeps } from '../../agent'
import { askFast } from '../../ai'
import { PluginApi, type Who } from '../../plugin-api'
import { hostsOf } from '../../plugin-api/gate'
import { E2E } from '../../test-mode'
import type { Vault } from '../../vault'
import { videoMaterial } from '../../video/material'
import { activeWebPage, openWebUrl, pluginPageShown, webExtensions, webPage } from '../../web'
import { registerCanvasNotes } from '../../web/ext-api/canvas-notes'
import { iconDataUrl, readManifest as readChromeManifest } from '../../web/chrome-data'
import { extractPage } from '../../web/page-clip'
import { translateService } from '../services'
import type { PluginRegistry } from '../host'
import { Watchdog } from './watchdog'

/** 连着出错几次自动停用 */
export const FAULT_LIMIT = 3

interface SpecState {
  plugins: Record<string, { faults?: number; disabled?: PluginRow['disabled']; trusted?: boolean; settings?: Record<string, string | number | boolean> }>
}

/** 别人写的受信任插件在主进程里那一半交出来的 */
interface ThirdPartyMain {
  activate(ctx: { id: string; dir: string; api: CanvasNotesApi; testMode: boolean; guarded<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R }): void
}

/** 还没照规范改的自带插件：作用在哪先照设计页分工 A 的表写在这里（改完以后读各自的 manifest.json；七个都改完了，留着给以后的老写法插件） */
const LEGACY_ACTS_ON: Record<string, PluginSpec['actsOn']> = {}
/**
 * 默认不在网页栏也不在顶栏的自带插件：清单里写了地址栏星标那一处的（书签管家，靠星标和新标签页；设计页分工 A 第 2 张表）。
 * main/plugins/index.ts 读清单时填（@cn/plugin-api 的 starOf）
 */
export const NO_ICON = new Set<string>()

function legacySpec(p: PluginInfo): PluginSpec {
  const perms: PluginSpec['permissions'] = []
  if (p.permissions.includes('notes:read')) perms.push('notes.read')
  if (p.permissions.includes('notes:write')) perms.push('notes.write')
  if (p.permissions.includes('net')) perms.push('ai')
  return {
    name: p.name,
    version: '',
    description: p.description,
    actsOn: LEGACY_ACTS_ON[p.id] ?? 'web',
    run: 'in-app',
    permissions: perms,
    optionalPermissions: [],
    privileges: [],
    contributes: { toolbar: [], commands: [], views: [], statusBar: [], menus: [], selection: [] },
    settings: [],
    minAppVersion: null,
    main: null,
    app: null,
    hasAction: true,
  }
}

/** 只动网页的 Chrome 插件（没有 canvas_notes、或清单读不过时）：作用在网页、单独运行、什么能力都不要 */
const webOnlySpec = (name: string, version: string): PluginSpec => ({
  name,
  version,
  description: '',
  actsOn: 'web',
  run: 'isolated',
  permissions: [],
  optionalPermissions: [],
  privileges: [],
  contributes: { toolbar: [], commands: [], views: [], statusBar: [], menus: [], selection: [] },
  settings: [],
  minAppVersion: null,
  main: null,
  app: null,
  hasAction: true,
})

export interface SpecDeps {
  window(): BrowserWindow | null
  vault(): Vault | null
  /** 自带插件的插件表（main/plugins/host.ts；它建的时候要这里的看门和接口，所以给一个取的函数） */
  builtins(): PluginRegistry
  /** 照规范写的自带插件读好的清单（拦广告） */
  builtinSpecs: Map<string, PluginSpec>
  tell(path: string, text: string): void
  lastSync(): number | null
  /** 自带插件开关变了：界面和每个网页都知道一下（main/plugins/index.ts 的 changed） */
  builtinChanged(): void
}

export class PluginSpecs {
  readonly watchdog: Watchdog
  readonly api: PluginApi
  private dir = join(app.getPath('userData'), 'plugins')
  private file = join(this.dir, 'spec.json')
  private state: SpecState
  /** 受信任插件挂的事件回调：插件 → 事件 → 回调 */
  private listeners = new Map<string, Map<string, Set<(p: unknown) => void>>>()
  /** 别人的插件发事件（registerCanvasNotes 给的） */
  private isolatedEmit: ((to: string | null, event: string, payload: unknown) => void) | null = null
  /** 装插件时那一张：凭据 → 文件夹和读好的清单；自带插件（「发现」里点「安装」）是它的编号 */
  private previews = new Map<string, { dir: string; spec: PluginSpec } | { builtin: string }>()
  private asking = new Map<number, (allow: boolean) => void>()
  private askSeq = 0
  /** 界面还没起来时要说的话（自动停用了谁）：界面一起来来取 */
  private notices: string[] = []
  /** 别人写的受信任插件起来了的 */
  private started = new Set<string>()
  private lastHang: ReturnType<Watchdog['takeLast']> = null
  /** 清单读好的（插件编号 + 版本 → 读好的那一份） */
  private specCache = new Map<string, { spec: PluginSpec; hosts: string[] } | null>()

  constructor(private d: SpecDeps) {
    mkdirSync(this.dir, { recursive: true })
    this.state = this.read()
    // 看门最先开：自带的受信任插件（拦广告）在插件表建的时候就起来了；上次留下的卡住记录先取走，插件表建好后再停用（start）
    this.watchdog = new Watchdog(join(this.dir, 'hang.json'))
    this.lastHang = this.watchdog.takeLast()
    this.watchdog.start()
    app.on('will-quit', () => this.watchdog.stop())
    this.api = new PluginApi(
      {
        vault: d.vault,
        bridge: (op, arg) => bridge(op, arg),
        tell: d.tell,
        filesChanged: () => this.send('files:changed'),
        ui: (m) => this.send('plugin-spec:ui', m),
        ask: (system, prompt, signal, onText) => askFast(system, prompt, signal, onText),
        aiLabel: () => fastEngine().label,
        activePage: activeWebPage,
        page: webPage,
        extract: extractPage,
        openAt(url, seconds) {
          const u = new URL(url)
          if (seconds) u.searchParams.set('t', String(Math.floor(seconds)))
          openWebUrl(u.href)
        },
        cues: (key) => {
          const c = videoMaterial().cues(key)
          return c ? { source: c.source, cues: c.cues.map((x) => ({ start: x.start, end: x.end, text: x.text })) } : null
        },
        videoTitle: (key) => videoMaterial().info(key)?.title ?? null,
        translate() {
          const svc = translateService()
          if (!svc || !d.builtins().enabled('translate')) return null
          return {
            async blocks(blocks, to, signal) {
              const got = new Map<string, string | null>()
              await svc.translateBlocks(blocks, to ? { target: to } : {}, (r) => got.set(r.id, r.text), signal)
              return blocks.map((b) => ({ id: b.id, text: got.get(b.id) ?? null }))
            },
          }
        },
        lang: () => (uiLang() === 'en' ? 'en' : 'zh'),
        lastSync: d.lastSync,
        opsDeps,
        settings: {
          get: (id) => this.settingsOf(id),
          set: (id, patch) => this.setSettings(id, patch),
        },
      },
      (to, event, payload) => this.deliver(to, event, payload),
    )
  }

  private read(): SpecState {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<SpecState>
      return { plugins: raw.plugins && typeof raw.plugins === 'object' ? raw.plugins : {} }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' || e instanceof SyntaxError) return { plugins: {} }
      throw e
    }
  }

  private save() {
    atomicWriteSync(this.file, JSON.stringify(this.state, null, 2))
  }

  private rec(id: string) {
    return (this.state.plugins[id] ??= {})
  }

  private send(channel: string, ...args: unknown[]) {
    const w = this.d.window()
    if (w && !w.isDestroyed()) w.webContents.send(channel, ...args)
  }

  // ---------------------------------------------------------------- 事件

  /** 受信任的插件拿到的接口（同一份实现，不查能力） */
  trustedApi(who: Who): CanvasNotesApi {
    return this.api.trusted(who, (event, cb) => {
      const byEvent = this.listeners.get(who.id) ?? new Map<string, Set<(p: unknown) => void>>()
      this.listeners.set(who.id, byEvent)
      const set = byEvent.get(event) ?? new Set()
      byEvent.set(event, set)
      set.add(cb)
      return () => set.delete(cb)
    })
  }

  private deliver(to: string | null, event: string, payload: unknown) {
    for (const [id, byEvent] of this.listeners) {
      if (to && id !== to) continue
      for (const cb of [...(byEvent.get(event) ?? [])]) {
        try {
          this.watchdog.run(id, () => cb(payload))
        } catch (e) {
          console.error(`[plugins] 插件 ${id} 处理 ${event} 出错`, e)
        }
      }
    }
    this.isolatedEmit?.(to, event, payload)
    // 自带插件在窗口里那一半挂的（renderer/plugins/spec/trusted-app.ts）
    if (!to || this.d.builtins().list().some((p) => p.id === to)) this.send('plugin-spec:event', to, event, payload)
  }

  // ---------------------------------------------------------------- 清单

  /** 一个加载着的 Chrome 插件的清单（读过的记着，换了版本重读）；清单读不过当成只动网页的 */
  pluginOf(extId: string): { spec: PluginSpec; hosts: string[] } | null {
    const ext = session.fromPartition('persist:web').extensions.getExtension(extId)
    if (!ext) return null
    const key = `${extId}@${ext.version}`
    if (!this.specCache.has(key)) {
      const r = readManifest(ext.manifest, { appVersion: app.getVersion() })
      this.specCache.set(key, { spec: r.ok ? r.spec : webOnlySpec(ext.name, ext.version), hosts: hostsOf(ext.manifest as never) })
    }
    return this.specCache.get(key) ?? null
  }

  // ---------------------------------------------------------------- 插件表

  async rows(): Promise<PluginRow[]> {
    const out: PluginRow[] = []
    for (const p of this.d.builtins().list()) {
      const spec = this.d.builtinSpecs.get(p.id) ?? legacySpec(p)
      const r = this.state.plugins[p.id]
      out.push({
        id: p.id,
        source: 'builtin',
        name: spec.name,
        version: spec.version,
        description: spec.description,
        installed: p.installed,
        enabled: p.enabled,
        spec,
        placement: NO_ICON.has(p.id) ? { webBar: false, toolbar: false } : defaultPlacement(spec),
        ...(r?.disabled ? { disabled: r.disabled } : {}),
      })
    }
    const ext = webExtensions()
    for (const x of ext ? await ext.list() : []) {
      const dir = ext!.folderOf(x.id)
      let spec = webOnlySpec(x.name, x.version)
      let error = x.error
      if (dir) {
        try {
          const r = readManifest(await readChromeManifest(dir), { appVersion: app.getVersion() })
          if (r.ok) spec = r.spec
          else error ??= r.errors.join('；')
        } catch (e) {
          error ??= String((e as Error).message ?? e)
        }
      }
      const r = this.state.plugins[x.runtimeId ?? x.id]
      out.push({
        id: x.runtimeId ?? x.id,
        source: x.from === '本机文件夹' ? 'folder' : 'chrome', // 不翻：和 shared/extension-apis 的 FROM_FOLDER 比
        name: x.name,
        version: x.version,
        description: spec.description,
        installed: true,
        enabled: x.enabled,
        ...(x.icon ? { icon: x.icon } : {}),
        spec,
        placement: defaultPlacement(spec),
        ...(r?.disabled ? { disabled: r.disabled } : {}),
        ...(error ? { error } : {}),
      })
    }
    return out
  }

  private async changed() {
    this.send('plugin-spec:rows', await this.rows())
  }

  // ---------------------------------------------------------------- 装

  /** 读一个文件夹的清单，给装插件时那一张；清单不对回不对在哪 */
  async preview(dir: string): Promise<InstallPreview | InstallRefused> {
    let raw: unknown
    try {
      raw = await readChromeManifest(dir)
    } catch (e) {
      return { errors: [(e as NodeJS.ErrnoException).code === 'ENOENT' ? t('这个文件夹里没有 manifest.json') : String((e as Error).message ?? e)] }
    }
    const r = readManifest(raw, { appVersion: app.getVersion() })
    if (!r.ok) return { errors: r.errors }
    const token = randomUUID()
    this.previews.set(token, { dir, spec: r.spec })
    const m = raw as Parameters<typeof installWebLines>[0] & { canvas_notes?: { run_reason?: unknown } }
    const web = installWebLines(m, uiLang() === 'en' ? 'en' : 'zh')
    const canvas = canvasLines(r.spec)
    const icon = await iconDataUrl(dir, raw as never).catch(() => undefined)
    const reason = m.canvas_notes?.run_reason
    return {
      token,
      name: r.spec.name,
      version: r.spec.version,
      from: t('本机文件夹 · 开发者模式'),
      ...(icon ? { icon } : {}),
      web: web.length ? web : null,
      canvas: canvas ? canvas.map((l) => ({ text: t(l.label), atUse: l.atUse })) : null,
      trusted: r.spec.run === 'in-app',
      ...(typeof reason === 'string' && reason.trim() ? { runReason: reason.trim().slice(0, 200) } : {}),
      warnings: r.warnings,
    }
  }

  /**
   * 「发现」里点自带插件的「安装」：同一张装插件的卡，按插件目录里的清单列两组能力。自带插件跟着软件发版、代码在软件里，
   * 不要「我信任这个插件的作者」那一勾（那一勾是给别人写的、在软件里运行的插件）
   */
  previewBuiltin(id: string): InstallPreview {
    const reg = this.d.builtins()
    const spec = this.d.builtinSpecs.get(id)
    const item = catalogItem(id)
    if (!spec || !item || !reg.list().some((p) => p.id === id)) throw new Error('没有这个插件')
    const token = randomUUID()
    this.previews.set(token, { builtin: id })
    const web = installWebLines(item.manifest as Parameters<typeof installWebLines>[0], uiLang() === 'en' ? 'en' : 'zh')
    const canvas = canvasLines(spec)
    return {
      token,
      name: t(spec.name),
      version: spec.version,
      from: t('画布笔记自带'),
      builtin: id,
      web: web.length ? web : null,
      canvas: canvas ? canvas.map((l) => ({ text: t(l.label), atUse: l.atUse })) : null,
      trusted: false,
      warnings: [],
    }
  }

  /** 自带插件装回来、取消登记：插件表、清单那一份（出现位置、顶栏、右键菜单和选中工具栏上的项）、每个网页一起更新 */
  private async setBuiltinInstalled(id: string, on: boolean, opts: { enable?: boolean } = {}): Promise<PluginRow[]> {
    this.d.builtins().setInstalled(id, on, opts)
    this.d.builtinChanged()
    await this.changed()
    return this.rows()
  }

  async install(token: string, trusted: boolean): Promise<PluginRow> {
    const p = this.previews.get(token)
    if (!p) throw new Error('添加插件的窗口已过期，请重新选择文件夹')
    if ('builtin' in p) {
      this.previews.delete(token)
      const rows = await this.setBuiltinInstalled(p.builtin, true, { enable: true })
      return rows.find((x) => x.id === p.builtin)!
    }
    if (p.spec.run === 'in-app' && !trusted) throw new Error('在画布笔记里面运行的插件要勾选「我信任这个插件的作者」')
    this.previews.delete(token)
    const ext = webExtensions()
    if (!ext) throw new Error('内置浏览器还没准备好')
    const info = await ext.loadUnpacked(p.dir)
    const id = info.runtimeId ?? info.id
    const r = this.rec(id)
    delete r.disabled
    r.faults = 0
    if (p.spec.run === 'in-app') r.trusted = true
    this.save()
    if (p.spec.run === 'in-app') await this.startTrusted(id)
    await this.changed()
    return (await this.rows()).find((x) => x.id === id)!
  }

  /** 别人写的受信任插件：清单 canvas_notes.main 那个文件在主进程里跑（装的时候勾过信任的才跑） */
  private async startTrusted(id: string) {
    if (this.started.has(id) || !this.state.plugins[id]?.trusted) return
    const p = this.pluginOf(id)
    const dir = webExtensions()?.folderOf(id)
    if (!p || p.spec.run !== 'in-app' || !p.spec.main || !dir) return
    const file = resolve(dir, p.spec.main)
    if (!file.startsWith(resolve(dir) + '/')) throw new Error('canvas_notes.main 要在插件文件夹里')
    const mod = (await import(pathToFileURL(file).href)) as { default?: ThirdPartyMain } & Partial<ThirdPartyMain>
    const entry = (mod.default ?? mod) as ThirdPartyMain
    if (typeof entry.activate !== 'function') throw new Error(`${p.spec.main} 没有 activate`)
    this.started.add(id)
    const who = { id, name: p.spec.name }
    const own = join(this.dir, id)
    mkdirSync(own, { recursive: true })
    this.watchdog.run(id, () => entry.activate({ id, dir: own, api: this.trustedApi(who), testMode: E2E, guarded: (fn) => this.watchdog.wrap(id, fn) }))
  }

  // ---------------------------------------------------------------- 开、关、出错、卡住

  async setEnabled(id: string, on: boolean, why?: PluginRow['disabled']): Promise<PluginRow[]> {
    const r = this.rec(id)
    if (on) {
      delete r.disabled
      r.faults = 0
    } else if (why) r.disabled = why
    this.save()
    if (this.d.builtins().list().some((p) => p.id === id)) {
      this.d.builtins().setEnabled(id, on)
      this.d.builtinChanged()
    } else {
      await webExtensions()?.setEnabled(id, on)
      if (on) await this.startTrusted(id).catch((e) => console.error('[plugins] 受信任插件没起来', e))
      else {
        this.listeners.delete(id)
        this.api.forget(id)
      }
    }
    await this.changed()
    return this.rows()
  }

  /** 插件页面没有响应、崩了：记一次，连着 3 次自动停用 */
  async fault(id: string, kind: string, text: string) {
    const r = this.rec(id)
    r.faults = (r.faults ?? 0) + 1
    this.save()
    if (r.faults < FAULT_LIMIT) return
    const name = this.pluginOf(id)?.spec.name ?? id
    await this.setEnabled(id, false, { reason: 'error', text: `${kind}${text ? `：${text}` : ''}`, at: Date.now() })
    this.notice(t('已停用「{name}」：连续出错 {n} 次', { name, n: FAULT_LIMIT }))
  }

  /** 好好调成一次：连着出错的数从 0 数起 */
  ok(id: string) {
    const r = this.state.plugins[id]
    if (r?.faults) {
      r.faults = 0
      this.save()
    }
  }

  private notice(text: string) {
    this.notices.push(text)
    this.send('plugin-spec:notice', text)
  }

  /** 上次软件卡在哪个受信任插件里、被强制退出了：停用它（开软件时调一次） */
  async afterHang() {
    const last = this.lastHang
    this.lastHang = null
    if (!last) return
    const builtin = this.d.builtins().list().find((p) => p.id === last.id)
    const name = builtin ? (this.d.builtinSpecs.get(last.id)?.name ?? builtin.name) : (this.pluginOf(last.id)?.spec.name ?? last.id)
    await this.setEnabled(last.id, false, { reason: 'hang', text: t('上次卡住了画布笔记'), at: last.at })
    this.notice(t('上次「{name}」卡住了画布笔记，已停用', { name: t(name) }))
  }

  // ---------------------------------------------------------------- 清单里的设置项

  private settingsOf(id: string): Record<string, string | number | boolean> {
    const spec = this.pluginOf(id)?.spec ?? this.d.builtinSpecs.get(id)
    const mine = this.state.plugins[id]?.settings ?? {}
    return Object.fromEntries((spec?.settings ?? []).map((s) => [s.key, s.key in mine ? mine[s.key]! : s.default]))
  }

  private setSettings(id: string, patch: Record<string, unknown>): Record<string, string | number | boolean> {
    const spec = this.pluginOf(id)?.spec ?? this.d.builtinSpecs.get(id)
    const r = this.rec(id)
    const cur = { ...(r.settings ?? {}) }
    for (const [k, v] of Object.entries(patch)) {
      const s = spec?.settings.find((x) => x.key === k)
      if (!s) throw new Error(`清单里没有设置项 ${k}`)
      const ok = s.type === 'toggle' ? typeof v === 'boolean' : s.type === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === 'string' && (s.type !== 'select' || !!s.options?.includes(v))
      if (!ok) throw new Error(`设置项 ${k} 的值不对`)
      cur[k] = v as string | number | boolean
    }
    r.settings = cur
    this.save()
    return this.settingsOf(id)
  }

  // ---------------------------------------------------------------- 用的那一刻问一句

  ask(who: Who, text: string): Promise<boolean> {
    const w = this.d.window()
    if (!w || w.isDestroyed()) return Promise.resolve(false)
    const reqId = ++this.askSeq
    return new Promise((done) => {
      this.asking.set(reqId, done)
      w.webContents.send('plugin-spec:ask', { reqId, text })
    })
  }

  // ---------------------------------------------------------------- 接上

  /** 接上 Chrome 插件那一套（别人的插件经它调接口）和界面的 ipc */
  wire() {
    const ext = webExtensions()
    if (ext)
      this.isolatedEmit = registerCanvasNotes(
        ext.apis,
        session.fromPartition('persist:web'),
        () => this.api,
        {
          plugin: (extId) => this.pluginOf(extId),
          ask: (who, text) => this.ask(who, text),
          urlOf: (tabId) => (tabId === undefined ? activeWebPage() : webPage(tabId))?.getURL() ?? null,
        },
        (extId) => this.ok(extId),
      )
    const appOnly = (e: IpcMainInvokeEvent) => {
      const w = this.d.window()
      if (!w || e.sender.id !== w.webContents.id) throw new Error('只有主窗口能调用')
    }
    const id = (x: unknown) => {
      if (typeof x !== 'string' || !x) throw new Error('参数不对')
      return x
    }
    ipcMain.handle('plugin-spec:rows', (e) => (appOnly(e), this.rows()))
    // 自带插件在窗口里那一半调公开接口（受信任：不查能力；只认自带插件的编号）
    ipcMain.handle('plugin-spec:trusted-call', (e, x: unknown, method: unknown, args: unknown) => {
      appOnly(e)
      const b = this.d.builtins().list().find((p) => p.id === x)
      if (!b || typeof method !== 'string' || !Array.isArray(args)) throw new Error('参数不对')
      return this.api.call({ id: b.id, name: this.d.builtinSpecs.get(b.id)?.name ?? b.name }, method, args)
    })
    ipcMain.handle('plugin-spec:notices', (e) => (appOnly(e), this.notices.splice(0)))
    ipcMain.handle('plugin-spec:pick-folder', async (e) => {
      appOnly(e)
      let dir: string | undefined
      if (E2E) dir = process.env.CN_PLUGIN_PICK
      else {
        const w = this.d.window()
        const opts: Electron.OpenDialogOptions = { properties: ['openDirectory'], title: t('加载已解压的插件') }
        const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
        dir = r.canceled ? undefined : r.filePaths[0]
      }
      return dir ? this.preview(dir) : null
    })
    ipcMain.handle('plugin-spec:install', (e, token: unknown, trusted: unknown) => (appOnly(e), this.install(id(token), trusted === true)))
    ipcMain.handle('plugin-spec:enable', (e, x: unknown, on: unknown) => (appOnly(e), this.setEnabled(id(x), on === true)))
    ipcMain.handle('plugin-spec:reload', async (e, x: unknown) => {
      appOnly(e)
      this.specCache.clear()
      await webExtensions()?.reload(id(x))
      await this.changed()
      return this.rows()
    })
    ipcMain.handle('plugin-spec:preview-builtin', (e, x: unknown) => (appOnly(e), this.previewBuiltin(id(x))))
    ipcMain.handle('plugin-spec:restore', (e, x: unknown) => {
      appOnly(e)
      const pid = id(x)
      if (!this.d.builtins().list().some((p) => p.id === pid)) throw new Error('没有这个插件')
      return this.setBuiltinInstalled(pid, true)
    })
    ipcMain.handle('plugin-spec:remove', async (e, x: unknown) => {
      appOnly(e)
      const pid = id(x)
      // 自带的只取消登记：开关、设置（state.json、spec.json 里它那一份）、插件自己的文件夹、库里的东西都不动，装回来照旧
      if (this.d.builtins().list().some((p) => p.id === pid)) return this.setBuiltinInstalled(pid, false)
      await webExtensions()?.remove(pid)
      delete this.state.plugins[pid]
      this.save()
      this.listeners.delete(pid)
      this.api.forget(pid)
      await this.changed()
      return this.rows()
    })
    ipcMain.on('plugin-spec:command', (e, x: unknown, cmd: unknown) => {
      if (e.sender.id !== this.d.window()?.webContents.id || typeof x !== 'string' || typeof cmd !== 'string') return
      this.api.emitTo(x, 'commands.onRun', cmd)
    })
    // 右键菜单、选中工具条上插件那一项被点了：只认这几样字段，发给那个插件
    ipcMain.on('plugin-spec:menu', (e, x: unknown, raw: unknown) => {
      if (e.sender.id !== this.d.window()?.webContents.id || typeof x !== 'string' || !raw || typeof raw !== 'object') return
      const r = raw as Record<string, unknown>
      if (typeof r.id !== 'string') return
      const s = (k: string, max: number) => (typeof r[k] === 'string' ? { [k]: (r[k] as string).slice(0, max) } : {})
      this.api.emitTo(x, 'menus.onClicked', { id: r.id, ...s('selection', 20_000), ...s('link', 4000), ...s('url', 4000), ...s('title', 300) })
    })
    ipcMain.on('plugin-spec:task-stop', (e, x: unknown, task: unknown) => {
      if (e.sender.id !== this.d.window()?.webContents.id || typeof x !== 'string' || typeof task !== 'string') return
      this.api.emitTo(x, 'tasks.onStop', task)
    })
    ipcMain.on('plugin-spec:page-shown', (e, wcId: unknown) => {
      if (e.sender.id === this.d.window()?.webContents.id && typeof wcId === 'number') pluginPageShown(wcId)
    })
    ipcMain.on('plugin-spec:kill-page', (e, wcId: unknown) => {
      if (e.sender.id !== this.d.window()?.webContents.id || typeof wcId !== 'number') return
      const wc = webContents.fromId(wcId)
      // 只结束嵌在软件窗口里的插件页面
      if (wc && !wc.isDestroyed() && wc.hostWebContents?.id === e.sender.id && wc.getURL().startsWith('chrome-extension://')) wc.forcefullyCrashRenderer()
    })
    ipcMain.on('plugin-spec:fault', (e, x: unknown, kind: unknown, text: unknown) => {
      if (e.sender.id !== this.d.window()?.webContents.id || typeof x !== 'string') return
      void this.fault(x, String(kind ?? ''), String(text ?? '').slice(0, 300))
    })
    ipcMain.on('plugin-spec:answer', (_e, reqId: unknown, allow: unknown) => {
      if (typeof reqId !== 'number' || typeof allow !== 'boolean') return
      this.asking.get(reqId)?.(allow)
      this.asking.delete(reqId)
    })
  }

  /** 开软件时：上次卡住的停用、装过信任过的受信任插件起来 */
  async start() {
    await this.afterHang()
    for (const [id, r] of Object.entries(this.state.plugins)) {
      if (!r.trusted || r.disabled) continue
      await this.startTrusted(id).catch((e) => console.error(`[plugins] 受信任插件 ${id} 没起来`, e))
    }
  }
}

/** 主进程里这一份（setupPlugins 建） */
let specs: PluginSpecs | null = null
export const pluginSpecs = () => specs
export function setPluginSpecs(s: PluginSpecs) {
  specs = s
}
