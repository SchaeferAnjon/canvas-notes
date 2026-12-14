import { when } from '../shared/when'
import { useKeys } from './keys'
import { Codicon } from '@cn/design'
import { fileIcon } from './Palette'
import { useMemo, useState } from 'react'
import type { NoteFile } from '../shared/api'
import { titleOf } from '../shared/layout'
import { isOpened, RECENT_PAGE, type RecentGroup, type RecentItem, recentItems, recentOf, type RecentOpened } from '../shared/recent'
import { menuAt } from './ctx/menu'
import { useOpenedAt, useRecentWeb, useVaultFiles } from './files/store'
import { Progress } from './search/QuickOpen'
import { type ArchiveDays, INBOX_WARN } from '../shared/sidebar'
import { RenameInput } from './note-menu'
import { onFileMenu } from './ctx/file-menu'
import { GhostRows, MovedMark, type DreamPreview } from './dream/preview'
import { FileTree } from './files/FileTree'
import { vaultName } from './vault-name'
import { noteType, recentType, TypeChips, type TypeFilter, useSideType } from './files/type-filter'
import { HeadBtn, ViewHead } from './shell/Shell'
import './sidebar.css'
import type { Tab } from './tabs'
import { useNewNoteBusy } from './new-note-hold'
import { AiIcon, EngineLogo, useChatEngine } from './engine-logo'
import { usePrefs } from './settings-store'
import { useT } from './i18n'
import { onVaultLang, t, uiLang } from '../shared/i18n'
import { catName } from '../shared/categories'

/**
 * 左栏（2026-11-17 用户定 `左栏按维度组织`）：「文件」按位置（目录树）、「最近」按时间；
 * 分隔线下面是摘到活动栏的文件夹，各占一格（dir:<文件夹>）：都是它自己那一枝目录树（2026-11-18 方向 A「活动栏平铺」：
 * 收件箱、课程这些顶级分类也一样），底下一行「在「文件」里看位置」。梦游报告由 App 直接放 DreamPanel。
 */
export type SideView = 'files' | 'todo' | 'calendar' | 'recent' | 'dream' | 'growth' | 'desks' | 'trash' | `dir:${string}`
/** 课程、收件箱这两格的文件夹：照这个库磁盘上的名字（英文库是 Courses、Inbox，跟着开着的库换） */
export let COURSES = catName('课程')
export let INBOX_DIR = catName('收件箱')
onVaultLang(() => {
  COURSES = catName('课程')
  INBOX_DIR = catName('收件箱')
})
/** 一格的名字：摘出来的文件夹照磁盘上的名字，不翻 */
export const viewName = (v: SideView) => (v === 'files' ? t('文件') : v === 'todo' ? t('待办') : v === 'calendar' ? t('日历') : v === 'recent' ? t('最近') : v === 'dream' ? t('梦游报告') : v === 'growth' ? t('生长') : v === 'desks' ? t('书桌') : v === 'trash' ? t('最近删除') : v.slice(4).split('/').pop()!)

const EN_MONTH = { now: new Intl.DateTimeFormat('en-US', { month: 'long' }), old: new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }) }

/** 「最近」的组名：今天、这周、更早；每个月一组的英文用 Intl（「October」「October 2025」），中文照 shared/recent 给的 */
export function recentLabel(g: Pick<RecentGroup, 'key' | 'label'>): string {
  if (g.key === 'today') return t('今天')
  if (g.key === 'week') return t('这周')
  if (g.key === 'older') return t('更早')
  if (uiLang() !== 'en') return g.label
  const [y, m] = g.key.split('-').map(Number) as [number, number]
  const d = new Date(y, m - 1, 1)
  return (y === new Date().getFullYear() ? EN_MONTH.now : EN_MONTH.old).format(d)
}

