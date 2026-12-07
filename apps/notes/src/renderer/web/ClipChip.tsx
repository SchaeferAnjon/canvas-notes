/**
 * 地址栏的剪藏小牌（剪藏去处重新设计，2026-11-27 用户定）：只说一件事，这个网站现在剪进哪篇。
 * 和这一排别的按钮一样 26 见方、只有图标（go-to-file，和地址旁的配对小标 note 不一样）、不铺底不描边；没配对 --t3，配了 --acc-t。
 * 点开是「剪藏到」菜单（ClipMenu，视频那一行、问框底下同一个），右边和小牌对齐。
 */
import { Codicon } from '@cn/design'
import { useRef, useState } from 'react'
import { titleOf } from '../../shared/layout'
import { useT } from '../i18n'
import { ClipMenu } from './ClipMenu'

export function ClipChip(props: {
  /** 这个网页的网址、标题 */
  url: string
  title: string
  /** 这个网站配对的那篇；没配对是 null */
  note: string | null
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const n = props.note
  const label = n ? t('剪藏到《{name}》', { name: titleOf(n) }) : t('剪藏到…')
  return (
    <span className="imp wfull">
      <button
        ref={btn}
        type="button"
        className={'cchip' + (n ? ' on' : '') + (open ? ' open' : '')}
        data-testid="clip-chip"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={label}
        data-side="below-left"
        onClick={() => setOpen((v) => !v)}
      >
        <Codicon name="go-to-file" size={16} />
      </button>
      {open && btn.current && <ClipMenu anchor={btn.current} url={props.url} title={props.title} note={n} align="end" onClose={() => setOpen(false)} />}
    </span>
  )
}
