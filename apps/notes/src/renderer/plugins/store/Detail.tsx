/**
 * 插件详情（插件商店设计页方向 A「详情」）：从「发现」或「我的插件」点卡片的「详情」进来，左上「‹ 发现」回去。
 * 头上大图标、名字和版本、「画布笔记自带」、谁做的 · 分类 · 更新日期 · 已安装、一句话、能力小块，右边按钮
 * （装着：设置 · 移除 · 启用开关；没装：安装；还没做：即将推出）。下面左边截图、介绍、出现在哪、更新记录，右边权限（和装插件那一张同两组）和信息。
 * 右栏 380 宽时上下排。全部内容来自插件目录（shared/plugin-catalog）。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { canvasLines } from '@cn/plugin-api/manifest'
import { useEffect, useRef } from 'react'
import { installWebLines } from '../../../shared/extension-apis'
import { uiLang } from '../../../shared/i18n'
import { catalogItem, type CatalogItem } from '../../../shared/plugin-catalog'
import { dateText } from '../../../shared/when'
import { useT } from '../../i18n'
import { Toggle } from '../../Settings'
import { CapChips } from '../caps'
import { errText, setPluginEnabled, usePlugins } from '../host'
import { openSettingsOf, pluginById } from '../index'
import { InstallState, useInstalled } from './Discover'
import { ShelfIcon } from './icon'
import { askRemove } from './RemoveDialog'
import './store.css'

/** 截图（施工时在测试模式里截的真软件，e2e/s90cv-store-shots.spec.ts 重截）：目录里写文件名 */
const SHOTS = import.meta.glob<string>('./shots/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
})
const shotUrl = (file: string) => SHOTS[`./shots/${file}`]

const day = (iso: string) => dateText(Date.parse(iso + 'T12:00:00'))

