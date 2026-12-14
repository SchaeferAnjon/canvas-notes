import { Codicon } from '@cn/design'
import { AiIcon } from '../engine-logo'
import { t } from '../../shared/i18n'
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DreamItem, DreamReport } from '../../shared/api'
import { actNames, canUndo, counts, groupName, kinds, markParts, newLinks, ORDER, row2, rowTitle, rowTo, statsOf } from '../../shared/dream-rows'
import { displayOrder } from '../../shared/dream-order'
import { isKey } from '../keys'
import { Popover } from '../shell/Shell'
import './dream.css'
import './report.css'
import '../side-row.css'
import type { DreamPreview } from './preview'
import { expectDreamChange } from './own-change'
import { NoteDoc } from '../note-doc'
import { actOn, openDream, setCur, stepDream, undoItem, useDreamNav } from './nav'
import { dreamWhen, errText, pendingOf, takenSay } from './useDream'
import { dreamDoes, type DreamSettings } from '../../shared/dream-settings'
import { loadGrowth, openGrowth } from '../growth/store'
import { nightOf } from '../../shared/growth'
import { GroupSym, NO, OK, Sym } from './sym'
import { VizCards } from './VizCards'

/** 进度条一格至少多宽、格子间的空（report.css .dprog .cells）：不够宽就连成一根条 */
const CELL_MIN = 8
const CELL_GAP = 3

/**
 * 左栏「梦游报告」（task-k0v8u 梦游界面重新设计，照 demo proto.html#dir=b 的 sideDreamB、reportTop）：照收件箱排。
 * 顶上：「11 未处理 ✓0 ✕0」和一条一格的进度条（看过灰、收下绿、丢掉淡，当前那格一圈）；「修改 7 · 提醒 4」；「新链接 N · 在生长图中查看」；
 * 照猜的分法整理的「⚠ 2 个文件夹角色未确认 · 确认」。下面按组（冲突、词条、双链、归类……待定）一行一条：第一行标题（双链、待定后面「→ 链到哪」），
 * 第二行你的原句（变成链接的字淡底）或一句名词短语，没看过右端一个强调色小圆点。处理完的从列表收走，进底部「已处理 · N」（展开每行 ✓ / ✕ + 名字 + 撤回）；
 * 都处理完写「✓ 全部已处理」。底栏「统计 ⌃」弹层（AI 调用 · 用时 · 已排除 · 引用校验失败 · 已跳过 · 查看日志，没做成的几步也在这里）+「全部收下」。
 * 收下 / 丢掉后 0.7 秒到下一条没处理的（nav.ts advanceFrom）。焦点在这里时 J / K 换条、⌘↵ 收下、⌘⌫ 丢掉（命令表能改）。
 * 以前的摘要大段文字、展开小卡、判断的账（JudgeLine / WikiLine）不再放在这里（用户 11-27 定：大段统计折进「统计」），前后对比小动画拿掉（只留「新链接 N」一行）
 */
