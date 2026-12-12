/**
 * 微信读书界面这半（2026-12-12 起是网页栏那一排里的一颗自带插件，task-0cdg7：棕色书本图标、点开小窗 popup.tsx、设置整页 settings.tsx）：主进程发来新划的一段，中间开着普通文档就插到光标处（引文 + 书名章节 + 回到微信读书的链接），提示「已加到《…》」；
 * 中间开的是书摘、首页、白板，或者设置里关了插入：不插光标处，等后台同步进书摘那一章后提示「已同步到《书名》· 章节」带「看一眼」（CN-118）。
 * 书摘开着（哪个标签都算）时，主进程把合并交给这里：在编辑器里插进那一章（和剪进文档同一条路），编辑器存盘，正在打的字不丢、不出冲突副本（CN-130）。
 * 提示在左栏最下面（全软件同一份提示），整句不截；插不进去时说原因（没登录 · 去登录、没认出这本书）。
 * 设置整页里开关、登录（用的是右栏网页里的登录）、同步状态、上次同步的时间、「立即同步」；原来设置 › 插件里那一块搬过去了，只留一处。
 * 没有书架页、没有写想法的框（偏好「微信读书划线进左边文档」）：读书笔记就写在中间那篇里，书摘里的评价用引文下面的「写评价」。
 */
