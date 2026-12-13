import { Codicon } from '@cn/design'
import { useEffect, useRef, useState } from 'react'
import { verdictOfRow } from '../../shared/extension-apis'
import type { ExtensionInfo } from '../../shared/web-api'
import { BuiltinPlugins, FolderPlugins } from '../plugins'
import { loadUnpackedPlugin } from '../plugins/spec/InstallDialog'
import { Toggle } from '../Settings'
import { errText } from '../WebPanel'
import { ActionIcon, activateAction, togglePin, useActions, useUnpinned } from './ActionButtons'
import { ExtImportDialog, WEIGHT_TEXT } from './ExtImportDialog'
import { ExtUpdateAsk } from './ExtUpdateAsk'
import { ExtUsage } from './ExtUsage'
import { ProfileMenu } from './ProfileMenu'
import { openSettingsAt } from '../settings/jump'
import { useT } from '../i18n'
import { usePluginRows } from '../plugins/spec/store'
import { Discover } from '../plugins/store/Discover'
import { Detail } from '../plugins/store/Detail'

const DEV_KEY = 'cn.pluginDevMode'

/** 插件的键只在这类网页上归软件时，那一句里怎么叫这类网页 */
const PAGE_NAME = { video: '视频页' } as const

/** 插件页里看哪一页：我的插件、发现（插件商店设计页方向 A），或者某个插件的详情（from：从哪一页进来，「‹」回去） */
type View = { page: 'mine' } | { page: 'discover' } | { page: 'detail'; id: string; from: 'mine' | 'discover' }

/**
 * 插件页（2026-12-11 用户选插件管理页设计做法 1「照 Chrome 扩展程序页」的「已安装」，2026-12-12 加能力小块）：盖在右栏网页那一格上，
 * 宽时左边一栏「我的插件 · 发现 · 键盘快捷键 · Chrome 应用商店」、卡片三列，窄时（右栏默认 380）左栏收起、卡片一列，顶上多一排「我的插件 | 发现」。
 * 「发现」和插件详情在 plugins/store/（2026-12-12 插件商店，用户选方向 A）。
 * 顶上搜索、从 Chrome 导入、关闭；「全部 / 能动画布笔记 / 只动网页」筛选；画布笔记自带一组（plugins/index.tsx 的 BuiltinPlugins：
 * 能力小块、能用、设置、放在哪、开关），来自 Chrome 一组（能不能用、来源、快捷键、可选权限、占用、设置、移除、固定、开关；有按钮的点图标开弹窗）。
 * mark：新版第一次打开时提示里点「查看」带来的那几个（资源占用高的）：那几行标出来、写理由，第一行滚到看得见
 */
