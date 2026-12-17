/**
 * 网页选字的小条、按住 ⌘ 框一块的工具条点了以后（task-6cxtc，偏好「选中小条统一、合成那颗叫引用」「网页的笔记记在正在剪进去的那篇」）：
 * - 讲解一下、译文小卡上的「问 AI」（翻译本身在网页里弹卡，不进对话，task-7g4l8）：进这个网页那一处的 AI（中间开着 PDF、HTML 时进它的，同框一块问），答完一问一块 [!ai] 写进这个网页正在剪进去的那篇；
 * - 引用：这段成为那一处 AI 输入框顶上的一块材料、光标进去，接着选别处再引用攒成 ①②；问完同样写进那篇；
 * - 剪藏：写进这个网站配对的那篇（中间看得见那篇插在光标处，不然接在末尾），来源一行是回到这一段的链接；底栏说剪到了哪，带「查看」「换一篇」「撤回」；
 * - 还没配对（剪藏去处重新设计，2026-11-27 用户定：一个网站只对一篇笔记）：第一次问、剪时问一次（ClipAsk.tsx：中间开着文档是小条下面的小菜单，
 *   不然是 ⌘K 位置的选择框），选了就配成一对，以后不再问；撤回把这一次做的全撤（那段、新建的那篇、配上的对）。
 * 软件别处（中间开着什么、底栏、AI 那一格、笔记标签）由 App 交进来（setWebNotesHost）。
 */
import { trAskText } from '../../shared/tr-card'
import type { CodiconName } from '@cn/design'
import type { Clip } from '../../shared/api'
import { setProp } from '@cn/format'
import { clipMarkdown, INBOX, titleOf } from '../../shared/layout'
import type { Material } from '../../shared/materials'
import { READ_ALONG_KEY } from '../../shared/read-along'
import { backLabel, clipFileName, fragmentUrl, sourceLabel } from '../../shared/web-link'
import { webEntries } from '../../shared/web-notes'
import type { PageRect, WebSel } from '../../shared/web-reader'
import { asClip, saveImages, setWebClipMd, WEB_IMG_CLIPPED } from '../web/image-drop'
import { app } from '../ctx/actions'
import { copy } from '../ctx/menu'
import type { PopAnchor } from '../pop-place'
import { setPairQuiet } from '../read-along/pairing'
import { pairOf, setPairNow } from '../read-along/store'
import * as Reading from '../reading/store'
import { askMenu, askPick, type PickFile, type Picked } from './ClipAsk'
import { readSrc } from '../../shared/ai-chats'
import { type Convo, convoFor, feedConvo, showConvo } from '../ai-web-stay'
import { migrateOldTargets, noteClipDir, pairedNotes, pairedOf, pairKey, recentClipDirs, startDir } from './target'
import type { WebImgInfo } from '../../shared/web-img'
import { normalizeClip, type PageDest } from '../../../plugins/clip/shared'
import { pluginInfo } from '../plugins/host'
import { noteSwitchNow, setNoteSwitch } from '../ai-note-switch'
import { videoParent, videoParentNow } from '../video/note-parent'
import { notesChanged, noteTime } from './times'
import { noteText, type Wrote, writeInto } from './write'
import { t } from '../../shared/i18n'
import { withKeys } from '../keys'
import { muteSite, siteKey, today } from '../../shared/sel-bar'
import { updateBar } from '../sel-bar/store'
import { cmdById, cmdOut, cmdText, openBarSettings } from '../sel-bar/run'

/** 底栏那句话后面的一颗按钮 */
export interface NoticeAct {
  label: string
  icon: CodiconName
  run(): void
}

export interface WebNotesHost {
  /** 中间看得见的那篇（文档看法、能写）；中间收起了、开的不是文档（白板、PDF、首页）是 null */
  center(): string | null
  /** 中间开着的 PDF、库里的 HTML：网页上问的进它的 AI（同框一块问） */
  readingDoc(): string | null
  /** 库里的笔记（md 的路径） */
  notes(): readonly string[]
  /** 库里的笔记带改动时间（选择框右边列的） */
  files(): readonly PickFile[]
  /** 中间空着（首页、什么都没开）：问过以后剪完把那篇打开 */
  centerEmpty(): boolean
  /** 中间打开这篇（配成一对的网页不跟着跳） */
  open(path: string): void
  /** 撤回时删掉这次新建的那篇：关掉它的标签，移到「最近删掉的」 */
  trash(path: string): Promise<void>
  /** 右栏 AI 换到这一处（PDF、HTML 的，或网页的 web:<网址>）、打开 */
  askIn(src: string): void
  /** 打开右栏 AI，不换对话（引用、讲解进右栏正看着、留过的那段，ai-web-stay.ts） */
  showAi(): void
  /** 底栏一句；act：一颗按钮，more：再一颗（排在 act 后面）；undo：「撤回」 */
  notice(text: string, o?: { act?: NoticeAct; more?: NoticeAct; undo?: () => void }): void
  /** 翻译设置（插件那一页） */
  openTranslateSettings(): void
  /** 右栏笔记标签开着、看得见 */
  notesShown(): boolean
  /** 打开右栏笔记标签，翻到那一条 */
  showNote(path: string, key?: string): void
  /** 文件改了：左栏、底栏 */
  refresh(): void
  /** 网页占满（task-05p2w 方向 A）：占满时中间那篇（看不见，文档看法；中间开的不是文档是 null）；没占满是 null */
  full(): { note: string | null } | null
  /** 「查看」：中间打开那篇（占满时先还原），刚剪的那段滚到当中亮一下 */
  peek(path: string, md: string): void
  /** 「已记进《…》」点了：中间打开那篇（配成一对的网页不跟着开，右栏网页不动），滚到那一问（AI 块带的消息号是 msg）、亮一下 */
  showAsk(path: string, msg: number): void
  /** 右栏换回网页标签（小条上那颗「只在 AI 栏答」以后底栏的「回网页」） */
  showWeb(): void
}

let host: WebNotesHost | null = null
export const setWebNotesHost = (h: WebNotesHost | null) => void (host = h)
const H = () => {
  if (!host) throw new Error('应用尚未就绪')
  return host
}

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** 网页里那块地方（网页视口里的）在窗口里的位置：frame 是 webview 在窗口里的位置 */
export const anchorOf = (r: PageRect, frame: DOMRect): PopAnchor => ({ left: frame.left + r.x, top: frame.top + r.y, bottom: frame.top + r.y + r.h, right: frame.left + r.x + r.w })