export function Sidebar(props: {
  view: Exclude<SideView, 'dream' | 'growth' | 'desks' | 'todo' | 'calendar'>
  notes: NoteFile[]
  pins: string[]
  archiveDays: ArchiveDays
  active: Tab | null
  onOpenNote(path: string): void
  onOpenInbox(): void
  /** 中间开「最近」整页 */
  onOpenRecent(): void
  onOpenArchive(): void
  onNewNote(): void
  onNewBoard(): void
  onAskAi(): void
  /** 目录树里点了文件（md、PDF、HTML） */
  onOpenFile(path: string): void
  /** 「最近」里点了看过的网页：在右栏开 */
  onOpenWeb(url: string): void
  /** 收件箱堆多了：让 AI 分一分 */
  onTidy(): void
  /** 右键菜单里点了「重命名」后，在左栏原地改名 */
  onRename(path: string, name: string): void
  /** 梦游预览开着：notes 已经是改好以后的样子，挪来的行标「新」，收件箱里留影子 */
  preview?: DreamPreview | null
  onOpenFolder(folder: string): void
  /** 摘出来的文件夹底下「在「文件」里看位置」 */
  onShowInFiles(folder: string): void
}) {
  const t = useT()
  const { notes, active } = props
  const [renaming, setRenaming] = useState<string | null>(null)
  const boards = useMemo(() => new Map(notes.flatMap((n) => (n.board ? [[n.path, n.board.color] as const] : []))), [notes])
  /** 挂在别的笔记下面的（属性 所属白板 / 所属笔记，同一个文件夹里那一篇还在，task-wuv05）：子文件 → 那一篇，目录树里挂到它下面 */
  const subOf = useMemo(() => {
    const have = new Set(notes.map((n) => n.path.toLowerCase()))
    const real = new Map(notes.map((n) => [n.path.toLowerCase(), n.path]))
    return new Map(
      notes.flatMap((n) => {
        if (!n.parent) return []
        const dir = n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/') + 1) : ''
        const want = (dir + n.parent + '.md').toLowerCase()
        return have.has(want) && real.get(want) !== n.path ? [[n.path, real.get(want)!] as const] : []
      }),
    )
  }, [notes])
  const digests = useMemo(() => new Set(notes.flatMap((n) => (n.digest ? [n.path] : []))), [notes])
  const noteTypes = useMemo(() => new Map(notes.flatMap((n) => (noteType(n) === 'doc' ? [] : [[n.path, noteType(n)] as const]))), [notes])
  const activePath = active?.type === 'folder' ? active.folder : active && 'path' in active ? active.path : null
  const isOn = (path: string) => active?.type === 'note' && active.path === path
  const menu = (e: React.MouseEvent, path: string) => onFileMenu(e, path, { rename: () => setRenaming(path) })

  /** 一行笔记：图标（白板是它的颜色方块）、名字、右边时间或卡片数 */
  const row = (n: NoteFile, right?: React.ReactNode) => (
    <button key={n.path} className={'si' + (isOn(n.path) ? ' on' : '')} onClick={() => props.onOpenNote(n.path)} onContextMenu={(e) => menu(e, n.path)} title={n.path}>
      {n.board ? <i className="sw" style={{ background: n.board.color }} /> : <Codicon name={n.table ? 'database' : fileIcon(n.path, false, n.digest)} />}
      {renaming === n.path ? <RenameInput path={n.path} onDone={() => setRenaming(null)} onRename={props.onRename} /> : <span className="truncate">{titleOf(n.path)}</span>}
      {/* 数据库的一条：后面淡淡写是哪个表的，和普通笔记分得开 */}
      {n.table && renaming !== n.path && <span className="s-table truncate">{n.table}</span>}
      {props.preview?.preview.marks.get(n.path) && <MovedMark m={props.preview.preview.marks.get(n.path)!} pv={props.preview} />}
      {n.draft && <span className="tag-draft">{t('草稿')}</span>}
      {right !== undefined && <span className="c num">{right}</span>}
    </button>
  )

  const folder = props.view.startsWith('dir:') ? props.view.slice(4) : null
  const inboxN = folder === INBOX_DIR ? notes.filter((n) => n.kind === 'inbox').length : 0
  return (
    <aside className={'side' + (props.preview ? ' previewing' : '') + (props.view === 'files' || folder ? ' tree-mode' : '')} aria-label={viewName(props.view)}>
      {props.view === 'files' && (
        <FileTree
          title={t('文件')}
          vaultName={vaultName()}
          onNewNote={props.onNewNote}
          onNewBoard={props.onNewBoard}
          activePath={activePath}
          onOpen={props.onOpenFile}
          onOpenFolder={props.onOpenFolder}
          preview={props.preview ?? null}
          onRename={props.onRename}
          boards={boards}
          subOf={subOf}
          noteTypes={noteTypes}
          digests={digests}
          pins={props.pins}
        />
      )}
      {props.view === 'recent' && <RecentSide {...props} row={row} />}
      {folder && (
        <>
          <FileTree
            key={folder}
            vaultName={vaultName()}
            title={folder.split('/').pop()!}
            root={folder}
            onNewNote={props.onNewNote}
            onNewBoard={props.onNewBoard}
            activePath={activePath}
            onOpen={props.onOpenFile}
            onOpenFolder={props.onOpenFolder}
            preview={props.preview ?? null}
            onRename={props.onRename}
            boards={boards}
            subOf={subOf}
            noteTypes={noteTypes}
            digests={digests}
            pins={props.pins}
          />
          {/* 收件箱堆多了（超过 20 条）：底下多一行琥珀色「让 AI 分一分」（平时没有，和小样里的样子一样） */}
          {folder === INBOX_DIR && inboxN > INBOX_WARN && (
            <div className="sall s-warn">
              <button className="si s-tidy" aria-label={t('收件箱积压 {n} 条，可让 AI 分类到课程、周记、剪藏等', { n: inboxN })} data-tip={t('运行 /整理收件箱：仅提供建议，同意前不移动任何条目')} data-side="right" onClick={props.onTidy}>
                <AiIcon job="chat" size={14} />
                <span className="truncate">{t('收件箱积压 {n} 条 · AI 分类', { n: inboxN })}</span>
              </button>
            </div>
          )}
          <div className="sall s-loc">
            <button className="si" onClick={() => props.onShowInFiles(folder)}>
              <Codicon name="files" size={14} />
              <span className="truncate">{t('在「文件」中显示')}</span>
              <span className="c">{folder}/</span>
            </button>
          </div>
        </>
      )}
    </aside>
  )
}

