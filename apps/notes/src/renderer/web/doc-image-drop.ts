/**
 * 文档里接图片：网页里的图拖进来、访达里的图拖进来、粘贴截图，存进这篇的附件文件夹后在落点那一段后面插 ![说明](附件/…)。
 * 按下 ⌘V（松手）的同一帧，落点先出现这张图（剪贴板里的数据直接显示，右下角一个小转圈）；存好后换成真文件，
 * 位置和大小不跳；存失败在图的位置写一行原因（CN-39）。占位只是装饰，不写进文字。
 */
import { type EditorState, type Range, StateEffect, StateField, type Text } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import { asClip, imagesFrom, looksLikeImage, saveImages, takeWebText, WEB_DRAG_TYPE, webAnyLive, webImgClipped, webTextLive, webTextMd } from './image-drop'
import { pointIn } from '../doc-zoom'
import { hiddenOk } from '../hidden-syntax'
import { blockInsertPos } from '../insert-point'
import { nextIsCard } from '../../shared/insert-block'
import { cellImageInto } from '../table-edit'
import { clipText } from '@cn/ai-chat/paste'
import { FIG_MIME, type FigDrag } from '../../shared/ai-fig'
import { figFile, figLine } from '../ai-fig'
import { app } from '../ctx/actions'
import { t } from '../../shared/i18n'

/** 落在哪一行就插在那一段后面（落在空行上就插在空行处），前后各空一行；插在最后时以换行结尾 */
export function blockInsert(doc: Text, pos: number, text: string): { from: number; insert: string } {
  const line = doc.lineAt(Math.min(pos, doc.length))
  const isBlank = (n: number) => doc.line(n).text.trim() === ''
  const blank = isBlank(line.number)
  const next = line.number < doc.lines ? line.number + 1 : null
  const before = blank ? (line.number === 1 || isBlank(line.number - 1) ? '' : '\n') : '\n\n'
  const after = next === null ? '\n' : isBlank(next) ? '' : '\n'
  return { from: blank ? line.from : line.to, insert: before + text + after }
}

/**
 * 图（到 end 为止）下面留一个新段落给光标：图、空行、光标这一行（一个空块）；接着打的字由改完规整（tidy-blocks.ts）和下一段隔开
 */
export function roomBelow(text: string, end: number): { at: number; insert: string; cursor: number } {
  const rest = text.slice(end)
  const n = /^\n*/.exec(rest)![0].length
  // 图、一道缝、光标这一行（空块）；后面还有字时空块就挨着它（gap-lines.ts 的数法：一串空行第一行是缝、后面每行一个空块，task-axoxy）
  const need = rest.length === n ? 2 : 3
  return { at: end + Math.min(n, need), insert: '\n'.repeat(Math.max(0, need - n)), cursor: end + 2 }
}

interface Pending {
  id: number
  /** 落点所在行的行尾（跟着别的改动挪） */
  at: number
  urls: string[]
  error?: string
}

const addPending = StateEffect.define<Pending>()
const updatePending = StateEffect.define<{ id: number; error?: string; done?: boolean }>()

class Placeholder extends WidgetType {
  constructor(
    readonly urls: string[],
    readonly error: string | undefined,
  ) {
    super()
  }
  eq(o: Placeholder) {
    return o.urls.join() === this.urls.join() && o.error === this.error
  }
  toDOM() {
    const wrap = document.createElement('div')
    wrap.className = 'cm-image-pending'
    if (this.error) {
      const e = document.createElement('div')
      e.className = 'cm-image broken'
      e.textContent = `图片保存失败：${this.error}`
      wrap.appendChild(e)
      return wrap
    }
    for (const u of this.urls) {
      const fig = document.createElement('div')
      fig.className = 'cm-image'
      if (u) {
        const img = document.createElement('img')
        img.src = u
        img.alt = ''
        img.draggable = false
        fig.appendChild(img)
      } else fig.classList.add('blank')
      const spin = document.createElement('span')
      spin.className = 'cm-image-spin'
      spin.setAttribute('aria-label', '正在保存')
      fig.appendChild(spin)
      wrap.appendChild(fig)
    }
    return wrap
  }
}

