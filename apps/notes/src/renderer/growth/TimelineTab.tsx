/**
 * 中间的「时间线」标签（task-k0v8u 梦游界面重新设计，照 demo renderTimeline）：一件事先后几处说法。
 * 数据只读 .canvas-notes/梦游/时间线.json（window.cn.dreamTimeline，每晚梦游排好的），点开马上画，不问 AI、不转圈。
 * - 每篇一条泳道（左边写篇名），点按时间从左往右；「更改」用带箭头的强调色弯线连到它改掉的那一处，同一篇先后用虚线连；
 *   改过的、待定的点外面一圈（待定黄色虚线圈）；点下面写那几个字（says），报告里编辑出来的（fresh）强调色、前面「＋」。
 * - 左上「时间线 / 名字 / 当前：…」，右边一栏「N 处」列表；点列表或点都选中、出卡片（谁 · 时间 · 步、原话带出处号码、替代 / 被替代、哪篇第几行、打开）。
 * - 一处处按时间冒出来（Motion，减弱动态时直接给全图），右下「重播」「全」。
 * 画图和生长图一样用 force-graph（点的位置是排好的、钉住不动，force-graph 管画布、缩放、拖、点选）。
 */
import { Codicon } from '@cn/design'
import ForceGraph from 'force-graph'
import { animate } from 'motion'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Timeline, TimelineNode } from '../../shared/api'
import { t } from '../../shared/i18n'
import { openCite } from '../cite'
import { cssColors } from './draw'
import { FONT, onThemeChange, reducedMotion } from './paint'
import { useGrowth } from './store'
import './growth.css'

