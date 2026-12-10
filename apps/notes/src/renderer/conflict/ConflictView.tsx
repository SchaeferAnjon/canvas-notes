/**
 * 同步冲突（task-urq7b，方案页「合并方案.html」做法 1，用户 12-09 选的推荐）：
 * - ConflictBanner：那一篇顶上一条「冲突 · 这台 Mac 11月26日 16:43 · iPad 11月26日 16:44」，右边「解决冲突」；
 * - ConflictView：点开后中间换成解决页：左边这台的、右边另一台的，两边一样的段收成一行灰字，不一样的每处左右各一个勾；
 *   笔迹、别的文件整份三选一；底下一行说勾出来是什么，四颗按钮，「完成合并」是唯一的实心按钮。
 * 切段、对齐、拼回去用 @cn/format 的 conflictHunks / applyPicks（iPad 照同一份移植）；写回、副本进废纸篓、提交在主进程（main/sync-conflicts.ts）。
 * 界面文字照 DESIGN.md「界面文字」：冲突、解决冲突、保留、都保留、完成合并（VS Code 合并编辑器、Apple「保留」的叫法）
 */
import { Codicon } from '@cn/design'
import { applyPicks, conflictHunks, type ConflictHunk, type ConflictPick, type ConflictSide } from '@cn/format'
import { presentableDiff } from '@codemirror/merge'
import { Fragment, useEffect, useMemo, useState } from 'react'
import type { ConflictDetail, ConflictItem } from '../../shared/api'
import { clock, dateText } from '../../shared/when'
import { useT } from '../i18n'
import { sidesOf } from './store'
import './conflict.css'

/** 一串段里第一个小节标题的字（一级标题是这篇的名字，只在没有别的标题时用），同 @cn/format conflictHunks 的 title */
function titleIn(paras: readonly string[]): string | null {
  let top: string | null = null
  for (const p of paras) {
    const m = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(p.split('\n')[0] ?? '')
    if (!m) continue
    if (m[1]!.length > 1) return m[2]!
    top ??= m[2]!
  }
  return top
}

const timeOf = (s: ConflictSide) => {
  const ms = Date.parse(s.at)
  return Number.isNaN(ms) ? s.at : `${dateText(ms)} ${clock(ms)}`
}
/** 自动提交的套话不写（「更新 1 个文件：…」「iPad：更新 1 个文件」；「移动」以前写「挪了」，旧提交照认），AI、手写的说明写 */
const noteOf = (s: ConflictSide) => (s.subject && !/^(更新|新增|删除|移动|挪了|iPad：|iPhone：|同步)/.test(s.subject) ? s.subject : null)

/** 一边叫什么：本机那一边写「本机」（家族词表，不写「这台 Mac」），另一边只写设备名 */
function useWho() {
  const t = useT()
  return (s: ConflictSide, mine: boolean) => (mine ? t('本机') : s.device)
}

/** 一边：设备名和是不是本机。带设备名的句子本机一句、设备名一句（设备名只有 Mac、iPad、iPhone，是西文，和中文之间空一格：「保留 iPad 的」「保留本机的」） */
type Side = { device: string; mine: boolean }

/** 那一篇顶上的提示条（一篇上有好几条冲突时写第一条的两台设备和时间） */
export function ConflictBanner(props: { items: ConflictItem[]; onResolve(): void }) {
  const t = useT()
  const who = useWho()
  // 左边这台的（规则第五节）
  const { left: a, right: b, leftIsMine } = sidesOf(props.items[0]!)
  return (
    <div className="cf-banner" role="status" data-testid="conflict-banner">
      <i className="gdot err" />
      <span className="t">
        {t('冲突')}
        <span className="s">
          {' · '}
          {who(a, leftIsMine)} {timeOf(a)} · {who(b, false)} {timeOf(b)}
        </span>
      </span>
      <button className="btn btn-sm" data-testid="conflict-open" onClick={props.onResolve}>
        {t('解决冲突')}
      </button>
    </div>
  )
}

