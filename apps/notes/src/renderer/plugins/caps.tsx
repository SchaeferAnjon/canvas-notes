/**
 * 插件页卡片、设置 › 插件上的能力小块（用户 12-12 定「图标加文字」）：「网页」（地球）、「画布笔记」（笔记），
 * 鼠标停上去出这一组具体能做什么。有没有、说什么见 plugins/place.ts 的 capsOf（照插件表里的清单）
 */
import { Codicon } from '@cn/design'
import { useT } from '../i18n'
import { capsOf } from './place'
import type { PluginSpec } from '@cn/plugin-api/manifest'
import { usePluginRows } from './spec/store'

/** spec：插件表里没有的（插件目录里「即将推出」的）照目录里的清单 */
export function CapChips({ id, spec }: { id: string; spec?: PluginSpec }) {
  const t = useT()
  const found = usePluginRows().find((r) => r.id === id)
  const row = found ?? (spec ? { id, spec } : undefined)
  if (!row) return null
  const c = capsOf(row)
  return (
    <span className="caps">
      {c.web !== null && (
        <span className="cap" data-cap="web" data-tip={c.web ? t(c.web) : undefined} data-side="below">
          <Codicon name="globe" size={13} />
          {t('网页')}
        </span>
      )}
      {c.notes !== null && (
        <span className="cap" data-cap="notes" data-tip={c.notes ? t(c.notes) : undefined} data-side="below">
          <Codicon name="note" size={13} />
          {t('画布笔记')}
        </span>
      )}
    </span>
  )
}
