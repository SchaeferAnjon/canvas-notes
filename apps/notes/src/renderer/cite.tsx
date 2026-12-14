/**
 * AI 回答里的引用能点开（task-3e53q，用户：「他列举出来的文档、某一行、某一段、网页上的某一段……我都能直接按 Command 点开」）。
 * md-render.tsx 把 [字](链接)、[[双链]] 画成 <a class="cite">（以前 [字](链接) 是一个光秃秃的 <u>，点了什么都不做）。
 * 这里在整个窗口上接住点它：AI 对话、旁支、读 PDF 的 AI、讲解卡、AI 块的旁支、白板卡、视频问框，哪里画的都一样：
 * - 点一下：弹出和按住 ⌘ 悬停同一个浮窗（peek/peek.tsx：整篇照文档的样子画、滚到并亮着引到的那一段，头上只有「打开 ⌘点」；2026-11-26 起，以前是一张纯字小卡）；
 * - ⌘点：打开（笔记滚到那几行、PDF 翻到那页框闪、白板转到那张卡外圈亮、数据库一行在右栏「记录」开、待办那一行闪、一次提交开对比标签；网页在右栏）；
 *   中间换了一篇，右栏 AI 不跟着换对话（ai-stay.ts，已定 3）；
 * - ⇧⌘点：开在后面的新标签（不切走，切过去时再滚、再闪），底栏说一句；网页 ⌥⌘点在中间栏开。
 * 「第 N 页」页码小牌和别的链接一样：点一下出预览（那一页、框画出来），⌘点再翻过去（已定 1）。
 * 指哪一篇、哪几行按 @cn/format 的 citeOf / citeOfWiki 认；相对谁认：最近的 [data-cite-base]（白板、读 PDF 笔记写着这篇的路径），没有是库根目录（AI 的工作目录）。
 * 是笔记的再细认一层（refine）：「白板.md#^卡号」是白板卡，「笔记.md#L12」那一行是 - [ ] 的是待办，数据库数据源文件夹里的一篇是数据库一行。
 * 只读的文档（梦游对照的两栏、收下后的样子，task-x7mk6）里的双链、链接、图片、「第 N 页」走 citeClicks，同一套点法和预览。
 */
