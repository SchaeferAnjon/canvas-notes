/**
 * AI 标签里共用的几样（D 组「只有一个 AI」：读 PDF 和别处同一行对话、同一行「看得到」、同一个输入框位置）：
 * - AiHead：40 高的一行，「关联页面名 ⌄」对话菜单胶囊，右边「+」新对话（2026-11-20 工作区方向 A：「AI」两个字在标签上，收起是标签上的 ×、⌘J、⌘W）；
 *   胶囊写这段对话关联在哪（task-zd7g3，用户「能不能也显示出来它链接哪个文档或者文件夹」）：图标和文件树同一套（文件夹、文档、PDF…），
 *   没关联写「未关联页面」，悬停「关联文件夹 · 课程 › study project 2」；关联文件夹、文档时对话菜单里「在「文件」中显示」；
 * - 头下面「看得到」那一行是 @cn/ai-chat 的 SeenStrip（AiPanel、ReadingAi 各自交内容），一直在（2026-12-12 偏好「AI 看得到跟着眼前文档」：
 *   看着别处的对话时也不换成「这是在《X》问的」横条）；「切换到这一页的对话 ⌥⌘J」在它的 ⌄ 单子里（useFollowActs）；
 * 谁来答、模型、effort 三颗在输入框底行（composer.tsx，CN-91 方向 C），头上没有引擎胶囊。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { folderLook, useLeft } from './files/left-store'
import { INBOX, titleOf } from '../shared/layout'
import { type ConvoRow, convoGroup, type ConvPages, isMovedConvo, NO_PAGE, pageOfConvo, pathOf, readSrc } from '../shared/ai-chats'
import { fileIcon } from './Palette'
import { pagesNow, usePages } from './ai-pages'
import { when } from '../shared/when'
import * as C from './ai-chats'
import * as R from './reading/store'
import { useDismiss } from '@cn/design/dismiss'
import { useT } from './i18n'
import { useKey } from './keys'
import type { SeenAction } from '@cn/ai-chat/seen'
import { composing } from './ime'

/**
 * 这一格在看哪段对话（D 组 CN-132）：这里（当前页面）的，或者菜单里点开的别处的那段。
 * pick(null) 是回到这里；asks 数这里问了几问（菜单里「这里」那一行写「N问」，还没加载的地方读主进程记的）
 */
export interface DockNav {
  here: { key: string; label: string }
  /** kept：换了页面（含从 AI 回答里的引用 ⌘点开一篇），右栏留在这段（AI 对话绑页面方向 A，AiDock） */
  away: { key: string; label: string; kept?: boolean } | null
  pick(c: { key: string; label: string } | null): void
  asks(key: string): number | null
  /** 「留在这个对话」：这里是右栏网页自己那段、看着别处的那段时有（之后这个网页的引用、讲解都进看着的那段，ai-web-stay.ts） */
  stayHere?(): void
  /** 右栏开着的网页已经留在看着的这段了：⌄ 单子里不再给「留在这个对话」 */
  stayed?: boolean
  /** 中间这一页有几段对话（不算正看着的这段）：「看得到」⌄ 单子里「这页有 N 段对话 · 打开」 */
  hereCount?: number
  /** 换页时接上了这一页的对话：每接一次加一，胶囊闪一下 */
  joined?: number
  /** 看着的别处那段挂在这一页上（搬过来的、这页收起来的）：当这一页的对话（⌄ 单子里没有「切换到这一页的对话」，「+」照常新开这段） */
  onPage?: boolean
  /** 看着别处那段时点「+」：给这一页新开一段（这一页现在那段问过就收进对话菜单）并切过去，新对话认出这一页（2026-12-12） */
  newHere?(): void
  /** 对话菜单里点了一段：那个地方的那段（id 是点「+」收起来的那段），回到它接着问 */
  openRow(r: { key: string; label: string; id?: number }): void
  /** 看着的这段现在能不能搬（问过、没在答）：菜单画的时候问（答完那一下 AiHead 跟着重画，AiDock 不重画） */
  canMove?(): boolean
  /** 「关联到这一页」：看着的这段搬到中间这一页（一段只挂一页）；canMove 是 false 时菜单里没有 */
  bindHere?(): void
  /** 「取消关联」 */
  unbind?(): void
  /** 「在「文件」中显示」：左栏换到「文件」、展开到这个文件夹或文件、一圈外圈（同活动栏右键那一项，App.tsx showInFiles） */
  showInFiles?(path: string): void
}

