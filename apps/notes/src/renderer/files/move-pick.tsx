/**
 * 「移到…」打字找的小弹层（task-4891y「加进左栏」⑦，图 /private/tmp/canvas-notes-visual/06-文件管理/4-加进左栏-浅.png）：
 * 目录树右键「移到…」、选了好几个时右键和底部「移到…」都弹它，代替系统菜单一层层套。
 * 头上一句「把「X」移到…」，下面一个框打字找（比的是整条路径），「刚挪去过」的最多 3 个排最前（打字时也筛它们），
 * 下面「全部文件夹」（打了字是「找到的」），右边灰字写在哪一层。本来就在的文件夹灰着点不了；数据库的记录文件夹、附件不列（app().allFolders() 已经去掉）；
 * 挪文件夹时它自己和它里面的不列。↑↓ 选、回车挪、esc 收起。「刚挪去过」记在本机（拖进文件夹也算）。
 * allowNew（剪藏去处、梦游去处、新建入口选文件夹时）：列表最后一行「新建文件夹…」（钉在列表下面，不跟着滚），点了就地输名字，建在当前选中的文件夹里（↑↓、打字选着的那个；
 * 没选就库的最外层），回车建好（同文件树的新建文件夹，cnFolder.make）直接当选了它。
 * FolderChip：「位置 [文件夹 ⌄]」那颗胶囊，点了弹 MovePicker 换地方。标题栏「+ 新建 ⌄」菜单底下、AI 记笔记「新建笔记…」都用这一颗（task-ger8k 统一）。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { useEffect, useMemo, useRef, useState } from 'react'
import { categoryRank } from '../../shared/categories'
import { INBOX } from '../../shared/layout'
import { app } from '../ctx/actions'
import { composing } from '../ime'
import { focusSoon } from '../focus-hold'
import { Popover } from '../shell/Shell'
import { folderLabel, vaultName } from '../vault-name'
import { FolderGlyph } from './look'
import { useT } from '../i18n'

const RECENT_KEY = 'cn.moveRecent'
const RECENT_MAX = 3

function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

/** 挪进了这个文件夹（弹层里挑的、拖进去的）：排到「刚挪去过」最前 */
export function noteMovedTo(folder: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([folder, ...loadRecent().filter((f) => f !== folder)].slice(0, RECENT_MAX)))
  } catch {
    // 记不住「刚挪去过」不影响挪
  }
}

const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const nameOf = (p: string) => (p ? p.split('/').pop()! : vaultName())
/** 最外层按分类表的先后（收件箱、课程……），别的按名字；同一枝里按路径 */
const byPlace = (a: string, b: string) => {
  const ta = a.split('/')[0]!
  const tb = b.split('/')[0]!
  return categoryRank(ta) - categoryRank(tb) || ta.localeCompare(tb, 'zh') || a.localeCompare(b, 'zh')
}

/**
 * paths：要挪的（一篇、一个文件夹或选中的几个）；what：头上那句里的名字（选了好几个时不给）；head：不是挪东西、只挑个地方时整句换掉（新建入口「放进哪个文件夹…」）；
 * dirs：其中哪些是文件夹（它们和它们里面的不能当去处）；onPick：挑好了去哪；
 * current：现在选着的去处（梦游对照改去处，'' 是库最外层）：打开时 ↑↓ 停在这一行、右边打勾，直接回车就是不变（也不算挪去过）；
 * 库里还没有这个文件夹（梦游收下时才建）也列出来，右边写「新建」。不给照旧
 */
