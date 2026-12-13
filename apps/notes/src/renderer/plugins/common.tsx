/**
 * 自带插件设置整页里几样插件都一样的页：权限（每条写拿来做什么）、关于（版本、重置设置）。
 * 剪藏、微信读书、书签管家都用这一份（照规范写的插件经 '@cn/plugin-api/ui' 拿，plugins/index.tsx 用 bindAppUi 登记）；样子是软件设置的 Group、Row（@cn/design/settings）。
 */
import { Codicon } from '@cn/design'
import { Group, Row } from '@cn/design/settings'
import type { AboutGroupProps, PermGroupProps } from '@cn/plugin-api/ui'
import { useEffect, useState } from 'react'
import { PERMISSION_LABEL, type PluginInfo, type PluginPermission } from '../../shared/plugins'
import { useT } from '../i18n'

/** 权限：插件登记的每一条，名字和拿来做什么（desc 是中文原句，画的时候翻，在 scripts/i18n.mjs 登记） */
export function PermGroup({ info: view, desc }: PermGroupProps & { desc: Partial<Record<PluginPermission, string>> }) {
  const t = useT()
  // 软件交给设置页的 info 是完整的 PluginInfo（公开的类型只写了几样）
  const info = view as PluginInfo
  return (
    <Group title={t('权限')}>
      {info.permissions.map((p) => (
        <Row key={p} id={`${info.id}Perm-${p}`} label={t(PERMISSION_LABEL[p])} desc={desc[p] ? t(desc[p]) : undefined}>
          <Codicon name="check" size={14} className="pset-permok" />
        </Row>
      ))}
    </Group>
  )
}

/**
 * 关于：版本（随画布笔记）和重置设置（resetDesc 写重置以后什么不受影响）。没有自己设置可重置的插件（书签管家）不给 onReset，那一行不画；
 * children 是版本下面多出来的几行（书签管家的书签首页版本）
 */
export function AboutGroup({ id, resetDesc, onReset, children }: AboutGroupProps) {
  const t = useT()
  const [ver, setVer] = useState('')
  useEffect(() => void window.cn.updateStatus().then((u) => setVer(u.current), () => undefined), [])
  return (
    <Group title={t('关于')}>
      <Row id={`${id}Ver`} label={t('版本')} desc={t('画布笔记自带，随画布笔记更新')}>
        <span className="pset-ver">{ver}</span>
      </Row>
      {children}
      {onReset && (
        <Row id={`${id}Reset`} label={t('重置设置')} desc={resetDesc}>
          <button type="button" className="btn btn-sm" onClick={onReset}>
            {t('重置')}
          </button>
        </Row>
      )}
    </Group>
  )
}
