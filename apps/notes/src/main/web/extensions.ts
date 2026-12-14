/**
 * Chrome 插件：从 Chrome 导入已装的插件（拷一份到 <userData>/web/extensions/<id>/），加载进内置浏览器的登录分区。
 * chrome.action 弹窗、tabs、windows、contextMenus 这些 Electron 没有的接口用 electron-chrome-extensions（MIT）补上。
 */
import { BrowserWindow, session as electronSession, ipcMain, type Session, shell, type WebContents } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { ChromeExtensionCandidate, ExtensionInfo, ExtUsage, ImportExtensionsResult } from '../../shared/web-api'
import { copyExtension, copyExtensionStorage, iconDataUrl, listChromeExtensions, localizedName, type Manifest, readManifest } from './chrome-data'
import { savedRules, weightOfDir } from './ext-weight-files'
import { hasAction, limitedApis, missingApis, verdictOf } from './compat'
import { type ExtApiHooks, ExtApis } from './ext-api'
import { FROM_FOLDER, FROM_STORE } from '../../shared/extension-apis'
import { downloadCrx, unpackCrx } from './chrome-store'
import { ExtUsageMeter } from './ext-usage'
import { storeJobs } from './ext-update'
import { atomicWriteSync } from '@cn/atomic'

interface Record_ {
  id: string
  name: string
  version: string
  enabled: boolean
  from?: string
  /** 插件设置里「允许访问文件网址」（Chrome 默认关） */
  fileAccess?: boolean
  /** 第一次启动随软件从商店自动装的（ext-bundled.ts），用户没点过安装；用户自己再装一遍就没了 */
  bundled?: boolean
  /** 开发者模式「加载已解压的插件」装的：插件就在这个本机文件夹里（不拷，改了代码点「重新载入」就是新的；移除时不动这个文件夹） */
  path?: string
}

export interface TabHooks {
  /** 开一个网页标签，开好后给它的 webContents */
  openTab(url: string, background: boolean): Promise<WebContents>
  selectTab(wc: WebContents): void
  closeTab(wc: WebContents): void
  window(): BrowserWindow | null
}

export class Extensions {
  private records: Record_[]
  /** 加载失败的原因 */
  private errors = new Map<string, string>()
  /** 我们的 id → Electron 加载后给的 id（manifest 里有 key 时两者一样） */
  private loadedIds = new Map<string, string>()
  readonly crx: ElectronChromeExtensions
  /** 我们自己补的接口（userScripts、tabCapture、sidePanel、declarativeNetRequest、downloads、alarms……），见 ext-api/ */
  readonly apis: ExtApis
  /** 插件面板那一列的 CPU、内存（ext-usage.ts） */
  private meter: ExtUsageMeter
  /** 问着用户的可选权限请求：reqId → 答了以后叫它 */
  private asking = new Map<number, (allow: boolean) => void>()
  private askSeq = 0