/** 对话菜单「之前的对话」里的一段（读 PDF 点「+」收起来的，点了切回） */
export interface OlderChat {
  id: number
  /** 那段第一问的原话 */
  label: string
  /** 最后一次问答的时间 */
  at: number
  asks: number
  pick(): void
  /** 正在答：先不能切 */
  disabled?: boolean
}

export function AiHead(props: {
  /** 正在看的这段对话：key 认它关联在哪一页，label 是那一页的名字 */
  place: { key: string; label: string }
  /** 对话菜单：这里 / 最近在别处问的 / 全部对话… */
  nav: DockNav
  /** 「+」的悬停说明 */
  newTip: string
  newDisabled?: boolean
  onNew(): void
  /** 这里以前的几段（读 PDF 的「+」收起来的） */
  older?: OlderChat[]
}) {
  const t = useT()
  C.useRuns()
  const [open, setOpen] = useState(false)
  // 对话菜单：点胶囊和菜单以外任何地方、按 Esc、窗口失焦都收起，再点胶囊是收起不是重开（CN-88）
  const box = useRef<HTMLDivElement>(null)
  useDismiss(open, [box], () => setOpen(false))
  // 看着别处那段时「+」是给中间这一页开新对话（偏好「AI 看得到跟着眼前文档」：想单问这篇就按「+」），那段正在答不挡它
  const toHere = !!props.nav.away && !props.nav.onPage && !!props.nav.newHere
  usePages()
  const link = linkOf(props.place, pagesNow(), t)
  return (
    <div className="aih">
      <div className="convbox" ref={box}>
        <button key={props.nav.joined ?? 0} className={'conv' + (open ? ' open' : '') + (props.nav.joined ? ' joined' : '')} data-testid="ai-conv" aria-label={t('对话：{name}', { name: link.label })} data-tip={open ? undefined : link.tip} data-side="below" data-tip-in="aside" data-link={link.kind} data-icon={link.icon} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Codicon name={link.icon} size={13} className="ic" />
          <span className="t">{link.label}</span>
          {C.unseenElsewhere(props.nav.away?.key ?? props.nav.here.key) && <span className="rm dot" data-testid="ai-conv-dot" title={t('其他对话已回答，未读')} />}
          <Codicon name="chevron-down" size={12} className="cv" />
        </button>
        {open && <ConvMenu nav={props.nav} older={props.older ?? []} close={() => setOpen(false)} />}
      </div>
      <span className="acts">
        <button aria-label={t('新对话')} data-testid="ai-new" data-tip={toHere ? t('新对话：《{name}》', { name: props.nav.here.label }) : props.newTip} data-side="below" disabled={!toHere && props.newDisabled} onClick={toHere ? props.nav.newHere : props.onNew}>
          <Codicon name="add" size={16} />
        </button>
      </span>
    </div>
  )
}

/**
 * 对话菜单、全部对话里一段的状态（AI 对话同时跑）：正在答一个小转圈，排着队「排第 N」，答完了还没看一个点（看了就没了）
 */
function RunMark(props: { k: string }) {
  const t = useT()
  C.useRuns()
  if (C.runningAt(props.k))
    return (
      <span className="rm" data-testid="ai-run-spin" title={t('正在答')}>
        <Codicon name="loading" size={12} className="spin" />
      </span>
    )
  const q = C.queuedAt(props.k)
  if (q)
    return (
      <span className="rm q" data-testid="ai-run-queue">
        {t('排第 {n}', { n: q.n })}
      </span>
    )
  if (C.unseenAt(props.k)) return <span className="rm dot" data-testid="ai-run-dot" title={t('已回答，未读')} />
  return null
}