/**
 * 刚新建、还没进笔记列表的几篇（列表要等文件变动刷新）：连着剪进同一个网站时（Chrome 扩展程序暂存的几条一口气保存），
 * 第二条照样认得出刚配上对的那篇，不再新建一篇「X 2」
 */
const madeNow = new Set<string>()
const have = (p: string) => H().notes().includes(p) || madeNow.has(p)

/** 中间开着、能写的那篇；网页占满时是看不见的那篇（小菜单「放进当前笔记」照样是它） */
const centerDoc = () => H().center() ?? H().full()?.note ?? null

/** 这个网页剪的、问的记进哪篇：这个网站配对的那篇（几篇都配了时中间开着的优先）；还没配对是 null */
export function targetNow(url: string): string | null {
  return pairedOf(url, centerDoc(), have)
}

/** 剪了一段（剪进哪篇）：右栏笔记标签、网页上的记号跟着重画 */
export const CLIPPED = 'cn:web-clipped'
const clipped = (to: string) => window.dispatchEvent(new CustomEvent(CLIPPED, { detail: to }))

// 以前这台 Mac 记的「网站 → 一篇 / 收件箱 / 文件夹」搬一次（target.ts）
if (typeof window !== 'undefined') migrateOldTargets()

/**
 * 这个网站（视频网站是这个视频）和 path 配成一对（一个网站只对一篇）：写 path 的属性 read-along（pairKey），别的几篇配了这个网站的解开。
 * 返回撤回的办法：path 回到原来的配对（配过别的网站的写回去），解开的几篇配回去
 */
export async function pairSite(url: string, path: string | null): Promise<() => Promise<void>> {
  const book = pairKey(url)
  const others = pairedNotes(url).filter((p) => p !== path && have(p))
  const was = others.map((p) => [p, pairOf(p)!] as const)
  const mine = path ? pairOf(path) : undefined
  for (const p of others) await setPairQuiet(p, undefined)
  if (path && mine !== book) await setPairQuiet(path, book)
  notesChanged()
  return async () => {
    if (path && mine !== book) await setPairQuiet(path, mine)
    for (const [p, b] of was) await setPairQuiet(p, b)
    notesChanged()
  }
}

/** 新建那篇的正文：属性写来源、配对（网站根）和别的（视频那篇的「视频: 网址」），第一行标题，下面 body */
function freshText(url: string, name: string, body: string, props: Record<string, string> = {}) {
  let fm = setProp(setProp('', 'source', url), READ_ALONG_KEY, pairKey(url))
  for (const [k, v] of Object.entries(props)) fm = setProp(fm, k, v)
  return `${fm}# ${name}\n${body ? `\n${body.trimEnd()}\n` : ''}`
}

/**
 * 新建一篇和这个网站配成一对（别的配了它的解开）：属性、标题、剪的那段一次写好（一次提交）；
 * 返回那篇和撤回的办法（删掉那篇进「最近删掉的」、解开的配回去）
 */
export async function makeNote(url: string, dir: string, name: string, body: string, props?: Record<string, string>): Promise<{ path: string; undo(): Promise<void> }> {
  const unpair = await pairSite(url, null)
  const path = await window.cn.createNote(dir, name, freshText(url, name, body, props))
  madeNow.add(path)
  setPairNow(path, pairKey(url))
  noteClipDir(url, dir)
  notesChanged()
  H().refresh()
  return {
    path,
    async undo() {
      await H().trash(path)
      setPairNow(path, null)
      await unpair()
      H().refresh()
    },
  }
}

const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
/** 底栏里文件夹的写法「阅读 / 学习方法」 */
const dirText = (dir: string) => dir.split('/').join(' / ')

/** 选择框（还没配对、换一篇、新建笔记）：停在这个网站以前选过的、最近剪进去过的文件夹，或收件箱 */
function pick(url: string, title: string, o: { current?: string | null; fresh?: boolean } = {}): Promise<Picked | null> {
  const folders = app().allFolders()
  return askPick({ title, dir: startDir(url, INBOX, (d) => folders.includes(d)), folders, files: H().files(), recent: recentClipDirs(), ...o })
}

/**
 * 还没配对：问一次放进哪篇。中间开着文档、有地方挂（网页小条、AI 输入框、视频条）时是小菜单，「换一篇…」「新建笔记…」再弹选择框；不然直接选择框。
 * 「放进收件箱」是在收件箱新建一篇（名字是网页标题）。取消是 null
 */
async function decide(url: string, at: PopAnchor | null, title: string): Promise<Picked | null> {
  const center = centerDoc()
  if (center && at) {
    const m = await askMenu(at, center)
    if (!m) return null
    if (m === 'center') return { kind: 'note', path: center }
    if (m === 'inbox') return { kind: 'new', dir: INBOX, name: title }
    return pick(url, title, { fresh: m === 'new' })
  }
  return pick(url, title)
}

/**
 * 定下这个网站记进哪篇（问 AI 记笔记、视频记下这一刻、视频问 AI、AI 剪一段之前）：配了直接给；没配问一次（at：小菜单挂在哪，没有是选择框），
 * 选了就配成一对。name：新建那篇先填的名字；props：新建那篇多写的属性。created：这次新建的；取消是 null
 */
export async function settleNote(url: string, at: PopAnchor | null, name: string, props?: Record<string, string>): Promise<{ path: string; created: boolean; undo(): Promise<void> } | null> {
  const now = targetNow(url)
  if (now) return { path: now, created: false, undo: async () => undefined }
  const d = await decide(url, at, name)
  if (!d) return null
  if (d.kind === 'new') {
    const m = await makeNote(url, d.dir, d.name, '', props)
    return { path: m.path, created: true, undo: m.undo }
  }
  const undo = await pairSite(url, d.path)
  noteClipDir(url, parentOf(d.path))
  return { path: d.path, created: false, undo }
}

/**
 * 问、引用之前（AI 记的笔记和剪藏进同一篇，2026-11-27 用户定）：这个网站还没配对、「记笔记」开着就问一次（同剪藏的小菜单、选择框），
 * 选了就配成一对。取消返回 false（这一下不做了）
 */
