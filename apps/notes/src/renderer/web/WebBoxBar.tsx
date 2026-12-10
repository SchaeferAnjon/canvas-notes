/**
 * 网页上按住 ⌘ 框好一块以后的工具栏（task-4y6p0，用户定「网页按住 ⌘ 框一块的工具条也照选中小条的表画」）：
 * 和 PDF、HTML 上框一块的工具栏是同一个（sel-bar/CapBar.tsx 的 CapButtons），照设置 › 选中小条的表画——条上那几颗、⋯ 里那几颗、
 * 自己加的那颗；网页上框的是一块图，「剪藏」「只看译文」不出现。以前它画在网页里（预加载的 shadow DOM），按钮写死。
 * 框还是网页自己画（preload/webview-reader.ts），这里量着网页在窗口里的位置把工具栏摆在框上方 6，上面放不下放下面（cap-place.ts，同 PDF、HTML）。
 * 点了一颗和网页里按键走同一条路（reading/web-bridge.ts → App 的 onWebBox）。总开关「选好字就弹小条」关着时不出，键照样能按。
 */
import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { capStyle, useCapPlace } from '../reading/cap-place'
import { onShownWebBox, shownWebBox, webBoxAct } from '../reading/web-bridge'
import { CapButtons } from '../sel-bar/CapBar'
import { openBarSettings } from '../sel-bar/run'
import { useBar } from '../sel-bar/store'
import { useKeys } from '../keys'
import { t as tNow } from '../../shared/i18n'

export function WebBoxBar() {
  const s = useSyncExternalStore(onShownWebBox, shownWebBox)
  const { bar } = useBar()
  const K = useKeys()
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => setMore(false), [s])
  // 网页变大变小（右栏下格开了 AI、拖了栏宽）：工具栏重新摆
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!s) return
    const ro = new ResizeObserver(() => setTick((n) => n + 1))
    ro.observe(s.view)
    return () => ro.disconnect()
  }, [s])
  // 焦点在工具栏上（点过 ⋯ 或哪一颗）时 Esc：先收 ⋯ 菜单（CapButtons 管），再收框；焦点在网页里网页自己收；别处（设置、输入框）的 Esc 不管
  useEffect(() => {
    if (!s) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || more || !ref.current?.contains(document.activeElement)) return
      webBoxAct('cancel')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [s, more])
  const at = useCapPlace(
    ref,
    () => {
      if (!s || !s.view.isConnected) return null
      const v = s.view.getBoundingClientRect()
      if (!v.width) return null
      // 框在网页里的位置换成窗口里的（网页和界面同一个缩放，同 web-notes/flow.ts 的 anchorOf）
      const r = s.box.rect
      return { sel: { left: v.left + r.x, top: v.top + r.y, right: v.left + r.x + r.w, bottom: v.top + r.y + r.h }, view: { left: v.left, top: v.top, right: v.right, bottom: v.bottom } }
    },
    [s, tick, bar.enabled],
    ref,
  )
  if (!s || !bar.enabled) return null
  /** 工具栏在网页里的位置（问「记到哪篇」的弹层贴它，App 用 anchorOf 换回窗口坐标） */
  const barInPage = () => {
    const b = ref.current?.getBoundingClientRect()
    const v = s.view.getBoundingClientRect()
    if (!b || !v.width) return undefined
    return { x: b.left - v.left, y: b.top - v.top, w: b.width, h: b.height }
  }
  const act = (a: Parameters<typeof webBoxAct>[0], cmd?: string) => {
    const b = barInPage()
    webBoxAct(a, { ...(cmd ? { cmd } : {}), ...(b ? { bar: b } : {}) })
  }
  return (
    <div
      ref={ref}
      className={'cap capbar webcap' + (at?.nohl ? ' nohl' : '') + (at?.nokbd ? ' nokbd' : '')}
      role="toolbar"
      aria-label="框好的这块"
      data-testid="web-box-bar"
      style={capStyle(at) as CSSProperties}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <CapButtons
        place="web"
        quote={false}
        more={more}
        setMore={setMore}
        onCancel={() => webBoxAct('cancel')}
        escKey={K('escape')}
        acts={{
          explain: () => act('explain'),
          translate: () => act('translate'),
          quote: () => act('quote'),
          copy: () => act('copy'),
          cmd: (id) => act('cmd', id),
          trSettings: () => act('settings'),
          add: () => openBarSettings({ view: 'edit', sample: { text: s.box.text || tNow('框下来的那张图'), title: s.box.title } }),
          settings: () => openBarSettings({ view: 'list' }),
        }}
      />
    </div>
  )
}
