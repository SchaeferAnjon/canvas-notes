/**
 * 梦游报告的符号（设计页「符号对照表」，demo SYM）：组头、条目头、计数、「未更新」前面那一个。全报告只用这一套。
 * 字（→ ≈ ＋ −）和 Codicon 都画成 14 宽的一格；warn 黄、acc 强调色、ok 绿，不写是淡字
 */
import { Codicon } from '@cn/design'
import type { DreamGroup } from '../../shared/api'
import { GSYM, type Sym as S } from '../../shared/dream-rows'

export function Sym(props: S & { className?: string }) {
  return (
    <span className={'dsym' + (props.tone ? ' ' + props.tone : '') + (props.className ? ' ' + props.className : '')} aria-hidden="true">
      {props.icon ? <Codicon name={props.icon} size={13} /> : props.glyph}
    </span>
  )
}

/** 一组的符号 */
export const GroupSym = ({ g }: { g: DreamGroup }) => <Sym {...GSYM[g]} />

export const OK = () => <Sym icon="check" tone="ok" />
export const NO = () => <Sym icon="close" />
