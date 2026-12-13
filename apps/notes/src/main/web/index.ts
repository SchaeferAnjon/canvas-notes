/**
 * 内置浏览器在主进程这边的一切：多标签的新窗口和按键、书签、历史、Chrome 插件、整页剪藏、图片附件。
 * main/index.ts 只调这里的 setupWeb 和 attachWebview。
 */
import { app, type BrowserWindow, ipcMain, MenuItem, type Session, session, webContents as allWebContents, type WebContents } from 'electron'
import { inspect } from './devtools'
import type { WebPrefs } from '../../shared/prefs'
import { setupDownloads } from './downloads'
import { join } from 'node:path'
import * as git from '@cn/git'
import type { ImageSource } from '../../shared/web-api'
import type { CommitInfo } from '../../shared/api'
import { READ_ALONG_KEY } from '../../shared/read-along'
import { wikiLink } from '../dream-wiki'
import { listChromeProfiles } from '@cn/web-session'
import { localStamp, type Vault } from '../vault'
import { recheckCommit } from '../git-retry'
import { logActivity } from '../activity'
import { setActiveWeb } from '../agent/web'
import { faviconTone } from './favicon-tone'
import { forwardedKey } from '../commands'
import { comboOf } from '../../shared/cmd-keys'
import { download, saveImage, sniffImage } from './save-image'
import { chromeRoot, readChromeBookmarks, readChromeHistory } from './chrome-data'
import { bookmarkTree, noteIcon, notifyBookmarksChanged, onBookmarksChanged, setupBookmarkKeeper } from './bookmarkkeeper'
import { Extensions } from './extensions'
import { storeIdOf } from './chrome-store'
import { Bookmarks, History } from './library'
import { clipFileName, type ExtractedPage, extractPage, listenForExtracts, localizeImages, pageClipText } from './page-clip'
import { checkItem } from '../../shared/chrome-ext'
import { askFast } from '../ai'
import { readPropList } from '@cn/format'
import { type ClipProps, clipName, cleanSummary, DEFAULT_PROPS, type PageDest, pickTags, SUMMARY_SYSTEM, summaryPrompt, TAGS_SYSTEM, tagsPrompt } from '../../../plugins/clip/shared'
import { setupMediaHold } from './media-hold'
import { followIdentity } from './identity'
import { setWebMenuExtras } from '../ctx-menu'
import { attachZoom, setupWebZoom } from './zoom'

interface Deps {
  partition: string
  window(): BrowserWindow | null
  vault(): Vault | null
  /** 设置 › 网页和视频「下载放在」 */
  downloads(): WebPrefs['downloads']
  /** 设置 › 网页和视频「记下看过的网页」（左栏「最近」列它们） */
  keepRecent(): boolean
}

let deps: Deps
let bookmarks: Bookmarks
let history: History
/** 左栏「最近」里的网页：只记标题和网址，存在设置目录，不进库（2026-11-24） */
let recentWeb: History
let extensions: Extensions | null = null
/** 侧边栏那个网页（不算网页标签，不在 ourWebviews 里） */
const sidePanels = new Set<number>()

/** 界面告诉我们的当前网页 */
let activeId: number | null = null
/** 等界面开好新标签：请求号 → 拿到 webContents 后 resolve */
let reqSeq = 0
const pendingTabs = new Map<number, (wc: WebContents) => void>()
/** 我们自己在告诉插件库换标签（它会回调 selectTab）：这时的回调不是插件要切，不转给界面 */
let quiet = false
function quietly(f: () => void) {
  quiet = true
  try {
    f()
  } finally {
    quiet = false
  }
}
/** 整页剪藏的提交号，撤回用 */
const clipCommits = new Map<string, string>()

const send = (channel: string, ...args: unknown[]) => deps.window()?.webContents.send(channel, ...args)

/** 网页 webContents：必须是我们窗口里的 webview */
function ourWebview(id: number): WebContents | null {
  const wc = allWebContents.fromId(id)
  const win = deps.window()
  if (!wc || wc.isDestroyed() || !win || wc.hostWebContents?.id !== win.webContents.id) return null
  return wc
}

