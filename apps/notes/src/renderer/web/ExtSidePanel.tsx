import { Codicon } from '@cn/design'
import { Sash } from '@cn/design/sash'
import '@cn/design/sash.css'
import { useEffect, useRef, useState } from 'react'
import type { SidePanelState } from '../../shared/web-api'
import { ipcOn } from '../crash/ipc'
import type { WebviewEl } from './WebView'

/** 拖出来的宽记在本机；没拖过用 CSS 里的默认（网页栏的四成，240 到 360） */
const WIDTH_KEY = 'cn.extSidePanelWidth'
export const SIDE_MIN = 240
/** 网页至少留这么宽 */
const PAGE_MIN = 320

function savedWidth(): number | null {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY))
    return n >= SIDE_MIN ? n : null
  } catch {
    return null
  }
}

/**
 * Chrome 插件的侧边栏（chrome.sidePanel）：网页右边一栏，上面一行是插件图标、名字和关闭，下面是插件的页面；左边那条缝能拖宽，双击回默认宽。
 * 和 Chrome 一样开在网页右边、同时只开一个插件的；开关由插件说了算（主进程 web/ext-api/side-panel.ts），这里只画。
 */
export function ExtSidePanel() {
  const [st, setSt] = useState<SidePanelState | null>(null)
  const [width, setWidth] = useState<number | null>(savedWidth)
  const box = useRef<HTMLElement | null>(null)
  const view = useRef<WebviewEl | null>(null)
  useEffect(() => ipcOn(window.cnWeb.onSidePanel, 'cnWeb.onSidePanel')(setSt), [])
  useEffect(() => {
    const w = view.current
    if (!st || !w) return
    // 挂好了告诉主进程（插件这时收到 sidePanel.onOpened）；did-attach 可能在这里登记之前就发过了，再等 dom-ready 补一次（主进程只认第一次）
    const attached = () => {
      try {
        window.cnWeb.sidePanelShown(st.extensionId, w.getWebContentsId())
      } catch {
        // 还没挂上：等事件
      }
    }
    attached()
    w.addEventListener('did-attach', attached)
    w.addEventListener('dom-ready', attached)
    return () => {
      w.removeEventListener('did-attach', attached)
      w.removeEventListener('dom-ready', attached)
    }
  }, [st])
  if (!st) return null
  const save = (w: number | null) => {
    try {
      if (w === null) localStorage.removeItem(WIDTH_KEY)
      else localStorage.setItem(WIDTH_KEY, String(Math.round(w)))
    } catch {
      // 记不住宽度不影响使用
    }
  }
  return (
    <>
      <Sash
        className="sash wside-sash"
        aria-label="拖动调整侧边栏宽度"
        onStart={(e) => {
          const el = box.current
          const host = el?.parentElement
          if (!el || !host) return null
          const sx = e.clientX
          const w0 = el.getBoundingClientRect().width
          const max = Math.max(SIDE_MIN, host.getBoundingClientRect().width - PAGE_MIN)
          return (ev) => setWidth(Math.min(max, Math.max(SIDE_MIN, w0 - (ev.clientX - sx))))
        }}
        onEnd={() => setWidth((w) => (save(w), w))}
        onReset={() => (save(null), setWidth(null))}
      />
      <section ref={box} className="wside" aria-label="侧边栏" data-ext={st.extensionId} style={width ? { width } : undefined}>
      <div className="wside-top">
        <img src={st.icon} width={16} height={16} alt="" />
        <span className="truncate">{st.name}</span>
        <button className="wib" aria-label="关闭侧边栏" data-tip="关闭侧边栏" data-side="below-left" onClick={() => window.cnWeb.closeSidePanel(st.extensionId)}>
          <Codicon name="close" size={14} />
        </button>
      </div>
      <webview key={st.url} ref={(el) => void (view.current = el as WebviewEl | null)} src={st.url} partition="persist:web" />
      </section>
    </>
  )
}