/** 「这里」先列几段、「最近在别处问的」列几页（全部在「全部对话…」里） */
const RECENT = 5

/** 一页（「最近在别处问的」一行、「全部对话」一组）：网页按网站归，画布今日问的、没挂页面的、找回的各一组 */
interface PageGroup {
  key: string
  name: string
  /** 灰色小字的路径「课程 › study project 2」（网页、首页这些没有） */
  path: string
  /** 组头前面的图标：和文件树、标签上同一套（文件夹、文档、PDF、网页、首页…） */
  icon: CodiconName
  /** 图标染哪个文件夹的颜色（和文件树里那个文件夹同色，files/look.tsx）：文件夹自己、文档 / PDF 所在的文件夹、收件箱；没有时染主题的 --acc-t */
  folder: string | null
  rows: ConvoRow[]
}

/** 不是文件的地方（标签上的图标，App.tsx TAB_ICON） */
const PLACE_ICON: Record<string, CodiconName> = {
  home: 'home',
  inbox: 'inbox',
  recent: 'clockface',
  archive: 'archive',
  todo: 'checklist',
  calendar: 'calendar',
  growth: 'graph',
  trash: 'trash',
  dream: 'wand',
  legacy: 'history',
}

/** 这一页染哪个文件夹的颜色 */
function pageFolder(page: string): string | null {
  if (page.startsWith('folder:')) return page.slice(7)
  if (page === 'inbox') return INBOX
  const path = page.startsWith('file:') ? page.slice(5) : (readSrc(page) ?? '')
  if (!path || path.startsWith('web:') || !path.includes('/')) return null
  return path.slice(0, path.lastIndexOf('/'))
}

function pageIcon(page: string): CodiconName {
  if (page.startsWith('file:')) return fileIcon(page.slice(5))
  if (page.startsWith('folder:')) return 'folder'
  if (page.startsWith('diff:')) return 'git-compare'
  if (page.startsWith('page:')) return 'globe'
  const src = readSrc(page)
  if (src) return src.startsWith('web:') ? 'globe' : fileIcon(src)
  return PLACE_ICON[page] ?? 'comment-discussion'
}

/** 胶囊写的：这段对话关联在哪（kind 给测试、样式认）；tip 是悬停的全名和路径「关联文件夹 · 课程 › study project 2」 */
export interface ConvLink {
  kind: 'folder' | 'doc' | 'page' | 'none'
  icon: CodiconName
  label: string
  tip: string
  /** 库里的路径：「在「文件」中显示」定位到它；不是库里的文件、文件夹是 null */
  path: string | null
}

export function linkOf(place: { key: string; label: string }, pages: ConvPages, t: ReturnType<typeof useT>): ConvLink {
  const page = pageOfConvo(place.key, pages)
  if (page === NO_PAGE || isMovedConvo(page)) return { kind: 'none', icon: 'comment-discussion', label: t('未关联页面'), tip: t('未关联页面'), path: null }
  // 不是一页的（左栏多选「问AI」那段「已选中 3 个」、空白页、以前全库一份的、找回的）：照写它的名字，不算关联
  if (!/^(file|folder|read|page|diff):/.test(page) && !PLACE_ICON[page]) return { kind: 'none', icon: page === 'picked' ? 'list-selection' : 'comment-discussion', label: place.label, tip: place.label, path: null }
  const where = (name: string) => [...pathOf(page), name].join(' › ')
  if (page.startsWith('folder:')) {
    const path = page.slice(7)
    return { kind: 'folder', icon: 'folder', label: place.label, tip: t('关联文件夹 · {path}', { path: where(path.split('/').pop() || path) }), path }
  }
  const src = page.startsWith('file:') ? page.slice(5) : readSrc(page)
  if (src && !src.startsWith('web:')) {
    const name = page.startsWith('file:') ? titleOf(src) : src.split('/').pop() || src
    return { kind: 'doc', icon: pageIcon(page), label: place.label, tip: t('关联文档 · {path}', { path: where(name) }), path: src }
  }
  return { kind: 'page', icon: pageIcon(page), label: place.label, tip: t('关联页面 · {name}', { name: place.label }), path: null }
}

