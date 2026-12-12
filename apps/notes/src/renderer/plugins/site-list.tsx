/**
 * 插件设置整页里的网站名单（视频「自动显示视频条的网站」、翻译「总是翻译的网站」共用，task-0cdg7 从「视频和翻译」拆出来时挪到这里）：
 * 说明里列前几个，「编辑…」展开名单，一行一个，× 移除；最下面一格添加。样式在 plugins.css 的 .vts-sites
 */
import { Codicon } from '@cn/design'
import { Row } from '@cn/design/settings'
import { useState } from 'react'
import { composing } from '../ime'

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

/** 名单那一行：说明里列前几个，「编辑…」展开名单 */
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
