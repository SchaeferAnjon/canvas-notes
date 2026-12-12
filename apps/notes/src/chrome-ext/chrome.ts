/**
 * 扩展程序里用到的那几样 Chrome 接口（只写用到的，不装 @types/chrome；也不放进全局，软件别处的代码碰不到 chrome）。
 */
export interface Tab {
  id?: number
  windowId: number
  url?: string
  title?: string
  status?: string
  active: boolean
}

type Listener<A extends unknown[]> = { addListener(f: (...a: A) => unknown): void }

export interface ChromeApi {
  runtime: {
    getManifest(): { version: string }
    sendMessage<T = unknown>(msg: unknown): Promise<T>
    onMessage: Listener<[msg: unknown, sender: { tab?: Tab; id?: string; url?: string }, reply: (r: unknown) => void]>
    onStartup: Listener<[]>
    onInstalled: Listener<[]>
    getURL(p: string): string
  }
  storage: {
    local: {
      get(keys: string | string[] | null): Promise<Record<string, unknown>>
      set(items: Record<string, unknown>): Promise<void>
      remove(keys: string | string[]): Promise<void>
    }
    onChanged: Listener<[changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, area: string]>
  }
  tabs: {
    query(q: { active?: boolean; currentWindow?: boolean; url?: string }): Promise<Tab[]>
    get(id: number): Promise<Tab>
    sendMessage<T = unknown>(tabId: number, msg: unknown): Promise<T>
    captureVisibleTab(windowId: number, opts: { format: 'png' | 'jpeg'; quality?: number }): Promise<string>
    create(p: { url: string; active?: boolean }): Promise<Tab>
    onUpdated: Listener<[tabId: number, info: { status?: string; url?: string }, tab: Tab]>
    onActivated: Listener<[info: { tabId: number; windowId: number }]>
  }
  scripting: {
    executeScript<T = unknown>(p: { target: { tabId: number }; files?: string[]; func?: (...a: never[]) => T; args?: unknown[]; world?: 'MAIN' | 'ISOLATED' }): Promise<{ result?: T }[]>
  }
  action: {
    setBadgeText(p: { text: string; tabId?: number }): Promise<void>
    setBadgeBackgroundColor(p: { color: string; tabId?: number }): Promise<void>
    setBadgeTextColor?(p: { color: string; tabId?: number }): Promise<void>
    setTitle(p: { title: string; tabId?: number }): Promise<void>
  }
  alarms: {
    create(name: string, p: { periodInMinutes: number; delayInMinutes?: number }): Promise<void> | void
    onAlarm: Listener<[alarm: { name: string }]>
  }
}

export const chrome = (globalThis as unknown as { chrome: ChromeApi }).chrome