export async function ensureAsk(url: string, at: PopAnchor | null, title = ''): Promise<boolean> {
  if (targetNow(url) || !noteSwitchNow('web').main) return true
  return !!(await settleNote(url, at, clipFileName(title, url)))
}

/** 「剪藏到」菜单里点了配对的那篇：中间打开它（配成一对的网页不跟着跳） */
export const openPaired = (path: string) => H().open(path)

/** 出错了：底栏说一句 */
export const noticeErr = (e: unknown) => (host ? H().notice(errText(e)) : console.warn(errText(e)))

/** 中间空着（首页、什么都没开）：剪完、新建完把那篇打开 */
export const centerEmptyNow = () => !!host && H().centerEmpty()

/** 整页剪藏去哪、怎么写（类型在 shared/plugins/clip.ts，主进程照它写） */
export type { PageDest }

/**
 * 整页剪藏去哪（剪藏去处重新设计第 8 节第 2 行：整页另建一篇，配对那篇只留链接）：配了 → 建在配对那篇旁边、它末尾加一行链接；
 * 没配先问（at：小菜单挂在哪）：选了现成的一篇 → 建在它旁边、它加链接、和网站配对；新建笔记 / 放进收件箱 → 整页那篇就是新建的那篇
 * （名字、文件夹照选的），和网站配对。取消是 null
 */
export async function pageDestAsk(url: string, title: string, at: PopAnchor | null): Promise<PageDest | null> {
  // 剪藏插件的设置（task-m73jf）：配过对的接在末尾还是另建、没配过对的问还是放进收件箱、图片、AI 摘要、标签、属性、名字
  const s = normalizeClip(pluginInfo('clip')?.settings)
  const opts = { images: s.images, ...(s.ai ? { summary: true } : {}), ...(s.tags ? { tags: true } : {}), props: s.props, nameTpl: s.name }
  const now = targetNow(url)
  if (now) return s.paired === 'append' ? { folder: parentOf(now), append: now, ...opts } : { folder: parentOf(now), link: now, ...opts }
  // 「没配过对的网站：放进收件箱」：不问，整页那篇建在收件箱、和网站配成一对
  if (s.unpaired === 'inbox') {
    const dir = s.inbox && app().allFolders().includes(s.inbox) ? s.inbox : INBOX
    await pairSite(url, null)
    noteClipDir(url, dir)
    return { folder: dir, pair: pairKey(url), ...opts }
  }
  const d = await decide(url, at, clipFileName(title, url))
  if (!d) return null
  return pageDestPicked(url, d, opts)
}

/** 问过了（或 Chrome 扩展程序的小窗里选好了）：选了现成的一篇 → 建在它旁边、它加链接、和网站配对；新建 → 整页那篇就是新建的那篇，和网站配对 */
async function pageDestPicked(url: string, d: Picked, opts: Omit<PageDest, 'folder'>): Promise<PageDest> {
  if (d.kind === 'note') {
    await pairSite(url, d.path)
    noteClipDir(url, parentOf(d.path))
    return { folder: parentOf(d.path), link: d.path, ...opts }
  }
  await pairSite(url, null)
  noteClipDir(url, d.dir)
  return { folder: d.dir, name: d.name, pair: pairKey(url), ...opts }
}

// ---------------------------------------------------------------- 官方 Chrome 扩展程序交来的（task-katl3）

/**
 * Chrome 扩展程序小窗里选的去处（shared/chrome-ext.ts 的 ChromeDest）：不选（null）照内置剪藏不问的那样走：配了对进配对的那篇，
 * 没配对在收件箱新建一篇和网站配对；note 是剪进那篇（和网站配对）；dir 是在那个文件夹新建一篇（和网站配对）
 */
export type ExtDest = { note: string } | { dir: string } | null

/** 选的去处换成「问过以后选的」那样（Picked）；配了对、没选别的是 null（直接进配对那篇） */
function extPicked(url: string, title: string, dest: ExtDest, inbox: string): Picked | null {
  if (dest && 'note' in dest) {
    if (!have(dest.note)) throw new Error(t('库中没有《{title}》', { title: titleOf(dest.note) }))
    return dest.note === targetNow(url) ? null : { kind: 'note', path: dest.note }
  }
  if (dest) return { kind: 'new', dir: dest.dir, name: clipFileName(title, url) }
  return targetNow(url) ? null : { kind: 'new', dir: inbox, name: clipFileName(title, url) }
}

/** 剪藏设置里「没配过对的网站：放进收件箱」选的那个文件夹（没选是收件箱） */
function inboxDir(): string {
  const s = normalizeClip(pluginInfo('clip')?.settings)
  return s.inbox && app().allFolders().includes(s.inbox) ? s.inbox : INBOX
}

/** Chrome 扩展程序剪来的一段、一张截图、一条划线：和 ⌘S、剪藏小窗同一条路（clipInto / clipChosen），只是不弹问。返回剪进的那篇 */
export async function clipExternal(p: Piece, dest: ExtDest): Promise<string> {
  const d = extPicked(p.url, p.title, dest, inboxDir())
  if (!d) {
    const to = targetNow(p.url)!
    await clipInto(p, to)
    return to
  }
  return clipChosen(p, d)
}

/** Chrome 扩展程序剪整页：去哪、怎么写（同 pageDestAsk，只是不弹问；不选时走「没配过对的网站：放进收件箱」那一条） */
export async function pageDestFor(url: string, title: string, dest: ExtDest): Promise<PageDest> {
  const s = normalizeClip(pluginInfo('clip')?.settings)
  const opts = { images: s.images, ...(s.ai ? { summary: true } : {}), ...(s.tags ? { tags: true } : {}), props: s.props, nameTpl: s.name }
  const now = targetNow(url)
  if (!dest && now) return s.paired === 'append' ? { folder: parentOf(now), append: now, ...opts } : { folder: parentOf(now), link: now, ...opts }
  if (!dest) {
    const dir = inboxDir()
    await pairSite(url, null)
    noteClipDir(url, dir)
    return { folder: dir, pair: pairKey(url), ...opts }
  }
  const d = extPicked(url, title, dest, INBOX)
  return d ? pageDestPicked(url, d, opts) : { folder: parentOf(now!), link: now!, ...opts }
}

