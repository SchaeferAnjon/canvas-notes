/**
 * 界面这边的内置插件表，和网页面板、⌘F、插件面板、设置页的接头。
 * 加一个内置插件：在 PLUGINS 里加一行（主进程那半加到 main/plugins/index.ts），怎么写见同目录 README.md。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { keyFor } from '../keys'
import { PERMISSION_LABEL, type PluginInfo } from '../../shared/plugins'
import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react'
import type { PaletteCommand } from '../Palette'
import { Toggle } from '../Settings'
import { adblock } from './adblock'
import { bookmarks } from './bookmarks'
import { clip } from './clip'
import { courseNotes } from './course-notes'
import { keyCommands, POPUP_EDGE, POPUP_W, popupPlace } from './frame'
import { entryTarget, errText, pluginInfo, setPluginEnabled, setPluginSettings, usePlugins, webHost } from './host'
import { openPluginSettings } from './settings-page'
import { webCellLeft } from '../pop-place'
import { translate } from './translate'
import { video } from './video'
import { weread } from './weread'
import type { RendererPlugin, WebPage } from './types'
import { t as tNow, type Params } from '../../shared/i18n'
import { useT } from '../i18n'
import './plugins.css'

/** 网页栏那一排、插件面板、设置 › 插件都按这个顺序（主进程 main/plugins/index.ts 的表同序）：剪藏、视频、翻译、拦广告、微信读书、书签管家（task-0cdg7） */
export const PLUGINS: RendererPlugin[] = [clip, video, translate, adblock, weread, bookmarks, courseNotes]