export function DreamPanel(props: {
  report: DreamReport | null
  running: boolean
  onReport(r: DreamReport): void
  onClose(): void
  /** 「⚠ N 个文件夹角色未确认 · 确认」：翻到设置 › 梦游那一节 */
  onOpenRoles(): void
  /** 挪老图那一条：中间栏开「梦游预览 · 挪老图」 */
  onPreviewImages(itemId: string): void
  onNotice(text: string): void
  /** 收下 / 丢掉在做（按钮先不能点） */
  acting: boolean
  /** 归类组头的「预览」（左栏换成挪完以后的目录树）、撤回直接收下的那次 */
  pv: DreamPreview
  settings: DreamSettings
}) {
  const { report, running, pv } = props
  const nav = useDreamNav()
  const cur = nav.cur
  const [busy, setBusy] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [stats, setStats] = useState<HTMLElement | null>(null)
  const [cellsW, setCellsW] = useState(0)
  /** 进度条那一排有多宽（左栏拖宽拖窄时重量）：算一格够不够 8 宽 */
  const cellsRef = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(() => setCellsW(el.clientWidth))
    ro.observe(el)
    setCellsW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const items = report?.items ?? []
  const left = pendingOf(report)
  // 收下、丢掉、新梦游了一晚：生长图跟着重算
  useEffect(() => {
    if (report) loadGrowth()
  }, [report])
  // 现在看的那条滚进左栏（J / K 换条、收下后往下走一条时）
  useEffect(() => {
    if (cur) requestAnimationFrame(() => document.querySelector('.dream-panel .srow.on, .dream-panel .vz-card.on')?.scrollIntoView({ block: 'nearest' }))
  }, [cur])
  // 打开时亮着第一条没处理的
  useEffect(() => {
    if (!report) return
    if (!cur || !report.items.some((i) => i.id === cur)) setCur(displayOrder(report.items).find((i) => i.state === 'pending')?.id ?? report.items[0]?.id ?? null)
  }, [report, cur])

  async function act(f: () => Promise<DreamReport>, after?: (r: DreamReport) => void) {
    setBusy(true)
    try {
      const r = await f()
      props.onReport(r)
      after?.(r)
    } catch (e) {
      props.onNotice(errText(e))
    } finally {
      setBusy(false)
    }
  }

  /** 点一条：中间开它（挪老图那条开它自己的预览） */
  const open = (it: DreamItem) => (it.oldImages ? (setCur(it.id), props.onPreviewImages(it.id)) : openDream(it.id))

  function onKey(e: React.KeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return
    const it = items.find((i) => i.id === cur)
    if (isKey(e, 'dream-next')) (e.preventDefault(), stepDream(1))
    else if (isKey(e, 'dream-prev')) (e.preventDefault(), stepDream(-1))
    // 词条的「创建词条」要起草一页，在中间那颗按钮上做（这里 ⌘↵ 只把它开到中间）
    else if (it && it.state === 'pending' && isKey(e, 'dream-take')) (e.preventDefault(), it.group === 'entry' ? openDream(it.id) : void actOn('take', it))
    else if (it && it.state === 'pending' && actNames(it)[0] && isKey(e, 'dream-drop')) (e.preventDefault(), void actOn('drop', it))
  }

  const does = dreamDoes(props.settings)
  const list = displayOrder(items)
  const c = counts(items)
  const k = kinds(items)
  const links = newLinks(items)
  const done = list.filter((i) => i.state !== 'pending')
  const curAt = list.findIndex((i) => i.id === cur)
  const bar = cellsW > 0 && list.length > 0 && (cellsW - CELL_GAP * (list.length - 1)) / list.length < CELL_MIN
  /** 改完直接收下的那几条（一键撤回） */
  const auto = report?.autoTaken ? items.filter((i) => i.taken === report.autoTaken) : []
  const takeAll = () => {
    const ids = items.filter((i) => i.state === 'pending').map((i) => i.id)
    void act(
      // 编辑器里刚打、还没自动保存的字先存盘，和梦游的改动一起合（不然收下后那次保存把梦游改的当成「外面改了」）
      async () => (expectDreamChange(items.filter((i) => i.state === 'pending')), await NoteDoc.saveAll(), window.cn.dreamTakeAll()),
      (r) => props.onNotice(takenSay(ids, r) ?? t('已全部收下')),
    )
  }
  return (
    <aside className="side dream-panel" aria-label={t('梦游报告')} tabIndex={-1} onKeyDown={onKey}>
      <div className="rhead">
        <Codicon name="wand" size={16} />
        <b>{t('梦游报告')}</b>
        {report && !running && <span className="meta num">{dreamWhen(report)}</span>}
        <span className="sp" />
        <button className="iconbtn" aria-label={t('关闭梦游报告')} onClick={props.onClose}>
          <Codicon name="close" size={14} />
        </button>
      </div>
      <div className="dlist">
        {running && <div className="dsum">{does ? t('梦游中：{does}…', { does }) : t('梦游中…')}</div>}
        {!running && !report && (
          <div className="dsum dempty">
            <p>{t('暂无报告')}</p>
            <button className="btn btn-sm" disabled={busy} onClick={() => void act(() => window.cn.dreamNow())}>
              <AiIcon job="dream" size={14} />
              {t('立即梦游')}
            </button>
          </div>
        )}
        {!running && report && !items.length && <div className="dsum">{t('没有要处理的')}</div>}
        {!running && report && items.length > 0 && (
          <>
            <div className="dprog" data-testid="dream-progress">
              <div className="l num" data-testid="dream-count">
                <b>{c.left}</b> {t('未处理', { ctx: '梦游进度' })}
                <OK />
                {c.taken}
                <NO />
                {c.dropped}
              </div>
              {/* 一格不到 8 宽（几十条）时连成一根条，现在这条一个小点 */}
              <div className={'cells' + (bar ? ' bar' : '')} ref={cellsRef} data-testid="dream-cells">
                {list.map((i, n) => (
                  <button
                    key={i.id}
                    className={(i.state === 'taken' ? 'taken' : i.state === 'dropped' ? 'dropped' : nav.seen.has(i.id) ? 'seen' : '') + (i.id === cur ? ' cur' : '')}
                    aria-label={`${n + 1} · ${rowTitle(i)}`}
                    data-tip={rowTitle(i)}
                    data-side="below"
                    onClick={() => open(i)}
                  />
                ))}
                {bar && curAt >= 0 && <span className="dot" data-testid="dream-cells-dot" style={{ left: `${((curAt + 0.5) / list.length) * 100}%` }} />}
              </div>
            </div>
            <div className="dsum2" data-testid="dream-summary">
              {t('修改')} <b className="num">{k.body}</b> · {t('提醒')} <span className="num">{k.remind}</span>
              {links > 0 && (
                <button className="dlink" data-testid="dream-growth-link" onClick={() => openGrowth(nightOf(report.started))}>
                  <Sym icon="link" tone="acc" />
                  {t('新链接 {n} · 在生长图中查看', { n: links })}
                </button>
              )}
            </div>
            {report.roles?.guess && (
              <div className="dnote1" data-testid="dream-roles-hint">
                <Sym icon="warning" tone="warn" />
                <span className="truncate">{t('{n} 个文件夹角色未确认', { n: report.roles.guessed.length })}</span>
                <button className="dlink" onClick={props.onOpenRoles}>
                  {t('确认')}
                </button>
              </div>
            )}
            {auto.length > 0 && (
              <div className="dnote1" data-testid="dream-auto">
                <OK />
                <span className="truncate">{t('已直接收下 {n} 处', { n: auto.length })}</span>
                <button className="dlink" disabled={busy || pv.busy} onClick={() => void pv.undo({ ids: auto.map((i) => i.id), taken: report.autoTaken! })}>
                  {t('撤销')}
                </button>
              </div>
            )}
            {/* 可视化排最上面、一张一张卡（task-o45xb） */}
            <VizCards busy={busy || props.acting} />
            {ORDER.map((g) => {
              const its = g === 'viz' ? [] : list.filter((i) => i.group === g && i.state === 'pending')
              if (!its.length) return null
              return (
                <Fragment key={g}>
                  <div className="dr-grp" data-testid="dream-group">
                    <GroupSym g={g} />
                    {groupName(g)}
                    <span className="num">· {its.length}</span>
                    {g === 'file' && (
                      <button className="dlink why" disabled={!pv.on && !pv.moves.length} data-tip={t('左栏换成文件树，看移动后的样子')} data-side="below" onClick={() => pv.setOn(!pv.on)}>
                        {pv.on ? t('回到报告') : t('在文件树中显示')}
                      </button>
                    )}
                  </div>
                  {its.map((it) => (
                    <Row key={it.id} item={it} on={it.id === cur} seen={nav.seen.has(it.id)} onOpen={() => open(it)} />
                  ))}
                </Fragment>
              )
            })}
            {left === 0 && (
              <div className="dsum2 dall" data-testid="dream-all-done">
                <OK />
                {t('全部已处理')}
              </div>
            )}
            {done.length > 0 && (
              <>
                <button
                  className="ddoneh"
                  aria-expanded={showDone}
                  data-testid="dream-done-head"
                  onClick={() => {
                    setShowDone(!showDone)
                    // 展开时这一组整个滚进左栏（底下的几行不被底栏挡住）
                    if (!showDone) requestAnimationFrame(() => [...document.querySelectorAll('.dream-panel .ddone')].at(-1)?.scrollIntoView({ block: 'nearest' }))
                  }}
                >
                  <Codicon name={showDone ? 'chevron-down' : 'chevron-right'} size={12} />
                  {t('已处理 · {n}', { n: done.length })}
                </button>
                {showDone &&
                  done.map((it) => (
                    <div key={it.id} className="ddone" data-testid="dream-done">
                      {it.state === 'taken' ? <OK /> : <NO />}
                      <button className="n" onClick={() => open(it)}>
                        {rowTitle(it)}
                      </button>
                      {canUndo(it) && (
                        <button className="btn btn-ghost btn-xs" disabled={busy || props.acting} onClick={() => void undoItem(it)}>
                          {t('撤销')}
                        </button>
                      )}
                    </div>
                  ))}
              </>
            )}
          </>
        )}
      </div>
      {report && items.length > 0 && !running && (
        <div className="dfoot">
          <button className={'dlink dstat' + (stats ? ' on' : '')} data-testid="dream-stats" aria-expanded={!!stats} onClick={(e) => setStats(stats ? null : e.currentTarget)}>
            {t('统计')}
            <Codicon name="chevron-up" size={12} />
          </button>
          <button className="btn" data-testid="dream-take-all" disabled={busy || props.acting || !left} onClick={takeAll}>
            <Codicon name="check" size={14} />
            {t('全部收下')}
          </button>
        </div>
      )}
      {stats && report && <Stats report={report} anchor={stats} onClose={() => setStats(null)} onNotice={props.onNotice} />}
    </aside>
  )
}