export function MovePicker(props: { paths: string[]; what?: string; head?: string; dirs: string[]; anchor: HTMLElement; side?: 'right'; gap?: number; allowNew?: boolean; current?: string; onPick(folder: string): void; onClose(): void }) {
  const t = useT()
  const [q, setQ] = useState('')
  /** ↑↓ 选着第几行；null 是还没动过（停在 current 那一行，没给 current 是第一行） */
  const [kb, setKb] = useState<number | null>(null)
  /** 用键盘（↑↓）、打字选过一个：「新建文件夹…」建在它里面（指针经过不算，去点最后一行的路上会扫过别的行） */
  const [chose, setChose] = useState(false)
  /** 正在输新文件夹的名字 */
  const [making, setMaking] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // 弹层先藏着量好位置才露出来（Popover），藏着时 focus 不上：等它摆好再把光标放进框里，这中间打的字补进去（focus-hold.ts）
  useEffect(() => focusSoon(() => input.current), [])
  const parents = new Set(props.paths.map(parentOf))
  /** 都在同一个文件夹里：那一个灰着 */
  const here = parents.size === 1 ? [...parents][0]! : null
  const skip = (f: string) => props.dirs.some((d) => f === d || f.startsWith(d + '/'))
  const all = useMemo(() => {
    const fs = app().allFolders().filter((f) => !skip(f))
    // 现在选着的去处库里还没有（梦游收下时才建）：也列出来，不然光标停不上去，打开就回车会挪到别处
    if (props.current && !fs.includes(props.current)) fs.push(props.current)
    return ['', ...fs.sort(byPlace)]
  }, [props.paths.join('\n'), props.current])
  const fresh = (f: string) => !!props.current && f === props.current && !app().allFolders().includes(f)
  const w = q.trim().toLowerCase()
  const match = (f: string) => !w || (f || vaultName()).toLowerCase().includes(w)
  const recent = loadRecent().filter((f) => all.includes(f) && match(f))
  const rest = all.filter((f) => match(f) && !recent.includes(f))
  const list: { f: string; g: 'r' | 'a' }[] = [...recent.map((f) => ({ f, g: 'r' as const })), ...rest.map((f) => ({ f, g: 'a' as const }))]
  const live = list.filter((x) => x.f !== here)
  const start = props.current !== undefined ? Math.max(0, live.findIndex((x) => x.f === props.current)) : 0
  const at = kb ?? start
  const cur = live[Math.min(at, live.length - 1)]?.f
  const pick = (f: string) => {
    // 挑的就是现在选着的：没挪，不算挪去过
    if (f !== props.current) noteMovedTo(f)
    props.onClose()
    props.onPick(f)
  }
  // 打开时选着的那一行滚进看得见的地方（列表最高 320，深一层的文件夹在下面）
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    listRef.current?.querySelector('.mi.kb')?.scrollIntoView({ block: 'nearest' })
  }, [])
  /** 新文件夹建在哪 */
  const parent = chose && cur !== undefined ? cur : ''
  const make = async (name: string) => {
    if (!name.trim()) return setMaking(false)
    try {
      const f = await window.cnFolder.make(parent, name)
      app().refresh()
      pick(f)
    } catch (e) {
      app().notice(String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }
  let lastG = ''
  return (
    <Popover anchor={props.anchor} label={t('移到')} side={props.side} {...(props.gap !== undefined ? { gap: props.gap } : {})} onClose={props.onClose} className="movepick">
      <div className="mv-hd truncate">{props.head ?? (props.what ? t('把「{name}」移到…', { name: props.what }) : t('把选中的 {n} 个移到…', { n: props.paths.length }))}</div>
      <label className="mv-find">
        <Codicon name="search" size={14} />
        <input
          ref={input}
          type="search"
          // 只挑个地方（新建、剪藏去处，paths 空着）写「搜索文件夹」，挪东西写「移到文件夹」
          aria-label={props.paths.length ? t('移到文件夹') : t('搜索文件夹')}
          placeholder={props.paths.length ? t('移到文件夹（输入以搜索）') : t('搜索文件夹')}
          value={q}
          onChange={(e) => (setQ(e.target.value), setKb(0), setChose(!!e.target.value.trim()))}
          onKeyDown={(e) => {
            if (composing(e)) return
            if (e.key === 'ArrowDown') (e.preventDefault(), setChose(true), setKb(Math.min(live.length - 1, at + 1)))
            if (e.key === 'ArrowUp') (e.preventDefault(), setChose(true), setKb(Math.max(0, at - 1)))
            if (e.key === 'Enter' && cur !== undefined) (e.preventDefault(), pick(cur))
          }}
        />
      </label>
      <div className="mv-list" role="menu" aria-label={t('文件夹')} ref={listRef}>
        {list.map(({ f, g }) => {
          const head = g !== lastG ? <div className="mh">{g === 'r' ? t('最近使用') : w ? t('找到的') : t('全部文件夹')}</div> : null
          lastG = g
          const where = f ? parentOf(f) : null
          return (
            <div key={g + ':' + f} role="presentation">
              {head}
              <button
                className={'mi' + (f === cur && !making ? ' kb' : '')}
                role="menuitem"
                disabled={f === here}
                title={f === here ? t('本来就在这里') : folderLabel(f)}
                onMouseMove={() => f !== here && f !== cur && setKb(live.findIndex((x) => x.f === f))}
                onClick={() => pick(f)}
              >
                {f ? <FolderGlyph folder={f} size={14} /> : <Codicon name="library" size={14} />}
                <span className="truncate">{nameOf(f)}</span>
                {fresh(f) ? <span className="r">{t('新建')}</span> : where && <span className="r">{where}</span>}
                {props.current !== undefined && f === props.current && <Codicon name="check" size={14} className="ck" />}
              </button>
            </div>
          )
        })}
        {!list.length && <p className="mv-none">{t('没有名字里带「{q}」的文件夹', { q: q.trim() })}</p>}
      </div>
      {props.allowNew && (
        <div className="mv-foot">
          {making ? (
            <label className="mi mv-new">
              <Codicon name="new-folder" size={14} />
              <input
                autoFocus
                aria-label={t('新文件夹的名字')}
                placeholder={t('新文件夹')}
                onBlur={(e) => !e.currentTarget.value.trim() && setMaking(false)}
                onKeyDown={(e) => {
                  if (composing(e)) return
                  e.stopPropagation()
                  if (e.key === 'Enter') (e.preventDefault(), void make(e.currentTarget.value))
                  if (e.key === 'Escape') (e.preventDefault(), setMaking(false), input.current?.focus())
                }}
              />
              <span className="r">{parent ? t('建在「{name}」里', { name: nameOf(parent) }) : t('建在根目录')}</span>
            </label>
          ) : (
            <button className="mi" role="menuitem" onClick={() => setMaking(true)}>
              <Codicon name="new-folder" size={14} />
              <span className="truncate">{t('新建文件夹…')}</span>
            </button>
          )}
        </div>
      )}
    </Popover>
  )
}

/** 胶囊上写什么：最后一节；库本身写库名 */
export const folderShort = (folder: string) => folderLabel(folder).split('/').pop()!
/** 胶囊、菜单里文件夹的图标：收件箱、库本身、别的文件夹 */
export const folderIcon = (folder: string): CodiconName => (folder === INBOX ? 'inbox' : folder === '' ? 'root-folder' : 'folder')

/**
 * 「位置」后面那颗胶囊：图标 + 文件夹名 + ⌄，点了弹 MovePicker（头上「选择文件夹…」，现在选着的打勾、光标停在它上面），挑了就换；再点胶囊收起。
 * 小框贴在胶囊下面 gap 处（标题栏新建菜单给 10：胶囊下面还有底栏内边距 4 + 菜单内边距 6，小框不压住菜单）；下面放不下翻到胶囊上面。
 * onOpen：小框开着、收起（新建菜单开着小框时不因为别的收起）
 */
export function FolderChip(props: { folder: string; gap?: number; onChange(folder: string): void; onOpen?(open: boolean): void }) {
  const t = useT()
  const [at, setAt] = useState<HTMLElement | null>(null)
  const set = (el: HTMLElement | null) => {
    setAt(el)
    props.onOpen?.(el !== null)
  }
  return (
    <>
      <button
        className="fchip"
        aria-label={t('移到「{name}」', { name: folderShort(props.folder) })}
        title={folderLabel(props.folder)}
        aria-expanded={at !== null}
        // 小框开着时再点胶囊是收起：别让小框的「点外面就收」先收、这一下又打开
        onMouseDown={(e) => at && e.stopPropagation()}
        onClick={(e) => set(at ? null : e.currentTarget)}
      >
        <Codicon name={folderIcon(props.folder)} size={13} />
        <span className="truncate">{folderShort(props.folder)}</span>
        <Codicon name="chevron-down" size={11} />
      </button>
      {at && <MovePicker paths={[]} dirs={[]} head={t('选择文件夹…')} current={props.folder} anchor={at} {...(props.gap !== undefined ? { gap: props.gap } : {})} onPick={props.onChange} onClose={() => set(null)} />}
    </>
  )
}
