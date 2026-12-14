/**
 * 中间的「生长」标签（task-h7oy8，设计页 44「2. 生长图」方向 A；动效 2026-11-25 换成设计页 154 版本 A：force-graph + Motion，graph.ts；
 * 2026-11-27 梦游界面重新设计 task-k0v8u 照 demo renderGrowthMain 改了浮层：左上日子、「N 篇 · M 条链接」、那一晚「11-25 梦游 🔗5 ✓0」，
 * 右上选中那篇的卡片「打开 / 只看它周围」（有时间线的词条「打开 / 时间线」），左下图例，右下「＋ − 全」，底下一条时间轴带每晚的刻度和「从头长一遍」）：
 * Obsidian 那样的关系图加时间轴。位置还是主进程后台算好的那一份；拖时间轴或播放时笔记按加进来的日子一颗颗从连着的那篇旁边弹出来、
 * 线沿弯线伸过去，一边长一边排回自己的位置；每次打开这个标签先从头长一遍（几秒，能暂停、点「现在」或 Esc 跳过）。
 * 拖点、拖画布、滚轮 / 双指缩放；点一篇：别的淡下去、镜头飞近它和连着的、出它的卡片（连着几篇、打开笔记、只看它周围），点空白处回去。
 * 停在梦游的那一晚，那晚连的线用强调色加粗、动过的笔记加圈。按住 ⌘ 停在一篇上弹出那篇（peek）；
 * 标签条右端「全库 ▾」只看一个文件夹、「估的画空心」；画布底下是时间轴和「跳到」。
 * 左栏梦游报告的「生长」看法列每一晚，点一晚这里跳过去（store.ts 共用一份状态）。
 */
import { Codicon } from '@cn/design'
import { trackDrag } from '@cn/design/drag-end'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t } from '../../shared/i18n'
import { ActBtn, TabActs } from '../shell/TabActs'
import { SelMenu } from '../multi-select/SelMenu'
import { anchorOf, type PopAnchor } from '../pop-place'
import { keyFor } from '../keys'
import { dayText, shortDay, weekText } from './dates'
import { readColors } from './draw'
import { GrowthGraph } from './graph'
import { scene, type ViewOpts } from './model'
import { onThemeChange, reducedMotion } from './paint'
import { loadGrowth, openTimeline, setGrowth, useGrowth } from './store'
import { NightCount, nightSummary as nightSummaryOf } from './GrowthSide'
import './growth.css'

/** 从头长一遍要多久（秒）：有事的日子越多越长，2.5 到 6 秒 */
const growSeconds = (events: number) => Math.max(2.5, Math.min(6, events * 0.12))
const nameOf = (p: string) => p.replace(/\.md$/i, '').split('/').pop()!
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
/** 文件夹太长：只留最后三层，前面写「…」（悬停看全路径） */
const shortDir = (dir: string) => {
  const s = dir.split('/')
  return s.length > 3 ? ['…', ...s.slice(-3)].join(' / ') : s.join(' / ')
}

/** 标签换走时看的那一块（回来接着看）；哪几个标签已经从头长过一遍了 */
const kept: { cam: { k: number; x: number; y: number } | null; fitKey: string } = { cam: null, fitKey: '' }
const grown = new Set<string>()

/**
 * 测试和交付量帧率：每次画一帧记下用了多久；at：某一篇现在在窗口的哪（测试去点它）；zoom：现在放大几倍；
 * points：看得见的每一篇在窗口的哪（找空白处）；dimmed：上一帧淡下去的有几篇（选中一篇时）
 */
const perf = {
  frames: 0,
  drawMs: [] as number[],
  dimmed: 0,
  at: (_path: string): { x: number; y: number } | null => null,
  zoom: (): number => 0,
  points: (): { x: number; y: number }[] => [],
}
;(window as unknown as { cnGrowthPerf: typeof perf }).cnGrowthPerf = perf

