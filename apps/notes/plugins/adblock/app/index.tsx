/**
 * 拦广告界面这半（CN-51；2026-12-11 照设计页「网页栏自己的插件」#s-ab 补全，task-m73jf）：
 * - 网页栏彩色那一排的红色八角牌，角标写这一页拦了几条（设置里能关），这个网站暂停了写「‖」；
 * - 点开的小窗：这一页拦了几条（广告、跟踪、隐藏的元素）、在这个网站暂停 / 恢复、隐藏页面上的元素…、报告这个网页的问题…、统计、底下用的规则和什么时候更新的；
 * - 设置整页（settings.tsx）：常规、规则列表、自定义规则、例外网站、统计、关于。
 * 「⋯」里原来那一项「不拦这个网站的广告」并进小窗的大按钮，设置 › 插件里原来那一块搬进设置整页，各只留一处。主进程那半在同一插件文件夹的 main/，只引 @cn/plugin-api。
 */
import { type AppPlugin, defineApp, type PluginBadge, type PluginPopupProps, type PluginSettingsGroup, type PluginStatus, type WebPage } from '@cn/plugin-api/app'
import { badgeCount, Codicon } from '@cn/plugin-api/ui'
import { useEffect, useState } from 'react'
import { allowed, numText, siteCount, siteOf, type StatSummary } from '../shared'
import { bind, ctx, useT } from './ctx'
import { AdblockLogo } from './logo'
import { AboutPane, AllowPane, CustomPane, GeneralPane, ListsPane, StatsPane, updatedText } from './settings'
import { call, ID, listNames, pickElement, reportPage, settingsNow, togglePause, useCount, useStatus } from './store'
import './adblock.css'

/** 开关、设置变了重画 */
const usePlugins = () => ctx().useInfo()

/** 这个网页的网站暂停了没有 */
function usePaused(page: WebPage | null): { site: string; paused: boolean } {
  usePlugins()
  const site = siteOf(page?.url)
  return { site, paused: !!site && allowed(settingsNow().allow, page?.url) }
}

/** 小窗中间：这一页拦了几条、暂停、隐藏元素、报告、统计 */
function AdPopup({ page, onClose, openSettings }: PluginPopupProps) {
  const t = useT()
  const { site, paused } = usePaused(page)
  const c = useCount(page?.wcId)
  const total = c ? c.ads + c.tracking : 0
  const [hidden, setHidden] = useState<number | null>(null)
  const [sum, setSum] = useState<StatSummary | null>(null)
  // 开小窗时问一次统计和隐藏的元素；这一页又拦下了就隔一会儿再问（别一条一问）
  useEffect(() => {
    const h = setTimeout(
      () => {
        void call<StatSummary>('stats').then(setSum, () => undefined)
        if (page && site && !paused) void call<number>('hidden', page.wcId).then(setHidden, () => setHidden(null))
      },
      sum ? 500 : 0,
    )
    return () => clearTimeout(h)
  }, [total, paused, page?.wcId])
  return (
    <>
      <div className="ps-sec ab-sec">
        {!paused && site && (
          <>
            <div className="ab-n" aria-label={t('这一页已拦截 {n} 个', { n: total })}>
              <b>{total}</b>
              <span>{t('这一页已拦截')}</span>
            </div>
            <div className="ab-kinds">
              <span>{t('广告 · {n}', { n: c?.ads ?? 0 })}</span>
              <span>{t('跟踪 · {n}', { n: c?.tracking ?? 0 })}</span>
              <span>{t('隐藏的元素 · {n}', { n: hidden ?? 0 })}</span>
            </div>
          </>
        )}
        <button type="button" className="ps-big" disabled={!site} onClick={() => togglePause(page)}>
          {paused ? t('在这个网站恢复') : t('在这个网站暂停')}
        </button>
        {site && (
          <div className="ps-dest">
            <Codicon name="globe" size={14} />
            <span className="truncate">{t('{site} · 重新载入后生效', { site })}</span>
          </div>
        )}
      </div>
      <div className="ps-hr" />
      <div className="ps-sec ab-more">
        <button type="button" className="ps-row" disabled={!site} onClick={() => (onClose(), void pickElement(page))}>
          <Codicon name="screen-full" size={16} />
          {t('隐藏页面上的元素…')}
        </button>
        <button type="button" className="ps-row" disabled={!site} onClick={() => (onClose(), void reportPage(page))}>
          <Codicon name="info" size={16} />
          {t('报告这个网页的问题…')}
        </button>
      </div>
      <div className="ps-hr" />
      <div className="ps-sec ab-stat">
        <button type="button" className="ps-lab" onClick={() => openSettings('stats')}>
          {t('统计')}
          <Codicon name="chevron-right" size={12} className="r" />
        </button>
        <div className="ab-stat-row" aria-label={t('统计')}>
          <span>
            <i>{t('今天')}</i> {numText(sum?.today ?? 0)}
          </span>
          <span>
            <i>{t('近 7 天')}</i> {numText(sum?.week ?? 0)}
          </span>
          {site && (
            <span>
              <i>{t('这个网站')}</i> {numText(sum ? siteCount(sum, site) : 0)}
            </span>
          )}
        </div>
      </div>
    </>
  )
}

