/**
 * 主进程替 AI 来问界面的事：现在看的是什么、编辑器里的字和光标、打开右栏网页、白板上卡片量出来多大。
 * 这些只有界面拿得到；主进程发 ai:call，这里做完用 aiReply 回。
 */
import { aiClipDest, pairSite, targetNow } from './web-notes/flow'
import { useEffect, useRef } from 'react'
import type { AgentContext, BridgeOp } from '../shared/agent'
import type { NoteFile } from '../shared/api'
import { INBOX, titleOf } from '../shared/layout'
import { folderCount } from './ai-place'
import { spotRange } from './ai-spot'
import { noteEdit } from './ai-edits'
import { recentFiles, vaultFiles } from './files/store'
import { NoteDoc, type ViewMode } from './note-doc'
import type { Tab } from './tabs'
import type { WebSeen } from '../shared/web-pages'
import { wcOf } from './web/web-pages'
import * as R from './reading/store'
import { ipcOn } from './crash/ipc'
import { setAtNotes } from './at-items'

export interface BridgeState {
  tab: Tab | null
  mode: ViewMode
  doc: NoteDoc | null
  notes: NoteFile[]
  webOpen: boolean
  webUrl: string | null
  /** 在右栏打开网址（右栏没开就打开） */
  openWeb(url: string): void
  /** 在中间栏开一个宽网页标签（AI 给了 page=center、中间还没有网页时） */
  openWide(url: string): void
  /** AI 能操纵的网页（右栏、中间栏、分屏的那一格），默认的标着（shared/web-pages.ts） */
  webPages(): WebSeen[]
  /** 右栏网页在 AI 后面看不见时，它那一组现在多大（AI 动手时照这个大小给网页排版） */
  webBox(): { w: number; h: number } | null
  /** AI 要把这篇 / 这个文件夹删到废纸篓：开着的标签先关（编辑器接着存字会把删掉的建回来） */
  closeUnder(path: string): void
  /** AI 改了名、挪了地方（一篇或一个文件夹）：开着的标签、编辑器跟到新路径 */
  retarget(from: string, to: string): void
}

/** 中间开着的 PDF 翻到哪一页（读进来了才知道）：看着别处那段对话问时 AI 知道指的是哪一页（偏好「AI 看得到跟着眼前文档」）。给 AI 的，不翻 */
function pdfPage(path: string): string {
  const r = R.get(path)
  if (!r.pages) return ''
  return `，正翻到第${r.seePage || r.state.page}页（共${r.pages}页）` // 不翻：给 AI 的上下文
}