const pendingField = StateField.define<Pending[]>({
  create: () => [],
  update(list, tr) {
    if (tr.docChanged) list = list.map((p) => ({ ...p, at: tr.changes.mapPos(p.at, 1) }))
    for (const e of tr.effects) {
      if (e.is(addPending)) list = [...list, e.value]
      if (e.is(updatePending)) list = e.value.done ? list.filter((p) => p.id !== e.value.id) : list.map((p) => (p.id === e.value.id ? { ...p, error: e.value.error } : p))
    }
    return list
  },
  provide: (f) =>
    EditorView.decorations.from(f, (list) => {
      const out: Range<Decoration>[] = list.map((p) => Decoration.widget({ widget: new Placeholder(p.urls, p.error), block: true, side: 1 }).range(p.at))
      return Decoration.set(out, true)
    }),
})

let seq = 0

/**
 * 拖着图经过文档：图会插在哪一段后面，那里画一道插入线（和挪块的落点线同一个样子 .blk-drop）。
 * 落在空行上插在空行处（线画在那一行中间），不然画在这一段和下一段的缝里；落点在一块里时整块后面（anchorOf）
 */
function dropLine(view: EditorView, x: number, y: number) {
  const pos = view.posAtCoords({ x, y }) ?? view.state.selection.main.head
  const doc = view.state.doc
  const line = doc.lineAt(anchorOf(view.state, pos, 'drop'))
  const lb = view.lineBlockAt(line.from)
  let at: number
  if (line.text.trim() === '') at = (lb.top + lb.bottom) / 2
  else if (line.number < doc.lines) at = (lb.bottom + view.lineBlockAt(doc.line(line.number + 1).from).top) / 2
  else at = lb.bottom + 4
  let el = view.dom.querySelector<HTMLElement>(':scope > .blk-drop.img-drop')
  if (!el) {
    el = document.createElement('div')
    el.className = 'blk-drop img-drop'
    el.dataset.testid = 'doc-drop-line'
    view.dom.append(el)
  }
  el.hidden = false
  // at 是屏幕像素（相对文档顶）：换成 .cm-editor 里的，中间栏放大时不被放大两次（doc-zoom.ts）
  el.style.top = Math.round(pointIn(view.dom, 0, at + view.documentTop).y - 1) + 'px'
}
const hideDropLine = (view: EditorView) => {
  const el = view.dom.querySelector<HTMLElement>(':scope > .blk-drop.img-drop')
  if (el) el.hidden = true
}

/**
 * 落点那一块的行尾：占位画在它下面，存好的图也插在这一块后面。落在哪和往光标处插一块同一条（insert-point.ts 的 blockInsertPos）：
 * 在块和块之间的空行上就在那里，在块里插在整块后面；以前插在落点那一「行」后面，落在 AI 回答、引用、列表里时把那块劈成两半（task-b9xuk 插入矩阵）。
 * 贴图（from 'caret'，pos 是光标）光标在一块开头时插在它前面；拖进来（'drop'，pos 是松手处）一律落在松手那一块后面，不看光标
 */
const anchorOf = (state: EditorState, pos: number, from: 'caret' | 'drop') => state.doc.lineAt(blockInsertPos(state, Math.min(pos, state.doc.length), from)).to

