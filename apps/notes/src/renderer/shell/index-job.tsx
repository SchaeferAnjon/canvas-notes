/**
 * 底栏「后台在做的事」里的建索引那一件（2026-11-25 收件箱「第一次打开 CPU 直接占满」：第一次打开一个库要读全部 PDF、算向量，
 * 以前只有 ⌘K 和设置里看得到在忙什么）。
 * 2026-11-26 用户（导入 Obsidian 库以后）：「这个新建索引的时候呢，可以放在我们底部的导航栏里面，这样你可以看到进度。」
 * 写「建索引 120/900」，后面一条细进度；A、B 都单独写在底栏（B 不收进「后台 N 件」）。字照 DESIGN.md「界面文字」：软件惯用的名词动词，不写旁白。
 * 点开是详情：阶段（全文 · PDF / 向量 / 向量 · 换模型重建）、进度、已用、约剩，最下面「搜索设置…」到设置「按意思找」那一行。建索引没有暂停，详情里也不放。
 * 忙不到 2 秒的不出（平时打开库时扫一遍、改了一篇重算一下，一闪就没）；建完自己没了，不报「建好了」。
 * 下载本机模型（bge-m3）照旧一句百分比带细进度，点了到设置那一行。
 */
import { Codicon } from '@cn/design'
import { useEffect, useRef, useState } from 'react'
import type { EmbedModelStatus, SearchStatus } from '../../shared/search'
import { useT } from '../i18n'
import { openSettingsAt } from '../settings/jump'
import { MenuItem } from './Shell'
import type { Job } from './StatusBar'

/** 忙了多久才出 */
export const INDEX_JOB_DELAY_MS = 2000
/** 约剩按最近这么久的快慢估（2026-11-27 用户定：按最近半分钟的速度估） */
export const ETA_WINDOW_MS = 30_000
/** 这一阶段（暂停过就从「继续」算起）量够这么久才估；没量够不估、不写，不在开头估多 */
export const ETA_MIN_MS = 15_000

type T = ReturnType<typeof useT>
const pct = (done: number, total: number) => Math.min(99, Math.floor((done / Math.max(1, total)) * 100))

/** 在建的是哪一层：全文（读 PDF 里的字）、向量（按意思找，算每一段）、向量换成大模型重建一份 */
export type IndexLayer = 'text' | 'embed' | 'big'

export interface IndexJobNow {
  icon: Job['icon']
  text: string
  /** 有几个、共几个（下模型是字节） */
  progress?: { done: number; total: number }
  layer?: IndexLayer
  /** 用户点了暂停 */
  paused?: boolean
}

/** 现在这一句；不在忙的时候 null（纯函数，单元测试用） */
export function indexJobText(s: SearchStatus | null, e: EmbedModelStatus | null, t: T): IndexJobNow | null {
  if (e?.phase === 'downloading') return { icon: 'cloud-download', text: t('下载本机模型 {pct}%', { pct: pct(e.got, e.size) }), progress: { done: e.got, total: e.size } }
  if (e?.phase === 'verifying') return { icon: 'cloud-download', text: t('校验本机模型') }
  const paused = !!s?.paused
  const job = (layer: IndexLayer, done: number, total: number): IndexJobNow => {
    const n = { done: Math.min(done, total), total }
    return { icon: 'search', layer, progress: { done, total }, text: paused ? t('建索引 {done}/{total} · 已暂停', n) : t('建索引 {done}/{total}', n), ...(paused ? { paused } : {}) }
  }
  // 大模型那份在读 PDF 的字、还没切出段数时 total 是 0：照样算在建，不写数（设计复审：一直 0% 看着像卡住），不然底栏这一件一会儿没一会儿有
  if (e?.phase === 'indexing') return e.total > 0 ? job('big', e.done, e.total) : { icon: 'search', layer: 'big', text: paused ? t('建索引 · 已暂停') : t('建索引…'), ...(paused ? { paused } : {}) }
  if (s?.phase === 'text' && s.total > 0) return job('text', s.done, s.total)
  if (s?.phase === 'embed' && s.total > 0) return job('embed', s.done, s.total)
  return null
}

/** 几秒说成「42秒」「3分20秒」「1小时5分」 */
export function spent(ms: number, t: T): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return t('{n} 秒', { n: s })
  const m = Math.floor(s / 60)
  if (m < 60) return t('{m} 分 {s} 秒', { m, s: s % 60 })
  return t('{h} 小时 {m} 分', { h: Math.floor(m / 60), m: m % 60 })
}

/** 这一阶段量到的进度：[时刻, 做到第几个]，从开始（或「继续」）起，老于半分钟的只留最近的一个当起点 */
export type Samples = [number, number][]

/** 记一笔；老于 ETA_WINDOW_MS 的扔掉，但留窗口外最近的那一个当起点（量够没有看 first） */
export function addSample(m: { first: number; samples: Samples }, at: number, done: number) {
  m.samples.push([at, done])
  while (m.samples.length > 2 && m.samples[1]![0] <= at - ETA_WINDOW_MS) m.samples.shift()
}

/** 约剩：按最近半分钟的快慢往后推；这一阶段量了不到 15 秒、这半分钟没往前走时 null（不估、不写） */
export function eta(m: { first: number; samples: Samples }, total: number, t: T): string | null {
  const last = m.samples.at(-1)
  const from = m.samples[0]
  if (!last || !from || last[0] - m.first < ETA_MIN_MS) return null
  const got = last[1] - from[1]
  const dt = last[0] - from[0]
  if (got <= 0 || dt <= 0) return null
  const left = ((total - last[1]) / got) * dt
  if (left < 60_000) return t('不到 1 分钟')
  const min = Math.ceil(left / 60_000)
  if (min < 90) return t('{n} 分钟', { n: min })
  return t('{n} 小时', { n: Math.round(min / 6) / 10 })
}

