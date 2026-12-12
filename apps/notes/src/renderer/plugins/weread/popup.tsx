/**
 * 微信读书小窗中间那块（设计页「自带插件六个」微信读书一节；外壳归框架 PopupShell）：
 * - 右栏开着一本书（阅读页）：这本书（书名、作者 · 这一章）、大按钮「同步这本书」、书摘在哪（「打开」）；
 * - 微信读书别的页（书架）：已同步几本书几条划线、大按钮「立即同步」；
 * - 没登录：大按钮换成「在右栏登录」；
 * - 下面两个开关：划线插入当前文档、同步到「阅读」（同设置 › 常规那两项，存的是同一份）；
 * - 不在微信读书上：一行「这一页不是微信读书」和大按钮「打开微信读书」。
 * 右上状态（已登录 / 未登录 / 正在同步…）、底下右边「上次同步 …」在 index.tsx 交给框架。
 */
import { Codicon } from '@cn/design'
import { useEffect, useState } from 'react'
import { normalizeWeread, WEREAD_FOLDER, type WereadStatus } from '../../../shared/plugins/weread'
import { app } from '../../ctx/actions'
import { useT } from '../../i18n'
import { Toggle } from '../../Settings'
import { pluginInfo, setPluginSettings, usePlugins } from '../host'
import type { PluginPopupProps } from '../types'
import { errText, ID, openWeread, refreshStatus, siteOf, syncAll, syncBook, usePageBook, useWereadStatus } from './store'

/** 设置（插件表变了就重画） */
export function useWereadSettings() {
  usePlugins()
  return normalizeWeread(pluginInfo(ID)?.settings)
}

const loggedIn = (st: WereadStatus | null) => st?.login.state === 'in'

export function WereadBody({ page, onClose, onNotice }: PluginPopupProps) {
  const t = useT()
  const s = useWereadSettings()
  const st = useWereadStatus()
  const { site } = siteOf(page?.url)
  const [book, setBook] = usePageBook(page)
  const [busy, setBusy] = useState(false)
  // 打开小窗时重问一次登录（右栏刚扫完码的话马上变成已登录）
  useEffect(() => void refreshStatus().catch(() => undefined), [])
  const fail = (e: unknown) => onNotice(errText(e))
  const set = (patch: Record<string, unknown>) => void setPluginSettings(ID, patch).catch(fail)

  if (!site)
    return (
      <div className="ps-sec wr-off">
        <div className="wr-none">
          <Codicon name="book" size={16} />
          {t('这一页不是微信读书')}
        </div>
        <button type="button" className="ps-big" onClick={() => (onClose(), openWeread())}>
          {t('打开微信读书')}
        </button>
      </div>
    )

  const syncing = busy || !!st?.syncing
  const run = (job: () => Promise<unknown>) => {
    setBusy(true)
    void job()
      .catch(fail)
      .finally(() => setBusy(false))
  }
  const big = !loggedIn(st) ? (
    <button type="button" className="ps-big" onClick={() => (onClose(), openWeread())}>
      {t('在右栏登录')}
    </button>
  ) : (
    <button
      type="button"
      className="ps-big"
      disabled={syncing || !s.sync}
      data-tip={s.sync ? undefined : t('「同步到{folder}」已关闭', { folder: WEREAD_FOLDER })}
      data-side="below"
      onClick={() => run(book ? () => syncBook(page!.wcId).then((b) => b && setBook(b)) : syncAll)}
    >
      {syncing && <Codicon name="loading" size={14} className="spin" />}
      {syncing ? t('正在同步…') : book ? t('同步这本书') : t('立即同步')}
    </button>
  )
  const name = (path: string) => path.replace(/\.md$/, '').split('/').join(' / ')

  return (
    <>
      <div className="ps-sec">
        {book ? (
          <>
            <div className="ps-lab">{t('这本书')}</div>
            <div className="ps-card" data-testid="wr-book">
              <Codicon name="book" size={16} className="ic" />
              <div className="tx">
                <div className="t truncate">{book.title}</div>
                <div className="s truncate">{[book.author, book.chapter].filter(Boolean).join(' · ')}</div>
              </div>
              {book.path && (
                <button type="button" className="ps-btn" data-tip={t('打开书摘')} data-side="below" onClick={() => (onClose(), app().openFile(book.path!))}>
                  {t('打开')}
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="ps-lab">{t('书架')}</div>
            <div className="ps-card" data-testid="wr-all">
              <Codicon name="library" size={16} className="ic" />
              <div className="tx">
                <div className="t truncate">{t('有笔记的书')}</div>
                <div className="s truncate">{st?.books ? t('已同步 {books} 本书、{marks} 条划线', { books: st.books, marks: st.marks }) : st?.lastSync ? t('已同步') : t('尚未同步')}</div>
              </div>
            </div>
          </>
        )}
        {big}
        {book && (
          <div className="ps-dest">
            <Codicon name={book.path ? 'file-text' : 'new-file'} size={14} />
            <span className="truncate">{book.path ? `${name(book.path)} · ${t('{n} 条划线', { n: book.marks })}` : t('新建 · {where}', { where: `${WEREAD_FOLDER} / ${book.title}` })}</span>
          </div>
        )}
      </div>
      <div className="ps-hr" />
      <div className="ps-sec wr-opts">
        <div className="ps-row">
          <Codicon name="quote" size={16} />
          {t('划线插入当前文档')}
          <span className="r">
            <Toggle on={s.insert} label={t('划线插入当前文档')} onChange={(v) => set({ insert: v })} />
          </span>
        </div>
        <div className="ps-row">
          <Codicon name="sync" size={16} />
          {t('同步到「{folder}」', { folder: WEREAD_FOLDER })}
          <span className="r">
            <Toggle on={s.sync} label={t('同步到「{folder}」', { folder: WEREAD_FOLDER })} onChange={(v) => set({ sync: v })} />
          </span>
        </div>
      </div>
    </>
  )
}
