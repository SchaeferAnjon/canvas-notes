/**
 * 插件页「发现」（插件商店设计页方向 A，用户 12-12「都按照推荐来」）：货架上是插件目录（shared/plugin-catalog）里的插件，
 * 分类「全部 · 阅读 · 收集 · 视频 · 浏览 · 学习」、右边排序「默认 / 名称 / 最近更新」，搜索用插件页顶上那个框。
 * 卡片照「我的插件」的卡片（.wxp-card）：图标、名字和版本、「画布笔记自带」、一句话、能力小块、分类和更新日期；
 * 右下角装着的写「✓ 已安装」，没装的「安装」（弹装插件那一张），即将推出的写「即将推出」。
 * 最下面「Chrome 扩展程序 · 推荐」：点「Chrome 应用商店」在右栏打开它在商店那一页，或走「从 Chrome 导入」。
 */
import { Codicon } from '@cn/design'
import { useState } from 'react'
import { CATALOG, CATEGORIES, CHROME_PICKS, type CatalogItem, chromeStoreUrl } from '../../../shared/plugin-catalog'
import { dateText } from '../../../shared/when'
import { verdictOfRow } from '../../../shared/extension-apis'
import { useT } from '../../i18n'
import { CapChips } from '../caps'
import { installBuiltin } from '../spec/InstallDialog'
import { usePluginRows } from '../spec/store'
import { ShelfIcon } from './icon'
import './store.css'

type Sort = 'default' | 'name' | 'updated'
// 不翻：「全部」这一格的身份（画的时候和分类一样 t()）
const ALL = '全部'

/** 这一条插件目录现在装着没有（插件表里那一行的 installed；表还没读回来时当没装） */
export function useInstalled(): (id: string) => boolean {
  const rows = usePluginRows()
  return (id) => !!rows.find((r) => r.id === id)?.installed
}

/** 字在当前界面语言里搜：名字、一句话、分类 */
export function useMatch(query: string): (x: CatalogItem) => boolean {
  const t = useT()
  const k = query.trim().toLowerCase()
  return (x) => !k || [t(x.spec.name), t(x.summary), t(x.category)].some((s) => s.toLowerCase().includes(k))
}

