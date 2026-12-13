/**
 * 照规范写的受信任插件（七个自带插件都是）在窗口里那一半接到插件框架上：插件交来 '@cn/plugin-api/app' 的 AppEntry，
 * 这里给它 AppContext（软件的本事经这一层交给它，插件不引软件里面的代码），它交回的东西就是插件框架认的 RendererPlugin。
 */
import { keyText, makeApi, readManifest } from '@cn/plugin-api'
import type { AppContext, AppEntry } from '@cn/plugin-api/app'
import type { AppExtras } from './app-host'
import { showToast } from '@cn/design/toast'
import { t as tNow, uiLang } from '../../../shared/i18n'
import { when } from '../../../shared/when'
import { useT } from '../../i18n'
import { errText, pluginInfo, setPluginSettings, usePageState, usePlugins, webHost } from '../host'
import { openPluginSettings } from '../settings-page'
import type { RendererPlugin } from '../types'
import { appServices } from '../services'
import { moreAppContext } from './trusted-app-more'

/** 发给自带插件的事件：主进程只发一条，这里按插件分给它挂的回调 */
const subs = new Map<string, Map<string, Set<(p: unknown) => void>>>()
let wired = false
function on(id: string, event: string, cb: (p: unknown) => void): () => void {
  if (!wired) {
    wired = true
    window.cnPluginSpec.onTrustedEvent((to, ev, payload) => {
      for (const [pid, byEvent] of subs) if (!to || to === pid) for (const f of [...(byEvent.get(ev) ?? [])]) f(payload)
    })
  }
  const byEvent = subs.get(id) ?? new Map<string, Set<(p: unknown) => void>>()
  subs.set(id, byEvent)
  const set = byEvent.get(event) ?? new Set()
  byEvent.set(event, set)
  set.add(cb)
  return () => set.delete(cb)
}

/**
 * 清单 contributes.commands 里写的默认键（Alt+Cmd+S）填进插件同一 id 的快捷键（⌥⌘S）：插件 keys 里没写键的照清单
 */
function keysFromManifest(p: RendererPlugin, manifest: unknown): RendererPlugin {
  if (!manifest || !p.keys) return p
  const r = readManifest(manifest, { builtin: true })
  if (!r.ok) throw new Error(`自带插件 ${p.id} 的 manifest.json 不对：${r.errors.join('；')}`)
  const def = new Map(r.spec.contributes.commands.flatMap((c) => (c.keys ? [[c.id, keyText(c.keys)!] as const] : [])))
  return { ...p, keys: p.keys.map((k) => (k.keys || !def.has(k.id) ? k : { ...k, keys: def.get(k.id)! })) }
}

/**
 * extras：受信任插件另外拿到的几样（app-host.tsx 的 appExtras）。由插件表那边（plugins/index.tsx）交进来、不在这里引：
 * 那几样连着视频那一行、网页配对的界面和它们的样式，引的先后决定样式表的先后，放在插件表原来引视频插件的位置
 */
export function appPlugin(entry: AppEntry, manifest?: unknown, extras?: AppExtras): RendererPlugin {
  const id = entry.id
  const ctx: AppContext = {
    id,
    call: (method, ...args) => window.cnPlugins.call(id, method, ...args),
    // 单元测试里没有预加载（window.cnPlugins）：挂不上就是没有事件
    on: (event, cb) => (typeof window !== 'undefined' && window.cnPlugins ? window.cnPlugins.on(id, event, cb) : () => undefined),
    info: () => pluginInfo(id),
    useInfo() {
      usePlugins()
      return pluginInfo(id)
    },
    setSettings: (patch) => setPluginSettings(id, patch),
    openSettings: (pageId) => openPluginSettings(id, pageId),
    web: {
      page: () => webHost()?.page() ?? null,
      command: (wcId, cmd, arg) => webHost()?.command(wcId, id, cmd, arg),
      usePageState: <T,>(wcId: number | undefined) => usePageState<T>(wcId, id),
      show: () => webHost()?.show(),
      open: (url, newTab) => webHost()?.open(url, newTab),
      view() {
        const v = webHost()?.view()
        return v ? { reload: () => v.reload(), focus: () => v.focus() } : null
      },
      openPopup: (pid) => webHost()?.openPopup(pid),
    },
    notice(text) {
      const h = webHost()
      if (h) h.notice(text)
      else showToast({ key: `plugin-${id}`, text, nonce: Date.now() })
    },
    locale: { t: (zh, params) => tNow(zh, params), useT, lang: () => (uiLang() === 'en' ? 'en' : 'zh'), when: (ms, opts) => when(ms, opts) },
    errText,
    services: appServices,
    ...moreAppContext(id),
    api: makeApi(
      (method, args) => window.cnPluginSpec.trustedCall(id, method, args),
      (event, cb) => on(id, event, cb),
    ),
    ...(extras as AppExtras),
  }
  // 插件交回的设置页拿到的 info 是公开的那几样（PluginInfoView），软件给的完整 PluginInfo 只多不少
  return keysFromManifest(entry.activate(ctx) as RendererPlugin, manifest)
}