/** 交给 AI 的「现在看的是什么」：标签名是给 AI 看的，不翻 */
export function contextOf(s: BridgeState, mentions: string[] = []): AgentContext {
  const t = s.tab
  const tab: AgentContext['tab'] =
    !t
      ? { type: 'none', title: '没有打开的标签' } // 不翻：给 AI 的上下文
      : t.type === 'note'
        ? { type: 'note', title: titleOf(t.path), path: t.path, mode: s.mode, board: !!s.notes.find((n) => n.path === t.path)?.board }
        : t.type === 'inbox'
          ? { type: 'inbox', title: INBOX }
          : t.type === 'home'
            ? { type: 'home', title: '首页' } // 不翻
            : t.type === 'web'
              ? { type: 'none', title: `中间栏的网页：${t.title || t.url}` } // 不翻
              : t.type === 'pdf'
                ? { type: 'none', title: `PDF：${t.path}${pdfPage(t.path)}` }
              : t.type === 'html'
                ? { type: 'none', title: `HTML：${t.path}` }
              : t.type === 'webread'
                ? { type: 'none', title: `阅读视图：${t.title}（${t.url}）` } // 不翻
              : t.type === 'recent'
                ? { type: 'none', title: '最近' } // 不翻
                : t.type === 'archive'
                  ? { type: 'none', title: '归档' } // 不翻
                  : t.type === 'folder' || t.type === 'flist'
                    ? { type: 'folder', title: t.folder.split('/').pop() || t.folder, path: t.folder, count: folderCount(t.folder, vaultFiles()) }
                    : t.type === 'diff'
                      ? { type: 'none', title: `对比：${t.title}` } // 不翻
                      : t.type === 'oldimages'
                        ? { type: 'none', title: '梦游预览 · 移动旧图' } // 不翻
                      : t.type === 'trash'
                        ? { type: 'none', title: '最近删除' } // 不翻
                      : t.type === 'todo'
                        ? { type: 'none', title: '待办首页' } // 不翻
                      : t.type === 'calendar'
                        ? { type: 'none', title: '日历' } // 不翻
                      : t.type === 'growth'
                        ? { type: 'none', title: '生长图' } // 不翻
                      : t.type === 'timeline'
                        ? { type: 'none', title: `时间线 · ${t.name}` } // 不翻
                      : { type: 'topic', title: `素材 / ${t.topic}` } // 不翻
  const pages = s.webPages()
  const ctx: AgentContext = { tab, web: { open: s.webOpen, url: s.webUrl, ...(pages.length ? { pages } : {}) } }
  const d = s.doc
  if (d && t?.type === 'note' && d.path === t.path && s.mode !== 'board') {
    const sel = d.view.state.selection.main
    const text = d.view.state.sliceDoc(sel.from, sel.to).trim()
    if (text) ctx.selection = text.length > 2000 ? text.slice(0, 2000) + '…' : text
  }
  if (mentions.length) ctx.mentions = mentions
  const recent = recentFiles()
  if (recent.length) ctx.recent = recent
  return ctx
}

/** 当前文档的编辑器；路径对不上（用户中途换了标签）就不动。出错的话是回给 AI 的工具结果，不翻 */
function docFor(s: BridgeState, path?: string): NoteDoc {
  const d = s.doc
  if (!d || s.tab?.type !== 'note' || d.path !== s.tab.path || s.mode === 'board') throw new Error('现在打开的不是文档') // 不翻：回给 AI
  if (path && d.path !== path) throw new Error(`用户换到了别的标签（现在是 ${d.path}），这次没改`) // 不翻：回给 AI
  if (d.readOnly) throw new Error('这篇只能只读打开，不能改') // 不翻：回给 AI
  return d
}

/** 白板在屏幕上时，量每张卡和每一列多大（按白板上的像素，不受缩放影响） */
function measure(path: string): Record<string, { w: number; h: number }> {
  const pane = [...document.querySelectorAll<HTMLElement>('.pane:not([hidden])')].find((p) => p.dataset.path === path)
  const board = pane?.querySelector<HTMLElement>('[data-testid="board"]')
  if (!board) return {}
  const out: Record<string, { w: number; h: number }> = {}
  for (const el of board.querySelectorAll<HTMLElement>('.bcard[data-id], .bcol[data-id]')) {
    const r = el.getBoundingClientRect()
    const scale = el.offsetWidth ? r.width / el.offsetWidth : 1
    out[el.dataset.id!] = { w: Math.round(r.width / scale), h: Math.round(r.height / scale) }
  }
  return out
}

/** 这一篇的白板（真白板或文档切成的白板）现在在不在屏幕上：AI 动手时在才画指针、一步步放慢（DESIGN.v3 2.3） */
function onScreen(path: string): boolean {
  const pane = [...document.querySelectorAll<HTMLElement>('.pane:not([hidden])')].find((p) => p.dataset.path === path)
  return !!pane?.querySelector('[data-testid="board"], [data-testid="doc-board"]')
}

/** 软件现在的强调色（网页里的 AI 指针、剪下的竖线跟着主题） */
function accent(): { acc: string; accBg: string; accOn: string; ring: string } {
  const cs = getComputedStyle(document.documentElement)
  const v = (k: string) => cs.getPropertyValue(k).trim()
  return { acc: v('--acc'), accBg: v('--acc-bg') || v('--acc'), accOn: v('--acc-on') || '#fff', ring: v('--acc-ring') }
}