  constructor(
    private root: string,
    private ses: Session,
    hooks: TabHooks,
    apiHooks: ExtApiHooks,
  ) {
    mkdirSync(root, { recursive: true })
    this.meter = new ExtUsageMeter(ses)
    try {
      this.records = JSON.parse(readFileSync(this.listFile, 'utf8')) as Record_[]
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      this.records = []
    }
    this.crx = new ElectronChromeExtensions({
      session: ses,
      createTab: async (details) => {
        const win = hooks.window()
        if (!win) throw new Error('没有窗口')
        const wc = await hooks.openTab(details.url ?? 'about:blank', details.active === false)
        return [wc, win]
      },
      selectTab: (wc) => hooks.selectTab(wc),
      removeTab: (wc) => hooks.closeTab(wc),
      createWindow: async (details) => {
        const win = hooks.window()
        if (!win) throw new Error('没有窗口')
        const urls = typeof details.url === 'string' ? [details.url] : (details.url ?? [])
        for (const u of urls) await hooks.openTab(u, false)
        return win
      },
    } as ConstructorParameters<typeof ElectronChromeExtensions>[0])
    // 要在 electron-chrome-extensions 之后：它的预加载先跑完，我们的再换掉冻住的 chrome
    this.apis = new ExtApis(ses, this.crx, { dir: join(root, '..', 'ext-api'), rulesDir: this.rulesDir }, apiHooks, {
      nameOf: (id) => this.records.find((r) => (this.loadedIds.get(r.id) ?? r.id) === id)?.name ?? '',
      newtabChanged: () => hooks.window()?.webContents.send('web:ext-newtab-changed'),
      tabGroupsChanged: (groups) => hooks.window()?.webContents.send('web:tab-groups', groups),
      windowId: () => hooks.window()?.id ?? -1,
      openTab: hooks.openTab,
      fileAccess: (runtimeId) => !!this.records.find((r) => (this.loadedIds.get(r.id) ?? r.id) === runtimeId)?.fileAccess,
      notUserInstalled: (runtimeId) => {
        const r = this.records.find((x) => (this.loadedIds.get(x.id) ?? x.id) === runtimeId)
        return !!r && ((!!r.from && r.from !== FROM_STORE && r.from !== FROM_FOLDER) || r.bundled === true)
      },
      // 插件运行中要可选权限：主窗口弹框问（renderer/web/ExtPermissionDialog.tsx），没有窗口就当拒绝
      askPermissions: (runtimeId, lines) => {
        const win = hooks.window()
        if (!win || win.isDestroyed()) return Promise.resolve(false)
        const reqId = ++this.askSeq
        const name = this.records.find((r) => (this.loadedIds.get(r.id) ?? r.id) === runtimeId)?.name ?? runtimeId
        return new Promise<boolean>((done) => {
          this.asking.set(reqId, done)
          win.webContents.send('web:ext-permission-ask', { reqId, name, lines })
        })
      },
    })
    ipcMain.on('web:ext-permission-answer', (_e, reqId: unknown, allow: unknown) => {
      if (typeof reqId !== 'number' || typeof allow !== 'boolean') return
      this.asking.get(reqId)?.(allow)
      this.asking.delete(reqId)
    })
    // 工具栏上插件图标走 crx:// 协议，在界面所在的默认分区里处理
    ElectronChromeExtensions.handleCRXProtocol(electronSession.defaultSession)
    this.crx.on('browser-action-popup-created', (popup: PopupView) => void fitPopup(popup))
  }

  /** ext-api/declarative-net-request.ts 存插件自己改的拦截规则的地方（同构造函数里给 ExtApis 的 rulesDir） */
  private get rulesDir() {
    return join(this.root, '..', 'extension-rules')
  }

  private get listFile() {
    return join(this.root, '..', 'extensions.json')
  }

  private save() {
    atomicWriteSync(this.listFile, JSON.stringify(this.records, null, 2))
  }

  private dirOf(id: string) {
    if (!/^[a-p]{32}$/.test(id) && !/^[\w-]{1,64}$/.test(id)) throw new Error('插件 id 不对')
    return this.records.find((r) => r.id === id)?.path ?? join(this.root, id)
  }

  /** 启动时把开着的插件都加载一遍（Electron 不记得上次加载过什么） */
  async loadAll(): Promise<void> {
    // 商店来的插件（ext-update.ts、ext-bundled.ts）：上次下好、没换上的新版先换上；全加载完再开始自动更新、第一次启动自动装
    const store = await storeJobs(
      { ses: this.ses, root: this.root, records: () => this.records, save: () => this.save(), unload: (id) => this.unload(id), load: (id) => this.load(id), runtimeId: (id) => this.loadedIds.get(id) },
      this,
    )
    for (const r of this.records) if (r.enabled) await this.load(r.id)
    store.start()
  }

  private async load(id: string) {
    this.errors.delete(id)
    try {
      const ext = await this.ses.extensions.loadExtension(this.dirOf(id), { allowFileAccess: this.records.find((r) => r.id === id)?.fileAccess === true })
      this.loadedIds.set(id, ext.id)
    } catch (e) {
      this.errors.set(id, String((e as Error).message ?? e))
    }
  }

  /** 加载着的插件里有带开发者工具页（devtools_page）的：网页右键才有「检查」 */
  hasDevtoolsPage(): boolean {
    return this.ses.extensions.getAllExtensions().some((e) => typeof (e.manifest as { devtools_page?: unknown }).devtools_page === 'string')
  }

  /** 这个插件（Electron 加载后的 id）现在加载着 */
  isLoaded(runtimeId: string): boolean {
    return !!this.ses.extensions.getExtension(runtimeId)
  }

  private unload(id: string) {
    const loaded = this.loadedIds.get(id)
    if (loaded) this.apis.disabled(loaded)
    if (loaded && this.ses.extensions.getExtension(loaded)) this.ses.extensions.removeExtension(loaded)
    this.loadedIds.delete(id)
  }

