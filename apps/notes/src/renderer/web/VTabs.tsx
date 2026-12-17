/**
 * 网页栏左边的竖排标签条（task-xk3cn，照 Chrome 竖排标签；设计页 relay-from-dage/网页栏对标Chrome 第 2 节，原型 demo/index.html）。
 * 在地址栏那一排下面、只在网页旁边。收起 40 宽只露网站图标；鼠标停 250 毫秒从左边弹出 240 宽、盖在网页上，离开 300 毫秒收回
 * （划过、按着鼠标经过不弹；搜索框有字、右键菜单和分组弹层开着、正在拖时不收）；最上面「展开标签页」固定展开，挤开网页，
 * 最多占这一栏的 45%（最窄 160），记在本机。设置 › 网页和视频「鼠标悬停时展开标签页」关了只有点那颗才展开。
 * 标签的数据、右键里和网页有关的几项、关闭都是右栏网页（WebPanel）那一套，这里只管排法、分组、搜索、拖动。
 * 分组和 Chrome 插件建的组是同一份（main/web/ext-api/tab-groups.ts）。
 */
import { Codicon } from '@cn/design'
import { useDismiss } from '@cn/design/dismiss'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { TAB_GROUP_COLORS, type TabGroupView } from '../../shared/web-api'
import { showMenu, type MenuEntry } from '../ctx/menu'
import { useT } from '../i18n'
import { usePrefs } from '../settings-store'
import { decodeUrl } from '../url'
import { siteOf } from '../../shared/web-reader'
import { onPageEnter } from './page-outside'
import './vtabs.css'

/** 鼠标停多久弹出、离开多久收回（毫秒，DESIGN.md 网页栏一节） */
export const HOVER_IN = 250
export const HOVER_OUT = 300

const PIN_KEY = 'cn.webTabsPinned'
const readPin = () => {
  try {
    return localStorage.getItem(PIN_KEY) === '1'
  } catch {
    // 读不到本机存的：当没固定
    return false
  }
}
const writePin = (v: boolean) => {
  try {
    localStorage.setItem(PIN_KEY, v ? '1' : '0')
  } catch {
    // 存不下只是下次不记得
  }
}

/** 九种组色的名字（分组弹层里的色点，读屏念它） */
const COLOR_NAMES: Record<string, string> = { grey: '灰色', blue: '蓝色', red: '红色', yellow: '黄色', green: '绿色', pink: '粉色', purple: '紫色', cyan: '青色', orange: '橙色' }

export interface VTab {
  id: string
  url: string
  title: string
}

/** 拖动的落点：放在哪个标签前面（null 是最后）、落进哪一组（null 是不在组里）、横线画在哪 */
interface Slot {
  before: string | null
  group: number | null
  y: number
}