async function handle(s: BridgeState, op: BridgeOp, arg: unknown): Promise<unknown> {
  switch (op) {
    case 'onScreen':
      return onScreen(String(arg))
    case 'accent':
      return accent()
    case 'saveAll':
      return NoteDoc.saveAll()
    case 'context':
      return contextOf(s)
    case 'openWeb':
      if (!s.tab) throw new Error('先打开一个标签，网页跟着标签走') // 不翻：回给 AI
      s.openWeb(String(arg))
      return null
    case 'openWide':
      s.openWide(String(arg))
      return null
    case 'webPages':
      // 交给主进程时填上每一页的 webContents 编号（主进程按它找到那一页）
      return s.webPages().map((p) => {
        const box = p.shown ? null : s.webBox()
        return { ...p, ...(wcOf(p.key) !== undefined ? { wc: wcOf(p.key) } : {}), ...(box ? { size: box } : {}) }
      })
    case 'measure':
      return measure(String(arg))
    case 'closeTabs':
      s.closeUnder(String(arg))
      return null
    case 'moved': {
      const { from, to } = arg as { from: string; to: string }
      NoteDoc.follow(from, to)
      s.retarget(from, to)
      return null
    }
    // AI 剪网页（web_clip）去哪：配对的那篇；没配对先弹选择框问用户（取消是 null，AI 那边说用户没选）
    case 'pairSite': {
      // 插件的 pairing.pair / unpair（main/plugin-api/more.ts）：和剪藏小窗里配上、解除配对同一套；回原来配的那一篇
      const { url, path } = arg as { url: string; path: string | null }
      const had = targetNow(String(url))
      await pairSite(String(url), typeof path === 'string' ? path : null)
      return had
    }
    case 'clipDest': {
      const { url, title, whole } = arg as { url: string; title: string; whole: boolean }
      return aiClipDest(String(url), String(title ?? ''), whole === true)
    }
    case 'docRead': {
      const d = docFor(s)
      const sel = d.view.state.selection.main
      return { path: d.path, text: d.text, selection: d.view.state.sliceDoc(sel.from, sel.to) }
    }
    case 'docInsert': {
      const { path, text, turn } = arg as { path: string; text: string; turn?: number }
      const d = docFor(s, path)
      d.insertAtCursor(text.replace(/\n+$/, ''), { focus: false, ai: turn })
      await d.save()
      return null
    }
    case 'docReplace': {
      const { path, text, turn } = arg as { path: string; text: string; turn?: number }
      const d = docFor(s, path)
      const sel = d.view.state.selection.main
      if (sel.empty) throw new Error('文档里没有选中的字。请用户先选中要换的那段。') // 不翻：回给 AI
      d.view.dispatch({ changes: { from: sel.from, to: sel.to, insert: text }, selection: { anchor: sel.from, head: sel.from + text.length }, userEvent: 'input.ai' })
      if (turn !== undefined) {
        spotRange(d.view, { from: sel.from, to: sel.from + text.length }, turn)
        noteEdit(d.view, { from: sel.from, to: sel.from + text.length }, turn)
      }
      await d.save()
      return null
    }
  }
}

export function useAiBridge(state: BridgeState) {
  const ref = useRef(state)
  ref.current = state
  // @ 候选的文档、白板照这份笔记清单（at-items.ts）
  useEffect(() => setAtNotes(() => ref.current.notes), [])
  useEffect(
    () =>
      ipcOn(window.cn.onAiCall, 'cn.onAiCall')((id, op, arg) => {
        handle(ref.current, op, arg).then(
          (v) => void window.cn.aiReply(id, true, v ?? null),
          (e: unknown) => void window.cn.aiReply(id, false, String((e as Error).message ?? e)),
        )
      }),
    [],
  )
}
