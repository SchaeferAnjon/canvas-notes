/**
 * 界面这边的内置插件表，和网页面板、⌘F、插件面板、设置页的接头。
 * 加一个内置插件：在 PLUGINS 里加一行（主进程那半加到 main/plugins/index.ts），怎么写见同目录 README.md。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { keyFor } from '../keys'
import { type CSSProperties, type ReactNode, type Ref, useLayoutEffect, useRef, useState } from 'react'
import type { PaletteCommand } from '../Palette'
import type { Job } from '../shell/StatusBar'
import { Toggle } from '../Settings'
import { bindAppUi } from '@cn/plugin-api/ui'
import { AboutGroup, PermGroup } from './common'
import { PromptPane } from '../settings/personal'
import { useKeyRows } from './key-rows'
import { adblockApp } from '../../../plugins/adblock/app'
import { appPlugin } from './spec/trusted-app'
import { setLogoSource } from './spec/trusted-app-more'
import bookmarksManifest from '../../../plugins/bookmarks/manifest.json'
import { bookmarksApp } from '../../../plugins/bookmarks/app'
import clipManifest from '../../../plugins/clip/manifest.json'
import { clipApp } from '../../../plugins/clip/app'
import courseNotesManifest from '../../../plugins/course-notes/manifest.json'
import { courseNotesApp } from '../../../plugins/course-notes/app'
import { keyCommands, POPUP_EDGE, POPUP_W, popupPlace } from './frame'
import { entryTarget, errText, pluginInfo, setPluginEnabled, setPluginSettings, usePlugins, webHost } from './host'
import { openPluginSettings } from './settings-page'
import { capsOf, placedInWeb, placeNames, pluginDefault, resetPluginPlaces, setPluginPlace, setTopWhere, usePluginBar } from './place'
import { CapChips } from './caps'
import { setRows, usePluginRows } from './spec/store'
import { isDefaultPlaces, placeOf, type PluginPlace, type TopWhere } from '../../shared/plugin-place'
import { Group, Row, Sel } from '../settings/ui'
import { webCellLeft } from '../pop-place'
import translateManifest from '../../../plugins/translate/manifest.json'
import { translateApp } from '../../../plugins/translate/app'
// 视频那一行、网页配对这些界面和它们的样式表从这里引进来（以前视频插件在这个位置引，样式表的先后照旧）
import { appExtras } from './spec/app-host'
import videoManifest from '../../../plugins/video/manifest.json'
import { videoApp } from '../../../plugins/video/app'
import wereadManifest from '../../../plugins/weread/manifest.json'
import { wereadApp } from '../../../plugins/weread/app'
import type { PluginPopup as PluginPopupDef, RendererPlugin, WebPage } from './types'
import { t as tNow } from '../../shared/i18n'
import { useT } from '../i18n'
import { verdictOfRow } from '../../shared/extension-apis'
import { catalogItem } from '../../shared/plugin-catalog'
import { askRemove } from './store/RemoveDialog'
import './plugins.css'

/** 插件设置页的公用部件（'@cn/plugin-api/ui' 的快捷键几行、权限、关于）：要软件里面的东西，这里登记进去 */
bindAppUi({ useKeyRows, PermGroup, AboutGroup, PromptPane })

/** 网页栏那一排、插件面板、设置 › 插件都按这个顺序（主进程 main/plugins/index.ts 的表同序）：剪藏、视频、翻译、拦广告、微信读书、书签管家（task-0cdg7） */
export const PLUGINS: RendererPlugin[] = [
  appPlugin(clipApp, clipManifest, appExtras),
  appPlugin(videoApp, videoManifest, appExtras),
  appPlugin(translateApp, translateManifest, appExtras),
  appPlugin(adblockApp, undefined, appExtras),
  appPlugin(wereadApp, wereadManifest, appExtras),
  appPlugin(bookmarksApp, bookmarksManifest, appExtras),
  appPlugin(courseNotesApp, courseNotesManifest, appExtras),
]

setLogoSource((id) => byId(id)?.logo ?? null)

/** 管地址栏星标那一处的插件（清单写了 contributes.star 的，书签管家）；没有是空字 */
export const STAR_PLUGIN = PLUGINS.find((p) => p.star)?.id ?? ''

