/**
 * 网页栏以外放插件的地方（2026-12-12 设计页「插件放哪和插件规范」，用户定顶栏右边为默认）：顶栏左边、顶栏右边、窗口最右一列三选一（设置 › 插件），
 * 和几处共用的：右键插件图标那张菜单（名字、设置、五种放法、管理插件）、拼图里插件那几行（右边图钉是「固定到这一处」）。
 *
 * 排的是两种：自带插件（有网页栏那一颗的，RendererPlugin）和别人的插件清单里写的顶栏图标（canvas_notes.contributes.toolbar，核心线的
 * useToolbarItems，小窗是核心线的 ToolbarPopup，没响应时它顶上写「没有响应 · 重新载入 · 停用」）。放没放在顶栏照 plugins/place.ts（清单给的默认、用户改过的）。
 *
 * 排法照设计页量过的：只排固定了的；一颗 28 宽、间隔 2，和网页栏那一排一样大；拼图一直在，放不下的留在拼图里；
 * 顶栏右边从右往左（拼图贴着「隐藏右栏」左边 8，最左一颗离搜索框至少 28，留够拖窗口的空白）；顶栏左边从「+ 新建」右边往右，
 * 连拼图都放不下时「+ 新建」收成「+」；最右一列排在「历史」下面，一道短横线隔开，一格 34、图标 20。
 *
 * 顶栏上点开的小窗：自带插件给了 appPopup（作用在中间这篇笔记和整个软件上的那一面，翻译）就开它；没给的开平常那个，照样作用在右栏当前网页，
 * 右栏没开网页时小窗里写「先打开一个网页」（不放灰按钮）。别人的插件在它自己的小窗里用 chrome.canvasNotes.web.activePage() 拿右栏的网页。
 */
import { Codicon } from '@cn/design'
import { useDismiss } from '@cn/design/dismiss'
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { placeOf, railFit, TOP_GAP, TOP_ICON, topFit, topLeftFolds, type TopWhere } from '../../shared/plugin-place'
import { useT } from '../i18n'
import { MenuItem, Popover } from '../shell/Shell'
import { pluginById, PopupFrame, useOwnActions } from './index'
import { pluginInfo, usePlugins, webHost } from './host'
import { pinPluginIn, placedInTop, placeHidden, placeMenuLabels, pluginDefault, setPluginPlace, usePluginBar } from './place'
import { openPluginSettings } from './settings-page'
import { ToolbarPopup } from './spec/PluginToolbar'
import { type ToolbarItem, usePluginRows, useToolbarItems } from './spec/store'
import type { RendererPlugin, WebPage } from './types'

/** 小窗 340 宽、离窗口边至少 8（同网页栏的小窗） */
const POP_W = 340
const EDGE = 8

/** 顶栏、最右一列、拼图里的一颗：自带插件，或别人的插件清单里写的一个顶栏图标 */
interface Entry {
  /** 插件编号（放在哪按它记） */
  plugin: string
  /** 这一颗的编号（别人的插件一个清单能写几颗：插件/图标） */
  key: string
  name: string
  logo(size: number): ReactNode
  own?: RendererPlugin
  item?: ToolbarItem
}

/** 开着的、有图标的都在这里：自带的按 PLUGINS 的顺序在前，别人的照插件表的顺序跟在后面 */
function useEntries(): Entry[] {
  const t = useT()
  usePlugins()
  const own = useOwnActions()
  const items = useToolbarItems()
  return [
    ...own.map((p): Entry => ({ plugin: p.id, key: p.id, name: t(pluginInfo(p.id)?.name ?? p.id), logo: (s) => (p.logo ? <p.logo size={s} /> : null), own: p })),
    ...items.map(
      (it): Entry => ({
        plugin: it.plugin.id,
        key: `${it.plugin.id}/${it.id}`,
        name: it.title,
        logo: (s) => (it.plugin.icon ? <img src={it.plugin.icon} width={s} height={s} alt="" draggable={false} /> : <Codicon name="extensions" size={s - 2} />),
        item: it,
      }),
    ),
  ]
}

