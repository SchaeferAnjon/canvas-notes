/**
 * Chrome 插件自己的页面和后台（service worker）里补的 chrome.* 接口，主进程那半在 main/web/ext-api/（index.ts 写了每样在哪个文件）。
 * 按 Chrome 文档的样子补，不认具体是哪个插件。全部补的接口只有这一份预加载。
 *
 * 顺序：这份在 electron-chrome-extensions 的预加载之后跑（main/web/ext-api/index.ts 里在它之后注册）。那份最后 Object.freeze(chrome)，
 * 还给 downloads、topSites 放了只占位的版本；所以这里先做两件对所有插件都要紧的事，再放补的接口：
 * - chrome 换成一个没冻住、内容一样的对象：冻住的 chrome 加不了新名字空间，插件代码自己给 chrome 套代理（webextension-polyfill 这类）
 *   时也会撞上「'get' on proxy: property 'tabs' is a read-only and non-configurable data property」；
 * - browser 指向同一个 chrome：Chromium 在插件里自带一个原生的 browser，和 chrome 不是同一个，electron-chrome-extensions 只往 chrome 上补，
 *   用 browser.* 写的插件（沉浸式翻译、Octotree、Obsidian Web Clipper、Zotero、AdBlock……）就看不到 tabs、windows、contextMenus。Chrome 里两个是同一个。
 * 没有哪样非得在库之前放：库是照原生的 chrome.tabs 这些展开成新对象（只冻 chrome 这一层），之后往它的对象上加方法照样生效。
 *
 * 调用都走 'cn-ext-api'，主进程发来的事件走 'cn-ext-event'。后台刚起来时主进程还没给它挂上收发的地方，最上面一层代码马上发的请求会落空，
 * 所以后台里先「敲门」（ping），回了再发排着的请求，对这里补的每个接口都一样。
 */
import { contextBridge, ipcRenderer } from 'electron'
// 网页预加载要打成一个文件（沙箱里不能再引别的块）：只引用得到的那几个文件，不引整个包的入口
import { API_VERSION } from '@cn/plugin-api/api'
import { METHODS } from '@cn/plugin-api/methods'
import { PRIVACY_DEFAULTS } from '../shared/ext-privacy'

/** chrome.canvasNotes 的每个接口：名字、是不是事件（接口表 @cn/plugin-api/methods 一份，主进程同一张表查能力） */
const CN_METHODS: [string, boolean][] = Object.entries(METHODS).map(([k, r]) => [k, !!r.event])

const BRIDGE = '__cnExtApi'

const isExtensionContext = () => {
  try {
    return (process as unknown as { type?: string }).type === 'service-worker' || location.href.startsWith('chrome-extension://')
  } catch {
    return false
  }
}

