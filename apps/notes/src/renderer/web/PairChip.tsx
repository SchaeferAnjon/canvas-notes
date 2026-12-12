/**
 * 地址框右端的配对小牌（task-mwqm7，设计页「地址框配对小牌」方向 A，偏好「地址框配对小牌照A」）：在放大镜、星标左边，
 * 一直写配对那篇的名字（最宽 180，太长末尾省略）；点名字在中间打开那篇（和 ⌥⌘P、剪藏小窗里的「打开」同一个动作，网页占满时先还原），
 * 点 ⌄ 是剪藏小窗「配对的笔记」那一行的同一份菜单（ClipMenu）。没配对时不画（WebPanel 不给 note）。
 * 窄了谁先让（设计页「窄了谁先让」）：网址先缩到约 96 宽 → 名字缩到最少约 4 个字 → 只剩图标加 ⌄；地址框最窄的宽多算一颗图标、插件从后往前进拼图在 web-top.css。
 * 配的是哪篇由 WebPanel 用 targetNow 找（剪藏小窗、⌥⌘P 同一段），三处读写的都是那篇的属性 read-along。
 */
import { Codicon } from '@cn/design'
import { titleOf } from '../../shared/layout'
import { useLayoutEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { useKey } from '../keys'
import { openPaired } from '../web-notes/flow'
import { ClipMenu } from './ClipMenu'

/** 网址至少留这么宽（还读得到域名的前半截） */
const URL_MIN = 96
/** 名字至少留这么宽（12 号字大约 4 个字），再窄只剩图标 */
const NAME_MIN = 52

export function PairChip(props: {
  note: string
  url: string
  title: string
  /** 小牌连同它左边的间隔有多宽：盖在输入框上的网址让出这么多 */
  onWidth(w: number): void
}) {
  const t = useT()
  const ref = useRef<HTMLSpanElement>(null)
  const [fit, setFit] = useState<{ ico: boolean; max?: number }>({ ico: false })
  const [menu, setMenu] = useState(false)
  const key = useKey('clip-open-paired')
  const name = titleOf(props.note)
  const tip = t('打开配对的笔记《{title}》', { title: name })
  const onWidth = useRef(props.onWidth)
  onWidth.current = props.onWidth

  // 量一次：地址框里除了网址剩多少地方。够放图标加 4 个字就写名字（最宽到剩下的地方），不够只剩图标加 ⌄
  useLayoutEffect(() => {
    const chip = ref.current
    const a = chip?.parentElement
    if (!chip || !a) return
    const measure = () => {
      const open = chip.querySelector<HTMLElement>('.pc-open')!
      const cs = getComputedStyle(open)
      const iconW = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + open.querySelector('svg')!.getBoundingClientRect().width + chip.querySelector<HTMLElement>('.pc-menu')!.offsetWidth
      const as = getComputedStyle(a)
      const gap = parseFloat(as.columnGap) || 0
      const kids = (Array.from(a.children) as HTMLElement[]).filter((k) => k !== chip && k.tagName !== 'INPUT' && !k.classList.contains('adisp') && k.offsetParent !== null && getComputedStyle(k).position !== 'absolute')
      const used = parseFloat(as.paddingLeft) + parseFloat(as.paddingRight) + kids.reduce((w, k) => w + k.offsetWidth, 0) + gap * (kids.length + 1)
      const free = a.clientWidth - used - URL_MIN
      const next = free >= iconW + NAME_MIN ? { ico: false, max: Math.floor(free) } : { ico: true }
      setFit((f) => (f.ico === next.ico && f.max === next.max ? f : next))
      onWidth.current(chip.offsetWidth ? chip.offsetWidth + gap : 0)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(a)
    ro.observe(chip)
    // 放大镜出来、收起（缩放不是 100% 时）：地址框宽度没变，也要重新量
    const mo = new MutationObserver(measure)
    mo.observe(a, { childList: true })
    return () => (ro.disconnect(), mo.disconnect(), onWidth.current(0))
  }, [props.note])

  return (
    <span ref={ref} className={'pchip' + (fit.ico ? ' ico' : '')} data-testid="pair-chip" style={fit.max ? { maxWidth: fit.max } : undefined}>
      <button type="button" className="pc-open" aria-label={tip} data-tip={tip} data-key={key ?? undefined} data-side="below" onClick={() => openPaired(props.note)}>
        <Codicon name="note" size={14} />
        <span className="pc-n">{name}</span>
      </button>
      <button type="button" className={'pc-menu' + (menu ? ' on' : '')} aria-label={t('配对的笔记')} data-tip={menu ? undefined : t('配对的笔记')} data-side="below" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
        <Codicon name="chevron-down" size={12} />
      </button>
      {menu && ref.current && <ClipMenu anchor={ref.current} url={props.url} title={props.title} note={props.note} align="end" onClose={() => setMenu(false)} />}
    </span>
  )
}