interface Meter {
  key: string
  /** 这一阶段从什么时候开始量（暂停过就是「继续」的时刻） */
  first: number
  samples: Samples
  total: number
}

/** 「已用」不算暂停着的那几段 */
interface Clock {
  since: number
  pausedMs: number
  pausedAt: number | null
}
const used = (c: Clock, now: number) => now - c.since - c.pausedMs - (c.pausedAt === null ? 0 : now - c.pausedAt)

/** 点开的详情：自己每秒走一下（「已用」在动），不带着整个窗口每秒重画 */
function IndexDetail(props: { now: IndexJobNow; clock: React.RefObject<Clock | null>; meter: React.RefObject<Meter | null> }) {
  const t = useT()
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  const { now } = props
  const m = props.meter.current
  const c = props.clock.current
  const p = now.progress
  const layer = now.layer === 'text' ? t('全文 · PDF') : now.layer === 'embed' ? t('向量') : t('向量 · 换模型重建')
  const count = !p ? t('切段中') : now.layer === 'text' ? t('{done}/{total} 个 PDF', { done: Math.min(p.done, p.total), total: p.total }) : t('{done}/{total} 段', { done: Math.min(p.done, p.total), total: p.total })
  const left = !now.paused && m && p ? eta(m, p.total, t) : null
  const [busy, setBusy] = useState(false)
  const toggle = () => {
    setBusy(true)
    void window.cnSearch.setPaused(!now.paused).finally(() => setBusy(false))
  }
  return (
    <div className="idx-pop" data-testid="index-detail">
      <div className="mh">{now.paused ? t('搜索索引 · 已暂停') : t('搜索索引')}</div>
      <dl>
        <dt>{t('阶段')}</dt>
        <dd>{layer}</dd>
        <dt>{t('进度')}</dt>
        <dd className="num">{count}</dd>
        {p && (
          <dd className={'bar' + (now.paused ? ' off' : '')} aria-hidden>
            <i style={{ width: `${pct(p.done, p.total)}%` }} />
          </dd>
        )}
        <dt>{t('已用')}</dt>
        <dd className="num">{c ? spent(used(c, Date.now()), t) : ''}</dd>
        {left && (
          <>
            <dt>{t('约剩')}</dt>
            <dd className="num">{left}</dd>
          </>
        )}
      </dl>
      <div className="ms" />
      <MenuItem icon={now.paused ? 'play' : 'debug-pause'} label={now.paused ? t('继续') : t('暂停')} disabled={busy} onClick={toggle} />
      <MenuItem icon="settings-gear" className="go" label={t('搜索设置…')} right={<Codicon name="chevron-right" size={12} />} onClick={() => openSettingsAt('semantic')} />
    </div>
  )
}

export function useIndexJob(): Job | null {
  const t = useT()
  const [s, setS] = useState<SearchStatus | null>(null)
  const [e, setE] = useState<EmbedModelStatus | null>(null)
  const [since, setSince] = useState<number | null>(null)
  const [, tick] = useState(0)
  const meter = useRef<Meter | null>(null)
  const clock = useRef<Clock | null>(null)
  useEffect(() => {
    let live = true
    void window.cnSearch.status().then((v) => live && setS(v))
    void window.cn.embedStatus().then((v) => live && setE(v))
    const offS = window.cnSearch.onStatus(setS)
    const offE = window.cn.onEmbed(setE)
    return () => ((live = false), offS(), offE())
  }, [])
  const now = indexJobText(s, e, t)
  const busy = !!now
  useEffect(() => {
    if (!busy) return setSince(null)
    setSince((x) => x ?? Date.now())
    const timer = setTimeout(() => tick((n) => n + 1), INDEX_JOB_DELAY_MS)
    return () => clearTimeout(timer)
  }, [busy])
  const at = Date.now()
  // 已用：从开始忙起，暂停着的那几段不算
  if (since === null) clock.current = null
  else {
    const c = (clock.current ??= { since, pausedMs: 0, pausedAt: null })
    if (now?.paused && c.pausedAt === null) c.pausedAt = at
    if (!now?.paused && c.pausedAt !== null) ((c.pausedMs += at - c.pausedAt), (c.pausedAt = null))
  }
  // 这一阶段的进度轨迹（换阶段、换总数、暂停过就从头量）：估约剩用
  if (now?.progress && !now.paused) {
    const key = `${now.layer ?? now.icon}:${now.progress.total}`
    const m = meter.current
    if (!m || m.key !== key || now.progress.done < (m.samples.at(-1)?.[1] ?? 0)) meter.current = { key, first: at, samples: [[at, now.progress.done]], total: now.progress.total }
    else if (m.samples.at(-1)![1] !== now.progress.done) addSample(m, at, now.progress.done)
  } else meter.current = null
  if (!now || since === null || at - since < INDEX_JOB_DELAY_MS) return null
  if (now.icon === 'cloud-download') return { id: 'index', icon: now.icon, text: now.text, ...(now.progress ? { progress: now.progress } : {}), onClick: () => openSettingsAt('semantic') }
  return {
    id: 'index',
    icon: now.icon,
    text: now.text,
    ...(now.progress ? { progress: now.progress } : {}),
    ...(now.paused ? { paused: true } : {}),
    detail: <IndexDetail now={now} clock={clock} meter={meter} />,
  }
}
