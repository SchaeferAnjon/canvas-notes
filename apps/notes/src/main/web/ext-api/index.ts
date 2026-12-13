/**
 * 给 Chrome 插件补的接口（Electron 45 和 electron-chrome-extensions 4.10 都没有、或只有占位的），主进程这半。
 * 插件那半是预加载 preload/ext-api.ts，跑在插件的后台（service worker）和插件自己的页面里。
 * 一套写法：每个接口一个文件，导出一个带 register(handle) 的类或函数；handle(方法名, ({ extId, caller }, ...参数) => 结果)，
 * 插件里调用都走 'cn-ext-api' 到这里分发；主进程发给插件的事件都走 events.ts（'cn-ext-event'）。都照 Chrome 文档的样子做，不认具体插件。
 *
 * - lifecycle.ts：runtime.onInstalled / onStartup（Electron 不发，照 Chrome 的规矩补发一次）
 * - user-scripts.ts、tab-capture.ts、debugger.ts、tab-groups.ts（网页栏画组名块）、omnibox.ts、newtab.ts（插件新标签页，开关默认关）
 * - permissions.ts：可选权限的 request / remove（存下来、发 onAdded / onRemoved），插件页面和后台起来时同步问给了哪些
 * - commands.ts：插件快捷键（软件用着的键归软件）
 * - action.ts：插件按钮的 enable / disable、自己画的图标、角标字色、页面规则让按钮亮和换图标（库里只占位的几样）
 * - side-panel.ts：chrome.sidePanel；declarative-net-request.ts（规则怎么对上在 dnr-match.ts）；web-request.ts：webRequest 事件；context-menus.ts：contextMenus.update
 * - downloads.ts、history.ts、bookmarks.ts、sessions.ts、top-sites.ts（接右栏的下载、书签和历史），favicon 在预加载里换网址
 * - alarms.ts、idle.ts、privacy.ts、declarative-content.ts
 * chrome.offscreen（后台隐藏页面）Electron 45 自己就有，不用补。
 *
 * 预加载要在 electron-chrome-extensions 的预加载之后注册（Extensions 里 new 完它再 new 这个）：它最后把 chrome 冻住，
 * 还给 downloads、topSites 放了只占位的版本；我们的预加载在它之后跑，把 chrome 换成一个没冻住、内容一样的对象，browser 指向同一个，再放上补的接口。
 */
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { app, ipcMain, type IpcMainInvokeEvent, type Session, type WebContents } from 'electron'
import { join } from 'node:path'
import type { SidePanelState, TabGroupView } from '../../../shared/web-api'
import type { BookmarkTree } from '../bookmarkkeeper/bookmark-tree'
import type { DownloadsHost } from '../downloads'
import type { History } from '../library'
import { ActionApi } from './action'
import { AlarmsApi } from './alarms'
import { CommandsApi } from './commands'
import { appKeyOwner } from '../../commands'
import { onVideoPage } from '../../video'
import { localizedMessageSync, type Manifest } from '../chrome-data'
import { BookmarksApi } from './bookmarks'
import { registerContextMenusUpdate } from './context-menus'
import { Debugger } from './debugger'
import { DeclarativeContentApi } from './declarative-content'
import { setupDeclarativeNetRequest } from './declarative-net-request'
import { DownloadsApi } from './downloads'
import { Events, permissionsOf } from './events'
import { HistoryApi } from './history'
import { IdentityApi } from './identity'
import { IdleApi } from './idle'
import { Lifecycle } from './lifecycle'
import { NativeMessaging } from './native-messaging'
import { Newtab } from './newtab'
import { Omnibox } from './omnibox'
import { type AskPermissions, PermissionsApi } from './permissions'
import { PrivacyApi } from './privacy'
import { libHandler } from './router'
import { SessionsApi } from './sessions'
import { SidePanel } from './side-panel'
import { TabCapture } from './tab-capture'
import { TabGroups } from './tab-groups'
import { TopSitesApi } from './top-sites'
import { UserScripts } from './user-scripts'
import { WebRequestEvents } from './web-request'

export interface ExtApiHooks {
  /** 当前窗口里正在看的网页标签（tabCapture 没给 targetTabId 时用） */
  activeTab(): WebContents | null
  /** 插件开 / 关侧边栏（side-panel.ts） */
  showSidePanel(state: SidePanelState | null): void
  /** 插件快捷键 _execute_action：界面贴着这个插件的按钮开它的弹窗（commands.ts） */
  runAction(extId: string): void
  history(): History
  bookmarkTree(): BookmarkTree
  /** 书签（连空文件夹）变了就叫 fn */
  onBookmarksChanged(fn: () => void): void
  downloads: DownloadsHost
}

