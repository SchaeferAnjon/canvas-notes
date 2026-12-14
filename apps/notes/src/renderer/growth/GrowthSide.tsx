/**
 * 左栏「生长」（task-k0v8u 梦游界面重新设计：图标栏「梦游报告」正下方单独一格，照 demo renderSideGrowth）：
 * 头上「生长 · N 篇 · M 条链接」，下面分两段——
 * - 梦游记录：每一晚一行（新的在上）：日子、开着的那份报告那一晚写「当前」、第二行这晚连了几条、收下几条、建了几个词条（图标不写字）；
 *   点一晚中间的生长图停到那晚、那晚的线亮起来，下面列这晚连的几条（✓ 收下 / ✕ 丢掉 / · 待处理 + 「A → B」），点一条图上选中 A；再点一下回到现在、亮回开着的报告那一晚（点的就是那晚时都不亮）。
 * - 时间线：每件事一行（名字、右端几处、第二行最后一处的原话），点了中间开这件事的时间线（TimelineTab）。
 */
import '../side-row.css'
import { Codicon } from '@cn/design'
import { useEffect, useMemo, useRef } from 'react'
import { type GrowthNight, linkNight } from '../../shared/growth'
import { t } from '../../shared/i18n'
import { shortDay, weekText } from './dates'
import type { Model } from './model'
import { loadGrowth, loadThings, openGrowth, openTimeline, setGrowth, useGrowth } from './store'

const nameOf = (p: string) => p.replace(/\.md$/i, '').split('/').pop()!
/** 左栏连的两篇：按字宽截短（汉字算 1、字母数字算半个，最多 7 个汉字宽；日记名 2026-11-24 放得下），末尾空格去掉再接「…」，CSS 不再截 */
const cut8 = (t: string) => {
  let w = 0
  for (let i = 0; i < t.length; i++) {
    w += t.charCodeAt(i) < 0x2e80 ? 0.55 : 1
    if (w > 7 && i < t.length - 1) return t.slice(0, i).trimEnd() + '…'
  }
  return t
}

/** 这晚连了几条（待处理的虚线也算）、收下几条、建了几个词条 */
export function nightCounts(m: Model, n: GrowthNight): { links: number; ok: number; entries: number } {
  const ls = m.d.links.filter((l) => l.dream && linkNight(l) === n.day)
  return { links: ls.length, ok: ls.filter((l) => !l.pending).length, entries: n.items.filter((i) => i.group === 'entry' && i.state === 'taken').length }
}

/** 一晚的数：🔗5 ✓0 ＋词条 · 1（「词条 · 1」照报告组头的写法；左上那块写短的「＋1」） */
export function NightCount(props: { m: Model; n: GrowthNight; short?: boolean }) {
  const c = nightCounts(props.m, props.n)
  return (
    <>
      <span className="gr-sym acc">
        <Codicon name="link" size={13} />
      </span>
      {c.links}
      <span className="gr-sym ok">
        <Codicon name="check" size={13} />
      </span>
      {c.ok}
      {c.entries > 0 && <span className="gr-sym acc">＋</span>}
      {c.entries > 0 && (props.short ? c.entries : `${t('词条')} · ${c.entries}`)}
    </>
  )
}

/** 时间轴刻度、悬停提示里说一晚：「11-25 周三 · 🔗5 ✓0」的字版 */
export function nightSummary(m: Model, n: GrowthNight): string {
  const c = nightCounts(m, n)
  return [t('{n} 条链接', { n: c.links }), t('收下 {n} 条', { n: c.ok }), c.entries ? t('{n} 个词条', { n: c.entries }) : ''].filter(Boolean).join(' · ')
}

/** 这晚连的几条：报告里的双链、待定（有两头的）；只有提交的那晚照图上这晚的线列 */
function nightPairs(m: Model, n: GrowthNight): { a: number; b: number; state: 'pending' | 'taken' | 'dropped' }[] {
  const from = n.items.filter((i) => i.pair).map((i) => ({ a: i.pair![0], b: i.pair![1], state: i.state }))
  if (from.length) return from
  // 动过的那篇在前（「剪藏1 → Amdahl定律」：剪藏1 里加的链接）
  const moved = new Set(n.touched)
  return m.d.links
    .filter((l) => l.dream && linkNight(l) === n.day)
    .map((l) => (moved.has(l.b) && !moved.has(l.a) ? { a: l.b, b: l.a } : { a: l.a, b: l.b }))
    .map((p) => ({ ...p, state: 'taken' as const }))
}

/**
 * onClose：左栏那一格的关上；没给的是梦游报告顶上旧的「报告 / 生长」那一组（C1 线拿掉那一组前还在）：只画下面的列表，不带头
 */