import { anchorLines, boardCardOf, type Cite, type CiteAnchor, type CiteMiss, citeOf, citeOfWiki, notePdfCandidates, pageLinkOf } from '@cn/format'
import { parseTaskLine } from '@cn/tasks'
import { type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import type { FileEntry } from '../shared/files'
import { t } from '../shared/i18n'
import { parseFragment } from '../shared/web-link'
import { titleOf } from '../shared/layout'
import { openRecord } from './base/record-open'
import { app } from './ctx/actions'
import { listFiles } from './files/store'
import { linkAt } from './ctx/editor-menu'
import { goToLines, whenShown } from './goto-line'
import { wantView } from './note-mode'
import * as Reading from './reading/store'
import { flyToCard } from './shell/OutlineView'

/** 梦游分支上才有的文件（还没收下的一条新建的、挪去改名后的）：路径 → 开哪次提交里的那份 */
export type BranchFiles = ReadonlyMap<string, string>

/** 库里没有、梦游分支上有（task-x7mk6）：开梦游分支上那一份，和梦游对照文件条上「打开「x」· 梦游分支上的」一样 */
type OnBranch = { kind: 'branch'; path: string; rev: string }
/** PDF 带修改时间（预览里那一页按它缓存） */
type PdfCite = Extract<Cite, { kind: 'pdf' }> & { mtimeMs: number }
/** 白板里的一张卡：「白板.md#^卡号」 */
type BoardCite = { kind: 'board'; path: string; id: string }
/** 数据库一行（一行就是一篇）：src 是它所在的数据库块（```base 里那段 YAML），folder 是数据源文件夹 */
type RowCite = { kind: 'row'; path: string; src: string; folder: string }
/** 待办一条：「待办.md#L12」那一行是 - [ ]；line 从 1 数 */
type TodoCite = { kind: 'todo'; path: string; line: number }
type Found = Exclude<Cite, { kind: 'pdf' }> | PdfCite | BoardCite | RowCite | TodoCite | CiteMiss | OnBranch

let root: Promise<string> | null = null
const vaultRoot = () => (root ??= window.cn.vault().then((v) => v?.path ?? ''))

const folderOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const readText = (path: string) => window.cn.readNote(path).then((n) => n.text)

/** 认成了库里一篇笔记的，再看它是不是白板卡、待办、数据库一行；PDF 带上修改时间 */
async function refine(c: Cite | CiteMiss, all: readonly FileEntry[]): Promise<Found> {
  if (c.kind === 'pdf') return { ...c, mtimeMs: all.find((f) => f.path === c.path)?.mtimeMs ?? 0 }
  if (c.kind !== 'note') return c
  const a = c.anchor
  if (a && 'block' in a) return boardCardOf(await readText(c.path), a.block) !== null ? { kind: 'board', path: c.path, id: a.block } : c
  if (a && 'line' in a) {
    if (a.end !== a.line) return c
    const raw = (await readText(c.path)).replace(/\r\n/g, '\n').split('\n')[a.line - 1]
    return raw !== undefined && parseTaskLine(raw) ? { kind: 'todo', path: c.path, line: a.line } : c
  }
  if (a) return c
  const folder = folderOf(c.path)
  const base = (await window.cn.boardBases()).find((b) => b.folder === folder)
  return base ? { kind: 'row', path: c.path, src: base.src, folder } : c
}

/** 写在笔记 base 里（AI 回答给空串）的一个链接指什么；库里找不到再按梦游分支上的找 */
export async function findCite(link: { href?: string; wiki?: string; label?: string }, base: string, branch?: BranchFiles): Promise<Found> {
  const r = await vaultRoot()
  const find = (fs: readonly string[]) => {
    const ctx = { base, root: r, files: fs }
    return link.wiki !== undefined ? citeOfWiki(link.wiki, ctx) : citeOf(link.href ?? '', ctx, link.label)
  }
  const paths = (list: readonly FileEntry[]) => list.filter((f) => f.kind !== 'dir').map((f) => f.path)
  let all = await listFiles()
  let files = paths(all)
  let c = find(files)
  // 记着的文件列表没跟上（刚新建、刚挪进来的一篇）：重新列一遍再认
  if (c.kind === 'missing') {
    all = await listFiles(true)
    files = paths(all)
    c = find(files)
  }
  if (c.kind !== 'missing' || !branch?.size) return refine(c, all)
  const have = new Set(files)
  const only = [...branch.keys()].filter((p) => !have.has(p))
  if (!only.length) return c
  const b = find([...files, ...only])
  return (b.kind === 'note' || b.kind === 'file' || b.kind === 'pdf') && !have.has(b.path) && branch.has(b.path) ? { kind: 'branch', path: b.path, rev: branch.get(b.path)! } : c
}

/** 读 PDF 的 AI 回答里光写页码的「[第 4 页](#page=4)」：开着的那份 PDF 的那一页 */
async function pageOfOpenPdf(path: string, page: number, text?: string): Promise<Found> {
  const f = (await listFiles()).find((x) => x.path === path)
  return { kind: 'pdf', path, page, ...(text ? { text } : {}), mtimeMs: f?.mtimeMs ?? 0 }
}

/** 笔记里的「[第 4 页](x.pdf#page=4&rect=…)」「[第 4 页](#page=4)」：光写页码的按这篇的来源、旁边同名的、前后最近的页码链接找是哪份 PDF */
async function pageCite(note: string, href: string, text: string, pos: number, label: string): Promise<Found> {
  const a = pageLinkOf(note, href)!
  if (a.file) return findCite({ href, label }, note)
  const pdfs = (await listFiles()).filter((f) => f.kind === 'pdf')
  const want = notePdfCandidates(note, text, pos)
  // 写的路径在库里没有（PDF 挪过）：按名字找
  const f = want.map((p) => pdfs.find((q) => q.path === p)).find(Boolean) ?? want.map((p) => pdfs.find((q) => baseName(q.path) === baseName(p))).find(Boolean)
  if (!f) return { kind: 'missing', label }
  return { kind: 'pdf', path: f.path, page: a.page, ...(a.rect ? { rect: a.rect } : {}), ...(a.text ? { text: a.text } : {}), mtimeMs: f.mtimeMs }
}

const lineText = (from: number, to: number) => (to > from ? t('第 {from}–{to} 行', { from, to }) : t('第 {line} 行', { line: from }))
const anchorText = (a: CiteAnchor) => ('line' in a ? lineText(a.line, a.end) : 'block' in a ? t('^{block} 那一段', { block: a.block }) : t('「{heading}」那一段', { heading: a.heading }))

/**
 * 库里找不到（task-r79us）：底栏照旧说「库中未找到「名字」」，旁边一颗「搜索」：用这个名字打开搜索（⌘K 那个框），
 * 改了名、挪了地方的一般一搜就有。预览浮窗里同样一颗（peek.tsx）
 */
export function missingNotice(label: string) {
  const a = app()
  a.toast({ text: t('库中未找到「{label}」', { label }), act: { label: t('搜索'), icon: 'search', run: () => a.search(label) } })
}

/** open：⌘点；behind：⇧⌘点（开在后面的新标签，不切走）；wide：⌥⌘点（网页在中间栏开，和文档里一样） */
export type CiteHow = 'open' | 'behind' | 'wide'

/** 点的时候按着哪几个键 → 怎么开 */
export const howOf = (e: { shiftKey: boolean; altKey: boolean }): CiteHow => (e.shiftKey ? 'behind' : e.altKey ? 'wide' : 'open')

/** 白板开好后（开在后面的等它切到前面）转到那张卡、外圈亮一下，不选中 */
function revealCard(path: string, id: string) {
  const t0 = Date.now()
  const find = () => {
    const host = [...document.querySelectorAll<HTMLElement>('[data-cite-base]')].find((x) => x.dataset.citeBase === path)
    const el = host?.querySelector(`[data-id="${CSS.escape(id)}"]`)
    if (el) return whenShown(el, () => requestAnimationFrame(() => flyToCard(path, id, { select: false })))
    if (Date.now() - t0 < 6000) setTimeout(find, 50)
  }
  find()
}

/**
 * 打开引用。网页没有「开在后面」：⇧⌘、⌥⌘ 都在中间栏开；笔记、PDF 的 ⌥⌘ 和 ⌘ 一样。
 * 笔记带了几行 / 标题 / 块：开好后滚到那里、闪一下；找不到那一处底栏说一句（照样开着）。
 */
export function openCite(c: Found, how: CiteHow = 'open', label = '') {
  const a = app()
  const behind = how === 'behind'
  const back = (path: string) => behind && a.noticeBehind(t('已在后台标签页中打开《{name}》', { name: /\.md$/i.test(path) ? titleOf(path) : baseName(path) }), (x) => 'path' in x && x.path === path)
  switch (c.kind) {
    case 'missing':
      return missingNotice(c.label)
    case 'outside':
      return a.notice(t('这个文件不在库里：{path}', { path: c.path }))
    case 'web':
      if (how !== 'open') return a.openWide(c.url, label || undefined)
      return parseFragment(c.url) ? a.openWebAt(c.url) : a.openInWeb(c.url, c.url)
    case 'chat':
      return a.openChat(c.key, c.msg)
    case 'branch':
      // 梦游那边（dream/wire.tsx）接：md 开那一版（只读），HTML 开梦游分支上那份
      return void window.dispatchEvent(new CustomEvent('cn:dream-open-branch', { detail: { path: c.path, rev: c.rev } }))
    case 'file':
      if (!behind) return a.openFile(c.path)
      a.openFileBehind(c.path)
      return back(c.path)
    case 'commit':
      return void window.cn.commitInfo(c.hash).then((info) => {
        if (!info) return a.notice(t('历史里没有这次提交：{hash}', { hash: c.hash.slice(0, 7) }))
        a.openDiff({ kind: 'commit', hash: info.hash }, `${info.subject.slice(0, 24)} · ${info.hash.slice(0, 7)}`, behind)
        if (behind) a.noticeBehind(t('已在后台标签页中打开此次改动'), (x) => x.type === 'diff' && x.src.kind === 'commit' && x.src.hash === info.hash)
      })
    case 'row':
      // 和数据库里点一行一样：右栏「记录」开这一行；⇧⌘ 是这一篇开在后面的新标签
      if (!behind) return openRecord({ path: c.path, src: c.src })
      a.openFileBehind(c.path)
      return back(c.path)
    case 'board':
      wantView(c.path, 'board')
      if (behind) a.openFileBehind(c.path)
      else a.openFile(c.path)
      back(c.path)
      return revealCard(c.path, c.id)
    case 'pdf': {
      const { path, page, rect, text } = c
      if (!behind) return page ? a.openPdfAt(path, page, rect, text) : a.openFile(path)
      a.openFileBehind(path)
      back(path)
      if (!page) return
      // 后面的标签藏着，翻页滚不动：等它切到前面再翻
      const t0 = Date.now()
      const find = () => {
        const el = [...document.querySelectorAll<HTMLElement>('section.pdfpane')].find((x) => x.dataset.path === path)
        if (el) return whenShown(el, () => Reading.jumpTo(path, page, rect, text))
        if (Date.now() - t0 < 4000) setTimeout(find, 50)
      }
      return find()
    }
    case 'todo':
    case 'note': {
      if (behind) a.openFileBehind(c.path)
      else a.openFile(c.path)
      back(c.path)
      const anchor = c.kind === 'todo' ? { line: c.line, end: c.line } : c.anchor
      if (!anchor) return
      void goToLines(c.path, (text) => anchorLines(text, anchor), { later: behind, heading: 'heading' in anchor }).then((r) => {
        if (!r) a.notice(t('《{name}》中未找到 {where}，已打开上次查看的位置', { name: titleOf(c.path), where: anchorText(anchor) }))
      })
    }
  }
}

// ---------- 左键点出的预览 ----------

/**
 * 左键点链接弹出的预览：和按住 ⌘ 悬停是同一个浮窗（peek/peek.tsx，链接点开和悬停同一套预览，2026-11-26 用户：
 * 「鼠标左键这里和悬停预览用同一套吧」；以前这里是一张只列几行纯字的小卡，按钮「打开 · 新标签打开 · 拷贝」）。
 * peek.tsx 装好时登记进来（它要从这里认链接，这里不反过来引它）
 */
type ClickPreview = { show(el: HTMLElement, c: Found, label: string): void; hide(): void }
let preview: ClickPreview | null = null
export function setClickPreview(p: ClickPreview) {
  preview = p
}

/** 收起左键点出的预览（⌘点打开了、要开别的时） */
export function hideCiteCard() {
  preview?.hide()
}

/** 点一下出预览（同一个链接上再点一下收起）；⌘点、⇧⌘点、⌥⌘点按 openCite 开 */
function clickCite(e: MouseEvent, el: HTMLElement, found: () => Promise<Found>, label: string) {
  const mod = e.metaKey || e.ctrlKey
  const how = howOf(e)
  void found().then((c) => {
    if (!el.isConnected) return
    if (!mod) return preview?.show(el, c, label)
    hideCiteCard()
    openCite(c, how, label)
  })
}

/**
 * 笔记里光写页码的「[第 3 页](#page=3)」画在白板卡里（读 PDF 笔记切成的白板、问答卡）：和别的引用一样点一下出卡、⌘点翻过去（已定 1）。
 * note：这块白板是哪篇；text、pos：全文和这张卡在哪（按前后找是哪份 PDF）
 */
export function clickPage(e: MouseEvent, el: HTMLElement, note: string, href: string, text: string, pos: number) {
  const label = el.textContent ?? ''
  clickCite(e, el, () => pageCite(note, href, text, pos, label), label)
}

const linkOf = (el: HTMLElement) => ({ href: el.dataset.href, wiki: el.dataset.wiki, label: el.textContent ?? '' })
const baseOf = (el: HTMLElement) => el.closest<HTMLElement>('[data-cite-base]')?.dataset.citeBase ?? ''

/** 整个窗口接住点 a.cite（main.tsx 里装一次） */
export function installCiteClicks() {
  window.addEventListener(
    'click',
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('a.cite, a.pg[data-page]')
      if (!el || e.button !== 0) return
      // 读 PDF 的 AI 回答里光写页码的「第 4 页」（开着的那份 PDF，[data-cite-pdf] 写着是哪份）；别处这种页码小牌（读 PDF 笔记、白板卡里）各自接
      const pdf = el.classList.contains('cite') ? null : (el.closest<HTMLElement>('[data-cite-pdf]')?.dataset.citePdf ?? null)
      if (!el.classList.contains('cite') && !pdf) return
      e.preventDefault()
      e.stopPropagation()
      const label = el.textContent ?? ''
      clickCite(e, el, () => (pdf ? pageOfOpenPdf(pdf, Number(el.dataset.page), el.dataset.text) : findCite(linkOf(el), baseOf(el))), label)
    },
    true,
  )
  // 文档里 ⌘点、链接卡「打开」、右键「打开」库里的链接（ctx/editor-menu.ts 的 openLinkHit 发来）：带 #L12、#标题 的开了滚到那里；
  // 库里没有的和别处一样底栏「库中未找到「…」· 搜索」（task-r79us；以前照写着的路径开一个不存在的标签）
  window.addEventListener('cn:open-link', (e) => {
    const d = (e as CustomEvent<{ note: string; href: string; label: string; local: string; behind?: boolean }>).detail
    void findCite({ href: d.href, label: d.label }, d.note).then((c) => openCite(c, d.behind ? 'behind' : 'open', d.label || d.local.slice(d.local.lastIndexOf('/') + 1).replace(/\.md$/i, '')))
  })
  // 白板卡上的链接：按下不拖卡、不选卡（点了是看引用）
  window.addEventListener(
    'pointerdown',
    (e) => {
      const el = (e.target as Element | null)?.closest?.('a.cite, a.pg[data-page]')
      if (el && e.button === 0 && el.closest('.bcard, .db-card')) e.stopPropagation()
    },
    true,
  )
  // ⇧⌘点链接：按下时不把回答里从上次光标到这里的字选上（⇧ 点本来是扩选区）
  window.addEventListener(
    'mousedown',
    (e) => {
      if (e.button === 0 && e.shiftKey && (e.target as Element | null)?.closest?.('a.cite, [data-cite-pdf] a.pg[data-page]')) e.preventDefault()
    },
    true,
  )
}

