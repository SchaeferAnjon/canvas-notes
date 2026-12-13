/**
 * 嵌进软件窗口的插件页面（别人的插件的小窗、面板）：<webview> 开插件自己的网页（chrome-extension://<插件>/<页>），
 * 和网页标签一样在内置浏览器的分区、各自一个进程。所以它卡死、崩了只是这一块没反应，软件照常能用：
 * 上面出一行「「网页高亮」没有响应 · 重新载入 · 停用」，并报给主进程（连着出错 3 次自动停用，main/plugins/spec）。
 * 挂好时告诉主进程它不是网页标签（插件的 tabs.query 里不出现它）。
 */
import { useEffect, useRef, useState } from 'react'
import type { PluginRow } from '../../../shared/plugin-spec'
import { useT } from '../../i18n'
import type { WebviewEl } from '../../web/WebView'
import './spec.css'

/** 页面里跑一句空话多久还没回算没有响应 */
const PING_LATE_MS = 5000

export function PluginPage(props: { plugin: PluginRow; url: string; onDisabled?(): void; /** 页面内容多高（小窗跟着变高） */ onHeight?(h: number): void; /** 小窗里给页面的高（面板里不给：占满） */ height?: number }) {
  const t = useT()
  const view = useRef<WebviewEl | null>(null)
  const [hung, setHung] = useState(false)
  const { plugin } = props
  /** 我们自己在结束它的进程 */
  const killing = useRef(false)
  /** 页面的编号（挂好时记下：收起时 webview 已经拿掉了，问不到） */
  const wcId = useRef<number | null>(null)
  const kill = () => {
    if (wcId.current === null) return
    killing.current = true
    window.cnPluginSpec.killPage(wcId.current)
  }
  useEffect(() => {
    const w = view.current
    if (!w) return
    const shown = () => {
      try {
        wcId.current = w.getWebContentsId()
        window.cnPluginSpec.pageShown(wcId.current)
      } catch {
        // 还没挂上：等事件
      }
    }
    // 没有响应：Chromium 报的（用户点、按键时它才看）和自己探到的（下面）同一处记，一次只记一次出错
    let hungNow = false
    const unresponsive = () => {
      if (hungNow) return
      hungNow = true
      setHung(true)
      window.cnPluginSpec.fault(plugin.id, 'unresponsive', props.url)
    }
    const responsive = () => {
      hungNow = false
      setHung(false)
    }
    const gone = (e: Event) => {
      // 是我们自己结束的（重新载入、收起时它还卡着）：不算出错
      if (killing.current) return void (killing.current = false)
      hungNow = true
      setHung(true)
      window.cnPluginSpec.fault(plugin.id, 'crashed', String((e as Event & { details?: { reason?: string } }).details?.reason ?? ''))
    }
    // 自己探一探：插件自己在后台死循环时没人点也要知道（隔 2 秒在页面里量一下有多高，5 秒还没回就算没有响应；回了就好了）
    let ready = false
    let waiting = false
    const ping = window.setInterval(() => {
      if (!ready || waiting) return
      waiting = true
      const late = window.setTimeout(unresponsive, PING_LATE_MS)
      w.executeJavaScript('document.documentElement.scrollHeight').then(
        (h) => {
          window.clearTimeout(late)
          waiting = false
          if (hungNow) responsive()
          if (typeof h === 'number') props.onHeight?.(h)
        },
        () => (window.clearTimeout(late), (waiting = false)),
      )
    }, 2000)
    // 载好（重新载入以后也是）：从头探，量一下页面多高（小窗跟着内容高，照 Chrome 插件的小窗）
    const loaded = () => {
      ready = true
      waiting = false
      hungNow = false
      void w.executeJavaScript('document.documentElement.scrollHeight').then((h) => typeof h === 'number' && props.onHeight?.(h), () => undefined)
    }
    w.addEventListener('dom-ready', loaded)
    shown()
    w.addEventListener('did-attach', shown)
    w.addEventListener('dom-ready', shown)
    w.addEventListener('unresponsive', unresponsive)
    w.addEventListener('responsive', responsive)
    w.addEventListener('render-process-gone', gone)
    return () => {
      // 收起时它还卡着：结束它的进程（不然它一直死循环占着 CPU，下次开小窗也还是卡着）
      if (hungNow) kill()
      window.clearInterval(ping)
      w.removeEventListener('dom-ready', loaded)
      w.removeEventListener('did-attach', shown)
      w.removeEventListener('dom-ready', shown)
      w.removeEventListener('unresponsive', unresponsive)
      w.removeEventListener('responsive', responsive)
      w.removeEventListener('render-process-gone', gone)
    }
  }, [plugin.id, props.url])
  return (
    <div className="pls-page" data-plugin-page={plugin.id}>
      {hung && (
        <div className="pls-hung" role="alert">
          <span className="msg truncate">{t('「{name}」没有响应', { name: plugin.name })}</span>
          <button type="button" onClick={() => (setHung(false), kill(), window.setTimeout(() => view.current?.reload(), 100))}>
            {t('重新载入')}
          </button>
          <span className="sep">·</span>
          <button type="button" onClick={() => void window.cnPluginSpec.setEnabled(plugin.id, false).then(() => props.onDisabled?.())}>
            {t('停用')}
          </button>
        </div>
      )}
      <webview ref={(el) => void (view.current = el as WebviewEl | null)} src={props.url} partition="persist:web" style={props.height ? { height: props.height, flex: 'none' } : undefined} />
    </div>
  )
}