/** 让界面开一个网页标签；reqId 让界面开好后告诉我们是哪个 webContents */
function openTab(url: string, background: boolean): Promise<WebContents> {
  const reqId = ++reqSeq
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingTabs.delete(reqId)
      reject(new Error('新标签页未能打开'))
    }, 15_000)
    pendingTabs.set(reqId, (wc) => {
      clearTimeout(timer)
      resolve(wc)
    })
    send('web:open-tab', { url, reqId, background })
  })
}

/** 右栏网页的登录分区（整页剪藏下图用它：要登录才看得到的图也拿得到） */
const webSession = (): Session => session.fromPartition(deps.partition)

function needVault(): Vault {
  const v = deps.vault()
  if (!v) throw new Error('未打开库')
  return v
}

async function profileName(id: string): Promise<string> {
  return (await listChromeProfiles(chromeRoot())).find((p) => p.id === id)?.name ?? id
}

export async function setupWeb(d: Deps): Promise<void> {
  deps = d
  const dir = join(app.getPath('userData'), 'web')
  bookmarks = new Bookmarks(join(dir, 'bookmarks.json'), () => {
    send('web:bookmarks-changed')
    notifyBookmarksChanged()
  })
  history = new History(join(dir, 'history.json'))
  recentWeb = new History(join(dir, 'recent.json'), 300, () => {
    const w = deps.window()
    if (w && !w.isDestroyed()) w.webContents.send('web:recent-changed')
  })
  // 窗口都关了以后再存（before-quit 时网页还在，之后还会记，留下的定时器会在 Node 收尾时才跑）
  app.on('will-quit', () => {
    history.flush()
    recentWeb.flush()
  })
  listenForExtracts()
  setupMediaHold(isOurWebview)
  // 网页缩放（⌘+ / ⌘- / ⌘0、按网站记）和视觉缩放（捏合、智能缩放），task-yyllz
  setupWebZoom({ file: join(dir, 'site-zoom.json'), window: d.window, ourWebview, ourWebviews })

  const ses = session.fromPartition(d.partition)
  // 右栏网页里的下载（设置 › 网页和视频「下载放在」）
  const downloads = setupDownloads(ses, { window: d.window, vault: d.vault, mode: d.downloads })
  extensions = new Extensions(
    join(dir, 'extensions'),
    ses,
    {
      openTab,
      selectTab: (wc) => !quiet && send('web:tab-command', { type: 'select', webContentsId: wc.id }),
      closeTab: (wc) => send('web:tab-command', { type: 'close', webContentsId: wc.id }),
      window: d.window,
    },
    {
      activeTab: () => (activeId === null ? null : ourWebview(activeId)),
      showSidePanel: (state) => send('web:side-panel', state),
      runAction: (extId) => send('web:ext-run-action', extId),
      // Chrome 插件的 downloads、history、bookmarks、topSites 用的就是右栏的下载、书签和历史（同一份）
      history: () => history,
      bookmarkTree,
      onBookmarksChanged,
      downloads,
    },
  )
  // 右栏网页的右键菜单里有 Chrome 插件的菜单项（chrome.contextMenus）
  setWebMenuExtras((wc, p) => {
    if (!extensions || wc.session !== ses) return []
    const items = extensions.crx.getContextMenuItems(wc, p)
    // 「检查」（照 Chrome）：开这个网页的开发者工具，插件的开发者工具页（devtools_page）跟着出来。只在装了带开发者工具页的插件时才有，平时菜单不多这一项
    if (extensions.hasDevtoolsPage()) items.push(new MenuItem({ label: '检查', click: () => inspect(wc, p.x, p.y, d.partition) }))
    return items
  })
  ipcMain.on('web:side-panel-shown', (_e, ext: unknown, wcId: unknown) => {
    if (typeof ext !== 'string' || typeof wcId !== 'number') return
    const wc = allWebContents.fromId(wcId)
    if (!wc || wc.hostWebContents?.id !== deps.window()?.webContents.id) return
    sidePanels.add(wc.id)
    wc.once('destroyed', () => sidePanels.delete(wcId))
    // 侧边栏不是标签：插件的 tabs.query 里不该有它
    quietly(() => extensions?.crx.removeTab(wc))
    extensions?.apis.sidePanel.shown(ext, wc.id)
  })
  ipcMain.on('web:side-panel-close', (_e, ext: unknown) => typeof ext === 'string' && extensions?.apis.sidePanel.closedByUser(ext))
  ipcMain.handle('web:bookmarks', () => bookmarks.all())
  ipcMain.handle('web:bookmark-add', (_e, b: { title: unknown; url: unknown; folder?: unknown }) => {
    if (typeof b?.url !== 'string' || typeof b.title !== 'string') throw new Error('书签参数不对')
    return bookmarks.add({ title: b.title, url: b.url, ...(typeof b.folder === 'string' ? { folder: b.folder } : {}) })
  })
  ipcMain.handle('web:bookmark-remove', (_e, id: unknown) => {
    if (typeof id !== 'string') throw new Error('书签参数不对')
    return bookmarks.remove(id)
  })
  ipcMain.handle('web:bookmarks-import', async (_e, profileId: unknown) => {
    if (typeof profileId !== 'string') throw new Error('参数不对')
    const items = await readChromeBookmarks(profileId)
    const added = bookmarks.merge(items)
    return { added, total: items.length }
  })
  ipcMain.handle('web:history', (_e, q: unknown, limit: unknown) => history.search(typeof q === 'string' ? q : '', Number(limit) || 50))
  ipcMain.handle('web:recent', () => recentWeb.search('', 300))
  ipcMain.handle('web:recent-remove', (_e, url: unknown) => {
    if (typeof url !== 'string') throw new Error('参数不对')
    recentWeb.remove(url)
  })
  ipcMain.handle('web:history-import', async (_e, profileId: unknown) => {
    if (typeof profileId !== 'string') throw new Error('参数不对')
    return { added: history.merge(await readChromeHistory(profileId)) }
  })
  ipcMain.handle('web:chrome-profiles', () => listChromeProfiles(chromeRoot()))

  ipcMain.handle('web:extensions', () => extensions!.list())
  ipcMain.handle('ext:usage', () => extensions!.usage())
  ipcMain.handle('web:chrome-extensions', (_e, profileId: unknown) => {
    if (typeof profileId !== 'string') throw new Error('参数不对')
    return extensions!.candidates(profileId)
  })
  ipcMain.handle('web:extensions-import', async (_e, profileId: unknown, ids: unknown) => {
    if (typeof profileId !== 'string' || !Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) throw new Error('参数不对')
    return extensions!.importFrom(profileId, await profileName(profileId), ids as string[])
  })
  ipcMain.handle('web:store-item', (_e, url: unknown) => (typeof url === 'string' ? storeIdOf(url) : null))
  ipcMain.handle('web:extension-install-store', (_e, id: unknown) => {
    if (typeof id !== 'string' || !/^[a-p]{32}$/.test(id)) throw new Error('参数不对')
    return extensions!.installFromStore(id)
  })
  ipcMain.handle('web:extension-enable', (_e, id: unknown, on: unknown) => {
    if (typeof id !== 'string' || typeof on !== 'boolean') throw new Error('参数不对')
    return extensions!.setEnabled(id, on)
  })
  ipcMain.handle('web:extension-file-access', (_e, id: unknown, on: unknown) => {
    if (typeof id !== 'string' || typeof on !== 'boolean') throw new Error('参数不对')
    return extensions!.setFileAccess(id, on)
  })
  ipcMain.handle('web:extension-permission-revoke', (_e, id: unknown, item: unknown) => {
    if (typeof id !== 'string' || typeof item !== 'string') throw new Error('参数不对')
    return extensions!.revokePermission(id, item)
  })
  ipcMain.handle('web:extension-remove', (_e, id: unknown) => {
    if (typeof id !== 'string') throw new Error('参数不对')
    return extensions!.remove(id)
  })

  ipcMain.handle('web:active', (_e, id: unknown) => {
    if (id === null) return void (activeId = null)
    if (typeof id !== 'number') throw new Error('参数不对')
    const wc = ourWebview(id)
    if (!wc) return
    activeId = id
    setActiveWeb(wc)
    quietly(() => extensions?.selectTab(wc))
  })
  // 竖排标签右键「将网站静音」：界面按网站算好每个网页静不静音（task-xk3cn）
  ipcMain.on('web:set-muted', (_e, id: unknown, muted: unknown) => {
    if (typeof id === 'number' && typeof muted === 'boolean') ourWebview(id)?.setAudioMuted(muted)
  })
  ipcMain.on('web:tab-created', (_e, reqId: unknown, id: unknown) => {
    if (typeof reqId !== 'number' || typeof id !== 'number') return
    const wc = ourWebview(id)
    const done = pendingTabs.get(reqId)
    if (!wc || !done) return
    pendingTabs.delete(reqId)
    done(wc)
  })

  ipcMain.handle('web:save-image', async (_e, src: ImageSource, nameHint: unknown, opts: unknown) => {
    if (!src || (src.kind !== 'url' && src.kind !== 'bytes')) throw new Error('图片参数不对')
    if (src.kind === 'url' && typeof src.url !== 'string') throw new Error('图片参数不对')
    const o = (opts && typeof opts === 'object' ? opts : {}) as { note?: unknown; shot?: unknown }
    const note = typeof o.note === 'string' && /\.md$/i.test(o.note) && !o.note.split('/').includes('..') ? o.note : undefined
    return { path: await saveImage(needVault().root, ses, src, typeof nameHint === 'string' ? nameHint : undefined, { note, shot: o.shot === true }) }
  })

  // 网页里的图拖进 AI 输入框、右键「问 AI 这张图」（网页图拖进对话）：用网页那个会话取图（要登录才看得到的也行），
  // 和输入框里贴的图一样最大 20 MB；界面把不是 PNG、JPEG 的（SVG、WebP……）画成 PNG 再存进 pasted/
  ipcMain.handle('web:fetch-image', async (_e, url: unknown) => {
    if (typeof url !== 'string' || !/^(https?:|data:image\/)/i.test(url)) throw new Error('只能取网页上的图（http/https）')
    const { bytes, type } = await download(ses, url, 20 * 1024 * 1024)
    if (!bytes.byteLength) throw new Error('图片是空的')
    const kind = sniffImage(bytes)
    if (!kind && !type.startsWith('image/')) throw new Error('这不是图片')
    const mime = kind === 'svg' ? 'image/svg+xml' : kind === 'jpg' ? 'image/jpeg' : kind ? `image/${kind}` : type
    return { bytes, type: mime }
  })
  ipcMain.handle('web:favicon-tone', (_e, url: unknown) => faviconTone(ses, url))
  ipcMain.handle('web:clip-page', (_e, webUrl: unknown, dest: unknown) => clipCurrentPage(typeof webUrl === 'string' ? webUrl : null, pageDestArg(dest)))
  // 别处抽好正文的一页（官方 Chrome 扩展程序交来的，经插件公开接口 ctx.clip.pageTo）：检查照 Chrome 扩展程序交来的那一套
  ipcMain.handle('web:clip-extracted', (_e, raw: unknown, dest: unknown) => {
    const p = checkItem({ ...(raw && typeof raw === 'object' ? raw : {}), kind: 'page', dest: null })
    if (p.kind !== 'page') throw new Error('请求不对')
    const { url, title, markdown, byline, published } = p
    return clipExtracted({ url, title, markdown, ...(byline ? { byline } : {}), ...(published ? { published } : {}) }, pageDestArg(dest))
  })
  ipcMain.handle('web:undo-clip', async (_e, path: unknown) => {
    const hash = typeof path === 'string' ? clipCommits.get(path) : undefined
    if (!hash) throw new Error('找不到此次剪藏的提交，无法撤销')
    await recheckCommit(needVault(), await git.revert(needVault().root, hash))
    clipCommits.delete(path as string)
    send('files:changed')
  })

  await setupBookmarkKeeper({ ses, bookmarks, window: d.window, webviews: ourWebviews, isOurWebview })
  await extensions.loadAll()
}

