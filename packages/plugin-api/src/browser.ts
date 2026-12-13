/**
 * 内置浏览器的书签、历史、网站图标、新标签页（task-ubzwo B 线「书签和网站图标这一组」），和地址栏星标那一处出现位置。
 * 书签和内置浏览器的书签栏、「⋯ › 书签和历史」、别人装的 Chrome 插件的 chrome.bookmarks 是同一份；书签管家在上面多了标签和备注。
 * 受信任的插件在主进程用 ctx.browser，在软件窗口里用 ctx.browser（网站图标、书签变了）。
 * 新标签页是 BookmarkKeeper（开源的书签插件）原样的那一页，它的设置（storage.local）和「稍后再看」经 newTab 读写。
 * 这一份里的纯函数（标签、备注怎么整理）软件自己的书签库也用。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './app'
import type {} from './main'
import type { ComponentType } from 'react'

export interface Bookmark {
  id: string
  title: string
  url: string
  /** 文件夹路径，用「 / 」分隔：「书签栏」「书签栏 / 工作」「其他书签」 */
  folder: string
  addedMs: number
  /** 书签管家加的标签（没有就是没加过） */
  tags?: string[]
  /** 书签管家加的一句备注 */
  note?: string
  /** 在文件夹里的先后（小的在前，BookmarkKeeper 整理书签挪动时排的）；没有就按加进来的先后 */
  order?: number
}

/** 加、改一个书签时给的 */
export interface BookmarkInput {
  /** 不给就新生成一个 */
  id?: string
  title: string
  url: string
  folder?: string
  tags?: string[]
  note?: string
}

/** 标签：去掉开头的 #、前后空白，空的不要，重复的只留一个，最多 20 个、每个 40 字 */
export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const t of raw) {
    if (typeof t !== 'string') continue
    const s = t.replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, 40)
    if (s && !out.includes(s)) out.push(s)
    if (out.length >= 20) break
  }
  return out
}

/** 备注：一句话，最多 500 字 */
export const normalizeNote = (raw: unknown): string => (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 500) : '')

/** 新标签页（BookmarkKeeper）的情况：找到了它就有 url，还有它的版本、快捷书签存在哪 */
export interface NewTabInfo {
  url: string | null
  /** 从哪来：软件自带的（测试时是 CN_BOOKMARKKEEPER_DIR 指的） */
  from?: 'env' | 'bundled'
  dir?: string
  version?: string
  /** 快捷书签存哪：iCloud（和 Chrome、Safari、别的 Mac 同步）还是只在本机 */
  quickLinks?: { dir: string; icloud: boolean }
}

export interface BrowserMainApi {
  bookmarks: {
    all(): Bookmark[]
    add(b: BookmarkInput): void
    update(id: string, patch: Partial<BookmarkInput>): void
    remove(id: string): void
  }
  history: {
    /** 每个网址上次打开的时间（毫秒） */
    lastVisits(): Map<string, number>
  }
  newTab: {
    info(): NewTabInfo
    /** 新标签页自己存的一项设置（storage.local） */
    local(key: string): unknown
    /** 改几项（开着的新标签页、整理书签页照 chrome.storage.onChanged 收到） */
    setLocal(patch: Record<string, unknown>): void
    /** 这一页在不在「稍后再看」里 */
    laterHas(url: string): boolean
    /** 放进 / 移出「稍后再看」；回放进去了没有 */
    laterToggle(page: { url: string; title: string }): boolean
    /** 新标签页要开它自己的设置页时（改开插件的设置整页的哪一页） */
    onOpenOptions(fn: (page: 'general' | 'ai') => void): void
  }
}

export interface BrowserAppApi {
  /** 网站图标（和网页栏、书签栏同一份，深色底上自动换浅色） */
  Favicon: ComponentType<{ url: string; size?: number }>
  /** 书签变了（书签栏、别的插件、整理书签页改的都算） */
  onBookmarksChanged(cb: () => void): () => void
  /** 新开的网页标签开什么：书签首页还是空白页（设置 › 网页同一项）；hook */
  useNewTabPage(): 'bookmarks' | 'blank'
  setNewTabPage(v: 'bookmarks' | 'blank'): Promise<void>
}

declare module './main' {
  interface MainContext<S> {
    browser: BrowserMainApi
  }
}

/** 地址栏星标点开的那张小卡拿到的；mode 是 all 时是「整理全部书签」 */
export interface StarCardProps {
  page: { wcId: number; url: string; title: string } | null
  mode?: 'this-page' | 'all'
  onClose(): void
}

declare module './app' {
  interface AppContext {
    browser: BrowserAppApi
  }
  interface AppPlugin {
    /**
     * 地址栏星标那一处：点星标开这张小卡（照 Chrome 加书签那张卡，外壳插件自己画）；只认一个插件（书签管家），关着时星标照旧只加书签。
     * 插件自己的「整理全部书签」也用这一个组件（mode: 'all'，经 ctx.web.openPopup('<编号>:all') 开）
     */
    star?: ComponentType<StarCardProps>
  }
}

/**
 * 清单里写没写地址栏星标那一处（canvas_notes.contributes.star: { title }）。写了的插件默认不在网页栏、顶栏放图标
 * （照 Chrome：星标不是插件图标，书签管家靠星标和新标签页），用户还能在设置里把它放出来
 */
export function starOf(manifest: unknown): boolean {
  const st = (manifest as { canvas_notes?: { contributes?: { star?: unknown } } } | null)?.canvas_notes?.contributes?.star
  return !!st && typeof st === 'object' && typeof (st as { title?: unknown }).title === 'string'
}