/**
 * 右键插件图标的菜单（网页栏、顶栏、最右一列、拼图里那一行都是这一张）：头上名字和来源，「设置」，五种放法一组单选
 * （勾画在左边图标那一格），「管理插件」
 */
export function OwnPlaceMenu(props: { id: string; onClose(): void; onManage(): void }) {
  const t = useT()
  usePlugins()
  const bar = usePluginBar()
  const row = usePluginRows().find((r) => r.id === props.id)
  const p = pluginById(props.id)
  const now = placeOf(bar, props.id, pluginDefault(props.id))
  const own = !row || row.source === 'builtin'
  return (
    <>
      <div className="wact-ctxh">
        <b className="truncate">{own ? t(pluginInfo(props.id)?.name ?? props.id) : row.name}</b>
        <span className="num">{own ? t('画布笔记自带') : row.version}</span>
      </div>
      {p?.settingsPages && <MenuItem icon="settings-gear" label={t('设置')} onClick={() => (props.onClose(), openPluginSettings(props.id))} />}
      <div className="ms" />
      <div role="group" aria-label={t('位置')}>
        {placeMenuLabels(bar.where).map(([k, label]) => (
          <button key={k} type="button" className="mi" role="menuitemradio" aria-checked={now === k} onClick={() => (props.onClose(), void setPluginPlace(props.id, k))}>
            {now === k ? <Codicon name="check" /> : <i className="mi-sp" />}
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>
      <div className="ms" />
      <MenuItem icon="extensions" label={t('管理插件')} onClick={() => (props.onClose(), props.onManage())} />
    </>
  )
}

/** 拼图里的一行：点一行开它；右边图钉是「固定到这一处」，亮着的是已固定；右键同右键图标 */
function PuzzleRow(props: { e: Entry; bar: 'web' | 'top'; onRun(): void; onMenu(el: HTMLElement): void }) {
  const t = useT()
  const cfg = usePluginBar()
  const { e } = props
  const now = placeOf(cfg, e.plugin, pluginDefault(e.plugin))
  const pin = props.bar === 'web' ? now === 'web' || now === 'both' : now === 'top' || now === 'both'
  return (
    <div className="pr" role="none" onContextMenu={(ev) => (ev.preventDefault(), props.onMenu(ev.currentTarget))}>
      <button className="mi prun" role="menuitem" aria-label={e.name} onClick={props.onRun}>
        {e.logo(18)}
        <span className="truncate">{e.name}</span>
      </button>
      <button
        className={'ppin' + (pin ? ' on' : '')}
        aria-label={`${pin ? t('取消固定') : t('固定')} ${e.name}`}
        aria-pressed={pin}
        data-tip={pin ? t('取消固定') : t('固定')}
        data-side="left"
        onClick={() => void pinPluginIn(e.plugin, props.bar, !pin)}
      >
        <Codicon name={pin ? 'pinned' : 'pin'} size={14} />
      </button>
    </div>
  )
}

/**
 * 网页栏拼图里自带插件那几行（顶栏、最右一列的拼图用 BarExtras 里的那一份，另有别人插件的顶栏图标）：开着的、没隐藏的都列，图钉是固定到网页栏
 */
export function OwnPuzzleRows(props: { bar: 'web' | 'top'; onRun(p: RendererPlugin): void; onMenu(id: string, el: HTMLElement): void }) {
  const cfg = usePluginBar()
  const list = useEntries().filter((e) => e.own && !placeHidden(e.plugin, cfg))
  return (
    <>
      {list.map((e) => (
        <PuzzleRow key={'own-' + e.key} e={e} bar={props.bar} onRun={() => props.onRun(e.own!)} onMenu={(el) => props.onMenu(e.plugin, el)} />
      ))}
    </>
  )
}

/** 顶栏、最右一列点开时插件拿到的网页：右栏开着、看得见时才算有（右栏收着时不对着看不见的网页做事） */
const hostPage = (): WebPage | null => {
  const h = webHost()
  return h?.visible() ? h.page() : null
}

/** 小窗贴着图标摆：顶栏右边右对齐、顶栏左边左对齐、最右一列开在图标左边 8；不出窗口 */
function placePop(a: DOMRect, where: TopWhere, w: number, h: number): { left: number; top: number } {
  let left: number
  let top: number
  if (where === 'rail') ((left = a.left - EDGE - w), (top = Math.min(a.top, innerHeight - h - EDGE)))
  else ((left = where === 'top-left' ? a.left : a.right - w), (top = a.bottom + 4))
  return { left: Math.max(EDGE, Math.min(left, innerWidth - w - EDGE)), top: Math.max(EDGE, top) }
}

/** 自带插件在顶栏、最右一列的小窗：挂在 body 上 */
function BarPopup(props: { p: RendererPlugin; anchor: HTMLElement; where: TopWhere; inside: HTMLElement | null; onClose(): void }) {
  const t = useT()
  const { p } = props
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' })
  const page = hostPage()
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current
      if (!el) return
      const w = Math.min(POP_W, innerWidth - 2 * EDGE)
      setPos({ ...placePop(props.anchor.getBoundingClientRect(), props.where, w, el.offsetHeight), width: w })
    }
    place()
    const ro = new ResizeObserver(place)
    if (ref.current) ro.observe(ref.current)
    addEventListener('resize', place)
    return () => (ro.disconnect(), removeEventListener('resize', place))
  }, [props.anchor, props.where])
  useDismiss(true, [ref, props.inside], () => props.onClose(), { esc: 'late' })
  const def = p.appPopup ?? p.popup
  // 作用在网页上的那一面，右栏没开网页：小窗里说一句，不画插件那块（它没有网页可做）
  const none = !p.appPopup && !page && !p.action?.noPage
  if (def)
    return createPortal(
      <PopupFrame boxRef={ref} p={p} def={def} page={page} onClose={props.onClose} className={'plug-pop pshell bar-pop ' + props.where} style={pos}>
        {none ? <div className="ps-sec ps-none">{t('先打开一个网页')}</div> : undefined}
      </PopupFrame>,
      document.body,
    )
  if (!p.star) return null
  return createPortal(
    <div ref={ref} className={'plug-pop bar-pop free ' + props.where} style={{ ...pos, width: undefined }}>
      <p.star page={page} mode="all" onClose={props.onClose} />
    </div>,
    document.body,
  )
}

