/**
 * 地址框里的放大镜（照 Chrome，task-yyllz）：网页缩放不是 100% 时出在星标左边，放大是带 + 的、缩小是带 − 的；
 * 点开一个小框：比例、−、+、「重置」（重置回 100%，图标跟着消失）。按 ⌘+ / ⌘- / ⌘0 改了比例时小框自己弹出来，
 * 1.5 秒后收起（指针在小框上时不收，Chrome 的 kBubbleCloseDelayDefault）。捏合是视觉缩放，不出这个图标（Chrome 也不出）。
 */
import { Codicon } from '@cn/design'
import { useEffect, useRef, useState } from 'react'
import { Popover } from '../shell/Shell'
import { sameZoom, ZOOM_STEPS, zoomPercent } from '../../shared/web-zoom'
import { t } from '../../shared/i18n'
import type { FitState } from '../../shared/web-api'
import { fitShown } from './web-zoom'

export function ZoomChip(props: { id: number | undefined; zoom: { factor: number; keyAt: number }; className: string }) {
  const { factor, keyAt } = props.zoom
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<null | 'click' | 'key'>(null)
  const hover = useRef(false)
  const shown = !sameZoom(factor, 1)

  // 按键改了比例：照 Chrome 弹一下，从弹出来（再按一下从那一下）起 1.5 秒收。
  // 挂上时已有的那次按键不算（换到占满、重新挂上不再弹）。以前看「收到按键不到 1 秒才弹」、1.5 秒从收到按键起算：
  // 界面一忙，小框画出来时已经过了大半，忙过 1 秒干脆不弹（task-7nt4e）
  const seenKey = useRef(keyAt)
  const [keyOpenAt, setKeyOpenAt] = useState(0)
  useEffect(() => {
    if (!keyAt || keyAt === seenKey.current) return
    seenKey.current = keyAt
    if (!shown) return
    setOpen((o) => o ?? 'key')
    setKeyOpenAt(Date.now())
  }, [keyAt])
  // 小框收起时指针还在上面（点「重置」收起的），pointerleave 不会来：收起就当指针不在上面，下次按键弹出的照样 1.5 秒收
  useEffect(() => {
    if (!open) hover.current = false
  }, [open])
  useEffect(() => {
    if (open !== 'key') return
    const t = setInterval(() => !hover.current && Date.now() - keyOpenAt > 1500 && setOpen(null), 100)
    return () => clearInterval(t)
  }, [open, keyOpenAt])
  // 回到 100%（重置、⌘0、同一网站的别的标签改的）、换了标签：小框收起
  useEffect(() => {
    if (!shown) setOpen(null)
  }, [shown])
  useEffect(() => setOpen(null), [props.id])

  if (!shown || props.id === undefined) return null
  const pct = zoomPercent(factor)
  const tip = t('缩放：{p}', { p: pct })
  const set = (op: 'in' | 'out' | 'reset') => void window.cnWeb.zoomSet(props.id!, op)
  return (
    <>
      <button
        type="button"
        ref={btn}
        className={(props.className ? props.className + ' ' : '') + 'zoomi' + (open ? ' on' : '')}
        data-testid="web-zoom"
        aria-label={tip}
        data-tip={open ? undefined : tip}
        data-side="below"
        aria-haspopup="dialog"
        aria-expanded={!!open}
        // 按键弹出来、正等着自己收的小框：点放大镜是要用它，留着、不再自己收（照 Chrome：点开的不自己收）。
        // 以前一律当开关，点的那一下正赶上自动弹出的小框就把它关了，用户看着是点了没反应（task-v48ke）
        onClick={() => setOpen(open === 'click' ? null : 'click')}
      >
        <Codicon name={factor > 1 ? 'zoom-in' : 'zoom-out'} size={14} />
      </button>
      {open && btn.current && (
        <Popover anchor={btn.current} label={t('缩放')} className="zoombub" gap={6} onClose={() => setOpen(null)}>
          <div className="zb-row" onPointerEnter={() => (hover.current = true)} onPointerLeave={() => (hover.current = false)}>
            <span className="zb-pct" aria-live="polite">
              {pct}
            </span>
            <button type="button" className="zb-btn" aria-label={t('缩小')} disabled={sameZoom(factor, ZOOM_STEPS[0])} onClick={() => set('out')}>
              <Codicon name="remove" size={14} />
            </button>
            <button type="button" className="zb-btn" aria-label={t('放大')} disabled={sameZoom(factor, ZOOM_STEPS[ZOOM_STEPS.length - 1]!)} onClick={() => set('in')}>
              <Codicon name="add" size={14} />
            </button>
            <button type="button" className="btn btn-sm zb-reset" onClick={() => set('reset')}>
              {t('重置')}
            </button>
          </div>
        </Popover>
      )}
    </>
  )
}

/**
 * 适合宽度（task-2avo0）：网页比它那一格宽、出横向滚动条时出在放大镜左边，样子同放大镜（22 × 20，↔ 图标）。
 * 点了整页缩到刚好放下（按下的样子同放大镜点开时），再点回原样；只管这个标签、不存盘（主进程 main/web/zoom.ts）。
 */
export function FitChip(props: { id: number | undefined; fit: FitState | null; className: string }) {
  const { fit } = props
  if (props.id === undefined || !fitShown(fit)) return null
  const tip = fit!.on ? t('适合宽度：{p}', { p: zoomPercent(fit!.factor) }) : t('适合宽度')
  return (
    <button
      type="button"
      className={(props.className ? props.className + ' ' : '') + 'zoomi' + (fit!.on ? ' on' : '')}
      data-testid="web-fit"
      aria-label={t('适合宽度')}
      aria-pressed={fit!.on}
      data-tip={tip}
      data-side="below"
      onClick={() => void window.cnWeb.fitSet(props.id!, !fit!.on)}
    >
      <Codicon name="arrow-both" size={14} />
    </button>
  )
}
