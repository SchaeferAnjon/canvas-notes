/**
 * 插件运行中要可选权限（chrome.permissions.request）时问用户（照 Chrome「请求获得以下权限」那个框；main/web/ext-api/permissions.ts）：
 * 写清哪个插件、要哪几项，「拒绝」「允许」。样子同删笔记的确认框（trash.css 的 .trash-dlg）。esc、点框外都算拒绝。
 * 同时来几个时主进程排队，一次只来一个。答了记住，插件面板（ExtensionsPanel）里能移除、撤销。
 * 框本身（PermissionsDialog）插件更新要更多权限时也用（ExtUpdateAsk.tsx），照插件规范装的插件改写笔记前问一句也用（plugins/spec/InstallDialog.tsx，只有标题、没有列表）。
 */
import { useEffect, useRef, useState } from 'react'
import type { ExtPermissionAsk } from '../../shared/web-api'
import { ipcOn } from '../crash/ipc'
import '../trash.css'

/** 列出几项权限、问用户的框：esc、点框外算 onAnswer(false) */
export function PermissionsDialog(props: { title: string; lines: string[]; no: string; yes: string; onAnswer(ok: boolean): void }) {
  const ok = useRef<HTMLButtonElement>(null)
  useEffect(() => ok.current?.focus(), [])
  return (
    <div className="trash-scrim" onMouseDown={(e) => e.target === e.currentTarget && props.onAnswer(false)}>
      <div className="trash-dlg ext-perm-dlg" role="alertdialog" aria-label={props.title} onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), props.onAnswer(false))}>
        <h3>{props.title}</h3>
        {props.lines.length > 0 && (
          <ul className="ext-perm-list">
            {props.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        <div className="act">
          <button className="btn btn-sm" onClick={() => props.onAnswer(false)}>
            {props.no}
          </button>
          <button className="btn btn-primary btn-sm" ref={ok} onClick={() => props.onAnswer(true)}>
            {props.yes}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ExtPermissionDialog() {
  const [ask, setAsk] = useState<ExtPermissionAsk | null>(null)
  useEffect(() => ipcOn(window.cnWeb.onExtPermissionAsk, 'cnWeb.onExtPermissionAsk')(setAsk), [])
  if (!ask) return null
  const answer = (allow: boolean) => {
    window.cnWeb.answerExtPermission(ask.reqId, allow)
    setAsk(null)
  }
  return <PermissionsDialog key={ask.reqId} title={`「${ask.name}」请求以下权限`} lines={ask.lines} no="拒绝" yes="允许" onAnswer={answer} />
}
