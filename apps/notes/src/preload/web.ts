/** window.cnWeb：内置浏览器的接口（见 shared/web-api.ts） */
import { ipcRenderer } from 'electron'
import type { ActionState, CnWebApi } from '../shared/web-api'

const PARTITION = 'persist:web'

/** electron-chrome-extensions 给界面用的通道（它自带的 <browser-action-list> 也走这个） */
const crx = (name: string, ...args: unknown[]) => ipcRenderer.invoke('crx-msg-remote', PARTITION, name, ...args)

function on<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const h = (_e: unknown, ...args: unknown[]) => cb(...(args as T))
  ipcRenderer.on(channel, h)
  return () => ipcRenderer.removeListener(channel, h)
}

let observing = 0

/** electron-chrome-extensions 给的一个插件按钮的状态（整体的，或某个标签的）；enabled、textColor、shown 是 main/web/ext-api/action.ts 补的 */
interface TabActionState {
  title?: string
  text?: string
  color?: string
  textColor?: string
  popup?: string
  iconModified?: number
  enabled?: boolean
  shown?: boolean
}

export const webApi: CnWebApi = {
  bookmarks: () => ipcRenderer.invoke('web:bookmarks'),
  addBookmark: (b) => ipcRenderer.invoke('web:bookmark-add', b),
  removeBookmark: (id) => ipcRenderer.invoke('web:bookmark-remove', id),
  onBookmarksChanged: (cb) => on('web:bookmarks-changed', cb),
  importBookmarks: (id) => ipcRenderer.invoke('web:bookmarks-import', id),
  history: (q, limit) => ipcRenderer.invoke('web:history', q, limit),
  importHistory: (id) => ipcRenderer.invoke('web:history-import', id),
  recent: () => ipcRenderer.invoke('web:recent'),
  removeRecent: (url) => ipcRenderer.invoke('web:recent-remove', url),
  onRecentChanged: (cb) => on('web:recent-changed', cb),
  chromeProfiles: () => ipcRenderer.invoke('web:chrome-profiles'),
  extensions: () => ipcRenderer.invoke('web:extensions'),
  extUsage: () => ipcRenderer.invoke('ext:usage'),
  chromeExtensions: (id) => ipcRenderer.invoke('web:chrome-extensions', id),
  importExtensions: (id, ids) => ipcRenderer.invoke('web:extensions-import', id, ids),
  setExtensionEnabled: (id, on) => ipcRenderer.invoke('web:extension-enable', id, on),
  removeExtension: (id) => ipcRenderer.invoke('web:extension-remove', id),
  storeItem: (url) => ipcRenderer.invoke('web:store-item', url),
  installFromStore: (id) => ipcRenderer.invoke('web:extension-install-store', id),
  onExtAutoInstalled: (cb) => on('web:ext-auto-installed', cb),
  takeExtAutoInstalled: () => ipcRenderer.invoke('web:ext-auto-installed-take'),
  extUpdateApprovals: () => ipcRenderer.invoke('web:ext-update-approvals'),
  onExtUpdateApprovals: (cb) => on('web:ext-update-approvals', cb),
  acceptExtUpdate: (id) => ipcRenderer.invoke('web:ext-update-accept', id),
  declineExtUpdate: (id) => ipcRenderer.invoke('web:ext-update-decline', id),
  setExtensionNewtab: (id, on) => ipcRenderer.invoke('web:extension-newtab', id, on),
  setExtensionFileAccess: (id, on) => ipcRenderer.invoke('web:extension-file-access', id, on),
  revokeExtensionPermission: (id, item) => ipcRenderer.invoke('web:extension-permission-revoke', id, item),
  onExtPermissionAsk: (cb) => on('web:ext-permission-ask', cb),
  answerExtPermission: (reqId, allow) => ipcRenderer.send('web:ext-permission-answer', reqId, allow),
  extNewtab: () => ipcRenderer.invoke('web:ext-newtab'),
  onExtNewtabChanged: (cb) => on('web:ext-newtab-changed', cb),
  onTabGroups: (cb) => on('web:tab-groups', cb),
  tabGroups: () => ipcRenderer.invoke('web:tab-groups'),
  tabGroup: (op) => ipcRenderer.invoke('web:tab-group', op),
  zoom: (id) => ipcRenderer.invoke('web:zoom', id),
  zoomSet: (id, op) => ipcRenderer.invoke('web:zoom-set', id, op),
  onZoom: (cb) => on('web:zoom-changed', cb),
  zoomPlace: (ids, place) => ipcRenderer.send('web:zoom-place', ids, place),
  fit: (id) => ipcRenderer.invoke('web:fit', id),
  fitSet: (id, on) => ipcRenderer.invoke('web:fit-set', id, on),
  onFit: (cb) => on('web:fit-changed', cb),
  pinch: (id, ev) => ipcRenderer.send('web:pinch', id, ev),
  smartZoomOn: () => ipcRenderer.invoke('app:smart-zoom-on'),
  onPaneZoom: (cb) => on('app:pane-zoom', cb),
  omniboxKeywords: () => ipcRenderer.invoke('web:omnibox-keywords'),
  omnibox: (action, extId, text) => ipcRenderer.invoke('web:omnibox', action, extId, text),
  async actions() {
    const state = (await crx('browserAction.getState')) as {
      activeTabId?: number
      actions: ({ id: string; tabs?: Record<string, TabActionState> } & TabActionState)[]
    }
    const tab = state.activeTabId
    const actions: ActionState[] = state.actions.map((a) => {
      const t = (tab !== undefined && a.tabs?.[tab]) || {}
      const q = new URLSearchParams({ tabId: String(tab ?? -1), partition: PARTITION })
      const mod = t.iconModified ?? a.iconModified
      if (mod) q.set('t', String(mod))
      return {
        id: a.id,
        title: t.title ?? a.title ?? '',
        ...((t.text ?? a.text) ? { text: t.text ?? a.text } : {}),
        ...((t.color ?? a.color) ? { color: t.color ?? a.color } : {}),
        ...((t.textColor ?? a.textColor) ? { textColor: t.textColor ?? a.textColor } : {}),
        // 关没关：标签自己的开关 > 页面规则让它在这一页亮 > 整体的开关（main/web/ext-api/action.ts 的 enabled 同一个规矩）
        ...((t.enabled ?? (t.shown ? true : a.enabled !== false)) ? {} : { disabled: true }),
        ...((t.popup ?? a.popup) ? { popup: t.popup ?? a.popup } : {}),
        icon: `crx://extension-icon/${a.id}/32/2?${q}`,
      }
    })
    return { ...(tab !== undefined ? { activeTabId: tab } : {}), actions }
  },
  onRunAction: (cb) => on('web:ext-run-action', cb),
  activateAction: (id, rect, tabId) => crx('browserAction.activate', { eventType: 'click', extensionId: id, tabId, alignment: '', anchorRect: rect }),
  onActionsChanged(cb) {
    if (observing++ === 0) void crx('browserAction.addObserver')
    const off = on('browserAction.update', cb)
    return () => {
      off()
      if (--observing === 0) void crx('browserAction.removeObserver')
    }
  },
  onSidePanel: (cb) => on('web:side-panel', cb),
  sidePanelShown: (ext, wc) => ipcRenderer.send('web:side-panel-shown', ext, wc),
  closeSidePanel: (ext) => ipcRenderer.send('web:side-panel-close', ext),
  setActiveTab: (id) => ipcRenderer.invoke('web:active', id),
  onOpenTab: (cb) => on('web:open-tab', cb),
  onFocused: (cb) => on('web:focused', cb),
  onAudio: (cb) => on('web:audio', cb),
  setMuted: (id, muted) => ipcRenderer.send('web:set-muted', id, muted),
  tabCreated: (reqId, id) => ipcRenderer.send('web:tab-created', reqId, id),
  onTabCommand: (cb) => on('web:tab-command', cb),
  setTabs: (list) => ipcRenderer.send('web:tabs', list),
  newtab: () => ipcRenderer.invoke('web:newtab'),
  extTheme: (t) => ipcRenderer.send('web:ext-theme', t),
  onKey: (cb) => on('web:key', cb),
  saveImage: (src, nameHint, opts) => ipcRenderer.invoke('web:save-image', src, nameHint, opts),
  fetchImage: (url) => ipcRenderer.invoke('web:fetch-image', url),
  undoClip: (path) => ipcRenderer.invoke('web:undo-clip', path),
  faviconTone: (url) => ipcRenderer.invoke('web:favicon-tone', url),
}