/** 别人的插件的小窗（核心线的 ToolbarPopup 画，右边和给它的那块对齐）：照这一排的位置给它一块假的图标框，左对齐、开在左边也对 */
function SpecPopup(props: { item: ToolbarItem; anchor: HTMLElement; where: TopWhere; onClose(): void }) {
  const a = props.anchor.getBoundingClientRect()
  const at = placePop(a, props.where, POP_W, 0)
  return <ToolbarPopup item={props.item} anchor={new DOMRect(at.left, at.top - 4, POP_W, 0)} onClose={props.onClose} />
}

/** 点一颗：别人的插件写的是命令就跑命令；自带插件自己直接做了事（翻译在 PDF 上点了说一句）就不开小窗；不然开 / 关它的小窗 */
function runEntry(e: Entry, open: string | null, setOpen: (key: string | null) => void) {
  if (e.item?.command) return window.cnPluginSpec.runCommand(e.plugin, e.item.command)
  if (e.own && !e.own.appPopup) {
    const page = hostPage()
    if (page && e.own.action?.click?.(page)) return
  }
  setOpen(open === e.key ? null : e.key)
}

/** 一颗插件按钮（顶栏 28 × 26、图标 18；最右一列 34、图标 20） */
function BarButton(props: { e: Entry; rail: boolean; open: boolean; onClick(el: HTMLElement): void; onMenu(el: HTMLElement): void }) {
  const { e } = props
  const p = e.own
  // 有 appPopup 的那一面不看网页（角标只说网页上的事）；别的照网页栏那一颗，按右栏当前网页
  const page = !p || p.appPopup ? null : hostPage()
  const badge = !p || p.appPopup ? null : (p.action?.useBadge?.(page) ?? null)
  return (
    <button
      type="button"
      className={(props.rail ? 'ab' : 'tb-btn') + ' wact bar-plug' + (props.open ? ' on' : '')}
      data-plugin={e.plugin}
      data-bar-key={e.key}
      aria-label={e.name}
      aria-haspopup={e.item?.command ? undefined : 'dialog'}
      aria-expanded={e.item?.command ? undefined : props.open}
      data-tip={e.name}
      data-side={props.rail ? 'left' : 'below'}
      onClick={(ev) => props.onClick(ev.currentTarget)}
      onContextMenu={(ev) => (ev.preventDefault(), props.onMenu(ev.currentTarget))}
    >
      {e.logo(props.rail ? 20 : 18)}
      {badge?.text && (
        <i className={'badge own' + (badge.muted ? ' muted' : '')} aria-label={badge.label}>
          {badge.text}
        </i>
      )}
    </button>
  )
}