const byId = (id: string) => PLUGINS.find((p) => p.id === id)
/** 设置的搜索里也搜插件设置整页的页（页名、页头那一句、插件名），t 是界面语言的翻译 */
export function searchPluginSettings(q: string, t: (k: string) => string): { id: string; page: string; label: string; where: string }[] {
  const k = q.trim().toLowerCase()
  if (!k) return []
  return PLUGINS.flatMap((p) => {
    const info = pluginInfo(p.id)
    // 移除了的插件设置照旧留着，但不在设置里搜得到（装回来才有）
    if (info && !info.installed) return []
    const name = t(info?.name ?? p.id)
    return (p.settingsPages ?? []).flatMap((g) =>
      g.pages.filter((x) => [name, t(x.name), x.desc ? t(x.desc) : ''].some((s) => s.toLowerCase().includes(k))).map((x) => ({ id: p.id, page: x.id, label: t(x.name), where: name })),
    )
  })
}

/** 插件在底栏「后台在做的事」里自己那一件（AppPlugin.useJob，课程笔记生成到哪）：开没开都问（停了、做完了插件自己给 null） */
export function usePluginOwnJobs(openNote: (path: string) => void): Job[] {
  // PLUGINS 不会变，每个插件的 hook 每次按同样的先后叫
  return PLUGINS.flatMap((p) => {
    const j = p.useJob?.(openNote)
    return j ? [j] : []
  })
}

/** 按 id 找插件（设置整页用） */
export const pluginById = byId

/** 开着的插件（按 PLUGINS 的顺序） */
function useOn(): RendererPlugin[] {
  const list = usePlugins()
  return PLUGINS.filter((p) => list.find((i) => i.id === p.id)?.enabled)
}

/** ⌘F 面板里开着的插件的命令（插件自己的快捷键也在里面：键进命令表，按下时交给插件） */
export function usePluginCommands(): PaletteCommand[] {
  const on = useOn()
  const page = webHost()?.page() ?? null
  return on.flatMap((p) => [...(p.commands?.(page) ?? []), ...keyCommands(p, () => webHost()?.page() ?? null)])
}

/** 插件的设置在哪：有设置整页的开整页，没有的开设置 › 插件 */
export function openSettingsOf(p: RendererPlugin | undefined, fallback: () => void, page?: string) {
  if (p?.settingsPages?.length) openPluginSettings(p.id, page)
  else fallback()
}

/**
 * 网页栏彩色插件那一排的一颗（我们自己的插件，排在 Chrome 插件前面，同大小同排法）：彩色图标 18、右下角角标、开着小窗时铺底、
 * 亮着时图标下一道强调色短线。空网页上点了说「先打开一个网页」（偏好「空网页也显示固定插件」）
 */
/** 点我们自己插件的那一颗（网页栏那一排、收进拼图后拼图里那一行同一份）：空网页先说一句；插件自己做了事就不开小窗；不然开 / 关它的小窗 */
export function runOwnAction(p: RendererPlugin, page: WebPage | null, open: boolean, onPopup: (id: string | null) => void) {
  const a = p.action!
  if (!page && !a.noPage) return webHost()?.notice(tNow('先打开一个网页'))
  if (a.click?.(page)) return
  if (p.popup || p.star) onPopup(open ? null : p.id)
}

/** 开着的、网页栏那一排有一颗的我们自己的插件（按 PLUGINS 的顺序）：拼图里列收进去的那几颗用 */
export function useOwnActions(): RendererPlugin[] {
  return useOn().filter((p) => p.action && p.logo)
}

