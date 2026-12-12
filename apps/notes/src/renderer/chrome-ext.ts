/**
 * 官方 Chrome 扩展程序交来的事（task-katl3），主进程（main/chrome-ext.ts）转过来，在界面这边用现成的那一套做：
 * 剪藏选中的内容、划线、截图 → web-notes/flow.ts 的 clipExternal（和 ⌘S、剪藏小窗同一条路：配了对进配对那篇，没配对新建一篇并配对，底栏能撤销）；
 * 整页剪藏去哪 → pageDestFor（同 pageDestAsk），剪好以后 pageClipped（底栏、配对记号）；视频时刻进哪篇 → noteForExternal（同 settleNote）。
 * 都不弹问：去处在 Chrome 的小窗里已经选好了。
 */
import { type ChromeDest, type ChromeDests, type ChromeItem, lineMd } from '../shared/chrome-ext'
import type { CourseNotesApi, CourseOutline } from '../shared/course-notes'
import { INBOX } from '../shared/layout'
import type { PageDest } from '../shared/plugins/clip'
import { safeTitle } from '../shared/video'
import { t } from '../shared/i18n'
import { app } from './ctx/actions'
import { ipcOn } from './crash/ipc'
import { openSettingsPage } from './settings/jump'
import { clipNow, shotPiece } from './plugins/clip/actions'
import { clipExternal, clipMdOf, noteForExternal, pageClipped, pageDestFor, type Piece, targetNow, textPiece } from './web-notes/flow'

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * 课程笔记插件给 Chrome 扩展程序用的那一份（plugins/course-notes/chrome.ts 接上：setChromeCourse）：方法和小窗的 CourseNotesApi 一样，
 * 只是认课程分两步：urls 说要在 Chrome 那一页里取哪几个网址（课程目录的接口），扩展程序带着 Chrome 里的登录取好，outline 收网址、标题和取到的内容来认。
 * 没接上（插件关着）时 Chrome 小窗里不画课程那一块
 */
export type ChromeCourseApi = Omit<CourseNotesApi, 'outline' | 'onChange' | 'openNote'> & {
  urls(url: string): Promise<string[]>
  outline(page: { url: string; title: string; fetched: Record<string, string> }): Promise<CourseOutline | null>
}
let course: ChromeCourseApi | null = null
export const setChromeCourse = (a: ChromeCourseApi | null) => void (course = a)
const COURSE_METHODS = ['urls', 'outline', 'view', 'models', 'setModel', 'start', 'pause', 'resume', 'stop'] as const

const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

/** 剪藏选中的内容、划线、截图：剪成一份（Piece），写法和右栏网页里的一样 */
function pieceOf(item: Exclude<ChromeItem, { kind: 'page' | 'moment' }>): Piece {
  if (item.kind === 'shot') return shotPiece({ url: item.url, title: item.title }, bytesOf(item.png), 'image/png')
  const c = { text: item.sel.text, ...(item.sel.md ? { md: item.sel.md } : {}), url: item.url, title: item.title, ...(item.sel.head ? { head: item.sel.head } : {}) }
  if (item.kind === 'sel') return textPiece(c)
  const md = lineMd(clipMdOf(c), item.note)
  return { url: item.url, title: item.title, text: md, md: async () => md }
}

async function handle(op: string, arg: unknown): Promise<unknown> {
  switch (op) {
    case 'dests': {
      const url = String(arg ?? '')
      const s = clipNow()
      const notes = await window.cn.listNotes()
      const out: ChromeDests = {
        paired: url ? targetNow(url) : null,
        inbox: INBOX,
        folders: app().allFolders(),
        boards: notes.filter((n) => n.board).map((n) => n.path),
        clip: { math: s.math, code: s.code, whole: s.extract === 'page' },
      }
      return out
    }
    case 'pageDest': {
      const a = arg as { url: string; title: string; dest: ChromeDest }
      return pageDestFor(a.url, a.title, a.dest)
    }
    case 'pageClipped': {
      const a = arg as { path: string; dest: PageDest }
      pageClipped(a.path, a.dest, { say: true })
      return null
    }
    case 'clip':
      return clipExternal(pieceOf(arg as Exclude<ChromeItem, { kind: 'page' | 'moment' }>), (arg as ChromeItem).dest)
    case 'noteFor': {
      const a = arg as { url: string; title: string; dest: ChromeDest; video?: boolean }
      return noteForExternal(a.url, safeTitle(a.title), a.dest, a.video ? { 视频: a.url } : undefined) // 不翻：写进文件的属性名
    }
    case 'courseOn':
      return !!course
    case 'course': {
      const a = arg as { method: string; args: unknown[] }
      const api = course
      if (!api) throw new Error(t('课程笔记插件未启用'))
      if (!(COURSE_METHODS as readonly string[]).includes(a.method)) throw new Error(`不认识的请求：${a.method}`)
      const f = api[a.method as (typeof COURSE_METHODS)[number]] as (...x: unknown[]) => Promise<unknown>
      return f.apply(api, Array.isArray(a.args) ? a.args : [])
    }
    case 'settings':
      openSettingsPage('chrome')
      return null
  }
  throw new Error(`不认识的请求：${op}`)
}

if (typeof window !== 'undefined' && window.cnChromeExt)
  ipcOn(window.cnChromeExt.onCall, 'cnChromeExt.onCall')((id, op, arg) => {
    handle(op, arg).then(
      (v) => window.cnChromeExt.reply(id, true, v ?? null),
      (e: unknown) => window.cnChromeExt.reply(id, false, errText(e)),
    )
  })