/** 一行：标题（双链、待定后面「→ 链到哪」）+ 没看过的小圆点；第二行原句（变成链接的字淡底）或名词短语；上次收下时合不上的写原因 */
function Row(props: { item: DreamItem; on: boolean; seen: boolean; onOpen(): void }) {
  const { item } = props
  const title = rowTitle(item)
  const to = rowTo(item)
  const r2 = row2(item)
  const ref = useRef<HTMLButtonElement>(null)
  const fit = useToFit(ref, title, to, !props.seen)
  const toEl = to && (
    <span className="to" style={fit.min ? ({ '--to-min': `${fit.min}px` } as React.CSSProperties) : undefined}>
      {to}
    </span>
  )
  return (
    <button ref={ref} className={'srow' + (props.on ? ' on' : '')} data-testid="dream-item" data-group={item.group} data-id={item.id} data-wrap={fit.wrap || undefined} onClick={props.onOpen}>
      <span className="r1">
        {/* 和去向同一行时标题不跟着缩（缩一点点就会省略掉两个字），宽到 tMax 为止，剩下的给去向 */}
        <span className="t" style={to && !fit.wrap && fit.tMax ? { flexShrink: 0, maxWidth: fit.tMax } : undefined}>
          {title}
        </span>
        {!fit.wrap && toEl}
        {!props.seen && <span className="unread" aria-label={t('未读')} />}
      </span>
      {item.conflict ? (
        <span className="r2 err" data-testid="dream-conflict">
          {t('未收下：{why}', { why: item.conflict })}
        </span>
      ) : (
        <span className="r2">
          {fit.wrap && toEl}
          {markParts(r2.text, r2.marks).map((p, i) => (p.on ? <mark key={i}>{p.s}</mark> : <Fragment key={i}>{p.s}</Fragment>))}
        </span>
      )}
    </button>
  )
}

