/**
 * 插件的设置整页（设计页「网页栏自己的插件」各插件的设置整页）：和软件设置同一个框架（@cn/design/settings 的 SettingsShell），
 * B 里是居中弹窗、A 里是中间的设置标签；左上角是插件的彩色图标和名字（点了回到设置 › 插件），下面搜这个插件的页、按组列页，右边一页：
 * 页头（页名、一句说明、右边「启用」开关），下面是插件给的内容。改了马上存，底下提示条照软件设置。
 *
 * 从哪进：小窗底部「设置」、插件面板那一行的齿轮、设置 › 插件那一块的「设置」，都调 openPluginSettings。
 * 怎么开：记下开哪个插件哪一页，再让 App 打开设置 › 插件（cn:open-settings）；Settings 看到这一页、又记着插件，就画这一页代替。
 */
import { Codicon } from '@cn/design'
import { SettingsShell, Toggle, useSaid } from '@cn/design/settings'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { t as tNow } from '../../shared/i18n'
import { useT } from '../i18n'
import { errText, setPluginEnabled, setPluginSettings, usePlugins } from './host'
import type { PluginInfo } from '../../shared/plugins'
import type { PluginSettingsPage, RendererPlugin } from './types'

// ---------------------------------------------------------------- 开着哪个插件的哪一页

interface Open {
  id: string
  page: string | null
  /** 刚叫开、设置还没画出来：设置这次打开时要它；设置是别的路开的（⌘,）就不要上次留下的 */
  fresh: boolean
}
let open: Open | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

/** 打开某个插件的设置整页（给了 page 就到那一页） */
export function openPluginSettings(id: string, page?: string) {
  open = { id, page: page ?? null, fresh: true }
  emit()
  window.dispatchEvent(new CustomEvent('cn:open-settings', { detail: 'plugins' }))
}

/** 回到设置 › 插件（关掉整页、设置还开着） */
export function closePluginSettings() {
  if (!open) return
  open = null
  emit()
}

function setOpenPage(page: string) {
  if (!open) return
  open = { ...open, page }
  emit()
}

/** 现在开着的插件设置整页（只给测试和 Settings 用） */
export const pluginSettingsNow = (): Open | null => open

/**
 * 设置（Settings）里用：这次打开设置要不要画插件的整页。设置刚画出来时，记着的不是刚叫开的（上次关设置没走整页的 ×，比如 A 里关了设置标签）就不要了
 */
export function usePluginSettingsOpen(): { id: string; page: string | null } | null {
  useState(() => {
    if (open && !open.fresh) open = null
    else if (open) open = { ...open, fresh: false }
  })
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => open,
  )
}

// ---------------------------------------------------------------- 整页

/** 这个插件的设置整页；page 是开着的那一页（不给是第一页） */
export function PluginSettingsView(props: { plugin: RendererPlugin; page: string | null; asTab?: boolean; onClose(): void }) {
  const t = useT()
  // 画出来了：不再是「刚叫开」（之后设置换了别的路关掉、再打开时不要它）
  useEffect(() => {
    if (open?.fresh) open = { ...open, fresh: false }
  }, [props.plugin.id])
  const info = usePlugins().find((i) => i.id === props.plugin.id)
  const [q, setQ] = useState('')
  const groups = props.plugin.settingsPages ?? []
  const all = groups.flatMap((g) => g.pages)
  const cur: PluginSettingsPage | undefined = all.find((x) => x.id === props.page) ?? all[0]
  const name = info ? t(info.name) : props.plugin.id
  const Logo = props.plugin.logo
  const text = useMemo(() => ({ title: name, nav: t('{name} 设置分页', { name }), close: t('关闭'), closeTip: t('关闭 esc'), saved: (hint: string) => tNow('已保存 · {hint}', { hint }), undo: t('撤销') }), [t, name])
  const k = q.trim().toLowerCase()
  const sections = groups
    .map((g) => ({
      name: g.name ? t(g.name) : undefined,
      pages: g.pages.filter((x) => !k || t(x.name).toLowerCase().includes(k) || (x.desc && t(x.desc).toLowerCase().includes(k))).map((x) => ({ id: x.id, name: t(x.name), icon: <Codicon name={x.icon} /> })),
    }))
    .filter((g) => g.pages.length)
  const head = (
    <button type="button" className="pset-who" aria-label={t('返回「插件」')} data-tip={t('返回「插件」')} data-side="below" onClick={closePluginSettings}>
      {Logo ? <Logo size={28} /> : <Codicon name={props.plugin.icon} size={20} />}
      <span>
        <b className="truncate">{name}</b>
        <small>{t('画布笔记自带')}</small>
      </span>
    </button>
  )
  const search = (
    <label className="sa-srch">
      <Codicon name="search" size={14} />
      <input value={q} placeholder={t('搜索设置')} aria-label={t('搜设置')} onChange={(e) => setQ(e.currentTarget.value)} />
    </label>
  )
  return (
    <SettingsShell text={text} sections={sections} page={cur?.id ?? ''} onPage={setOpenPage} onClose={props.onClose} asTab={props.asTab} head={head} navTop={search}>
      {cur && <PageBody page={cur} info={info} name={name} />}
    </SettingsShell>
  )
}

/** 右边一页：页头（页名、一句说明、右边「启用」）和插件给的内容；话在设置底下说（SettingsShell 的提示条） */
function PageBody({ page, info, name }: { page: PluginSettingsPage; info: PluginInfo | undefined; name: string }) {
  const t = useT()
  const notice = useSaid().say
  const Body = page.Body
  return (
    <>
      <div className="sa-head pset-head" data-testid="settings-head">
        <div>
          <h2>{t(page.name)}</h2>
          {page.desc && <p>{t(page.desc)}</p>}
        </div>
        {info && (
          <span className="pset-on">
            {t('启用')}
            <Toggle on={info.enabled} label={t('启用 {name}', { name })} onChange={(v) => void setPluginEnabled(info.id, v).catch((e) => notice(errText(e)))} />
          </span>
        )}
      </div>
      {info && (
        <div className="sa-keep pset-body">
          <Body info={info} onNotice={notice} onChange={(patch) => void setPluginSettings(info.id, patch).catch((e) => notice(errText(e)))} />
        </div>
      )}
    </>
  )
}
