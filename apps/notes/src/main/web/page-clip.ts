/**
 * 整页剪藏：右栏开着的网页，在网页的预加载里用 Readability 抽正文、Turndown 转成 md，
 * 这里拼成一篇笔记（属性照剪藏设置里勾的）。
 */
import { ipcMain, type WebContents } from 'electron'
import { relativeLink } from '@cn/format'
import { mdUrl } from '../../shared/layout'
import { type ClipHead, clipPageText, DEFAULT_PROPS } from '../../../plugins/clip/shared'

export interface ExtractedPage {
  url: string
  title: string
  byline?: string
  /** 发布日期（网页的 article:published_time、Readability 认的） */
  published?: string
  markdown: string
}

let seq = 0
const waiting = new Map<number, { wc: WebContents; resolve(p: ExtractedPage): void; reject(e: Error): void; timer: NodeJS.Timeout }>()

/** 网页预加载抽完正文发回来；要在 app ready 后调一次 */
export function listenForExtracts() {
  ipcMain.on('cn:extracted', (e, id: unknown, page: unknown, error: unknown) => {
    const w = typeof id === 'number' ? waiting.get(id) : undefined
    // 只认发请求的那个网页回的话
    if (!w || w.wc.id !== e.sender.id) return
    waiting.delete(id as number)
    clearTimeout(w.timer)
    if (typeof error === 'string') return w.reject(new Error(error))
    const p = page as Partial<ExtractedPage> | null
    if (!p || typeof p.markdown !== 'string' || typeof p.url !== 'string' || typeof p.title !== 'string') return w.reject(new Error('网页正文抽不出来'))
    w.resolve({ url: p.url, title: p.title, markdown: p.markdown, ...(typeof p.byline === 'string' && p.byline ? { byline: p.byline.slice(0, 200) } : {}), ...(typeof p.published === 'string' && p.published ? { published: p.published.slice(0, 40) } : {}) })
  })
}

export function extractPage(wc: WebContents): Promise<ExtractedPage> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      reject(new Error('网页响应超时，未剪藏'))
    }, 20_000)
    waiting.set(id, { wc, resolve, reject, timer })
    wc.send('cn:extract', id)
  })
}

export { clipFileName } from '../../shared/web-link'

/** 整页剪藏那篇的字（属性照剪藏设置里勾的、AI 摘要、来源行、正文）：和设置页「笔记开头和来源」的预览同一份（shared/plugins/clip.ts） */
export function pageClipText(page: ExtractedPage, stamp: string, head: Omit<ClipHead, 'stamp'> = { props: DEFAULT_PROPS }): string {
  return clipPageText(page, { ...head, stamp }, mdUrl)
}

/** 套着链接的图 `[![说明](图)](网址)`：只留图（维基百科的图都链到「File:」页，留着在文档里画不成图） */
const LINKED_IMAGE = /\[(!\[[^\]\n]*\]\([^)\s]+\))\]\([^)\s]+\)/g
const WEB_IMAGE = /(!\[[^\]\n]*\]\()(https?:\/\/[^)\s]+)\)/g

/**
 * 整页剪藏的正文里网上的图存进这篇的附件文件夹，正文改成相对路径（第 8 轮：网页的图以后打不开、离线看不到）。
 * save 把一张图存进库、返回库里的路径；存不下的（下载失败、不是图、过了 deadline 还没轮到的）留网址，文档里照样显示网上的图。
 * 同一张图只存一次；一次最多 max 张，4 张一起下。
 */
export async function localizeImages(
  text: string,
  notePath: string,
  save: (url: string) => Promise<string>,
  opts: { max?: number; deadline?: number } = {},
): Promise<{ text: string; files: string[] }> {
  const max = opts.max ?? 60
  const deadline = opts.deadline ?? Date.now() + 25_000
  const unwrapped = text.replace(LINKED_IMAGE, '$1')
  const urls = [...new Set([...unwrapped.matchAll(WEB_IMAGE)].map((m) => m[2]!))].slice(0, max)
  const saved = new Map<string, string>()
  let next = 0
  const worker = async () => {
    while (next < urls.length && Date.now() < deadline) {
      const url = urls[next++]!
      try {
        saved.set(url, await save(url))
      } catch {
        // 存不下的留网址：文档里照样显示网上的图
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, urls.length) }, worker))
  if (!saved.size) return { text, files: [] }
  const out = unwrapped.replace(WEB_IMAGE, (all, head: string, url: string) => {
    const p = saved.get(url)
    return p ? `${head}${mdUrl(relativeLink(notePath, p))})` : all
  })
  return { text: out, files: [...new Set(saved.values())] }
}
