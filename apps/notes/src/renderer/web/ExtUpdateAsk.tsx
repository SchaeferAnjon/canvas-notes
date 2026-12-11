/**
 * 插件面板那一行：新版本要的权限比现在多、等用户确认的更新（main/web/ext-update.ts，照 Chrome 判权限变多）。
 * 「新版本需要更多权限」+「查看」：弹框列出多了哪几项（照 Chrome 的权限说法），「接受」换上新版本，「取消」留现在的版本、这一版不再问。
 * 面板打开时取一次等确认的列表（几行共用），面板开着时又有一个等确认的（主进程说一声）再取，每行只看自己那个插件。
 */
import { useEffect, useState } from 'react'
import { t } from '../../shared/i18n'
import type { ExtUpdateApproval } from '../../shared/web-api'
import { ipcOn } from '../crash/ipc'
import { errText } from '../WebPanel'
import { PermissionsDialog } from './ExtPermissionDialog'
import './ext-update.css'

/** 这一次打开面板取到的列表（几行共用一次）；答过一个就重取 */
let shared: Promise<ExtUpdateApproval[]> | null = null
const subs = new Set<() => void>()
let offMain: (() => void) | null = null
function refresh() {
  shared = window.cnWeb.extUpdateApprovals()
  for (const f of subs) f()
}

export function ExtUpdateAsk(props: { id: string; onDone(): void; onNotice(t: string): void }) {
  const [ask, setAsk] = useState<ExtUpdateApproval | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let alive = true
    const load = () =>
      void shared!.then(
        (list) => alive && setAsk(list.find((x) => x.id === props.id) ?? null),
        (e: unknown) => props.onNotice(errText(e)),
      )
    subs.add(load)
    // 面板刚打开（第一行挂上）时取一次，开着时听主进程
    if (subs.size === 1 || !shared) {
      offMain ??= ipcOn(window.cnWeb.onExtUpdateApprovals, 'cnWeb.onExtUpdateApprovals')(refresh)
      refresh()
    } else load()
    return () => {
      alive = false
      subs.delete(load)
      if (!subs.size) (shared = null), offMain?.(), (offMain = null)
    }
  }, [props.id])
  if (!ask) return null
  const answer = async (ok: boolean) => {
    setOpen(false)
    try {
      if (ok) {
        const r = await window.cnWeb.acceptExtUpdate(ask.id)
        props.onNotice(r === 'waiting' ? t('「{name}」正在使用，关闭后更新到 {v}', { name: ask.name, v: ask.to }) : t('已更新「{name}」到 {v}', { name: ask.name, v: ask.to }))
      } else await window.cnWeb.declineExtUpdate(ask.id)
    } catch (e) {
      props.onNotice(errText(e))
    }
    refresh()
    props.onDone()
  }
  return (
    <span className="wext-upd" data-testid="ext-update-ask">
      <span className="tx">{t('新版本需要更多权限')}</span>
      <button className="btn btn-ghost btn-sm" aria-label={t('查看 {name} 新版本需要的权限', { name: ask.name })} onClick={() => setOpen(true)}>
        {t('查看')}
      </button>
      {open && (
        <PermissionsDialog
          title={t('「{name}」{v} 需要以下新权限', { name: ask.name, v: ask.to })}
          lines={ask.added}
          no={t('取消')}
          yes={t('接受权限')}
          onAnswer={(ok) => void answer(ok)}
        />
      )}
    </span>
  )
}
