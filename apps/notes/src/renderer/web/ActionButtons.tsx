/**
 * 网页栏插件那排（照 Fable 插件设计「修后」那排，入口位置照「入口修前」：还在网页栏这一行原来的地方）：
 * 装进来的 Chrome 插件（从 Chrome 导入、从 Chrome 应用商店装的）用它自己的彩色图标，有角标就画角标；
 * 固定了的排在外面，放不下的从后往前收进最右那颗拼图；拼图里是全部 Chrome 插件，一行一颗，右边图钉是固定 / 取消固定，最下面「管理插件」。
 * 点一颗开它的小窗；右键是名字和版本、设置（插件有设置页时）、固定 / 取消固定、管理插件（照《浏览器插件规范》第 4 节）。
 * 以前「固定到地址栏右边，最多 2 个」那套并进来了：新装的默认固定，取消固定的记在本机（cn.unpinnedActions）。
 */
import { Codicon } from '@cn/design'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ActionState, ExtensionInfo } from '../../shared/web-api'
import { t as tNow } from '../../shared/i18n'
import { ipcOn } from '../crash/ipc'
import { runOwnAction, useOwnActions } from '../plugins'
import { pluginInfo, webHost } from '../plugins/host'
import { openPluginSettings } from '../plugins/settings-page'
import { MenuItem, Popover } from '../shell/Shell'

const UNPIN_KEY = 'cn.unpinnedActions'
/** 一颗占的宽（28 加间隔 2）、拼图那颗 */
const ITEM_W = 30
const PUZZLE_W = 30

let unpinned: string[] = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(UNPIN_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    // 记不住取消固定了哪些：当都固定着
    return []
  }
})()
const pinSubs = new Set<() => void>()

/** 取消固定了哪些插件（插件的 runtime id）；记在本机 */
export function useUnpinned(): string[] {
  return useSyncExternalStore(
    (f) => {
      pinSubs.add(f)
      return () => pinSubs.delete(f)
    },
    () => unpinned,
  )
}

/** 固定 / 取消固定一颗 */
export function togglePin(id: string) {
  unpinned = unpinned.includes(id) ? unpinned.filter((x) => x !== id) : [...unpinned, id]
  try {
    localStorage.setItem(UNPIN_KEY, JSON.stringify(unpinned))
  } catch {
    // 存不下只是下次不记得
  }
  pinSubs.forEach((f) => f())
}

export function useActions(): ActionState[] {
  const [actions, setActions] = useState<ActionState[]>([])
  useEffect(() => {
    let alive = true
    const load = () => void window.cnWeb.actions().then((s) => alive && setActions(s.actions))
    load()
    const off = ipcOn(window.cnWeb.onActionsChanged, 'cnWeb.onActionsChanged')(load)
    return () => {
      alive = false
      off()
    }
  }, [])
  return actions
}

/** 装着的 Chrome 插件（名字、版本、设置页）：按 runtime id 查；插件开关、装上、移除后按钮那边会变，跟着重读 */
function useExtensionInfo(actions: ActionState[]): Map<string, ExtensionInfo> {
  const [list, setList] = useState<ExtensionInfo[]>([])
  const key = actions.map((a) => a.id).join(',')
  useEffect(() => {
    let alive = true
    void window.cnWeb.extensions().then((l) => alive && setList(l))
    return () => {
      alive = false
    }
  }, [key])
  return new Map(list.filter((x) => x.runtimeId).map((x) => [x.runtimeId!, x]))
}

/** 点插件按钮：有弹窗的贴着按钮开弹窗，没有的通知插件「被点了」；插件把按钮关了时不做事（和 Chrome 一样） */
export function activateAction(a: ActionState, el: HTMLElement, tabId: number) {
  if (a.disabled) return
  const r = el.getBoundingClientRect()
  void window.cnWeb.activateAction(a.id, { x: r.left, y: r.top, width: r.width, height: r.height }, tabId)
}

