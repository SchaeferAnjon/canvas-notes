/**
 * 标签条右端「N 个标签 ⌄」点开的列表（2026-11-27 用户选「标签开多了」方案一，设计页 179 效果图「点开列表打了『线性』」）：
 * 顶上搜索框（打开就能打字，名字和文件夹名里找，右边「找到 / 一共」）；「按文件夹 / 按最近查看」两格（记在本机）；
 * 按文件夹时组头是文件夹图标 + 名字 + 篇数，正在看的那行选中底色、右边「正在看」，每行悬停出 ×（点了关那一个，列表不收）；
 * 底下两颗：「关闭 3 天未查看的（N）」「关闭其他」，都能在底栏撤回。↑↓ 走、↵ 打开、esc 收起。筛、分组的规矩在 tab-list.ts。
 */
import { Codicon } from '@cn/design'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../i18n'
import { useKeys } from '../keys'
import { groupTabs, splitHit, tabOrder, type TabRow, type TabsBy } from '../tab-list'
import type { Seen } from '../tab-seen'
import { Popover } from './Shell'

const BY_KEY = 'cn.tabsListBy'
const loadBy = (): TabsBy => {
  try {
    return localStorage.getItem(BY_KEY) === 'recent' ? 'recent' : 'folder'
  } catch {
    return 'folder'
  }
}

export interface TabsListRow extends TabRow {
  icon: React.ReactNode
  /** 只剩一个首页时不能关 */
  closable: boolean
}

export function TabsList(props: {
  anchor: HTMLElement
  rows: TabsListRow[]
  current: string | null
  seen: Seen
  /** 3 天没看的那几个（正在看的不算） */
  stale: string[]
  onPick(id: string): void
  onCloseOne(id: string): void
  onCloseMany(ids: string[]): void
  onClose(): void
}) {
  const t = useT()
  const K = useKeys()
  const [q, setQ] = useState('')
  const [by, setBy] = useState<TabsBy>(loadBy)
  const g = useMemo(() => groupTabs(props.rows, q, by, props.seen), [props.rows, q, by, props.seen])
  const order = tabOrder(g)
  /** ↑↓ 走到的那一行；没走过就是正在看的那行（筛掉了就第一行） */
  const [hl, setHl] = useState<string | null>(null)
  const at = order.some((r) => r.id === hl) ? hl : order.some((r) => r.id === props.current) ? props.current : (order[0]?.id ?? null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // 弹层先藏着量好位置才露出来，藏着时 focus 不上：一帧帧等到 focus 上为止（同新建菜单）
  useEffect(() => {
    let raf = 0
    const tryFocus = (n: number) => {
      input.current?.focus({ preventScroll: true })
      if (document.activeElement !== input.current && n > 0) raf = requestAnimationFrame(() => tryFocus(n - 1))
    }
    raf = requestAnimationFrame(() => tryFocus(30))
    return () => cancelAnimationFrame(raf)
  }, [])
  // 走到的那行滚进来
  useEffect(() => {
    if (at) list.current?.querySelector(`[data-row-id="${CSS.escape(at)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at])
  const pickBy = (b: TabsBy) => {
    setBy(b)
    try {
      localStorage.setItem(BY_KEY, b)
    } catch {
      // 记不住下次回到按文件夹
    }
  }
  const mark = (text: string) => {
    const p = splitHit(text, q)
    return p ? (
      <>
        {p[0]}
        <mark>{p[1]}</mark>
        {p[2]}
      </>
    ) : (
      text
    )
  }
  const row = (r: TabsListRow) => (
    <div
      key={r.id}
      className={'tl-row' + (r.id === props.current ? ' on' : '') + (r.id === at ? ' at' : '')}
      role="option"
      aria-selected={r.id === props.current}
      data-row-id={r.id}
      onMouseMove={() => r.id !== hl && setHl(r.id)}
      onClick={() => props.onPick(r.id)}
    >
      {r.icon}
      <span className="truncate">{mark(r.name)}</span>
      {r.id === props.current && <span className="r">{t('当前查看')}</span>}
      {r.closable && (
        <button className="x" aria-label={t('关闭「{name}」', { name: r.name })} onClick={(e) => (e.stopPropagation(), props.onCloseOne(r.id))}>
          <Codicon name="close" size={11} />
        </button>
      )}
    </div>
  )
  const others = props.rows.filter((r) => r.id !== props.current && r.closable).map((r) => r.id)
  const key = K('tab-list')
  return (
    <Popover anchor={props.anchor} label={t('打开的标签页')} className="pop12 tabs-pop" align="end" gap={6} onClose={props.onClose}>
      <label className="tl-find">
        <Codicon name="search" size={14} />
        <input
          ref={input}
          value={q}
          placeholder={t('搜索标签页')}
          aria-label={t('搜索标签页')}
          spellCheck={false}
          onChange={(e) => (setQ(e.target.value), setHl(null))}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!order.length) return
              const i = order.findIndex((r) => r.id === at)
              setHl(order[(i + (e.key === 'ArrowDown' ? 1 : order.length - 1)) % order.length]!.id)
            } else if (e.key === 'Enter' && at) {
              e.preventDefault()
              props.onPick(at)
            }
          }}
        />
        <span className="n num">{q.trim() ? `${g.hits} / ${props.rows.length}` : (key ?? props.rows.length)}</span>
      </label>
      <div className="tl-seg" role="radiogroup" aria-label={t('排序')}>
        <button role="radio" aria-checked={by === 'folder'} className={by === 'folder' ? 'on' : ''} onClick={() => pickBy('folder')}>
          {t('按文件夹')}
        </button>
        <button role="radio" aria-checked={by === 'recent'} className={by === 'recent' ? 'on' : ''} onClick={() => pickBy('recent')}>
          {t('按最近查看')}
        </button>
      </div>
      <div className="tl-rows" role="listbox" aria-label={t('打开的标签页')} ref={list}>
        {g.loose.map(row)}
        {g.groups.map((x) => (
          <div key={x.folder} role="group" aria-label={x.name}>
            <div className="tl-gh">
              <Codicon name="folder" size={13} />
              <span className="truncate">{mark(x.name)}</span>
              <span className="r num">{x.rows.length}</span>
            </div>
            {x.rows.map(row)}
          </div>
        ))}
        {!order.length && <div className="tl-none">{t('没有找到')}</div>}
      </div>
      <div className="tl-ft">
        <button disabled={!props.stale.length} onClick={() => props.onCloseMany(props.stale)}>
          <Codicon name="close" size={12} />
          {props.stale.length ? t('关闭 3 天未查看的（{n}）', { n: props.stale.length }) : t('关闭 3 天未查看的')}
        </button>
        <button disabled={!others.length} onClick={() => props.onCloseMany(others)}>
          <Codicon name="close" size={12} />
          {t('关闭其他')}
        </button>
      </div>
    </Popover>
  )
}