const nameOf = (p: string) => p.replace(/\.md$/i, '').split('/').pop()!
const pad = (n: number) => String(n).padStart(2, '0')
/** 11-24 12:06 */
/** 11-24 12:06（全软件的月日写法）；查不到日子的（when 是 0）写「无日期」 */
const whenText = (ms: number) => {
  if (!ms) return t('无日期')
  const d = new Date(ms)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const stepText = (s: TimelineNode['step']) => (s === 'raise' ? t('首次') : s === 'change' ? t('更改') : s === 'keep' ? t('未变') : t('待定'))

/** 线停在离点中心多远（点 7、外圈 3.5，再空一点） */
const STOP = 12
const ARROW = 6

/** 一条线：「更改」是往上弯的二次曲线、带箭头，「同一篇先后」是虚直线；两头各让出 STOP */
function drawLink(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }, kind: 'chg' | 'seq', color: string) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (Math.hypot(dx, dy) < STOP * 2 + 2) return
  const bend = kind === 'chg' ? 0.28 : 0
  const cx = (a.x + b.x) / 2 + dy * bend
  const cy = (a.y + b.y) / 2 - dx * bend
  const at = (t: number) => ({ x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x, y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y })
  const N = 48
  let t0 = 0
  let t1 = 1
  for (let i = 0; i <= N; i++) {
    const p = at(i / N)
    if (Math.hypot(p.x - a.x, p.y - a.y) >= STOP) {
      t0 = i / N
      break
    }
  }
  for (let i = N; i >= 0; i--) {
    const p = at(i / N)
    if (Math.hypot(p.x - b.x, p.y - b.y) >= STOP) {
      t1 = i / N
      break
    }
  }
  if (t1 <= t0) return
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = kind === 'chg' ? 2 : 1
  ctx.setLineDash(kind === 'seq' ? [3, 3] : [])
  ctx.beginPath()
  const s = at(t0)
  ctx.moveTo(s.x, s.y)
  for (let i = 1; i <= 24; i++) {
    const p = at(t0 + ((t1 - t0) * i) / 24)
    ctx.lineTo(p.x, p.y)
  }
  ctx.stroke()
  if (kind === 'chg') {
    // 箭头尖在终点那一圈的边上
    const tip = at(t1)
    const back = at(Math.max(t0, t1 - 0.04))
    const ang = Math.atan2(tip.y - back.y, tip.x - back.x)
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.moveTo(tip.x, tip.y)
    ctx.lineTo(tip.x - ARROW * Math.cos(ang - 0.45), tip.y - ARROW * Math.sin(ang - 0.45))
    ctx.lineTo(tip.x - ARROW * Math.cos(ang + 0.45), tip.y - ARROW * Math.sin(ang + 0.45))
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

/** 图上、列表里点下面那几个字：是原话开头截下来的（比原话短）就接「…」 */
const saysText = (n: TimelineNode) => {
  const s = n.says.trimEnd()
  return s.length < n.quote.length && n.quote.startsWith(n.says) ? s + '…' : s
}

/** 泳道之间、同一天两处之间、隔天多空多少（图上的单位） */
const LANE = 80
const GAP = 100
const DAY = 50

interface P extends TimelineNode {
  /** 排好的位置 */
  hx: number
  hy: number
  x?: number
  y?: number
  fx?: number
  fy?: number
  /** 冒出来到多大（0–1） */
  s: number
}
interface L {
  source: number | P
  target: number | P
  kind: 'chg' | 'seq'
}

/** 测试看：几处、现在画了几处、选中哪处 */
const probe = { shown: 0, layout: [] as { id: number; lane: number; x: number; w: number }[] }
;(window as unknown as { cnTimelineProbe: typeof probe }).cnTimelineProbe = probe

export function TimelineTab(props: { tid: string; active: boolean }) {
  const g = useGrowth()
  const [tl, setTl] = useState<Timeline | null | undefined>(undefined)
  const [sel, setSel] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [shownIds, setShownIds] = useState<Set<number>>(new Set())
  const [check, setCheck] = useState<{ id: number; ok: boolean } | null>(null)
  const pane = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const fgRef = useRef<InstanceType<typeof ForceGraph<P, L>> | null>(null)
  const live = useRef<{ N: P[]; L: L[]; shown: Set<number>; sel: number | null; timer: number; lanes: string[]; mx: number; my: number }>({ N: [], L: [], shown: new Set(), sel: null, timer: 0, lanes: [], mx: 0, my: 0 })
  const colors = useRef<Record<string, string> | null>(null)

  // 读这件事（换了一件、标签回到前面、左栏又点了一次：重读，报告里刚编辑过的那一处也在）
  useEffect(() => {
    if (!props.active) return
    let gone = false
    void window.cn.dreamTimeline(props.tid).then(
      (x) => !gone && setTl(x),
      (e: Error) => (console.error('读时间线没读成', props.tid, e), !gone && setTl(null)),
    )
    return () => void (gone = true)
  }, [props.tid, props.active, g.thingSeq])

  const readCols = () => {
    if (!pane.current) return
    colors.current = cssColors(pane.current, { me: '--mm-b5', other: '--mm-b4', acc: '--acc', accT: '--acc-t', t2: '--t2', t3: '--t3', line: '--line', line2: '--line2', yellow: '--yellow', board: '--board' })
  }
  useEffect(() => onThemeChange(() => (readCols(), fgRef.current?.autoPauseRedraw(false))), [])

  // 图：一份 force-graph 跟着标签活着
  useLayoutEffect(() => {
    const el = host.current!
    readCols()
    const C = () => colors.current!
    const lv = live.current
    const idOf = (v: number | P) => (typeof v === 'object' ? v.id : v)
    const near = (id: number) => {
      const s = new Set([id])
      for (const l of lv.L) {
        const a = idOf(l.source)
        const b = idOf(l.target)
        if (a === id) s.add(b)
        if (b === id) s.add(a)
      }
      return s
    }
    const fg = new ForceGraph<P, L>(el)
      .backgroundColor('rgba(0,0,0,0)')
      .graphData({ nodes: [], links: [] })
      .nodeId('id')
      .nodeLabel(() => '')
      .linkLabel(() => '')
      .cooldownTicks(0)
      .autoPauseRedraw(false)
      // 线自己画：两头停在点外那一圈的边上（不穿过点、不压点下面的字）；「更改」往上弯（字在点下面），终点一个箭头
      .linkCanvasObjectMode(() => 'replace')
      .linkPointerAreaPaint(() => {})
      .linkCanvasObject((l, ctx) => {
        const a0 = l.source as P
        const b0 = l.target as P
        if (a0.x === undefined || b0.x === undefined) return
        const sel = lv.sel !== null ? near(lv.sel) : null
        const on = !sel || (sel.has(a0.id) && sel.has(b0.id))
        drawLink(ctx, { x: a0.x, y: a0.y! }, { x: b0.x, y: b0.y! }, l.kind, l.kind === 'chg' ? (on ? C().acc! : C().line!) : on ? C().line2! : C().line!)
      })
      .nodeCanvasObjectMode(() => 'replace')
      .nodeCanvasObject((n, ctx, k) => {
        const c = C()
        const a = lv.sel !== null ? near(lv.sel) : null
        const r = 7 * n.s
        if (r < 0.2) return
        const isSel = lv.sel === n.id
        ctx.globalAlpha = a && !a.has(n.id) ? 0.22 : 1
        ctx.beginPath()
        ctx.arc(n.x!, n.y!, r, 0, Math.PI * 2)
        ctx.fillStyle = n.who ? c.other! : c.me!
        ctx.fill()
        if (n.step === 'change' || n.step === 'open' || isSel) {
          const open = n.step === 'open' && !isSel
          ctx.beginPath()
          ctx.arc(n.x!, n.y!, r + 3.5, 0, Math.PI * 2)
          ctx.strokeStyle = open ? c.yellow! : c.acc!
          ctx.setLineDash(open ? [2.5, 2.5] : [])
          ctx.lineWidth = 1.6
          ctx.stroke()
          ctx.setLineDash([])
        }
        ctx.font = `${n.fresh ? '600 ' : ''}${11 / Math.max(k, 0.8)}px ${FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        const s = (n.fresh ? '＋ ' : '') + saysText(n)
        ctx.lineWidth = 3 / k
        ctx.lineJoin = 'round'
        ctx.strokeStyle = c.board!
        ctx.strokeText(s, n.x!, n.y! + r + 5)
        ctx.fillStyle = n.fresh ? c.accT! : c.t2!
        ctx.fillText(s, n.x!, n.y! + r + 5)
        ctx.globalAlpha = 1
      })
      .nodePointerAreaPaint((n, color, ctx) => {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(n.x!, n.y!, 11, 0, Math.PI * 2)
        ctx.fill()
      })
      // 泳道：一篇一条横线，左边写篇名
      .onRenderFramePre((ctx, k) => {
        const c = C()
        ctx.save()
        ctx.font = `${12 / k}px ${FONT}`
        ctx.textBaseline = 'middle'
        lv.lanes.forEach((f, i) => {
          const y = i * LANE - lv.my
          ctx.strokeStyle = c.line!
          ctx.lineWidth = 1 / k
          ctx.beginPath()
          ctx.moveTo(-lv.mx - 40, y)
          ctx.lineTo(lv.mx + 40, y)
          ctx.stroke()
          ctx.fillStyle = c.t3!
          ctx.textAlign = 'right'
          ctx.fillText(nameOf(f), -lv.mx - 50, y)
        })
        ctx.restore()
      })
      .onNodeClick((n) => pickRef.current(n.id))
      .onBackgroundClick(() => pickRef.current(null))
      // 拖开的点松手弹回排好的位置
      .onNodeDragEnd((n) => void animate(n, { fx: n.hx, fy: n.hy } as never, { duration: 0.35, ease: 'easeOut', onUpdate: () => ((n.x = n.fx), (n.y = n.fy)) }))
    fgRef.current = fg
    const ro = new ResizeObserver(() => fg.width(el.clientWidth).height(el.clientHeight))
    ro.observe(el)
    return () => {
      ro.disconnect()
      clearTimeout(lv.timer)
      fg.pauseAnimation()
      fg._destructor()
      el.replaceChildren()
      fgRef.current = null
    }
  }, [])
  useEffect(() => {
    const fg = fgRef.current
    if (!fg) return
    if (props.active) fg.resumeAnimation()
    else fg.pauseAnimation()
  }, [props.active])

  /** 看全：泳道左边的篇名、右边的列表、左上那块都让开 */
  const fit = (ms = 500) => {
    const fg = fgRef.current
    const el = host.current
    const { mx, my } = live.current
    if (!fg || !el) return
    const W = el.clientWidth
    const H = el.clientHeight
    const k = Math.max(0.2, Math.min(2.4, (W - 220) / (mx * 2 + 120), (H - 220) / (my * 2 + 120)))
    fg.zoom(k, ms)
    fg.centerAt(-70 / k, -50 / k, ms)
  }

  const setData = () => {
    const lv = live.current
    const fg = fgRef.current
    if (!fg) return
    const idOf = (v: number | P) => (typeof v === 'object' ? v.id : v)
    fg.graphData({ nodes: lv.N.filter((x) => lv.shown.has(x.id)), links: lv.L.filter((l) => lv.shown.has(idOf(l.source)) && lv.shown.has(idOf(l.target))) })
    probe.shown = lv.shown.size
    setShownIds(new Set(lv.shown))
  }

  /** 一处处冒出来（重播也走这里） */
  const replay = () => {
    const lv = live.current
    clearTimeout(lv.timer)
    lv.shown = new Set()
    lv.sel = null
    setSel(null)
    const reduce = reducedMotion()
    for (const n of lv.N) {
      n.s = reduce ? 1 : 0
      n.x = n.fx = n.hx
      n.y = n.fy = n.hy
    }
    if (reduce) {
      for (const n of lv.N) lv.shown.add(n.id)
      setData()
      setPlaying(false)
      requestAnimationFrame(() => fit(0))
      return
    }
    setPlaying(true)
    setData()
    let i = 0
    const bm = new Map(lv.N.map((n) => [n.id, n]))
    const step = () => {
      if (!fgRef.current) return
      if (i >= lv.N.length) return setPlaying(false)
      const n = lv.N[i++]!
      // 从它改掉的那一处（没有就同一篇前一处）那里冒出来，滑到自己的位置
      const from = n.replaces !== undefined ? bm.get(n.replaces) : lv.N.filter((x) => x.path === n.path && lv.shown.has(x.id)).pop()
      lv.shown.add(n.id)
      if (from) {
        n.x = n.fx = from.hx
        n.y = n.fy = from.hy
      }
      setData()
      animate(0, 1, { type: 'spring', stiffness: 260, damping: 18, onUpdate: (v) => (n.s = v) })
      if (from) void animate(n, { fx: n.hx, fy: n.hy } as never, { duration: 0.45, ease: 'easeOut', onUpdate: () => ((n.x = n.fx), (n.y = n.fy)) })
      lv.timer = window.setTimeout(step, 420)
    }
    lv.timer = window.setTimeout(() => (fit(0), step()), 60)
  }

  // 数据到了：排位置，从头冒一遍
  useEffect(() => {
    if (!tl) return
    const lv = live.current
    const nodes = [...tl.nodes].sort((a, b) => a.when - b.when)
    const lanes: string[] = []
    for (const n of nodes) if (!lanes.includes(n.path)) lanes.push(n.path)
    // 每处之间固定隔 GAP、跨天多隔 DAY（demo 的排法，同一刻的几处也一处一处分开）；
    // 同一条泳道上前后两处的字（点下面那行）放不下时再拉开，字不压字（字按 11 号、缩到 0.8 倍时最宽算）
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = `600 11px ${FONT}`
    const wide = (n: TimelineNode) => ctx.measureText((n.fresh ? '＋ ' : '') + saysText(n)).width / 0.8
    const laneEnd = new Map<string, { x: number; w: number }>()
    probe.layout = []
    let x = 0
    let prev = ''
    const N: P[] = nodes.map((n, i) => {
      // 查不到日子的（when 0）排在最前，当一天
      const day = n.when ? new Date(n.when).toDateString() : ''
      if (i) x += GAP + (day !== prev ? DAY : 0)
      prev = day
      const w = wide(n)
      const last = laneEnd.get(n.path)
      if (last) x = Math.max(x, last.x + (last.w + w) / 2 + 16)
      laneEnd.set(n.path, { x, w })
      probe.layout[i] = { id: n.id, lane: lanes.indexOf(n.path), x, w }
      return { ...n, hx: x, hy: lanes.indexOf(n.path) * LANE, s: 0 }
    })
    const mx = x / 2
    const my = ((lanes.length - 1) * LANE) / 2
    for (const n of N) {
      n.hx -= mx
      n.hy -= my
    }
    const L: L[] = []
    for (const n of N) if (n.replaces !== undefined && N.some((y) => y.id === n.replaces)) L.push({ source: n.replaces, target: n.id, kind: 'chg' })
    for (const f of lanes) {
      const ns = N.filter((n) => n.path === f)
      for (let i = 1; i < ns.length; i++) L.push({ source: ns[i - 1]!.id, target: ns[i]!.id, kind: 'seq' })
    }
    Object.assign(lv, { N, L, lanes, mx, my })
    replay()
  }, [tl]) // eslint-disable-line react-hooks/exhaustive-deps

  /** 选中一处（点图上的点、点右边一行）；null 不选 */
  const pick = (id: number | null) => {
    const lv = live.current
    lv.sel = id
    setSel(id)
    if (id === null) return
    // 还没冒出来的（重播中点了列表）：直接摆出来
    const n = lv.N.find((x) => x.id === id)
    if (n && !lv.shown.has(id)) {
      lv.shown.add(id)
      n.s = 1
      setData()
    }
    // 原话还在不在那一行（打开那篇读那一行比对）
    if (n)
      void window.cn.readNote(n.path).then(
        (r) => setCheck({ id, ok: (r.text.replace(/\r\n/g, '\n').split('\n')[n.line - 1] ?? '').includes(n.quote) }),
        () => setCheck({ id, ok: false }),
      )
  }
  const pickRef = useRef(pick)
  pickRef.current = pick
  useEffect(() => void fgRef.current?.autoPauseRedraw(false), [sel])

  const N = live.current.N
  const cur = sel !== null ? N.find((n) => n.id === sel) : undefined
  const rep = cur?.replaces !== undefined ? N.find((n) => n.id === cur.replaces) : undefined
  const after = cur ? N.find((n) => n.replaces === cur.id) : undefined
  const nearSel = (() => {
    if (sel === null) return null
    const s = new Set([sel])
    for (const l of live.current.L) {
      const a = typeof l.source === 'object' ? l.source.id : l.source
      const b = typeof l.target === 'object' ? l.target.id : l.target
      if (a === sel) s.add(b)
      if (b === sel) s.add(a)
    }
    return s
  })()
  const who = (n: TimelineNode) => n.who || t('我')
  const idx = cur ? N.indexOf(cur) + 1 : 0

  return (
    <section ref={pane} className="pane growth tl-pane" data-testid="timeline-tab" tabIndex={-1} data-cite-base="" onKeyDown={(e) => e.key === 'Escape' && sel !== null && (e.preventDefault(), pick(null))}>
      <div className="gr-stage">
        <div ref={host} className="gr-cv tl-cv" data-testid="timeline-canvas" data-playing={playing ? '1' : ''} data-count={tl ? tl.nodes.length : 0} data-shown={shownIds.size} data-sel={sel ?? ''} />
        {tl && (
          <div className="gr-info tl-head" data-testid="timeline-head">
            <div className="k">
              <Codicon name="history" size={13} />
              {t('时间线')}
            </div>
            <h2>{tl.name}</h2>
            <div className="now">
              <b>{t('当前：')}</b>
              {tl.now}
            </div>
          </div>
        )}
        {tl === null && <div className="gr-empty">{t('没有这条时间线')}</div>}
        {cur && (
          <div className="gr-card tl-card" data-testid="timeline-card" onPointerDown={(e) => e.stopPropagation()}>
            <button className="iconbtn x" aria-label={t('关闭')} onClick={() => pick(null)}>
              <Codicon name="close" size={14} />
            </button>
            <p className="where num">{[who(cur), whenText(cur.when), stepText(cur.step)].filter(Boolean).join(' · ')}</p>
            <div className="tl-q" data-testid="timeline-quote">
              {cur.quote}
              <a className="cite cite-n" data-href={`${cur.path}#L${cur.line}`}>
                {idx}
              </a>
            </div>
            <p className="c">
              {rep && <span className="rl">{rep.when ? t('替代 {when}「{says}」', { when: whenText(rep.when), says: saysText(rep) }) : t('替代「{says}」', { says: saysText(rep) })}</span>}
              {after && <span className="rl">{after.when ? t('被 {when}「{says}」替代', { when: whenText(after.when), says: saysText(after) }) : t('被「{says}」替代', { says: saysText(after) })}</span>}
              <span className="rl dim num">{t('{name} · 第 {line} 行', { name: nameOf(cur.path), line: cur.line })}</span>
            </p>
            <div className="btns">
              {check?.id === cur.id && (
                <span className={'chk' + (check.ok ? ' ok' : '')}>
                  <Codicon name={check.ok ? 'check' : 'warning'} size={13} />
                  {check.ok ? t('已核对') : t('已过时')}
                </span>
              )}
              <span className="sp" />
              <button className="link" onClick={() => openCite({ kind: 'note', path: cur.path, anchor: { line: cur.line, end: cur.line } })}>
                <Codicon name="go-to-file" size={13} />
                {t('打开')}
              </button>
            </div>
          </div>
        )}
        <div className="gr-zoom tl-zoom">
          <button className="iconbtn" aria-label={t('重播')} data-tip={t('重播')} data-testid="timeline-replay" onClick={replay}>
            <Codicon name="debug-restart" size={16} />
          </button>
          <button className="iconbtn gr-all" aria-label={t('查看全部')} data-tip={t('查看全部')} onClick={() => fit()}>
            {t('全', { ctx: '生长图看全部' })}
          </button>
        </div>
        {tl && (
          <aside className="tl-side" aria-label={t('{n} 处', { n: tl.nodes.length })} data-testid="timeline-list">
            <div className="lbl num">{t('{n} 处', { n: tl.nodes.length })}</div>
            {N.map((n) => (
              <button
                key={n.id}
                className={'tl-it' + (n.fresh ? ' new' : '') + (sel === n.id ? ' on' : '') + ((nearSel && !nearSel.has(n.id)) || (playing && !shownIds.has(n.id)) ? ' dim' : '')}
                data-testid="timeline-row"
                data-id={n.id}
                onClick={() => pick(n.id)}
              >
                <span className="w num">{whenText(n.when)}</span>
                <span className="b">
                  <span className="s">
                    {n.fresh && <span className="gr-sym acc">＋</span>}
                    {saysText(n)}
                    {n.step === 'change' ? <span className="tl-tag is-chg">{t('更改')}</span> : n.step === 'open' ? <span className="tl-tag is-open">{t('待定')}</span> : null}
                  </span>
                  <span className="m num">{`${who(n)} · ${nameOf(n.path)} · ${t('第 {line} 行', { line: n.line })}`}</span>
                </span>
              </button>
            ))}
          </aside>
        )}
      </div>
    </section>
  )
}