export function ExtensionsPanel(props: {
  tabId: number
  pageUrl: string | null
  pageTitle: string
  mark?: string[]
  onNotice(t: string): void
  onClose(): void
  onReload(): void
  onPluginSettings(): void
  /** 在右栏新标签页打开一个网址（Chrome 应用商店） */
  onOpenUrl(url: string): void
  /** 在中间开成一页（Chrome 插件的设置页，照 Chrome 开成整页） */
  onOpenWide(url: string, title: string): void
}) {
  const t = useT()
  const [list, setList] = useState<ExtensionInfo[] | null>(null)
  const [view, setView] = useState<View>({ page: 'mine' })
  const rows = usePluginRows()
  // 换页（我的插件、发现、详情）从顶上看起
  const main = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0
  }, [view])
  const [picking, setPicking] = useState(false)
  /** 选好了 Chrome 用户、勾选清单开着 */
  const [choosing, setChoosing] = useState<{ id: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  /** 当前网页是 Chrome 应用商店里某个插件的详情页：它的 id */
  const [storeId, setStoreId] = useState<string | null>(null)
  const [installing, setInstalling] = useState(false)
  useEffect(() => {
    if (props.pageUrl) void window.cnWeb.storeItem(props.pageUrl).then(setStoreId)
  }, [props.pageUrl])
  const actions = useActions()
  const off = useUnpinned()
  const [q, setQ] = useState('')
  // 开发者模式（照 Chrome 扩展程序页右上角）：顶上多一颗「加载已解压的插件」、下面多一组「本地加载」；开着没有记在本机
  const [dev, setDev] = useState(() => {
    try {
      return localStorage.getItem(DEV_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggleDev = (on: boolean) => {
    setDev(on)
    try {
      localStorage.setItem(DEV_KEY, on ? '1' : '0')
    } catch {
      // 记不住只是下次关着
    }
  }
  const [filter, setFilter] = useState<'all' | 'notes' | 'web'>('all')

  useEffect(() => {
    void window.cnWeb.extensions().then(setList)
  }, [])
  // 标出来的第一行滚到看得见（列表载好那一下）
  const listEl = useRef<HTMLDivElement>(null)
  const loaded = !!list
  useEffect(() => {
    if (loaded && props.mark?.length) listEl.current?.querySelector('.wextrow.mark')?.scrollIntoView({ block: 'nearest' })
  }, [loaded, props.mark])

  async function run(f: () => Promise<ExtensionInfo[]>) {
    try {
      setList(await f())
    } catch (e) {
      props.onNotice(errText(e))
    }
  }

  async function importFrom(id: string, name: string, ids: string[]) {
    setChoosing(null)
    setBusy(true)
    try {
      const was = new Set(list?.filter((x) => x.enabled).map((x) => x.id))
      const r = await window.cnWeb.importExtensions(id, ids)
      const now = await window.cnWeb.extensions()
      setList(now)
      const bad = r.imported.filter((x) => verdictOfRow(x).tone === 'unlikely').length
      const off = now.filter((x) => was.has(x.id) && !x.enabled).length
      props.onNotice(
        r.imported.length
          ? `从 Chrome「${name}」导入了 ${r.imported.length} 个扩展程序${bad ? `，其中 ${bad} 个无法使用（详见扩展程序面板中的说明）` : ''}${r.skipped.length ? `；${r.skipped.length} 个未能导入` : ''}${off ? `；已停用 ${off} 个` : ''}。网页重新载入后扩展程序才会生效。`
          : off
            ? `已停用 ${off} 个扩展程序`
            : `${r.skipped.length} 个扩展程序未能导入`,
      )
      props.onReload()
    } catch (e) {
      props.onNotice(errText(e))
    } finally {
      setBusy(false)
    }
  }

  async function install(id: string) {
    setInstalling(true)
    try {
      const x = await window.cnWeb.installFromStore(id)
      setList(await window.cnWeb.extensions())
      const v = verdictOfRow(x)
      props.onNotice(`已安装「${x.name}」${v.tone === 'ok' ? '' : `：${v.text}`}`)
    } catch (e) {
      props.onNotice(errText(e))
    } finally {
      setInstalling(false)
    }
  }

  const storeHas = storeId ? list?.find((x) => x.id === storeId) : undefined
  /** 左栏、窄时两格里亮着哪一页（详情时是进来的那一页） */
  const cur = view.page === 'detail' ? view.from : view.page
  // 换页时搜索框清空（同原型）
  const go = (page: 'mine' | 'discover') => (setView({ page }), setQ(''))
  const detail = (id: string) =>
    setView({
      page: 'detail',
      id,
      from: view.page === 'detail' ? view.from : view.page,
    })
  const k = q.trim().toLowerCase()
  const hit = (name: string) => !k || name.toLowerCase().includes(k)
  // 筛选：能动画布笔记的只有自带的那几个（来自 Chrome 的只动网页）
  const chrome = (list ?? []).filter((x) => filter !== 'notes' && hit(x.name))
  return (
    <div className="wext-page" role="dialog" aria-label="插件">
      <nav className="wxp-nav" aria-label="插件分页">
        <div className="wxp-title">
          <Codicon name="extensions" size={18} />
          插件
        </div>
        <button type="button" className={'wxp-nl' + (cur === 'mine' ? ' on' : '')} aria-current={cur === 'mine' ? 'page' : undefined} onClick={() => go('mine')}>
          <Codicon name="extensions" size={16} />
          {t('我的插件')}
          <span className="n">{rows.filter((r) => r.installed).length}</span>
        </button>
        <button type="button" className={'wxp-nl' + (cur === 'discover' ? ' on' : '')} aria-current={cur === 'discover' ? 'page' : undefined} onClick={() => go('discover')}>
          <Codicon name="compass" size={16} />
          {t('发现')}
        </button>
        <button type="button" className="wxp-nl" onClick={() => (props.onClose(), openSettingsAt('kQuick'))}>
          <Codicon name="record-keys" size={16} />
          键盘快捷键
        </button>
        <div className="wxp-sep" />
        <button type="button" className="wxp-nl dim" onClick={() => props.onOpenUrl('https://chromewebstore.google.com/')}>
          <Codicon name="link-external" size={16} />
          Chrome 应用商店
        </button>
      </nav>
      <div ref={main} className="wxp-main">
        {view.page === 'detail' ? (
          <Detail id={view.id} from={view.from} onBack={() => setView({ page: view.from })} onNotice={props.onNotice} onSettings={props.onPluginSettings} />
        ) : (
          <>
            <div className="wxp-bar">
              <span className="wxp-search">
                <Codicon name="search" size={14} />
                <input type="search" placeholder="搜索插件" aria-label="搜索插件" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
              </span>
              <div className="imp">
                <button className="btn btn-sm" disabled={busy} onClick={() => setPicking((v) => !v)}>
                  <Codicon name="desktop-download" size={12} className={busy ? 'spin' : ''} />
                  {busy ? '正在导入' : '从 Chrome 导入'}
                </button>
                {picking && (
                  <ProfileMenu
                    label="选 Chrome 用户"
                    title="导入哪个 Chrome 用户安装的扩展程序？"
                    onPick={(id, name) => (setPicking(false), setChoosing({ id, name }))}
                    onNotice={props.onNotice}
                    onClose={() => setPicking(false)}
                  />
                )}
                {choosing && (
                  <ExtImportDialog
                    profileId={choosing.id}
                    profileName={choosing.name}
                    onImport={(ids) => void importFrom(choosing.id, choosing.name, ids)}
                    onCancel={() => setChoosing(null)}
                    onNotice={props.onNotice}
                  />
                )}
              </div>
              <label className="wxp-dev">
                开发者模式
                <Toggle on={dev} label="开发者模式" onChange={toggleDev} />
              </label>
              <button type="button" className="iconbtn wxp-x" aria-label="关闭" data-tip="关闭" data-side="below-left" onClick={props.onClose}>
                <Codicon name="close" size={14} />
              </button>
            </div>
            <div className="seg wxp-pages" role="tablist" aria-label={t('插件分页')}>
              {(
                [
                  ['mine', t('我的插件')],
                  ['discover', t('发现')],
                ] as const
              ).map(([id, name]) => (
                <button key={id} type="button" role="tab" aria-selected={cur === id} className={cur === id ? 'on' : ''} onClick={() => go(id)}>
                  {name}
                </button>
              ))}
            </div>
            {view.page === 'discover' ? (
              <Discover query={q} chromeIds={(list ?? []).map((x) => x.id)} onDetail={detail} onOpenUrl={props.onOpenUrl} onImport={() => setPicking(true)} />
            ) : (
              <>
                {storeId && (
                  <div className="wrow wstore" role="group" aria-label="Chrome 应用商店">
                    <Codicon name="extensions" size={15} />
                    <div className="wmain">
                      <b className="truncate">{props.pageTitle.replace(/\s+-\s+Chrome\s*(应用商店|Web Store).*$/i, '') || storeId}</b>
                      <span className="truncate">{storeHas ? `Chrome 应用商店 · 已安装 ${storeHas.version}` : 'Chrome 应用商店'}</span>
                    </div>
                    <button className="btn btn-sm" disabled={installing} onClick={() => void install(storeId)}>
                      <Codicon name={installing ? 'loading' : 'cloud-download'} size={12} className={installing ? 'spin' : ''} />
                      {installing ? (storeHas ? '正在更新' : '正在安装') : storeHas ? '更新' : '安装'}
                    </button>
                  </div>
                )}
                {dev && (
                  <div className="wxp-devbar">
                    <button type="button" className="btn btn-sm" onClick={() => void loadUnpackedPlugin()}>
                      <Codicon name="folder-opened" size={12} />
                      加载已解压的插件
                    </button>
                  </div>
                )}
                <div className="seg wxp-seg" role="radiogroup" aria-label="按能力筛选">
                  {(
                    [
                      ['all', '全部'],
                      ['notes', '能动画布笔记'],
                      ['web', '只动网页'],
                    ] as const
                  ).map(([id, name]) => (
                    <button key={id} type="button" role="radio" aria-checked={filter === id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>
                      {name}
                    </button>
                  ))}
                </div>
                <BuiltinPlugins filter={filter} query={q} onNotice={props.onNotice} onSettings={props.onPluginSettings} onDetail={detail} />
                <FolderPlugins filter={filter} query={q} dev={dev} onNotice={props.onNotice} />
                <div className="wgroup">{`来自 Chrome · ${list?.length ?? 0}`}</div>
                <p className="hint">从 Chrome 拷贝一份使用，Chrome 中的不受影响。内置浏览器仅支持部分 Chrome 扩展程序接口，部分扩展程序功能不完整。</p>
                <div ref={listEl} className="wlist wxp-grid" role="list" aria-label="插件列表">
                  {list?.length === 0 && <p className="hint">还没有插件。</p>}
                  {chrome.map((x) => {
                    const a = actions.find((y) => y.id === x.runtimeId)
                    const marked = !!props.mark?.includes(x.id)
                    const v = x.error
                      ? {
                          tone: 'unlikely' as const,
                          text: `加载失败：${x.error}`,
                        }
                      : verdictOfRow(x)
                    return (
                      <div key={x.id} className={'wrow wextrow wxp-card' + (x.enabled ? '' : ' off') + (marked ? ' mark' : '')} role="listitem" aria-label={x.name}>
                        <div className="wxp-hd">
                          {a && x.enabled ? (
                            <button className="iconbtn wact wxp-ic" aria-label={`打开 ${x.name}`} title={`打开 ${x.name}`} onClick={(e) => activateAction(a, e.currentTarget, props.tabId)}>
                              <ActionIcon a={a} />
                            </button>
                          ) : x.icon ? (
                            <span className="wext-icon wxp-ic">
                              <img src={x.icon} alt="" draggable={false} />
                            </span>
                          ) : (
                            <span className="wact-ph wxp-ic" />
                          )}
                          <div className="wmain">
                            <b className="truncate" title={`${x.name} ${x.version}`}>
                              {x.name}
                              <span className="v">{x.version}</span>
                            </b>
                            <span className="caps">
                              <span className="cap" data-cap="web">
                                <Codicon name="globe" size={13} />
                                网页
                              </span>
                            </span>
                            <span className={'verdict ' + v.tone} data-testid="verdict">
                              {v.text}
                            </span>
                            {/* 来源（照 Chrome 扩展程序详情页）；新版本要更多权限时问用户（task-9ht1l） */}
                            {x.from && <span className="wext-from">来源：{x.from}</span>}
                            <ExtUpdateAsk id={x.id} onDone={() => void run(() => window.cnWeb.extensions())} onNotice={props.onNotice} />
                            {marked && (
                              <span className="wext-heavy" data-testid="ext-heavy">
                                {`资源占用${WEIGHT_TEXT[x.weight]}：${x.weightWhy.join('；')}`}
                              </span>
                            )}
                            {x.fileAccess !== undefined && (
                              <span className="wext-nt">
                                允许访问文件网址
                                <Toggle on={x.fileAccess} label={`${x.name} 允许访问文件网址`} onChange={(on) => void run(() => window.cnWeb.setExtensionFileAccess(x.id, on))} />
                              </span>
                            )}
                            {x.keys && x.enabled && (
                              <span className="wext-keys" role="group" aria-label={`${x.name} 的快捷键`}>
                                {x.keys.map((k) => (
                                  <kbd key={k.name} className={k.takenBy && !k.takenOn ? 'off' : undefined} data-tip={k.description || k.name} data-side="below">
                                    {k.key}
                                  </kbd>
                                ))}
                              </span>
                            )}
                            {x.enabled &&
                              x.keys
                                ?.filter((k) => k.takenBy)
                                .map((k) => (
                                  <span key={k.name} className="wext-taken">
                                    {/* 命令名整个放一行，不在「记下这 / 一刻」中间折 */}
                                    {k.takenOn ? `${k.key} 在${PAGE_NAME[k.takenOn]}上用于` : `${k.key} 和`}
                                    <span className="nm">「{k.takenBy}」</span>
                                    {k.takenOn ? '' : '撞了'}
                                  </span>
                                ))}
                            {x.optional && x.enabled && (
                              <span className="wext-perms" role="group" aria-label={`${x.name} 的可选权限`}>
                                {x.optional.map((o) => (
                                  <span key={o.item} className="wext-perm">
                                    <span className={'st' + (o.granted ? ' on' : '')}>{o.granted ? '已允许' : '已拒绝'}</span>
                                    <span className="tx">{o.text}</span>
                                    <button
                                      className="btn btn-ghost btn-sm"
                                      aria-label={`${o.granted ? '移除' : '撤销'} ${o.text}`}
                                      onClick={() => void run(() => window.cnWeb.revokeExtensionPermission(x.id, o.item))}
                                    >
                                      {o.granted ? '移除' : '撤销'}
                                    </button>
                                  </span>
                                ))}
                              </span>
                            )}
                            {x.newtab !== undefined && x.runtimeId && x.enabled && (
                              <span className="wext-nt">
                                用它当新标签页
                                <Toggle
                                  on={x.newtab}
                                  label={`用 ${x.name} 当新标签页`}
                                  onChange={(on) => void run(async () => (await window.cnWeb.setExtensionNewtab(x.runtimeId!, on), window.cnWeb.extensions()))}
                                />
                              </span>
                            )}
                            {/* CPU、内存（ExtUsage.tsx）：关着的不运行，没有这一行 */}
                            {x.enabled && <ExtUsage id={x.id} />}
                          </div>
                        </div>
                        <div className="wxp-ft">
                          {x.options && x.runtimeId && x.enabled && (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => props.onOpenWide(`chrome-extension://${x.runtimeId}/${x.options}`, x.name)}>
                              设置
                            </button>
                          )}
                          <button className="btn btn-ghost btn-sm" aria-label={`移除 ${x.name}`} onClick={() => void run(() => window.cnWeb.removeExtension(x.id))}>
                            移除
                          </button>
                          <span className="sp" />
                          {a && x.enabled && (
                            <button
                              className={'iconbtn wpin' + (off.includes(a.id) ? '' : ' on')}
                              aria-label={off.includes(a.id) ? `固定 ${x.name}` : `取消固定 ${x.name}`}
                              aria-pressed={!off.includes(a.id)}
                              data-tip={off.includes(a.id) ? '固定' : '取消固定'}
                              onClick={() => togglePin(a.id)}
                            >
                              <Codicon name={off.includes(a.id) ? 'pin' : 'pinned'} size={13} />
                            </button>
                          )}
                          <Toggle on={x.enabled} label={`启用 ${x.name}`} onChange={(on) => void run(() => window.cnWeb.setExtensionEnabled(x.id, on))} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