/**
 * Chrome 扩展程序记下的视频时刻进哪篇（同 settleNote，只是不弹问）：配了对的那篇；选了一篇就和它配对；
 * 不然在选的文件夹（默认收件箱）新建一篇，名字是视频标题、属性带 props（「视频: 网址」）
 */
export async function noteForExternal(url: string, name: string, dest: ExtDest, props?: Record<string, string>): Promise<string> {
  const d = extPicked(url, name, dest, inboxDir())
  if (!d) return targetNow(url)!
  if (d.kind === 'note') {
    await pairSite(url, d.path)
    noteClipDir(url, parentOf(d.path))
    return d.path
  }
  const m = await makeNote(url, d.dir, name, '', props)
  return m.path
}

/**
 * 整页剪好了：整页那篇配了对的界面这边先记上，左栏、记号重画；say 时底栏说一句（同 ⌘S 剪完，设计复审：剪完的反馈都在底栏）
 * 「已新建《X》 · 文件夹」带「查看」「撤回」（撤回是撤掉整页剪藏那一次提交：整页那篇、配对那篇末尾那一行一起）；extra：「 · 带了译文」这类半句
 */
export function pageClipped(path: string, dest: PageDest, o: { say?: boolean; extra?: string } = {}) {
  if (dest.pair) setPairNow(path, dest.pair)
  notesChanged()
  clipped(path)
  if (!host) return
  H().refresh()
  if (!o.say) return
  const said = dest.append ? t('已剪藏到《{title}》末尾', { title: titleOf(path) }) : t('已新建《{title}》 · {dir}', { title: titleOf(path), dir: dirText(parentOf(path)) })
  H().notice(said + (o.extra ?? ''), {
    act: { label: t('查看'), icon: 'eye', run: () => H().open(path) },
    undo: () =>
      void window.cnWeb.undoClip(path).then(
        () => {
          if (dest.pair) setPairNow(path, null)
          notesChanged()
          H().refresh()
          H().notice(t('已撤销'))
        },
        (e: unknown) => H().notice(errText(e)),
      ),
  })
}

/**
 * AI 剪（web_clip）去哪：整页照整页剪藏（pageDestAsk）；一段进配对的那篇（into）。没配对先弹选择框问（已定第 7 件选项 1）；取消是 null
 */
export async function aiClipDest(url: string, title: string, whole: boolean): Promise<(PageDest | { into: string }) | null> {
  if (!host) return null
  if (whole) return pageDestAsk(url, title, null)
  const n = await settleNote(url, null, clipFileName(title, url))
  return n ? { into: n.path } : null
}

/**
 * 小条上点了一颗（或按了它的键）：frame 是这个 webview 在窗口里的位置。
 * 讲解一下、翻译、引用、剪藏：还没定记到哪篇先问一句，这时网页上的小条和选区留着、弹层贴在小条下面（设计稿「第一次问记到哪」）；
 * 定了（或不用问）done(false) 让网页收起小条，取消了 done(true) 小条和选区照旧留着
 */
export async function onSel(sel: WebSel, frame: DOMRect, done: (keep: boolean) => void = () => {}) {
  const at = anchorOf(sel.bar, frame)
  let told = false
  const settle = (keep: boolean) => {
    if (told) return
    told = true
    done(keep)
  }
  try {
    if (sel.action === 'copy') {
      await copy(sel.text)
      return H().notice('已拷贝这段')
    }
    if (sel.action === 'settings') return H().openTranslateSettings()
    if (sel.action === 'target') {
      settle(false)
      return void (await pickTarget(sel.url, sel.title))
    }
    if (sel.action === 'clip') {
      const c = { text: sel.text, ...(sel.md ? { md: sel.md } : {}), url: sel.url, title: sel.title, ...(sel.head ? { head: sel.head } : {}) }
      // 还没配对先问（小菜单挂在小条下面，小条和选区留着）；取消了小条照旧留着
      const done = await clipSel(c, at)
      return settle(!done)
    }
    // 选中小条能自定义（task-26nz7）：⋯ 里「加一颗…」「小条设置…」，× 的小菜单，自己加的那颗
    const sample = { text: sel.md ?? sel.text, title: sel.title, url: sel.url, ...(sel.head ? { head: sel.head } : {}) }
    if (sel.action === 'add') return openBarSettings({ view: 'edit', sample })
    if (sel.action === 'barset') return openBarSettings({ view: 'list', sample })
    if (sel.action === 'mute-site') return await muteSiteOf(sel.url)
    if (sel.action === 'mute-all') return await muteAll()
    if (sel.action === 'cmd') {
      const c = cmdById(sel.cmd ?? '')
      if (!c) return H().notice(t('此命令已不存在'))
      const out = cmdOut(c)
      // 进哪段对话同引用（convoFor）；进这个网页自己那段、写进笔记的先定记到哪篇，只在 AI 栏答的不用问
      const to = H().readingDoc() ? null : convoFor(sel.url)
      if (out === 'note' && !H().readingDoc() && !(to && readSrc(to.key)) && !(await ensureAsk(sel.url, at, sel.title))) return settle(true)
      settle(false)
      return await runOwnWeb(sel, cmdText(c, sample), c.name, out, to)
    }
    // 进哪段对话：中间开着 PDF、HTML 的进它的 AI（照旧）；不然留过的、右栏正看着的那段（ai-web-stay.ts）；都不是进这个网页自己那段。
    // 进这个网页自己那段、普通对话（看文档、首页……）的先定记到哪篇：问答照网页的「记笔记」写进剪藏那篇（AiPanel 认带着网页引用的一问，webNoteTo）；
    // 进读 PDF 那一套的记进它自己的笔记
    const to = H().readingDoc() ? null : convoFor(sel.url)
    if (!H().readingDoc() && !(to && readSrc(to.key)) && !(await ensureAsk(sel.url, at, sel.title))) return settle(true)
    settle(false)
    if (sel.action === 'quote') return await quoteWeb(sel, at, to)
    // 讲解一下；译文小卡上点了「问 AI」（task-7g4l8）：这段引着、问的话里带上译文
    await askWeb(sel, at, sel.action === 'explain' ? '给我讲解一下' : trAskText(sel.tr ?? null), to)
  } catch (e) {
    H().notice(errText(e))
  } finally {
    settle(false)
  }
}