function ActionButton({ p, page, open, onPopup }: { p: RendererPlugin; page: WebPage | null; open: boolean; onPopup(id: string | null): void }) {
  const t = useT()
  usePlugins()
  const a = p.action!
  const badge = a.useBadge?.(page) ?? null
  const lit = a.useOn?.(page) ?? false
  const info = pluginInfo(p.id)
  const name = info ? t(info.name) : p.id
  const Logo = p.logo!
  const hasPop = !!(p.popup || p.star)
  // 包一层 .imp：网页面板收弹层时（useDismiss）点在这里算里面，再点一下图标是收起、不是先收再开；
  // .plug-own + data-own：放不下时网页栏那一排（ActionButtons）从后往前把它收进拼图（Chrome 插件先收）
  return (
    <span className="imp plug-btn plug-own" data-own={p.id}>
      <button
        type="button"
        className={'iconbtn wact wact-own' + (open ? ' on' : '') + (lit ? ' lit' : '')}
        data-plugin={p.id}
        aria-label={name}
        aria-haspopup={hasPop ? 'dialog' : undefined}
        aria-expanded={hasPop ? open : undefined}
        data-tip={name}
        data-side="below"
        onClick={() => runOwnAction(p, page, open, onPopup)}
      >
        <Logo size={18} />
        {badge?.text && (
          <i className={'badge own' + (badge.muted ? ' muted' : '')} aria-label={badge.label} data-testid={`badge-${p.id}`}>
            {badge.text}
          </i>
        )}
      </button>
    </span>
  )
}

/**
 * 右边竖条上插件的格子（「网页」下面，比如微信读书，CN-36）：开着的插件里声明了 entry 的才有。
 * 点了右栏打开它的网址，已经开着这个网站就切过去；它亮着（右栏网页正在看这个网站）时再点 = 收起右栏，和竖条别的格一样。
 */
export function usePluginEntries(cur: { webOpen: boolean; url: string | null }, act: { open(url: string, reuse: string): void; close(): void }) {
  const list = usePlugins()
  return list.flatMap((i) => {
    if (!i.enabled || !i.entry) return []
    const t = entryTarget(i.entry)
    const on = cur.webOpen && !!cur.url?.startsWith(t.reuse)
    return [{ id: `plugin-${i.id}`, label: tNow(i.entry.name), icon: i.entry.icon as CodiconName, on, onClick: () => (on ? act.close() : act.open(t.url, t.reuse)) }]
  })
}

/** 某个内置插件开着没有 */
export function usePluginOn(id: string): boolean {
  return useOn().some((p) => p.id === id)
}

/**
 * 网页栏那一排里我们自己的彩色插件（在 Chrome 插件前面，ActionButtons 的 children）：放在网页栏、两处都放的（plugins/place.ts）；
 * 收进拼图、只放顶栏的在拼图里，隐藏的哪里都不画。各插件不画东西的 background 也挂在这里（这一排展开时才在）
 */
export function PluginButtons(props: { page: WebPage | null; popup: string | null; onPopup(id: string | null): void }) {
  const on = useOn()
  const bar = usePluginBar()
  return (
    <>
      {on.map((p) => (p.background ? <p.background key={'bg-' + p.id} page={props.page} onPopup={props.onPopup} /> : null))}
      {on
        .filter((p) => p.action && p.logo && placedInWeb(p.id, bar))
        .map((p) => (
          <ActionButton key={'a-' + p.id} p={p} page={props.page} open={props.popup === p.id} onPopup={props.onPopup} />
        ))}
    </>
  )
}

/** 「⋯」菜单里插件的项（声明了 menuItem 的）：名字、快捷键、点了做什么 */
export function usePluginMenu(page: WebPage | null): { id: string; label: string; keys?: string; icon: RendererPlugin['icon']; run(): void }[] {
  return useOn().flatMap((p) => (p.menuItem ? [{ id: p.id, label: p.menuItem.label, keys: p.menuItem.keys ? (keyFor(p.menuItem.keys) ?? undefined) : undefined, icon: p.icon, run: () => p.menuItem!.run(page) }] : []))
}

/** 「⋯」菜单「这一页」组里各插件自己的项 */
export function PluginPageMenu(props: { page: WebPage | null; onDone(): void; onNotice(t: string): void }) {
  return (
    <>
      {useOn().map((p) => (p.PageMenu ? <p.PageMenu key={p.id} {...props} /> : null))}
    </>
  )
}

/** 开着的插件在「⋯」里的项：一项一个身份、放哪一组（这一页 / 这个网站），「调整这个菜单…」按它们藏起、换顺序 */
export function usePageMenus(): { id: string; group: 'page' | 'site'; label: string; icon: CodiconName; Item: NonNullable<RendererPlugin['PageMenu']> }[] {
  return useOn().flatMap((p) => (p.PageMenu && p.pageMenu ? [{ id: p.pageMenu.id, group: p.pageMenu.group ?? 'page', label: p.pageMenu.label, icon: p.pageMenu.icon, Item: p.PageMenu }] : []))
}

