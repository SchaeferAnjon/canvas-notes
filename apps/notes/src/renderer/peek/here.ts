/**
 * 链接指着的就是中间正开着的那篇（task-rl73y，用户报：中间开着《SVM 大白话讲解.html》，右栏 AI 回答里「第 3 步」指着它，
 * ⌘ 悬停弹出一张空卡盖住回答）：
 * - ⌘ 悬停：那一段在中间看得见，就闪一下、不弹浮窗（不滚）；不在屏上，就照旧弹浮窗给你看那一段，不挪正在读的位置
 *   （交付页「要你定的事」第 1 件，先照推荐的选项 3 做，2026-12-12 调度定）；
 * - 单点：中间滚到那一段再闪（不开新标签）：笔记照 ⌘点打开时那样（标题停在最上方、几行滚到当中，goto-line.ts），
 *   PDF 照跳到段（那段上沿停在上方三分之一，PdfTab），HTML 那一段的顶停在上方三分之一（html-nav.ts）。
 * 「正开着」= 中间栏看得见的那个标签（section.pane 没藏起来）是这一篇；链接本身就在这篇里（文档里的 [[#标题]]）的照旧弹浮窗。
 * 指着的那一处没写（光一个文件名、HTML 里找不到链接文字）：什么都不做。
 */
import { anchorLines, type CiteAnchor } from '@cn/format'
import { type Found, openCite } from '../cite'
import { flashRange } from '../insert-flash'
import { NoteDoc } from '../note-doc'
import * as Reading from '../reading/store'
import { htmlNav, htmlNavAsk, htmlSpot } from '../reading/html-frame'

/** 悬停的结果：shown 闪了；hidden 那一段不在屏上（该弹浮窗）；none 没有可指的那一处，什么都不做 */
export type HoverResult = 'shown' | 'hidden' | 'none'
type Here = { pane: HTMLElement; hover(): Promise<HoverResult>; click(): void }

/** 中间栏看得见的那个标签，是 path 这一篇（sel 认是哪种标签） */
const shownPane = (sel: string, path: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((p) => p.dataset.path === path && p.getClientRects().length > 0) ?? null

/** top–bottom 这一截在 box 里露出来（至少 8 像素） */
const inView = (top: number, bottom: number, box: DOMRect) => top < box.bottom - 8 && bottom > box.top + 8

function noteHere(path: string, anchor: CiteAnchor | undefined, c: Found, label: string): Here | null {
  if (!/\.md$/i.test(path)) return null
  const pane = shownPane('section.pane[data-path]', path)
  if (!pane) return null
  const doc = [...NoteDoc.open].find((d) => d.path === path && pane.contains(d.view.dom) && d.view.dom.getClientRects().length > 0)
  // 这一篇开着但不是文档样子（白板、思维导图、任务界面）：当不是正开着，照旧弹
  if (!doc) return null
  return {
    pane,
    async hover() {
      const r = anchor ? anchorLines(doc.view.state.doc.toString(), anchor) : null
      if (!r) return 'none'
      const view = doc.view
      const d = view.state.doc
      const a = d.line(Math.min(Math.max(1, r.from), d.lines))
      const b = d.line(Math.min(Math.max(r.from, r.to), d.lines))
      // 只画了看得见的那一截：不在画出来的那截里的当然不在屏上
      const top = view.coordsAtPos(a.from)
      const bottom = view.coordsAtPos(b.to)
      const box = pane.getBoundingClientRect()
      if (!top && !bottom) return 'hidden'
      if (!inView(top?.top ?? box.top, bottom?.bottom ?? box.bottom, box)) return 'hidden'
      flashRange(view, { from: a.from, to: b.to })
      return 'shown'
    },
    click() {
      if (anchor) openCite(c, 'open', label)
    },
  }
}

/** PDF 那一页（有框的是那一块）在中间露出来：框看得见；没框的那一页露出至少三分之一屏（引的那句多半在里面） */
function pdfShown(pane: HTMLElement, page: number, rect?: readonly number[]): boolean {
  const view = pane.querySelector<HTMLElement>('[data-testid="pdf-view"]')
  const el = pane.querySelector<HTMLElement>(`.pdfpage[data-page="${page}"]`)
  if (!view || !el) return false
  const box = view.getBoundingClientRect()
  const p = el.getBoundingClientRect()
  if (rect) return inView(p.top + rect[1]! * p.height, p.top + (rect[1]! + rect[3]!) * p.height, box)
  const seen = Math.min(p.bottom, box.bottom) - Math.max(p.top, box.top)
  return seen >= Math.min(p.height, box.height) / 3
}

/** 链接指的是不是中间正开着的那篇；是的话给悬停、单点各做什么。src：链接（它就在这篇里的不算） */
export function hereOf(c: Found, label: string, src: HTMLElement): Here | null {
  const here = ((): Here | null => {
    switch (c.kind) {
      case 'note':
        return noteHere(c.path, c.anchor, c, label)
      case 'todo':
        return noteHere(c.path, { line: c.line, end: c.line }, c, label)
      case 'pdf': {
        const pane = shownPane('section.pdfpane[data-path]', c.path)
        if (!pane) return null
        const { path, page, rect, text } = c
        return {
          pane,
          async hover() {
            if (!page) return 'none'
            if (!pdfShown(pane, page, rect)) return 'hidden'
            Reading.jumpTo(path, page, rect, text, true)
            return 'shown'
          },
          click: () => page && Reading.jumpTo(path, page, rect, text),
        }
      }
      case 'file': {
        if (!/\.html?$/i.test(c.path)) return null
        const pane = shownPane('section.htmlpane[data-path]', c.path)
        // 梦游分支上的那份（cn-file://dream/）不算库里这一篇
        const frame = pane?.querySelector<HTMLIFrameElement>('iframe[src^="cn-file://vault/"]')
        if (!pane || !frame) return null
        const spot = htmlSpot(c.path, c.hash, label)
        return {
          pane,
          async hover() {
            if (!spot) return 'none'
            const r = await htmlNavAsk(frame, spot, { place: 'none', flash: 'blink', ifShown: true })
            return r === 'miss' ? 'none' : r
          },
          click: () => spot && htmlNav(frame, spot, { place: 'third', flash: 'blink' }),
        }
      }
      default:
        return null
    }
  })()
  return here && !here.pane.contains(src) ? here : null
}