const webOf = (sel: WebSel) => ({ url: sel.url, title: sel.title || sel.url, text: sel.text, ...(sel.head ? { head: sel.head } : {}) })

/** 选中的这段带进读 PDF 那一套的一段对话（PDF、HTML 的）直接问，记进它的笔记（同网页上框着问，对上这一页） */
async function askReading(src: string, sel: WebSel, prompt: string) {
  await Reading.load(src)
  Reading.stage(src, { page: /\.pdf$/i.test(src) ? Reading.get(src).state.page : 0, quote: sel.md ?? sel.text, web: webOf(sel), direct: true })
  return Reading.send(src, prompt)
}

/**
 * 进别的一段对话（留过的、右栏正看着的，ai-web-stay.ts）：AI 那一格换到它；读 PDF 那一套的（PDF、HTML）照框着问那样进它，
 * 普通对话交给 AiPanel（引用放进输入框，讲解一下带着这块直接问）。prompt 不给是引用
 */
async function intoConvo(to: Convo, sel: WebSel, prompt?: string) {
  H().showAi()
  showConvo(to)
  const src = readSrc(to.key)
  if (!src) return feedConvo(to.key, quoteMat(sel), prompt)
  if (prompt) return askReading(src, sel, prompt)
  await Reading.load(src)
  Reading.addMaterial(src, quoteMat(sel))
}

/**
 * 按住 ⌘ 框的一块（截图）进别的一段对话（App 的 onWebBox 里 convoFor 定了 to）：这块图存进 pasted/ 成一块图材料，来源写那段上面的小标题；
 * 引用放进输入框，讲解一下、译文小卡上的「问 AI」带着它直接问。读 PDF 那一套的（PDF、HTML）照框着问那样进它
 */
export async function boxIntoConvo(to: Convo, box: { url: string; title: string; text?: string; head?: string; tr?: string }, png: Uint8Array, action: 'quote' | 'explain' | 'translate') {
  const prompt = action === 'quote' ? undefined : action === 'explain' ? '给我讲解一下' : trAskText(box.tr ?? null)
  H().showAi()
  showConvo(to)
  const web = { url: box.url, title: box.title || box.url, text: box.text ?? '', ...(box.head ? { head: box.head } : {}) }
  const src = readSrc(to.key)
  if (src && prompt) {
    await Reading.load(src)
    const url = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: 'image/png' }))
    Reading.stage(src, { page: /\.pdf$/i.test(src) ? Reading.get(src).state.page : 0, url, png, web, direct: true })
    return Reading.send(src, prompt)
  }
  const mat: Material = { kind: 'image', name: await window.cn.aiPaste(png, 'image/png'), src: backLabel(web), url: box.url }
  if (!src) return feedConvo(to.key, mat, prompt)
  await Reading.load(src)
  Reading.addMaterial(src, mat)
}

/** 讲解一下、译文小卡上的「问 AI」：选中的这段带进这个网页那一处的 AI 直接问（to：进别的一段对话） */
async function askWeb(sel: WebSel, at: PopAnchor, prompt: string, to: Convo | null = null) {
  const web = webOf(sel)
  const doc = H().readingDoc()
  if (doc) {
    // 中间开着 PDF、HTML：进它的 AI，记进它的笔记
    H().askIn(doc)
    return askReading(doc, sel, prompt)
  }
  if (to) return intoConvo(to, sel, prompt)
  if (!(await ensureAsk(sel.url, at, sel.title))) return
  const src = `web:${sel.url}`
  H().askIn(src)
  await Reading.load(src)
  Reading.setWebTitle(src, sel.title)
  Reading.stage(src, { page: 0, quote: sel.md ?? sel.text, web, direct: true })
  await Reading.send(src, prompt)
}

/**
 * 自己加的那颗：选中的这段带进这个网页那一处的 AI（中间开着 PDF、HTML 的进它的），照那颗的提示词问；
 * 写进笔记的答完一块 [!ai] 写进正在剪进去的那篇（块头写那颗的名字），只在 AI 栏答的不写
 */
async function runOwnWeb(sel: WebSel, prompt: string, name: string, out: 'note' | 'answer', to: Convo | null = null) {
  const web = webOf(sel)
  const extra = { cmd: name, ...(out === 'answer' ? { noNote: true as const } : {}) }
  const doc = H().readingDoc()
  // 进别的一段对话（to，同引用）：普通对话带着这段直接问那颗的提示词、答在那里；读 PDF 那一套的照下面进它
  const other = !doc && to ? readSrc(to.key) : null
  if (!doc && to) {
    H().showAi()
    showConvo(to)
    if (!other) return feedConvo(to.key, quoteMat(sel), prompt)
  }
  const src = doc ?? other ?? `web:${sel.url}`
  if (!to || doc) H().askIn(src)
  await Reading.load(src)
  if (!doc && !other) Reading.setWebTitle(src, sel.title)
  Reading.stage(src, { page: /\.pdf$/i.test(src) ? Reading.get(src).state.page : 0, quote: sel.md ?? sel.text, web, direct: true, ...extra })
  const sent = Reading.send(src, prompt)
  if (out === 'answer' && !other) H().notice(t('答在右栏 AI 里，没动笔记'), { act: { label: t('回网页'), icon: 'globe', run: () => H().showWeb() } })
  await sent
}

/** × 的小菜单「这个网站不弹」：记进库里的名单；底栏带撤回、改名单 */
async function muteSiteOf(url: string) {
  const site = siteKey(url)
  if (!site) return
  const undo = await updateBar((b) => muteSite(b, site, today()))
  H().notice(withKeys(t('{site} 不再弹出工具栏，选中文字后 {k:enter}、{k:quote-selection} 仍可用', { site })), { act: { label: t('编辑名单'), icon: 'list-selection', run: () => openBarSettings({ view: 'list', focus: 'sites' }) }, undo: () => void undo() })
}