/** 这段归哪一组（shared/ai-chats.ts convoGroup）：组名、路径、图标 */
function groupOf(r: ConvoRow, pages: ConvPages, t: ReturnType<typeof useT>): Omit<PageGroup, 'rows'> {
  const g = convoGroup(r.key, pages)
  switch (g.kind) {
    case 'today':
      return { key: g.key, name: t('画布今日'), path: '', icon: 'checklist', folder: null }
    case 'nopage':
      return { key: g.key, name: t('未关联页面'), path: '', icon: 'comment-discussion', folder: null }
    case 'recovered':
      return { key: g.key, name: t('恢复的对话'), path: '', icon: 'history', folder: null }
    case 'site':
      return { key: g.key, name: g.host, path: '', icon: 'globe', folder: null }
    case 'page':
      // 搬过来挂到这页的：名字是表里记的那页的名字
      return { key: g.key, name: g.page === r.key ? r.label : (pages[r.key]?.label ?? r.label), path: g.path.join(' › '), icon: pageIcon(g.page), folder: pageFolder(g.page) }
  }
}

function groupRows(rows: ConvoRow[], pages: ConvPages, t: ReturnType<typeof useT>): PageGroup[] {
  const m = new Map<string, PageGroup>()
  for (const r of rows) {
    const g = groupOf(r, pages, t)
    const had = m.get(g.key)
    if (had) had.rows.push(r)
    else m.set(g.key, { ...g, rows: [r] })
  }
  // 组按最近问的排；组里新的在前
  return [...m.values()].map((g) => ({ ...g, rows: g.rows.sort((a, b) => b.at - a.at) })).sort((a, b) => b.rows[0]!.at - a.rows[0]!.at)
}

const sameRow = (a: { key: string; id?: number }, b: { key: string; id?: number }) => a.key === b.key && a.id === b.id

/**
 * 对话菜单（2026-11-24 用户「对话菜单按文件夹和页归组」）：
 * - 「这里」：这一页的几段（现在这段、点「+」收起来的、挂到这页的），新的在上，一行是第一句话 + 时间 · 几问，正看着的打勾，多于 5 段收成「还有 N 段…」；
 * - 「最近在别处问的」：一行一页（页名 + 灰色路径 +「3 段 · 今天 13:35」），点页名回到那页最近那段，右边箭头展开那页的几段；网页按网站归；
 * - 「关联到这一页《X》」「取消关联」（看着的这段能挂、挂着时才有）、「全部对话…」（按文件夹归组、能搜，见 AllConvos）
 */