  async list(): Promise<ExtensionInfo[]> {
    const out: ExtensionInfo[] = []
    for (const r of this.records) {
      let missing: string[] = []
      let limited: string[] = []
      let action = false
      let options: string | undefined
      let wantsFiles = false
      let icon: string | undefined
      let weight: Pick<ExtensionInfo, 'weight' | 'weightWhy'> = { weight: 'low', weightWhy: [] }
      try {
        const dir = this.dirOf(r.id)
        const m = await readManifest(dir)
        missing = missingApis(m)
        limited = limitedApis(m)
        action = hasAction(m)
        options = optionsPage(m)
        wantsFiles = wantsFileUrls(m)
        icon = await iconDataUrl(dir, m)
        const w = await weightOfDir(dir, m, await savedRules(this.rulesDir, this.loadedIds.get(r.id) ?? r.id))
        weight = { weight: w.weight, weightWhy: w.why }
      } catch {
        this.errors.set(r.id, '插件文件夹不见了，移除后重新导入')
      }
      const error = this.errors.get(r.id)
      const runtimeId = this.loadedIds.get(r.id)
      out.push({
        id: r.id,
        ...(runtimeId ? { runtimeId } : {}),
        name: r.name,
        version: r.version,
        enabled: r.enabled,
        missing,
        ...(limited.length ? { limited } : {}),
        verdict: error ? 'unlikely' : verdictOf(missing, limited),
        hasAction: action,
        ...(options ? { options } : {}),
        ...(wantsFiles ? { fileAccess: r.fileAccess === true } : {}),
        ...(runtimeId && this.apis.newtab.pageOf(runtimeId) ? { newtab: this.apis.newtab.isOn(runtimeId) } : {}),
        ...(runtimeId && r.enabled ? keysOf(this.apis.commands.list(runtimeId)) : {}),
        ...(runtimeId && this.apis.permissions.answers(runtimeId).length ? { optional: this.apis.permissions.answers(runtimeId) } : {}),
        ...(error ? { error } : {}),
        ...(r.from ? { from: r.from } : {}),
        ...(icon ? { icon } : {}),
        ...weight,
      })
    }
    return out
  }

  /** 开着的插件现在各占多少 CPU、内存（id 是插件面板里那个 id） */
  async usage(): Promise<ExtUsage[]> {
    const on = this.records.filter((r) => r.enabled && this.loadedIds.has(r.id)).map((r) => ({ id: r.id, runtimeId: this.loadedIds.get(r.id)! }))
    const byRuntime = new Map(on.map((x) => [x.runtimeId, x.id]))
    const injects = (runtimeId: string) => {
      const cs = this.ses.extensions.getExtension(runtimeId)?.manifest.content_scripts as { js?: unknown[] }[] | undefined
      return !!cs?.some((c) => Array.isArray(c.js) && c.js.length > 0)
    }
    const list = await this.meter.measure([...byRuntime.keys()], injects)
    return list.map((u) => ({ ...u, id: byRuntime.get(u.id)! }))
  }

  /** 「从 Chrome 导入」的清单：Chrome 这个用户装的每个插件能不能用、估的资源占用、导入过没有（导入过的现在开没开） */
  async candidates(profileId: string): Promise<ChromeExtensionCandidate[]> {
    const found = await listChromeExtensions(profileId)
    return Promise.all(
      found.map(async (ext) => {
        const w = await weightOfDir(ext.dir, ext.manifest)
        const limited = limitedApis(ext.manifest)
        const icon = await iconDataUrl(ext.dir, ext.manifest)
        const had = this.records.find((r) => r.id === ext.id)
        return {
          id: ext.id,
          name: ext.name,
          version: ext.version,
          ...(icon ? { icon } : {}),
          missing: missingApis(ext.manifest),
          ...(limited.length ? { limited } : {}),
          weight: w.weight,
          weightWhy: w.why,
          disabledInChrome: ext.disabledInChrome,
          ...(had ? { imported: { enabled: had.enabled } } : {}),
        }
      }),
    )
  }