/** × 的小菜单「哪里都不弹」：关掉总开关；底栏带撤回、在设置中开启 */
async function muteAll() {
  const undo = await updateBar((b) => ({ ...b, enabled: false }))
  H().notice(t('已在所有位置停止弹出工具栏'), { act: { label: t('在设置中开启'), icon: 'settings-gear', run: () => openBarSettings({ view: 'list', focus: 'on' }) }, undo: () => void undo() })
}

/** 引用的那一块：来源写那段上面的小标题「6.1.2.1 平移不变性 · zh.d2l.ai」，带网址（回到那一段） */
const quoteMat = (sel: WebSel): Material => ({ kind: 'quote', text: (sel.md ?? sel.text).trim().slice(0, 20_000), src: backLabel(sel), url: sel.url })

/** 引用：这段成为那一处 AI 输入框顶上的一块材料，光标进去（to：进别的一段对话） */
async function quoteWeb(sel: WebSel, at: PopAnchor, to: Convo | null = null) {
  const mat = quoteMat(sel)
  const doc = H().readingDoc()
  if (doc) {
    H().askIn(doc)
    return Reading.addMaterial(doc, mat)
  }
  if (to) return intoConvo(to, sel)
  if (!(await ensureAsk(sel.url, at, sel.title))) return
  const src = `web:${sel.url}`
  H().askIn(src)
  await Reading.load(src)
  Reading.setWebTitle(src, sel.title)
  Reading.addMaterial(src, mat)
}

// ---------------------------------------------------------------- 剪藏

/** 剪下来的一段写成什么：引文 + 「—— [小标题 · 书名](回到这一段的链接)」 */
/** 剪下来的写 md（公式 $…$、代码块，webview-md.ts）；回到这一段的链接照网页上看得到的字 */
export const clipMdOf = (c: Clip & { head?: string; md?: string }) => clipMarkdown(c.md ?? c.text, sourceLabel(c), fragmentUrl(c.url, c.text))
// 网页里选中的字拖进文档、白板：写成和点「剪藏」同一块（web/image-drop.ts）
setWebClipMd((c) => clipMdOf(c))

/**
 * 剪的一份：网页上选的一段字（md 现成），或网页上一张图（存进那篇的附件以后才有 md：图的相对路径看那篇在哪）。
 * ⌘S、右键「剪藏到…」、图的「剪藏到…」都走同一条路（剪藏去处重新设计第 8 节第 4 行）
 */
export interface Piece {
  url: string
  title: string
  /** 写进 path 的那几行 */
  md(path: string): Promise<string>
  /** 选的字：md 现成（新建那篇时和标题一次写好；查「这段已经剪过了」） */
  text?: string
  /** 剪完底栏那一句（剪藏小窗的截图、保存链接：「已截图到《X》」「已保存到《X》末尾」）；不给照剪一段说 */
  done?(title: string, cursor: boolean, paired: boolean): string
}

export const textPiece = (c: Clip & { head?: string; md?: string }): Piece => {
  const md = clipMdOf(c)
  return { url: c.url, title: c.title, text: md, md: async () => md }
}

/** 网页上的一张图：存进那篇的附件，写法同右键「剪进文档」的图（![图注](附件) + 来源一行回到那张图） */
const imgPiece = (img: WebImgInfo): Piece => ({
  url: img.url,
  title: img.title,
  async md(path) {
    const r = await saveImages(path, [asClip({ src: { kind: 'url', url: img.src }, alt: img.alt, web: img })], '\n\n')
    if (r.errors.length) throw new Error(r.errors[0])
    return r.md.join('\n\n')
  },
})

/**
 * 右键选字「剪进文档」：用户点明了要进文档，进中间开着的这篇光标处（不看配对，不配对；菜单只在中间开着能写的文档时有这一项）。
 * 写法同 ⌘S 剪进一篇：md、公式、来源带回到这一段的链接；底栏能撤回、能换一篇
 */
export async function clipIntoOpen(c: Clip & { head?: string }) {
  const center = H().center()
  if (!center) throw new Error(t('中栏未打开可编辑的文档'))
  return clipInto(textPiece(c), center)
}

/** 配对的那篇直接进；还没配对先问一次（at：小菜单挂在哪，没有就弹选择框），选了就配成一对。取消返回 false */
async function clipAuto(p: Piece, at: PopAnchor | null): Promise<boolean> {
  const to = targetNow(p.url)
  if (to) {
    await clipInto(p, to)
    return true
  }
  const d = await decide(p.url, at, clipFileName(p.title, p.url))
  if (!d) return false
  await clipChosen(p, d)
  return true
}

/** 不管配没配对都弹选择框（现在那篇打勾），选了就配成一对。取消返回 false */
async function clipPick(p: Piece): Promise<boolean> {
  const cur = targetNow(p.url)
  const d = await pick(p.url, clipFileName(p.title, p.url), { current: cur })
  if (!d) return false
  if (d.kind === 'note' && d.path === cur) await clipInto(p, d.path)
  else await clipChosen(p, d)
  return true
}

/** 剪藏小窗剪的一份（截图、保存链接、字幕全文，task-m73jf）：和 ⌘S 剪一段同一条路，配了直接进、没配先问。取消返回 false */
export const clipPiece = (p: Piece, at: PopAnchor | null) => clipAuto(p, at)

/** 剪一段（⌘S、小条「剪藏」、右键「剪藏到《…》」）：小条和选区在取消时留着 */
export const clipSel = (c: Clip & { head?: string; md?: string }, at: PopAnchor | null) => clipAuto(textPiece(c), at)

/** 右键选字「剪藏到…」 */
export const clipPicked = (c: Clip & { head?: string; md?: string }) => clipPick(textPiece(c))

/** 网页右键图「剪藏到《配对那篇》」（pick false：同 ⌘S，没配对先问）、「剪藏到…」（pick true：选择框） */
export const clipImg = (img: WebImgInfo, pickIt: boolean) => (pickIt ? clipPick(imgPiece(img)) : clipAuto(imgPiece(img), null))

