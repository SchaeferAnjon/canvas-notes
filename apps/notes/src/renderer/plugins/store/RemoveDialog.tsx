/**
 * 移除自带插件（插件商店设计页方向 A「移除」）：「我的插件」卡片、详情页点「移除」先问一句，写明库里的东西不会删除、在哪装回来；
 * 移除只是取消登记（开关、设置、库里的东西都留着，main/plugins/host.ts 的 setInstalled），左栏底下「已移除「X」 · 撤销」。
 * 样子同装插件那一张（spec.css 的 .pls-dlg），按钮红底「移除」。
 */
import { useEffect, useRef, useState } from 'react'
import { showToast } from '@cn/design/toast'
import { t as tNow } from '../../../shared/i18n'
import { catalogItem } from '../../../shared/plugin-catalog'
import { useT } from '../../i18n'
import { errText } from '../host'
import { setRows, usePluginRows } from '../spec/store'
import { pluginLogo } from '../spec/trusted-app-more'
import '../spec/spec.css'

let openAsk: ((id: string) => void) | null = null
/** 卡片、详情页上点「移除」 */
export const askRemove = (id: string) => openAsk?.(id)

async function remove(id: string, name: string) {
  try {
    setRows(await window.cnPluginSpec.remove(id))
    showToast({
      key: 'plugin-remove',
      tone: 'ok',
      text: tNow('已移除「{name}」', { name }),
      nonce: Date.now(),
      testId: 'plugin-removed',
      // 点「撤销」不算点在插件页外面（WebPanel 的 useDismiss）
      className: 'pls-toast',
      actions: [{ label: tNow('撤销'), run: () => void undo(id, name) }],
    })
  } catch (e) {
    showToast({
      key: 'plugin-remove',
      tone: 'warn',
      text: errText(e),
      nonce: Date.now(),
    })
  }
}

async function undo(id: string, name: string) {
  try {
    setRows(await window.cnPluginSpec.restore(id))
  } catch (e) {
    showToast({
      key: 'plugin-remove',
      tone: 'warn',
      text: tNow('无法撤销移除「{name}」：{why}', { name, why: errText(e) }),
      nonce: Date.now(),
    })
  }
}

export function RemoveDialog() {
  const t = useT()
  const [id, setId] = useState<string | null>(null)
  const rows = usePluginRows()
  const no = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    openAsk = setId
    return () => void (openAsk = null)
  }, [])
  useEffect(() => {
    if (id) no.current?.focus()
  }, [id])
  const row = id ? rows.find((r) => r.id === id) : undefined
  if (!id || !row) return null
  const close = () => setId(null)
  const name = t(row.name)
  const Logo = pluginLogo(id)
  const keeps = catalogItem(id)?.keeps
  const title = t('移除「{name}」？', { name })
  return (
    <div className="trash-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="pls-dlg pls-rm" role="dialog" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), close())}>
        <div className="pls-top">
          {Logo ? (
            <span className="pls-logo">
              <Logo size={40} />
            </span>
          ) : null}
          <div>
            <b>{title}</b>
            <span className="s">
              {t('画布笔记自带')} · {row.version}
            </span>
          </div>
        </div>
        <p className="pls-rm-tx">
          {t('库里的{what}不会删除。移除后可以在「发现」中重新安装。', {
            what: keeps ? t(keeps) : t('笔记'),
          })}
        </p>
        <div className="pls-foot">
          <button type="button" ref={no} className="btn" onClick={close}>
            {t('取消')}
          </button>
          <button type="button" className="btn btn-danger-solid" onClick={() => (close(), void remove(id, name))}>
            {t('移除')}
          </button>
        </div>
      </div>
    </div>
  )
}