// ---------- 只读的文档（梦游对照，task-x7mk6） ----------

/** 文件地址 cn-file://vault/<路径> → 库里的相对路径 */
const vaultPathOf = (src: string) => (src.startsWith('cn-file://vault/') ? src.slice('cn-file://vault/'.length).split('/').map(decodeURIComponent).join('/') : null)

/** 点着的是哪个链接：el 是预览贴着的那个元素；page：「第 N 页」那种在文里的位置（光写 #page=N 的按它前后找是哪份 PDF） */
type Hit = { el: HTMLElement; link: { href?: string; wiki?: string; label: string }; page?: number }

function hitAt(view: EditorView, e: MouseEvent, base: string): Hit | null {
  const target = e.target as HTMLElement
  // 双链：改了的那几个字另包一层（cm-changedText），一个双链会拆成几截，每截都带 data-wiki
  const wiki = target.closest<HTMLElement>('.cm-wikilink')
  if (wiki) return { el: wiki, link: { wiki: wiki.dataset.wiki ?? '', label: wiki.dataset.target ?? wiki.textContent ?? '' } }
  // 画成图的附件（只认点在图上：右上角「在访达中显示」、下面的说明不算）：⌘点打开那张图；
  // 只点一下是看大图，和打开的文档里同一个（md-widgets.ts openBigView，偏好「图片原比例最高400」：各处点一下看大图），这里不接
  const img = target.closest<HTMLImageElement>('.cm-image img')
  if (img && !(e.metaKey || e.ctrlKey)) return null
  if (img) {
    const src = img.getAttribute('src') ?? ''
    return { el: img, link: { href: vaultPathOf(src) ?? src, label: img.alt } }
  }
  const at = (pos: number | null, el: HTMLElement): Hit | null => {
    if (pos === null) return null
    const line = view.state.doc.lineAt(pos)
    const h = linkAt(line.text, pos - line.from)
    if (!h) return null
    if (h.kind === 'wiki') return { el, link: { wiki: h.target, label: h.target } }
    const label = h.kind === 'url' ? h.text : ''
    return { el, link: { href: h.url, label }, ...(pageLinkOf(base, h.url) ? { page: pos } : {}) }
  }
  const link = target.closest<HTMLElement>('.cm-link')
  if (link) return at(view.posAtDOM(link, 0), link)
  // 没画成链接的原文（视频块里的 ![图](…) 这种）：按着 ⌘ 时也认，和文档里 ⌘点一样
  if (e.metaKey || e.ctrlKey) return at(view.posAtCoords({ x: e.clientX, y: e.clientY }), target)
  return null
}