type RowFn = (n: NoteFile, right?: React.ReactNode) => React.ReactNode

const KIND_ICON = { pdf: 'file-pdf', html: 'file-code', web: 'globe' } as const
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * 「最近」里打开过的 PDF、HTML、看过的网页（2026-11-24）：两行。第一行图标和名字（网页是标题），名字占满整行（默认栏宽 248 也露十几个字）；
 * 第二行小字：类型 · 问到第几页 · 时间（网页是 网页 · 域名 · 时间），有配对笔记的这一行右端一个「笔记」小字（点它开那篇笔记）。
 * 整行点了开它自己（网页在右栏开）；网页右键「从最近里去掉」
 */
function OpenedRow(props: { x: RecentOpened; now: number; on: boolean; onOpen(path: string): void; onOpenNote(path: string): void }) {
  const t = useT()
  const { x } = props
  const web = x.opened === 'web'
  const name = web ? x.title || hostOf(x.path) : (x.path.split('/').pop() ?? x.path).replace(/\.(pdf|html?)$/i, '')
  const kind = x.opened === 'pdf' ? 'PDF' : x.opened === 'html' ? 'HTML' : t('网页')
  const dot = <span className="s-dot">·</span>
  return (
    // 整行点都算（名字是那颗能用键盘按的按钮，点了冒到这一层）；「笔记」自己开笔记
    <div
      className={'si s-rec' + (props.on ? ' on' : '')}
      data-kind={x.opened}
      onClick={() => props.onOpen(x.path)}
      onContextMenu={(e) => (web ? void menuAt(e, [{ label: t('从最近里去掉'), run: () => window.cnWeb.removeRecent(x.path) }]) : onFileMenu(e, x.path))}
      title={x.path}
    >
      <Codicon name={KIND_ICON[x.opened]} />
      <div className="s-lines">
        <button className="s-main s-title" aria-label={`${name} · ${kind}`}>
          {name}
        </button>
        <div className="s-sub">
          <span className="s-kind">{kind}</span>
          {web && (
            <>
              {dot}
              <span className="s-host">{hostOf(x.path)}</span>
            </>
          )}
          {x.progress && x.progress.asked > 0 && (
            <>
              {dot}
              <span className="s-prog">
                <Progress p={x.progress} />
              </span>
            </>
          )}
          {dot}
          <span className="c num">{when(x.mtimeMs, { now: props.now })}</span>
          {x.note && (
            <button
              className="s-note"
              data-tip={t('开配对的笔记「{name}」', { name: titleOf(x.note) })}
              onClick={(e) => {
                e.stopPropagation()
                props.onOpenNote(x.note!)
              }}
            >
              {t('笔记')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** 「最近」：置顶 → 今天 → 这周 → 按月收起；底下只留「归档」 */
function RecentSide(props: Parameters<typeof Sidebar>[0] & { row: RowFn }) {
  const t = useT()
  const K = useKeys()
  const newBusy = useNewNoteBusy()
  /** 「问AI」画 AI 对话正在用的那家的标志（CN-127，设置里换了当场跟着换） */
  const engine = useChatEngine()
  const [sideType, setType] = useSideType()
  // 「附件」只在文件树里有：这里当「全部」
  const type = sideType === 'att' ? 'all' : sideType
  const { files } = useVaultFiles()
  const openedAt = useOpenedAt()
  const web = useRecentWeb()
  /** 笔记 + 打开过的 PDF、HTML（配对笔记并进去）+ 右栏看过的网页（2026-11-24） */
  const items = useMemo(() => recentItems(props.notes, files, openedAt, web), [props.notes, files, openedAt, web])
  /** 顶上那一排只出现有的几类 */
  const kinds = useMemo(() => [...new Set(items.map(recentType))] as TypeFilter[], [items])
  const [openMonths, setOpenMonths] = useState<Set<string>>(new Set())
  /** 名字叫「待办」的笔记默认不列（在左边「待办」格里；设置 › 文件「文件树里显示待办」打开才列，task-pd1d1） */
  const showTodo = usePrefs((s) => s.files.showTodo)
  const [shown, setShown] = useState<Record<string, number>>({})
  const now = Date.now()
  const m = useMemo(
    () => recentOf<RecentItem>(items, { pins: props.pins, now, archiveDays: props.archiveDays, keep: type === 'all' ? undefined : (n) => recentType(n) === type, hideTodo: !showTodo }),
    // now 每次渲染都变，只在笔记、置顶、筛选变了时重算
    [items, props.pins, props.archiveDays, type, showTodo],
  )
  const activePath = props.active && 'path' in props.active ? props.active.path : null
  const one = (x: RecentItem) => (isOpened(x) ? <OpenedRow key={x.path} x={x} now={now} on={activePath === x.path} onOpen={x.opened === 'web' ? props.onOpenWeb : props.onOpenFile} onOpenNote={props.onOpenNote} /> : props.row(x, when(x.mtimeMs, { now })))
  const group = (g: RecentGroup<RecentItem>) => {
    const folded = g.key !== 'today' && g.key !== 'week'
    const open = !folded || openMonths.has(g.key)
    const limit = shown[g.key] ?? RECENT_PAGE
    return (
      <div className="s-group" role="group" aria-label={recentLabel(g)} key={g.key}>
        {folded ? (
          <button className="si s-fold" aria-expanded={open} onClick={() => setOpenMonths((s) => (s.has(g.key) ? new Set([...s].filter((x) => x !== g.key)) : new Set([...s, g.key])))}>
            <Codicon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
            <span className="truncate">{recentLabel(g)}</span>
            <span className="c num">{t('{n} 篇', { n: g.items.length })}</span>
          </button>
        ) : (
          <div className="sh">{recentLabel(g)}</div>
        )}
        {open && g.items.slice(0, limit).map(one)}
        {open && g.items.length > limit && (
          <button className="si s-more" onClick={() => setShown((s) => ({ ...s, [g.key]: limit + RECENT_PAGE }))}>
            <span className="num">{t('还有 {n} 篇 · 再显示 {more} 篇', { n: g.items.length - limit, more: Math.min(RECENT_PAGE, g.items.length - limit) })}</span>
          </button>
        )}
      </div>
    )
  }
  return (
    <>
      <ViewHead
        title={t('最近')}
        sub={
          <span className="num" data-testid="recent-count">
            {t('{n} 篇', { n: m.total })}
          </span>
        }
      >
        <HeadBtn icon="new-file" label={t('新建笔记')} keys={K('new-note') ?? undefined} busy={newBusy} onClick={props.onNewNote} />
        <HeadBtn icon="layout" label={t('新建白板')} onClick={props.onNewBoard} />
        <HeadBtn icon="comment-discussion" glyph={<EngineLogo id={engine.id} size={15} />} label={t('问 AI')} keys={K('ask-ai') ?? undefined} onClick={props.onAskAi} />
        <HeadBtn icon="link-external" label={t('在中间打开')} onClick={props.onOpenRecent} />
      </ViewHead>
      <TypeChips value={type} onChange={setType} className="side-chips" kinds={kinds} />
      <nav className="nav" aria-label={t('笔记')}>
        {m.pinned.length > 0 && (
          <div className="s-group" role="group" aria-label={t('置顶')}>
            <div className="sh">
              <Codicon name="pinned" size={12} />
              {t('置顶')}
            </div>
            {m.pinned.map(one)}
          </div>
        )}
        {m.groups.map(group)}
        {props.preview && <GhostRows pv={props.preview} />}
        {!m.pinned.length && !m.groups.length && <p className="s-none">{type === 'all' ? t('尚无笔记') : t('没有这一类的笔记')}</p>}
      </nav>
      <div className="sall">
        <button
          className={'si' + (props.active?.type === 'archive' ? ' on' : '')}
          onClick={props.onOpenArchive}
          title={props.archiveDays ? t('{n} 天没改过的，左栏不显示', { n: props.archiveDays }) : t('未开启自动归档')}
        >
          <Codicon name="archive" />
          {t('归档')}
          <span className="c num" data-testid="archive-count">
            {t('{n} 篇', { n: m.archived })}
          </span>
        </button>
      </div>
    </>
  )
}