export function docImageDrop(notePath: () => string, onNotice: (t: string) => void) {
  const handle = (view: EditorView, dt: DataTransfer, pos: number, paste: boolean) => {
    // 先在同一帧放占位：剪贴板 / 访达里的文件直接显示，网页里的图用它的地址
    const files = Array.from(dt.files ?? []).filter((f) => f.type.startsWith('image/'))
    const urls = files.length ? files.map((f) => URL.createObjectURL(f)) : ['']
    const id = ++seq
    view.dispatch({ effects: addPending.of({ id, at: anchorOf(view.state, pos, paste ? 'caret' : 'drop'), urls }) })
    void imagesFrom(dt)
      .then(async (found) => {
        // 剪贴板里的截图都叫 image.png：说明留空，文件起名「截图 N」（CN-40）
        // 从右栏网页拖来的当剪藏写（说明是图注，来源回到那张图，网页上标「剪过」）
        const cands = paste ? found.map((c) => ({ ...c, alt: '', shot: true })) : found.map(asClip)
        const p = view.state.field(pendingField).find((x) => x.id === id)
        const at = p ? p.at : pos
        if (!cands.length) return view.dispatch({ effects: updatePending.of({ id, done: true }) })
        const { md, errors } = await saveImages(notePath(), cands, '\n\n')
        const now = view.state.field(pendingField).find((x) => x.id === id)?.at ?? at
        if (md.length) {
          // 粘贴时光标还在贴的那一块（存图这一会儿没挪开）：贴完光标落到图下面空一行的新段，接着打的字在图下面
          const sel = view.state.selection.main
          const follow = paste && sel.empty && anchorOf(view.state, sel.head, 'caret') === now
          const ins = blockInsert(view.state.doc, now, md.join('\n\n'))
          // 软件算好的插法（图前后各空一行）：hidden-syntax 不拦（和拖进来的字不是一回事）
          view.dispatch({ changes: ins, effects: updatePending.of({ id, done: true }), userEvent: 'input.drop', annotations: hiddenOk.of(true), scrollIntoView: true })
          const web = cands.find((c) => c.web)?.web
          if (web && /^https?:/i.test(web.url)) webImgClipped(notePath(), md.join('\n\n'), web.url)
          if (follow) {
            const end = ins.from + ins.insert.trimEnd().length
            const text = view.state.doc.toString()
            // 下面紧挨着卡片（两张卡中间）：不补空段落，选中刚贴的这张图（同 insertBlockAt 的规则）；不然图下面留一段给光标
            if (nextIsCard(text, end)) {
              const last = md[md.length - 1]!
              view.dispatch({ selection: { anchor: end - last.length, head: end }, userEvent: 'input.drop', annotations: hiddenOk.of(true), scrollIntoView: true })
            } else {
              const room = roomBelow(text, end)
              view.dispatch({ changes: room.insert ? { from: room.at, insert: room.insert } : undefined, selection: { anchor: room.cursor }, userEvent: 'input.drop', annotations: hiddenOk.of(true), scrollIntoView: true })
            }
          }
        } else view.dispatch({ effects: updatePending.of({ id, error: errors[0] ?? '未知原因' }) })
        if (errors.length) {
          onNotice(`有 ${errors.length} 张图片未保存：${errors[0]}`)
          if (!md.length) setTimeout(() => view.dispatch({ effects: updatePending.of({ id, done: true }) }), 5000)
        }
      })
      .catch((e: unknown) => view.dispatch({ effects: updatePending.of({ id, error: String((e as Error)?.message ?? e) }) }))
      .finally(() => setTimeout(() => urls.forEach((u) => u && URL.revokeObjectURL(u)), 1000))
  }
  /** 网页里拖出来的字落下：写成和点「剪藏」一样的一块，插在落点那一段后面；网页上那段标「剪过」 */
  const dropText = (view: EditorView, pos: number): boolean => {
    const c = takeWebText()
    if (!c) return false
    const md = webTextMd(c)
    view.dispatch({ changes: blockInsert(view.state.doc, anchorOf(view.state, pos, 'drop'), md), userEvent: 'input.drop', annotations: hiddenOk.of(true), scrollIntoView: true })
    if (/^https?:/i.test(c.url)) webImgClipped(notePath(), md, c.url)
    return true
  }
  /**
   * AI 回答里的图拖进来（task-5rk3i，同网页里的图拖进来这一套：插入线、落在哪一段后面）：先存成库里的 .html（挨着这篇），
   * 再在落点那一段后面写一行 ![可视化 · 标题](…)；底栏「已插入「标题」· 撤销」
   */
  const dropFig = (view: EditorView, raw: string, pos: number): boolean => {
    let d: FigDrag
    try {
      d = JSON.parse(raw) as FigDrag
    } catch {
      return false
    }
    const id = ++seq
    const at = anchorOf(view.state, pos, 'drop')
    view.dispatch({ effects: addPending.of({ id, at, urls: [''] }) })
    void figFile(d, notePath())
      .then((f) => {
        const now = view.state.field(pendingField).find((x) => x.id === id)?.at ?? at
        const ins = blockInsert(view.state.doc, now, figLine(notePath(), f))
        view.dispatch({ changes: ins, effects: updatePending.of({ id, done: true }), userEvent: 'input.drop', annotations: hiddenOk.of(true), scrollIntoView: true })
        const line = ins.insert.trim()
        app().toast({
          text: t('已插入「{name}」', { name: f.title }),
          icon: 'graph',
          undo: () => {
            const i = view.state.doc.toString().indexOf(line, Math.max(0, ins.from - 4))
            if (i >= 0) view.dispatch({ changes: { from: i, to: i + line.length }, userEvent: 'delete', annotations: hiddenOk.of(true) })
          },
        })
      })
      .catch((e: unknown) => view.dispatch({ effects: updatePending.of({ id, error: String((e as Error)?.message ?? e) }) }))
    return true
  }
  const types = (dt: DataTransfer | null) => Array.from(dt?.types ?? [])
  const over = (view: EditorView, e: DragEvent, x: number, y: number): boolean => {
    if (view.state.readOnly || !e.dataTransfer) return false
    const ts = types(e.dataTransfer)
    if (ts.includes(FIG_MIME)) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      dropLine(view, x, y)
      return true
    }
    const web = webAnyLive()
    if (!web && !ts.some((t) => t === 'Files' || t === 'text/html' || t === 'text/uri-list')) return false
    e.preventDefault()
    // 插入线只给图（访达里的图文件）和右栏网页里拖着的图、字；拖别的字进来照 CodeMirror 自己的光标
    if (ts.includes('Files') || web) dropLine(view, x, y)
    return true
  }
  const drop = (view: EditorView, e: DragEvent, pos: number): boolean => {
    hideDropLine(view)
    if (view.state.readOnly || !e.dataTransfer) return false
    const fig = e.dataTransfer.getData(FIG_MIME)
    if (fig) {
      e.preventDefault()
      return dropFig(view, fig, pos)
    }
    if (webTextLive()) {
      e.preventDefault()
      return dropText(view, pos)
    }
    if (looksLikeImage(e.dataTransfer)) {
      e.preventDefault()
      handle(view, e.dataTransfer, pos, false)
      return true
    }
    // 界面补发的那一下（网页报来的落点），真的 drop 已经接住了：吞掉，不落第二份
    if (types(e.dataTransfer).includes(WEB_DRAG_TYPE)) {
      e.preventDefault()
      return true
    }
    return false
  }
  /**
   * 文档那一格里正文外面的空白（最后一段下面、版心两边，NoteTab 的 .body）也接：落点照离它最近的那一行算，
   * 不然松在文末下面的空白里什么都不发生（正文只有字那么高）
   */
  const outside = ViewPlugin.define((view) => {
    // 编辑器建好时还没挂进 .body：到事件时再找；分屏两格各认自己那一格
    let box: HTMLElement | null = null
    const mine = (e: Event) => {
      box = view.dom.closest<HTMLElement>('.body')
      const t = e.target as Node | null
      return !!box && !!t && box.contains(t) && !view.contentDOM.contains(t)
    }
    const near = (e: DragEvent) => {
      const r = view.contentDOM.getBoundingClientRect()
      return { x: Math.min(Math.max(e.clientX, r.left + 2), r.right - 2), y: Math.min(Math.max(e.clientY, r.top + 2), r.bottom - 2) }
    }
    const posOf = (p: { x: number; y: number }) => view.posAtCoords(p, false)
    const onOver = (e: DragEvent) => {
      if (!mine(e)) return
      const p = near(e)
      over(view, e, p.x, p.y)
    }
    const onLeave = (e: DragEvent) => {
      if (mine(e) && !box!.contains(e.relatedTarget as Node | null)) hideDropLine(view)
    }
    const onDrop = (e: DragEvent) => {
      if (!mine(e)) return
      drop(view, e, posOf(near(e)))
    }
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return {
      destroy() {
        window.removeEventListener('dragover', onOver)
        window.removeEventListener('dragleave', onLeave)
        window.removeEventListener('drop', onDrop)
      },
    }
  })
  // 表格格子上贴图、拖图（格子是部件，下面这几个事件收不到）：表格交过来，插在这张表后面
  const cells = ViewPlugin.define((view) => {
    cellImageInto.set(view, (dt, pos, paste) => handle(view, dt, pos, paste))
    return { destroy: () => cellImageInto.delete(view) }
  })
  return [
    pendingField,
    outside,
    cells,
    EditorView.domEventHandlers({
      dragover(e, view) {
        over(view, e, e.clientX, e.clientY)
        return false
      },
      dragleave(e, view) {
        if (!view.dom.contains(e.relatedTarget as Node | null)) hideDropLine(view)
        return false
      },
      drop(e, view) {
        return drop(view, e, view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head)
      },
      paste(e, view) {
        const items = Array.from(e.clipboardData?.items ?? [])
        // 字和图都有（微信多条聊天记录、Excel 单元格另附的渲染图）：贴字，交给 paste-html / CodeMirror（粘贴优先文字）
        if (view.state.readOnly || !items.some((i) => i.kind === 'file' && i.type.startsWith('image/')) || clipText(e.clipboardData!)) return false
        e.preventDefault()
        handle(view, e.clipboardData!, view.state.selection.main.head, true)
        return true
      },
    }),
  ]
}