/** 一处不一样的两块：和另一边不一样的字标底色（左绿右红，照方案页的图） */
function marked(mine: string, other: string, side: 'a' | 'b'): React.ReactNode[] {
  const changes = presentableDiff(side === 'a' ? other : mine, side === 'a' ? mine : other)
  const out: React.ReactNode[] = []
  let at = 0
  changes.forEach((ch, i) => {
    const [from, to] = side === 'a' ? [ch.fromB, ch.toB] : [ch.fromA, ch.toA]
    if (from > at) out.push(mine.slice(at, from))
    if (to > from) out.push(side === 'a' ? <ins key={i}>{mine.slice(from, to)}</ins> : <del key={i}>{mine.slice(from, to)}</del>)
    at = to
  })
  if (at < mine.length) out.push(mine.slice(at))
  return out
}

type Whole = 'mine' | 'theirs' | 'both'

/**
 * 解决页：items 是挂在同一篇上的几条（笔记本身一条、它的笔迹一条），或一个别的文件的一条。
 * onDone：完成合并以后（主进程已经写回、提交、开始同步）；onCancel：不解决了，回到原来那一页
 */
export function ConflictView(props: { items: ConflictItem[]; onDone(): void; onCancel(): void; onError(text: string): void }) {
  const t = useT()
  const who = useWho()
  const [details, setDetails] = useState<ConflictDetail[] | null>(null)
  /** 完成合并时主进程说两版在打开之后又改过：加一重读 */
  const [reads, setReads] = useState(0)
  // 解决的是打开时那几条：点完「完成合并」，底栏刷新冲突列表、这几条没了，界面在 onDone 关掉这一页以前还会再画一次，
  // 这时 props.items 已经是空的（以前取 items[0] 当场报错，整篇显示「这一块出错了」）
  const [opened, setOpened] = useState(props.items)
  if (props.items.length && props.items !== opened && props.items.map((c) => c.id).join(',') !== opened.map((c) => c.id).join(',')) setOpened(props.items)
  const items = props.items.length ? props.items : opened
  const ids = items.map((c) => c.id).join(',')
  useEffect(() => {
    let live = true
    void Promise.all(items.map((c) => window.cn.conflictDetail(c.id))).then(
      (d) => live && setDetails(d),
      (e: Error) => live && props.onError(String(e.message ?? e)),
    )
    return () => {
      live = false
    }
    // 同一组冲突只读一次（完成合并时对不上指纹再读）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, reads])

  const md = details?.find((d) => d.kind === 'md') ?? null
  const wholes = details?.filter((d) => d.kind !== 'md') ?? []
  /** 左边这台的：这台是副本那边（发现冲突的这台）就是副本，这台是原处那边就是原处（sidesOf） */
  const head = md ?? wholes[0] ?? null
  const cols = head ? sidesOf(head) : null
  const leftText = md ? ((sidesOf(md).leftIsCopy ? md.copyText : md.kept) ?? '') : ''
  const rightText = md ? ((sidesOf(md).leftIsCopy ? md.kept : md.copyText) ?? '') : ''
  const hunks: ConflictHunk[] = useMemo(() => (md ? conflictHunks(leftText, rightText) : []), [md, leftText, rightText])
  const diffs = hunks.filter((h) => !h.same).length
  const sameParas = hunks.reduce((n, h) => n + (h.same ? h.paras.length : 0), 0)
  const [picks, setPicks] = useState<ConflictPick[]>([])
  const [whole, setWhole] = useState<Record<string, Whole>>({})
  const [saving, setSaving] = useState(false)
  useEffect(() => setPicks(hunks.filter((h) => !h.same).map(() => 'both')), [hunks])

  if (!details || !cols) return <div className="cf-view" data-testid="conflict-view" aria-busy="true" />
  const left = who(cols.left, cols.leftIsMine)
  const right = who(cols.right, false)
  const L: Side = { device: cols.left.device, mine: cols.leftIsMine }
  const R: Side = { device: cols.right.device, mine: false }
  /** 两边都勾时谁在前：一律副本那边（发现冲突的那台）在前，两台都选「都保留」时拼出来的一样，合起来不会同一段出现两次（审查第 9 条） */
  const first = cols.leftIsCopy ? 'left' : 'right'
  const pickOf = (i: number) => picks[i] ?? 'both'
  const toggle = (i: number, side: 'left' | 'right') => {
    const p = pickOf(i)
    const has = { left: p === 'left' || p === 'both', right: p === 'right' || p === 'both' }
    has[side] = !has[side]
    const next: ConflictPick = has.left && has.right ? 'both' : has.left ? 'left' : has.right ? 'right' : 'none'
    setPicks((ps) => ps.map((x, k) => (k === i ? next : x)))
  }
  const all = (p: ConflictPick, w: Whole) => {
    setPicks((ps) => ps.map(() => p))
    setWhole(Object.fromEntries(wholes.map((d) => [d.id, w])))
  }
  /** 底下那一行：现在勾出来是什么 */
  const said = (() => {
    if (!diffs) return ''
    if (diffs === 1) {
      const p = pickOf(0)
      const s = p === 'both' ? (first === 'left' ? L : R) : p === 'left' ? L : R
      if (p === 'both') return s.mine ? t('勾了两边：两段都留，本机的在前') : t('勾了两边：两段都留，{device} 的在前', { device: s.device })
      if (p !== 'none') return s.mine ? t('只勾了本机的') : t('只勾了 {device} 的', { device: s.device })
      return t('一处都没勾：这一处两边都不要')
    }
    const n = (k: ConflictPick) => picks.filter((p) => p === k).length
    const only = (s: Side, c: number) => (s.mine ? t('{n} 处只留本机的', { n: c }) : t('{n} 处只留 {device} 的', { n: c, device: s.device }))
    return t('{n} 处里：{both} 处两边都留，{keepLeft}，{keepRight}，{none} 处都不要', { n: diffs, both: n('both'), keepLeft: only(L, n('left')), keepRight: only(R, n('right')), none: n('none') })
  })()

  async function finish() {
    setSaving(true)
    try {
      // 打开之后原处、副本又改过（另一台接着改了、同步拉了下来）：主进程不写，这里重读两版，用户再看一遍（审查第 2 条）
      const changed = async (r: Awaited<ReturnType<typeof window.cn.resolveConflict>>) => {
        if (!('changed' in r)) return false
        props.onError(t('已重新载入「{name}」：打开后有新的更改', { name: title }))
        setDetails(null)
        setReads((n) => n + 1)
        setSaving(false)
        return true
      }
      if (md && (await changed(await window.cn.resolveConflict(md.id, { kind: 'md', text: applyPicks(hunks, picks, leftText, first), stamp: md.stamp })))) return
      for (const d of wholes) if (await changed(await window.cn.resolveConflict(d.id, { kind: 'pick', pick: whole[d.id] ?? 'both', stamp: d.stamp }))) return
      props.onDone()
    } catch (e) {
      props.onError(String((e as Error).message ?? e))
      setSaving(false)
    }
  }

  const title = items.find((c) => c.kind === 'md')?.name ?? items[0]!.name
  /** 第 i 块是两边一样的一串、最后一段是小节标题、后面紧跟着不一样的一处：那个标题（不然 null） */
  const headBefore = (i: number): string | null => {
    const h = hunks[i]
    const last = h?.same ? h.paras[h.paras.length - 1]!.trimEnd() : ''
    return h?.same && hunks[i + 1] && !hunks[i + 1]!.same && /^\s{0,3}#{1,6}\s/.test(last) && !last.includes('\n') ? last : null
  }
  let k = -1
  return (
    <div className="cf-view" data-testid="conflict-view" onKeyDown={(e) => e.key === 'Escape' && props.onCancel()}>
      <div className="cf-head">
        <h3>
          {t('解决冲突')} · {title}
        </h3>
        {md && <span className="s">{t('{n} 处不一样 · 其余 {m} 段两边相同', { n: diffs, m: sameParas })}</span>}
        <button className="cf-x" aria-label={t('关闭')} data-tip={t('关闭')} data-side="below" onClick={props.onCancel}>
          <Codicon name="close" size={14} />
        </button>
      </div>
      {md ? (
        <div className="cf-cols">
          <div className="who">
            <b>{left}</b> · {timeOf(cols.left)}
            {noteOf(cols.left) && <> · {noteOf(cols.left)}</>}
          </div>
          <div className="who">
            <b>{right}</b> · {timeOf(cols.right)}
            {noteOf(cols.right) && <> · {noteOf(cols.right)}</>}
          </div>
          {hunks.map((h, i) => {
            if (h.same) {
              // 紧挨着不一样那一处的小节标题（「## 手写」）放进那一处的两块里当上下文（照方案页的图），这一串少数一段
              const paras = headBefore(i) ? h.paras.slice(0, -1) : h.paras
              if (!paras.length) return null
              const title = titleIn(paras)
              const label = title ? t('相同 · 「{title}」{n} 段', { title, n: paras.length }) : t('相同 · {n} 段', { n: paras.length })
              return (
                <Fragment key={i}>
                  <div className="cf-same">{label}</div>
                  <div className="cf-same">{label}</div>
                </Fragment>
              )
            }
            const at = ++k
            const p = pickOf(at)
            const a = h.left.join('').trimEnd()
            const b = h.right.join('').trimEnd()
            const ctx = headBefore(i - 1)
            return (
              <Fragment key={i}>
                <label className={'cf-blk add' + (p === 'left' || p === 'both' ? ' on' : '')} data-testid="conflict-left">
                  <input type="checkbox" checked={p === 'left' || p === 'both'} onChange={() => toggle(at, 'left')} />
                  <div className="x">
                    {ctx && <div className="ctx">{ctx}</div>}
                    {marked(a, b, 'a')}
                  </div>
                </label>
                <label className={'cf-blk del' + (p === 'right' || p === 'both' ? ' on' : '')} data-testid="conflict-right">
                  <input type="checkbox" checked={p === 'right' || p === 'both'} onChange={() => toggle(at, 'right')} />
                  <div className="x">
                    {ctx && <div className="ctx">{ctx}</div>}
                    {marked(b, a, 'b')}
                  </div>
                </label>
              </Fragment>
            )
          })}
        </div>
      ) : (
        <div className="cf-cols empty" />
      )}
      {wholes.map((d) => {
        const s = sidesOf(d)
        const w = whole[d.id] ?? 'both'
        const name = d.kind === 'ink' ? t('笔迹') : d.path.slice(d.path.lastIndexOf('/') + 1)
        return (
          <div className="cf-ink" key={d.id} data-testid={`conflict-whole-${d.kind}`}>
            <span className="t">{d.kind === 'ink' ? t('{name} · 两台都改过，不能逐笔挑', { name }) : t('{name} · 两台都改过', { name })}</span>
            <span className="seg" role="radiogroup">
              {(
                [
                  ['mine', s.leftIsMine ? t('本机的') : t('{device} 的', { device: s.left.device })],
                  ['theirs', t('{device} 的', { device: s.right.device })],
                  ['both', t('都保留')],
                ] as const
              ).map(([v, label]) => (
                <button key={v} role="radio" aria-checked={w === v} className={w === v ? 'on' : ''} onClick={() => setWhole((x) => ({ ...x, [d.id]: v }))}>
                  {label}
                </button>
              ))}
            </span>
          </div>
        )
      })}
      <div className="cf-foot">
        <span className="sp" data-testid="conflict-said">
          {said}
        </span>
        <button className="btn" onClick={() => all('left', 'mine')}>
          {L.mine ? t('保留本机的') : t('保留 {device} 的', { device: L.device })}
        </button>
        <button className="btn" onClick={() => all('right', 'theirs')}>
          {t('保留 {device} 的', { device: R.device })}
        </button>
        <button className="btn" onClick={() => all('both', 'both')}>
          {t('都保留')}
        </button>
        <button className="btn btn-primary" data-testid="conflict-finish" disabled={saving} onClick={() => void finish()}>
          {t('完成合并')}
        </button>
      </div>
    </div>
  )
}