function ConvMenu(props: { nav: DockNav; older: OlderChat[]; close(): void }) {
  const t = useT()
  /** 看着别处那段时「这里」那一行（这一页现在那段）标上 ⌥⌘J：和「看得到」⌄ 单子里的「切换到…」同一件事 */
  const followKey = useKey('ai-follow')
  const { here, away } = props.nav
  const [rows, setRows] = useState<ConvoRow[] | null>(null)
  const [all, setAll] = useState(false)
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  usePages()
  const pages = pagesNow()
  useEffect(() => {
    let live = true
    // 刚问完、还没存盘的（存盘有 300 毫秒的等）先存掉，再问主进程要：刚问过的那份 PDF、那个地方也列得出来
    void Promise.all([R.flushSaves(), C.flush()])
      .then(() => window.cn.aiConvos())
      .then((l) => live && setRows(l))
    return () => {
      live = false
    }
  }, [])
  const go = (r: ConvoRow | { key: string; label: string; id?: number }) => {
    props.close()
    props.nav.openRow(r)
  }
  /** 正看着的那段：别处的那段，或这里现在这段 */
  const shown = { key: away?.key ?? here.key }
  // 这一页收起来的几段：看着这里时照这一格读进来的（读 PDF 的旧记录读进来时才拆成几段），看着别处时照主进程记的
  const olderHere: ConvoRow[] | null = away ? null : props.older.map((o) => ({ key: here.key, id: o.id, first: o.label, label: here.label, at: o.at, asks: o.asks, hay: o.label }))
  const list = olderHere ? (rows ?? []).filter((r) => !(r.key === here.key && r.id !== undefined)).concat(olderHere) : (rows ?? [])
  const onHere = (r: ConvoRow) => r.key === here.key || pageOfConvo(r.key, pages) === here.key
  const mine = list.filter(onHere).sort((a, b) => b.at - a.at)
  // 这里现在这段还没问过：照样一行（「还没问过」，问过以前几段写「新对话」），点了回到它
  const hereNow = !mine.some((r) => r.key === here.key && r.id === undefined)
  const hereAsks = props.nav.asks(here.key) ?? 0
  const groups = groupRows(
    list.filter((r) => !onHere(r)),
    pages,
    t,
  )
  const busy = (r: ConvoRow) => r.id !== undefined && !!props.older.find((o) => o.id === r.id)?.disabled
  const timeOf = (at: number) => (at ? when(at, { time: true }) : '')
  const convRow = (r: ConvoRow, sub = false) => {
    const on = sameRow(r, shown) && r.id === undefined
    const isHereNow = !sub && !!away && followKey && r.key === here.key && r.id === undefined
    return (
      <button
        key={`${r.key}#${r.id ?? ''}`}
        className={'it' + (sub ? ' nest' : '')}
        role="menuitemradio"
        aria-checked={on}
        data-testid={r.id !== undefined ? 'ai-older' : 'ai-convo'}
        disabled={busy(r)}
        title={busy(r) ? t('答完再切') : `${r.first || r.label} · ${t('{n} 问', { n: r.asks })}`}
        onClick={() => go(r)}
      >
        <span className="ck">{on && <Codicon name="check" size={12} />}</span>
        <span className="lb">{r.first || r.label}</span>
        {r.id === undefined && <RunMark k={r.key} />}
        <span className="r">{sub ? timeOf(r.at) : [timeOf(r.at), t('{n} 问', { n: r.asks })].filter(Boolean).join(' · ')}</span>
        {isHereNow && <kbd className="k">{followKey}</kbd>}
      </button>
    )
  }
  if (all) return <AllConvos rows={list} groups={[...(mine.length ? [{ key: here.key, name: t('这一页 · {name}', { name: here.label }), path: '', icon: pageIcon(here.key), folder: pageFolder(here.key), rows: mine }] : []), ...groups]} shown={shown} onPick={go} />
  const hereRows = mine.slice(0, more ? undefined : hereNow ? RECENT - 1 : RECENT)
  const hidden = mine.length - hereRows.length
  const shownPage = pageOfConvo(shown.key, pages)
  /** 看着的这段关联的文件夹、文档在库里的路径（「在「文件」中显示」） */
  const shownPath = linkOf({ key: shown.key, label: '' }, pages, t).path
  const canMove = !!props.nav.canMove?.()
  return (
    <div className="convmenu" role="menu" aria-label={t('对话')}>
      <div className="mh">{t('这里')}</div>
      {hereNow && (
        <button className="it" role="menuitemradio" aria-checked={!away} data-testid="ai-convo" onClick={() => go({ key: here.key, label: here.label })}>
          <span className="ck">{!away && <Codicon name="check" size={12} />}</span>
          <span className="lb">{here.label}</span>
          <RunMark k={here.key} />
          <span className="r">{hereAsks ? t('{n} 问', { n: hereAsks }) : mine.length ? t('新对话') : t('尚未提问')}</span>
          {away && followKey && <kbd className="k">{followKey}</kbd>}
        </button>
      )}
      {hereRows.map((r) => convRow(r))}
      {hidden > 0 && (
        <button className="it more" role="menuitem" onClick={() => setMore(true)}>
          <span className="ck" />
          <span className="lb">{t('还有 {n} 段…', { n: hidden })}</span>
        </button>
      )}
      {groups.length > 0 && (
        <>
          <div className="sep" />
          <div className="mh">{t('最近在别处问的')}</div>
          {groups.slice(0, RECENT).map((g) => {
            const on = g.rows.some((r) => sameRow(r, shown))
            const n = g.rows.length
            return (
              <div key={g.key} className="pgrp">
                <div className="pgrow">
                  <button className="it pg" role="menuitemradio" aria-checked={on} data-testid="ai-page" title={[g.path, g.name].filter(Boolean).join(' › ')} onClick={() => go(g.rows[0]!)}>
                    <span className="ck">{on && <Codicon name="check" size={12} />}</span>
                    <span className="lb">{g.name}</span>
                    {g.path && <span className="path">{g.path}</span>}
                    {(() => {
                      const live = g.rows.find((r) => r.id === undefined && (C.busyAt(r.key) || C.unseenAt(r.key)))
                      return live ? <RunMark k={live.key} /> : null
                    })()}
                    <span className="r">{[t('{n} 段', { n }), timeOf(g.rows[0]!.at)].filter(Boolean).join(' · ')}</span>
                  </button>
                  <button className={'fold' + (open === g.key ? ' open' : '')} aria-label={t('展开《{name}》的几段', { name: g.name })} aria-expanded={open === g.key} onClick={() => setOpen((x) => (x === g.key ? null : g.key))}>
                    <Codicon name="chevron-right" size={12} />
                  </button>
                </div>
                {open === g.key && g.rows.map((r) => convRow(r, true))}
              </div>
            )
          })}
        </>
      )}
      <div className="sep" />
      {props.nav.showInFiles && shownPath && (
        <button className="it" role="menuitem" data-testid="ai-show-in-files" onClick={() => (props.close(), props.nav.showInFiles!(shownPath))}>
          <span className="ck">
            <Codicon name="files" size={12} />
          </span>
          <span className="lb">{t('在「文件」中显示')}</span>
        </button>
      )}
      {canMove && props.nav.bindHere && shownPage !== here.key && (
        <button className="it" role="menuitem" onClick={() => (props.close(), props.nav.bindHere!())}>
          <span className="ck">
            <Codicon name="pin" size={12} />
          </span>
          <span className="lb">{t('关联到这一页《{name}》', { name: here.label })}</span>
        </button>
      )}
      {canMove && props.nav.unbind && shownPage !== NO_PAGE && (
        <button className="it" role="menuitem" onClick={() => (props.close(), props.nav.unbind!())}>
          <span className="ck">
            <Codicon name="close" size={12} />
          </span>
          <span className="lb">{t('取消关联')}</span>
        </button>
      )}
      <button className="it" role="menuitem" onClick={() => setAll(true)}>
        <span className="ck">
          <Codicon name="history" size={12} />
        </span>
        <span className="lb">{t('全部对话…')}</span>
      </button>
    </div>
  )
}

