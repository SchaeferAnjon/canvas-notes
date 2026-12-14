/**
 * 读 PDF 问过的地方：纸里右边的小框（task-xcm5z）。12-14 用户看了 0.5.2 以前纸外的小框说「能不能恢复以前这样 但是呢 … 放到 PDF 里面」
 * （偏好「PDF 问答小框放纸内」，替换 11-23 的「纸内一列」竖条）。样子照 0.5.2 的页边标记（d5e12af79 … 3db2c689f）：
 * 每处问过的一个小框，对话图标加几轮，和那块框的上沿齐，问整页的在页顶；一页超过 3 处时前 2 个照常、第 3 个位置是「+N」，点开出这一页问过的列表。
 * 指着小框，页上那块显出问过的虚线框；点一下右栏切到笔记那一节、框闪一下（PdfTab 的 goThread）。
 * 放哪（placeMarks）：靠纸的右边、在纸里；那一行旁边的留白放不下整个小框就缩成只剩图标的小圆点，圆点也放不下才挂到纸外右边的留白里，
 * 不压正文。正文多宽照这一页文字层量（textRows，记成这一页上的比例，缩放时不用重量）。小框是纸的一部分：跟着纸滚、跟着比例走。
 */
import { Codicon } from '@cn/design'
import { useDismiss } from '@cn/design/dismiss'
import { useEffect, useRef, useState } from 'react'
import type { ReadingThread } from '../../shared/reading'
import { t as tNow } from '../../shared/i18n'
import { when } from '../../shared/when'

/** 文字层里的一小段字：这一页上的比例（上沿、下沿、右沿） */
export interface TextRow {
  t: number
  b: number
  r: number
}

export interface Placed {
  key: string
  /** 一处问过的；「+N」是收起来的那几处 */
  ts: ReadingThread[]
  more: boolean
  /** 这一页上的像素（跟着比例） */
  top: number
  left: number
  w: number
  h: number
  /** 只剩图标的小圆点 */
  dot: boolean
  /** 纸里放不下，挂在纸外右边 */
  out: boolean
}

/** 小框高、离纸边、离字最少；小圆点的大小、离纸边、离字最少 */
const PILL_H = 20
const PILL_EDGE = 4
const PILL_GAP = 4
const DOT = 14
const DOT_EDGE = 2
const DOT_GAP = 3
/** 挂到纸外时离纸边 */
const OUT_GAP = 4
/** 上下挨着的两个小框至少隔开 */
const STACK = 4
/** 11 号等宽数字一个字宽（取宽一点） */
const DIGIT = 6.5
/** 一页最多这么多个，再多第 3 个起合成「+N」 */
const MAX_SHOWN = 3

/** 小框多宽：左右各 6，对话图标 12 和数字隔 3；「+N」没有图标；最窄 26（同 0.5.2） */
export const pillWidth = (label: string, icon: boolean) => Math.max(26, Math.ceil(12 + (icon ? 15 : 0) + label.length * DIGIT))

/** 照上沿排好，算每个小框放在哪（像素，这一页的宽高 W、H）；rows 是 null 时这一页的字还没量，按没有字放 */
export function placeMarks(threads: ReadingThread[], W: number, H: number, rows: TextRow[] | null, label: (t: ReadingThread) => string): Placed[] {
  const sorted = [...threads].sort((a, b) => (a.rect ? a.rect[1] : -1) - (b.rect ? b.rect[1] : -1))
  const shown = sorted.length > MAX_SHOWN ? sorted.slice(0, MAX_SHOWN - 1) : sorted
  const extra = sorted.length > MAX_SHOWN ? sorted.slice(MAX_SHOWN - 1) : []
  const items = [...shown.map((t) => ({ ts: [t], more: false, text: label(t) })), ...(extra.length ? [{ ts: extra, more: true, text: `+${extra.length}` }] : [])]
  /** 这一段高度上字最靠右到哪（像素） */
  const rightOf = (y0: number, y1: number) => {
    let r = 0
    for (const row of rows ?? []) if (row.b * H > y0 && row.t * H < y1) r = Math.max(r, row.r * W)
    return r
  }
  let floor = 0
  return items.map((it) => {
    const first = it.ts[0]!
    // 和框的上沿齐（照 0.5.2 往上提 2）；问整页的在页顶
    const anchor = first.rect ? first.rect[1] * H - 2 : 4
    const top = Math.min(Math.max(anchor, floor, 4), Math.max(4, H - PILL_H - 4))
    const w = pillWidth(it.text, !it.more)
    const base = { key: it.more ? `more-${first.id}` : first.id, ts: it.ts, more: it.more, top }
    let placed: Placed
    if (W - rightOf(top - 2, top + PILL_H + 2) >= w + PILL_EDGE + PILL_GAP) placed = { ...base, left: W - PILL_EDGE - w, w, h: PILL_H, dot: false, out: false }
    else if (W - rightOf(top - 2, top + DOT + 2) >= DOT + DOT_EDGE + DOT_GAP) placed = { ...base, left: W - DOT_EDGE - DOT, w: DOT, h: DOT, dot: true, out: false }
    else placed = { ...base, left: W + OUT_GAP, w: DOT, h: DOT, dot: true, out: true }
    floor = placed.top + placed.h + STACK
    return placed
  })
}