/** Extensions 那边给的：插件名、窗口、开标签 */
export interface ExtApiHost {
  /** 插件面板里的名字（导入时从 _locales 取的） */
  nameOf(id: string): string
  /** 插件的新标签页开关变了：告诉界面 */
  newtabChanged(): void
  /** 标签分组变了（插件建的、用户建的）：告诉界面（网页栏画出来） */
  tabGroupsChanged(groups: TabGroupView[]): void
  windowId(): number
  /** 开一个网页标签（sessions.restore 用） */
  openTab(url: string, background: boolean): Promise<WebContents>
  /** 插件不是用户自己点安装的（从 Chrome 导入、第一次启动随软件自动装）：第一次起来发 onInstalled 的 chrome_update，不发 install（lifecycle.ts） */
  notUserInstalled(extId: string): boolean
  /** 插件设置里「允许访问文件网址」开着没有（extension.isAllowedFileSchemeAccess） */
  fileAccess(extId: string): boolean
  /** 插件运行中要可选权限：界面弹框问用户（permissions.ts） */
  askPermissions: AskPermissions
}

/** 调用方：extId 是调的插件，caller 是插件自己的页面（后台 service worker 调的是 null） */
export type Ctx = { extId: string; caller: WebContents | null }
export type Handler = (ctx: Ctx, ...args: unknown[]) => unknown
export type Register = (method: string, fn: Handler) => void
/** 发一个事件给 manifest 里要了这个权限的插件 */
export type Emit = (permission: string, event: string, ...args: unknown[]) => void
/** 只发给一个插件 */
export type EmitTo = (extId: string, event: string, ...args: unknown[]) => void

/** 预加载的文件 */
export const extApiPreload = () => join(__dirname, '../preload/ext-api.js')

export class ExtApis {
  private handlers = new Map<string, Handler>()
  readonly events: Events
  readonly lifecycle: Lifecycle
  readonly userScripts: UserScripts
  readonly newtab: Newtab
  readonly sidePanel: SidePanel
  readonly action: ActionApi
  readonly commands: CommandsApi
  readonly permissions: PermissionsApi
  private dnr: ReturnType<typeof setupDeclarativeNetRequest>
  private alarms: AlarmsApi
  private privacy: PrivacyApi
  private declarativeContent: DeclarativeContentApi
  private native: NativeMessaging
  private identity: IdentityApi