export function ActionIcon({ a }: { a: ActionState }) {
  return (
    <>
      <img src={a.icon} alt="" draggable={false} />
      {a.text && (
        <i className="badge" style={a.color || a.textColor ? { ...(a.color ? { background: a.color } : {}), ...(a.textColor ? { color: a.textColor } : {}) } : undefined}>
          {a.text}
        </i>
      )}
    </>
  )
}

/**
 * 网页栏插件那排：children 是内置插件放在这里的按钮（排在前面），后面是 Chrome 插件，最右是拼图。
 * onManage：「管理插件」，开「⋯ › 插件」那一页；onOpen：在中间开成一页（插件的设置页：照 Chrome 开成整页，网页栏太窄放不下）
 */
export function ActionButtons({ tabId, children, onManage, onOpen }: { tabId: number; children?: ReactNode; onManage(): void; onOpen(url: string, title: string): void }) {
  const raw = useActions()
  const off = useUnpinned()
  const info = useExtensionInfo(raw)
  // 照插件面板里的顺序（装进来的先后），不照插件按钮报上来的先后（那个每次开软件不一样）
  const order = [...info.keys()]
  const at = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length)
  const actions = [...raw].sort((a, b) => at(a.id) - at(b.id))
  const ref = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(99)
  const own = useOwnActions()
  const [puzzle, setPuzzle] = useState<HTMLElement | null>(null)
  const [ctx, setCtx] = useState<{ id: string; el: HTMLElement } | null>(null)
  const pinned = actions.filter((a) => !off.includes(a.id))
  const shown = pinned.slice(0, fit)
  const pinnedN = pinned.length

  // 这一行量一次（照 Chrome：窄了先缩地址栏，固定的插件最后才收进拼图）：地址块只留它最窄的宽（web-top.css 的 .wrow1 > .addr min-width，
  // 网页栏窄于 470 时 60），别的按钮照它们现在的宽，剩下的放几颗；放不下的从后往前收进拼图
  useLayoutEffect(() => {
    const row = ref.current
    const host = row?.parentElement
    if (!row || !host) return
    const measure = () => {
      let others = 0
      for (const el of Array.from(host.children) as HTMLElement[]) {
        if (el === row) continue
        // 地址块（网页标签在左边竖排条里，task-xk3cn）只算它最窄的宽，剩下的都能给插件
        others += (el.classList.contains('addr') ? parseFloat(getComputedStyle(el).minWidth) || 0 : el.offsetWidth) + 2
      }
      const fixed = (Array.from(row.querySelectorAll<HTMLElement>(':scope > :not(.wact-x):not(.puz):not(.plug-own)')) as HTMLElement[]).reduce((w, el) => w + el.offsetWidth + 2, 0)
      const free = host.clientWidth - 12 - others - fixed - PUZZLE_W
      // 我们自己的彩色插件固定在前面，最后才收：先放它们（一颗也是 ITEM_W），放不下的从后往前收进拼图；剩下的地方再放 Chrome 插件
      const mine = Array.from(row.querySelectorAll<HTMLElement>(':scope > .plug-own'))
      const keep = Math.max(0, Math.min(mine.length, Math.floor(free / ITEM_W)))
      mine.forEach((el, i) => (el.hidden = i >= keep))
      setFit(Math.max(0, Math.floor((free - keep * ITEM_W) / ITEM_W)))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(host)
    // 网页栏宽度不变、网页标签开了关了（比如插件装好时开的欢迎页被关掉）、旁边的按钮换了，也要重新量
    const mo = new MutationObserver(measure)
    mo.observe(host, { childList: true, subtree: true })
    // 网页栏宽窄那一档（w-narrow 等）换了：地址块最窄的宽跟着从 190 变 60，宽度没变时上面两样都不报，也要重新量
    // （重开软件时这一行先按宽的那档量好、class 后到，我们的彩色插件就一直收在拼图里）
    const panel = host.closest('.right.web')
    if (panel) mo.observe(panel, { attributes: true, attributeFilter: ['class'] })
    return () => (ro.disconnect(), mo.disconnect())
  }, [pinnedN, own.length])

  const run = (a: ActionState, el: HTMLElement) => activateAction(a, el, tabId)
  // 插件快捷键 _execute_action：和点它的按钮一样，露着就贴着它开，收在拼图里的贴着拼图开
  const live = useRef({ actions, shown, run, info })
  live.current = { actions, shown, run, info }
  useEffect(
    () =>
      ipcOn(window.cnWeb.onRunAction, 'cnWeb.onRunAction')((id) => {
        const { actions: all, shown: out, run: go, info: names } = live.current
        const a = all.find((x) => x.id === id)
        const row = ref.current
        if (!a || !row) return
        const el = (out.includes(a) && row.querySelector<HTMLElement>(`.wact-x[aria-label="${CSS.escape(names.get(a.id)?.name ?? a.title)}"]`)) || row.querySelector<HTMLElement>('.puz') || row
        go(a, el)
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  /** 一颗插件叫什么：和插件面板同一个名字（照界面语言从 _locales 取的，main/web/chrome-data.ts 的 localizedName）；面板还没回来时先用库给的 */
  const nameOf = (a: ActionState) => info.get(a.id)?.name ?? a.title
  /** 我们自己的插件那一颗的右键：名字、设置（有设置整页的）、固定 / 取消固定、管理插件（照 Chrome 插件那一颗） */
  const ownMenu = (id: string) => {
    const p = own.find((x) => x.id === id)
    if (!p) return null
    const isOff = off.includes(id)
    const close = () => (setCtx(null), setPuzzle(null))
    return (
      <>
        <div className="wact-ctxh">
          <b className="truncate">{tNow(pluginInfo(id)?.name ?? id)}</b>
          <span className="num">内置</span>
        </div>
        {p.settingsPages && <MenuItem icon="settings-gear" label={'设置'} onClick={() => (close(), openPluginSettings(id))} />}
        <MenuItem icon={isOff ? 'pin' : 'pinned'} label={isOff ? '固定' : '取消固定'} onClick={() => (togglePin(id), setCtx(null))} />
        <div className="ms" />
        <MenuItem icon="extensions" label={'管理插件'} onClick={() => (close(), onManage())} />
      </>
    )
  }
  const menuOf = (id: string) => {
    if (id.startsWith('own:')) return ownMenu(id.slice(4))
    const a = actions.find((x) => x.id === id)
    const x = info.get(id)
    if (!a) return null
    const isOff = off.includes(id)
    const close = () => (setCtx(null), setPuzzle(null))
    return (
      <>
        <div className="wact-ctxh">
          <b className="truncate">{nameOf(a)}</b>
          {x && <span className="num">{x.version}</span>}
        </div>
        {x?.options && <MenuItem icon="settings-gear" label="设置" onClick={() => (close(), onOpen(`chrome-extension://${id}/${x.options}`, x.name))} />}
        <MenuItem icon={isOff ? 'pin' : 'pinned'} label={isOff ? '固定' : '取消固定'} onClick={() => (togglePin(id), setCtx(null))} />
        <div className="ms" />
        <MenuItem icon="extensions" label="管理插件" onClick={() => (close(), onManage())} />
      </>
    )
  }

  return (
    <div
      className="wactions"
      role="toolbar"
      aria-label="插件按钮"
      ref={ref}
      // 我们自己的那几颗（children 里的 .plug-own）右键：同 Chrome 插件那一颗的菜单
      onContextMenu={(e) => {
        const el = (e.target as Element).closest<HTMLElement>('.plug-own')
        if (!el) return
        e.preventDefault()
        setCtx({ id: 'own:' + el.dataset.own, el })
      }}
    >
      {children}
      {shown.map((a) => (
        <button
          key={a.id}
          className={'iconbtn wact wact-x' + (ctx?.id === a.id ? ' on' : '') + (a.disabled ? ' off' : '')}
          aria-label={nameOf(a)}
          aria-disabled={a.disabled || undefined}
          data-tip={nameOf(a)}
          data-side="below"
          onClick={(e) => run(a, e.currentTarget)}
          onContextMenu={(e) => (e.preventDefault(), setCtx({ id: a.id, el: e.currentTarget }))}
        >
          <ActionIcon a={a} />
        </button>
      ))}
      {(actions.length > 0 || own.length > 0) && (
        <button className={'iconbtn wact puz' + (puzzle ? ' on' : '')} aria-label="插件" aria-expanded={!!puzzle} data-tip="插件" data-side="below" onClick={(e) => setPuzzle(puzzle ? null : e.currentTarget)}>
          <Codicon name="extensions" size={15} />
        </button>
      )}
      {puzzle && (
        <Popover anchor={puzzle} label="插件" className="wact-pop" align="end" gap={6} onClose={() => setPuzzle(null)}>
          <div className="mh">插件</div>
          {/* 我们自己的插件在前（全部列着，右边图钉固定 / 取消固定）：点了和点网页栏上那一颗一样；收进来的、取消固定的小窗贴着拼图开 */}
          {own.map((p) => {
            const name = tNow(pluginInfo(p.id)?.name ?? p.id)
            const pin = !off.includes(p.id)
            return (
              <div key={'own-' + p.id} className="pr" role="none" onContextMenu={(e) => (e.preventDefault(), setCtx({ id: 'own:' + p.id, el: e.currentTarget }))}>
                <button
                  className="mi prun"
                  role="menuitem"
                  aria-label={name}
                  onClick={() => {
                    setPuzzle(null)
                    const h = webHost()
                    runOwnAction(p, h?.page() ?? null, false, (id) => h?.openPopup(id))
                  }}
                >
                  {p.logo && <p.logo size={18} />}
                  <span className="truncate">{name}</span>
                </button>
                <button className={'ppin' + (pin ? ' on' : '')} aria-label={`${pin ? '取消固定' : '固定'} ${name}`} aria-pressed={pin} data-tip={pin ? '取消固定' : '固定'} data-side="left" onClick={() => togglePin(p.id)}>
                  <Codicon name={pin ? 'pinned' : 'pin'} size={14} />
                </button>
              </div>
            )
          })}
          {actions.map((a) => {
            const pin = !off.includes(a.id)
            const name = nameOf(a)
            return (
              <div key={a.id} className="pr" role="none" onContextMenu={(e) => (e.preventDefault(), setCtx({ id: a.id, el: e.currentTarget }))}>
                <button
                  className={'mi prun' + (a.disabled ? ' off' : '')}
                  role="menuitem"
                  aria-label={name}
                  aria-disabled={a.disabled || undefined}
                  onClick={() => {
                    // 外面露着这一颗就贴着它开，收在拼图里的贴着拼图开
                    const el = (shown.includes(a) && ref.current?.querySelector<HTMLElement>(`.wact-x[aria-label="${CSS.escape(name)}"]`)) || puzzle
                    setPuzzle(null)
                    run(a, el)
                  }}
                >
                  <img src={a.icon} alt="" draggable={false} />
                  <span className="truncate">{name}</span>
                </button>
                <button className={'ppin' + (pin ? ' on' : '')} aria-label={`${pin ? '取消固定' : '固定'} ${name}`} aria-pressed={pin} data-tip={pin ? '取消固定' : '固定'} data-side="left" onClick={() => togglePin(a.id)}>
                  <Codicon name={pin ? 'pinned' : 'pin'} size={14} />
                </button>
              </div>
            )
          })}
          <div className="ms" />
          <MenuItem icon="extensions" label="管理插件" onClick={() => (setPuzzle(null), onManage())} />
        </Popover>
      )}
      {ctx && (
        <Popover anchor={ctx.el} label="插件" className="wact-ctx" align="end" gap={4} onClose={() => setCtx(null)}>
          {menuOf(ctx.id)}
        </Popover>
      )}
    </div>
  )
}
