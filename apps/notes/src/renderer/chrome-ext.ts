/**
 * 官方 Chrome 扩展程序交来的事（task-katl3），主进程（main/chrome-ext.ts）转过来。存进库走插件的公开接口（task-ubzwo），和自带插件、别人的受信任插件同一套：
 * 整页剪藏 → ctx.clip.pageTo（照剪藏设置写、底栏能撤销）；剪藏选中的内容、划线、截图 → ctx.clip.pieceTo（textPiece、shotPiece 剪成一块，
 * 和 ⌘S、剪藏小窗同一条路）；视频时刻 → ctx.video.momentTo。都不弹问：去处在 Chrome 的小窗里已经选好了。
 * 「保存到」能选的那几样（配对的那篇、收件箱、文件夹）也从 ctx.pairing、ctx.vault 取。
 */
import type { ChromeDests, ChromeItem } from '../shared/chrome-ext'
import type { ChromeCourseApi } from '../../plugins/course-notes/service'
import { appServices } from './plugins/services'
import { appExtras as ctx } from './plugins/spec/app-host'
import { t } from '../shared/i18n'
import { ipcOn } from './crash/ipc'
import { openSettingsPage } from './settings/jump'
import { clipSettingsNow as clipNow } from './web-notes/clip-page'

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** 课程笔记插件交上来的服务（plugins/course-notes/service.ts）；插件关着时没有，Chrome 小窗里不画课程那一块 */
const courseApi = (): ChromeCourseApi | null => appServices.get('course')
const COURSE_METHODS = ['urls', 'outline', 'view', 'models', 'setModel', 'start', 'pause', 'resume', 'stop'] as const

const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

/** 存进库，回存进的那篇 */
async function save(item: ChromeItem): Promise<string> {
  const { url, title } = item
  switch (item.kind) {
    case 'page':
      return ctx.clip.pageTo({ url, title, markdown: item.markdown, ...(item.byline ? { byline: item.byline } : {}), ...(item.published ? { published: item.published } : {}) }, item.dest)
    case 'moment':
      return (await ctx.video.momentTo({ url, title, t: item.t, duration: item.duration, jpeg: item.jpeg }, item.dest)).path
    case 'shot':
      return ctx.clip.pieceTo(ctx.clip.shotPiece({ url, title }, bytesOf(item.png), 'image/png'), item.dest)
    case 'sel':
    case 'line': {
      const { text, md, head } = item.sel
      const note = item.kind === 'line' ? item.note : undefined
      return ctx.clip.pieceTo(ctx.clip.textPiece({ url, title, text, ...(md ? { md } : {}), ...(head ? { head } : {}), ...(note ? { note } : {}) }), item.dest)
    }
  }
}

async function handle(op: string, arg: unknown): Promise<unknown> {
  switch (op) {
    case 'dests': {
      const url = String(arg ?? '')
      const s = clipNow()
      const notes = await window.cn.listNotes()
      const out: ChromeDests = {
        paired: url ? ctx.pairing.target(url) : null,
        inbox: ctx.vault.inbox(),
        folders: ctx.vault.folders(),
        boards: notes.filter((n) => n.board).map((n) => n.path),
        clip: { math: s.math, code: s.code, whole: s.extract === 'page' },
      }
      return out
    }
    case 'save':
      return save(arg as ChromeItem)
    case 'courseOn':
      return !!courseApi()
    case 'course': {
      const a = arg as { method: string; args: unknown[] }
      const api = courseApi()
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
