/**
 * 剪藏到哪（剪藏去处重新设计，2026-11-27 用户定，设计页「剪藏去处重新设计」）：这个网站还没配对时，剪、问之前问一次。两种问法：
 * - 小菜单（AskMenu）：中间开着一篇文档时，挂在网页小条下面。头一行「剪藏到」，下面「放进当前笔记 ↵」「换一篇…」「新建笔记…」｜「放进收件箱」，
 *   点一行就生效，回车是亮着的那行（默认第一行）；同标题栏「+」的新建菜单（.shell-menu.pop12）。
 * - 选择框（ClipPicker）：中间什么都没开、小菜单点了「换一篇…」「新建笔记…」、地址栏小牌「换一篇…」、底栏「换一篇」。
 *   照 ⌘K 摆在窗口上方正中（.pal-back：顶边 84、后面一层淡遮罩，点遮罩、Esc 关）；左边文件夹（「最近」剪进去过的、「全部文件夹」，
 *   图标和颜色同左栏，下一层缩进 14），右边那个文件夹里的笔记，第一行「新建笔记」名字先填网页标题、点进去能改。
 * 怎么剪、配对、底栏那句由 flow.ts 管，这里只问。
 */
import { Codicon } from '@cn/design'
import { useDismiss } from '@cn/design/dismiss'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { categoryRank } from '../../shared/categories'
import { titleOf } from '../../shared/layout'
import { when } from '../../shared/when'
import { FolderGlyph } from '../files/look'
import { useT } from '../i18n'
import { composing } from '../ime'
import { keyFor } from '../keys'
import { FloatPop, type PopAnchor } from '../pop-place'
import './web-notes.css'

/** 小菜单里点了哪一行 */
export type MenuPick = 'center' | 'other' | 'new' | 'inbox'

/** 选择框里选了一篇，或在一个文件夹里新建一篇（name 是改过的名字） */
export type Picked = { kind: 'note'; path: string } | { kind: 'new'; dir: string; name: string }

/** 选择框里列的一篇 */
export interface PickFile {
  path: string
  mtimeMs: number
}

export interface PickReq {
  /** 新建那一行先填的名字（网页标题去掉网站名、视频标题） */
  title: string
  /** 第一次停在哪个文件夹 */
  dir: string
  /** 库里的文件夹（同「移到…」：数据库记录、附件不列） */
  folders: readonly string[]
  /** 库里的笔记 */
  files: readonly PickFile[]
  /** 最近剪进去过的文件夹（左栏「最近」） */
  recent: readonly string[]
  /** 现在配对的那篇（换一篇时打勾，选它主按钮灰着） */
  current?: string | null
  /** 小菜单点的「新建笔记…」：亮着新建那一行，光标进名字 */
  fresh?: boolean
}

type Req = ({ kind: 'menu'; at: PopAnchor; center: string } | ({ kind: 'pick' } & PickReq)) & { seq: number; done(v: unknown): void }

let req: Req | null = null
let seq = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach((s) => s())

function ask<T>(o: { kind: 'menu'; at: PopAnchor; center: string } | ({ kind: 'pick' } & PickReq)): Promise<T | null> {
  req?.done(null)
  return new Promise((resolve) => {
    const mine = ++seq
    req = {
      ...o,
      seq: mine,
      done: (v) => {
        if (req?.seq === mine) req = null
        emit()
        resolve(v as T | null)
      },
    }
    emit()
  })
}

/** 中间开着文档时问一次（小菜单）；取消是 null */
export const askMenu = (at: PopAnchor, center: string) => ask<MenuPick>({ kind: 'menu', at, center })

/** 选择框；取消是 null */
export const askPick = (o: PickReq) => ask<Picked>({ kind: 'pick', ...o })

export function ClipAskHost() {
  const r = useSyncExternalStore(
    (cb) => (subs.add(cb), () => void subs.delete(cb)),
    () => req,
  )
  if (!r) return null
  return r.kind === 'menu' ? <AskMenu key={r.seq} r={r} /> : <ClipPicker key={r.seq} r={r} />
}

/** 焦点放进弹层：弹层刚挂上、网页还拿着焦点时 focus 不一定上得去，一帧帧再放，最多 30 帧（同新建菜单 NewMenu）；返回撤掉的函数 */
function focusSoon(get: () => HTMLElement | null): () => void {
  let raf = 0
  const tryFocus = (n: number) => {
    const el = get()
    el?.focus({ preventScroll: true })
    if (document.activeElement !== el && n > 0) raf = requestAnimationFrame(() => tryFocus(n - 1))
  }
  raf = requestAnimationFrame(() => tryFocus(30))
  return () => cancelAnimationFrame(raf)
}

// ---------------------------------------------------------------- 小菜单