/**
 * 插件的弹窗：有 popup 的画框架的小窗外壳（PopupShell），自己画外壳的 star（地址栏星标那一处：书签管家的星标小卡、整理全部书签）照旧自己画；mode 见 @cn/plugin-api 的 StarCardProps。
 * id 写成「<插件>:all」是那个插件的 star 整理全部那一种（书签管家小窗里「整理全部书签」开的，和小窗同一处）。
 * Esc、点外面收起由网页面板管（WebPanel 的 useDismiss，.right.web .imp 里算里面）
 */
export function PluginPopup(props: { id: string; page: WebPage | null; mode?: 'this-page' | 'all'; style?: CSSProperties; onClose(): void }) {
  const [id, view] = props.id.split(':')
  const p = byId(id!)
  const on = useOn()
  if (!p || !on.includes(p)) return null
  if (p.popup && !view && props.mode !== 'this-page') return <PopupShell key={p.id} p={p} page={props.page} onClose={props.onClose} />
  if (!p.star) return null
  return (
    <div className="imp plug-pop" style={props.style}>
      <p.star page={props.page} mode={view === 'all' ? 'all' : props.mode} onClose={props.onClose} />
    </div>
  )
}

/**
 * 小窗外壳（设计页「网页栏自己的插件」小窗）：340 宽，挂在图标下面 4、右边和图标对齐、离左边至少 8（380 宽的右栏也放得下，frame.ts 的 popupPlace）；
 * 头上彩色图标、名字、右上状态，中间插件给的，底下一行「设置」（左）和插件给的一小格（右）。浅深两色照主题变量
 */
function PopupShell({ p, page, onClose }: { p: RendererPlugin; page: WebPage | null; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current
      const box = el?.closest<HTMLElement>('.right.web')
      if (!el || !box) return
      // 图标露着就贴着它；收进拼图（放不下）时贴着拼图，再不行贴着「⋯」（认 data-more，名字跟界面语言变）
      const icon = [`.wactions [data-plugin="${CSS.escape(p.id)}"]`, '.wactions .puz', '.wrow [data-more]'].map((s) => box.querySelector<HTMLElement>(s)).find((x) => x && x.offsetWidth > 0)
      // 框是网页那一格：竖排标签条右边（pop-place 的 webCellLeft，和视频条上的弹层同一条规矩），小窗不压在标签条上；
      // 那一格放不下 340 宽的小窗时退到整个右栏，盖在标签条上面（小窗的层级比标签条高）
      const r = box.getBoundingClientRect()
      const c0 = Math.max(r.left, (icon && webCellLeft(icon)) ?? r.left)
      const cell = r.right - c0 - 2 * POPUP_EDGE >= POPUP_W ? c0 : r.left
      const b = { left: cell, top: r.top, right: r.right, bottom: r.bottom, width: r.right - cell }
      if (!icon) return setPos({ top: 84, right: 8, width: Math.min(340, b.width - 16) })
      const at = popupPlace(icon.getBoundingClientRect(), b)
      setPos({ left: at.left + cell - r.left, top: at.top, width: at.width })
    }
    place()
    const box = ref.current?.closest<HTMLElement>('.right.web')
    const ro = new ResizeObserver(place)
    if (box) ro.observe(box)
    return () => ro.disconnect()
  }, [p.id])
  return <PopupFrame boxRef={ref} p={p} def={p.popup!} page={page} onClose={onClose} className="imp plug-pop pshell" style={pos} />
}

/**
 * 小窗的样子（头上图标、名字、右上状态，中间插件给的，底下「设置」和插件给的一小格）：网页栏、顶栏、最右一列开的小窗都画这一份，
 * 摆在哪各自管。children 给了就代替插件的中间那块（顶栏上右栏没开网页时那一句）
 */
