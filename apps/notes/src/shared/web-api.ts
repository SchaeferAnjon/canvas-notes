/** 内置浏览器（多标签、书签、历史、Chrome 插件、图片附件）的接口，preload 按这个暴露成 window.cnWeb */
import type { NewTabInfo, TabMirror } from './bookmarkkeeper'
import type { ExtTheme } from './ext-theme'
import type { ExtWeight } from './ext-weight'

/** 重开软件时恢复的网页标签用的自动播放规矩：用户在网页里动过才许出声播（task-0t4jq，main/web/media-hold.ts） */
export const HOLD_POLICY = 'document-user-activation-required'

/** 网页上的一下捏合（scale 是这一下的倍数，start 是这次捏合的第一下）、两指轻点两下（智能缩放）；x、y 是指针在 <webview> 里的位置 */
/**
 * 适合宽度（task-2avo0，main/web/zoom.ts）：over 网页比它那一格宽、出横向滚动条；on 点开了；shrunk 开着而且真缩了；
 * factor 网页现在是 100% 的几成（开着时是缩到的那个，关着时是网站记的）
 */
export interface FitState {
  id: number
  over: boolean
  on: boolean
  shrunk: boolean
  factor: number
}

export type PinchEvent = { kind: 'pinch'; scale: number; x: number; y: number; start: boolean } | { kind: 'smart'; x: number; y: number }

export type TabCommand =
  | { type: 'select' | 'close'; webContentsId: number }
  | { type: 'select' | 'close'; tabId: string }
  | { type: 'navigate'; tabId: string; url: string }
  | { type: 'show' }

export interface Bookmark {
  id: string
  title: string
  url: string
  /** 文件夹路径，用「 / 」分隔：「书签栏」「书签栏 / 工作」「其他书签」 */
  folder: string
  addedMs: number
  /** 书签管家加的标签（没有就是没加过） */
  tags?: string[]
  /** 书签管家加的一句备注 */
  note?: string
  /** 在文件夹里的先后（小的在前，BookmarkKeeper 整理书签挪动时排的）；没有就按加进来的先后 */
  order?: number
}

export interface HistoryEntry {
  url: string
  title: string
  visits: number
  /** 上次访问（毫秒） */
  lastVisit: number
}

export interface ChromeProfileInfo {
  id: string
  name: string
  account?: string
}

export interface ExtensionInfo {
  id: string
  /** 加载后 Electron 给的 id（manifest 里有 key 时和 id 一样）；工具栏按钮用它 */
  runtimeId?: string
  name: string
  version: string
  enabled: boolean
  /** 加载失败时的原因 */
  error?: string
  /** 内置浏览器没有、插件却要用的接口（可能有功能用不了） */
  missing: string[]
  /** 补了但和 Chrome 不全一样的接口（shared/extension-apis.ts 的 API_LIMITS） */
  limited?: string[]
  /** 一句话：能不能用 */
  verdict: 'ok' | 'partial' | 'unlikely'
  /** 有工具栏按钮 */
  hasAction: boolean
  /** 插件自己的设置页（相对插件文件夹，比如 options.html） */
  options?: string
  /** 插件带新标签页（chrome_url_overrides.newtab）时才有：现在是不是用它当新标签页 */
  newtab?: boolean
  /** 插件要碰 file:// 网页时才有：「允许访问文件网址」开着没有 */
  fileAccess?: boolean
  /** 来自哪个 Chrome 用户 */
  from?: string
  /** 插件快捷键（manifest 的 commands，有建议键的那几条）：key 是软件快捷键的写法（⌥W）；takenBy 有值是被谁占着，takenOn 有值是只在这类网页上被占着（别的网页上生效） */
  keys?: { name: string; description: string; key: string; takenBy?: string; takenOn?: 'video' }[]
  /** 插件运行中要过的可选权限、用户怎么答的（permissions.ts）：item 是权限名或网址，text 是说法，granted false 是拒绝了 */
  optional?: { item: string; text: string; granted: boolean }[]
  /** 插件自己的图标（data: 网址，32 左右那一张）；关着的插件没有工具栏按钮，插件面板用它 */
  icon?: string
  /** 估的资源占用（shared/ext-weight.ts 的 weightOf）和理由 */
  weight: ExtWeight
  weightWhy: string[]
}