  /**
   * 从 Chrome 某个用户导入勾了的（ids）：拷过来、记下、开着、加载；已经导过的换成新版本（task-hvl0d：用户「一导入之后就变得非常卡」，改成先勾选）。
   * 已经导过、这次没勾的关掉（不移除，插件面板里还在）；没导过、没勾的不导
   */
  async importFrom(profileId: string, profileName: string, ids: string[]): Promise<ImportExtensionsResult> {
    const found = await listChromeExtensions(profileId)
    const want = new Set(ids)
    const result: ImportExtensionsResult = { imported: [], skipped: [] }
    for (const ext of found) {
      const had = this.records.find((r) => r.id === ext.id)
      if (!want.has(ext.id)) {
        if (had?.enabled) {
          had.enabled = false
          this.unload(ext.id)
        }
        continue
      }
      try {
        this.unload(ext.id)
        await copyExtension(ext.dir, this.dirOf(ext.id))
        // 插件在 Chrome 里存的设置一起搬过来（第一次导入时；Electron 按插件 id 找，id 要和 Chrome 一样，manifest 里带 key 的都一样）
        if (this.ses.storagePath) await copyExtensionStorage(profileId, ext.id, this.ses.storagePath)
        // 拷过来的文件夹里没有 Chrome 的签名校验需要的东西也能加载；Chrome 写的 _metadata 留着无妨
        const name = (await localizedName(this.dirOf(ext.id), ext.manifest)) || ext.name
        const rec: Record_ = { ...had, id: ext.id, name, version: ext.version, enabled: true, from: profileName }
        const i = this.records.findIndex((r) => r.id === ext.id)
        if (i === -1) this.records.push(rec)
        else this.records[i] = rec
        await this.load(ext.id)
      } catch (e) {
        result.skipped.push({ id: ext.id, name: ext.name, reason: String((e as Error).message ?? e) })
      }
    }
    this.save()
    const all = await this.list()
    result.imported = all.filter((x) => want.has(x.id) && found.some((f) => f.id === x.id) && !result.skipped.some((k) => k.id === x.id))
    return result
  }

  /** 从 Chrome 应用商店装（chrome-store.ts）：和从 Chrome 导入的走同一条加载路，已经装过的换成新版本 */
  /** bundled：第一次启动随软件自动装的（ext-bundled.ts），插件第一次起来不当成用户手动安装 */
  async installFromStore(id: string, opts: { bundled?: boolean } = {}): Promise<ExtensionInfo> {
    const buf = await downloadCrx(this.ses, id)
    this.unload(id)
    const manifest = unpackCrx(buf, id, this.dirOf(id))
    const name = (await localizedName(this.dirOf(id), manifest as Manifest)) || id
    const rec: Record_ = { id, name, version: String(manifest.version ?? ''), enabled: true, from: FROM_STORE, ...(opts.bundled ? { bundled: true } : {}) }
    const i = this.records.findIndex((r) => r.id === id)
    if (i === -1) this.records.push(rec)
    else this.records[i] = { ...rec, enabled: this.records[i]!.enabled }
    this.save()
    if (this.records.find((r) => r.id === id)!.enabled) await this.load(id)
    return (await this.list()).find((x) => x.id === id)!
  }

  async setEnabled(id: string, enabled: boolean): Promise<ExtensionInfo[]> {
    const r = this.records.find((x) => x.id === id)
    if (!r) throw new Error('没有这个插件')
    r.enabled = enabled
    this.save()
    if (enabled) await this.load(id)
    else {
      this.unload(id)
      this.errors.delete(id)
    }
    return this.list()
  }

  /** 插件面板里收回一项可选权限（permissions.ts 的 revoke） */
  async revokePermission(id: string, item: string): Promise<ExtensionInfo[]> {
    const runtimeId = this.loadedIds.get(id)
    if (!runtimeId) throw new Error('插件没加载')
    this.apis.permissions.revoke(runtimeId, item)
    return this.list()
  }

  /** 插件设置里「允许访问文件网址」：记下，插件开着就重新载入（Electron 只在加载时认这一项） */
  async setFileAccess(id: string, on: boolean): Promise<ExtensionInfo[]> {
    const r = this.records.find((x) => x.id === id)
    if (!r) throw new Error('没有这个插件')
    r.fileAccess = on
    this.save()
    if (r.enabled) {
      this.unload(id)
      await this.load(id)
    }
    return this.list()
  }

  /**
   * 开发者模式「加载已解压的插件」（照 Chrome）：就地加载这个文件夹，不拷；插件 id 由 Electron 按文件夹路径算（和 Chrome 一样，同一个文件夹每次是同一个 id）。
   * 已经装过同一个文件夹的：重新载入。回装好的那一行
   */
  async loadUnpacked(dir: string): Promise<ExtensionInfo> {
    const before = this.records.find((r) => r.path === dir)
    if (before) this.unload(before.id)
    const ext = await this.ses.extensions.loadExtension(dir)
    const id = ext.id
    const name = (await localizedName(dir, ext.manifest as Manifest)) || ext.name
    const rec: Record_ = { id, name, version: ext.version, enabled: true, from: FROM_FOLDER, path: dir }
    this.records = [...this.records.filter((r) => r.id !== id), rec]
    this.loadedIds.set(id, id)
    this.errors.delete(id)
    this.save()
    return (await this.list()).find((x) => x.id === id)!
  }

