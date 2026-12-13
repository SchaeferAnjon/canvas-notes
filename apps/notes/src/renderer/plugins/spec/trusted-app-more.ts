/**
 * 受信任插件在软件窗口里多拿的几组（task-ubzwo B 线，类型在 @cn/plugin-api 的 editor、vault、browser、services、places）：
 * 编辑器（开着的文档、插、合、闪、一段下面弹卡）、网站图标和书签变了、打开笔记和网页、问 AI、命令的键、引擎标志（库在 app-host.tsx 的 vault）。
 * 都是软件已有的那一套，这里只接成插件拿得到的样子。
 */
import type { AppContext, PluginLogo } from '@cn/plugin-api/app'
import type { BelowCard, EditorDoc, TextRange } from '@cn/plugin-api'
import { textChanges } from '@cn/format'
import { Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { trAskText } from '../../../shared/tr-card'
import { app } from '../../ctx/actions'
import { ipcOn } from '../../crash/ipc'
import { EngineLogo } from '../../engine-logo'
import { flashRange } from '../../insert-flash'
import { runLocal, useKey, useKeyHandler, useKeys, withKeys } from '../../keys'
import { openWebRead } from '../../reading/web-bridge'
import { useVideoState } from '../../video/store'
import { pageStateOf, webHost } from '../host'
import { publishSettings, usePrefs } from '../../settings-store'
import { NoteDoc } from '../../note-doc'
import { centerNow } from '../../video/store'
import { Favicon } from '../../web/favicons'

type More = Pick<AppContext, 'editor' | 'browser' | 'workspace' | 'commands' | 'webPanel' | 'pageStateOf' | 'useVideoPage' | 'logoOf' | 'ai'>

/**
 * 编辑器没焦点时改了字（后台插、合并）：浏览器里留着的旧光标（还指着改之前的那个 DOM 节点）清掉。
 * 不清的话，焦点回到编辑器时（不是点进去的，比如切回来）CodeMirror 读到这个旧光标，光标跳到别处；清掉了它就按自己记着的光标放
 */
function dropStaleCaret(v: EditorView) {
  if (v.hasFocus) return
  const sel = v.dom.ownerDocument.getSelection()
  if (sel?.rangeCount && v.contentDOM.contains(sel.anchorNode)) sel.removeAllRanges()
}

/** 一段下面弹卡（翻译的译文卡）：挂在这一段下面，收在中间这一栏看得见的那块里 */
function showBelow(view: EditorView, range: TextRange, card: BelowCard) {
  const anchor = () => {
    const a = view.coordsAtPos(range.from)
    const b = view.coordsAtPos(range.to, -1)
    if (!a || !b) return null
    return { left: Math.min(a.left, b.left), top: a.top, right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }
  }
  const bounds = () => {
    const r = (view.dom.closest('main.center') ?? view.scrollDOM).getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }
  void import('../../tr-card').then(({ openTrCard, quoteFirst }) => openTrCard({ text: card.text, load: () => card.load(), anchor, bounds, ask: (tr) => app().sendAi(quoteFirst(card.text, trAskText(tr))) }))
}

/** 同一篇（同一个 NoteDoc）给插件的永远是同一个对象：插件拿来比是不是同一篇 */
const docs = new WeakMap<NoteDoc, EditorDoc>()
function wrap(d: NoteDoc): EditorDoc {
  let w = docs.get(d)
  if (w) return w
  w = {
    get path() {
      return d.path
    },
    get text() {
      return d.text
    },
    get readOnly() {
      return d.readOnly
    },
    focused: () => d.view.hasFocus,
    insertAtCursor(md, opts) {
      const r = d.insertAtCursor(md, opts?.focus === false ? { focus: false } : {})
      if (opts?.focus === false) dropStaleCaret(d.view)
      return r
    },
    sync(next) {
      const before = d.text
      if (next === before) return
      d.view.dispatch({ changes: textChanges(before, next), annotations: Transaction.addToHistory.of(false), userEvent: 'input.sync' })
      dropStaleCaret(d.view)
    },
    save: () => d.save(),
    scrollTo: (pos) => d.view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) }),
    flash: (range) => flashRange(d.view, range),
    showBelow: (range, card) => showBelow(d.view, range, card),
  }
  docs.set(d, w)
  return w
}