/**
 * 组头的图标（2026-11-25 用户「文件夹可以按主题变色更好」）：染那个文件夹在文件树里的颜色，同一个 .fglyph.tint（深色主题往 --t1 掺 30%，files/look.css）；
 * 没有文件夹颜色的（网页、首页、画布今日、没挂页面、没染色的文件夹）染主题的 --acc-t
 */
function GroupIcon(props: { icon: CodiconName; folder: string | null }) {
  useLeft()
  const color = props.folder !== null ? folderLook(props.folder).color : null
  return (
    <span className={'gi' + (color ? ' fglyph tint' : '')} data-testid="ai-group-icon" style={color ? ({ color, '--fc': color } as CSSProperties) : undefined}>
      <Codicon name={props.icon} size={14} />
    </span>
  )
}

/** 「全部对话」：同一个菜单里换成按文件夹、页归组的全部（「课程 › study project 2 › 情绪识别调研 · 3 段」），这一页的在最上面，能搜，点一段回到它接着问 */
function AllConvos(props: { rows: ConvoRow[]; groups: PageGroup[]; shown: { key: string }; onPick(r: ConvoRow): void }) {
  const t = useT()
  const [q, setQ] = useState('')
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (g: PageGroup, r: ConvoRow) => {
    const text = `${r.first}\n${r.hay}\n${g.name}\n${g.path}`.toLowerCase()
    return words.every((w) => text.includes(w))
  }
  const shownGroups = props.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => hit(g, r)) })).filter((g) => g.rows.length)
  return (
    <div className="convmenu wide" role="menu" aria-label={t('对话')}>
      <div className="mh">{t('全部对话')}</div>
      <input className="find" type="search" autoFocus placeholder={t('搜对话')} aria-label={t('搜对话')} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => !composing(e) && e.key === 'Enter' && shownGroups[0] && props.onPick(shownGroups[0].rows[0]!)} />
      <div className="all">
        {shownGroups.map((g) => (
          <div key={g.key} className="agrp" data-testid="ai-all-group">
            {/* 组头（2026-11-25 用户「目录和文字需要明显的区分开」）：图标 + 「课程 › ecp › Lecture05.pdf」12 --t2，右边「2 段」--t3；对话行 13 --t1 */}
            <div className="gh" title={[g.path, g.name].filter(Boolean).join(' › ')}>
              <GroupIcon icon={g.icon} folder={g.folder} />
              {g.path && <span className="path">{`${g.path} › `}</span>}
              <span className="nm">{g.name}</span>
              <span className="n">{t('{n} 段', { n: g.rows.length })}</span>
            </div>
            {g.rows.map((r) => {
              const on = sameRow(r, props.shown) && r.id === undefined
              return (
                <button key={`${r.key}#${r.id ?? ''}`} className="it" role="menuitemradio" aria-checked={on} data-testid="ai-all-row" onClick={() => props.onPick(r)}>
                  <span className="ck">{on && <Codicon name="check" size={12} />}</span>
                  <span className="lb">{r.first || r.label}</span>
                  {r.id === undefined && <RunMark k={r.key} />}
                  <span className="r">{when(r.at, { time: true })}</span>
                </button>
              )
            })}
          </div>
        ))}
        {!shownGroups.length && <div className="none">{q ? t('没搜到') : t('尚未提问')}</div>}
      </div>
    </div>
  )
}