/** 书签和历史（书签管家插件、BookmarkKeeper 新标签页用的是同一份） */
export function webLibrary(): { bookmarks: Bookmarks; history: History } {
  return { bookmarks, history }
}

/** 插件规范那一层（main/plugins/spec）要的：Chrome 插件管理、当前网页、按编号找网页标签 */
export const webExtensions = (): Extensions | null => extensions
export const activeWebPage = (): WebContents | null => (activeId === null ? null : ourWebview(activeId))
export const webPage = (id: number): WebContents | null => ourWebview(id)

/** 在右栏开一个网址（新标签，开在前面） */
export function openWebUrl(url: string) {
  send('web:open-tab', { url, background: false })
}

/** 嵌进软件窗口的插件页面（小窗、面板）：不算网页标签（插件的 tabs.query 里没有它，ourWebviews 里也没有），同侧边栏 */
export function pluginPageShown(wcId: number) {
  const wc = allWebContents.fromId(wcId)
  if (!wc || wc.hostWebContents?.id !== deps.window()?.webContents.id) return
  sidePanels.add(wc.id)
  wc.once('destroyed', () => sidePanels.delete(wcId))
  quietly(() => extensions?.crx.removeTab(wc))
}

/** 已加载的 Chrome 插件自己的页面（设置页、侧边栏、插件开成网页标签的）：右栏网页里许它挂上（main/index.ts will-attach-webview） */
export function isExtensionPage(url: string | undefined): boolean {
  const m = /^chrome-extension:\/\/([a-p]{32})\//.exec(url ?? '')
  return !!m && !!extensions?.isLoaded(m[1]!)
}