  /** 插件卡片上的「重新载入」：开发者改了代码，再加载一遍（开着的才加载） */
  async reload(id: string): Promise<ExtensionInfo[]> {
    const r = this.records.find((x) => x.id === id)
    if (!r) throw new Error('没有这个插件')
    this.unload(id)
    if (r.enabled) await this.load(id)
    return this.list()
  }

  /** 插件现在的文件夹（本机加载的是原来那个，别的是拷过来的那一份） */
  folderOf(id: string): string | null {
    return this.records.some((r) => r.id === id) ? this.dirOf(id) : null
  }

  /** 移除：不再加载、从列表里拿掉，拷过来的那一份插件文件夹移到废纸篓（照软件别处的做法不直接删；测试用 CN_TRASH_DIR 换成临时文件夹）；本机加载的文件夹不动 */
  async remove(id: string): Promise<ExtensionInfo[]> {
    const dir = this.dirOf(id)
    const own = !this.records.find((r) => r.id === id)?.path
    this.apis.forget(this.loadedIds.get(id) ?? id)
    this.unload(id)
    this.records = this.records.filter((x) => x.id !== id)
    this.errors.delete(id)
    this.save()
    // 插件文件夹已经不在了（插件面板里写着「插件文件夹不见了」的那种）：列表里拿掉就够了
    if (own && existsSync(dir)) {
      const testTrash = process.env.CN_TRASH_DIR
      if (testTrash) await rename(dir, join(testTrash, `${Date.now()}-${id}`))
      else await shell.trashItem(dir)
    }
    return this.list()
  }

  /** 网页 webContents 当成插件眼里的一个标签 */
  addTab(wc: WebContents, win: BrowserWindow) {
    this.crx.addTab(wc, win)
  }

  selectTab(wc: WebContents) {
    this.crx.selectTab(wc)
  }
}

/** 插件的设置页（manifest 的 options_ui.page 或 options_page），相对插件文件夹 */
function optionsPage(m: Manifest): string | undefined {
  const ui = m.options_ui as { page?: unknown } | undefined
  const p = typeof ui?.page === 'string' ? ui.page : typeof m.options_page === 'string' ? m.options_page : undefined
  return p?.replace(/^\//, '')
}

/** 插件快捷键里有建议键的那几条（插件面板列出来，没生效的写撞了谁） */
function keysOf(list: { name: string; description: string; key: string; takenBy?: string; takenOn?: 'video' }[]) {
  const keys = list.filter((c) => c.key)
  return keys.length ? { keys } : {}
}

/** electron-chrome-extensions 的弹窗（只用到这几样） */
interface PopupView {
  browserWindow?: BrowserWindow
  whenReady(): Promise<void>
  isDestroyed(): boolean
  setSize(size: { width?: number; height?: number }): void
  updatePosition(): void
}

/**
 * 弹窗载入后按内容定大小。库在 Electron 45 上先把弹窗缩到 25×25 再等「内容尺寸变了」的通知，
 * 内容没变就等不到，弹窗一直是个小方块；这里载完量内容，再贴着按钮摆好。
 * 很多插件的弹窗是载完以后脚本才画出来的（React 这类，Global Speed 就是）：前 2 秒每 100 毫秒量一次，变了就跟着改。
 */
async function fitPopup(popup: PopupView) {
  await popup.whenReady()
  const wc = popup.browserWindow?.webContents
  let last = ''
  for (let i = 0; i < 20; i++) {
    if (!wc || wc.isDestroyed() || popup.isDestroyed()) return
    const size = (await wc
      .executeJavaScript('({ width: Math.ceil(document.documentElement.scrollWidth), height: Math.ceil(document.documentElement.scrollHeight) })')
      .catch(() => null)) as { width: number; height: number } | null
    if (!size || popup.isDestroyed()) return
    const key = `${size.width}x${size.height}`
    if (key !== last && size.width > 0 && size.height > 0) {
      last = key
      popup.setSize(size)
      popup.updatePosition()
    }
    await new Promise((r) => setTimeout(r, 100))
  }
}

/** 插件要不要碰 file:// 网页（权限、内容脚本里有 file:// 或 <all_urls>）：要的才在插件面板里给「允许访问文件网址」开关 */
export function wantsFileUrls(m: Manifest): boolean {
  const pats = [
    ...((m.permissions as unknown[]) ?? []),
    ...((m.host_permissions as unknown[]) ?? []),
    ...((m.optional_host_permissions as unknown[]) ?? []),
    ...(((m.content_scripts as { matches?: unknown[] }[]) ?? []).flatMap((c) => c.matches ?? [])),
  ]
  return pats.some((p) => typeof p === 'string' && (p === '<all_urls>' || p.startsWith('file:')))
}