/** 跑在插件的主世界里（会被转成字符串送过去：只能用参数和插件环境里的东西） */
function mainWorld(bridgeName: string, privacyPaths: string[], cnMethods: [string, boolean][], cnVersion: string) {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const g = globalThis as any
  const bridge = g[bridgeName] as { invoke(method: string, ...args: unknown[]): Promise<unknown>; onEvent(cb: (name: string, args: unknown[]) => void): void; granted(extId: string): { permissions?: string[] } | null }
  delete g[bridgeName]
  const frozen = g.chrome
  const extId: string | undefined = frozen?.runtime?.id
  if (!frozen || !extId || !bridge) return

  // ================= 先做的两件：没冻住的 chrome，browser 指向它
  const chrome: any = Object.create(Object.getPrototypeOf(frozen))
  for (const k of Reflect.ownKeys(frozen)) {
    try {
      chrome[k] = frozen[k]
    } catch {
      // 读不出来的（没权限的接口）：不要
    }
  }
  for (const name of ['chrome', 'browser']) Object.defineProperty(g, name, { value: chrome, configurable: true, writable: true, enumerable: true })

  // electron-chrome-extensions 的事件对象 hasListener / hasListeners 一调就抛「Method not implemented.」（PrintFriendly 这类会调）：
  // 在它们共用的原型上记下挂了哪些监听，照 Chrome 回答
  const libEvent = Object.getPrototypeOf(chrome.tabs?.onUpdated ?? chrome.windows?.onCreated ?? {})
  try {
    libEvent?.hasListener?.call({}, () => undefined)
  } catch (e) {
    if ((e as Error)?.message === 'Method not implemented.') {
      const add = libEvent.addListener
      const remove = libEvent.removeListener
      const mine = new WeakMap<object, Set<unknown>>()
      const of = (ev: object) => mine.get(ev) ?? (mine.set(ev, new Set()), mine.get(ev)!)
      libEvent.addListener = function (this: object, cb: unknown) {
        of(this).add(cb)
        return add.call(this, cb)
      }
      libEvent.removeListener = function (this: object, cb: unknown) {
        of(this).delete(cb)
        return remove.call(this, cb)
      }
      libEvent.hasListener = function (this: object, cb: unknown) {
        return of(this).has(cb)
      }
      libEvent.hasListeners = function (this: object) {
        return of(this).size > 0
      }
    }
  }

  const manifest = chrome.runtime.getManifest?.() ?? {}
  const perms: string[] = (manifest.permissions ?? []).filter((p: unknown) => typeof p === 'string')
  const optional: string[] = (manifest.optional_permissions ?? []).filter((p: unknown) => typeof p === 'string')
  /** 后来给了的可选权限（permissions.ts）：插件页面一起来同步问一次（只有 manifest 里写了可选权限的才问：同步问要等主进程，机器忙时页面起得慢），
   * 之后 permissions.onAdded / onRemoved 跟着改 */
  const granted = new Set<string>(optional.length ? (bridge.granted(extId)?.permissions ?? []) : [])
  const has = (p: string) => perms.includes(p) || granted.has(p)
  const isWorker = typeof g.ServiceWorkerGlobalScope === 'function' && g instanceof g.ServiceWorkerGlobalScope

  // ================= 调主进程
  // 后台里先敲门：每 0.2 秒敲一次，主进程回了再发
  const ready: Promise<void> = isWorker
    ? (async () => {
        for (let i = 0; i < 100; i++) {
          const r = await Promise.race([bridge.invoke('ping').catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 200))])
          if (r === 'pong') return
        }
      })()
    : Promise.resolve()
  const call = async <T = unknown,>(method: string, ...args: unknown[]): Promise<T> => {
    await ready
    try {
      return (await bridge.invoke(method, extId, ...args)) as T
    } catch (e) {
      throw new Error(String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }

  /** 回调和 Promise 两种写法都认（Chrome 的接口两种都行）；出错时回调写法放进 runtime.lastError */
  const wrap =
    (fn: (...a: any[]) => Promise<unknown>) =>
    (...args: unknown[]) => {
      const cb = typeof args[args.length - 1] === 'function' ? (args.pop() as (r?: unknown) => void) : null
      // Chrome 的回调写法里，没给的可选参数不传；去掉末尾的 undefined
      while (args.length && args[args.length - 1] === undefined) args.pop()
      const p = fn(...args)
      if (!cb) return p
      p.then(
        (r) => cb(r),
        (e: Error) => {
          try {
            Object.defineProperty(chrome.runtime, 'lastError', { value: { message: e.message }, configurable: true })
            cb()
          } finally {
            delete chrome.runtime.lastError
          }
        },
      )
      return undefined
    }
  /** 直接转给主进程的方法；fixed 是放在插件参数前面的固定参数。插件传的对象可能是类的实例（PageStateMatcher 这类），过桥前摊成普通对象 */
  const both = (method: string, ...fixed: unknown[]) => wrap((...args) => call(method, ...fixed, ...args.map((a) => (a && typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : a))))

  // ================= 主进程发来的事件（main/web/ext-api/events.ts）
  const listeners = new Map<string, Set<(...a: unknown[]) => void>>()
  bridge.onEvent((name, args) => {
    for (const f of [...(listeners.get(name) ?? [])]) {
      try {
        f(...args)
      } catch (e) {
        console.error(e)
      }
    }
  })
  /** 挂一个监听；这个事件第一次有人挂时告诉主进程（后台没在跑时为它叫醒后台） */
  const listen = (name: string, f: (...a: unknown[]) => void) => {
    let s = listeners.get(name)
    if (!s) {
      listeners.set(name, (s = new Set()))
      void call('events.subscribe', name).catch(() => undefined)
    }
    s.add(f)
  }
  /** chrome.xxx.onYyy；wrapListener 把插件的监听包一层（参数要改的时候） */
  const event = (name: string, wrapListener?: (f: (...a: unknown[]) => unknown) => (...a: unknown[]) => void) => {
    const wrapped = new Map<unknown, (...a: unknown[]) => void>()
    return {
      addListener(f: (...a: unknown[]) => unknown) {
        if (typeof f !== 'function' || wrapped.has(f)) return
        const w = wrapListener ? wrapListener(f) : (f as (...a: unknown[]) => void)
        wrapped.set(f, w)
        listen(name, w)
      },
      removeListener(f: unknown) {
        const w = wrapped.get(f)
        if (!w) return
        wrapped.delete(f)
        listeners.get(name)?.delete(w)
      },
      hasListener: (f: unknown) => wrapped.has(f),
      hasListeners: () => wrapped.size > 0,
    }
  }
  /** 只在这边发的事件（主进程不发，插件挂了也不报错） */
  const localEvent = () => {
    const ls = new Set<(...a: unknown[]) => void>()
    return {
      addListener: (f: (...a: unknown[]) => void) => void ls.add(f),
      removeListener: (f: (...a: unknown[]) => void) => void ls.delete(f),
      hasListener: (f: (...a: unknown[]) => void) => ls.has(f),
      hasListeners: () => ls.size > 0,
      emit: (...a: unknown[]) => ls.forEach((f) => f(...a)),
    }
  }
  /** 一个名字空间：methods 直接转给主进程，events 是主进程发来的 */
  const api = (ns: string, methods: string[], events: string[], extra: Record<string, unknown> = {}) => {
    const o: Record<string, unknown> = { ...extra }
    for (const m of methods) o[m] = both(`${ns}.${m}`)
    for (const e of events) o[e] = event(`${ns}.${e}`)
    chrome[ns] = o
  }

  // ================= runtime.onInstalled / onStartup（只在后台；main/web/ext-api/lifecycle.ts）
  if (isWorker && chrome.runtime) {
    type Hook = { cbs: ((d?: unknown) => void)[]; native: boolean; ours: boolean }
    const hooks: Record<string, Hook> = {}
    for (const name of ['onInstalled', 'onStartup']) {
      const ev = chrome.runtime[name] as { addListener(f: unknown): void; removeListener(f: unknown): void; hasListener(f: unknown): boolean } | undefined
      if (!ev) continue
      const st: Hook = { cbs: [], native: false, ours: false }
      hooks[name] = st
      const wrapped = new Map<unknown, (...a: unknown[]) => void>()
      const add = ev.addListener.bind(ev)
      const remove = ev.removeListener.bind(ev)
      const hasL = ev.hasListener.bind(ev)
      ev.addListener = (f: (d?: unknown) => void) => {
        const w = (...a: unknown[]) => {
          if (st.ours) return
          st.native = true
          f(...(a as [unknown]))
        }
        wrapped.set(f, w)
        st.cbs.push(f)
        add(w)
      }
      ev.removeListener = (f: unknown) => {
        st.cbs = st.cbs.filter((x) => x !== f)
        remove(wrapped.get(f) ?? f)
        wrapped.delete(f)
      }
      ev.hasListener = (f: unknown) => (wrapped.has(f) ? hasL(wrapped.get(f)) : hasL(f))
    }
    // 插件最上面一层代码跑完（监听都挂好了）再问：这次要发哪一个
    setTimeout(async () => {
      const r = await call<{ event: 'onInstalled' | 'onStartup'; details?: unknown } | null>('lifecycle')
      const st = r && hooks[r.event]
      if (!r || !st || st.native) return
      st.ours = true
      for (const f of st.cbs) {
        try {
          f(r.details)
        } catch (e) {
          console.error(e)
        }
      }
    }, 0)
  }

  // ================= chrome.canvasNotes（画布笔记自己的 17 组接口，main/web/ext-api/canvas-notes.ts）：只给清单里有 canvas_notes 的插件
  // 方法：chrome.canvasNotes.<组>.<方法>(…) 返回 Promise；事件：<组>.onXxx(cb) 返回取消监听的函数；events.on('note.saved', cb) 同样
  if (manifest.canvas_notes && typeof manifest.canvas_notes === 'object') {
    const cn: any = { version: cnVersion }
    const evs = new Map<string, any>()
    const sub = (name: string) => (cb: (p: unknown) => void) => {
      if (typeof cb !== 'function') throw new TypeError('要给一个函数')
      let e = evs.get(name)
      if (!e) evs.set(name, (e = event(`canvasNotes.${name}`)))
      e.addListener(cb)
      return () => e.removeListener(cb)
    }
    for (const [name, isEvent] of cnMethods) {
      const [group, ...rest] = name.split('.')
      const key = rest.join('.')
      const ns = (cn[group!] ??= {})
      if (group === 'events') continue
      if (isEvent) ns[key] = sub(name)
      else ns[key] = (...args: unknown[]) => call(`canvasNotes.${name}`, ...args.map((a) => (a && typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : a)))
    }
    cn.events = { on: (name: string, cb: (p: unknown) => void) => sub(`events.${name}`)(cb) }
    // ai.ask 的 onText：带一个请求号，主进程边出字边按它发回来
    cn.ai.ask = async (q: unknown, opts?: { onText?: (d: string) => void }) => {
      const req = opts?.onText ? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}` : undefined
      const off = req ? sub('ai.onText')((p: any) => p?.req === req && opts!.onText!(String(p.delta))) : () => undefined
      try {
        return await call('canvasNotes.ai.ask', JSON.parse(JSON.stringify(q ?? {})), req)
      } finally {
        off()
      }
    }
    chrome.canvasNotes = Object.freeze(cn)
  }

  // ================= userScripts（user-scripts.ts）
  if (has('userScripts') && !chrome.userScripts) {
    chrome.userScripts = {
      ExecutionWorld: { MAIN: 'MAIN', USER_SCRIPT: 'USER_SCRIPT' },
      register: both('userScripts.register'),
      update: both('userScripts.update'),
      unregister: wrap((filter?: unknown) => call('userScripts.unregister', filter ?? {})),
      getScripts: wrap((filter?: unknown) => call('userScripts.getScripts', filter ?? {})),
      execute: both('userScripts.execute'),
      configureWorld: both('userScripts.configureWorld'),
      getWorldConfigurations: both('userScripts.getWorldConfigurations'),
      resetWorldConfiguration: both('userScripts.resetWorldConfiguration'),
    }
  }

  // ================= debugger（debugger.ts）
  if (has('debugger') && !chrome.debugger) {
    chrome.debugger = {
      attach: both('debugger.attach'),
      detach: both('debugger.detach'),
      sendCommand: both('debugger.sendCommand'),
      getTargets: both('debugger.getTargets'),
      onEvent: event('debugger.onEvent'),
      onDetach: event('debugger.onDetach'),
    }
  }

  // ================= tabGroups 和 tabs.group / ungroup（tab-groups.ts）：网页栏没有标签组，只记着
  if (has('tabGroups') && !chrome.tabGroups) {
    chrome.tabGroups = {
      TAB_GROUP_ID_NONE: -1,
      Color: Object.fromEntries(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'].map((c) => [c.toUpperCase(), c])),
      get: both('tabGroups.get'),
      query: wrap((info?: unknown) => call('tabGroups.query', info ?? {})),
      update: both('tabGroups.update'),
      move: both('tabGroups.move'),
      onCreated: event('tabGroups.onCreated'),
      onUpdated: event('tabGroups.onUpdated'),
      onRemoved: event('tabGroups.onRemoved'),
      onMoved: localEvent(),
    }
    // chrome.tabs 是 electron-chrome-extensions 展开的对象（没冻住），直接加
    if (chrome.tabs && !chrome.tabs.group) {
      chrome.tabs.group = both('tabs.group')
      chrome.tabs.ungroup = both('tabs.ungroup')
    }
  }

  // ================= omnibox（omnibox.ts）：地址栏「关键词 + 空格」
  // Electron 给声明了 omnibox 的插件留着一个空的 chrome.omnibox（不会有事件）：换成我们的
  if (manifest.omnibox?.keyword) {
    chrome.omnibox = {
      setDefaultSuggestion: both('omnibox.setDefaultSuggestion'),
      onInputStarted: event('omnibox.onInputStarted'),
      // 第二个参数 suggest 是个回调：拿主进程给的号回过去
      onInputChanged: event('omnibox.onInputChanged', (f) => (text, id) => void f(text, (list: unknown) => void call('omnibox.suggest', id, list))),
      onInputEntered: event('omnibox.onInputEntered'),
      onInputCancelled: event('omnibox.onInputCancelled'),
      onDeleteSuggestion: localEvent(),
    }
  }

  // ================= tabCapture（tab-capture.ts）
  if (has('tabCapture') && !chrome.tabCapture) {
    const fail = (cb: (s: MediaStream | null) => void, message: string) => {
      Object.defineProperty(chrome.runtime, 'lastError', { value: { message }, configurable: true })
      cb(null)
      delete chrome.runtime.lastError
    }
    chrome.tabCapture = {
      getMediaStreamId: wrap((options?: unknown) => call('tabCapture.getMediaStreamId', options ?? {})),
      getCapturedTabs: both('tabCapture.getCapturedTabs'),
      onStatusChanged: localEvent(),
      // 只在插件自己的页面里（小窗、设置页）：拿当前标签的流；Chrome 的 capture 也是这样，后台里没有
      ...(isWorker
        ? {}
        : {
            capture: (options: { audio?: boolean; video?: boolean }, cb: (s: MediaStream | null) => void) => {
              void call<string>('tabCapture.captureId').then(
                async (id) => {
                  const src = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: id } }
                  try {
                    cb(await navigator.mediaDevices.getUserMedia({ audio: options?.audio ? src : false, video: options?.video ? src : false } as MediaStreamConstraints))
                  } catch (e) {
                    fail(cb, (e as Error).message)
                  }
                },
                (e: Error) => fail(cb, e.message),
              )
            },
          }),
    }
  }

  // ================= sidePanel（side-panel.ts）
  /** 插件的弹窗、侧边栏页面（不是网页标签；收消息时用，见下面 fixSender） */
  const panelPages = new Set<string>()
  const notePanelPage = (p: unknown) => {
    if (typeof p !== 'string' || !p) return
    try {
      panelPages.add(new URL(p.replace(/^\/+/, ''), `chrome-extension://${extId}/`).pathname)
    } catch {
      // 不是路径：不记
    }
  }
  for (const a of [manifest.action, manifest.browser_action, manifest.page_action]) notePanelPage(a?.default_popup)
  notePanelPage(manifest.side_panel?.default_path)

  if (has('sidePanel') || manifest.side_panel) {
    const setOptions = both('sidePanel.setOptions')
    chrome.sidePanel = {
      setOptions: (o: { path?: unknown } | undefined, ...rest: unknown[]) => (notePanelPage(o?.path), setOptions(o, ...rest)),
      getOptions: both('sidePanel.getOptions'),
      setPanelBehavior: both('sidePanel.setPanelBehavior'),
      getPanelBehavior: both('sidePanel.getPanelBehavior'),
      open: both('sidePanel.open'),
      close: both('sidePanel.close'),
      getLayout: () => Promise.resolve({ side: 'right' }),
      onOpened: event('sidePanel.onOpened'),
      onClosed: event('sidePanel.onClosed'),
    }
  }

  // ================= declarativeNetRequest（declarative-net-request.ts）：Electron 有这个名字空间、规则也存得进去，但一条都不生效；换成主进程那份
  if (has('declarativeNetRequest') || has('declarativeNetRequestWithHostAccess')) {
    // 常量（MAX_NUMBER_OF_…、RuleActionType 这些）照用 Electron 那份，方法换成主进程的
    const native = (chrome.declarativeNetRequest ?? {}) as Record<string, unknown>
    const dnr: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(native)) if (typeof v !== 'function' && !(v && typeof v === 'object' && 'addListener' in v)) dnr[k] = v
    for (const m of [
      'updateDynamicRules',
      'getDynamicRules',
      'updateSessionRules',
      'getSessionRules',
      'updateEnabledRulesets',
      'getEnabledRulesets',
      'updateStaticRules',
      'getDisabledRuleIds',
      'getAvailableStaticRuleCount',
      'getMatchedRules',
      'isRegexSupported',
      'setExtensionActionOptions',
      'testMatchOutcome',
    ])
      dnr[m] = both(`declarativeNetRequest.${m}`)
    dnr.onRuleMatchedDebug = event('declarativeNetRequest.onRuleMatchedDebug')
    chrome.declarativeNetRequest = dnr
  }

  // ================= runtime.getContexts：Electron 那份再加上开着的侧边栏（Electron 自己不认我们的侧边栏）
  const rt = chrome.runtime as Record<string, unknown>
  const nativeGetContexts = rt.getContexts as ((filter: unknown) => Promise<unknown[]>) | undefined
  if (typeof nativeGetContexts === 'function') {
    try {
      const getContexts = wrap((filter: unknown = {}) => Promise.all([nativeGetContexts.call(rt, filter), call<unknown[]>('sidePanel.contexts', filter)]).then(([a, c]) => [...a, ...c]))
      Object.defineProperty(rt, 'getContexts', { value: getContexts, enumerable: true, configurable: true, writable: true })
    } catch (e) {
      console.error('runtime.getContexts 没补上：', e)
    }
  }

  // ================= 插件弹窗、侧边栏发的消息：Electron 把每个网页都当标签（sender.tab 总有值，见它的 ElectronMessagingDelegate::MaybeGetTabInfo），
  // Chrome 里弹窗、侧边栏发的消息没有 tab。插件后台和插件页面收消息时把这种 sender.tab 去掉，免得把弹窗当成一个网页标签
  // （网页里的内容脚本收到的还带着，那边改不到）。只认弹窗、侧边栏那几页（manifest 里写的、setOptions / setPopup 换的）：
  // 插件的设置页这类开成网页标签的，Chrome 里 sender.tab 是有的，照样给（Global Speed 的设置页靠它）
  if (chrome.action?.setPopup) {
    const setPopup = chrome.action.setPopup
    chrome.action.setPopup = (o: { popup?: unknown } | undefined, ...rest: unknown[]) => (notePanelPage(o?.popup), setPopup(o, ...rest))
  }
  const fixSender = (sender: unknown) => {
    const s = sender as { tab?: { url?: unknown } } | null
    if (!s || typeof s !== 'object' || !s.tab || typeof s.tab.url !== 'string' || !s.tab.url.startsWith(`chrome-extension://${extId}/`)) return sender
    let path = ''
    try {
      path = new URL(s.tab.url).pathname
    } catch {
      return sender
    }
    if (!panelPages.has(path)) return sender
    const { tab: _tab, ...rest } = s
    return rest
  }
  type Ev = { addListener(f: unknown): void; removeListener(f: unknown): void; hasListener(f: unknown): boolean }
  const wrapEvent = (ev: Ev | undefined, wrapIt: (f: (...a: unknown[]) => unknown) => (...a: unknown[]) => unknown) => {
    if (!ev) return
    const wrapped = new Map<unknown, unknown>()
    const add = ev.addListener.bind(ev)
    const remove = ev.removeListener.bind(ev)
    const hasL = ev.hasListener.bind(ev)
    try {
      ev.addListener = (f: unknown) => {
        if (typeof f !== 'function' || wrapped.has(f)) return add(f)
        const w = wrapIt(f as (...a: unknown[]) => unknown)
        wrapped.set(f, w)
        add(w)
      }
      ev.removeListener = (f: unknown) => (remove(wrapped.get(f) ?? f), void wrapped.delete(f))
      ev.hasListener = (f: unknown) => hasL(wrapped.get(f) ?? f)
    } catch (e) {
      console.error('收消息的 sender 没修上：', e)
    }
  }
  const rtEvents = chrome.runtime as { onMessage?: Ev; onConnect?: Ev }
  wrapEvent(rtEvents.onMessage, (f) => (msg, sender, respond) => f(msg, fixSender(sender), respond))
  wrapEvent(rtEvents.onConnect, (f) => (port) => {
    const p = port as { sender?: unknown }
    try {
      if (p?.sender) Object.defineProperty(p, 'sender', { value: fixSender(p.sender), configurable: true })
    } catch {
      // port.sender 改不了：照原样给
    }
    return f(port)
  })

  // ================= contextMenus.update（context-menus.ts）：electron-chrome-extensions 只写了一句「还没做」
  if (chrome.contextMenus) chrome.contextMenus.update = both('contextMenus.update')

  // ================= webRequest（web-request.ts）：electron-chrome-extensions 不管有没有权限都造一个 chrome.webRequest，里面只有它自己的 onHeadersReceived（从来不发）。
  // 没权限时 Chrome 里根本没有，插件靠「chrome.webRequest && …」判断，这里照 Chrome 去掉；有权限时事件换成主进程转来的
  // （Electron 自己的那份在我们的分区里收不到）。
  const nativeWebRequest = chrome.webRequest
  delete chrome.webRequest
  if (perms.includes('webRequest') || optional.includes('webRequest')) {
    const wr: Record<string, unknown> = {}
    for (const [k, v] of Object.entries((nativeWebRequest ?? {}) as Record<string, unknown>)) if (typeof v !== 'function' && !(v && typeof v === 'object' && 'addListener' in v)) wr[k] = v
    const ctx = crypto.randomUUID()
    const byId = new Map<string, (d: unknown) => void>()
    let hooked = false
    let n = 0
    for (const name of ['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred', 'onAuthRequired', 'onActionIgnored']) {
      const ids = new Map<unknown, string>()
      wr[name] = {
        addListener(cb: (d: unknown) => void, filter?: unknown, extra?: unknown) {
          if (typeof cb !== 'function' || ids.has(cb)) return
          const lid = `${ctx}:${++n}`
          ids.set(cb, lid)
          byId.set(lid, cb)
          if (!hooked) {
            hooked = true
            listen('cn.webRequest', (listenerId, details) => byId.get(listenerId as string)?.(details))
          }
          // onAuthRequired、onActionIgnored 不发（只记下，hasListener 照样对）
          if (name !== 'onAuthRequired' && name !== 'onActionIgnored') void call('webRequest.addListener', lid, name, filter, extra).catch((e: Error) => console.error(`webRequest.${name}: ${e.message}`))
        },
        removeListener(cb: unknown) {
          const lid = ids.get(cb)
          if (!lid) return
          ids.delete(cb)
          byId.delete(lid)
          void call('webRequest.removeListener', lid).catch(() => undefined)
        },
        hasListener: (cb: unknown) => ids.has(cb),
        hasListeners: () => ids.size > 0,
      }
    }
    wr.handlerBehaviorChanged = both('webRequest.handlerBehaviorChanged')
    // 可选权限：给了才有（Chrome 一样，给了以后已经开着的页面、后台里也马上有）。钉成不可重新定义的取值器（同最后那段的道理）
    Object.defineProperty(chrome, 'webRequest', { get: () => (has('webRequest') ? wr : undefined), set: () => undefined, enumerable: true, configurable: false })
  }

  // ================= 可选权限（permissions.ts）：request / remove 存下来、发 onAdded / onRemoved；这里的 granted 先跟着改（按权限放的接口马上有）
  listen('permissions.onAdded', (p) => ((p as { permissions?: string[] })?.permissions ?? []).forEach((x) => granted.add(x)))
  listen('permissions.onRemoved', (p) => ((p as { permissions?: string[] })?.permissions ?? []).forEach((x) => granted.delete(x)))
  if (chrome.permissions) {
    chrome.permissions = {
      ...chrome.permissions,
      request: wrap(async (req: any = {}) => {
        const ok = await call<boolean>('permissions.request', req)
        if (ok) for (const x of req?.permissions ?? []) granted.add(x)
        return ok
      }),
      remove: wrap(async (req: any = {}) => {
        const ok = await call<boolean>('permissions.remove', req)
        if (ok) for (const x of req?.permissions ?? []) granted.delete(x)
        return ok
      }),
      onAdded: event('permissions.onAdded'),
      onRemoved: event('permissions.onRemoved'),
    }
  }
  // 后台里没法一起来就同步问：等 ping 回了再问一次，给过的可选权限当成刚给的发一次 onAdded（插件在 onAdded 里重新挂监听，PrintFriendly 就是），
  // 不然后台每次重启都要等用户再给一次
  if (isWorker && optional.length)
    void call<{ permissions?: string[]; origins?: string[] }>('permissions.granted').then((g) => {
      const add = { permissions: (g?.permissions ?? []).filter((x) => !granted.has(x)), origins: g?.origins ?? [] }
      if (!add.permissions.length) return
      for (const f of [...(listeners.get('permissions.onAdded') ?? [])]) f(add)
    })

  // ================= 插件按钮（action.ts）：enable / disable / isEnabled、setIcon 的 imageData、角标字色；角标底色 [r,g,b,a] 换成界面认得的写法
  /** 插件自己画的图（ImageData，或 { "16": ImageData } 这类）→ PNG data URL；后台里也有 OffscreenCanvas */
  const toPng = async (img: any): Promise<string> => {
    const data = img instanceof ImageData ? img : new ImageData(new Uint8ClampedArray(Object.values(img.data ?? {}) as number[]), img.width, img.height)
    const c = new OffscreenCanvas(data.width, data.height)
    c.getContext('2d')!.putImageData(data, 0, 0)
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return 'data:image/png;base64,' + btoa(bin)
  }
  const pngs = async (v: any): Promise<string | Record<string, string>> => {
    if (v instanceof ImageData || (v && typeof v === 'object' && 'width' in v && 'data' in v)) return toPng(v)
    const out: Record<string, string> = {}
    for (const [k, x] of Object.entries(v ?? {})) out[k] = await toPng(x)
    return out
  }
  const colorOf = (c: unknown) => (Array.isArray(c) ? `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${Math.round(((c[3] ?? 255) / 255) * 1000) / 1000})` : c)
  for (const name of ['action', 'browserAction']) {
    const a = chrome[name]
    if (!a) continue
    const libSetIcon = a.setIcon
    const libSetBg = a.setBadgeBackgroundColor
    a.enable = both('action.enable')
    a.disable = both('action.disable')
    a.isEnabled = both('action.isEnabled')
    // path 可以是插件里的相对路径，也可以是 chrome.runtime.getURL 给的整个网址（Chrome 都认；油猴这样写）：库只认相对路径，整个网址取不到图，按钮上是一张裂图
    const own = (p: unknown) => (typeof p === 'string' && p.startsWith(location.origin + '/') ? p.slice(location.origin.length) : p)
    const paths = (p: unknown) => (p && typeof p === 'object' ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, own(v)])) : own(p))
    a.setIcon = wrap(async (d: any = {}) => (d?.imageData ? call('action.setIcon', { tabId: d.tabId, imageData: await pngs(d.imageData) }) : libSetIcon(d?.path ? { ...d, path: paths(d.path) } : d)))
    a.setBadgeBackgroundColor = wrap(async (d: any = {}) => libSetBg({ ...d, color: colorOf(d.color) }))
    a.setBadgeTextColor = wrap(async (d: any = {}) => call('action.setBadgeTextColor', { ...d, color: colorOf(d.color) }))
    a.getBadgeTextColor = both('action.getBadgeTextColor')
  }
  // ================= 插件快捷键（commands.ts）：getAll 回生效的键，onCommand 是主进程在右栏网页里认出来发的
  if (manifest.commands) chrome.commands = { getAll: both('commands.getAll'), onCommand: event('commands.onCommand') }

  // ================= 浏览器数据：downloads、history、bookmarks、sessions、topSites（downloads.ts 这几个文件，接右栏的下载、书签和历史）
  if (has('downloads')) {
    api(
      'downloads',
      ['download', 'search', 'pause', 'resume', 'cancel', 'erase', 'removeFile', 'open', 'show', 'showDefaultFolder', 'getFileIcon', 'acceptDanger', 'setUiOptions', 'setShelfEnabled'],
      ['onCreated', 'onChanged', 'onErased', 'onDeterminingFilename'],
      {
        State: { IN_PROGRESS: 'in_progress', INTERRUPTED: 'interrupted', COMPLETE: 'complete' },
        DangerType: { SAFE: 'safe', FILE: 'file', URL: 'url', CONTENT: 'content', UNCOMMON: 'uncommon', HOST: 'host', UNWANTED: 'unwanted', ACCEPTED: 'accepted' },
        FilenameConflictAction: { UNIQUIFY: 'uniquify', OVERWRITE: 'overwrite', PROMPT: 'prompt' },
        HttpMethod: { GET: 'GET', POST: 'POST' },
      },
    )
    // 起名字：监听拿到 (item, suggest)；没在返回前 suggest、也没 return true 的，照 Chrome 当它不改名
    chrome.downloads.onDeterminingFilename = event('downloads.onDeterminingFilename', (f) => (item: unknown, sid: unknown) => {
      let done = false
      const suggest = (s?: { filename?: string; conflictAction?: string }) => {
        if (done) return
        done = true
        void call('downloads.suggest', sid, s ? { filename: s.filename, conflictAction: s.conflictAction } : null).catch((e: Error) => console.error(e))
      }
      if (f(item, suggest) !== true) suggest()
    })
  }
  if (has('history'))
    api('history', ['search', 'getVisits', 'addUrl', 'deleteUrl', 'deleteRange', 'deleteAll'], ['onVisited', 'onVisitRemoved'], {
      TransitionType: { LINK: 'link', TYPED: 'typed', AUTO_BOOKMARK: 'auto_bookmark', AUTO_SUBFRAME: 'auto_subframe', MANUAL_SUBFRAME: 'manual_subframe', GENERATED: 'generated', AUTO_TOPLEVEL: 'auto_toplevel', FORM_SUBMIT: 'form_submit', RELOAD: 'reload', KEYWORD: 'keyword', KEYWORD_GENERATED: 'keyword_generated' },
    })
  if (has('bookmarks'))
    api(
      'bookmarks',
      ['getTree', 'getSubTree', 'getChildren', 'get', 'getRecent', 'search', 'create', 'update', 'move', 'remove', 'removeTree'],
      ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered', 'onImportBegan', 'onImportEnded'],
      { MAX_WRITE_OPERATIONS_PER_HOUR: 1000000, MAX_SUSTAINED_WRITE_OPERATIONS_PER_MINUTE: 1000000, FolderType: { BOOKMARKS_BAR: 'bookmarks-bar', OTHER: 'other', MOBILE: 'mobile', MANAGED: 'managed' } },
    )
  if (has('sessions')) api('sessions', ['getRecentlyClosed', 'getDevices', 'restore'], ['onChanged'], { MAX_SESSION_RESULTS: 25 })
  if (has('topSites')) api('topSites', ['get'], [])

  // ================= 和电脑上的程序通话（native-messaging.ts）：electron-chrome-extensions 那份不分包、按字符算长度、找不到程序时一直不回，也不报 lastError；换成主进程那份
  if (has('nativeMessaging') && chrome.runtime) {
    type Port = { name: string; onMessage: ReturnType<typeof localEvent>; onDisconnect: ReturnType<typeof localEvent>; postMessage(m: unknown): void; disconnect(): void }
    const ports = new Map<string, { port: Port; gone(err: string | null): void }>()
    let subscribed: Promise<unknown> | null = null
    // 程序发来的、断开都走一个事件；连接号是这边起的，只有开它的这一处认得
    const subscribe = () =>
      (subscribed ??= (() => {
        listeners.set(
          'runtime.nativePort',
          new Set([
            ((portId: string, kind: string, payload: unknown) => {
              const p = ports.get(portId)
              if (!p) return
              if (kind === 'message') p.port.onMessage.emit(payload, p.port)
              else p.gone(payload as string | null)
            }) as (...a: unknown[]) => void,
          ]),
        )
        return call('events.subscribe', 'runtime.nativePort')
      })())
    chrome.runtime.connectNative = (name: string) => {
      const portId = g.crypto.randomUUID()
      let open = true
      const port: Port = {
        name,
        onMessage: localEvent(),
        onDisconnect: localEvent(),
        postMessage(m: unknown) {
          if (!open) throw new Error('Attempting to use a disconnected port object')
          // 排在连上之后发（程序还没起来时主进程那边也会先存着）
          chain = chain.then(() => call('runtime.postNativeMessage', portId, m)).catch(() => undefined)
        },
        disconnect() {
          if (!open) return
          open = false
          ports.delete(portId)
          chain = chain.then(() => call('runtime.disconnectNative', portId)).catch(() => undefined)
        },
      }
      const gone = (err: string | null) => {
        if (!open) return
        open = false
        ports.delete(portId)
        try {
          if (err) Object.defineProperty(chrome.runtime, 'lastError', { value: { message: err }, configurable: true })
          port.onDisconnect.emit(port)
        } finally {
          delete chrome.runtime.lastError
        }
      }
      ports.set(portId, { port, gone })
      let chain: Promise<unknown> = subscribe()
        .then(() => call('runtime.connectNative', portId, name))
        .catch((e: Error) => gone(e.message))
      return port
    }
    chrome.runtime.sendNativeMessage = wrap((name: unknown, message: unknown) => call('runtime.sendNativeMessage', name, message))
  }

  // ================= Google 登录（identity.ts）
  if (has('identity')) {
    api('identity', ['launchWebAuthFlow', 'getAuthToken', 'removeCachedAuthToken', 'clearAllCachedAuthTokens', 'getProfileUserInfo', 'getAccounts'], [], {
      getRedirectURL: (path?: string) => `https://${extId}.chromiumapp.org/${String(path ?? '').replace(/^\/+/, '')}`,
      onSignInChanged: localEvent(),
      AccountStatus: { SYNC: 'SYNC', ANY: 'ANY' },
    })
  }

  // ================= extension.isAllowedFileSchemeAccess / isAllowedIncognitoAccess：electron-chrome-extensions 只是占位，换成真的（插件面板的「允许访问文件网址」）
  if (chrome.extension) {
    chrome.extension.isAllowedFileSchemeAccess = both('extension.isAllowedFileSchemeAccess')
    chrome.extension.isAllowedIncognitoAccess = both('extension.isAllowedIncognitoAccess')
  }

  // ================= webNavigation：electron-chrome-extensions 对每个网页的导航都发，连别的插件的页面（chrome-extension://…）也发；
  // Chrome 只对 http、https、file、ftp、data、blob、filesystem、about 这些网址发（FrameNavigationState::IsValidUrl）。
  // AdBlock 收到别的插件欢迎页的 onCompleted 后往里放检测脚本，报「Cannot access a chrome-extension:// URL of different extension」
  if (chrome.webNavigation) {
    const valid = (d: unknown) => {
      const u = (d as { url?: unknown } | undefined)?.url
      return typeof u !== 'string' || /^(https?|file|ftp|data|blob|filesystem|about):/i.test(u)
    }
    for (const name of Object.keys(chrome.webNavigation)) {
      const ev = chrome.webNavigation[name]
      if (!/^on[A-Z]/.test(name) || !ev || typeof ev.addListener !== 'function') continue
      const add = ev.addListener.bind(ev)
      const remove = ev.removeListener.bind(ev)
      const has_ = ev.hasListener?.bind(ev)
      const wrapped = new Map<unknown, (...a: unknown[]) => void>()
      ev.addListener = (f: (...a: unknown[]) => void, ...rest: unknown[]) => {
        const w = (d: unknown, ...more: unknown[]) => (valid(d) ? f(d, ...more) : undefined)
        wrapped.set(f, w)
        return add(w, ...rest)
      }
      ev.removeListener = (f: unknown) => {
        remove(wrapped.get(f) ?? f)
        wrapped.delete(f)
      }
      if (has_) ev.hasListener = (f: unknown) => has_(wrapped.get(f) ?? f)
    }
  }

  // ================= 后台和系统：alarms、idle、privacy、declarativeContent
  if (has('alarms')) api('alarms', ['create', 'get', 'getAll', 'clear', 'clearAll'], ['onAlarm'])

  if (has('idle')) {
    api('idle', ['queryState', 'setDetectionInterval'], ['onStateChanged'], { IdleState: { ACTIVE: 'active', IDLE: 'idle', LOCKED: 'locked' } })
    // 挂了 onStateChanged 才让主进程开始看空闲
    const ev = chrome.idle.onStateChanged
    const add = ev.addListener
    ev.addListener = (f: (...a: unknown[]) => void) => {
      void call('idle.watch').catch(() => undefined)
      add(f)
    }
  }

  if (has('privacy')) {
    const privacy: Record<string, Record<string, unknown>> = {}
    for (const path of privacyPaths) {
      const [group, name] = path.split('.') as [string, string]
      ;(privacy[group] ??= {})[name] = { get: both('privacy.get', path), set: both('privacy.set', path), clear: both('privacy.clear', path), onChange: event(`privacy.${path}.onChange`) }
    }
    chrome.privacy = {
      ...privacy,
      IPHandlingPolicy: { DEFAULT: 'default', DEFAULT_PUBLIC_AND_PRIVATE_INTERFACES: 'default_public_and_private_interfaces', DEFAULT_PUBLIC_INTERFACE_ONLY: 'default_public_interface_only', DISABLE_NON_PROXIED_UDP: 'disable_non_proxied_udp' },
    }
  }

  if (has('declarativeContent')) {
    const kind = (instanceType: string) =>
      class {
        constructor(o: Record<string, unknown> = {}) {
          Object.assign(this, o, { instanceType })
        }
      }
    chrome.declarativeContent = {
      PageStateMatcher: kind('declarativeContent.PageStateMatcher'),
      ShowAction: kind('declarativeContent.ShowAction'),
      ShowPageAction: kind('declarativeContent.ShowPageAction'),
      SetIcon: kind('declarativeContent.SetIcon'),
      RequestContentScript: kind('declarativeContent.RequestContentScript'),
      onPageChanged: {
        addRules: both('declarativeContent.addRules'),
        removeRules: both('declarativeContent.removeRules'),
        getRules: both('declarativeContent.getRules'),
      },
    }
    // 页面规则里的 SetIcon：插件画的图先换成 PNG，主进程才认得
    if (chrome.declarativeContent?.onPageChanged) {
      const addRules = chrome.declarativeContent.onPageChanged.addRules
      chrome.declarativeContent.onPageChanged.addRules = (rules: any[], ...rest: unknown[]) => {
        const cb = typeof rest[rest.length - 1] === 'function' ? rest.pop() : undefined
        const p = Promise.all(
          (Array.isArray(rules) ? rules : []).map(async (r) => ({
            ...r,
            actions: await Promise.all((r?.actions ?? []).map(async (x: any) => (x?.instanceType === 'declarativeContent.SetIcon' && x.imageData ? { ...x, imageData: await pngs(x.imageData) } : x))),
          })),
        ).then((ready) => addRules(ready, ...rest, ...(cb ? [cb] : [])))
        return cb ? undefined : p
      }
    }
    // 规则里的 RequestContentScript 对上了一个网页：主进程叫后台用 chrome.scripting 放进去
    listen('declarativeContent.inject', (raw) => {
      const d = raw as { tabId: number; js: string[]; css: string[]; allFrames: boolean }
      if (!chrome.scripting) return
      const target = { tabId: d.tabId, allFrames: d.allFrames }
      if (d.css.length) void chrome.scripting.insertCSS({ target, files: d.css }).catch((e: Error) => console.error(e))
      if (d.js.length) void chrome.scripting.executeScript({ target, files: d.js }).catch((e: Error) => console.error(e))
    })
  }

  // ================= favicon：chrome-extension://<id>/_favicon/?pageUrl=… 换成软件的图标服务（和书签管家新标签页同一套）
  if (has('favicon')) {
    const own = `chrome-extension://${extId}/_favicon`
    const swap = (u: unknown): unknown => {
      if (typeof u !== 'string') return u
      let abs: URL
      try {
        abs = new URL(u, g.location?.href ?? `chrome-extension://${extId}/`)
      } catch {
        return u
      }
      return abs.href.startsWith(own) ? `cn-ext://bookmarkkeeper/_favicon/${abs.search}` : u
    }
    const realFetch = g.fetch
    if (typeof realFetch === 'function')
      g.fetch = function (input: unknown, init?: unknown) {
        return realFetch.call(this, typeof input === 'string' || input instanceof URL ? swap(String(input)) : input, init)
      }
    const Img = g.HTMLImageElement
    if (Img) {
      const d = Object.getOwnPropertyDescriptor(Img.prototype, 'src')!
      Object.defineProperty(Img.prototype, 'src', {
        ...d,
        set(v: unknown) {
          d.set!.call(this, swap(v))
        },
      })
      const setAttr = g.Element.prototype.setAttribute
      g.Element.prototype.setAttribute = function (name: string, value: unknown) {
        return setAttr.call(this, name, this instanceof Img && String(name).toLowerCase() === 'src' ? swap(value) : value)
      }
      // 写在 HTML 里、innerHTML 塞进来的 <img>
      const fix = (root: ParentNode) =>
        root.querySelectorAll?.('img[src*="/_favicon"]').forEach((img: Element) => {
          const v = img.getAttribute('src')
          const s = swap(v)
          if (s !== v) setAttr.call(img, 'src', s as string)
        })
      new g.MutationObserver((ms: MutationRecord[]) => {
        for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) (n as Element).matches?.('img') ? fix(n.parentNode ?? (n as Element)) : fix(n as Element)
      }).observe(g.document, { childList: true, subtree: true })
      g.document.addEventListener('DOMContentLoaded', () => fix(g.document))
    }
  }

  // ================= 最后：chrome 上的名字空间钉住，Chromium 不能再换掉
  // Chromium 在插件的权限、绑定更新时，会往「现在的 globalThis.chrome」上重新挂它原生的名字空间（直接 defineProperty，不走赋值）。
  // electron-chrome-extensions 把 chrome 冻住正是挡这个；我们换成了没冻住的对象，偶尔就被换回原生的 tabs（没有 tabs.create），
  // 沉浸式翻译装好时开新手教程报「tabs.create is not a function」（chrome-ext-path.spec.ts 本机那条约 30 次挂 1 次，日志里 chrome.tabs 换成了只有 26 个键的原生那份）。
  // 钉成不可重新定义的取值器：Chromium 的 defineProperty 改不动；插件自己 chrome.x = y 照样能改；
  // 套代理的写法（webextension-polyfill）也不受影响（不可配置的取值器，代理可以回别的值）。
  for (const k of Reflect.ownKeys(chrome)) {
    const d = Object.getOwnPropertyDescriptor(chrome, k)
    if (!d?.configurable || !('value' in d)) continue
    let v = d.value
    try {
      Object.defineProperty(chrome, k, {
        get: () => v,
        set: (x: unknown) => {
          v = x
        },
        enumerable: d.enumerable,
        configurable: false,
      })
    } catch (e) {
      console.error(`chrome.${String(k)} 没钉住：`, e)
    }
  }
}