  /** dirs.dir：要存下来的（版本、用户脚本、新标签页开关、定时器、隐私设置、页面规则）；dirs.rulesDir：动态拦截规则 */
  constructor(
    private ses: Session,
    crx: ElectronChromeExtensions,
    dirs: { dir: string; rulesDir: string },
    hooks: ExtApiHooks,
    host: ExtApiHost,
  ) {
    ses.registerPreloadScript({ id: 'cn-ext-api-frame', type: 'frame', filePath: extApiPreload() })
    ses.registerPreloadScript({ id: 'cn-ext-api-sw', type: 'service-worker', filePath: extApiPreload() })
    const handle: Register = (method, fn) => this.handlers.set(method, fn)
    const events = (this.events = new Events(ses))
    events.register(handle)
    const emit: Emit = (permission, event, ...args) => events.emitByPermission(permission, event, ...args)
    /** 只发给一个插件，后台没在跑就叫醒它（定时器到点这类） */
    const wake: EmitTo = (extId, event, ...args) => void events.wake(extId, event, ...args)
    /** 只发给一个插件挂了这个事件的地方 */
    const send: EmitTo = (extId, event, ...args) => void events.emit(extId, event, ...args)
    const extIds = () => ses.extensions.getAllExtensions().map((e) => e.id)
    const loaded = (permission: string) => ses.extensions.getAllExtensions().filter((e) => permissionsOf(e.manifest).includes(permission)).map((e) => e.id)
    const { dir } = dirs

    // 插件后台、自己的页面、标签
    this.lifecycle = new Lifecycle(join(dir, 'lifecycle.json'), (id) => ses.extensions.getExtension(id)?.version ?? null, host.notUserInstalled)
    this.lifecycle.register(handle)
    this.userScripts = new UserScripts(join(dir, 'user-scripts.json'), ses, (id) => ses.extensions.getExtension(id)?.path ?? null)
    this.userScripts.register(handle)
    new TabCapture(ses, hooks.activeTab).register(handle)
    new Debugger(ses, events).register(handle)
    new TabGroups(join(dir, 'tab-groups.json'), events, extIds, host.tabGroupsChanged).register(handle)
    new Omnibox(ses, events, host.nameOf).register(handle)
    this.newtab = new Newtab(join(dir, 'newtab.json'), ses, host.newtabChanged)

    // 侧边栏、网络请求、右键菜单
    this.sidePanel = new SidePanel({ show: hooks.showSidePanel, windowId: host.windowId, nameOf: host.nameOf, extension: (id) => ses.extensions.getExtension(id) ?? undefined, emit: send })
    this.sidePanel.register(handle)
    this.permissions = new PermissionsApi(join(dir, 'permissions.json'), ses, crx, wake, host.askPermissions)
    this.permissions.register(handle)
    // 先于拦截规则登记：被规则拦下的请求，插件的 onBeforeRequest 也看得到（之后是 onErrorOccurred）
    new WebRequestEvents(ses, send, this.permissions).register(handle)
    this.dnr = setupDeclarativeNetRequest(ses, dirs.rulesDir, send)
    this.dnr.register(handle)
    registerContextMenusUpdate(crx, handle)
    this.action = new ActionApi(crx)
    this.action.register(handle)
    const tabsGet = libHandler(crx, 'tabs.get')
    this.commands = new CommandsApi(
      ses,
      appKeyOwner,
      host.nameOf,
      (id, raw) => {
        const ext = ses.extensions.getExtension(id)
        return ext ? localizedMessageSync(ext.path, ext.manifest as Manifest, raw) : raw
      },
      wake,
      (wc) => tabsGet.callback({}, wc.id),
      hooks.runAction,
      (page, wc) => page === 'video' && onVideoPage(wc.id),
    )
    this.commands.register(handle)
    // 点插件按钮：插件把按钮关了的不做事；插件说过「点按钮开侧边栏」的开侧边栏，不开弹窗（包一层库里的 browserAction.activate）
    const activate = libHandler(crx, 'browserAction.activate')
    const original = activate.callback
    activate.callback = (event, details, ...rest) => {
      const d = (details && typeof details === 'object' ? details : {}) as { extensionId?: unknown; tabId?: unknown }
      const tabId = typeof d.tabId === 'number' && d.tabId >= 0 ? d.tabId : undefined
      if (typeof d.extensionId === 'string' && !this.action.enabled(d.extensionId, tabId)) return
      if (typeof d.extensionId === 'string' && this.sidePanel.actionClicked(d.extensionId, tabId)) return
      return original(event, details, ...rest)
    }

    // 浏览器数据：接右栏的下载、书签和历史（同一份）
    new DownloadsApi(hooks.downloads, emit, join(dir, 'downloads.json'), events).register(handle)
    new HistoryApi(hooks.history, emit).register(handle)
    new BookmarksApi(hooks.bookmarkTree, hooks.onBookmarksChanged, emit, ses).register(handle)
    new SessionsApi(ses, host.openTab, emit, join(dir, 'sessions.json')).register(handle)
    new TopSitesApi(hooks.history).register(handle)

    // 后台和系统
    this.alarms = new AlarmsApi(join(dir, 'alarms.json'), (id) => !!ses.extensions.getExtension(id), wake)
    this.alarms.register(handle)
    new IdleApi(() => loaded('idle'), wake).register(handle)
    this.privacy = new PrivacyApi(join(dir, 'privacy.json'), () => loaded('privacy'), wake, ses)
    this.privacy.register(handle)
    this.declarativeContent = new DeclarativeContentApi(join(dir, 'declarative-content.json'), ses, (url) => hooks.bookmarkTree().search({ url }).length > 0, wake, (extId, tabId, st) => this.action.pageState(extId, tabId, st))
    this.declarativeContent.register(handle)
    // 和电脑上的程序通话、Google 登录
    this.native = new NativeMessaging(events)
    this.native.register(handle)
    app.on('will-quit', () => this.native.closeAll())
    this.identity = new IdentityApi(ses, (id) => ses.extensions.getExtension(id)?.manifest as never)
    this.identity.register(handle)
    // 允许访问文件网址（插件面板里的开关，默认关，和 Chrome 一样）；内置浏览器没有无痕模式，无痕里能不能用一律 false
    handle('extension.isAllowedFileSchemeAccess', ({ extId }) => host.fileAccess(extId))
    handle('extension.isAllowedIncognitoAccess', () => false)

    // 插件加载好了：把它存着的定时器排上
    ses.extensions.on('extension-loaded', (_e, ext) => this.alarms.loaded(ext.id))

    // 插件页面（小窗、设置页、侧边栏、隐藏页面）走 ipcMain；插件后台（service worker）走它自己的 ipc
    ipcMain.handle('cn-ext-api', (e, method: unknown, extId: unknown, ...args: unknown[]) => this.dispatch(this.frameCaller(e, extId), method, extId, args))
    // 插件页面的预加载一起来就同步问：给过哪些可选权限（按权限放出来的接口照它放，permissions.ts）；后台不同步问（会卡住它），走 permissions.granted
    const granted = (extId: unknown) => (typeof extId === 'string' && ses.extensions.getExtension(extId) ? this.permissions.granted(extId) : { permissions: [], origins: [] })
    ipcMain.on('cn-ext-granted', (e, extId: unknown) => void (e.returnValue = granted(extId)))
    const seen = new WeakSet<object>()
    ses.serviceWorkers.on('running-status-changed', ({ runningStatus, versionId }) => {
      // 「starting」有时漏掉（后台起得很快时直接是 running）：两种都接，同一个后台只挂一次
      if (runningStatus !== 'starting' && runningStatus !== 'running') return
      const sw = ses.serviceWorkers.getWorkerFromVersionID(versionId)
      if (!sw?.scope?.startsWith('chrome-extension://') || seen.has(sw)) return
      seen.add(sw)
      const owner = new URL(sw.scope).host
      sw.ipc.handle('cn-ext-api', (_e, method: unknown, extId: unknown, ...args: unknown[]) => {
        // 后台的预加载先敲门（preload/ext-api.ts），回了才发真的请求：后台刚起来时这里还没挂上，最先发的请求会落空
        if (method === 'ping') return 'pong'
        if (extId !== owner) throw new Error('插件 id 对不上')
        return this.dispatch(null, method, extId, args)
      })
    })
  }