const docOfView = (v: EditorView | null) => (v ? ([...NoteDoc.open].find((d) => d.view === v) ?? null) : null)

/** 中间这一栏正在看的那篇的编辑器（分栏时取有焦点的那一边，没有就取第一个） */
function visibleView(): EditorView | null {
  const eds = [...document.querySelectorAll<HTMLElement>('main.center .cm-editor')].filter((e) => e.offsetParent)
  const ed = eds.find((e) => e.contains(document.activeElement)) ?? eds[0]
  return ed ? EditorView.findFromDOM(ed) : null
}

const find = (path: string) => [...NoteDoc.open].find((d) => d.path === path && !d.readOnly) ?? [...NoteDoc.open].find((d) => d.path === path) ?? null

/** 插件的彩色图标从插件表里找（plugins/index.tsx 交进来，免得两边互相引） */
let logoSource: (id: string) => PluginLogo | null = () => null
export const setLogoSource = (f: typeof logoSource) => void (logoSource = f)
/** 自带插件的彩色图标（装插件那一张、移除前问的那一张用） */
export const pluginLogo = (id: string): PluginLogo | null => logoSource(id)

export function moreAppContext(id: string): More {
  return {
    editor: {
      center() {
        const c = centerNow()
        const k = c?.center
        const doc = c?.doc() ?? null
        if (!k || k.kind === 'none') return { kind: 'none', path: null, doc: doc && wrap(doc) }
        return { kind: k.kind === 'material' ? 'other' : k.kind, path: k.path, doc: doc && wrap(doc) }
      },
      visible() {
        const v = visibleView()
        const d = docOfView(v)
        return d ? wrap(d) : null
      },
      find(path) {
        const d = find(path)
        return d ? wrap(d) : null
      },
      open(path) {
        const now = centerNow()?.doc()
        if (now && now.path === path) return Promise.resolve(wrap(now))
        app().openFile(path)
        const t0 = Date.now()
        return new Promise((resolve) => {
          const wait = () => {
            const d = centerNow()?.doc()
            if (d && d.path === path) requestAnimationFrame(() => resolve(wrap(d)))
            else if (Date.now() - t0 < 4000) setTimeout(wait, 50)
            else resolve(null)
          }
          wait()
        })
      },
    },
    browser: {
      Favicon,
      onBookmarksChanged: (cb) => ipcOn(window.cnWeb.onBookmarksChanged, 'cnWeb.onBookmarksChanged')(cb),
      useNewTabPage: () => usePrefs((s) => s.web.newTab),
      setNewTabPage: (v) => window.cn.setSettings({ web: { newTab: v } }).then(publishSettings),
    },
    commands: { useKey: (id) => useKey(id), useKeys: () => useKeys(), run: (id) => runLocal(id), withKeys: (text) => withKeys(text), useHandler: (id, run) => useKeyHandler(id, run) },
    webPanel: {
      visible: () => !!webHost()?.visible(),
      async openReader() {
        const el = webHost()?.view()
        if (el) await openWebRead(el)
      },
    },
    pageStateOf: <T,>(wcId: number) => pageStateOf<T>(wcId, id),
    useVideoPage(wcId) {
      const st = useVideoState(wcId)
      return st ? { track: st.track ?? null } : null
    },
    logoOf: (id) => logoSource(id),
    workspace: {
      openNote: (path) => app().openFile(path),
      openInWeb: (url, reuse) => app().openInWeb(url, reuse),
      askAi: (text) => app().sendAi(text),
      logActivity: (kind, path) => void window.cn.logActivity(kind, path),
    },
    ai: { EngineLogo },
  }
}
