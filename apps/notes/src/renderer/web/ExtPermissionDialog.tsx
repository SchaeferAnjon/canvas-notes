/**
 * 插件运行中要可选权限（chrome.permissions.request）时问用户（照 Chrome「请求获得以下权限」那个框；main/web/ext-api/permissions.ts）：
 * 写清哪个插件、要哪几项，「拒绝」「允许」。样子同删笔记的确认框（trash.css 的 .trash-dlg）。esc、点框外都算拒绝。
 * 同时来几个时主进程排队，一次只来一个。答了记住，插件面板（ExtensionsPanel）里能移除、撤销。
 */
import { useEffect, useRef, useState } from 'react'
import type { ExtPermissionAsk } from '../../shared/web-api'
import { ipcOn } from '../crash/ipc'
import '../trash.css'

export function ExtPermissionDialog() {
  const [ask, setAsk] = useState<ExtPermissionAsk | null>(null)
  const ok = useRef<HTMLButtonElement>(null)
  useEffect(() => ipcOn(window.cnWeb.onExtPermissionAsk, 'cnWeb.onExtPermissionAsk')(setAsk), [])
  useEffect(() => ok.current?.focus(), [ask])
  if (!ask) return null
  const answer = (allow: boolean) => {
    window.cnWeb.answerExtPermission(ask.reqId, allow)
    setAsk(null)
  }
  const title = `「${ask.name}」请求以下权限`
  return (
    <div className="trash-scrim" onMouseDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div className="trash-dlg ext-perm-dlg" role="alertdialog" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), answer(false))}>
        <h3>{title}</h3>
        <ul className="ext-perm-list">
          {ask.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <div className="act">
          <button className="btn btn-sm" onClick={() => answer(false)}>
            拒绝
          </button>
          <button className="btn btn-primary btn-sm" ref={ok} onClick={() => answer(true)}>
            允许
          </button>
        </div>
      </div>
    </div>
  )
}