/** 网页 webContents 是不是我们窗口里的 webview（插件只认它们发来的话） */

export function isOurWebview(wc: WebContents): boolean {
  return ourWebview(wc.id) !== null
}

/** 我们窗口里所有开着的网页 */
export function ourWebviews(): WebContents[] {
  const host = deps.window()?.webContents.id
  return allWebContents.getAllWebContents().filter((wc) => !wc.isDestroyed() && wc.hostWebContents?.id === host && !sidePanels.has(wc.id))
}

/** 要剪的网页：当前网页；给了网址而当前网页不是它时，找开着这个网址的标签 */
function pageToClip(webUrl: string | null): WebContents | null {
  const cur = activeId === null ? null : ourWebview(activeId)
  if (!webUrl || cur?.getURL() === webUrl) return cur
  const host = deps.window()?.webContents.id
  return allWebContents.getAllWebContents().find((wc) => !wc.isDestroyed() && wc.hostWebContents?.id === host && wc.getURL() === webUrl) ?? cur
}

/** 界面交来的一篇（这个网站配对的那篇）：库里的 md 路径；不给是 undefined */
function noteArg(p: unknown): string | undefined {
  if (typeof p !== 'string' || !p) return undefined
  if (!/\.md$/i.test(p)) throw new Error('剪藏参数不对')
  needVault().abs(p)
  return p
}