/** 小窗底下右边：用的规则、什么时候更新的；点了去设置 › 规则列表 */
function AdFoot() {
  const t = useT()
  usePlugins()
  const st = useStatus()
  const text = st?.state === 'ok' ? `${listNames()} · ${updatedText(t, st.updated)}` : st?.state === 'loading' ? t('正在获取规则…') : st?.state === 'error' ? t('规则获取失败') : listNames()
  return (
    <button
      type="button"
      className="ab-foot truncate"
      onClick={() => {
        ctx().web.openPopup(null)
        ctx().openSettings('lists')
      }}
    >
      {text}
    </button>
  )
}

/** 设置整页的页（页名、说明在 scripts/i18n.mjs 登记，画的时候翻） */
const PAGES: PluginSettingsGroup[] = [
  { name: '基础', pages: [{ id: 'general', name: '常规', icon: 'settings-gear', desc: '在内置浏览器里拦截广告和跟踪：网络请求和页面上的广告位', Body: GeneralPane }] },
  {
    name: '规则',
    pages: [
      { id: 'lists', name: '规则列表', icon: 'list-unordered', desc: '订阅的规则，每周更新', Body: ListsPane },
      { id: 'custom', name: '自定义规则', icon: 'screen-full', desc: '一行一条，写法同 EasyList；「隐藏页面上的元素」选好的也存在这里', Body: CustomPane },
    ],
  },
  { name: '网站', pages: [{ id: 'allow', name: '例外网站', icon: 'globe', desc: '这些网站上不拦广告和跟踪；子域名一起算', Body: AllowPane }] },
  { name: '统计', pages: [{ id: 'stats', name: '统计', icon: 'history', desc: '只记在本机，不上传', Body: StatsPane }] },
  { name: '关于', pages: [{ id: 'about', name: '关于', icon: 'info', Body: AboutPane }] },
]

/** 网页栏那一颗、小窗、设置整页 */
const plugin: AppPlugin = {
  id: ID,
  icon: 'shield',
  logo: AdblockLogo,
  action: {
    // 角标：这一页拦了几条（设置里能关）；这个网站暂停了写「‖」
    useBadge(page): PluginBadge | null {
      const t = useT()
      const { paused } = usePaused(page)
      const c = useCount(page?.wcId)
      if (paused) return { text: '‖', muted: true, label: t('已暂停') }
      const n = c ? c.ads + c.tracking : 0
      return settingsNow().badge && n ? { text: badgeCount(n), label: t('这一页已拦截 {n} 个', { n }) } : null
    },
  },
  popup: {
    Body: AdPopup,
    useStatus(page): PluginStatus | null {
      const t = useT()
      const { site, paused } = usePaused(page)
      const st = useStatus()
      if (!site) return null
      if (paused) return { text: t('在 {site} 已暂停', { site }), tone: 'off' }
      if (st?.state === 'error') return { text: t('规则获取失败'), tone: 'warn' }
      return { text: t('已开启'), tone: 'ok' }
    },
    Foot: AdFoot,
  },
  settingsPages: PAGES,
}

export const adblockApp = defineApp({
  id: ID,
  activate(c) {
    bind(c)
    return plugin
  },
})