function AskMenu({ r }: { r: Extract<Req, { kind: 'menu' }> }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const rows: { k: MenuPick; icon: 'file' | 'arrow-swap' | 'new-file' | 'inbox'; label: string }[] = [
    { k: 'center', icon: 'file', label: t('保存到当前笔记') },
    { k: 'other', icon: 'arrow-swap', label: t('换一篇…') },
    { k: 'new', icon: 'new-file', label: t('新建笔记…') },
    { k: 'inbox', icon: 'inbox', label: t('保存到收件箱') },
  ]
  const [hi, setHi] = useState(0)
  // 弹层先量好位置才摆好、焦点还在网页里：一帧帧等到焦点进来为止（回车就是亮着的那行；同新建菜单）
  useEffect(() => focusSoon(() => ref.current), [])
  // 网页还拿着焦点时按的 Esc（网页预加载报过来）也关；弹层里自己的 Esc 先处理
  useDismiss(true, [ref], () => r.done(null), { esc: 'late' })
  const onKey = (e: React.KeyboardEvent) => {
    if (composing(e)) return
    if (e.key === 'Escape') return (e.preventDefault(), e.stopPropagation(), r.done(null))
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return (e.preventDefault(), setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length))
    if (e.key === 'Enter') return (e.preventDefault(), r.done(rows[hi]!.k))
  }
  const enter = keyFor('enter')
  return (
    <FloatPop at={r.at} gap={6} className="shell-menu pop12 cask" role="menu" aria-label={t('剪藏到')} data-testid="clip-ask" onKeyDown={onKey}>
      <div ref={ref} tabIndex={-1} className="cask-in">
        <div className="mh">{t('剪藏到')}</div>
        {rows.map((x, i) => (
          <div key={x.k} role="presentation">
            {x.k === 'inbox' && <div className="ms" />}
            <button type="button" role="menuitem" className={'pi' + (i === hi ? ' hi' : '')} data-k={x.k} onMouseMove={() => setHi(i)} onClick={() => r.done(x.k)}>
              <Codicon name={x.icon} />
              <span className="t">{x.label}</span>
              {x.k === 'center' && (
                <span className="r">
                  <span className="rt">{titleOf(r.center)}</span>
                  {enter && <kbd>{enter}</kbd>}
                </span>
              )}
            </button>
          </div>
        ))}
      </div>
    </FloatPop>
  )
}

// ---------------------------------------------------------------- 选择框

const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const nameOf = (p: string) => p.split('/').pop()!
/** 最外层按分类表的先后（收件箱、课程……），别的按名字；同一枝里按路径（同「移到…」） */
const byPlace = (a: string, b: string) => {
  const ta = a.split('/')[0]!
  const tb = b.split('/')[0]!
  return categoryRank(ta) - categoryRank(tb) || ta.localeCompare(tb, 'zh') || a.localeCompare(b, 'zh')
}