/** 「从 Chrome 导入」清单里的一行：Chrome 某个用户装的一个插件 */
export interface ChromeExtensionCandidate {
  id: string
  name: string
  version: string
  /** 插件图标（data: 网址） */
  icon?: string
  /** 同插件面板（verdictOfRow 照这两样写「能用 / 部分能用：… / 不能用：…」） */
  missing: string[]
  limited?: string[]
  weight: ExtWeight
  weightWhy: string[]
  /** Chrome 里是关着的 */
  disabledInChrome: boolean
  /** 已经导入过：现在开没开 */
  imported?: { enabled: boolean }
}

/** 插件运行中要可选权限，问用户（照 Chrome 的「请求获得以下权限」框） */
export interface ExtPermissionAsk {
  reqId: number
  /** 插件面板里的名字 */
  name: string
  /** 每一项权限的说法（shared/extension-apis.ts 的 permissionWarning） */
  lines: string[]
}

/**
 * 一个 Chrome 插件现在占的 CPU、内存（插件面板那一列，main/web/ext-usage.ts；和乙线约定的 ext:usage 接口，task-hvl0d）。
 * id 同 ExtensionInfo.id；cpu 是最近 2 秒平均、占一个核的百分比（同 Chrome 任务管理器）；memKB 是它的后台和插件页面所在进程的内存；
 * heavy：占得多（CPU ≥ 5% 或内存 ≥ 200 MB）。
 */
/** 占得多：CPU 一直超过一个核的 5%，或内存超过 200 MB（导入 20 个插件实测：多数后台 80 到 130 MB、闲着 0%；AdBlock 386 MB，Zotero 一直连本机 Zotero 时 7%） */
export const EXT_HEAVY = { cpu: 5, memKB: 200 * 1024 } as const

export interface ExtUsage {
  id: string
  cpu: number
  memKB: number
  heavy: boolean
  /** 后台、插件页面有在运行的（没有的话 cpu、memKB 都是 0：service worker 闲 30 秒就停） */
  running: boolean
  /** 有注入网页的内容脚本：那部分跑在网页的进程里，和网页共用，不算在 cpu、memKB 里 */
  injects: boolean
  /** 和别的插件共用一个进程（平分算的） */
  shared?: boolean
}

/** 工具栏上一个插件按钮现在的样子（electron-chrome-extensions 的 browserAction 状态） */
export interface ActionState {
  id: string
  title: string
  /** 角标的字、底色、字色 */
  text?: string
  color?: string
  textColor?: string
  /** 插件把按钮关了（action.disable，或页面规则没让它在这一页亮）：画灰、点了不做事 */
  disabled?: boolean
  /** 有弹窗 */
  popup?: string
  /** crx:// 图标地址 */
  icon: string
}

/** 插件开着的侧边栏（chrome.sidePanel）：右栏网页右边一栏 */
export interface SidePanelState {
  /** 加载后的插件 id */
  extensionId: string
  name: string
  /** chrome-extension://<id>/<页面> */
  url: string
  /** crx:// 图标地址 */
  icon: string
}

export interface ImportExtensionsResult {
  imported: ExtensionInfo[]
  skipped: { id: string; name: string; reason: string }[]
}

/** 拖进来 / 粘贴进来的一张图 */
export type ImageSource =
  | { kind: 'url'; url: string }
  | { kind: 'bytes'; bytes: Uint8Array; type: string; name?: string }

export interface SavedImage {
  /** 库内相对路径：附件/xxx.png */
  path: string
}