/**
 * 「看得到」⌄ 单子最后的动作（2026-12-12，偏好「AI 看得到跟着眼前文档」，替掉以前顶上「这是在《X》问的 · 切换到…」那一行）：
 * - 看着别处的对话（换页留着的、菜单里点开的，不是挂在这一页上的）：「切换到《这一页》的 AI ⌥⌘J」，这一页有对话时「这页有 N 段对话 · 打开 ⌥⌘J」；
 * - 这里是右栏网页自己那段、看着别处那段时：「留在这个对话」（之后这个网页的引用、讲解都进看着的那段）。
 * 「看得到」那一行本身一直写中间正在看的那一篇（AiPanel 照 props.tab 画），对话和历史不换。
 */
export function useFollowActs(nav: DockNav): SeenAction[] {
  const t = useT()
  const key = useKey('ai-follow')
  if (!nav.away || nav.onPage) return []
  const n = nav.hereCount ?? 0
  return [
    ...(nav.stayHere && !nav.stayed ? [{ key: 'stay', icon: 'pin', label: t('留在这个对话'), run: nav.stayHere, testid: 'ai-stay-here' }] : []),
    {
      key: 'follow',
      icon: 'comment-discussion',
      label: n ? t('这页有 {n} 段对话 · 打开', { n }) : t('切换到《{name}》的 AI', { name: nav.here.label }),
      ...(key ? { shortcut: key } : {}),
      run: () => nav.pick(null),
      testid: 'ai-follow',
    },
  ]
}

/**
 * 读 PDF 时 AI 那一格换成笔记：头「note 笔记 <名字> 笔记.md · 问着就记，不用整理」，右边「在中间打开」「收起 ⌘W」。
 * 收起只有这一颗（和 AI 那一页的「收起 ⌘J」同一个位置、同一个样子），不另外放 ×。
 * 左边和笔记正文、上格历史的头对齐（16、图标 16、间距 10）；后半句放不下时整句不露（不截半句），悬停看全
 */