export function Discover(props: {
  query: string
  /** 已经装着的 Chrome 扩展程序的编号（推荐里写「已安装」） */
  chromeIds: string[]
  onDetail(id: string): void
  onOpenUrl(url: string): void
  onImport(): void
}) {
  const t = useT()
  const [cat, setCat] = useState(ALL)
  const [sort, setSort] = useState<Sort>('default')
  const installed = useInstalled()
  const match = useMatch(props.query)
  const k = props.query.trim().toLowerCase()
  let list = CATALOG.filter((x) => (cat === ALL || x.category === cat) && match(x))
  if (sort === 'name') list = [...list].sort((a, b) => t(a.spec.name).localeCompare(t(b.spec.name), 'zh'))
  if (sort === 'updated') list = [...list].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''))
  const picks = CHROME_PICKS.filter((p) => !k || [t(p.name), t(p.summary)].some((s) => s.toLowerCase().includes(k)))
  return (
    <>
      <div className="pst-row2">
        <div className="seg wxp-seg" role="radiogroup" aria-label={t('分类')}>
          {[ALL, ...CATEGORIES].map((c) => (
            <button key={c} type="button" role="radio" aria-checked={cat === c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>
              {t(c)}
            </button>
          ))}
        </div>
        <span className="pst-sort">
          <Codicon name="sort-precedence" size={14} />
          <span className="wxp-place">
            <select aria-label={t('排序')} value={sort} onChange={(e) => setSort(e.currentTarget.value as Sort)}>
              <option value="default">{t('默认')}</option>
              <option value="name">{t('名称')}</option>
              <option value="updated">{t('最近更新')}</option>
            </select>
            <Codicon name="chevron-down" size={12} className="cv" />
          </span>
        </span>
      </div>
      <div className="wgroup">{t('画布笔记自带 · {n}', { n: list.length })}</div>
      {list.length ? (
        <div className="wlist wxp-grid" role="list" aria-label={t('插件目录')}>
          {list.map((x) => (
            <ShelfCard key={x.id} x={x} installed={installed(x.id)} onDetail={() => props.onDetail(x.id)} />
          ))}
        </div>
      ) : (
        <p className="pst-empty">{t('没有找到「{q}」', { q: props.query.trim() })}</p>
      )}
      {cat === ALL && picks.length > 0 && (
        <>
          <div className="wgroup pst-grp">
            {t('Chrome 扩展程序 · 推荐')}
            <span className="sub">{t('从 Chrome 应用商店安装，或从 Chrome 导入')}</span>
          </div>
          <div className="pst-recs" role="list" aria-label={t('推荐的 Chrome 扩展程序')}>
            {picks.map((p) => {
              const v = verdictOfRow({ missing: [] })
              return (
                <div key={p.id} className="pst-rec" role="listitem" aria-label={t(p.name)}>
                  <img className="pst-rec-ic" src={p.icon} alt="" draggable={false} />
                  <div className="wmain">
                    <b className="truncate">{t(p.name)}</b>
                    <span className="plug-desc">{t(p.summary)}</span>
                  </div>
                  {props.chromeIds.includes(p.id) ? (
                    <span className="pst-done">
                      <Codicon name="check" size={14} />
                      {t('已安装')}
                    </span>
                  ) : (
                    <>
                      <span className={'verdict ' + p.verdict}>{p.verdict === 'ok' ? v.text : p.verdict === 'partial' ? t('部分能用') : t('不能用')}</span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label={t('在 Chrome 应用商店中打开 {name}', {
                          name: t(p.name),
                        })}
                        onClick={() => props.onOpenUrl(chromeStoreUrl(p.id))}
                      >
                        <Codicon name="link-external" size={12} />
                        {t('Chrome 应用商店')}
                      </button>
                      <button type="button" className="btn btn-sm" onClick={props.onImport}>
                        <Codicon name="desktop-download" size={12} />
                        {t('从 Chrome 导入')}
                      </button>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}

function ShelfCard({ x, installed, onDetail }: { x: CatalogItem; installed: boolean; onDetail(): void }) {
  const t = useT()
  const name = t(x.spec.name)
  return (
    <div className="wrow wxp-card pst-card" role="listitem" aria-label={name} data-plugin-id={x.id}>
      <div className="wxp-hd">
        <ShelfIcon x={x} size={36} />
        <div className="wmain">
          <b className="truncate">
            {name}
            {x.kind !== 'soon' && <span className="v">{x.spec.version}</span>}
            <span className="own">{t('画布笔记自带')}</span>
          </b>
          <span className="plug-desc">{t(x.summary)}</span>
          <CapChips id={x.id} spec={x.spec} />
          {x.updated && (
            <span className="pst-meta">
              {t('{cat} · 更新于 {date}', {
                cat: t(x.category),
                date: dateText(Date.parse(x.updated + 'T12:00:00')),
              })}
            </span>
          )}
        </div>
      </div>
      <div className="wxp-ft">
        <button type="button" className="btn btn-ghost btn-sm" aria-label={t('{name} 详情', { name })} onClick={onDetail}>
          {t('详情')}
        </button>
        <span className="sp" />
        <InstallState x={x} installed={installed} />
      </div>
    </div>
  )
}

/** 卡片右下角、详情页右上角：已安装 / 安装 / 即将推出 */
export function InstallState({ x, installed, big }: { x: CatalogItem; installed: boolean; big?: boolean }) {
  const t = useT()
  if (x.kind === 'soon') return <span className={'pst-soon' + (big ? ' big' : '')}>{t('即将推出')}</span>
  if (installed)
    return (
      <span className="pst-done">
        <Codicon name="check" size={14} />
        {t('已安装')}
      </span>
    )
  const name = t(x.spec.name)
  return (
    <button type="button" className={'btn ' + (big ? 'btn-primary' : 'btn-sm')} aria-label={t('安装 {name}', { name })} onClick={() => void installBuiltin(x.id)}>
      {t('安装')}
    </button>
  )
}