import { showToast } from '@cn/design/toast'
import { textChanges } from '@cn/format'
import { Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { type BookInfo, type BookSync, isBookDigest, type Mark, mergeBook, quoteMd, syncedText, WEREAD_FOLDER } from '../../../shared/plugins/weread'
import { app } from '../../ctx/actions'
import { flashRange } from '../../insert-flash'
import { NoteDoc } from '../../note-doc'
import { centerNow } from '../../video/store'
import { t as tNow } from '../../../shared/i18n'
import { openPluginPopup, webHost } from '../host'
import { WereadLogo } from '../logos'
import { openPluginSettings } from '../settings-page'
import type { PluginStatus, RendererPlugin } from '../types'
import { WereadBody } from './popup'
import { PAGES, syncTime } from './settings'
import { ID, openWeread, syncAll, useWereadStatus } from './store'
import './weread.css'

type ToastIcon = 'check' | 'info' | 'warning'
/**
 * 一条提示（小样 CN-118：对勾、整句不截，窄了折行），几秒后自己收起，不抢焦点；带一个动作（看一眼、去登录）时能点，点了就收起。
 * 2026-12-10 起和全软件的提示同一份，弹在左栏最下面（偏好「提示弹在左栏底部」，task-ga8e5）
 */
function toast(text: string, opts: { icon?: ToastIcon; action?: { label: string; run(): void }; ms?: number } = {}) {
  const a = opts.action
  showToast({
    key: 'weread',
    testId: 'wr-toast',
    className: 'wr-toast',
    tone: opts.icon === 'warning' ? 'warn' : opts.icon === 'info' ? 'info' : 'ok',
    text,
    nonce: Date.now(),
    ms: opts.ms ?? (a ? 5000 : 3500),
    actions: a ? [{ label: a.label, run: a.run }] : [],
  })
}

/** 划了线却取不到：说原因 */
function onProblem(p: { kind: 'login' | 'book' | 'error'; message?: string }) {
  if (p.kind === 'login') toast(tNow('未登录微信读书'), { icon: 'warning', action: { label: tNow('登录'), run: openWeread }, ms: 8000 })
  else if (p.kind === 'book') toast(tNow('没认出这本书（网页改版了）'), { icon: 'warning' })
  else toast(tNow('没取到这条划线：{err}', { err: p.message ?? '' }), { icon: 'warning' })
}

/**
 * 编辑器没焦点时改了字（后台插划线、合并书摘）：浏览器里留着的旧光标（还指着改之前的那个 DOM 节点）清掉。
 * 不清的话，焦点回到编辑器时（不是点进去的，比如切回来）CodeMirror 读到这个旧光标，光标跳到别处（CN-118 要光标不动）；
 * 清掉了它就按自己记着的光标放
 */
function dropStaleCaret(doc: NoteDoc) {
  const v = doc.view
  if (v.hasFocus) return
  const sel = v.dom.ownerDocument.getSelection()
  if (sel?.rangeCount && v.contentDOM.contains(sel.anchorNode)) sel.removeAllRanges()
}

/** 刚插进中间文档的划线（按原文认）：同步完不再说「已同步到」 */
const insertedHere = new Set<string>()

/**
 * 新划的几段：中间开着普通文档（不是书摘、不是只读）、设置里开着插入：插到光标处（多段按顺序，一段一块引文）。
 * 别的情况不插：等同步进书摘后提示「已同步到《书名》· 章节」；同步也关着就说这一段只在微信读书里
 */
async function onHighlight(p: { book: BookInfo; url: string; marks: Mark[]; insert?: boolean; sync?: boolean }) {
  const c = centerNow()
  const doc = c?.doc()
  const kind = c?.center.kind
  const path = kind && kind !== 'none' ? (c!.center as { path: string }).path : ''
  const plain = !!doc && kind === 'doc' && doc.path === path && !doc.readOnly && !isBookDigest(doc.text)
  if (p.insert !== false && plain) {
    for (const m of p.marks) {
      doc.insertAtCursor(quoteMd(m, p.book, p.url), { focus: false })
      insertedHere.add(m.text)
    }
    dropStaleCaret(doc)
    await doc.save()
    void window.cn.logActivity('clip', doc.path)
    const title = path.split('/').pop()!.replace(/\.md$/, '')
    toast(p.marks.length === 1 ? tNow('已添加到《{title}》', { title }) : tNow('已添加到《{title}》 · {n} 段', { title, n: p.marks.length }))
    return
  }
  if (p.sync === false) toast(tNow('未插入文档；「同步到「{folder}」」已关闭', { folder: WEREAD_FOLDER }), { icon: 'info' })
}

/** 第一段新划线在书摘里的位置（看一眼、闪一下） */
function quoteRange(text: string, quote: string): { from: number; to: number } | null {
  const first = `> ${quote.split(/\n+/)[0]!.trim()}`
  const at = text.indexOf(first)
  if (at < 0) return null
  const lines = quote.split(/\n+/).length
  let to = at
  for (let i = 0; i < lines; i++) {
    const nl = text.indexOf('\n', to + 1)
    to = nl < 0 ? text.length : nl
  }
  return { from: at, to }
}

/** 看一眼：书摘开在中间就滚到新的那一段、闪一下；没开就开它（新标签），开好了再滚过去 */
function peek(path: string, quote: string) {
  const show = (d: NoteDoc) => {
    const r = quoteRange(d.text, quote)
    if (!r) return
    d.view.dispatch({ effects: EditorView.scrollIntoView(r.from, { y: 'center' }) })
    flashRange(d.view, r)
  }
  const now = centerNow()?.doc()
  if (now && now.path === path) return show(now)
  app().openFile(path)
  const t0 = Date.now()
  const wait = () => {
    const d = centerNow()?.doc()
    if (d && d.path === path) requestAnimationFrame(() => show(d))
    else if (Date.now() - t0 < 4000) setTimeout(wait, 50)
  }
  wait()
}

/** 同步进书摘了：新划线没插进中间文档的，提示「已同步到《书名》· 章节」带「看一眼」（打开书、「现在同步」不提示） */
function onSynced(p: { path: string; title: string; added: { text: string; chapter: string }[]; why: string }) {
  if (p.why === 'open' || p.why === 'sync') return
  const rest = p.added.filter((m) => !insertedHere.delete(m.text))
  if (!rest.length) return
  toast(syncedText(p.title, rest), { action: { label: tNow('查看'), run: () => peek(p.path, rest[0]!.text) } })
}

/**
 * 主进程要合并书摘（CN-130）：这篇开着（哪个标签都算）就在编辑器里合——只插新的那几段、改开头的两个数，
 * 光标、正在打的字都不动，不进撤销；存好盘再回话。开着时只有这里写这篇（主进程等着，不自己写）；
 * 没开着回 open: false，主进程自己写文件；合不了回 open: true，这次不同步
 */
async function onMerge(p: { id: number; path: string; input: BookSync; hold?: number }) {
  if (p.hold) await new Promise((r) => setTimeout(r, p.hold))
  const doc = [...NoteDoc.open].find((d) => d.path === p.path && !d.readOnly)
  const reply = (r: { handled: true; text: string; written: string[]; added: Mark[] } | { open: boolean }) => window.cnPlugins.call(ID, 'merged', { id: p.id, ...r }).catch(() => undefined)
  if (!doc) return void reply({ open: false })
  try {
    const before = doc.text
    const r = mergeBook(before, p.input)
    if (r.text !== before) {
      doc.view.dispatch({ changes: textChanges(before, r.text), annotations: Transaction.addToHistory.of(false), userEvent: 'input.sync' })
      dropStaleCaret(doc)
      const first = r.added[0] && quoteRange(r.text, r.added[0].text)
      if (first && centerNow()?.doc() === doc) flashRange(doc.view, first)
    }
    await doc.save()
    void reply({ handled: true, text: doc.text, written: r.written, added: r.added })
  } catch (e) {
    console.warn('[weread] 编辑器里合并书摘没成，这次不同步', e)
    void reply({ open: true })
  }
}

let listening = false
function listen() {
  if (listening || !window.cnPlugins) return
  listening = true
  window.cnPlugins.on(ID, 'highlight', (p) => void onHighlight(p as Parameters<typeof onHighlight>[0]))
  window.cnPlugins.on(ID, 'synced', (p) => onSynced(p as Parameters<typeof onSynced>[0]))
  window.cnPlugins.on(ID, 'merge', (p) => void onMerge(p as Parameters<typeof onMerge>[0]))
  window.cnPlugins.on(ID, 'problem', (p) => onProblem(p as { kind: 'login' | 'book' | 'error'; message?: string }))
}
listen()

/** 小窗右上：正在同步… / 已登录（绿）/ 未登录、登录已过期（黄，点了去登录）/ 同步失败（黄，点了去设置 › 账户） */
function useStatus(): PluginStatus | null {
  const st = useWereadStatus()
  if (!st) return null
  if (st.syncing) return { text: tNow('正在同步…') }
  if (st.login.state !== 'in') return { text: st.login.state === 'expired' ? tNow('登录已过期') : tNow('未登录'), tone: 'warn', onClick: () => (webHost()?.openPopup(null), openWeread()) }
  if (st.state === 'error') return { text: tNow('同步失败'), tone: 'warn', onClick: () => (webHost()?.openPopup(null), openPluginSettings(ID, 'account')) }
  return { text: tNow('已登录'), tone: 'ok' }
}

/** 小窗底下右边：上次同步的时间；点了去设置 › 账户 */
function WereadFoot() {
  const st = useWereadStatus()
  if (!st?.lastSync) return null
  return (
    <button type="button" className="wr-foot truncate" onClick={() => (webHost()?.openPopup(null), openPluginSettings(ID, 'account'))}>
      {tNow('上次同步 {when}', { when: syncTime(st.lastSync) })}
    </button>
  )
}

export const weread: RendererPlugin = {
  id: ID,
  icon: 'book',
  logo: WereadLogo,
  // 空网页上也能点：小窗里「打开微信读书」
  action: { noPage: true },
  popup: { Body: WereadBody, useStatus, Foot: WereadFoot },
  settingsPages: PAGES,
  // 没有默认键（⌥⌘ 加字母剩得不多）：⌘K 里有，设置 › 快捷键能自己设
  keys: [
    { id: 'weread-open-popup', name: '打开微信读书窗口', icon: 'book', hint: '微信读书 · 右栏网页', run: () => openPluginPopup(ID) },
    { id: 'weread-sync', name: '同步微信读书', icon: 'sync', hint: '微信读书 · 有笔记的书同步到「阅读」', run: () => void syncAll().catch((e) => webHost()?.notice(String((e as Error).message ?? e))) },
  ],
}