/** 整页剪藏去哪、怎么写（shared/plugins/clip.ts 的 PageDest：界面定好交过来，这里一项项查过再用） */
export type { PageDest }

const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined)

export function pageDestArg(raw: unknown): PageDest {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  if (typeof o.folder !== 'string') throw new Error('剪藏参数不对')
  if (o.folder) needVault().abs(o.folder)
  const link = noteArg(o.link)
  const append = noteArg(o.append)
  if (o.name !== undefined && (typeof o.name !== 'string' || !o.name.trim())) throw new Error('剪藏参数不对')
  if (o.pair !== undefined && (typeof o.pair !== 'string' || !/^https?:\/\/\S+$/.test(o.pair))) throw new Error('剪藏参数不对')
  const pr = o.props && typeof o.props === 'object' ? (o.props as Record<string, unknown>) : null
  const props = pr ? (Object.fromEntries(Object.keys(DEFAULT_PROPS).map((k) => [k, pr[k] === true])) as unknown as ClipProps) : undefined
  const nameTpl = o.nameTpl === 'title-date' || o.nameTpl === 'date-title' || o.nameTpl === 'title' ? o.nameTpl : undefined
  return {
    folder: o.folder,
    ...(typeof o.name === 'string' ? { name: o.name.trim().slice(0, 120) } : {}),
    ...(link ? { link } : {}),
    ...(append ? { append } : {}),
    ...(typeof o.pair === 'string' ? { pair: o.pair } : {}),
    ...(bool(o.images) !== undefined ? { images: bool(o.images) } : {}),
    ...(o.summary === true ? { summary: true } : {}),
    ...(o.tags === true ? { tags: true } : {}),
    ...(props ? { props } : {}),
    ...(nameTpl ? { nameTpl } : {}),
  }
}

