/**
 * 梦游报告顶上的可视化（task-o45xb）：可视化不再是收件箱中段一行字，排在最上面，一张一张卡。
 * 卡上：缩略图（那份 HTML 本身缩小画，不能点进去拖）、标题、一句为什么做（哪份 PDF 第几页、问了几轮、几次还是不懂）、
 * 「打开 · 丢掉 · 收下」（收不收那一套 ChangeBar，和中间条目头同一组按钮）。
 * 打开 = 整页开那份 HTML（没收下的是梦游分支上那份）；收下 = 留在原处、嵌进那篇读 PDF 笔记那一页那一段（梦游收下那条路）；
 * 丢掉 = HTML 移到废纸篓（dreamVizTrash，「最近删除」里能恢复）。点卡片别处：中间开这一条的对照（同收件箱的一行）。
 */
import { Codicon } from '@cn/design'
import { ChangeBar } from '@cn/ai-chat/answer-bar'
import { useEffect, useRef } from 'react'
import { t } from '../../shared/i18n'
import { titleOf } from '../../shared/layout'
import { followTheme, HTML_SANDBOX, themeUrl, vaultUrl } from '../reading/html-frame'
import { actOn, openDream, useDreamNav } from './nav'
import { GroupSym } from './sym'
import { openViz, useViz, type Viz } from './viz-new'
import './viz-cards.css'

/** 一句为什么做：「第3讲 线性映射 · 第 5 页 · 问 3 轮 · 仍未懂 1 次」；旧报告没有 vizSrc 用 AI 那一句 */
export function vizWhy(v: Viz): string {
  const s = v.item.vizSrc
  if (!s) return v.item.say ?? v.item.why.split(/[。；]/)[0] ?? ''
  return [titleOf(s.path).replace(/\.pdf$/i, ''), t('第 {n} 页', { n: s.page }), t('问 {n} 轮', { n: s.rounds }), ...(s.again ? [t('仍未懂 {n} 次', { n: s.again })] : [])].join(' · ')
}

/** 缩略图：那份 HTML 在沙箱里缩到卡片宽画（四倍大排好再缩成四分之一），跟着软件的主题换颜色 */
export function VizThumb(props: { v: Viz; className?: string }) {
  const ref = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const f = ref.current
    return f ? followTheme(f) : undefined
  }, [])
  return (
    <span className={'vz-thumb' + (props.className ? ' ' + props.className : '')} aria-hidden="true">
      <iframe ref={ref} tabIndex={-1} sandbox={HTML_SANDBOX} title={props.v.item.title} src={themeUrl(vaultUrl(props.v.html, props.v.pending ? 'dream' : 'vault'))} />
    </span>
  )
}

export function VizCards(props: { busy: boolean }) {
  const { all, fresh, report } = useViz()
  const cur = useDreamNav().cur
  const list = all.filter((v) => v.pending)
  if (!list.length) return null
  const isNew = new Set(fresh.map((v) => v.item.id))
  return (
    <section className="vz-cards" data-testid="dream-viz-cards">
      <div className="dr-grp" data-testid="dream-group">
        <GroupSym g="viz" />
        {t('可视化')}
        <span className="num">· {list.length}</span>
      </div>
      {list.map((v) => (
        <div key={v.item.id} className={'vz-card' + (v.item.id === cur ? ' on' : '')} data-testid="dream-viz-card" data-id={v.item.id}>
          {/* 卡片就是收件箱里的这一条（同 Row 的 dream-item：中间开着它时 .on，J / K、收下后往下走都认它） */}
          <button className={'vz-open' + (v.item.id === cur ? ' on' : '')} aria-label={v.item.title} data-testid="dream-item" data-group="viz" data-id={v.item.id} onClick={() => openDream(v.item.id)}>
            <VizThumb v={v} />
            <span className="vz-t">
              <span className="t">{v.item.title}</span>
              {isNew.has(v.item.id) && <span className="unread" aria-label={t('未读')} data-testid="dream-viz-new" />}
            </span>
            <span className="vz-why">
              <Codicon name="file-pdf" size={12} />
              <span>{vizWhy(v)}</span>
            </span>
          </button>
          <ChangeBar
            className="vz-acts"
            view={{ label: t('打开'), icon: <Codicon name="link-external" size={14} />, onClick: () => openViz(report, v) }}
            reject={{ label: t('丢掉'), disabled: props.busy, onClick: () => void actOn('drop', v.item) }}
            accept={{ label: t('收下'), disabled: props.busy, onClick: () => void actOn('take', v.item) }}
          />
        </div>
      ))}
    </section>
  )
}
