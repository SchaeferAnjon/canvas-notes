/**
 * 插件能调的公开接口：17 组。单独运行的插件（别人写的）在 chrome.canvasNotes 下面拿到，受信任的插件（在软件里运行）由软件直接交给它。
 * 每个方法前面写了要哪项能力（manifest.json 的 canvas_notes.permissions / optional_permissions）：
 * - 不写：不用能力；
 * - notes.active / notes.read / notes.write / ai：装的时候同意过才能调，没写进清单的一调就报错；
 * - notes.edit：每次调的时候软件弹一句问用户，用户点「允许」才做（在用户点插件按钮的那一下调）。
 * 动网页的那几个另外按 Chrome 的规矩查 host_permissions：清单里没写这个网站的拿不到。
 *
 * 接口草案：这一阶段还会改，不保证向后兼容。
 */

/** 库里一篇（路径相对库的根目录，带 .md） */
export interface NoteRef {
  path: string
  title: string
}

export interface NoteText extends NoteRef {
  text: string
}

/** 正在看的这一篇：中间这一栏开着的笔记或白板 */
export interface ActiveNote extends NoteText {
  kind: 'doc' | 'board'
  /** 选中的字（没选是空字） */
  selection: string
}

export interface SearchHit extends NoteRef {
  /** 命中的那一小段 */
  snippet: string
}

/** 右栏当前的网页。插件放到不是它作用的地方（只动网页的插件放进顶栏）照样拿得到；右栏没开网页是 null */
export interface WebPageRef {
  tabId: number
  url: string
  title: string
}

/** 一次写库的结果：每次写都是单独一次 Git 提交，提交说明写明是哪个插件；hash 是那次提交（没提交成是 null，原因在 commitError） */
export interface WriteResult {
  path: string
  hash: string | null
  commitError?: string
}

export interface NotesApi {
  /** 正在看的这一篇（notes.active；有 notes.read 也行）；中间没开笔记是 null */
  getActive(): Promise<ActiveNote | null>
  /** 读一篇（notes.read） */
  read(path: string): Promise<NoteText>
  /** 列一个文件夹里的笔记，不给是整个库（notes.read） */
  list(folder?: string): Promise<NoteRef[]>
  /** 按字搜（notes.read），和软件的搜索同一份 */
  search(query: string, opts?: { limit?: number }): Promise<SearchHit[]>
  /** 新建一篇（notes.write）；folder 不给放库的根目录，重名自动加编号 */
  create(note: { folder?: string; title: string; text: string }): Promise<WriteResult>
  /** 往一篇末尾加一段（notes.write）；正开着在打字的那篇照「外部改动不丢正在打的字」合进去 */
  append(path: string, text: string): Promise<WriteResult>
  /** 把一段字换掉（notes.edit，用时询问）：from 是要换掉的原文，在这一篇里要正好出现一次 */
  replace(path: string, edit: { from: string; text: string }): Promise<WriteResult>
  /** 改名（notes.edit，用时询问），[[双链]] 跟着改 */
  rename(path: string, name: string): Promise<WriteResult>
  /** 删到废纸篓（notes.edit，用时询问） */
  trash(path: string): Promise<WriteResult>
}

export interface WorkspaceApi {
  /** 在中间打开一篇 */
  openNote(path: string): Promise<void>
  /** 在右栏打开一个网址（newTab：开新标签） */
  openUrl(url: string, opts?: { newTab?: boolean }): Promise<void>
  /** 底栏说一句（「已 + 动词」：「已导出 3 张卡」） */
  notice(text: string): Promise<void>
  /** 现在中间这一栏是什么：笔记、白板，还是别的（PDF、首页……） */
  activeTab(): Promise<{ kind: 'doc' | 'board' | 'other'; path: string | null; title: string }>
  /** 中间换了一篇 */
  onActiveTabChanged(cb: (tab: { kind: 'doc' | 'board' | 'other'; path: string | null; title: string }) => void): () => void
}

export interface EditorApi {
  /** 中间这一篇选中的字和光标在第几行（notes.active）；没开笔记是 null */
  getSelection(): Promise<{ path: string; text: string; line: number } | null>
  /** 在光标处插一段（notes.write）：插成单独一块，不拆开光标所在的那一块 */
  insert(text: string): Promise<void>
  /** 替换选中的字（notes.write） */
  replaceSelection(text: string): Promise<void>
}

export interface CommandsApi {
  /** 清单 contributes.commands 里的命令被点了（⌘K、快捷键、顶栏图标的 command） */
  onRun(cb: (id: string) => void): () => void
}

export interface MenusApi {
  /** 清单 contributes.menus 里的右键菜单项、contributes.selection 里选中工具条那一颗被点了（字段见 places.ts 的 MenuClick） */
  onClicked(cb: (info: import('./places').MenuClick) => void): () => void
}

export interface SettingsApi {
  /** 清单 canvas_notes.settings 里每一项现在的值（用户没改过的是清单里的默认值） */
  get(): Promise<Record<string, string | number | boolean>>
  /** 改几项（只能改清单里写了的） */
  set(patch: Record<string, string | number | boolean>): Promise<void>
  /** 用户在设置里改了 */
  onChanged(cb: (values: Record<string, string | number | boolean>) => void): () => void
}