/** 整页剪藏：照去处新建一篇，单独一次提交（可撤回）；返回那篇的库内路径和那次提交 */
async function clipCurrentPage(webUrl: string | null, dest: PageDest): Promise<{ path: string; commit: CommitInfo | null }> {
  const wc = pageToClip(webUrl)
  if (!wc) throw new Error('右栏没有打开的网页')
  return clipPage(wc, dest)
}

/** 问一次 AI（剪藏摘要、标签）：最多等 60 秒；AI 不在、出错时不写这一样，剪藏照样做完 */
async function askClip(system: string, prompt: string): Promise<string | null> {
  try {
    return await askFast(system, prompt, AbortSignal.timeout(60_000))
  } catch (e) {
    console.warn('[clip] AI 没答上', (e as Error).message)
    return null
  }
}

/** 网页的一句 AI 摘要（剪藏插件「AI 摘要」开着时：正文、链接上面写的那一句）；AI 没答上是 null */
export async function clipSummary(page: Pick<ExtractedPage, 'title' | 'markdown'>): Promise<string | null> {
  const out = await askClip(SUMMARY_SYSTEM, summaryPrompt(page.title, page.markdown))
  return out ? cleanSummary(out) || null : null
}

/** 库里已有的标签（属性 tags），AI 只从这里挑 */
async function vaultTags(v: Vault): Promise<string[]> {
  const all = new Set<string>()
  for (const text of (await v.texts()).values()) for (const t of readPropList(text, 'tags') ?? []) if (t.trim()) all.add(t.trim())
  return [...all].slice(0, 300)
}

/**
 * 把这个网页整页剪下来（剪藏插件的大按钮、⇧⌘S、⋯、右键、⌘K、AI 输入框 /剪藏这一页，AI 工具 web_clip 剪整页也走这里）：
 * 预加载里 Readability 抽正文、Turndown 转 md，网页里的图存进那篇的附件（剪藏设置里关了就留网上的地址）。
 * 平常另建一篇整页的笔记（建在 dest.folder，名字 dest.name 或照 nameTpl 写网页标题）；dest.link 那篇（配对的）末尾加一行双链指到它；
 * dest.append 给了就接在那篇末尾、不另建。整页、图和那一行一次提交，撤回一起撤（2026-11-27 剪藏去处重新设计）
 */
export async function clipPage(wc: WebContents, dest: PageDest): Promise<{ path: string; commit: CommitInfo | null }> {
  if (!/^https?:/.test(wc.getURL())) throw new Error('只剪 http(s) 网页')
  return clipExtracted(await extractPage(wc), dest, wc.session)
}

