/**
 * 书签管家的小窗中间那块（设计页「自带插件六个」书签管家一节，task-0cdg7；外壳归框架 PopupShell）：
 * 这一页（没加过是网页名和一颗大按钮「为此标签页添加书签」，加过的是标题、标签、备注、文件夹，和星标小卡同一份 BookmarkForm）→
 * 稍后再看（开关，和「⋯ › 稍后再看」同一份）→ 最近添加的 5 个（点了在当前标签页打开，⌘ 点开新标签页）→ 打开书签首页、整理全部书签。
 * 新标签页上（没有网页）只有最近添加和下面两行。右上「已添加书签」、底下右边快捷书签存在哪由 index.tsx 给框架。
 */
import { Codicon } from '@cn/design'
import { useEffect, useMemo, useState } from 'react'
import { ago, type BookmarkRow, sortBookmarks } from '../../../shared/plugins/bookmarks'
import { useT } from '../../i18n'
import { runLocal, useKey } from '../../keys'
import { Toggle } from '../../Settings'
import { Favicon } from '../../web/favicons'
import { errText, webHost } from '../host'
import type { PluginPopupProps } from '../types'
import { BookmarkForm } from './BookmarkKeeper'
import { ID, saveBookmark, useBookmarkRows, useLater, webPageOf } from './store'

/** 最近添加的列几个 */
const RECENT = 5

/** 打开「整理全部书签」：和小窗在同一处（WebPanel 的 plugin:<id>，PluginPopup 认 :all） */
export const openAll = () => webHost()?.openPopup(`${ID}:all`)

/** 将这一页添加为书签（小窗的大按钮、快捷键「为此标签页添加书签」同一份）：已经加过的不再加 */
export async function addThisPage(page: { url: string; title: string }, rows: BookmarkRow[]) {
  if (rows.some((b) => b.url === page.url)) return
  await saveBookmark({ url: page.url, title: page.title || page.url })
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function BookmarksBody({ page: raw, onClose }: PluginPopupProps) {
  const t = useT()
  const rows = useBookmarkRows()
  const page = webPageOf(raw)
  const mine = page ? rows.find((b) => b.url === page.url) : undefined
  const later = useLater(page)
  const addKey = useKey('bookmarks-add')
  const tabKey = useKey('web-new-tab')
  const recent = useMemo(() => sortBookmarks(rows, 'added').slice(0, RECENT), [rows])
  // 刚点了「添加」：标题那一格拿到光标（照 Chrome 加完书签的那张卡）
  const [justAdded, setJustAdded] = useState(false)
  useEffect(() => setJustAdded(false), [page?.url])
  const fail = (e: unknown) => webHost()?.notice(errText(e))

  const open = (b: BookmarkRow, newTab: boolean) => {
    webHost()?.open(b.url, newTab)
    if (!newTab) onClose()
  }

  return (
    <>
      {page && (
        <>
          {mine ? (
            <div className="ps-sec bm-sec">
              <BookmarkForm page={page} variant="popup" autoFocus={justAdded} />
            </div>
          ) : (
            <div className="ps-sec bm-sec">
              <div className="bm-page">
                <Favicon url={page.url} size={16} />
                <span className="bm-pt">
                  <b className="truncate">{page.title || page.url}</b>
                  <span className="truncate">{hostOf(page.url)}</span>
                </span>
              </div>
              <button
                type="button"
                className="ps-big"
                onClick={() => {
                  setJustAdded(true)
                  void addThisPage(page, rows).catch((e) => (setJustAdded(false), fail(e)))
                }}
              >
                <Codicon name="bookmark" size={14} />
                {t('为此标签页添加书签')}
                {addKey && <span className="k">{addKey}</span>}
              </button>
            </div>
          )}
          <div className="ps-hr" />
          <div className="ps-sec bm-opts">
            <div className="ps-row">
              <Codicon name="clockface" size={16} />
              {t('稍后再看')}
              <span className="r">
                <Toggle
                  on={later.has}
                  label={t('稍后再看')}
                  onChange={() =>
                    void later.toggle().then((added) => webHost()?.notice(added ? t('已添加到稍后再看 · 在书签首页查看') : t('已移出稍后再看')), fail)
                  }
                />
              </span>
            </div>
          </div>
          <div className="ps-hr" />
        </>
      )}
      <div className="ps-sec bm-recent">
        <div className="ps-lab">{t('最近添加')}</div>
        {recent.length === 0 && <div className="bm-empty">{t('还没有书签')}</div>}
        {recent.map((b) => (
          <button key={b.id} type="button" className="ps-it" title={b.url} onClick={(e) => open(b, e.metaKey)}>
            <Favicon url={b.url} size={14} />
            <span className="n truncate">{b.title}</span>
            <span className="tm">{ago(b.addedMs)}</span>
          </button>
        ))}
      </div>
      <div className="ps-hr" />
      <div className="ps-sec bm-more">
        <button type="button" className="ps-row" onClick={() => (onClose(), runLocal('web-new-tab'))}>
          <Codicon name="layout" size={16} />
          {t('打开书签首页')}
          {tabKey && <span className="r bm-k">{tabKey}</span>}
        </button>
        <button type="button" className="ps-row" onClick={openAll}>
          <Codicon name="list-tree" size={16} />
          {t('整理全部书签')}
          <span className="r num">{rows.length}</span>
        </button>
      </div>
    </>
  )
}

/** 小窗底下右边：快捷书签存在哪（iCloud 同步还是只在本机） */
export function BookmarksFoot() {
  const t = useT()
  const [icloud, setIcloud] = useState<boolean | null>(null)
  useEffect(() => void window.cnPlugins.call<{ icloud: boolean | null }>(ID, 'home').then((h) => setIcloud(h.icloud), () => setIcloud(null)), [])
  if (icloud === null) return null
  return (
    <span className="bm-foot">
      <Codicon name={icloud ? 'cloud' : 'vm'} size={12} />
      {icloud ? t('快捷书签 · iCloud 同步') : t('快捷书签 · 仅本机')}
    </span>
  )
}