function ClipPicker({ r }: { r: Extract<Req, { kind: 'pick' }> }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const findRef = useRef<HTMLInputElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState('')
  const [dir, setDir] = useState(r.current ? parentOf(r.current) : r.dir)
  /** 右边亮着哪一行：'new' 是新建那一行，不然是那篇的路径 */
  const [hi, setHi] = useState<string>(r.current && !r.fresh ? r.current : 'new')
  const [name, setName] = useState(r.title)
  const folders = useMemo(() => [...r.folders].sort(byPlace), [r.folders])
  const w = q.trim().toLowerCase()
  const recent = r.recent.filter((d) => folders.includes(d))
  const shownDirs = w ? folders.filter((f) => nameOf(f).toLowerCase().includes(w)) : folders
  const notes = useMemo(() => {
    const md = r.files.filter((f) => /\.md$/i.test(f.path) && nameOf(f.path) !== '待办.md') // 不翻：收件箱的待办文件名
    const list = w ? md.filter((f) => titleOf(f.path).toLowerCase().includes(w)) : md.filter((f) => parentOf(f.path) === dir)
    return [...list].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, w ? 50 : 200)
  }, [r.files, dir, w])
  const rows = ['new', ...notes.map((n) => n.path)]
  const hiNote = hi === 'new' ? null : hi
  const same = !!hiNote && hiNote === r.current
  const go = hiNote ? (r.current ? (same ? t('更换笔记') : t('切换到《{name}》', { name: titleOf(hiNote) })) : t('保存到《{name}》', { name: titleOf(hiNote) })) : t('新建笔记')
  const ok = hiNote ? !same : !!name.trim()
  const done = () => {
    if (!ok) return
    r.done(hiNote ? { kind: 'note', path: hiNote } : { kind: 'new', dir, name: name.trim() })
  }

  useEffect(() => focusSoon(() => (r.fresh ? nameRef.current : findRef.current)), [])
  // 停着的那篇、文件夹滚进看得见的地方
  useEffect(() => {
    box.current?.querySelectorAll('.pi.sel, .pi.hi').forEach((e) => e.scrollIntoView({ block: 'nearest' }))
  }, [dir, hi])
  useDismiss(true, [box], () => r.done(null), { esc: 'late' })

  const step = (d: 1 | -1) => {
    const i = Math.max(0, rows.indexOf(hi))
    setHi(rows[Math.max(0, Math.min(rows.length - 1, i + d))]!)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (composing(e)) return
    if (e.key === 'Escape') return (e.preventDefault(), e.stopPropagation(), r.done(null))
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return (e.preventDefault(), step(e.key === 'ArrowDown' ? 1 : -1))
    // 回车是主按钮（底下「取消」「放进…」两颗按钮自己管回车）
    if (e.key === 'Enter' && !(e.target instanceof Element && e.target.closest('.ft'))) return (e.preventDefault(), done())
  }
  const pickDir = (f: string) => {
    setDir(f)
    setQ('')
    setHi(r.current && parentOf(r.current) === f ? r.current : 'new')
  }
  const enter = keyFor('enter')
  const where = dir.split('/').join(' / ')

  // 选着的文件夹在「最近」里时只亮「最近」那一行（同一个文件夹在下面「全部文件夹」里不再亮）
  const recentRowSel = !w && recent.includes(dir)
  const dirRow = (f: string, key: string, recentRow: boolean) => {
    const depth = recentRow || w ? 0 : f.split('/').length - 1
    const right = recentRow || w ? parentOf(f) : ''
    return (
      <button
        type="button"
        key={key}
        role="option"
        aria-selected={dir === f}
        className={'pi' + (dir === f && (recentRow || !recentRowSel) ? ' sel' : '')}
        style={depth ? { paddingLeft: 8 + depth * 14 } : undefined}
        title={f}
        onClick={() => pickDir(f)}
      >
        <FolderGlyph folder={f} size={14} />
        <span className="t">{nameOf(f)}</span>
        {right && <span className="r">{nameOf(right)}</span>}
      </button>
    )
  }
  return createPortal(
    <div className="pal-back cpick-back" data-testid="clip-pick-back">
      <div ref={box} className="shell-menu pop12 cpick" role="dialog" aria-label={t('剪藏到')} data-testid="clip-pick" onKeyDown={onKey}>
        <div className="hd">
          {/* 标题用菜单共用的 .mh（同小菜单、小牌菜单，标题样式全软件一处改） */}
          <span className="mh">{t('剪藏到')}</span>
          <label className={'find' + (w ? ' on' : '')}>
            <Codicon name="search" size={14} />
            <input ref={findRef} aria-label={t('搜索文件夹、笔记')} placeholder={t('搜索文件夹、笔记')} value={q} onChange={(e) => (setQ(e.target.value), setHi('new'))} />
          </label>
        </div>
        <div className="cols">
          <div className="col" role="listbox" aria-label={t('文件夹')}>
            {!w && recent.length > 0 && <div className="gh">{t('最近')}</div>}
            {!w && recent.map((f) => dirRow(f, 'r:' + f, true))}
            {<div className="gh">{w ? t('找到的') : t('全部文件夹')}</div>}
            {shownDirs.map((f) => dirRow(f, 'a:' + f, false))}
          </div>
          <div className="col" role="listbox" aria-label={t('笔记')} ref={listRef}>
            <div className="where">
              <Codicon name="folder" size={12} />
              <span className="truncate">{where}</span>
            </div>
            <div className={'pi newrow' + (hi === 'new' ? ' hi' : '')} role="option" aria-selected={hi === 'new'} data-k="new" onClick={() => (setHi('new'), nameRef.current?.focus())}>
              <Codicon name="new-file" />
              <span className="lead">{t('新建笔记')}</span>
              <input ref={nameRef} className="nm" aria-label={t('新笔记名称')} value={name} onFocus={() => setHi('new')} onChange={(e) => setName(e.target.value)} />
            </div>
            {notes.map((n) => (
              <button type="button" key={n.path} role="option" aria-selected={hi === n.path} className={'pi' + (hi === n.path ? ' hi' : '')} data-path={n.path} onClick={() => setHi(n.path)} onDoubleClick={() => (setHi(n.path), n.path !== r.current && r.done({ kind: 'note', path: n.path }))}>
                <Codicon name="file" />
                <span className="t">{titleOf(n.path)}</span>
                <span className="r">{w ? parentOf(n.path).split('/').join(' / ') : when(n.mtimeMs)}</span>
                {n.path === r.current && <Codicon name="check" size={14} className="ck" />}
              </button>
            ))}
          </div>
        </div>
        <div className="ft">
          <span className="sp" />
          <button type="button" className="btn btn-ghost" onClick={() => r.done(null)}>
            {t('取消')}
          </button>
          <button type="button" className="btn btn-primary" disabled={!ok} data-testid="clip-pick-go" onClick={done}>
            <span className="bt">{go}</span>
            {enter && <kbd>{enter}</kbd>}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