/** 问过了：剪进选的那篇（和这个网站配成一对），或新建一篇（名字、文件夹照选的）；中间空着就把那篇打开。moved：底栏「换一篇」挪过来的 */
async function clipChosen(p: Piece, d: Picked, moved = false): Promise<string> {
  const open = H().centerEmpty()
  if (d.kind === 'note') {
    const undoPair = await pairSite(p.url, d.path)
    await clipInto(p, d.path, { undoPair, open, moved })
    return d.path
  }
  // 字：标题和那段一次写好（一次提交）；图：先建好那篇（图存进它的附件要它的路径），再接在末尾
  const made = await makeNote(p.url, d.dir, d.name, p.text ?? '')
  const md = p.text ?? (await p.md(made.path))
  if (!p.text) await put(made.path, md, false)
  afterClip(made.path, md)
  if (open) H().open(made.path)
  say(p, made.path, md, moved ? t('已切换到《{title}》', { title: titleOf(made.path) }) : t('已新建《{title}》 · {dir}', { title: titleOf(made.path), dir: dirText(d.dir) }), async () => (await made.undo(), true), !open)
  return made.path
}

/**
 * 那篇里已经剪过这一段（这一页剪的、引着的原文一样）：给那一块的 md（「跳到那一处」照它找）；没剪过是 null
 */
async function clippedBefore(path: string, md: string, url: string): Promise<string | null> {
  const mine = webEntries(md, url)[0]
  if (!mine) return null
  const text = await noteText(path)
  const hit = webEntries(text, url).find((e) => e.kind === 'clip' && e.quote === mine.quote)
  return hit ? text.split('\n').slice(hit.line, hit.keyAt + 1).join('\n') : null
}

/** 剪进了一篇：记下时间、活动，右栏笔记和网页上的记号重画，选择框「最近」的文件夹 */
function afterClip(path: string, md: string, url?: string) {
  void window.cn.logActivity('clip', path)
  noteTime(path, md)
  notesChanged()
  clipped(path)
  if (url) noteClipDir(url, parentOf(path))
}

/**
 * 剪进那篇（光标处或末尾），底栏说剪到了哪，带「查看」「换一篇」「撤回」。
 * o.undoPair：这一次顺手配上的对（底栏多写「· 已配对」，撤回一起解开）；o.open：剪完在中间打开那篇；
 * 同一段已经剪进这篇了：不写第二份，底栏「《X》里已有这段」带「查看」「再剪一份」（o.again：点了「再剪一份」，照写）
 */
async function clipInto(p: Piece, path: string, o: { undoPair?: () => Promise<void>; open?: boolean; again?: boolean; moved?: boolean } = {}) {
  const before = o.again || !p.text ? null : await clippedBefore(path, p.text, p.url)
  if (before !== null) {
    if (o.open) H().open(path)
    return H().notice(t('《{title}》中已有此段落', { title: titleOf(path) }), {
      act: { label: t('查看'), icon: 'eye', run: () => H().peek(path, before) },
      more: { label: t('再剪一份'), icon: 'add', run: () => void clipInto(p, path, { again: true }).catch((e: unknown) => H().notice(errText(e))) },
      ...(o.undoPair ? { undo: () => void o.undoPair!().then(() => H().notice(t('已撤销'))) } : {}),
    })
  }
  const md = await p.md(path)
  const wrote = await put(path, md, true)
  afterClip(path, md, p.url)
  if (o.open) H().open(path)
  const title = titleOf(path)
  const cursor = wrote.where === 'cursor'
  const text = o.moved
    ? t('已切换到《{title}》', { title })
    : p.done
      ? p.done(title, cursor, !!o.undoPair)
      : o.undoPair
      ? cursor
        ? t('剪藏到《{title}》光标处 · 已配对', { title })
        : t('剪藏到《{title}》末尾 · 已配对', { title })
      : cursor
        ? t('剪藏到《{title}》光标处', { title })
        : t('剪藏到《{title}》末尾', { title })
  say(p, path, md, text, async () => {
    if (!(await wrote.undo())) return false
    await o.undoPair?.()
    notesChanged()
    return true
  }, !cursor && !o.open)
}

/**
 * 剪完底栏那一句：「查看」（look：那篇不在中间看得见）、「换一篇」（这一段挪到别的一篇，以后剪进那篇）、「撤回」（这一次做的全撤：
 * 那段、这次新建的那篇、这次配上的对；undo 返回 false 是那段已经改过、没拿掉）
 */
function say(p: Piece, path: string, md: string, text: string, undo: () => Promise<boolean>, look: boolean) {
  const swap: NoticeAct = { label: t('更换笔记'), icon: 'arrow-swap', run: () => void moveClip(p, path, undo).catch((e: unknown) => H().notice(errText(e))) }
  const view: NoticeAct = { label: t('查看'), icon: 'eye', run: () => H().peek(path, md) }
  H().notice(text, {
    ...(look ? { act: view, more: swap } : { act: swap }),
    undo: () =>
      void undo().then(
        (ok) => H().notice(ok ? t('已撤销') : t('撤销失败：《{title}》中该段落已修改', { title: titleOf(path) })),
        (e: unknown) => H().notice(errText(e)),
      ),
  })
}

/**
 * 网页里的图剪进了一篇（拖进文档、右键「剪进文档」，网页图拖进对话）：和剪藏一样记下时间、活动，网页上那张图标「剪过」；
 * 拖进来不配对（剪藏去处：配对只在问过、明确选的时候变）
 */
if (typeof window !== 'undefined')
  window.addEventListener(WEB_IMG_CLIPPED, (e) => {
    const d = (e as CustomEvent<{ path: string; md: string; url: string }>).detail
    afterClip(d.path, d.md)
  })

/** 写进那篇：中间看得见这篇插在光标处（剪藏把光标交回那篇），不然接在末尾 */
/** under：课件桥那一步对应的地方（那一节末尾），不插在光标处 */
function put(path: string, md: string, clip: boolean, under?: string): Promise<Wrote> {
  const cursor = !under && path === H().center()
  return writeInto(path, md, { cursor, focus: clip && cursor, ...(under ? { under } : {}) })
}

/** 在网页那一处的 AI 输入框里回车（框一块以后、接着问）：还没配对先问一次（选择框）；取消返回 false（这一问不发） */
export const ensureBeforeSend = (url: string, title = '') => (host ? ensureAsk(url, composerAnchor(), title) : Promise.resolve(true))

/** 右栏 AI 输入框在哪（贴着它往上问） */
function composerAnchor(): PopAnchor {
  const r = document.querySelector('.reading-ai [data-composer]')?.getBoundingClientRect() ?? new DOMRect(innerWidth - 400, innerHeight - 160, 360, 120)
  return { left: r.left, top: r.top, bottom: r.top, right: r.right }
}