export function PopupFrame(props: { p: RendererPlugin; def: PluginPopupDef; page: WebPage | null; onClose(): void; className: string; style: CSSProperties; boxRef?: Ref<HTMLDivElement>; children?: ReactNode }) {
  const { p, def, page, onClose } = props
  const t = useT()
  usePlugins()
  const status = def.useStatus?.(page) ?? null
  const info = pluginInfo(p.id)
  const name = info ? t(info.name) : p.id
  const Logo = p.logo
  const Body = def.Body
  const Foot = def.Foot
  const settings = (pageId?: string) => {
    onClose()
    openSettingsOf(p, () => webHost()?.openSettings(), pageId)
  }
  return (
    <div ref={props.boxRef} className={props.className} style={props.style} role="dialog" aria-label={name} data-plugin-popup={p.id}>
      <div className="ps-hd">
        {Logo ? <Logo size={18} /> : <Codicon name={p.icon} size={16} />}
        <span className="nm truncate">{name}</span>
        {status &&
          (status.onClick ? (
            <button type="button" className={'ps-st' + (status.tone === 'err' ? ' err' : '')} onClick={status.onClick}>
              {status.tone && <i className={'ps-dot ' + status.tone} />}
              {status.text}
            </button>
          ) : (
            <span className={'ps-st' + (status.tone === 'err' ? ' err' : '')} role="status">
              {status.tone && <i className={'ps-dot ' + status.tone} />}
              {status.text}
            </span>
          ))}
      </div>
      <div className="ps-body">{props.children ?? <Body page={page} onClose={onClose} openSettings={settings} onNotice={(s) => webHost()?.notice(s)} />}</div>
      <div className="ps-ft">
        <button type="button" className="ps-set" aria-label={t('{name} 设置', { name })} onClick={() => settings()}>
          <Codicon name="settings-gear" size={14} />
          {t('设置')}
        </button>
        {Foot && (
          <span className="r">
            <Foot page={page} />
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * 插件页「画布笔记自带」一组（插件管理页设计做法 1 的卡片）：彩色图标、名字、「画布笔记自带」、说明（插件目录里的一句话）、能力小块（图标加文字）、
 * 「能用 · 和画布笔记共用」，底下「详情」「设置」「移除」（插件商店设计页方向 A）、放在哪（同右键插件图标那五种）、开关。
 * 只列装着的（移除了的在「发现」里装回来）。filter 是顶上「能动画布笔记 / 只动网页」，query 是搜索
 */
export function BuiltinPlugins(props: { filter: 'all' | 'notes' | 'web'; query: string; onNotice(t: string): void; onSettings(): void; onDetail(id: string): void }) {
  const t = useT()
  const list = usePlugins().filter((i) => i.installed)
  const bar = usePluginBar()
  const k = props.query.trim().toLowerCase()
  const rows = usePluginRows()
  const shown = list.filter((i) => {
    const row = rows.find((r) => r.id === i.id)
    const notes = !!row && capsOf(row).notes !== null
    if (props.filter === 'notes' && !notes) return false
    if (props.filter === 'web' && notes) return false
    return !k || t(i.name).toLowerCase().includes(k)
  })
  return (
    <>
      <div className="wgroup">{t('画布笔记自带 · {n}', { n: list.length })}</div>
      <div className="wlist wxp-grid plug-list" role="list" aria-label={t('内置插件')}>
        {shown.map((i) => {
          const p = byId(i.id)
          const name = t(i.name)
          const action = !!(p?.action && p.logo)
          return (
            <div key={i.id} className={'wrow wxp-card plug-row' + (i.enabled ? '' : ' off')} role="listitem" aria-label={name}>
              <div className="wxp-hd">
                <span className={'plug-ic wxp-ic' + (p?.logo ? ' logo' : '')}>{p?.logo ? <p.logo size={36} /> : <Codicon name={p?.icon ?? 'extensions'} size={20} />}</span>
                <div className="wmain">
                  <b className="truncate">
                    {name}
                    <span className="own">{t('画布笔记自带')}</span>
                  </b>
                  <span className="plug-desc">{t(catalogItem(i.id)?.summary ?? i.description)}</span>
                  <CapChips id={i.id} />
                  {i.enabled && (
                    <span className="verdict ok">
                      {verdictOfRow({ missing: [] }).text} · {t('和画布笔记共用')}
                    </span>
                  )}
                </div>
              </div>
              <div className="wxp-ft">
                {catalogItem(i.id) && (
                  <button type="button" className="btn btn-ghost btn-sm" aria-label={t('{name} 详情', { name })} onClick={() => props.onDetail(i.id)}>
                    {t('详情')}
                  </button>
                )}
                {(p?.Settings || p?.settingsPages) && (
                  <button type="button" className="btn btn-ghost btn-sm" aria-label={t('{name} 设置', { name })} onClick={() => openSettingsOf(p, props.onSettings)}>
                    {t('设置')}
                  </button>
                )}
                <button type="button" className="btn btn-ghost btn-sm" aria-label={t('移除 {name}', { name })} onClick={() => askRemove(i.id)}>
                  {t('移除')}
                </button>
                <span className="sp" />
                {action && (
                  <span className="wxp-place">
                    <select aria-label={t('{name} 的位置', { name })} value={placeOf(bar, i.id, pluginDefault(i.id))} onChange={(e) => void setPluginPlace(i.id, e.currentTarget.value as PluginPlace)}>
                      {placeNames(bar.where).map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <Codicon name="chevron-down" size={12} className="cv" />
                  </span>
                )}
                <Toggle on={i.enabled} label={t('启用 {name}', { name })} onChange={(v) => void setPluginEnabled(i.id, v).catch((e) => props.onNotice(errText(e)))} />
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}

/**
 * 插件页「本地加载」一组（开发者模式下「加载已解压的插件」装的，核心线的插件表 source 'folder'）：同「画布笔记自带」的卡片，
 * 名字后面「本地加载」、版本；在画布笔记里面运行的（受信任的插件）多一块橙色小标；自动停用的写原因；底下「重新载入」「移除」、放在哪、开关。
 * 开发者模式关着时、一个都没有时不画
 */
export function FolderPlugins(props: { filter: 'all' | 'notes' | 'web'; query: string; dev: boolean; onNotice(t: string): void }) {
  const t = useT()
  const bar = usePluginBar()
  const rows = usePluginRows().filter((r) => r.source === 'folder')
  const k = props.query.trim().toLowerCase()
  const shown = rows.filter((r) => {
    const notes = capsOf(r).notes !== null
    if (props.filter === 'notes' && !notes) return false
    if (props.filter === 'web' && notes) return false
    return !k || r.name.toLowerCase().includes(k)
  })
  if (!rows.length && !props.dev) return null
  const run = (f: () => Promise<unknown>) => void f().catch((e) => props.onNotice(errText(e)))
  return (
    <>
      <div className="wgroup">{t('本地加载 · {n}', { n: rows.length })}</div>
      <div className="wlist wxp-grid" role="list" aria-label={t('本地加载')}>
        {shown.map((r) => {
          const placeable = r.spec.contributes.toolbar.length > 0
          return (
            <div key={r.id} className={'wrow wxp-card' + (r.enabled ? '' : ' off')} role="listitem" aria-label={r.name}>
              <div className="wxp-hd">
                <span className="wxp-ic">{r.icon ? <img src={r.icon} alt="" draggable={false} /> : <Codicon name="extensions" size={20} />}</span>
                <div className="wmain">
                  <b className="truncate">
                    {r.name}
                    <span className="v">{r.version}</span>
                    <span className="own">{t('本地加载')}</span>
                  </b>
                  {r.description && <span className="plug-desc">{r.description}</span>}
                  <span className="caps">
                    <CapChips id={r.id} />
                    {r.spec.run === 'in-app' && (
                      <span className="cap trusted" data-cap="trusted">
                        <Codicon name="warning" size={13} />
                        {t('在画布笔记里面运行')}
                      </span>
                    )}
                  </span>
                  {r.disabled ? (
                    <span className="verdict unlikely">{r.disabled.text}</span>
                  ) : r.error ? (
                    <span className="verdict unlikely">{r.error}</span>
                  ) : (
                    r.enabled && <span className="verdict ok">{verdictOfRow({ missing: [] }).text}</span>
                  )}
                </div>
              </div>
              <div className="wxp-ft">
                <button type="button" className="btn btn-ghost btn-sm" aria-label={t('重新载入 {name}', { name: r.name })} onClick={() => run(async () => setRows(await window.cnPluginSpec.reload(r.id)))}>
                  {t('重新载入')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={t('移除 {name}', { name: r.name })} onClick={() => run(async () => setRows(await window.cnPluginSpec.remove(r.id)))}>
                  {t('移除')}
                </button>
                <span className="sp" />
                {placeable && (
                  <span className="wxp-place">
                    <select aria-label={t('{name} 的位置', { name: r.name })} value={placeOf(bar, r.id, pluginDefault(r.id))} onChange={(e) => void setPluginPlace(r.id, e.currentTarget.value as PluginPlace)}>
                      {placeNames(bar.where).map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <Codicon name="chevron-down" size={12} className="cv" />
                  </span>
                )}
                <Toggle on={r.enabled} label={t('启用 {name}', { name: r.name })} onChange={(v) => run(async () => setRows(await window.cnPluginSpec.setEnabled(r.id, v)))} />
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}

/** 设置搜索、「排顺序 ›」跳到哪个插件那一块（shared/settings-index.ts 的 id） */
const PLUGIN_ROW: Record<string, string> = { clip: 'plClip', video: 'plVideo', translate: 'plTranslate', bookmarks: 'plBook', weread: 'plWeread', adblock: 'plAd' }

/**
 * 设置 · 插件：最上面「位置」一组（顶栏那一排放哪、每个插件放哪、恢复默认位置，和右键插件图标、拼图图钉改的是同一份，plugins/place.ts），
 * 下面每个内置插件一块（名字、来源、能力小块、说明、开关 + 它自己的设置）
 */
export function PluginsSettings(props: { onNotice(t: string): void }) {
  const t = useT()
  // 移除了的不列（设置留着，在插件页「发现」里装回来照旧）
  const list = usePlugins().filter((i) => i.installed)
  const bar = usePluginBar()
  const own = useOwnActions()
  const tops: [TopWhere, string][] = [
    ['top-left', t('顶栏左边')],
    ['top-right', t('顶栏右边')],
    ['rail', t('窗口最右一列')],
  ]
  return (
    <>
      <Group title={t('位置')} row="plPlaces">
        <Row id="plTopWhere">
          <Sel label={t('顶栏插件')} value={bar.where} options={tops} onChange={(v) => void setTopWhere(v)} />
        </Row>
        {own.map((p) => {
          const name = t(pluginInfo(p.id)?.name ?? p.id)
          return (
            <Row
              key={p.id}
              id={'plPlace-' + p.id}
              label={
                <span className="plug-place-lb">
                  {p.logo && <p.logo size={18} />}
                  {name}
                </span>
              }
            >
              <Sel label={t('{name} 的位置', { name })} value={placeOf(bar, p.id, pluginDefault(p.id))} options={placeNames(bar.where)} onChange={(v) => void setPluginPlace(p.id, v)} />
            </Row>
          )
        })}
        <Row id="plPlaceReset">
          <button type="button" className="btn btn-sm" disabled={isDefaultPlaces(bar)} onClick={() => void resetPluginPlaces()}>
            {t('恢复')}
          </button>
        </Row>
      </Group>
      {list.map((i) => {
        const p = byId(i.id)
        const name = t(i.name)
        return (
          <section key={i.id} className="plug-set" aria-label={name} data-row={PLUGIN_ROW[i.id]}>
            <h4>
              {p?.logo && <p.logo size={18} />}
              {name} <span>{t('画布笔记自带')}</span>
              <CapChips id={i.id} />
            </h4>
            <p className="note plug-about">{t(i.description)}</p>
            <div className="pair">
              <span>{t('启用')}</span>
              <Toggle on={i.enabled} label={t('启用 {name}', { name })} onChange={(v) => void setPluginEnabled(i.id, v).catch((e) => props.onNotice(errText(e)))} />
            </div>
            {/* 有设置整页的：这里只放一颗「设置」进整页，设置只在一处 */}
            {p?.settingsPages && (
              <div className="pair">
                <span>{t('设置')}</span>
                <button type="button" className="btn btn-sm" aria-label={t('{name} 设置', { name })} onClick={() => openPluginSettings(i.id)}>
                  <Codicon name="settings-gear" size={13} />
                  {t('打开')}
                </button>
              </div>
            )}
            {p?.Settings && !p.settingsPages && i.enabled && <p.Settings info={i} onNotice={props.onNotice} onChange={(patch) => void setPluginSettings(i.id, patch).catch((e) => props.onNotice(errText(e)))} />}
          </section>
        )
      })}
      <p className="note">{t('内置插件是应用自带的功能，按插件方式实现：各自声明所需权限，关闭后不再访问网页和库。')}</p>
    </>
  )
}
