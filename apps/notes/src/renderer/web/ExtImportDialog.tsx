/**
 * 「从 Chrome 导入」先勾选（task-hvl0d，用户：「一导入之后就变得非常卡……可以选择哪些插件要导入」）：选好 Chrome 用户后弹这一张清单，
 * 每个插件一行：勾、图标、名字、已导入、能不能用（插件面板同一句，verdictOfRow）、估的资源占用（shared/ext-weight.ts，悬停看理由）。
 * 默认只勾能用、资源占用低的；导入过的照它现在开没开勾（再导入不把关掉的又打开）。底下「取消」「导入 N 个」，只导入勾了的。
 * 照 Chrome「导入书签和设置」和 macOS 的勾选清单：上面一行全选（有的勾有的没勾时是横线）。
 * 样子同清理附件的确认框（trash.css 的 .trash-dlg、.clean-*），挂在软件窗口那一层（不在插件面板里：面板有毛玻璃，里面的 fixed 会被它框住）；插件面板的「点外面收起」认它是后开的那一层，点在框里不收面板。
 */
import { Codicon } from '@cn/design'
import { useDismiss } from '@cn/design/dismiss'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { verdictOfRow } from '../../shared/extension-apis'
import { type ExtWeight, pickedByDefault } from '../../shared/ext-weight'
import type { ChromeExtensionCandidate } from '../../shared/web-api'
import { errText } from '../WebPanel'
import '../trash.css'
import './ext-import.css'

/** 资源占用三档的字（插件面板、清单同一套） */
export const WEIGHT_TEXT: Record<ExtWeight, string> = { low: '低', mid: '中', high: '高' }

/** 资源占用那一格：三格小条（亮几格是几档）+ 低 / 中 / 高，悬停看理由 */
export function WeightMeter(props: { weight: ExtWeight; why: string[]; name: string }) {
  const n = props.weight === 'high' ? 3 : props.weight === 'mid' ? 2 : 1
  // 悬停提示一行一条理由（Shell 的悬停提示按换行分段）
  const head = `资源占用${WEIGHT_TEXT[props.weight]}`
  return (
    <span className={'ext-weight ' + props.weight} data-tip={[head, ...props.why].join('\n')} data-side="left" aria-label={`${props.name} ${head}${props.why.length ? `：${props.why.join('；')}` : ''}`} data-testid="ext-weight">
      <span className="bars" aria-hidden>
        {[1, 2, 3].map((i) => (
          <i key={i} className={i <= n ? 'on' : undefined} />
        ))}
      </span>
      {WEIGHT_TEXT[props.weight]}
    </span>
  )
}

export function ExtImportDialog(props: { profileId: string; profileName: string; onImport(ids: string[]): void; onCancel(): void; onNotice(t: string): void }) {
  const [rows, setRows] = useState<ChromeExtensionCandidate[] | null>(null)
  const [on, setOn] = useState<Set<string>>(() => new Set())
  const scrim = useRef<HTMLDivElement>(null)
  const ok = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let alive = true
    window.cnWeb.chromeExtensions(props.profileId).then(
      (l) => {
        if (!alive) return
        if (!l.length) {
          props.onNotice(`Chrome「${props.profileName}」未安装扩展程序`)
          return props.onCancel()
        }
        setRows(l)
        setOn(new Set(l.filter(pickedByDefault).map((c) => c.id)))
      },
      (e) => {
        props.onNotice(errText(e))
        props.onCancel()
      },
    )
    return () => {
      alive = false
    }
  }, [])
  useEffect(() => {
    if (rows) ok.current?.focus()
  }, [rows])
  // Esc 取消（最上面一层，插件面板不跟着收）；点框外的暗底取消，面板留着（暗底算这一层里面）；窗口失焦不收（照对话框）
  useDismiss(true, [scrim], () => props.onCancel(), { blur: false })
  const ids = useMemo(() => rows?.filter((c) => on.has(c.id)).map((c) => c.id) ?? [], [rows, on])
  // 导入过的这次改了勾（关掉 / 打开）也算有事做
  const changed = !!rows?.some((c) => c.imported && c.imported.enabled !== on.has(c.id))
  const all = !!rows && ids.length === rows.length
  const toggle = (id: string) =>
    setOn((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const title = '从 Chrome 导入扩展程序'
  return createPortal(
    <div ref={scrim} className="trash-scrim ext-imp-scrim" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()}>
      <div className="trash-dlg clean-dlg ext-imp-dlg" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <p className="sub">Chrome 用户「{props.profileName}」</p>
        {!rows ? (
          <p className="ext-imp-wait">
            <Codicon name="loading" size={14} className="spin" />
            正在读取
          </p>
        ) : (
          <>
            <div className="clean-head">
              <label className="clean-all">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = !all && ids.length > 0
                  }}
                  onChange={() => setOn(all ? new Set() : new Set(rows.map((c) => c.id)))}
                />
                <span>全选</span>
              </label>
              <span className="ext-imp-col">资源占用</span>
            </div>
            <ul className="clean-list ext-imp-list" aria-label="Chrome 扩展程序">
              {rows.map((c) => {
                const v = verdictOfRow(c)
                return (
                  <li key={c.id}>
                    <label className="clean-row ext-imp-row" title={`${c.name} ${c.version}`}>
                      <input type="checkbox" aria-label={c.name} checked={on.has(c.id)} onChange={() => toggle(c.id)} />
                      {c.icon ? <img className="ext-imp-icon" src={c.icon} alt="" draggable={false} /> : <Codicon name="extensions" size={20} className="ext-imp-icon none" />}
                      <span className="clean-tx">
                        <span className="ext-imp-name">
                          <span className="t1">{c.name}</span>
                          {c.imported && <span className="ext-tag">已导入</span>}
                          {!c.imported && c.disabledInChrome && <span className="ext-tag">Chrome 中已停用</span>}
                        </span>
                        <span className={'ext-imp-verdict ' + v.tone} data-testid="verdict">
                          {v.text}
                        </span>
                      </span>
                      <WeightMeter weight={c.weight} why={c.weightWhy} name={c.name} />
                    </label>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <div className="act">
          <button className="btn btn-sm" onClick={() => props.onCancel()}>
            取消
          </button>
          <button className="btn btn-primary btn-sm" ref={ok} disabled={!rows || (!ids.length && !changed)} onClick={() => props.onImport(ids)}>
            <Codicon name="desktop-download" size={14} />
            导入 {ids.length} 个
          </button>
        </div>
      </div>
    </div>,
    // 挂在软件窗口那一层（.win，position: fixed 自成一层）里，不挂 body：悬停提示（Shell 的 Tooltips）也在这一层，暗底比它低一档，提示才盖得住框
    document.querySelector('.win') ?? document.body,
  )
}