/** 量这一页文字层里每段字的范围（字形本身，不算行尾空格），记成比例 */
export function textRows(pageEl: HTMLElement): TextRow[] {
  const box = pageEl.getBoundingClientRect()
  const layer = pageEl.querySelector('.textLayer')
  if (!layer || !box.width || !box.height) return []
  const rows: TextRow[] = []
  const range = document.createRange()
  const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const end = n.data.trimEnd().length
    const start = n.data.length - n.data.trimStart().length
    if (end <= start) continue
    range.setStart(n, start)
    range.setEnd(n, end)
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue
      rows.push({ t: (r.top - box.top) / box.height, b: (r.bottom - box.top) / box.height, r: (r.right - box.left) / box.width })
    }
  }
  return rows
}

export function PdfMarks(p: {
  page: number
  /** 这一页的宽高（像素，跟着比例） */
  width: number
  height: number
  threads: ReadingThread[]
  /** 这一页的文字层画好了几次（变了就重量正文多宽） */
  textSeq: number
  pageEl(): HTMLElement | null
  rounds(id: string): number
  title(id: string): string
  /** 右栏笔记里正对着的那一处 */
  current: string | null
  /** 刚问的那一处：小框弹出来 */
  fresh: string | null
  /** 指着的那一处（页上显出问过的虚线框） */
  hover: string | null
  setHover(id: string | null): void
  onGo(t: ReadingThread): void
}) {
  const [rows, setRows] = useState<TextRow[] | null>(null)
  const [open, setOpen] = useState(false)
  const moreRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = p.pageEl()
    if (el?.querySelector('.textLayer')) setRows(textRows(el))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.textSeq])
  useDismiss(open, [moreRef, cardRef], (why) => why !== 'blur' && setOpen(false))

  const marks = placeMarks(p.threads, p.width, p.height, rows, (t) => String(p.rounds(t.id)))
  const more = marks.find((m) => m.more)
  const all = [...p.threads].sort((a, b) => (a.rect ? a.rect[1] : -1) - (b.rect ? b.rect[1] : -1))
  // 列表：「+N」下面 6、右边和它齐，下面放不下放到它上面
  const cardH = 26 + Math.min(all.length, 8) * 30 + 8
  const cardTop = more ? (more.top + more.h + 6 + cardH <= p.height ? more.top + more.h + 6 : Math.max(4, more.top - 6 - cardH)) : 0

  return (
    <div className="mkwrap" role="group" aria-label={tNow('第 {n} 页问过 {k} 处', { n: p.page, k: p.threads.length })} data-testid="pdf-marks">
      {marks.map((m) => {
        const t = m.ts[0]!
        const cls = 'mk' + (m.dot ? ' dot' : '') + (m.out ? ' out' : '')
        const style = { top: m.top, left: m.left, width: m.w, height: m.h }
        if (m.more)
          return (
            <button
              key={m.key}
              ref={moreRef}
              type="button"
              className={cls + ' more' + (open ? ' open' : '')}
              style={style}
              aria-label={tNow('还有 {n} 处', { n: m.ts.length })}
              aria-haspopup="menu"
              aria-expanded={open}
              data-testid="pdf-mark-more"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setOpen((v) => !v)}
            >
              {!m.dot && `+${m.ts.length}`}
              {/* 缩成小圆点时「+N」只剩「⋯」，几处写在名字和列表头里 */}
              {m.dot && <Codicon name="ellipsis" size={10} />}
            </button>
          )
        const k = p.rounds(t.id)
        return (
          <button
            key={m.key}
            type="button"
            className={cls + (p.hover === t.id ? ' on' : '') + (p.current === t.id ? ' cur' : '') + (p.fresh === t.id ? ' new' : '')}
            style={style}
            aria-label={tNow('第 {n} 页这里问过 {k} 轮', { n: p.page, k })}
            data-tip={p.title(t.id)}
            data-side="left"
            data-id={t.id}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerEnter={() => p.setHover(t.id)}
            onPointerLeave={() => p.setHover(null)}
            onClick={() => p.onGo(t)}
          >
            <Codicon name="comment" size={m.dot ? 10 : 12} />
            {!m.dot && <span className="num">{k}</span>}
          </button>
        )
      })}
      {open && more && (
        <div
          ref={cardRef}
          className="mkcard"
          role="menu"
          aria-label={tNow('第 {n} 页问过 {k} 处', { n: p.page, k: all.length })}
          style={{ top: cardTop, right: p.width - (more.left + more.w) }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="h">{tNow('第 {n} 页问过 {k} 处', { n: p.page, k: all.length })}</div>
          <div className="rows">
            {all.map((t) => (
              <button
                key={t.id}
                type="button"
                role="menuitem"
                className={p.hover === t.id ? 'hi' : undefined}
                onPointerEnter={() => p.setHover(t.id)}
                onPointerLeave={() => p.setHover(null)}
                onClick={() => (setOpen(false), p.onGo(t))}
              >
                <span className="n num" aria-label={tNow('问过 {k} 轮', { k: p.rounds(t.id) })}>
                  {p.rounds(t.id)}
                </span>
                <b className="truncate">{p.title(t.id)}</b>
                {t.createdAt > 0 && <i className="num">{when(t.createdAt)}</i>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
