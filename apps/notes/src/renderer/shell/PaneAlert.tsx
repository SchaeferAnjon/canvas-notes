/**
 * 出错挡住某一篇的（偏好「提示按四类放」的「出错挡住某处的」，task-vv9nd）：外面改了正在改的同一段、外面那版存成了冲突副本，
 * 原文件写不进去另存成了一篇，哪都写不进去、字只在内存里。就在那一篇（文档、白板、自由白板）顶上一条，不弹在角落、不自己消失，
 * 点 × 或那颗按钮才走。样子同「梦游可视化」那一条细条（dream/VizBar.tsx 的 .vz-bar），警告是黄底、出错是红底。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { showToast } from '@cn/design/toast'
import { useEffect, useSyncExternalStore } from 'react'
import { t } from '../../shared/i18n'
import '../dream/viz-cards.css'

export interface PaneAlert {
  text: string
  tone: 'warn' | 'error'
  act?: { label: string; icon: CodiconName; run(): void }
}

let alerts = new Map<string, PaneAlert>()
const subs = new Set<() => void>()
/** 开着的那几篇（顶上那一条挂着的）：数着，同一篇开在两格里算两次 */
const shown = new Map<string, number>()

/**
 * 在这一篇顶上说一句（同一篇只留最新的一句）；null 收起。
 * 这一篇没开着（⌘W 关标签时存盘才撞上冲突）：顶上那一条没人看得见，改成一条警告提示（弹在当前栏，停 10 秒），话不丢
 */
export function paneAlert(path: string, a: PaneAlert | null) {
  // 这一篇刚要开（写不进去另存，标签刚换到另存的那篇）：等它挂上再看，还没开着才改成提示
  if (a && !shown.get(path)) return void setTimeout(() => (shown.get(path) ? put(path, a) : toastInstead(path, a)), 300)
  put(path, a)
}

const toastInstead = (path: string, a: PaneAlert) =>
  showToast({ key: `pane-alert:${path}`, tone: a.tone === 'error' ? 'error' : 'warn', text: a.text, testId: 'pane-alert-toast', ms: 10_000, ...(a.act ? { actions: [{ label: a.act.label, icon: a.act.icon, run: a.act.run }] } : {}) })

function put(path: string, a: PaneAlert | null) {
  alerts = new Map(alerts)
  if (a) alerts.set(path, a)
  else alerts.delete(path)
  for (const f of subs) f()
}

const useAlerts = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => alerts,
  )

export function PaneAlertBar(props: { path: string }) {
  const a = useAlerts().get(props.path)
  useEffect(() => {
    shown.set(props.path, (shown.get(props.path) ?? 0) + 1)
    return () => {
      const n = (shown.get(props.path) ?? 1) - 1
      if (n > 0) shown.set(props.path, n)
      else {
        shown.delete(props.path)
        // 标签关了（关的那一刻存盘才撞上的也算）：那一条收起，话改成一条提示说出来，不丢
        const left = alerts.get(props.path)
        if (left) {
          put(props.path, null)
          toastInstead(props.path, left)
        }
      }
    }
  }, [props.path])
  if (!a) return null
  return (
    <div className={'vz-bar pa-bar'} data-tone={a.tone} role="alert" data-testid="pane-alert">
      <Codicon name={a.tone === 'error' ? 'error' : 'warning'} size={14} className="ic" />
      <span className="t" data-testid="pane-alert-text">
        {a.text}
      </span>
      <span className="sp" />
      {a.act && (
        <button className="btn btn-sm" onClick={() => (paneAlert(props.path, null), a.act!.run())}>
          <Codicon name={a.act.icon} size={14} />
          {a.act.label}
        </button>
      )}
      <button className="iconbtn" aria-label={t('关闭')} data-tip={t('关闭')} data-side="below" onClick={() => paneAlert(props.path, null)}>
        <Codicon name="close" size={14} />
      </button>
    </div>
  )
}