/** 底栏「换一篇」：选择框（现在那篇打勾），这一段从这篇拿掉（连同这次新建的那篇、配上的对）写进选的那篇，以后这个网站剪进它 */
async function moveClip(p: Piece, from: string, undo: () => Promise<boolean>) {
  const d = await pick(p.url, clipFileName(p.title, p.url), { current: from })
  if (!d || (d.kind === 'note' && d.path === from)) return
  if (!(await undo())) return H().notice(t('更换失败：《{title}》中该段落已修改', { title: titleOf(from) }))
  await clipChosen(p, d, true)
}

/**
 * 地址栏小牌「换一篇…」「新建笔记…」「选择笔记…」、小条「⋯ › 剪藏到…」、AI 栏「换一篇…」：换这个网站配对的那篇（选择框，现在那篇打勾）。
 * 以前剪的留在原来那篇；新建的那篇只有标题，中间空着就打开它。底栏能撤回。返回现在配对的那篇（取消是 null）
 */
export async function pickTarget(url: string, title = '', fresh = false): Promise<string | null> {
  const cur = targetNow(url)
  const d = await pick(url, clipFileName(title, url), { current: cur, fresh })
  if (!d) return null
  const back = (undo: () => Promise<unknown>) => () => void undo().then(() => H().notice(t('已撤销')), (e: unknown) => H().notice(errText(e)))
  if (d.kind === 'new') {
    const made = await makeNote(url, d.dir, d.name, '')
    if (H().centerEmpty()) H().open(made.path)
    H().notice(t('已新建《{title}》 · {dir}', { title: titleOf(made.path), dir: dirText(d.dir) }), { undo: back(made.undo) })
    return made.path
  }
  if (d.path === cur) return cur
  const undo = await pairSite(url, d.path)
  noteClipDir(url, parentOf(d.path))
  H().notice(t('已切换到《{title}》', { title: titleOf(d.path) }), { undo: back(undo) })
  return d.path
}

/** 地址栏小牌「解除配对」：这个网站和配对的那篇解开（以后剪时再问），底栏能撤回 */
export async function unpairSite(url: string) {
  const undo = await pairSite(url, null)
  H().notice(t('已解除配对'), { undo: () => void undo().then(() => H().notice(t('已撤销')), (e: unknown) => H().notice(errText(e))) })
}

// ---------------------------------------------------------------- 问完写进剪藏那篇

/**
 * 一问写进那篇本身（2026-11-24 偏好「剪藏和AI笔记同一篇」「一篇里混排舒服」）：网页、视频的问答写进剪藏那篇 / 「记到哪」那篇，
 * 看着的文档的问答写进它自己（AiPanel）。md 是主进程拼好的那几行（@cn/format renderAsk：问的那句、引用带回到网页那段的来源、图、AI 回答框）。
 * 中间看得见那篇时插在光标处，不然接在末尾（同剪藏，write.ts）；一问一次提交；写在末尾时底栏说一句，带「在笔记里看」
 */
export async function writeAskInto(note: string, md: string, o: { files: string[]; subject: string; under?: string }): Promise<void> {
  const wrote = await put(note, md.trimEnd(), false, o.under)
  noteTime(note, md)
  notesChanged()
  const title = titleOf(note)
  const q = o.subject.replace(/\s+/g, ' ').trim()
  // 不翻：提交说明（写进 Git）
  await window.cnReading.commit([note, ...o.files], `笔记：${title} · ${[...q].length > 40 ? [...q].slice(0, 40).join('') + '…' : q}`)
  if (!host) return
  H().refresh()
  // 课件桥那一问（under）的提示由读 PDF 那边说（带撤销）
  if (wrote.where === 'end' && !o.under) H().notice(t('记进《{title}》末尾', { title }), H().notesShown() ? undefined : { act: { label: t('在笔记中查看'), icon: 'note', run: () => H().showNote(note, md.split('\n')[0]) } })
}

// 记了一问、撤回了一问：右栏「笔记」那几条重读
if (typeof window !== "undefined") window.addEventListener(Reading.NOTE_WRITTEN, () => notesChanged())

/** 「已记进《…》」点了：在那篇里定位到这一问，右栏网页不换（以前走通用的打开笔记，配对的网页跟着跳回书的开头） */
export function showAskIn(path: string, msg: number) {
  H().showAsk(path, msg)
}

/** 库里的笔记（md 的路径）：剪藏小窗「这个网站」认 [[…]] 指的是哪篇 */
export const notesNow = (): readonly string[] => (host ? H().notes() : [])

/** 右栏「笔记」标签：打开、翻到这一篇来自这个网页的几条（剪藏小窗「这个网站」右边的箭头） */
export const showWebNotes = (path: string, key?: string) => H().showNote(path, key)

/** 中间打开那篇、那几行滚到当中亮一下（剪藏小窗「这个网站」里点一条） */
export const peekNote = (path: string, md: string) => H().peek(path, md)

/**
 * 网页、视频那一处写进哪篇：网页是配成一对的剪藏那篇（还没定就贴着 AI 输入框问一句；选了「这次只问，不记」= 把网页的「记笔记」关掉），
 * 视频由视频那边定（video/note-parent.ts）
 */
Reading.setNoteParents({
  now: (kind, url) => (kind === 'web' ? (host ? targetNow(url) : null) : videoParentNow(url)),
  async ask(kind, url, title) {
    if (kind === 'video') return videoParent(url, title)
    if (!host) return null
    if (!targetNow(url) && !(await ensureAsk(url, composerAnchor(), title))) return null
    return targetNow(url)
  },
  put: (note, md, o) => writeAskInto(note, md, o),
})

/**
 * 别的一段对话（看文档、首页……，AiPanel）里问的带着网页上引的一段：网页的「记笔记」开着、这个网页定了记进哪篇时，这一问写进那篇
 * （偏好「引用留在当前对话」以后，引用进了右栏正开着的那段对话，以前就不记了：原因见 ai-web-stay.ts）
 */
export function webNoteTo(url: string): string | null {
  if (!host || !/^https?:/i.test(url) || !noteSwitchNow('web').main) return null
  return targetNow(url)
}
