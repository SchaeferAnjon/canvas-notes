/**
 * 「这一页对应哪篇」（task-katl3）：地址框的配对小牌、剪藏小窗、网页上的记号、官方 Chrome 扩展程序「这页记过没有」都问这一处。
 * 两样都算：和这个网站（视频网站是这个视频）配成一对的那篇（笔记属性 read-along），和剪藏来的（属性 source 是这一页的）。
 * 纯函数：界面（renderer/web-notes）、主进程（main/chrome-ext）都用。
 */
import { inBook } from './read-along'
import { videoOf } from './video'
import type { WebEntry } from './web-notes'

/**
 * 这个网址算哪几篇配的（pairs：笔记路径 → read-along 的值）：视频网站只认配了这个视频的（同一个视频换了写法、带时间也认；
 * 以前整个视频网站配的那篇不算）；别的网站是配了这个网站（或这一页）的
 */
export function pairedFor(url: string, pairs: Iterable<readonly [string, string]>): string[] {
  const v = videoOf(url)
  const all = [...pairs]
  if (!v) return all.filter(([, book]) => inBook(book, url)).map(([p]) => p)
  return all.filter(([, book]) => videoOf(book)?.key === v.key).map(([p]) => p)
}

/** 这一页对应的几篇：配对的在前，剪藏来的（source 是这一页）在后，不重复 */
export function pageNotes(url: string, pairs: Iterable<readonly [string, string]>, clipped: readonly string[]): string[] {
  return [...new Set([...pairedFor(url, pairs), ...clipped])]
}

/** 网页上要标出的一段（preload/webview-marks.ts 认的样子）：id 点了报回来认是哪一条 */
export interface PageMark {
  id: string
  quote: string
  text: string
  img?: true
}

/** 笔记里来自这一页的一条（webEntries）在网页上怎么标 */
export const markOf = (e: WebEntry, id: string): PageMark => ({ id, quote: e.quote, text: e.text, ...(e.img ? { img: true as const } : {}) })