if (isExtensionContext()) {
  const bridge = {
    invoke: (method: string, ...args: unknown[]) => ipcRenderer.invoke('cn-ext-api', method, ...args),
    onEvent: (cb: (name: string, args: unknown[]) => void) => void ipcRenderer.on('cn-ext-event', (_e, name: string, args: unknown[]) => cb(name, args)),
    // 同步问只在插件页面里问：后台（service worker）起来那一刻主进程还没给它挂上收的地方，同步问会把后台卡住（连带插件加载卡住），后台里等 ping 回了再异步问
    granted: (extId: string) => ((process as unknown as { type?: string }).type === 'service-worker' ? null : (ipcRenderer.sendSync('cn-ext-granted', extId) as { permissions?: string[] } | null)),
  }
  try {
    if (process.contextIsolated) {
      contextBridge.exposeInMainWorld(BRIDGE, bridge)
      contextBridge.executeInMainWorld({ func: mainWorld, args: [BRIDGE, Object.keys(PRIVACY_DEFAULTS), CN_METHODS, API_VERSION] })
    } else {
      // 没开隔离的插件页面（隐藏页面 offscreen 就是；electron-chrome-extensions 也照这样）：预加载和插件在同一个世界里，直接跑
      ;(globalThis as Record<string, unknown>)[BRIDGE] = bridge
      mainWorld(BRIDGE, Object.keys(PRIVACY_DEFAULTS), CN_METHODS, API_VERSION)
    }
  } catch (e) {
    console.error('[canvas-notes] 插件接口没补上', e)
  }
}
