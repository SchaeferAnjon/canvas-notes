/**
 * 右侧图标栏自己选显示哪几格（2026-11-27 用户选「右图标栏」方案二「右键就地改」，照 VS Code 左边那条栏）：
 * 右键图标栏出这份勾选菜单：头上加粗的「右侧图标栏」（偏好「菜单标题加粗」，和面板标题一样粗），每格一行，打勾的显示、点一下切换，
 * 平时淡着的几格右边灰字写什么时候能用；下面「隐藏「X」」（右键点着的那一格）、「恢复默认」。
 * 设置 › 外观「右侧图标栏」是同一张表（RightBarTable），两边改的是同一份 appearance.rightBar（shared/right-bar.ts）。
 * 按住图标拖着换位置走 ActivityBar 自己的拖着排（和左边摘出来的文件夹同一套）。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { Toggle } from '@cn/design/settings'
import { useState } from 'react'
import { useT } from '../i18n'
import { arrangeRight, isDefaultRight, moveRight, type RightBar, toggleRight } from '../../shared/right-bar'
import { Popover } from './Shell'

/** 右侧图标栏能放的一格：菜单、设置里那张表都照它画 */
export interface RightCell {
  id: string
  /** 短名字（大纲、相关…） */
  name: string
  icon: CodiconName
  /** 插件自己画的图标 */
  glyph?: React.ReactNode
  /** 右边灰字：平时淡着的格子什么时候能用、插件 */
  note?: string
  /** 「笔记」一直在最上面（右图标栏方向 A）：能藏，不跟别的一起排 */
  fixed?: boolean
}

/** 现在的先后（含藏起来的）：固定的在前，其余按用户排的 */
export const rightOrder = (cells: readonly RightCell[], cfg: RightBar): RightCell[] => [...cells.filter((c) => c.fixed), ...arrangeRight(cells.filter((c) => !c.fixed), cfg)]

export function RightBarMenu(props: { anchor: HTMLElement; cells: RightCell[]; cfg: RightBar; at: string | null; onChange(cfg: RightBar): void; onClose(): void }) {
  const t = useT()
  const cells = rightOrder(props.cells, props.cfg)
  const at = props.cells.find((c) => c.id === props.at)
  const pick = (cfg: RightBar) => (props.onChange(cfg), props.onClose())
  return (
    <Popover anchor={props.anchor} label={t('右侧图标栏')} className="pop12 rbar-menu" onClose={props.onClose}>
      <div className="mh">{t('右侧图标栏')}</div>
      <div role="menu" aria-label={t('右侧图标栏')}>
        {cells.map((c) => {
          const on = !props.cfg.hidden.includes(c.id)
          return (
            <button key={c.id} className={'mi' + (on ? '' : ' off')} role="menuitemcheckbox" aria-checked={on} onClick={() => pick(toggleRight(props.cfg, c.id, !on))}>
              <span className="ck">{on && <Codicon name="check" size={12} />}</span>
              {c.glyph ?? <Codicon name={c.icon} size={14} />}
              <span className="truncate">{c.name}</span>
              {c.note && <span className="r">{c.note}</span>}
            </button>
          )
        })}
        <div className="ms" />
        {at && !props.cfg.hidden.includes(at.id) && (
          <button className="mi" role="menuitem" onClick={() => pick(toggleRight(props.cfg, at.id, false))}>
            <span className="ck" />
            <Codicon name="eye-closed" size={14} />
            <span className="truncate">{t('隐藏「{name}」', { name: at.name })}</span>
          </button>
        )}
        <button className="mi" role="menuitem" disabled={isDefaultRight(props.cfg)} onClick={() => pick({ order: [], hidden: [] })}>
          <span className="ck" />
          <Codicon name="discard" size={14} />
          <span className="truncate">{t('恢复默认')}</span>
        </button>
      </div>
    </Popover>
  )
}

/** 设置 › 外观「右侧图标栏」：每格一行（把手 · 图标 · 名字 · 灰字 · 开关），按住把手上下拖换先后；「笔记」固定在最上面没有把手 */
export function RightBarTable(props: { cells: RightCell[]; cfg: RightBar; onChange(cfg: RightBar): void }) {
  const t = useT()
  const cells = rightOrder(props.cells, props.cfg)
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<{ id: string | null } | null>(null)
  const movable = cells.filter((c) => !c.fixed).map((c) => c.id)
  const drop = () => {
    if (drag && over) props.onChange(moveRight(props.cfg, movable, drag, over.id))
    setDrag(null)
    setOver(null)
  }
  return (
    <div className="rb-table" role="list" aria-label={t('右侧图标栏')} data-row="rightBar" onDragEnd={() => (setDrag(null), setOver(null))}>
      {cells.map((c) => {
        const on = !props.cfg.hidden.includes(c.id)
        return (
          <div
            key={c.id}
            role="listitem"
            className={'rb-row' + (drag === c.id ? ' dragging' : '') + (over && over.id === c.id && drag !== c.id ? ' over' : '')}
            data-cell={c.id}
            draggable={!c.fixed}
            onDragStart={(e) => (setDrag(c.id), (e.dataTransfer.effectAllowed = 'move'), e.dataTransfer.setData('text/plain', c.id))}
            onDragOver={(e) => {
              if (!drag || c.fixed) return
              e.preventDefault()
              // 指针在这一行的下半：放到下一行前面
              const r = e.currentTarget.getBoundingClientRect()
              const i = movable.indexOf(c.id)
              const id = e.clientY > r.top + r.height / 2 ? (movable[i + 1] ?? null) : c.id
              if (over?.id !== id) setOver({ id })
            }}
            onDrop={(e) => (e.preventDefault(), drop())}
          >
            <span className={'g' + (c.fixed ? ' off' : '')} aria-hidden>
              <Codicon name="gripper" size={14} />
            </span>
            <span className="ic">{c.glyph ?? <Codicon name={c.icon} size={16} />}</span>
            <span className="nm">{c.name}</span>
            {c.note && <span className="d truncate">{c.note}</span>}
            <span className="sp" />
            <Toggle on={on} label={t('显示「{name}」', { name: c.name })} onChange={(v) => props.onChange(toggleRight(props.cfg, c.id, v))} />
          </div>
        )
      })}
      {/* 拖到最后一行下面：放到最后 */}
      {drag && (
        <div className={'rb-end' + (over && over.id === null ? ' over' : '')} onDragOver={(e) => (e.preventDefault(), over?.id !== null && setOver({ id: null }))} onDrop={(e) => (e.preventDefault(), drop())} />
      )}
    </div>
  )
}