export function VTabs(props: {
  tabs: VTab[]
  active: string | null
  groups: TabGroupView[]
  /** 标签上写的名字（新标签页、没标题的写域名） */
  name(t: VTab): string
  icon(t: VTab): ReactNode
  loading(id: string): boolean
  /** 正在出声（playing）、出声但网站静音了（muted） */
  audio(id: string): 'playing' | 'muted' | null
  /** 配了笔记的网页：收起时图标右下角一个小记号；展开时名字后面那颗（点了打开配对的那篇） */
  paired(t: VTab): boolean
  pairMark(t: VTab): ReactNode
  /** 新标签页的键（⌘T），写在 + 的提示里 */
  newKey?: string
  closeKey?: string
  onActivate(id: string): void
  onClose(id: string): void
  /** 一次关好几个（关闭组） */
  onCloseTabs(ids: string[]): void
  onNew(): void
  onMute(id: string): void
  /** 拖动排序：挪到 before 前面 */
  onMove(id: string, before: string | null): void
  /** 右键菜单里和网页有关的几项：top 在分组那几项前面，rest 在后面 */
  menu(id: string): { top: MenuEntry[]; rest: MenuEntry[] }
}) {
  const t = useT()
  const hover = usePrefs((x) => x.web.hoverTabs)
  const [pinned, setPinned] = useState(readPin)
  const [open, setOpen] = useState(false)
  /** null：没在搜；'' 是搜索框开着还没打字 */
  const [query, setQuery] = useState<string | null>(null)
  const [sel, setSel] = useState(0)
  /** 开着的弹层：分组列表（贴着「标签页分组」那颗）、改某一组（组名块旁边） */
  const [grpMenu, setGrpMenu] = useState<HTMLElement | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [menuOn, setMenuOn] = useState(false)
  const [drag, setDrag] = useState<string | null>(null)
  const [slot, setSlot] = useState<Slot | null>(null)
  const [panelW, setPanelW] = useState(380)
  const nav = useRef<HTMLElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const grpBtn = useRef<HTMLButtonElement>(null)
  const tIn = useRef(0)
  const tOut = useRef(0)
  const inside = useRef(false)

  const wide = pinned || open
  const searching = query !== null && wide
  // 这些开着时鼠标离开也不收
  const hold = !!query || menuOn || !!grpMenu || editing !== null || drag !== null
  const holdRef = useRef(hold)
  holdRef.current = hold

  // 网页栏多宽：固定展开时最多占 45%（最窄 160，最宽 240）
  useLayoutEffect(() => {
    const host = nav.current?.closest('aside')
    if (!host) return
    const ro = new ResizeObserver(() => setPanelW(host.getBoundingClientRect().width || 380))
    ro.observe(host)
    return () => ro.disconnect()
  }, [])
  const pinW = Math.round(Math.min(240, Math.max(160, panelW * 0.45)))

  const collapse = () => {
    clearTimeout(tIn.current)
    clearTimeout(tOut.current)
    setOpen(false)
    if (!query) setQuery(null)
  }
  // 弹层、菜单关了以后鼠标已经在外面：照常 300 毫秒收回
  useEffect(() => {
    if (hold || !open || inside.current) return
    tOut.current = window.setTimeout(collapse, HOVER_OUT)
    return () => clearTimeout(tOut.current)
  }, [hold, open])
  useEffect(() => () => (clearTimeout(tIn.current), clearTimeout(tOut.current)), [])
  // 鼠标从条子挪进网页：网页是另一个进程画的，软件窗口收不到 pointerleave（量过：一次也不来），网页预加载报「挪进来了」就是离开。
  // 以前在网页上铺一层看不见的「接住」：测试窗口不上屏时浏览器的点击命中区不跟着刷新，那一层藏了以后点网页还会被它吃掉
  const leaveRef = useRef<() => void>(() => {})
  useEffect(() => onPageEnter(() => inside.current && leaveRef.current()), [])

  const togglePin = () => {
    const v = !pinned
    setPinned(v)
    writePin(v)
    setOpen(false)
    if (!v && !query) setQuery(null)
  }

  // 当前标签滚进看得见的地方（换标签、开关标签、展开收起时）
  useEffect(() => {
    const el = list.current
    const cur = el?.querySelector<HTMLElement>('.vt-tab.on')
    if (!el || !cur) return
    const top = cur.offsetTop - el.offsetTop
    if (top < el.scrollTop) el.scrollTop = top - 4
    else if (top + cur.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = top + cur.offsetHeight - el.clientHeight + 4
  }, [props.active, props.tabs.length, wide])

  const groupOf = (id: string) => props.groups.find((g) => g.keys.includes(id)) ?? null

  // ---------------------------------------------------------------- 搜索：标题和网址都搜，不分大小写
  const q = (query ?? '').trim().toLowerCase()
  const shown = q ? props.tabs.filter((x) => props.name(x).toLowerCase().includes(q) || decodeUrl(x.url).toLowerCase().includes(q)) : props.tabs
  useEffect(() => setSel(0), [q])
  const startSearch = () => {
    clearTimeout(tIn.current)
    setOpen(true)
    setQuery((v) => v ?? '')
    search.current?.focus()
  }
  const endSearch = () => {
    setQuery(null)
    if (!inside.current) setOpen(false)
  }
  const mark = (s: string) => {
    if (!q) return s
    const i = s.toLowerCase().indexOf(q)
    if (i < 0) return s
    return (
      <>
        {s.slice(0, i)}
        <mark>{s.slice(i, i + q.length)}</mark>
        {s.slice(i + q.length)}
      </>
    )
  }

  // ---------------------------------------------------------------- 右键菜单（系统菜单；开着时条子不收）
  async function tabMenu(id: string) {
    const g = groupOf(id)
    const others = props.groups.filter((x) => x !== g)
    const page = props.menu(id)
    const entries: MenuEntry[] = [
      ...page.top,
      { label: t('将标签页添加到新组'), run: () => void newGroup([id]) },
      others.length > 0 && { label: t('添加到组'), submenu: others.map((x) => ({ label: x.title || t('{n} 个标签页', { n: x.keys.length }), run: () => void window.cnWeb.tabGroup({ op: 'add', id: x.id, keys: [id] }) })) },
      g && { label: t('从组中移除'), run: () => void window.cnWeb.tabGroup({ op: 'ungroup', keys: [id] }) },
      '-',
      ...page.rest,
    ]
    setMenuOn(true)
    try {
      await showMenu(entries)
    } finally {
      setMenuOn(false)
    }
  }

  async function newGroup(keys: string[]) {
    const id = await window.cnWeb.tabGroup({ op: 'create', keys })
    if (id === null) return
    setOpen(true)
    setEditing(id)
  }

  // ---------------------------------------------------------------- 鼠标停住弹出、离开收回
  const enter = (e: React.PointerEvent) => {
    // 弹出时条子变宽、盖到了鼠标最后停的地方（鼠标其实已经挪进网页，软件窗口只记得它挪出去那一下）：浏览器补的这一下不算进来
    if (open && !e.movementX && !e.movementY) return
    inside.current = true
    clearTimeout(tOut.current)
    if (pinned || open || !hover || e.buttons) return
    clearTimeout(tIn.current)
    tIn.current = window.setTimeout(() => setOpen(true), HOVER_IN)
  }
  const leave = () => {
    inside.current = false
    clearTimeout(tIn.current)
    if (pinned || !open || holdRef.current) return
    tOut.current = window.setTimeout(collapse, HOVER_OUT)
  }
  leaveRef.current = leave
  // 等着弹出时按下了鼠标（开始选字、拖东西）：不弹
  const move = (e: React.PointerEvent) => {
    // 鼠标从网页挪回条子：上一次是网页报的「挪进网页」（软件窗口以为鼠标一直在条子上，不再发 pointerenter），挪动就算进来
    if (!inside.current) return enter(e)
    if (e.buttons && !open) clearTimeout(tIn.current)
  }

  // ---------------------------------------------------------------- 拖动排序：落点一道 2 像素强调色横线；拖进一组就进那一组，拖出组就出组
  function slotAt(y: number): Slot | null {
    const el = list.current
    if (!el) return null
    const rows = [...el.querySelectorAll<HTMLElement>('[data-row]')]
    if (!rows.length) return null
    const rect = (r: HTMLElement) => r.getBoundingClientRect()
    let i = rows.findIndex((r) => y < rect(r).top + rect(r).height / 2)
    if (i < 0) i = rows.length
    const below = rows[i]
    const above = rows[i - 1]
    const gid = (r: HTMLElement | undefined) => (r?.dataset.gid ? Number(r.dataset.gid) : null)
    // 落进哪一组：下面那个是组里的标签就是那一组；在组里最后一个标签的下半截也算那一组
    let group = below?.dataset.row === 'tab' ? gid(below) : null
    if (group === null && above?.dataset.row === 'tab' && gid(above) !== null && y <= rect(above).bottom + 1) group = gid(above)
    // 放在哪个标签前面：组名块前面就是那一组第一个标签前面
    let before: string | null = null
    if (below?.dataset.row === 'tab') before = below.dataset.id!
    else if (below?.dataset.row === 'group') before = props.tabs.find((x) => groupOf(x.id)?.id === gid(below))?.id ?? null
    return { before, group, y: below ? rect(below).top - 1 : rect(above!).bottom + 1 }
  }
  const dragOver = (e: React.DragEvent) => {
    if (!drag) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const el = list.current!
    // 拖到条子上下边：自动滚
    const r = el.getBoundingClientRect()
    if (e.clientY < r.top + 24) el.scrollTop -= 8
    else if (e.clientY > r.bottom - 24) el.scrollTop += 8
    const at = slotAt(e.clientY)
    if (at && (at.y !== slot?.y || at.group !== slot?.group || at.before !== slot?.before)) setSlot(at)
  }
  const drop = (e: React.DragEvent) => {
    const id = drag
    const at = slotAt(e.clientY)
    setDrag(null)
    setSlot(null)
    if (!id || !at) return
    e.preventDefault()
    props.onMove(id, at.before)
    const was = groupOf(id)?.id ?? null
    if (at.group === was) return
    void window.cnWeb.tabGroup(at.group === null ? { op: 'ungroup', keys: [id] } : { op: 'add', id: at.group, keys: [id] })
  }

  // ---------------------------------------------------------------- 一行一行画：组名块 + 组里的标签；收起的组只露当前那个
  const rows: ReactNode[] = []
  let prev: number | null = null
  shown.forEach((x, i) => {
    const g = q ? null : groupOf(x.id)
    if (g && g.id !== prev) {
      const n = props.tabs.filter((y) => g.keys.includes(y.id)).length
      rows.push(
        <button
          key={'g' + g.id}
          className={'vt-gh tg-' + g.color + (g.collapsed ? ' collapsed' : '')}
          data-row="group"
          data-gid={g.id}
          aria-label={g.title ? t('标签页分组 {name}', { name: g.title }) : t('标签页分组')}
          aria-expanded={!g.collapsed}
          data-tip={wide ? undefined : g.title || t('{n} 个标签页', { n })}
          data-side="right"
          onClick={() => void window.cnWeb.tabGroup({ op: 'update', id: g.id, collapsed: !g.collapsed })}
          onContextMenu={(e) => (e.preventDefault(), setOpen(true), setEditing(g.id))}
        >
          <span className="vt-gdot" />
          <span className="vt-gt">{g.title}</span>
          {g.collapsed && <span className="vt-gn">{n}</span>}
          <Codicon name={g.collapsed ? 'chevron-right' : 'chevron-down'} size={12} className="vt-gch" />
        </button>,
      )
    }
    prev = g?.id ?? null
    if (g?.collapsed && x.id !== props.active) return
    const on = x.id === props.active
    const name = props.name(x)
    const site = /^https?:/i.test(x.url) ? siteOf(x.url) : ''
    const audio = props.audio(x.id)
    const paired = props.paired(x)
    rows.push(
      <div
        key={x.id}
        className={'vt-tab' + (on ? ' on' : '') + (g ? ' tg-in tg-' + g.color : '') + (searching && i === sel ? ' kb' : '') + (drag === x.id ? ' dragging' : '')}
        role="tab"
        aria-selected={on}
        data-row="tab"
        data-id={x.id}
        data-gid={g?.id}
        // 悬停卡（照 Chrome 的标签悬停卡，task-g69za）：只写标题和网站，不写带追踪参数的整条网址；贴在标签条外侧（网页那一格里），不盖住列表。
        // 收起时停 0.3 秒出；展开（停住弹出、固定展开）时名字看得见就不出，被省略号截断的那一行停 1.3 秒才出（Chrome 竖排标签条展开时的延时）
        data-tip={site && site !== name ? `${name}\n${site}` : name}
        data-tip-class="tip-card"
        data-tip-at=".vt"
        data-tip-delay={wide ? 1300 : 300}
        {...(wide ? { 'data-tip-clipped': '.vt-ti' } : {})}
        data-side="right"
        draggable
        onDragStart={(e) => (e.dataTransfer.setData('text/plain', x.url), (e.dataTransfer.effectAllowed = 'move'), setDrag(x.id))}
        onDragEnd={() => (setDrag(null), setSlot(null))}
        onContextMenu={(e) => (e.preventDefault(), void tabMenu(x.id))}
        onAuxClick={(e) => e.button === 1 && props.onClose(x.id)}
      >
        <button className="vt-tl" onClick={() => (props.onActivate(x.id), searching && q && endSearch())}>
          <span className="vt-ico">
            {props.loading(x.id) ? <Codicon name="loading" size={14} className="spin" /> : props.icon(x)}
            {!wide && audio && (
              <span className="vt-badge vt-aud" aria-hidden="true">
                <Codicon name={audio === 'muted' ? 'mute' : 'unmute'} size={9} />
              </span>
            )}
            {!wide && paired && (
              <span className={'vt-badge vt-pmk' + (audio ? ' up' : '')} aria-hidden="true">
                <Codicon name="note" size={9} />
              </span>
            )}
          </span>
          <span className="vt-ti">{mark(name)}</span>
        </button>
        {wide && paired && props.pairMark(x)}
        {wide && audio && (
          <button className="vt-mute" aria-label={audio === 'muted' ? t('取消网站静音') : t('将网站静音')} data-tip={audio === 'muted' ? t('取消网站静音') : t('将网站静音')} data-side="right" onClick={() => props.onMute(x.id)}>
            <Codicon name={audio === 'muted' ? 'mute' : 'unmute'} size={13} />
          </button>
        )}
        {wide && (
          <button className="vt-close" aria-label={t('关闭标签页')} data-tip={t('关闭标签页')} data-key={props.closeKey} data-side="right" onClick={() => props.onClose(x.id)}>
            <Codicon name="close" size={12} />
          </button>
        )}
      </div>,
    )
  })

  const navCls = 'vt' + (wide ? ' wide' : '') + (open && !pinned ? ' pop' : '') + (pinned ? ' pinned' : '')
  const listRect = list.current?.getBoundingClientRect()
  return (
    <div className={'vt-slot' + (pinned ? ' pinned' : '')} style={{ ['--vt-pin' as string]: pinW + 'px' }} data-testid="vtabs">
      <nav ref={nav} className={navCls} aria-label={t('标签页')} onPointerEnter={enter} onPointerLeave={leave} onPointerMove={move}>
        <div className="vt-top">
          <button
            className={'vt-btn vt-tog' + (pinned ? ' on' : '')}
            aria-label={pinned ? t('收起标签页') : t('展开标签页')}
            aria-pressed={pinned}
            data-tip={pinned ? t('收起标签页') : t('展开标签页')}
            data-side="right"
            onClick={togglePin}
          >
            <Codicon name={pinned ? 'layout-sidebar-left' : 'layout-sidebar-left-off'} size={16} />
          </button>
          {searching ? (
            <div className="vt-search">
              <Codicon name="search" size={14} />
              <input
                ref={search}
                autoFocus
                aria-label={t('标签页搜索')}
                placeholder={t('搜索标签页')}
                value={query ?? ''}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault()
                    setSel((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    const hit = shown[sel]
                    if (hit) props.onActivate(hit.id)
                    endSearch()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    endSearch()
                  }
                }}
              />
              <button className="vt-x" aria-label={t('清除')} onClick={endSearch}>
                <Codicon name="close" size={12} />
              </button>
            </div>
          ) : (
            <>
              <button ref={grpBtn} className={'vt-btn' + (grpMenu ? ' on' : '')} aria-label={t('标签页分组')} data-tip={wide ? undefined : t('标签页分组')} data-side="right" aria-expanded={!!grpMenu} onClick={(e) => setGrpMenu(grpMenu ? null : e.currentTarget)}>
                <Codicon name="layers" size={16} />
                <span className="vt-lab">{t('标签页分组')}</span>
              </button>
              <button className="vt-btn" aria-label={t('标签页搜索')} data-tip={wide ? undefined : t('标签页搜索')} data-side="right" onClick={startSearch}>
                <Codicon name="search" size={16} />
                <span className="vt-lab">{t('标签页搜索')}</span>
              </button>
            </>
          )}
        </div>
        <div className="vt-sep" />
        <div className="vt-list" ref={list} role="tablist" aria-label={t('标签页')} aria-orientation="vertical" onDragOver={dragOver} onDrop={drop} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setSlot(null)}>
          {rows}
          {q && !shown.length && <div className="vt-none">{t('无匹配的标签页')}</div>}
        </div>
        <div className="vt-bot">
          <button className="vt-new" aria-label={t('新标签页')} data-tip={t('新标签页')} data-key={props.newKey} data-side="right" onClick={props.onNew}>
            <Codicon name="add" size={15} />
          </button>
        </div>
      </nav>
      {slot &&
        listRect &&
        createPortal(<i className="ab-drop-line" data-testid="vt-drop-line" style={{ left: listRect.left + (slot.group !== null && wide ? 12 : 4), width: listRect.width - (slot.group !== null && wide ? 16 : 8), top: slot.y - 1 }} />, document.body)}
      {grpMenu && (
        <GroupMenu
          anchor={grpMenu}
          groups={props.groups}
          count={(g) => props.tabs.filter((y) => g.keys.includes(y.id)).length}
          canAdd={!!props.active}
          onPick={(g) => {
            setGrpMenu(null)
            if (g.collapsed) void window.cnWeb.tabGroup({ op: 'update', id: g.id, collapsed: false })
            setTimeout(() => list.current?.querySelector(`.vt-gh[data-gid="${g.id}"]`)?.scrollIntoView({ block: 'nearest' }), 50)
          }}
          onEdit={(g) => (setGrpMenu(null), setOpen(true), setEditing(g.id))}
          onNew={() => (setGrpMenu(null), props.active && void newGroup([props.active]))}
          onClose={() => setGrpMenu(null)}
        />
      )}
      {editing !== null && (
        <GroupEditor
          key={editing}
          group={props.groups.find((g) => g.id === editing) ?? null}
          anchor={() => list.current?.querySelector<HTMLElement>(`.vt-gh[data-gid="${editing}"]`) ?? null}
          onCloseTabs={(g) => props.onCloseTabs(props.tabs.filter((y) => g.keys.includes(y.id)).map((y) => y.id))}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

/** 弹层的位置：贴在 anchor 右边 4、上沿对齐（below：在它下面 4、左边对齐），放不下往左、往上挪进窗口 */
function usePlace(anchor: () => HTMLElement | null, deps: unknown[], below = false) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const a = anchor()
    if (!el || !a) return
    const place = () => {
      const r = a.getBoundingClientRect()
      const w = el.offsetWidth
      const h = el.offsetHeight
      const left = below ? r.left : r.right + 4
      const top = below ? (r.bottom + 4 + h > innerHeight - 8 ? r.top - h - 4 : r.bottom + 4) : r.top
      setPos({ left: Math.max(8, Math.min(left, innerWidth - w - 8)), top: Math.max(8, Math.min(top, innerHeight - h - 8)) })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => ro.disconnect()
  }, deps)
  return { ref, style: pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' as const } }
}

/** 「标签页分组」：每一组（色点、组名、几个标签页，收起的写「已收起」），点一组展开并跳到那里；最下面「将当前标签页添加到新组」 */
function GroupMenu(props: {
  anchor: HTMLElement
  groups: TabGroupView[]
  count(g: TabGroupView): number
  canAdd: boolean
  onPick(g: TabGroupView): void
  onEdit(g: TabGroupView): void
  onNew(): void
  onClose(): void
}) {
  const t = useT()
  const { ref, style } = usePlace(() => props.anchor, [props.anchor])
  useDismiss(true, [ref, props.anchor], props.onClose)
  return createPortal(
    <div ref={ref} className="vt-menu vm-grp" role="dialog" aria-label={t('标签页分组')} style={style}>
      <div className="vm-h">{t('标签页分组')}</div>
      {props.groups.map((g) => (
        <div key={g.id} className="vm-row">
          <button className="vm-i" role="menuitem" onClick={() => props.onPick(g)}>
            <span className={'vm-dot tg-' + g.color} />
            <span className="vm-l truncate">{g.title || t('{n} 个标签页', { n: props.count(g) })}</span>
            <span className="vm-r">{g.collapsed ? t('已收起 · {n}', { n: props.count(g) }) : t('{n} 个标签页', { n: props.count(g) })}</span>
          </button>
          <button className="vm-ed" aria-label={t('编辑组「{name}」', { name: g.title || t('{n} 个标签页', { n: props.count(g) }) })} data-tip={t('编辑组')} onClick={() => props.onEdit(g)}>
            <Codicon name="edit" size={13} />
          </button>
        </div>
      ))}
      {props.groups.length > 0 && <div className="vm-sep" />}
      <button className="vm-i" role="menuitem" disabled={!props.canAdd} onClick={props.onNew}>
        <Codicon name="add" size={14} />
        <span className="vm-l">{t('将当前标签页添加到新组')}</span>
      </button>
    </div>,
    document.body,
  )
}

/** 改一组（右键组名块、分组列表里那颗笔）：组名、颜色、取消分组、关闭组。组名打一个字记一次 */
function GroupEditor(props: { group: TabGroupView | null; anchor(): HTMLElement | null; onCloseTabs(g: TabGroupView): void; onClose(): void }) {
  const t = useT()
  const g = props.group
  const [name, setName] = useState(g?.title ?? '')
  const input = useRef<HTMLInputElement>(null)
  // 组还没画出来（刚建）时等一帧再摆
  const [, tick] = useState(0)
  useEffect(() => {
    if (!props.anchor()) {
      const id = requestAnimationFrame(() => tick((n) => n + 1))
      return () => cancelAnimationFrame(id)
    }
  })
  // 贴在组名块下面（照 Chrome 改组的小窗）
  const { ref, style } = usePlace(props.anchor, [!!props.anchor(), g?.id], true)
  // 摆好了（看得见）再把光标放进组名
  const placed = !('visibility' in style)
  useEffect(() => {
    if (placed) input.current?.focus()
  }, [placed])
  useDismiss(true, [ref], props.onClose, { esc: 'late' })
  // 组被取消了（插件、别处）：关掉。刚建的组可能比列表先到一步：还没见过它时等着，不算被取消
  const seen = useRef(false)
  useEffect(() => {
    if (g) seen.current = true
    else if (seen.current) props.onClose()
  }, [g])
  if (!g) return null
  const save = (title: string) => void window.cnWeb.tabGroup({ op: 'update', id: g.id, title })
  return createPortal(
    <div ref={ref} className="vt-menu vm-edit" role="dialog" aria-label={t('编辑组')} style={style}>
      <input
        ref={input}
        className="vm-name"
        aria-label={t('组名')}
        placeholder={t('为此组命名')}
        value={name}
        onChange={(e) => (setName(e.target.value), save(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) props.onClose()
        }}
      />
      <div className="vm-colors" role="radiogroup" aria-label={t('颜色')}>
        {TAB_GROUP_COLORS.map((c) => (
          <button key={c} className={'vm-color tg-' + c + (g.color === c ? ' on' : '')} role="radio" aria-checked={g.color === c} aria-label={t(COLOR_NAMES[c]!)} data-tip={t(COLOR_NAMES[c]!)} onClick={() => void window.cnWeb.tabGroup({ op: 'update', id: g.id, color: c })}>
            {g.color === c && <Codicon name="check" size={12} />}
          </button>
        ))}
      </div>
      <div className="vm-sep" />
      <button className="vm-i" role="menuitem" onClick={() => (props.onClose(), void window.cnWeb.tabGroup({ op: 'remove', id: g.id }))}>
        <Codicon name="discard" size={14} />
        <span className="vm-l">{t('取消分组')}</span>
      </button>
      <button className="vm-i" role="menuitem" onClick={() => (props.onClose(), props.onCloseTabs(g))}>
        <Codicon name="close" size={14} />
        <span className="vm-l">{t('关闭组')}</span>
      </button>
    </div>,
    document.body,
  )
}