/**
 * 只读的文档里的链接接上同一套点法（梦游对照的改前、收下后两栏，收下后的样子，可能重复的两篇；task-x7mk6）：
 * 点一下出预览（附件图片点一下看大图，和文档里一样）；⌘点打开（笔记到那几行、PDF 到那页、图）；⇧⌘点开在后面的新标签；网页 ⌥⌘点在中间栏开；「第 N 页」也是先出预览（那一页），⌘点再翻过去。
 * base：这一栏是哪篇（相对链接按它认）；branch：梦游分支上才有的文件（库里找不到时开分支上那份）。
 * 在编辑器外框上抢先接（捕获）：按下就让编辑器挪光标的话，实时预览把光标那一行换回原文，链接那一截没了，松手时点不到它；
 * 画成图的附件是挂件，编辑器的 domEventHandlers 不收挂件里的点击。合一里删掉的段是套在里面的小编辑器，各接各的
 */
export function citeClicks(base: string, branch?: () => BranchFiles): Extension {
  // cn-cite-clicks：点一下就有反应，所以链接、双链、图不用按 ⌘ 就是手形，指着变色（app.css；对照和预览浮窗一个样子）
  const look = EditorView.editorAttributes.of({ class: 'cn-cite-clicks' })
  const clicks = ViewPlugin.define((view) => {
    const mine = (e: MouseEvent) => e.button === 0 && (e.target as Element).closest('.cm-editor') === view.dom
    const down = (e: MouseEvent) => {
      if (!mine(e) || !hitAt(view, e, base)) return
      // 不挪光标、不选字（⇧ 点也不扩选区）
      e.preventDefault()
      e.stopPropagation()
    }
    const click = (e: MouseEvent) => {
      if (!mine(e)) return
      const h = hitAt(view, e, base)
      if (!h) return
      e.preventDefault()
      e.stopPropagation()
      const { link } = h
      const pos = h.page
      clickCite(e, h.el, () => (pos !== undefined ? pageCite(base, link.href!, view.state.doc.toString(), pos, link.label) : findCite(link, base, branch?.())), link.label)
    }
    view.dom.addEventListener('mousedown', down, true)
    view.dom.addEventListener('click', click, true)
    return {
      destroy() {
        view.dom.removeEventListener('mousedown', down, true)
        view.dom.removeEventListener('click', click, true)
      },
    }
  })
  return [look, clicks]
}

/** 按住 ⌘ 悬停弹出那一篇（task-hqula，peek/peek.tsx）用这几个认链接，和点一下、⌘点认的是同一个东西 */
export { pageCite, pageOfOpenPdf, type Found }