const byId = (id: string) => PLUGINS.find((p) => p.id === id)
/** 设置的搜索里也搜插件设置整页的页（页名、页头那一句、插件名），t 是界面语言的翻译 */
export function searchPluginSettings(q: string, t: (k: string) => string): { id: string; page: string; label: string; where: string }[] {
  const k = q.trim().toLowerCase()
  if (!k) return []
  return PLUGINS.flatMap((p) => {
    const name = t(pluginInfo(p.id)?.name ?? p.id)
    return (p.settingsPages ?? []).flatMap((g) =>
      g.pages.filter((x) => [name, t(x.name), x.desc ? t(x.desc) : ''].some((s) => s.toLowerCase().includes(k))).map((x) => ({ id: p.id, page: x.id, label: t(x.name), where: name })),
    )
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
function openSettingsOf(p: RendererPlugin | undefined, fallback: () => void, page?: string) {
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
  if (p.popup || p.FreePopup) onPopup(open ? null : p.id)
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
  const hasPop = !!(p.popup || p.FreePopup)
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
    return [{ id: `plugin-${i.id}`, label: i.entry.name, icon: i.entry.icon as CodiconName, on, onClick: () => (on ? act.close() : act.open(t.url, t.reuse)) }]
  })
}

/** 某个内置插件开着没有 */
export function usePluginOn(id: string): boolean {
  return useOn().some((p) => p.id === id)
}

/**
 * 网页栏那一排里我们自己的彩色插件（在 Chrome 插件前面，ActionButtons 的 children）；取消固定的不在这一排、在拼图里。
 * 各插件不画东西的 background 也挂在这里（这一排展开时才在）
 */
export function PluginButtons(props: { page: WebPage | null; popup: string | null; onPopup(id: string | null): void; unpinned: readonly string[] }) {
  const on = useOn()
  return (
    <>
      {on.map((p) => (p.background ? <p.background key={'bg-' + p.id} page={props.page} onPopup={props.onPopup} /> : null))}
      {on
        .filter((p) => p.action && p.logo && !props.unpinned.includes(p.id))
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
 * 插件的弹窗：有 popup 的画框架的小窗外壳（PopupShell），自己画外壳的 FreePopup（书签管家的星标小卡、整理全部书签）照旧自己画；mode 见 RendererPlugin.FreePopup。
 * id 写成「<插件>:all」是那个插件的 FreePopup 整理全部那一种（书签管家小窗里「整理全部书签」开的，和小窗同一处）。
 * Esc、点外面收起由网页面板管（WebPanel 的 useDismiss，.right.web .imp 里算里面）
 */
export function PluginPopup(props: { id: string; page: WebPage | null; mode?: 'this-page' | 'all'; style?: CSSProperties; onClose(): void }) {
  const [id, view] = props.id.split(':')
  const p = byId(id!)
  const on = useOn()
  if (!p || !on.includes(p)) return null
  if (p.popup && !view && props.mode !== 'this-page') return <PopupShell key={p.id} p={p} page={props.page} onClose={props.onClose} />
  if (!p.FreePopup) return null
  return (
    <div className="imp plug-pop" style={props.style}>
      <p.FreePopup page={props.page} mode={view === 'all' ? 'all' : props.mode} onClose={props.onClose} />
    </div>
  )
}

/**
 * 小窗外壳（设计页「网页栏自己的插件」小窗）：340 宽，挂在图标下面 4、右边和图标对齐、离左边至少 8（380 宽的右栏也放得下，frame.ts 的 popupPlace）；
 * 头上彩色图标、名字、右上状态，中间插件给的，底下一行「设置」（左）和插件给的一小格（右）。浅深两色照主题变量
 */
function PopupShell({ p, page, onClose }: { p: RendererPlugin; page: WebPage | null; onClose(): void }) {
  const t = useT()
  usePlugins()
  const def = p.popup!
  const status = def.useStatus?.(page) ?? null
  const info = pluginInfo(p.id)
  const name = info ? t(info.name) : p.id
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current
      const box = el?.closest<HTMLElement>('.right.web')
      if (!el || !box) return
      // 图标露着就贴着它；收进拼图（放不下）时贴着拼图，再不行贴着「⋯」（下一行的「更多」是认按钮的名字，不翻）
      const icon = [`.wactions [data-plugin="${CSS.escape(p.id)}"]`, '.wactions .puz', '.rhead [aria-label="更多"]'].map((s) => box.querySelector<HTMLElement>(s)).find((x) => x && x.offsetWidth > 0)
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
  const Logo = p.logo
  const Body = def.Body
  const Foot = def.Foot
  const settings = (pageId?: string) => {
    onClose()
    openSettingsOf(p, () => webHost()?.openSettings(), pageId)
  }
  return (
    <div ref={ref} className="imp plug-pop pshell" style={pos} role="dialog" aria-label={name} data-plugin-popup={p.id}>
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
      <div className="ps-body">
        <Body page={page} onClose={onClose} openSettings={settings} onNotice={(s) => webHost()?.notice(s)} />
      </div>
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

const perms = (t: (k: string, p?: Params) => string, i: PluginInfo) => i.permissions.map((x) => t(PERMISSION_LABEL[x])).join(' · ')

/** 插件面板里的「画布笔记自带」一组：名字、说明、来源（同 Chrome 插件那一行的「来源：…」）、要的权限、开关、去设置 */
export function BuiltinPlugins(props: { onNotice(t: string): void; onSettings(): void }) {
  const t = useT()
  const list = usePlugins()
  return (
    <div className="wlist plug-list" role="list" aria-label={t('内置插件')}>
      {list.map((i) => {
        const p = byId(i.id)
        const name = t(i.name)
        return (
          <div key={i.id} className="wrow plug-row" role="listitem" aria-label={name}>
            <span className={'plug-ic' + (p?.logo ? ' logo' : '')}>{p?.logo ? <p.logo size={18} /> : <Codicon name={p?.icon ?? 'extensions'} size={15} />}</span>
            <div className="wmain">
              <b className="truncate">{name}</b>
              <span className="plug-desc">{t(i.description)}</span>
              <span className="plug-from">{t('来源：画布笔记自带')}</span>
              <span className="plug-perm">{t('权限：{perms}', { perms: perms(t, i) })}</span>
            </div>
            {(p?.Settings || p?.settingsPages) && (
              <button className="iconbtn" aria-label={t('{name} 设置', { name })} title={t('设置')} onClick={() => openSettingsOf(p, props.onSettings)}>
                <Codicon name="settings-gear" size={13} />
              </button>
            )}
            <Toggle on={i.enabled} label={t('启用 {name}', { name })} onChange={(v) => void setPluginEnabled(i.id, v).catch((e) => props.onNotice(errText(e)))} />
          </div>
        )
      })}
    </div>
  )
}

/** 设置搜索、「排顺序 ›」跳到哪个插件那一块（shared/settings-index.ts 的 id） */
const PLUGIN_ROW: Record<string, string> = { clip: 'plClip', video: 'plVideo', translate: 'plTranslate', bookmarks: 'plBook', weread: 'plWeread', adblock: 'plAd' }

/** 设置 · 插件：每个内置插件一块（开关 + 它自己的设置） */
export function PluginsSettings(props: { onNotice(t: string): void }) {
  const t = useT()
  const list = usePlugins()
  return (
    <>
      {list.map((i) => {
        const p = byId(i.id)
        const name = t(i.name)
        return (
          <section key={i.id} className="plug-set" aria-label={name} data-row={PLUGIN_ROW[i.id]}>
            <h4>
              {p?.logo && <p.logo size={18} />}
              {name} <span>{`${t('来源：画布笔记自带')} · ${t('权限：{perms}', { perms: perms(t, i) })}`}</span>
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