export function Detail(props: { id: string; from: 'mine' | 'discover'; onBack(): void; onNotice(t: string): void; onSettings(): void }) {
  const t = useT()
  const x = catalogItem(props.id)
  const installed = useInstalled()(props.id)
  const info = usePlugins().find((i) => i.id === props.id)
  // 在这一页移除了：回到进来的那一页（同原型）
  const was = useRef(installed)
  useEffect(() => {
    if (was.current && !installed) props.onBack()
    was.current = installed
  }, [installed, props])
  if (!x) return null
  const name = t(x.spec.name)
  const p = pluginById(x.id)
  const on = !!info?.enabled
  return (
    <div className="pst-detail" role="region" aria-label={t('{name} 详情', { name })}>
      <button type="button" className="pst-back" onClick={props.onBack}>
        <Codicon name="chevron-left" size={14} />
        {props.from === 'discover' ? t('发现') : t('我的插件')}
      </button>
      <div className="pst-dh">
        <ShelfIcon x={x} size={56} />
        <div className="pst-dh-main">
          <h2>
            {name}
            {x.kind !== 'soon' && <span className="v">{x.spec.version}</span>}
            <span className="own">{t('画布笔记自带')}</span>
          </h2>
          <div className="pst-meta">{[t('画布笔记'), t(x.category), ...(x.updated ? [t('更新于 {date}', { date: day(x.updated) })] : []), ...(installed ? [t('已安装')] : [])].join(' · ')}</div>
          <p className="pst-sum">{t(x.summary)}</p>
          <CapChips id={x.id} spec={x.spec} />
        </div>
        <div className="pst-acts">
          {installed ? (
            <>
              {(p?.Settings || p?.settingsPages) && (
                <button type="button" className="btn" aria-label={t('{name} 设置', { name })} onClick={() => openSettingsOf(p, props.onSettings)}>
                  {t('设置')}
                </button>
              )}
              <button type="button" className="btn" aria-label={t('移除 {name}', { name })} onClick={() => askRemove(x.id)}>
                {t('移除')}
              </button>
              <span className="wxp-dev">
                {t('启用')}
                <Toggle on={on} label={t('启用 {name}', { name })} onChange={(v) => void setPluginEnabled(x.id, v).catch((e) => props.onNotice(errText(e)))} />
              </span>
            </>
          ) : (
            <InstallState x={x} installed={false} big />
          )}
        </div>
      </div>
      <div className="pst-dbody">
        <div className="pst-dleft">
          {x.shots.length > 0 && (
            <div className="pst-shots" role="list" aria-label={t('截图')}>
              {x.shots.map((s) => (
                <figure key={s.file} className="pst-shot" role="listitem">
                  <img src={shotUrl(s.file)} alt={t(s.caption)} draggable={false} />
                  <figcaption>{t(s.caption)}</figcaption>
                </figure>
              ))}
            </div>
          )}
          <h3>{t('介绍')}</h3>
          <ul className="pst-intro">
            {x.intro.map((s) => (
              <li key={s}>{t(s)}</li>
            ))}
          </ul>
          <h3>{t('出现在哪')}</h3>
          <div className="pst-tbl" role="list" aria-label={t('出现在哪')}>
            {x.where.map((w) => (
              <div key={w.place} className="pst-tr" role="listitem">
                <span className="k">
                  <Codicon name={w.icon as CodiconName} size={14} />
                  {t(w.place)}
                </span>
                <span className="val">{t(w.text)}</span>
              </div>
            ))}
          </div>
          {x.changelog.length > 0 && (
            <>
              <h3>{t('更新记录')}</h3>
              <div className="pst-tbl pst-log" role="list" aria-label={t('更新记录')}>
                {x.changelog.map((l) => (
                  <div key={l.version} className="pst-tr" role="listitem">
                    <span className="k">{l.version}</span>
                    <span className="d">{day(l.date)}</span>
                    <span className="val">{t(l.text)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="pst-side">
          <Perms x={x} />
          <div className="pst-box" role="group" aria-label={t('信息')}>
            <h4>{t('信息')}</h4>
            <Kv k={t('版本')} v={x.kind === 'soon' ? t('即将推出') : x.spec.version} />
            <Kv k={t('作者')} v={t('画布笔记')} />
            <Kv k={t('来源')} v={t('画布笔记自带')} />
            <Kv k={t('分类')} v={t(x.category)} />
          </div>
        </div>
      </div>
    </div>
  )
}

function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div className="pst-kv">
      <span>{k}</span>
      <span>{v}</span>
    </div>
  )
}

/** 权限：和装插件那一张同两组（能动网页照 Chrome 的写法列网站、所有网站标红；能动画布笔记列清单里要的几项） */
function Perms({ x }: { x: CatalogItem }) {
  const t = useT()
  const web = installWebLines(x.manifest as Parameters<typeof installWebLines>[0], uiLang() === 'en' ? 'en' : 'zh')
  const canvas = canvasLines(x.spec)
  return (
    <div className="pst-box" role="group" aria-label={t('权限')}>
      <h4>{t('能动网页')}</h4>
      {web.length ? (
        web.map((l) => (
          <div key={l.text} className={'pst-perm' + (l.all ? ' red' : '')}>
            <Codicon name="globe" size={14} />
            <span>{l.text}</span>
          </div>
        ))
      ) : (
        <div className="pst-perm off">
          <Codicon name="globe" size={14} />
          <span>{t('不动网页')}</span>
        </div>
      )}
      <h4 className="h2">{t('能动画布笔记')}</h4>
      {canvas ? (
        canvas.map((l) => (
          <div key={l.label} className="pst-perm">
            <Codicon name="note" size={14} />
            <span>
              {t(l.label)}
              {l.atUse && <small>{t('使用时询问')}</small>}
            </span>
          </div>
        ))
      ) : (
        <div className="pst-perm off">
          <Codicon name="note" size={14} />
          <span>{t('不动画布笔记')}</span>
        </div>
      )}
    </div>
  )
}
