/**
 * 书签管家界面这半（task-0cdg7 做成自带插件：图标、小窗、设置整页，照设计页「自带插件六个」书签管家一节）：
 * - 网页栏彩色那一排的蓝色书签（logos.tsx），点开小窗（popup.tsx）：这一页加书签 / 改、稍后再看、最近添加、打开书签首页、整理全部书签；
 *   新标签页上也能点（noPage），只有最近添加和下面两行；
 * - 设置整页（settings.tsx）：常规（新标签页、快捷书签、快捷键）、AI 整理、关于；
 * - 地址栏的星标照旧（WebPanel 开 FreePopup 的 this-page 小卡），小卡、整理全部书签、小窗里「这一页」是同一份 BookmarkForm，书签是同一份数据（store.ts）；
 * - 新开的网页标签是 BookmarkKeeper 的新标签页（WebPanel 里开，主进程 web/bookmarkkeeper 提供），它要开自己的设置页时开这里的设置整页；
 * - 「⋯」菜单里「稍后再看」和小窗那一行同一份（useLater）；快捷键 ⌥⌘B 开小窗，「为此标签页添加书签」没有默认键（⌘D 是「复制这一块」）。
 */
import { Codicon } from '@cn/design'
import { t as tNow } from '../../../shared/i18n'
import { ago } from '../../../shared/plugins/bookmarks'
import { useT } from '../../i18n'
import { errText, openPluginPopup, webHost } from '../host'
import { BookmarksLogo } from '../logos'
import { openPluginSettings } from '../settings-page'
import type { PluginSettingsGroup, PluginStatus, RendererPlugin, WebPage } from '../types'
import { BookmarkKeeper } from './BookmarkKeeper'
import { BOOKMARK_KEYS } from './keys'
import { addThisPage, BookmarksBody, BookmarksFoot, openAll } from './popup'
import { AboutPane, AiPane, GeneralPane } from './settings'
import { ID, rowsNow, useBookmarkRows, useLater, webPageOf } from './store'
import './bookmarks.css'

/** 「⋯」菜单里的「稍后再看」：放进书签首页（BookmarkKeeper 新标签页）的「稍后再看」；已经在里面时是「移出稍后再看」 */
function LaterItem(props: { page: WebPage | null; onDone(): void; onNotice(t: string): void }) {
  const t = useT()
  const page = webPageOf(props.page)
  const later = useLater(page)
  const run = () => {
    if (!page) return
    props.onDone()
    void later.toggle().then(
      (added) => props.onNotice(added ? t('已添加到稍后再看 · 在书签首页查看') : t('已移出稍后再看')),
      (e) => props.onNotice(errText(e)),
    )
  }
  return (
    <button role="menuitem" disabled={!page} onClick={run}>
      <Codicon name={later.has ? 'pass' : 'clockface'} size={14} />
      <span className="mlabel">{later.has ? t('移出稍后再看') : t('稍后再看')}</span>
    </button>
  )
}

/** BookmarkKeeper 的页面（新标签页、整理书签页）要开它自己的设置页：开这里的设置整页（主进程 open-settings）。网页栏顶上收起时也要接，所以不挂在 background 上 */
globalThis.window?.cnPlugins?.on(ID, 'open-settings', (page) => openPluginSettings(ID, page === 'general' ? 'general' : 'ai'))

/** 「为此标签页添加书签」：加上，再开小窗（字段都在小窗里，照 Chrome 加完书签出的那张卡） */
async function addAndShow(page: WebPage | null) {
  const p = webPageOf(page)
  if (!p) return webHost()?.notice(tNow('先打开一个网页'))
  try {
    await addThisPage(p, rowsNow())
    openPluginPopup(ID)
  } catch (e) {
    webHost()?.notice(errText(e))
  }
}

/** 设置整页的页（页名、说明在 scripts/i18n.mjs 登记，画的时候翻） */
const PAGES: PluginSettingsGroup[] = [
  { name: '通用', pages: [{ id: 'general', name: '常规', icon: 'settings-gear', desc: '新标签页、快捷书签、快捷键', Body: GeneralPane }] },
  { name: 'AI', pages: [{ id: 'ai', name: 'AI 整理', icon: 'sparkle', desc: '整理书签页里「AI 整理」用的模型；API Key 只保存在本机', Body: AiPane }] },
  { name: '关于', pages: [{ id: 'about', name: '关于', icon: 'info', desc: '版本、权限', Body: AboutPane }] },
]

export const bookmarks: RendererPlugin = {
  id: ID,
  icon: 'bookmark',
  logo: BookmarksLogo,
  action: { noPage: true },
  popup: {
    Body: BookmarksBody,
    useStatus(page): PluginStatus | null {
      const t = useT()
      const p = webPageOf(page)
      const mine = useBookmarkRows().find((b) => b.url === p?.url)
      return mine ? { text: t('已添加书签 · {when}', { when: ago(mine.addedMs) }), tone: 'ok' } : null
    },
    Foot: BookmarksFoot,
  },
  settingsPages: PAGES,
  keys: [
    { ...BOOKMARK_KEYS.popup, name: '打开书签管家窗口', icon: 'bookmark', run: () => openPluginPopup(ID) },
    { ...BOOKMARK_KEYS.add, name: '为此标签页添加书签', icon: 'star-empty', run: (page) => void addAndShow(page) },
  ],
  FreePopup: BookmarkKeeper,
  PageMenu: LaterItem,
  pageMenu: { id: 'later', label: '稍后再看', icon: 'clockface' },
  commands: () => [
    {
      // id 照旧（以前叫「书签管家」，开的就是整理全部书签）：自己设过的键、钉住的位置不丢
      id: 'bookmarks',
      home: 'web',
      name: '整理全部书签',
      hint: '书签管家：搜索、编辑、删除、保存到库',
      icon: 'list-tree',
      run: () => {
        webHost()?.show()
        openAll()
      },
    },
  ],
}