/** 顶栏、最右一列这一排：放在这里的（固定了的）有哪些，开着哪个小窗、拼图、右键菜单 */
function useBar() {
  const cfg = usePluginBar()
  const all = useEntries()
  const pinned = all.filter((e) => placedInTop(e.plugin, cfg))
  const [open, setOpen] = useState<{ key: string; el: HTMLElement } | null>(null)
  const [puzzle, setPuzzle] = useState<HTMLElement | null>(null)
  const [ctx, setCtx] = useState<{ id: string; el: HTMLElement } | null>(null)
  return { cfg, all, pinned, open, setOpen, puzzle, setPuzzle, ctx, setCtx }
}

/** 一排按钮、拼图按钮、拼图菜单、右键菜单、小窗：顶栏和最右一列都画这一份 */
function BarBody(props: { where: TopWhere; rail: boolean; box: React.RefObject<HTMLDivElement | null>; st: ReturnType<typeof useBar>; shown: Entry[]; onManage(): void }) {
  const t = useT()
  const { st } = props
  const close = () => (st.setCtx(null), st.setPuzzle(null))
  const elOf = (key: string) => (props.shown.some((e) => e.key === key) ? (props.box.current?.querySelector<HTMLElement>(`[data-bar-key="${CSS.escape(key)}"]`) ?? null) : null)
  const openFor = (e: Entry, el: HTMLElement) => runEntry(e, st.open?.key ?? null, (key) => st.setOpen(key ? { key, el } : null))
  const openE = st.open ? st.all.find((e) => e.key === st.open!.key) : undefined
  const anchor = st.open ? (elOf(st.open.key) ?? st.open.el) : null
  const buttons = props.shown.map((e) => <BarButton key={e.key} e={e} rail={props.rail} open={st.open?.key === e.key} onClick={(el) => openFor(e, el)} onMenu={(el) => st.setCtx({ id: e.plugin, el })} />)
  return (
    <>
      {/* 顶栏右边从右往左：第一颗挨着拼图 */}
      {props.where === 'top-right' ? buttons.reverse() : buttons}
      <button
        type="button"
        className={(props.rail ? 'ab' : 'tb-btn') + ' bar-puz' + (st.puzzle ? ' on' : '')}
        aria-label={t('插件')}
        aria-expanded={!!st.puzzle}
        data-tip={t('插件')}
        data-side={props.rail ? 'left' : 'below'}
        onClick={(e) => st.setPuzzle(st.puzzle ? null : e.currentTarget)}
      >
        <Codicon name="extensions" size={props.rail ? 20 : 16} />
      </button>
      {st.puzzle && (
        <Popover anchor={st.puzzle} label={t('插件')} className="wact-pop" align="end" gap={6} onClose={() => st.setPuzzle(null)}>
          <div className="mh">{t('插件')}</div>
          {st.all
            .filter((e) => !placeHidden(e.plugin, st.cfg))
            .map((e) => (
              <PuzzleRow
                key={e.key}
                e={e}
                bar="top"
                onRun={() => {
                  // 露着就贴着它开，收在拼图里的贴着拼图开
                  const el = elOf(e.key) ?? st.puzzle!
                  st.setPuzzle(null)
                  openFor(e, el)
                }}
                onMenu={(el) => st.setCtx({ id: e.plugin, el })}
              />
            ))}
          <div className="ms" />
          <MenuItem icon="extensions" label={t('管理插件')} onClick={() => (st.setPuzzle(null), props.onManage())} />
        </Popover>
      )}
      {st.ctx && (
        <Popover anchor={st.ctx.el} label={t('插件')} className="wact-ctx" align="end" gap={4} onClose={() => st.setCtx(null)}>
          <OwnPlaceMenu id={st.ctx.id} onClose={close} onManage={props.onManage} />
        </Popover>
      )}
      {openE?.own && anchor && <BarPopup key={openE.key} p={openE.own} anchor={anchor} where={props.where} inside={props.box.current} onClose={() => st.setOpen(null)} />}
      {openE?.item && anchor && <SpecPopup key={openE.key} item={openE.item} anchor={anchor} where={props.where} onClose={() => st.setOpen(null)} />}
    </>
  )
}