  /** 插件页面调的：只认这个插件自己的页面（网址的 host 就是插件 id），在我们的网页分区里 */
  private frameCaller(e: IpcMainInvokeEvent, extId: unknown): WebContents {
    const url = e.senderFrame?.url ?? ''
    if (e.sender.session !== this.ses || typeof extId !== 'string' || !url.startsWith(`chrome-extension://${extId}/`)) throw new Error('不认识的调用方')
    return e.sender
  }

  private dispatch(caller: WebContents | null, method: unknown, extId: unknown, args: unknown[]) {
    if (typeof method !== 'string' || typeof extId !== 'string') throw new Error('参数不对')
    const fn = this.handlers.get(method)
    if (!fn) throw new Error(`没有 ${method}`)
    const ext = this.ses.extensions.getExtension(extId)
    if (!ext) throw new Error('插件没有加载')
    // 照 Chrome：manifest 里没要这个权限的插件调不了
    const perm = PERMISSION_OF[method] ?? PERMISSION_OF[method.split('.')[0]!]
    if (perm && !permissionsOf(ext.manifest).includes(perm)) throw new Error(`chrome.${method} 要 "${perm}" 权限`)
    return fn({ extId, caller }, ...args)
  }

  /** 外面再加的接口（画布笔记自己的 chrome.canvasNotes，canvas-notes.ts）：和上面补的接口走同一个口子 */
  register(method: string, fn: Handler) {
    if (this.handlers.has(method)) throw new Error(`${method} 已经有了`)
    this.handlers.set(method, fn)
  }

  /** 插件关掉了：侧边栏关上、开着的本机程序断开 */
  disabled(extId: string) {
    this.sidePanel.forget(extId)
    this.native.forget(extId)
  }

  /** 插件移除了：它挂的监听、用户脚本、记下的版本、侧边栏、拦截规则、定时器、隐私设置、页面规则一起忘掉 */
  forget(extId: string) {
    this.events.forget(extId)
    this.userScripts.forget(extId)
    this.lifecycle.forget(extId)
    this.sidePanel.forget(extId)
    this.dnr.forget(extId)
    this.alarms.forget(extId)
    this.privacy.forget(extId)
    this.declarativeContent.forget(extId)
    this.native.forget(extId)
    this.identity.forget(extId)
    this.permissions.forget(extId)
  }
}

/** 接口名 → 要的权限（这几样主进程这边再查一次；别的接口预加载按权限放不放） */
const PERMISSION_OF: Record<string, string> = {
  downloads: 'downloads',
  history: 'history',
  bookmarks: 'bookmarks',
  sessions: 'sessions',
  topSites: 'topSites',
  alarms: 'alarms',
  idle: 'idle',
  privacy: 'privacy',
  declarativeContent: 'declarativeContent',
  identity: 'identity',
  'runtime.connectNative': 'nativeMessaging',
  'runtime.postNativeMessage': 'nativeMessaging',
  'runtime.disconnectNative': 'nativeMessaging',
  'runtime.sendNativeMessage': 'nativeMessaging',
}