/**
 * 抽好正文的一页照去处写进库（右栏网页抽的、官方 Chrome 扩展程序在 Chrome 里用同一份 page-extract.ts 抽的，task-katl3）：
 * 写法、图存进附件、配对那篇加链接、一次提交，和上面整页剪藏一模一样。ses：下图用的会话（右栏网页的登录分区）
 */
export async function clipExtracted(page: ExtractedPage, dest: PageDest, ses: Session = webSession()): Promise<{ path: string; commit: CommitInfo | null }> {
  const v = needVault()
  if (!page.markdown.trim()) throw new Error('这个网页里没抽到正文')
  const now = new Date()
  const name = dest.name ?? clipName(dest.nameTpl ?? 'title', clipFileName(page.title, page.url), now)
  const props = dest.props ?? DEFAULT_PROPS
  const [summary, tags] = await Promise.all([dest.summary ? clipSummary(page) : null, dest.tags ? vaultTags(v).then(async (have) => (have.length ? pickTags((await askClip(TAGS_SYSTEM, tagsPrompt(page.title, page.markdown, have))) ?? '', have) : [])) : null])
  let text = pageClipText(page, localStamp(now), { props: { ...props, ...(tags?.length ? { tags: true } : {}) }, ...(summary ? { summary } : {}), ...(tags?.length ? { tags } : {}) })
  // 名字改过了：标题跟着名字（标题和文件名对得上）；整页那篇自己和网站配对：属性加 read-along（没有属性就新加一段）
  if (dest.name || dest.nameTpl) text = text.replace(/^((?:---\n[\s\S]*?\n---\n)?)# .*\n/, `$1# ${name}\n`)
  if (dest.pair) text = text.startsWith('---\n') ? text.replace(/^(---\n[\s\S]*?)\n---\n/, `$1\n${READ_ALONG_KEY}: ${dest.pair}\n---\n`) : `---\n${READ_ALONG_KEY}: ${dest.pair}\n---\n${text}`
  if (dest.append) {
    // 接在配对那篇末尾：属性不要，标题降成二级，图存进那篇的附件
    const cur = await v.read(dest.append)
    const part = text.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^# /, '## ')
    const local = dest.images === false ? { text: part, files: [] as string[] } : await localizeImages(part, dest.append, (url) => saveImage(v.root, ses, { kind: 'url', url }, undefined, { note: dest.append }))
    const r = await v.write(dest.append, cur.text.replace(/\n*$/, '\n\n') + local.text.trimEnd() + '\n', cur.text)
    if (!r.ok) throw new Error('那篇已在外部修改，请重新剪藏')
    const hash = await git.commitPaths(v.root, [dest.append, ...local.files], `剪藏整页：${page.title.slice(0, 60) || page.url}`)
    if (hash) clipCommits.set(dest.append, hash)
    await logActivity(v.root, { t: Date.now(), kind: 'clip', path: dest.append })
    send('files:changed')
    return { path: dest.append, commit: hash ? ((await git.log(v.root, 1, hash))[0] ?? null) : null }
  }
  const path = await v.create(dest.folder, name, text)
  // 网页里的图顺手存进这篇的附件文件夹（用网页的登录分区下，要登录才看得到的图也拿得到），正文改成相对路径；存不下的留网址
  const local = dest.images === false ? { text, files: [] as string[] } : await localizeImages(text, path, (url) => saveImage(v.root, ses, { kind: 'url', url }, undefined, { note: path }))
  if (local.files.length) await v.write(path, local.text, text)
  // 配对那篇末尾只留一行双链（编辑器开着它的照外部改动合进来）
  if (dest.link) {
    const cur = await v.read(dest.link)
    const stem = path.split('/').pop()!.replace(/\.md$/i, '')
    const r = await v.write(dest.link, cur.text.replace(/\n*$/, '\n\n') + wikiLink(stem, '', stem) + '\n', cur.text)
    if (!r.ok) throw new Error('那篇已在外部修改，请重新剪藏')
  }
  const hash = await git.commitPaths(v.root, [path, ...local.files, ...(dest.link ? [dest.link] : [])], `剪藏整页：${page.title.slice(0, 60) || page.url}`)
  if (hash) clipCommits.set(path, hash)
  await logActivity(v.root, { t: Date.now(), kind: 'clip', path })
  send('files:changed')
  return { path, commit: hash ? ((await git.log(v.root, 1, hash))[0] ?? null) : null }
}

/** 网页里焦点不在输入框、可编辑的地方（Esc 是不是网页表单自己的） */
const ESC_FREE = `(() => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return !(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) })()`

/** will-attach-webview 之后：新窗口开成新标签、记历史、插件把它当成标签、网页焦点时的快捷键转给界面 */
export function attachWebview(wc: WebContents, win: BrowserWindow) {
  // 去 Google 登录页时整页换成如实的 UA，离开换回来（identity.ts）
  followIdentity(wc)
  // 捏合缩放、智能缩放、按网站记的缩放比例（zoom.ts）
  attachZoom(wc, win)
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (/^https?:/.test(url)) send('web:open-tab', { url, background: disposition === 'background-tab' })
    return { action: 'deny' }
  })
  wc.on('did-navigate', (_e, url) => {
    history.visit(url, wc.getTitle())
    if (deps.keepRecent()) recentWeb.visit(url, wc.getTitle())
  })
  wc.on('page-title-updated', (_e, title) => {
    history.title(wc.getURL(), title)
    recentWeb.title(wc.getURL(), title)
  })
  // 网页自己拿到焦点（点进正文）：告诉界面是哪个网页，它所在的栏成当前栏（窗口不在前面时直接点进网页，界面收不到 blur）
  wc.on('focus', () => send('web:focused', wc.id))
  // 网页里的音视频放了、停了：竖排标签上的喇叭（task-xk3cn；webview 元素上收不到这两个事件）
  wc.on('media-started-playing', () => send('web:audio', { id: wc.id, playing: true }))
  wc.on('media-paused', () => send('web:audio', { id: wc.id, playing: false }))
  // 书签管家新标签页里的网站图标用右栏开过的网站报的图标
  wc.on('page-favicon-updated', (_e, icons) => noteIcon(wc.getURL(), icons))
  wc.on('before-input-event', (e, input) => {
    // Esc（没按别的键）：不在网页的输入框、表单里时告诉界面（占满着就回原样，shell/max.ts）；网页自己照样收到这一下
    if (input.type === 'keyDown' && input.key === 'Escape' && !input.isAutoRepeat && !input.meta && !input.control && !input.alt && !input.shift) {
      wc.executeJavaScript(ESC_FREE).then(
        (free) => free === true && send('app:key', 'esc'),
        () => undefined, // 网页正在换页、没载完：这一下不算
      )
      return
    }
    // 软件的快捷键（命令表里「软件里」的，task-spsmf）：网页有焦点时也转给界面，界面照样按一下；网页里自己的脚本接的（双语翻译、剪下选中的一段）不转
    const own = forwardedKey(input)
    if (!own) {
      // 软件没接的带修饰键的组合：是不是哪个 Chrome 插件的快捷键（web/ext-api/commands.ts，软件用着的键不算插件的）
      const combo = input.type === 'keyDown' && !input.isAutoRepeat ? comboOf(input) : null
      if (combo && /[⌃⌥⌘]|^F\d/.test(combo) && extensions?.apis.commands.press(combo, wc)) e.preventDefault()
      return
    }
    e.preventDefault()
    send('app:key', own)
  })
  wc.once('destroyed', () => {
    if (activeId === wc.id) activeId = null
  })
  // 插件库会把新挂上的网页当成当前标签；插件眼里的当前标签要还是用户正在看的那个
  quietly(() => {
    extensions?.addTab(wc, win)
    const cur = activeId === null ? null : ourWebview(activeId)
    if (cur) extensions?.selectTab(cur)
  })
}