export interface StatusBarApi {
  /** 底栏放一项（清单 contributes.statusBar 里写的 id）；再调一次换字 */
  set(item: { id: string; text: string; tooltip?: string }): Promise<void>
  clear(id: string): Promise<void>
}

/** 一件后台在做的事：底栏写着它，带进度，用户能停 */
export interface TasksApi {
  start(task: { title: string; total?: number }): Promise<{ id: string }>
  update(id: string, p: { done: number; total?: number; text?: string }): Promise<void>
  finish(id: string, opts?: { text?: string }): Promise<void>
  /** 用户在底栏点了「停止」 */
  onStop(cb: (id: string) => void): () => void
}

export type VaultEvent = 'note.saved' | 'note.created' | 'note.renamed' | 'note.trashed' | 'vault.opened' | 'sync.done'

export interface EventsApi {
  /** 库里的变化（notes.read） */
  on(event: VaultEvent, cb: (e: { path?: string; from?: string; to?: string }) => void): () => void
}

export interface BoardCard {
  id: string
  text: string
  column: string | null
}

export interface BoardApi {
  /** 一块白板的列和卡（notes.read） */
  get(path: string): Promise<{ columns: { id: string; title: string }[]; cards: BoardCard[] }>
  /** 加一张卡（notes.write）；column 是列的 id */
  addCard(path: string, card: { text: string; column?: string }): Promise<WriteResult & { id: string }>
  /** 加一列（notes.write） */
  addColumn(path: string, title: string): Promise<WriteResult & { id: string }>
  /** 两张卡连一根线（notes.write） */
  link(path: string, from: string, to: string): Promise<WriteResult>
}

export interface AiApi {
  /** 用设置 › AI 里选的那家问一次（ai，会用用户的 AI 额度）；onText 边出字边给，signal 停下 */
  ask(q: { prompt: string; system?: string }, opts?: { onText?: (delta: string) => void }): Promise<string>
  /** 用的是哪家（显示给用户看） */
  engine(): Promise<{ label: string }>
}

export interface WebApi {
  /** 右栏当前的网页；右栏没开网页是 null（小窗里写「先打开一个网页」） */
  activePage(): Promise<WebPageRef | null>
  /** 一页网页转成 Markdown（和剪藏同一份），不给 tabId 是当前网页；要 host_permissions 盖住这个网站 */
  toMarkdown(tabId?: number): Promise<{ url: string; title: string; markdown: string }>
  /** 在右栏打开视频跳到某一秒 */
  openAt(url: string, seconds: number): Promise<void>
}

export interface SyncApi {
  /** 分支、有几个没提交的改动、上次同步的时间 */
  status(): Promise<{ branch: string | null; pending: number; lastSync: number | null }>
  /** 把没提交的提交成一次（notes.edit，用时询问） */
  commit(message: string): Promise<{ hash: string | null }>
}

export interface Cue {
  start: number
  end: number
  text: string
}

export interface VideoApi {
  /** 这个视频的字幕（同一个视频的字幕只取一次，剪藏、课程笔记、插件共用）；没有是 null。要 host_permissions 盖住视频网站 */
  material(url: string): Promise<{ title: string; cues: Cue[]; source: 'manual' | 'site-ai' | 'stt' } | null>
}

export interface PairingApi {
  /** 这个网页对应哪几篇（配对的、从这一页剪藏来的）（notes.read） */
  notes(url: string): Promise<NoteRef[]>
}

export interface TranslateApi {
  /** 翻译插件开着没有（关着时别的插件别出灰按钮，写「翻译已停用」） */
  available(): Promise<boolean>
  /** 翻一串（ai）：用翻译插件的引擎和缓存，to 不给用翻译设置里的语言；没翻成的 text 是 null */
  blocks(blocks: { id: string; text: string }[], opts?: { to?: string }): Promise<{ id: string; text: string | null }[]>
}

export interface LocaleApi {
  /** 软件界面的语言 */
  lang(): Promise<'zh' | 'en'>
  onChanged(cb: (lang: 'zh' | 'en') => void): () => void
}

export interface PermissionsApi {
  /** 这项能力现在有没有（notes.edit 只在问过、答了允许的那一次算有，平时是 false） */
  contains(permission: string): Promise<boolean>
}

/** chrome.canvasNotes：17 组接口，加查能力的 permissions */
export interface CanvasNotesApi {
  /** 接口的版本（草案阶段 0.x） */
  readonly version: string
  notes: NotesApi
  workspace: WorkspaceApi
  editor: EditorApi
  commands: CommandsApi
  menus: MenusApi
  settings: SettingsApi
  statusBar: StatusBarApi
  tasks: TasksApi
  events: EventsApi
  board: BoardApi
  ai: AiApi
  web: WebApi
  sync: SyncApi
  video: VideoApi
  pairing: PairingApi
  translate: TranslateApi
  locale: LocaleApi
  permissions: PermissionsApi
}

/** 17 组的名字（说明页、测试用：每组都要有） */
export const GROUPS = ['notes', 'workspace', 'editor', 'commands', 'menus', 'settings', 'statusBar', 'tasks', 'events', 'board', 'ai', 'web', 'sync', 'video', 'pairing', 'translate', 'locale'] as const

export const API_VERSION = '0.1.0'