export function GrowthSide(props: { onClose?: () => void; onOpenGrowth?: () => void; onOpenNote?: (path: string) => void; onShowReport?: () => void }) {
  const g = useGrowth()
  const m = g.model
  useEffect(() => loadGrowth(), [])
  const nights = useMemo(() => (m ? [...m.d.nights].reverse() : []), [m])
  const on = useRef<HTMLDivElement>(null)
  useEffect(() => {
    on.current?.scrollIntoView({ block: 'nearest' })
  }, [g.night])
  const mode = g.mode
  const body = (
      <div className="gr-sbody">
        <div className="gr-seg" role="tablist" aria-label={t('生长')}>
          <button role="tab" aria-selected={mode === 'night'} className={mode === 'night' ? 'on' : ''} data-testid="growth-seg-night" onClick={() => openGrowth()}>
            {t('梦游记录')}
          </button>
          <button
            role="tab"
            aria-selected={mode === 'thing'}
            className={mode === 'thing' ? 'on' : ''}
            data-testid="growth-seg-thing"
            onClick={() => {
              setGrowth({ mode: 'thing' })
              loadThings()
            }}
          >
            {t('时间线')}
          </button>
        </div>
        {mode === 'night' ? (
          !m ? (
            <div className="gr-none" data-testid="growth-side-empty">
              {g.state.error ? t('生长图没算出来：{e}', { e: g.state.error }) : t('正在读库的历史…')}
            </div>
          ) : !nights.length ? (
            <div className="gr-none">{t('没有梦游记录')}</div>
          ) : (
            nights.map((n) => {
              const active = g.night === n.day
              const pairs = active ? nightPairs(m, n) : []
              return (
                <div key={n.day} ref={active ? on : undefined} className="gr-nt">
                  <button
                    className={'srow' + (active ? ' on' : '')}
                    data-testid="growth-night"
                    data-day={n.day}
                    aria-expanded={active}
                    onClick={() => (active ? setGrowth({ night: n.report ? null : (m.d.nights.find((x) => x.report)?.day ?? null), t: null }) : openGrowth(n.day))}
                  >
                    <span className="r1">
                      <Codicon name={n.src === 'dream' ? 'wand' : 'history'} size={14} />
                      <span className="t num">{`${shortDay(n.day, m.d.today)} ${weekText(n.day)}`}</span>
                      {n.report && <span className="st">{t('当前')}</span>}
                    </span>
                    <span className="r2 num">
                      <NightCount m={m} n={n} />
                    </span>
                  </button>
                  {active && pairs.length > 0 && (
                    <div className="gr-pairs" data-testid="growth-night-detail">
                      {pairs.slice(0, 30).map((p, k) => (
                        <button key={k} className={`is-${p.state}`} onClick={() => setGrowth({ sel: m.d.notes[p.a]!.path })}>
                          <span className={'gr-sym' + (p.state === 'taken' ? ' ok' : '')}>{p.state === 'pending' ? '·' : <Codicon name={p.state === 'taken' ? 'check' : 'close'} size={13} />}</span>
                          <span className="nm na">{cut8(nameOf(m.d.notes[p.a]!.path))}</span>
                          <span className="gr-sym">→</span>
                          <span className="nm nb">{cut8(nameOf(m.d.notes[p.b]!.path))}</span>
                        </button>
                      ))}
                      {pairs.length > 30 && <p className="more">{t('还有 {n} 条', { n: pairs.length - 30 })}</p>}
                    </div>
                  )}
                </div>
              )
            })
          )
        ) : !g.things ? null : !g.things.length ? (
          <div className="gr-none">{t('没有时间线')}</div>
        ) : (
          g.things.map((x) => (
            <button key={x.id} className={'srow' + (g.thing === x.id ? ' on' : '')} data-testid="growth-thing" data-id={x.id} onClick={() => openTimeline(x.id)}>
              <span className="r1">
                <span className="t">{x.name}</span>
                <span className="st num">{x.count}</span>
              </span>
              <span className="r2">{x.last}</span>
            </button>
          ))
        )}
      </div>
  )
  if (!props.onClose) return body
  return (
    <aside className="side gr-panel" aria-label={t('生长')} data-testid="growth-side">
      <div className="rhead">
        <Codicon name="graph-scatter" size={16} />
        <b>{t('生长')}</b>
        {m && <span className="meta num">{t('{notes} 篇 · {links} 条链接', { notes: m.d.notes.length.toLocaleString(), links: m.d.links.length.toLocaleString() })}</span>}
        <span className="sp" />
        <button className="iconbtn" aria-label={t('关闭')} data-tip={t('关闭')} onClick={props.onClose}>
          <Codicon name="close" size={14} />
        </button>
      </div>
      {body}
    </aside>
  )
}
