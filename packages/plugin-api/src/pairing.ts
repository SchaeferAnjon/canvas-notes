/**
 * 网页配对的笔记（A 线，task-ubzwo）：一个网站（或一页、一个视频）配一篇笔记，剪藏、AI 问答、记下这一刻都进这一篇。
 * 配对存在那篇笔记的属性里（read-along），软件和插件看的是同一份。
 * - chrome.canvasNotes.pairing 多两样：pair（配上：这个网页配哪一篇）、unpair（拆开）；
 * - 受信任的插件在窗口里拿 ctx.pairing（配对的那篇、换一篇或新建、打开、这个网站剪过的几条）和 ctx.clip（剪进配对的那篇：整页、一段、截图、链接，和 ⌘S、⇧⌘S 同一条路）；
 *   去处别处已经选好的（官方 Chrome 扩展程序的小窗里选的）用 pieceTo、pageTo，不再问。
 */
import type { ComponentType } from 'react'
import type { NoteRef, WriteResult } from './api'

declare module './api' {
  interface PairingApi {
    /** 配上：这个网页配到库里这一篇（notes.write）；整个网站还是只这一页照剪藏设置「新配对的范围」，那篇原来配的网站换成这个，别的配了这个网站的解开 */
    pair(url: string, path: string): Promise<WriteResult & { note: NoteRef }>
    /** 拆开这个网页的配对（notes.write）；本来没配是 null，拆开了回原来配的那一篇 */
    unpair(url: string): Promise<WriteResult | null>
  }
}

/** 小窗「这个网站」那几条：从配对那篇里认回来的（剪的一段、截图、链接、整页剪藏那篇、字幕全文、视频的时刻） */
export interface SiteItem {
  kind: 'page' | 'clip' | 'shot' | 'link' | 'subs' | 'moment'
  title: string
  /** 什么时候剪的；不知道是 null */
  at: number | null
  /** 点了打开哪篇 */
  path: string
  /** 在 path 里亮哪几行；整页那篇是 null */
  md: string | null
  /** 整页剪藏那篇的来源 */
  source?: string
  t?: number
}

/** 受信任的插件在窗口里拿到的网页配对（ctx.pairing） */
export interface AppPairing {
  /** hook：配对、读到哪、配对那篇里的东西变了就重画 */
  use(): void
  /** 这个网页配的那一篇（库里的路径）；没配是 null */
  target(url: string): string | null
  /** 所有配对：[那篇, 配的网址]（hook） */
  usePairs(): [string, string][]
  /** 这一篇配的网址；没配是 null */
  book(note: string): string | null
  /** 配的是整个网站（不是只这一页） */
  wholeSite(book: string): boolean
  /** 读到哪：这个网站上次读到的那一段的小标题；没记着是 null */
  readAt(book: string): string | null
  /** 配上：选一篇（fresh：新建一篇）配给这个网页，弹软件的选笔记框 */
  pick(url: string, title: string, fresh: boolean): Promise<string | null>
  /** 在中间打开这一篇（照剪藏设置，网页跟着回到上次读到的地方） */
  open(path: string): void
  /** 右栏「笔记」里看这一篇 */
  showNotes(path: string): void
  /** 打开这一篇并亮出这几行 */
  peek(path: string, md: string): void
  /** 库里所有笔记 */
  notes(): readonly string[]
  /** 这个网站剪过的（最多三条，新的在上）和这一页整页剪过没有（hook） */
  useSiteHistory(page: { url: string; wcId: number } | null, note: string | null): { items: SiteItem[]; clipped: SiteItem | null }
  /** 配对那一行的 ⌄ 菜单（打开、换一篇、新建、拆开、范围），和网页栏别处同一个 */
  Menu: ComponentType<{ anchor: HTMLElement; url?: string; title?: string; note: string | null; onClose(): void; align?: 'end' }>
}

/** 剪进配对那篇的一块 */
export interface ClipPiece {
  url: string
  title: string
  /** 写进 path 的那几行 */
  md(path: string): Promise<string>
  /** 剪完底栏那一句（「已截图到《X》」）；不给照剪一段说。cursor：插在中间开着那篇的光标处；paired：进的是配对的那篇 */
  done?(title: string, cursor: boolean, paired: boolean): string
}

/**
 * 去处已经选好了、不再问（Chrome 扩展程序的小窗里选的）：库里一篇（和这个网站配成一对）、一个文件夹（在里面新建一篇和网站配成一对）；
 * null 是照配对的那篇，没配对放进收件箱
 */
export type ClipTo = { note: string } | { dir: string } | null

/** 别处抽好正文的一页（Chrome 里用同一份抽正文的代码抽的） */
export interface ExtractedPage {
  url: string
  title: string
  markdown: string
  byline?: string
  published?: string
}

/** 受信任的插件在窗口里拿到的剪藏（ctx.clip）：剪进这个网站配对的那篇，没配对先问（问的小菜单挂在 at 下面），底栏能撤销 */
export interface AppClip {
  /** 整页剪藏这一页（和 ⇧⌘S、⋯ 里「剪藏这一页」同一份） */
  page(page: { url: string; title: string; wcId?: number }, at?: Element | null): Promise<void>
  /** 剪一块进去 */
  piece(p: ClipPiece, at?: Element | null): Promise<void>
  /** 剪进选好的去处（不问）；回剪进的那篇 */
  pieceTo(p: ClipPiece, to: ClipTo): Promise<string>
  /** 整页剪藏别处抽好正文的一页，去处选好了不问；写法照剪藏设置（图片、AI 摘要、属性、名字），底栏能撤销；回整页那篇 */
  pageTo(page: ExtractedPage, to: ClipTo): Promise<string>
  /** 选中的一段那一块（和 ⌘S 剪的写法一样）：md 是网页里转好的 Markdown，head 是它上面最近的小标题；note 给了是划线，下面接一句想法 */
  textPiece(c: { url: string; title: string; text: string; md?: string; head?: string; note?: string }): ClipPiece
  /** 截下来的一张图那一块：存进那篇的附件、插在末尾，下面一行来源 */
  shotPiece(page: { url: string; title: string }, bytes: Uint8Array, type: string): ClipPiece
  /** 正在剪的那一种（大按钮转圈）；没在剪是 null */
  busy(): string | null
  useBusy(): string | null
  /** 剪的时候记着在剪（同时只剪一样），剪完清掉 */
  withBusy(kind: string, fn: () => Promise<void>): Promise<void>
  /** 这次打开软件以来整页剪过这一页：剪进的那篇、什么时候 */
  clippedAt(url: string): { path: string; at: number } | null
  /** 存一张图进库里的附件（note：跟着这一篇放） */
  saveImage(src: { kind: 'url'; url: string }, name: string, opts: { note: string }): Promise<{ path: string }>
  /** 截右栏网页里的一块（网页里的 CSS 像素） */
  capture(wcId: number, rect: { x: number; y: number; w: number; h: number }): Promise<Uint8Array>
  /** 出错了在底栏说一句 */
  error(e: unknown): void
}

declare module './app' {
  interface AppContext {
    pairing: AppPairing
    clip: AppClip
  }
}
