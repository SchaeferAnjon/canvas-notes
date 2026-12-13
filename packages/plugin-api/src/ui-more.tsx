/**
 * 插件设置整页里几样插件都一样的部件（A 线，task-ubzwo），从 '@cn/plugin-api/ui' 拿：
 * - SitesRow：网站名单那一行（视频「自动显示视频条的网站」、翻译「总是翻译的网站」）：说明里列前几个，「编辑…」展开名单，一行一个，× 移除，最下面一格添加；
 * - useKeyRows：快捷键那几行，和 设置 › 快捷键 同一个录键按钮（能改、撞了说撞了谁）；row 是 设置 › 快捷键 里那一行的 id（命令表里的是 k-cmd-<命令 id>）；
 * - PermGroup：「权限」一组，插件的每一条能力和拿来做什么（desc 的键是能力，值是中文原句）；
 * - AboutGroup：「关于」一组，版本（随画布笔记）、重置设置。
 * SitesRow 就写在这里；另外三样要用软件里面的东西（快捷键表、权限名、版本号），软件启动时用 bindAppUi 登记进来，插件照常当组件、hook 用。
 * 样式在软件的 plugins.css（.vts-sites）里，和软件自己的设置页同一套。
 */
import { Codicon } from '@cn/design'
import { composing } from '@cn/design/ime'
import { Row } from '@cn/design/settings'
import { type ComponentType, type ReactNode, useState } from 'react'
import type { PluginInfoView } from './app'

function SiteList(props: { label: string; sites: string[]; onChange(next: string[]): void }) {
  const [q, setQ] = useState('')
  const add = () => {
    const s = q.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').toLowerCase()
    if (!/^[a-z0-9.-]+\.[a-z0-9-]+$|^localhost$|^\d+\.\d+\.\d+\.\d+$/.test(s)) return
    if (!props.sites.includes(s)) props.onChange([...props.sites, s])
    setQ('')
  }
  return (
    <div className="vts-sites" role="list" aria-label={props.label}>
      {props.sites.map((s) => (
        <div key={s} className="vts-site" role="listitem">
          <Codicon name="globe" size={14} />
          <span className="truncate">{s}</span>
          <button type="button" className="iconbtn" aria-label={`移除 ${s}`} data-tip="移除" onClick={() => props.onChange(props.sites.filter((x) => x !== s))}>
            <Codicon name="close" size={12} />
          </button>
        </div>
      ))}
      <div className="vts-site add">
        <Codicon name="add" size={14} />
        <input value={q} placeholder="添加网站，比如 example.com" aria-label={`${props.label}：添加网站`} onChange={(e) => setQ(e.currentTarget.value)} onKeyDown={(e) => !composing(e) && e.key === 'Enter' && add()} />
        <button type="button" className="sa-btn" disabled={!q.trim()} onClick={add}>
          添加
        </button>
      </div>
    </div>
  )
}

/** 网站名单那一行：说明里列前几个，「编辑…」展开名单 */
export function SitesRow(props: { id: string; label: string; sites: string[]; onChange(next: string[]): void }) {
  const [open, setOpen] = useState(false)
  const shown = props.sites.slice(0, 3).join(' · ') + (props.sites.length > 3 ? ` 等 ${props.sites.length} 个` : '')
  return (
    <Row id={props.id} label={props.label} desc={props.sites.length ? shown : '无'} more={open ? <SiteList label={props.label} sites={props.sites} onChange={props.onChange} /> : undefined}>
      <button type="button" className="sa-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '完成' : '编辑…'}
      </button>
    </Row>
  )
}

export interface PermGroupProps {
  /** 设置页拿到的 info（软件给的那一份带着插件的权限） */
  info: PluginInfoView
  /** 每一条权限拿来做什么（中文原句，画的时候翻） */
  desc: Partial<Record<string, string>>
}

export interface AboutGroupProps {
  /** 插件编号（每一行的 id 前缀） */
  id: string
  /** 重置以后什么不受影响 */
  resetDesc?: string
  /** 没有自己设置可重置的插件不给，那一行不画 */
  onReset?(): void
  /** 版本下面多出来的几行 */
  children?: ReactNode
}

/** 软件交进来的那几样 */
export interface AppUi {
  useKeyRows(prefix?: string): (row: string, desc?: string) => ReactNode
  PermGroup: ComponentType<PermGroupProps>
  AboutGroup: ComponentType<AboutGroupProps>
  /** 插件登记的一段提示词（清单 canvas_notes.prompts）：和设置 › 个性化的详情页同一张表、同一个文件（看、改、关、恢复默认、和默认比较） */
  PromptPane: ComponentType<{ id: string }>
}

let ui: AppUi | null = null

/** 软件启动时登记（插件不调） */
export function bindAppUi(x: AppUi) {
  ui = x
}

function need(): AppUi {
  if (!ui) throw new Error('画布笔记还没登记设置页部件（bindAppUi）')
  return ui
}

/** 快捷键那几行：返回 (row, desc?) => 那一行；这一行在 设置 › 快捷键 里没有时是 null。prefix 是每一行 data-row 的前缀（默认 vt） */
export const useKeyRows = (prefix?: string) => need().useKeyRows(prefix)

export function PermGroup(props: PermGroupProps) {
  const C = need().PermGroup
  return <C {...props} />
}

export function AboutGroup(props: AboutGroupProps) {
  const C = need().AboutGroup
  return <C {...props} />
}

/** 插件登记的一段提示词那一页（id 写「<插件 id>:<清单里的 id>」，比如 course-notes:spec） */
export function PromptPane(props: { id: string }) {
  const C = need().PromptPane
  return <C {...props} />
}
