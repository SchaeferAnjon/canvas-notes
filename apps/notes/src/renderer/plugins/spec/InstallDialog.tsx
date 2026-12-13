/**
 * 装插件时那一张（设计页「插件放哪和插件规范」第 5 节，照 Chrome「添加扩展程序」）：按两组告诉用户插件要动什么，点「添加插件」才装。
 * - 能动网页：照 Chrome 的写法列网站，写所有网站的那一行标红；不动网页是虚线框里一行灰字；
 * - 能动画布笔记：列清单里要的几项，改写、删除那一行带「使用时询问」；
 * - 在软件里运行的（受信任的插件）：两组换成一块橙色说明，勾上「我信任这个插件的作者」才能添加。
 * 另有：开发者模式「加载已解压的插件」（loadUnpackedPlugin）选文件夹、读清单；用的那一刻问一句（AskDialog，样子同 Chrome 可选权限那个框）。
 */
import { Codicon } from '@cn/design'
import { showToast } from '@cn/design/toast'
import { useEffect, useRef, useState } from 'react'
import { t as tNow } from '../../../shared/i18n'
import type { InstallPreview, PluginAsk } from '../../../shared/plugin-spec'
import { ipcOn } from '../../crash/ipc'
import { useT } from '../../i18n'
import { PermissionsDialog } from '../../web/ExtPermissionDialog'
import { errText } from '../host'
import { setRows } from './store'
import { pluginLogo } from './trusted-app-more'
import './spec.css'

type Open = (p: InstallPreview) => void
let openSheet: Open | null = null

/** 开发者模式「加载已解压的插件」：选文件夹，清单读得过就弹装插件那一张，读不过说哪里不对 */
export async function loadUnpackedPlugin(): Promise<void> {
  try {
    const r = await window.cnPluginSpec.pickFolder()
    if (!r) return
    if ('errors' in r) {
      showToast({ key: 'plugin-install', tone: 'warn', text: tNow('无法加载插件：{why}', { why: r.errors[0] ?? '' }), nonce: Date.now(), testId: 'plugin-install-error' })
      return
    }
    openInstallSheet(r)
  } catch (e) {
    showToast({ key: 'plugin-install', tone: 'warn', text: errText(e), nonce: Date.now() })
  }
}

/** 弹装插件那一张（「加载已解压的插件」、插件页「发现」里点「安装」都走这里） */
export function openInstallSheet(p: InstallPreview) {
  openSheet?.(p)
}

/** 插件页「发现」里点自带插件的「安装」：主进程按插件目录给装插件那一张 */
export async function installBuiltin(id: string): Promise<void> {
  try {
    openInstallSheet(await window.cnPluginSpec.previewBuiltin(id))
  } catch (e) {
    showToast({ key: 'plugin-install', tone: 'warn', text: errText(e), nonce: Date.now() })
  }
}

export function InstallDialog() {
  const t = useT()
  const [p, setP] = useState<InstallPreview | null>(null)
  const [trust, setTrust] = useState(false)
  const [busy, setBusy] = useState(false)
  const add = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    openSheet = (x) => {
      setTrust(false)
      setP(x)
    }
    return () => void (openSheet = null)
  }, [])
  useEffect(() => {
    if (p && !p.trusted) add.current?.focus()
  }, [p])
  if (!p) return null
  const close = () => setP(null)
  const ok = !busy && (!p.trusted || trust)
  const install = async () => {
    setBusy(true)
    try {
      const row = await window.cnPluginSpec.install(p.token, trust)
      setRows(await window.cnPluginSpec.rows())
      // 自带插件在「发现」里点的是「安装」：说「已安装」
      const text = p.builtin ? tNow('已安装「{name}」', { name: tNow(row.name) }) : tNow('已添加「{name}」', { name: row.name })
      showToast({ key: 'plugin-install', tone: 'ok', text, nonce: Date.now(), testId: 'plugin-installed' })
      close()
    } catch (e) {
      showToast({ key: 'plugin-install', tone: 'warn', text: errText(e), nonce: Date.now() })
    } finally {
      setBusy(false)
    }
  }
  const title = t('添加「{name}」？', { name: p.name })
  return (
    <div className="trash-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="pls-dlg" role="dialog" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), close())}>
        <div className="pls-top">
          <SheetIcon p={p} />
          <div>
            <b>{title}</b>
            <span className="s">
              {p.version} · {p.from}
            </span>
          </div>
        </div>
        {p.trusted ? (
          <div className="pls-trust" data-part="trusted">
            <div className="h">
              <Codicon name="warning" size={16} />
              {t('在画布笔记里面运行')}
            </div>
            <p>{t('它和画布笔记在同一处运行，不受两组能力的限制：能读写你所有笔记和本机文件、能联网、能改编辑器和界面。它卡住时，整个画布笔记会跟着卡住。')}</p>
            {p.runReason && <p>{p.runReason}</p>}
            <label>
              <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.currentTarget.checked)} />
              {t('我信任这个插件的作者')}
            </label>
          </div>
        ) : (
          <>
            <Group icon="globe" title={t('能动网页')} none={t('不动网页')} rows={p.web?.map((l) => ({ text: l.text, red: l.all })) ?? null} />
            <Group icon="note" title={t('能动画布笔记')} none={t('不动画布笔记')} rows={p.canvas?.map((l) => ({ text: l.text, tag: l.atUse ? t('使用时询问') : undefined })) ?? null} />
          </>
        )}
        <div className="pls-foot">
          <button type="button" className="btn" onClick={close}>
            {t('取消')}
          </button>
          <button type="button" ref={add} className="btn btn-primary" disabled={!ok} onClick={() => void install()}>
            {t('添加插件')}
          </button>
        </div>
      </div>
    </div>
  )
}

function SheetIcon({ p }: { p: InstallPreview }) {
  const Logo = p.builtin ? pluginLogo(p.builtin) : null
  if (Logo)
    return (
      <span className="pls-logo">
        <Logo size={40} />
      </span>
    )
  if (p.icon) return <img src={p.icon} width={40} height={40} alt="" />
  return (
    <span className="pls-noicon">
      <Codicon name="extensions" size={22} />
    </span>
  )
}

function Group(props: { icon: 'globe' | 'note'; title: string; none: string; rows: { text: string; red?: boolean; tag?: string }[] | null }) {
  if (!props.rows)
    return (
      <div className="pls-grp off" role="group" aria-label={props.none}>
        <div className="h">
          <Codicon name={props.icon} size={16} />
          {props.none}
        </div>
      </div>
    )
  return (
    <div className="pls-grp" role="group" aria-label={props.title}>
      <div className="h">
        <Codicon name={props.icon} size={16} />
        {props.title}
      </div>
      <ul>
        {props.rows.map((r) => (
          <li key={r.text} className={r.red ? 'red' : undefined}>
            {r.text}
            {r.tag && <span className="tag">{r.tag}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 用的那一刻问一句：「「网页高亮」要改写《第 3 讲》」，拒绝 / 允许（esc、点框外算拒绝） */
export function AskDialog() {
  const t = useT()
  const [ask, setAsk] = useState<PluginAsk | null>(null)
  useEffect(() => ipcOn(window.cnPluginSpec.onAsk, 'cnPluginSpec.onAsk')(setAsk), [])
  if (!ask) return null
  const answer = (allow: boolean) => {
    window.cnPluginSpec.answer(ask.reqId, allow)
    setAsk(null)
  }
  return <PermissionsDialog key={ask.reqId} title={ask.text} lines={[]} no={t('拒绝', { ctx: '等点头' })} yes={t('允许')} onAnswer={answer} />
}