export interface CnWebApi {
  // 书签
  bookmarks(): Promise<Bookmark[]>
  addBookmark(b: { title: string; url: string; folder?: string }): Promise<Bookmark[]>
  removeBookmark(id: string): Promise<Bookmark[]>
  /** 书签变了（书签管家、导入、☆ 都算） */
  onBookmarksChanged(cb: () => void): () => void
  /** 从 Chrome 某个用户导入书签（同网址不重复），返回导入了几个 */
  importBookmarks(profileId: string): Promise<{ added: number; total: number }>
  // 历史
  history(query: string, limit?: number): Promise<HistoryEntry[]>
  importHistory(profileId: string): Promise<{ added: number }>
  /** 左栏「最近」里的网页（右栏看过的，最近的在前） */
  recent(): Promise<HistoryEntry[]>
  /** 从「最近」里去掉这个网址 */
  removeRecent(url: string): Promise<void>
  onRecentChanged(cb: () => void): () => void
  // Chrome 用户
  chromeProfiles(): Promise<ChromeProfileInfo[]>
  // 插件
  extensions(): Promise<ExtensionInfo[]>
  /** 开着的插件现在各占多少 CPU、内存（插件面板开着时每 2 秒问一次；不问不量） */
  extUsage(): Promise<ExtUsage[]>
  /** Chrome 某个用户装的插件（「从 Chrome 导入」的清单） */
  chromeExtensions(profileId: string): Promise<ChromeExtensionCandidate[]>
  /**
   * 从 Chrome 某个用户导入勾了的插件（ids）：拷一份到软件设置目录、开着、加载；已经导入过的换成新版本。
   * 已经导入过、这次没勾的关掉（不移除）；没导入过、没勾的不动
   */
  importExtensions(profileId: string, ids: string[]): Promise<ImportExtensionsResult>
  setExtensionEnabled(id: string, enabled: boolean): Promise<ExtensionInfo[]>
  removeExtension(id: string): Promise<ExtensionInfo[]>
  /** 这个网址是 Chrome 应用商店某个插件的详情页：回插件 id，不是回 null */
  storeItem(url: string): Promise<string | null>
  /** 从 Chrome 应用商店装一个插件（下载 .crx、验签名、解开、加载） */
  installFromStore(id: string): Promise<ExtensionInfo>
  /** 第一次启动自动装的插件装上了（main/web/ext-bundled.ts）：来了就用 takeExtAutoInstalled 取名字 */
  onExtAutoInstalled(cb: () => void): () => void
  /** 取走自动装上、还没提示过的插件名字 */
  takeExtAutoInstalled(): Promise<string[]>
  /** 等确认的插件更新：新版本要的权限比现在多（main/web/ext-update.ts），插件面板那一行问用户 */
  extUpdateApprovals(): Promise<ExtUpdateApproval[]>
  /** 等确认的更新多了一个（面板开着时跟着变） */
  onExtUpdateApprovals(cb: () => void): () => void
  /** 接受：换上新版本（插件正在用时等不用了再换）；回 'done' | 'waiting' */
  acceptExtUpdate(id: string): Promise<'done' | 'waiting' | 'approval'>
  /** 取消：留旧版本，这一版不再问 */
  declineExtUpdate(id: string): Promise<void>
  /** 用这个插件的新标签页（on false：换回书签主页）；回现在新网页标签该开的插件页 */
  setExtensionNewtab(id: string, on: boolean): Promise<string | null>
  /** 插件设置里「允许访问文件网址」 */
  setExtensionFileAccess(id: string, on: boolean): Promise<ExtensionInfo[]>
  /** 插件面板里收回一项可选权限（允许过的移除，拒绝过的撤销：下次插件再要时再问） */
  revokeExtensionPermission(id: string, item: string): Promise<ExtensionInfo[]>
  /** 插件运行中要可选权限：界面弹框问，答了回 answerExtPermission */
  onExtPermissionAsk(cb: (ask: ExtPermissionAsk) => void): () => void
  answerExtPermission(reqId: number, allow: boolean): void
  /** 新网页标签该开的插件页（没开用书签主页时是 null） */
  extNewtab(): Promise<string | null>
  onExtNewtabChanged(cb: () => void): () => void
  /** 标签分组变了（插件建的 chrome.tabGroups 和用户自己建的是同一份，main/web/ext-api/tab-groups.ts） */
  onTabGroups(cb: (groups: TabGroupView[]) => void): () => void
  /** 现在的分组（界面第一次画时要） */
  tabGroups(): Promise<TabGroupView[]>
  /** 网页栏上用户做的：建组、添加到组、改组名和颜色、收起展开、取消分组；建组和添加回组的 id */
  tabGroup(op: TabGroupOp): Promise<number | null>
  /** 地址栏关键词（插件的 omnibox） */
  omniboxKeywords(): Promise<{ extId: string; keyword: string; name: string }[]>
  omnibox(action: 'start' | 'input' | 'enter' | 'cancel', extId: string, text?: string): Promise<{ default: string; suggestions: { content: string; description: string }[] } | undefined>
  actions(): Promise<{ activeTabId?: number; actions: ActionState[] }>
  /** 点工具栏上的插件按钮：rect 是按钮在窗口里的位置，弹窗贴着它开 */
  activateAction(id: string, rect: { x: number; y: number; width: number; height: number }, tabId: number): Promise<void>
  onActionsChanged(cb: () => void): () => void
  /** 插件快捷键 _execute_action：开这个插件（runtime id）的弹窗，和点它的按钮一样 */
  onRunAction(cb: (extId: string) => void): () => void
  /** 插件开 / 关侧边栏（null 是关掉） */
  onSidePanel(cb: (state: SidePanelState | null) => void): () => void
  /** 侧边栏那个网页挂好了 / 用户点了关闭 */
  sidePanelShown(extensionId: string, webContentsId: number): void
  closeSidePanel(extensionId: string): void
  // 标签
  /** 告诉主进程哪个网页是当前的（插件的「当前标签」、整页剪藏用） */
  setActiveTab(webContentsId: number | null): Promise<void>
  /** 网页里点了新窗口链接、插件开了新标签：交给界面开一个网页标签。reqId 有值时开好后调 tabCreated */
  onOpenTab(cb: (req: { url: string; reqId?: number; background?: boolean }) => void): () => void
  /** 一个网页自己拿到了焦点（点进正文）：它的 webContents id，界面拿来换当前栏 */
  onFocused(cb: (id: number) => void): () => void
  /** 网页里的音视频放了、停了（webContents id） */
  onAudio(cb: (a: { id: number; playing: boolean }) => void): () => void
  /** 静音 / 取消静音一个网页（webContents id） */
  setMuted(id: number, muted: boolean): void
  // 缩放（task-yyllz，main/web/zoom.ts）
  /** 这个网页（webContents id）所在网站记的缩放比例（1 是 100%） */
  zoom(id: number): Promise<number>
  /** 地址框放大镜小框里的 − / + / 重置：改这个网页所在网站的比例 */
  zoomSet(id: number, op: 'in' | 'out' | 'reset'): Promise<void>
  /** 哪个网页的网站比例变了；by：key 是按 ⌘+ / ⌘- / ⌘0 改的（小框照 Chrome 弹一下），ui 是小框里点的，nav 是换页、同一网站别的标签改了 */
  onZoom(cb: (z: { id: number; factor: number; by: 'key' | 'ui' | 'nav' }) => void): () => void
  /** 这几个网页（webContents id）现在在右栏（side）还是占满、中间开成一页、浮窗（wide）：网页缩放两处各记一份（task-2avo0） */
  zoomPlace(ids: number[], place: 'side' | 'wide'): void
  /** 适合宽度（task-2avo0）：要这个网页现在的状态（从 onFit 回来） */
  fit(id: number): Promise<void>
  /** 地址框里「适合宽度」点了：开（整页缩到刚好放下）/ 关（回到网站的比例） */
  fitSet(id: number, on: boolean): Promise<void>
  onFit(cb: (s: FitState) => void): () => void
  /** 在 <webview> 上接住的捏合 / 两指轻点两下（软件界面那一格里的位置，CSS 像素） */
  pinch(id: number, ev: PinchEvent): void
  /** 系统设置里智能缩放（两指轻点两下）开着没有（main/web/zoom.ts 的 smartZoomOn） */
  smartZoomOn(): Promise<boolean>
  /** 菜单的放大 / 缩小 / 实际大小，焦点不在网页里：交给界面按鼠标所在的那一栏缩（renderer/pane-zoom.ts） */
  onPaneZoom(cb: (dir: 1 | -1 | 0) => void): () => void
  tabCreated(reqId: number, webContentsId: number): void
  /**
   * 插件要切换 / 关掉 / 换网址某个标签：Chrome 插件按 webContentsId 说，BookmarkKeeper 新标签页按网页标签 id（tabId，宽标签是 wide:<id>）说；
   * show 是把右栏的网页亮出来
   */
  onTabCommand(cb: (cmd: TabCommand) => void): () => void
  /** 现在开着的网页标签告诉主进程（BookmarkKeeper 的 chrome.tabs 用） */
  setTabs(list: TabMirror[]): void
  /** 新网页标签显示什么：找到 BookmarkKeeper 就是它的新标签页 */
  newtab(): Promise<NewTabInfo>
  /** 报当前主题的颜色，书签管家的新标签页照它换色（shared/ext-theme.ts） */
  extTheme(t: ExtTheme): void
  /** 网页焦点时按的 ⌘T、⌘W、⌘L（网页里的按键到不了界面，主进程转过来） */
  onKey(cb: (key: 't' | 'w' | 'l', webContentsId: number) => void): () => void
  // 图片
  /**
   * 把一张图存进库里的附件，返回库内路径。opts.note：存到这篇的 `附件/<笔记路径>/`（CN-40）；
   * opts.shot：剪贴板里的截图，起名「截图 1」「截图 2」
   */
  saveImage(src: ImageSource, nameHint?: string, opts?: { note?: string; shot?: boolean }): Promise<SavedImage>
  /** 网页上的一张图取回来（网页那个会话、30 秒超时、最大 20 MB）：拖进 AI 输入框用；type 按文件头认 */
  fetchImage(url: string): Promise<{ bytes: Uint8Array; type: string }>
  /** 撤回整页剪藏（反向提交） */
  undoClip(path: string): Promise<void>
  /** 网站小图标多深：dark 很黑（深色主题里垫白底）、light 很白、empty 几乎透明（当没有） */
  faviconTone(url: string): Promise<'dark' | 'light' | 'mid' | 'empty'>
}

/** 网页栏上画的一个标签分组（Chrome 插件用 chrome.tabs.group 建的）；tabs 是组里网页的 webContents id */
/** Chrome 的九种分组颜色（照 Chrome 的先后） */
export const TAB_GROUP_COLORS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'] as const

export interface TabGroupView {
  id: number
  title: string
  /** TAB_GROUP_COLORS 里的一种 */
  color: string
  collapsed: boolean
  /** 组里的标签：网页栏自己的标签 id（renderer/web/web-tabs.ts） */
  keys: string[]
}

/** 网页栏上对分组做的事（keys 是网页栏的标签 id） */
export type TabGroupOp =
  | { op: 'create'; keys: string[]; title?: string; color?: string }
  | { op: 'add'; id: number; keys: string[] }
  | { op: 'update'; id: number; title?: string; color?: string; collapsed?: boolean }
  | { op: 'ungroup'; keys: string[] }
  | { op: 'remove'; id: number }

/** 一个要更多权限、等用户确认的插件更新 */
export interface ExtUpdateApproval {
  id: string
  name: string
  /** 现在的版本、新版本 */
  from: string
  to: string
  /** 多要的权限，照 Chrome 的说法（界面语言） */
  added: string[]
}