export function GrowthTab(props: { tabId: string; active: boolean; onOpen(path: string): void }) {
  const g = useGrowth()
  const m = g.model
  useEffect(() => {
    if (props.active) loadGrowth()
  }, [props.active])
  const t0 = m ? (g.t ?? m.end) : 0
  const selIdx = useMemo(() => (m && g.sel ? m.d.notes.findIndex((n) => n.path === g.sel) : -1), [m, g.sel])
  // 亮着的那一晚（左栏点一晚、点时间轴上那根刻度、开着的那份报告那一晚；时间轴走到那晚以后才亮）
  const night = m && g.night !== null && g.night <= t0 ? (m.nightByDay.get(g.night) ?? null) : null
  const view: ViewOpts = { t: t0, folder: g.folder, sel: selIdx, local: g.local && selIdx >= 0, night }
  const sc = useMemo(() => (m ? scene(m, view) : null), [m, t0, g.folder, selIdx, view.local, night]) // eslint-disable-line react-hooks/exhaustive-deps

  const pane = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const hot = useRef<HTMLDivElement>(null)
  const graph = useRef<GrowthGraph | null>(null)
  const size = useRef({ w: 0, h: 0 })
  const fitted = useRef<string>('')
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null)
  const hoverRef = useRef(hover)
  hoverRef.current = hover
  const [menu, setMenu] = useState<PopAnchor | null>(null)
  const menuClosed = useRef(0)
  const latest = useRef({ m, sc, view })
  latest.current = { m, sc, view }
  const fitKey = m ? `${m.d.notes.length}|${g.folder}|${view.local ? g.sel : ''}` : ''
  const fitKeyNow = useRef(fitKey)
  fitKeyNow.current = fitKey
  const pointer = useRef({ x: 0, y: 0 })

  // 按住 ⌘ 停在一篇上弹出那篇：悬停那块平时不接鼠标（不挡拖点、点选），按下 ⌘ 时才接，再替它报一次「指着这里」给 peek
  const metaDown = useRef(false)
  function armHot() {
    const h = hot.current
    if (!h || h.hidden || !metaDown.current) return
    h.classList.add('on')
    h.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: pointer.current.x, clientY: pointer.current.y, metaKey: true }))
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key !== 'Meta' && e.key !== 'Control') || e.repeat) return
      metaDown.current = true
      armHot()
    }
    const up = (e?: KeyboardEvent) => {
      if (e && e.key !== 'Meta' && e.key !== 'Control') return
      metaDown.current = false
      hot.current?.classList.remove('on')
    }
    const blur = () => up()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => (window.removeEventListener('keydown', down), window.removeEventListener('keyup', up), window.removeEventListener('blur', blur))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- 图：force-graph 一份，跟着标签活着 ----------
  useLayoutEffect(() => {
    const el = host.current!
    let lastClick = { i: -1, at: 0 }
    const gr = new GrowthGraph(el, {
      click(i, ev) {
        const md = latest.current.m
        if (!md) return
        const path = md.d.notes[i]!.path
        // ⌘ 点、双击：直接打开（和链接一样）
        const dbl = lastClick.i === i && performance.now() - lastClick.at < 400
        lastClick = { i, at: performance.now() }
        if (ev.metaKey || ev.ctrlKey || dbl) return props.onOpen(path)
        pane.current?.focus({ preventScroll: true })
        setGrowth({ sel: path })
      },
      background() {
        pane.current?.focus({ preventScroll: true })
        setGrowth({ sel: null, local: false })
      },
      hover(i) {
        const p = i === null ? null : gr.screenOf(i)
        const hv = i === null || !p ? null : { i, x: p.x, y: p.y }
        hoverRef.current = hv
        setHover(hv)
        placeHot()
        if (hv) armHot()
        else hot.current?.classList.remove('on')
      },
      frame(ms, labels, dimmed) {
        perf.dimmed = dimmed
        perf.frames++
        perf.drawMs.push(ms)
        if (perf.drawMs.length > 600) perf.drawMs.splice(0, 300)
        const joined = labels.join('|')
        if (el.dataset.labels !== joined) el.dataset.labels = joined
        placeHot()
      },
    })
    graph.current = gr
    perf.at = (path) => {
      const md = latest.current.m
      const i = md ? md.d.notes.findIndex((n) => n.path === path) : -1
      const r = host.current?.getBoundingClientRect()
      const p = i >= 0 ? gr.screenOf(i) : null
      return p && r ? { x: r.left + p.x, y: r.top + p.y } : null
    }
    perf.zoom = () => gr.camera().k
    perf.points = () => {
      const r = host.current?.getBoundingClientRect()
      return r ? gr.screenAll().map((p) => ({ x: r.left + p.x, y: r.top + p.y })) : []
    }
    return () => {
      kept.cam = gr.camera()
      kept.fitKey = fitKeyNow.current
      gr.dispose()
      graph.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => graph.current?.active(props.active), [props.active])

  // 颜色（换主题、换深浅色重新取）
  const colorsFor = () => {
    const gr = graph.current
    if (gr && pane.current) gr.colors = readColors(pane.current)
  }
  useEffect(
    () =>
      onThemeChange(() => {
        colorsFor()
        if (latest.current.sc) graph.current?.restyle(latest.current.sc, latest.current.view)
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  )
  // 数据、这一刻看什么变了：交给图
  useEffect(() => {
    const gr = graph.current
    if (!gr || !m || !sc) return
    if (!gr.colors) colorsFor()
    gr.hollow = g.hollow
    gr.setModel(m)
    gr.update(sc, view, { playing: g.playing })
    gr.restyle(sc, view)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  /** 悬停的那篇上面垫一块看不见的：按住 ⌘ 停在上面时 peek 认它（data-peek-wiki），弹出那一篇 */
  function placeHot() {
    const h = hot.current
    const hv = hoverRef.current
    const { m, sc } = latest.current
    if (!h) return
    const p = hv && m && sc && sc.vis[hv.i] ? graph.current?.screenOf(hv.i) : null
    if (!hv || !m || !p) {
      if (!h.hidden) h.hidden = true
      return
    }
    const n = m.d.notes[hv.i]!
    const r = 12
    h.hidden = false
    h.style.left = `${p.x - r}px`
    h.style.top = `${p.y - r}px`
    h.style.width = h.style.height = `${2 * r}px`
    h.dataset.peekWiki = n.path.replace(/\.md$/i, '')
    h.dataset.path = n.path
  }

  // 大小：画布跟着岛走
  useLayoutEffect(() => {
    const s = stage.current
    if (!s) return
    const ro = new ResizeObserver(() => {
      const r = s.getBoundingClientRect()
      size.current.w = r.width
      size.current.h = r.height
      graph.current?.size(r.width, r.height)
      if (fitted.current === 'need') fit()
    })
    ro.observe(s)
    return () => ro.disconnect()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- 看全部、看一部分 ----------
  /** 给浮在画布上的几块让位：上面是左上那一天的块，下面是图例，右边开着卡片时是卡片 */
  const padding = () => {
    const st = stage.current
    const infoH = st?.querySelector<HTMLElement>('.gr-info')?.offsetHeight ?? 90
    const legH = st?.querySelector<HTMLElement>('.gr-legend')?.offsetHeight ?? 26
    return { top: 12 + infoH + 24, bottom: 12 + legH + 24, left: 24, right: st?.querySelector('.gr-card') || latest.current.view.sel >= 0 ? 304 : 24 }
  }
  function fitTo(ids: number[], maxK = 6, ms = 0) {
    const { w, h } = size.current
    if (!m || w < 50 || h < 50 || !graph.current) {
      fitted.current = 'need'
      return
    }
    if (!ids.length) return
    // 最多放大 6 倍（2026-11-27 照梦游界面重新设计 demo：几十篇的小库也铺满画布，以前最多 2.5 倍）
    graph.current.fit(ids, padding(), maxK, ms)
    fitted.current = 'done'
  }
  const visibleIds = (min: 1 | 2) => (sc ? [...sc.vis].map((v, i) => (v >= min ? i : -1)).filter((i) => i >= 0) : [])
  const fit = () => m && fitTo(g.folder || view.local ? visibleIds(2) : m.d.notes.map((_, i) => i))
  // 第一次有数据、换了文件夹、进出「只看周围」：看全这一部分
  useEffect(() => {
    if (!m) return
    if (kept.cam && kept.fitKey === fitKey) {
      graph.current?.setCamera(kept.cam)
      kept.cam = null
      fitted.current = 'done'
      return
    }
    fit()
  }, [fitKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // 点一篇：镜头飞近它和连着的（别的淡下去在 draw.ts）；不选了：回到点之前看的那一块
  const beforeSel = useRef<{ k: number; x: number; y: number } | null>(null)
  const prevSel = useRef(selIdx)
  useEffect(() => {
    const gr = graph.current
    const was = prevSel.current
    prevSel.current = selIdx
    if (!gr || !m || !sc || view.local) return
    if (selIdx >= 0 && selIdx !== was) {
      if (was < 0) beforeSel.current = gr.camera()
      const ids = [selIdx]
      for (const e of m.adj[selIdx]!) {
        const l = m.d.links[e]!
        const j = l.a === selIdx ? l.b : l.a
        if (sc.vis[j]) ids.push(j)
      }
      requestAnimationFrame(() => fitTo(ids, 8, 600))
    } else if (selIdx < 0 && was >= 0 && beforeSel.current) {
      gr.setCamera(beforeSel.current, 500)
      beforeSel.current = null
    }
  }, [selIdx]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- 时间：播放按「有事的日子」走，从头到尾 2.5 到 6 秒 ----------
  const setT = (d: number) => m && setGrowth({ t: Math.max(m.start, Math.min(m.end, d)) })
  useEffect(() => {
    if (!g.playing || !m || !m.events.length) return
    let from = g.t ?? m.end
    if (from >= m.end) from = m.start
    const k0 = Math.max(0, m.events.findIndex((d) => d >= from))
    const span = growSeconds(m.events.length) * 1000 * ((m.events.length - k0) / m.events.length)
    const begin = performance.now()
    let last = -1
    let lastAt = 0
    setGrowth({ t: from })
    let raf = 0
    const step = (now: number) => {
      const f = Math.min(1, (now - begin) / Math.max(1, span))
      if (f >= 1) return setGrowth({ playing: false, t: m.end })
      const k = Math.min(m.events.length - 1, k0 + Math.floor(f * (m.events.length - k0)))
      // 几千篇时一秒换十几次就够（每换一次要重算这一刻看见哪些）
      if (k !== last && now - lastAt > (m.d.notes.length > 1500 ? 60 : 30)) {
        last = k
        lastAt = now
        setGrowth({ t: m.events[k]! })
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [g.playing, m]) // eslint-disable-line react-hooks/exhaustive-deps
  // 每次打开这个标签先从头长一遍（停在某一天、选着一篇、减弱动态时不长；亮着开着的那份报告那一晚照样长，长完那晚亮着）
  useEffect(() => {
    if (!m || !props.active || grown.has(props.tabId)) return
    grown.add(props.tabId)
    if (g.t !== null || g.sel || reducedMotion() || !m.d.notes.length) return
    setGrowth({ t: m.start, playing: true })
  }, [m, props.active]) // eslint-disable-line react-hooks/exhaustive-deps

  /** 时间轴上的位置（0–1） */
  const at01 = (d: number) => (m ? (d - m.start) / Math.max(1, m.end - m.start) : 0)
  function scrubAt(clientX: number) {
    if (!m || !track.current) return
    const r = track.current.getBoundingClientRect()
    const f = (clientX - r.left) / Math.max(1, r.width)
    setT(Math.round(m.start + f * (m.end - m.start)))
  }
  /** 按住时间轴拖：日子跟着走（点在一晚的刻度上是停到那一晚，刻度自己接） */
  function onTrack(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !m || (e.target as HTMLElement).closest('.tick')) return
    setGrowth({ playing: false })
    scrubAt(e.clientX)
    trackDrag(e.nativeEvent, { move: (ev) => scrubAt(ev.clientX) })
  }

  function onKey(e: React.KeyboardEvent) {
    // ⇧⌘1 看全部（同白板的「适合窗口」）
    if (e.key === '1' && e.shiftKey && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      return fit()
    }
    if (!m || (e.target as HTMLElement).closest('input, textarea, button, [role="menu"]')) return
    if (e.key === ' ') {
      e.preventDefault()
      setGrowth({ playing: !g.playing })
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const next = e.key === 'ArrowRight' ? m.events.find((d) => d > t0) : [...m.events].reverse().find((d) => d < t0)
      if (next !== undefined) setGrowth({ t: next, playing: false })
    } else if (e.key === 'Escape') {
      // 正在长：跳过，直接到现在
      if (g.playing) setGrowth({ playing: false, t: null })
      else if (g.local) setGrowth({ local: false })
      else if (g.sel) setGrowth({ sel: null })
      else return
      e.preventDefault()
    }
  }

  // ---------- 字 ----------
  const d = m?.d
  const firstImport = d?.imports.length ? Math.min(...d.imports.map((x) => x.day)) : null
  const sel = selIdx >= 0 && d ? d.notes[selIdx]! : null
  const nbrs = useMemo(() => {
    if (!m || selIdx < 0) return []
    return m.adj[selIdx]!.map((e) => m.d.links[e]!)
      .filter((l) => l.day <= t0)
      .map((l) => ({ j: l.a === selIdx ? l.b : l.a, l }))
      .filter((x) => m.d.notes[x.j]!.born <= t0)
      .sort((a, b) => a.l.day - b.l.day)
  }, [m, selIdx, t0])
  const bornWhy = (i: number) => {
    const f = d!.notes[i]!.from
    if (f === 'git') return t('Git 记的')
    if (f === 'prop') return t('估的：取自属性里的日期')
    if (f === 'name') return t('估的：取自文件名里的日期')
    if (f === 'mtime') return t('估算：未填写创建日期，使用文件修改时间')
    return t('尚未提交，使用文件创建时间')
  }
  const legend = d ? d.areas.filter((a) => a.color >= 0) : []
  const hasOther = !!d?.areas.some((a) => a.color < 0 && a.count > 0)
  /** 左上第三行说哪一晚：亮着的那晚，没亮着时开着的那份报告那晚，再没有是最近一晚梦游 */
  const shownNight = m ? (night ?? m.d.nights.find((n) => n.report && n.day <= t0) ?? [...m.d.nights].reverse().find((n) => n.src === 'dream' && n.day <= t0) ?? null) : null
  /** 选中的那篇有没有时间线（词条页：名字和一件事一样） */
  const selThing = sel && g.things ? (g.things.find((x) => x.name === nameOf(sel.path)) ?? null) : null
  const selEntry = selIdx >= 0 && !!m?.entries.has(selIdx)
  const dreamNbrs = nbrs.filter((x) => x.l.dream)

  return (
    <section ref={pane} className="pane growth" data-testid="growth-tab" tabIndex={-1} onKeyDown={onKey} data-cite-base="">
      <TabActs active={props.active}>
        <button
          className={'ab-act wt gr-folder' + (g.folder ? ' on' : '')}
          aria-label={t('只看一个文件夹')}
          data-tip={t('只看一个文件夹')}
          data-side="below"
          aria-expanded={!!menu}
          data-testid="growth-folder"
          onClick={(e) => {
            if (Date.now() - menuClosed.current < 250) return
            setMenu(menu ? null : anchorOf(e.currentTarget))
          }}
        >
          <Codicon name="folder" size={16} />
          <span className="lb">{g.folder ? `${g.folder.split('/').pop()} · ${m?.folders.find((f) => f.dir === g.folder)?.count ?? ''}` : t('全库')}</span>
          <Codicon name="chevron-down" size={12} />
        </button>
        {d?.notes.some((n) => n.est) && <ActBtn icon="circle-large" label={t('估的画空心')} text on={g.hollow} onClick={() => setGrowth({ hollow: !g.hollow })} />}
      </TabActs>
      {menu && m && (
        <SelMenu
          at={menu}
          label={t('只看一个文件夹')}
          testid="growth-folders"
          rows={[{ v: '', label: t('全库 · {n} 篇', { n: d!.notes.length.toLocaleString() }), icon: 'graph-scatter' }, 'sep', ...m.folders.map((f) => ({ v: f.dir, label: `${'　'.repeat(f.dir.split('/').length - 1)}${f.dir.split('/').pop()} · ${f.count}` }))]}
          onPick={(v) => {
            setMenu(null)
            setGrowth({ folder: v, local: false })
          }}
          onClose={() => {
            menuClosed.current = Date.now()
            setMenu(null)
          }}
        />
      )}
      <div ref={stage} className="gr-stage" onPointerMove={(e) => (pointer.current = { x: e.clientX, y: e.clientY })} onPointerLeave={() => (setHover(null), (hoverRef.current = null), placeHot())}>
        <div
          ref={host}
          className="gr-cv"
          data-testid="growth-canvas"
          role="img"
          aria-label={sc && m ? t('{day}：{notes} 篇笔记、{links} 条链接', { day: dayText(t0, m.end, true), notes: sc.notes, links: sc.links }) : t('生长图')}
          data-day={m ? t0 : ''}
          data-notes={sc?.notes ?? 0}
          data-links={sc?.links ?? 0}
          data-shown={sc ? sc.vis.reduce((s, v) => s + (v ? 1 : 0), 0) : 0}
          data-night={night ? night.day : ''}
          data-sel={sel ? sel.path : ''}
          data-playing={g.playing ? '1' : ''}
          data-pending={d ? d.links.filter((l) => l.pending).length : 0}
        />
        <div ref={hot} className="gr-hot" hidden data-testid="growth-hot" onClick={(e) => (e.metaKey || e.ctrlKey) && hot.current?.dataset.path && props.onOpen(hot.current.dataset.path)} />
        {hover && d && sc && !g.playing && hover.i !== selIdx && (
          <div className="gr-tip" style={{ left: Math.min(hover.x + 14, size.current.w - 300), top: hover.y + 14 }} data-testid="growth-tip">
            <b>{nameOf(d.notes[hover.i]!.path)}</b>
            <span>
              {[shortDir(dirOf(d.notes[hover.i]!.path)) || t('库的根目录'), dayText(d.notes[hover.i]!.born, d.today) + (d.notes[hover.i]!.est ? t('（估）') : ''), t('{n} 条链接', { n: sc.deg[hover.i]! })].join(' · ')}
            </span>
            <em>{t('⌘ 预览 · 双击打开')}</em>
          </div>
        )}
        {m && sc && (
          <div className="gr-info" data-testid="growth-info">
            <h2 className="num">{shortDay(t0, m.end)}</h2>
            <div className="s num">
              {g.folder ? `${g.folder.split('/').pop()!} · ` : view.local && sel ? `${t('它周围')} · ` : ''}
              {t('{notes} 篇 · {links} 条链接', { notes: sc.notes.toLocaleString(), links: sc.links.toLocaleString() })}
              {firstImport !== null && t0 < firstImport ? ` · ${t('导入前的时间是估的')}` : ''}
            </div>
            {shownNight && (
              <div className="a num" data-testid="growth-info-night">
                {`${shortDay(shownNight.day, m.end)} ${shownNight.src === 'dream' ? t('梦游') : t('整理')}`}
                <NightCount m={m} n={shownNight} short />
              </div>
            )}
            {night && night.touched.length > 0 && (
              <button className="gr-these" data-testid="growth-these" onClick={() => fitTo([...sc.touched])}>
                {t('查看')}
              </button>
            )}
          </div>
        )}
        {m && (
          <div className="gr-legend" data-testid="growth-legend">
            {legend.map((a) => (
              <span key={a.dir}>
                <i style={{ background: `${['var(--mm-b5)', 'var(--mm-b4)', 'var(--mm-b0)', 'var(--gr-orange, var(--mm-b1))'][a.color]}` }} />
                {a.name}
              </span>
            ))}
            {hasOther && (
              <span>
                <i className="other" />
                {legend.length ? t('别的') : t('笔记')}
              </span>
            )}
            <span>
              <i className="ln acc" />
              {t('梦游链接')}
            </span>
            <span>
              <i className="ln dash" />
              {t('未收下')}
            </span>
            {g.hollow && d!.notes.some((n) => n.est) && (
              <span>
                <i className="ring" />
                {t('空心：时间是估的')}
              </span>
            )}
          </div>
        )}
        {sel && d && sc && (
          <div className="gr-card" data-testid="growth-card" onPointerDown={(e) => e.stopPropagation()}>
            <button className="iconbtn x" aria-label={t('关闭')} onClick={() => setGrowth({ sel: null, local: false })}>
              <Codicon name="close" size={14} />
            </button>
            <h3>{(selEntry ? '＋ ' : '') + nameOf(sel.path)}</h3>
            <p className="where num" data-tip={`${dirOf(sel.path) || t('库的根目录')} · ${bornWhy(selIdx)}`}>
              {`${selEntry ? t('词条') : shortDir(dirOf(sel.path)) || t('库的根目录')} · ${shortDay(sel.born, d.today)}${sel.est ? t('（估）') : ''}`}
            </p>
            <p className="c num">
              <span className="gr-sym acc">
                <Codicon name="link" size={13} />
              </span>
              {nbrs.length}
              {dreamNbrs.length > 0 && (
                <>
                  {` · ${t('梦游')} ${dreamNbrs.length}`}
                  <span className="gr-sym ok">
                    <Codicon name="check" size={13} />
                  </span>
                  {dreamNbrs.filter((x) => !x.l.pending).length}
                </>
              )}
            </p>
            {nbrs.length > 0 && (
              <p className="nb">
                {nbrs.slice(0, 6).map((x, k) => (
                  <span key={x.j}>
                    {k > 0 && ' · '}
                    <button onClick={() => setGrowth({ sel: d.notes[x.j]!.path })}>{nameOf(d.notes[x.j]!.path)}</button>
                  </span>
                ))}
                {nbrs.length > 6 && ' …'}
              </p>
            )}
            <div className="btns">
              <button className="link" onClick={() => props.onOpen(sel.path)}>
                {t('打开')}
              </button>
              {selThing ? (
                <button className="link" onClick={() => openTimeline(selThing.id)}>
                  <Codicon name="history" size={13} />
                  {t('时间线')}
                </button>
              ) : (
                <button className={'link' + (g.local ? ' on' : '')} aria-pressed={g.local} onClick={() => setGrowth({ local: !g.local })}>
                  {g.local ? t('回到全库') : t('只看它周围')}
                </button>
              )}
            </div>
          </div>
        )}
        <div className="gr-zoom">
          <button className="iconbtn" aria-label={t('放大')} data-tip={t('放大')} onClick={() => graph.current?.zoomBy(1.4)}>
            <Codicon name="add" size={16} />
          </button>
          <button className="iconbtn" aria-label={t('缩小')} data-tip={t('缩小')} onClick={() => graph.current?.zoomBy(1 / 1.4)}>
            <Codicon name="remove" size={16} />
          </button>
          <button className="iconbtn gr-all" aria-label={t('查看全部')} data-tip={t('查看全部')} data-key={keyFor('zoom-fit') ?? undefined} onClick={fit}>
            {t('全', { ctx: '生长图看全部' })}
          </button>
        </div>
        {!m && (
          <div className="gr-empty" data-testid="growth-empty">
            {g.state.error ? t('生长图没算出来：{e}', { e: g.state.error }) : t('正在读库的历史、摆位置…几千篇的库要几秒')}
          </div>
        )}
        {m && m.d.notes.length === 0 && <div className="gr-empty">{t('库中暂无笔记。新建或导入笔记后，此处会显示生长图')}</div>}
        {m && g.state.building && <div className="gr-busy">{t('库已更改，正在重新计算…')}</div>}
      </div>
      <div className="gr-foot">
        <button
          className="iconbtn"
          aria-label={t('从头长一遍')}
          data-tip={t('从头长一遍')}
          data-testid="growth-play"
          data-playing={g.playing ? '1' : ''}
          onClick={() => m && setGrowth({ t: m.start, playing: true, sel: null, local: false })}
          disabled={!m}
        >
          <Codicon name="debug-restart" size={16} />
        </button>
        <span className="day num" data-testid="growth-day">
          {m ? shortDay(t0, m.end) : ''}
        </span>
        <div ref={track} className="gr-track" data-testid="growth-timeline" aria-label={t('时间轴')} onPointerDown={onTrack}>
          <i className="tr-base" />
          <i className="tr-fill" style={{ width: `${at01(t0) * 100}%` }} />
          {m?.d.nights.map((n) => (
            <button
              key={n.day}
              className={'tick' + (night?.day === n.day ? ' on' : '')}
              style={{ left: `${at01(n.day) * 100}%` }}
              aria-label={`${shortDay(n.day, m.end)} ${weekText(n.day)}`}
              data-tip={`${shortDay(n.day, m.end)} ${weekText(n.day)} · ${nightSummaryOf(m, n)}`}
              data-testid="growth-tick"
              data-day={n.day}
              onClick={() => setGrowth({ t: n.day, night: n.day, playing: false })}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