let measureCtx: CanvasRenderingContext2D | null = null
/** 一段字在这个元素的字体下有多宽（不排版，canvas 量） */
function textW(s: string, el: Element): number {
  measureCtx ??= document.createElement('canvas').getContext('2d')
  if (!measureCtx) return 0
  const cs = getComputedStyle(el)
  measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  return measureCtx.measureText(s).width
}

/**
 * 一行放不下标题和「→ 去向」时怎么让（复审 11-27）：先截去向，截到「→ 两个字…」那么宽（min）就不再缩，再截标题（标题最宽 tMax）；
 * 标题连 10 个字都保不住时，去向挪到第二行行首（wrap），标题独占第一行。左栏拖宽拖窄时重量
 */
function useToFit(ref: React.RefObject<HTMLButtonElement | null>, title: string, to: string | null, dot: boolean): { wrap: boolean; min: number; tMax: number } {
  const [fit, setFit] = useState({ wrap: false, min: 0, tMax: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !to) return setFit((f) => (f.wrap || f.min ? { wrap: false, min: 0, tMax: 0 } : f))
    const r1 = el.querySelector('.r1')!
    const tEl = el.querySelector('.r1 .t')!
    const measure = () => {
      const toEl = el.querySelector('.to')
      const w = r1.clientWidth
      if (!w || !toEl) return
      const gap = parseFloat(getComputedStyle(r1).columnGap) || 6
      const avail = w - (dot ? 6 + gap : 0)
      const chars = [...title]
      // 保住 10 个字：10 个字加后面的「…」（标题本来不到 10 个字就是整个标题）
      const keep = chars.length > 10 ? textW(chars.slice(0, 10).join('') + '…', tEl) : textW(title, tEl)
      const toW = textW(`→ ${to}`, toEl)
      const min = Math.ceil(Math.min(toW, textW(`→ ${[...to].slice(0, 2).join('')}…`, toEl)))
      const tMax = Math.floor(avail - gap - min)
      const wrap = tMax < keep + 1
      setFit((f) => (f.wrap === wrap && f.min === min && f.tMax === tMax ? f : { wrap, min, tMax }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, title, to, dot])
  return fit
}

/** 底部「统计」弹层（现有的弹层组件 Popover，底色同全软件的弹层）：这晚的账、没做成的几步、查看日志 */
function Stats(props: { report: DreamReport; anchor: HTMLElement; onClose(): void; onNotice(text: string): void }) {
  const rows = statsOf(props.report)
  return (
    <Popover anchor={props.anchor} label={t('统计')} className="dstats" onClose={props.onClose}>
      <h5>{t('统计')}</h5>
      <ul data-testid="dream-stats-pop">
        {rows.map((r) => (
          <li key={r.what}>
            <b className="num">{r.n}</b>
            <span>{r.what}</span>
          </li>
        ))}
      </ul>
      {props.report.notes.length > 0 && (
        <ul className="notes">
          {props.report.notes.map((n) => (
            <li key={n}>
              <Sym icon="warning" tone="warn" />
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}
      <button className="dlink" onClick={() => void window.cn.dreamShowLog().catch((e: unknown) => props.onNotice(errText(e)))}>
        {t('查看日志')}
      </button>
    </Popover>
  )
}