/**
 * 顶栏那一段插件（顶栏左边、顶栏右边）：TitleBar 交进来。量一次放得下几颗（照设计页：右边从右往左，左边从左往右；拼图一直在），
 * 放不下的留在拼图里；顶栏左边连拼图都放不下时给标题栏加 ne-fold，「+ 新建」收成「+」
 */
export function TopPlugins(props: { where: 'top-left' | 'top-right'; onManage(): void }) {
  const t = useT()
  const st = useBar()
  const n = st.pinned.length
  const ref = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(n)
  /** 「新建」两个字的宽（收起时量不到，用收起前量的） */
  const label = useRef(30)
  useLayoutEffect(() => {
    const box = ref.current
    const bar = box?.closest<HTMLElement>('.titlebar')
    if (!box || !bar) return
    const measure = () => {
      const cmd = bar.querySelector<HTMLElement>('.cmd')?.getBoundingClientRect()
      if (!cmd) return
      if (props.where === 'top-right') {
        const right = bar.querySelector<HTMLElement>('.tb-right')!.getBoundingClientRect()
        return setFit(topFit('top-right', right.left - cmd.right, n))
      }
      const left = bar.querySelector<HTMLElement>('.tb-left')!.getBoundingClientRect()
      const span = bar.querySelector<HTMLElement>('.ne-plus > span')
      const folded = bar.classList.contains('ne-fold')
      if (!folded && span) label.current = span.offsetWidth + 4
      const room = cmd.left - (left.right + (folded ? label.current : 0))
      const fold = topLeftFolds(room)
      bar.classList.toggle('ne-fold', fold)
      setFit(fold ? 0 : topFit('top-left', room, n))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(bar)
    return () => (ro.disconnect(), bar.classList.remove('ne-fold'))
  }, [props.where, n])
  return (
    <div ref={ref} className={'tb-plugs ' + props.where} role="toolbar" aria-label={t('顶栏插件')} style={{ ['--tb-gap' as string]: `${TOP_GAP}px`, ['--tb-icon' as string]: `${TOP_ICON}px` }}>
      <BarBody where={props.where} rail={false} box={ref} st={st} shown={st.pinned.slice(0, fit)} onManage={props.onManage} />
    </div>
  )
}

/** 窗口最右一列的插件（「历史」下面，一道短横线隔开）：放得下几颗按这一列剩下的高算，拼图一直在 */
export function RailPlugins(props: { onManage(): void }) {
  const t = useT()
  const st = useBar()
  const n = st.pinned.length
  const ref = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(n)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    // 这一块是弹性的（占「历史」下面到底下 AI 圆钮之间剩下的高），减去上面那道短横线和离圆钮的 12
    const measure = () => setFit(railFit(box.clientHeight - 12 - 12, n))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    return () => ro.disconnect()
  }, [n])
  return (
    <div ref={ref} className="rail-plugs" role="toolbar" aria-label={t('最右一列插件')} aria-orientation="vertical">
      <i className="ab-sep" />
      <BarBody where="rail" rail box={ref} st={st} shown={st.pinned.slice(0, fit)} onManage={props.onManage} />
    </div>
  )
}
