/**
 * 设置 › 一般（方向 A）：启动和窗口（打开时回到上次的样子、菜单栏图标）、速记（全局键、带上来源）、辅助功能支持（task-b1xpz）、更新（以前的「更新」页并进来）。
 */
import { Codicon } from '@cn/design'
import { useEffect, useState } from 'react'
import { BRAND } from '../../shared/brand'
import { updateError, updateLine } from '../../shared/update'
import type { GeneralPrefs } from '../../shared/prefs'
import { Toggle, type SettingsProps } from '../Settings'
import { useUpdateState } from '../update'
import { useKeyRecorder, useKeySlots } from './keys'
import { Group, hintFor, Row, Seg, useSaid } from './ui'
import { LangGroup } from './lang'
import { t as tNow } from '../../shared/i18n'
import { useT } from '../i18n'

const HINT: Partial<Record<keyof GeneralPrefs, (v: boolean) => string>> = {
  reopen: (v) => (v ? tNow('下次打开时恢复上次的标签页和右栏网页') : tNow('下次打开从首页开始，右栏收着；库照样是上次那个')),
  tray: (v) => (v ? tNow('已显示菜单栏图标') : tNow('已移除菜单栏图标；速记仍可用快捷键打开')),
  quickSrc: (v) => (v ? tNow('速记时记录选中文字的来源应用和网页') : tNow('速记只记选中的字，不记从哪来')),
}

export function GeneralPage(props: SettingsProps) {
  const t = useT()
  const said = useSaid()
  const g = props.settings.general
  const set = (k: 'reopen' | 'tray' | 'quickSrc', v: boolean, label: string) => {
    const old = g[k]
    void props.onChange({ general: { [k]: v } })
    said.saved(HINT[k]?.(v) ?? hintFor(label, v), () => void props.onChange({ general: { [k]: old } }))
  }
  const slots = useKeySlots(g.quickKey)
  const keys = useKeyRecorder(props, slots)
  const quick = slots.find((s) => s.row === 'kQuick')!
  // 速记的键注册上了没有（被别的软件占了时只能从菜单栏打开）
  const [quickOk, setQuickOk] = useState(true)
  useEffect(() => {
    void window.cn.quickState().then((s) => setQuickOk(s.registered))
  }, [g.quickKey])
  return (
    <>
      <LangGroup />
      <Group title={t('启动和窗口')}>
        <Row id="reopen">
          <Toggle on={g.reopen} label={t('启动时恢复上次的窗口')} onChange={(v) => set('reopen', v, t('启动时恢复上次的窗口'))} />
        </Row>
        <Row id="tray">
          <Toggle on={g.tray} label={t('菜单栏图标')} onChange={(v) => set('tray', v, t('菜单栏图标'))} />
        </Row>
      </Group>
      <Group title={t('速记')}>
        <Row
          id="quickKey"
          desc={
            quickOk ? undefined : (
              <>
                <i className="dot warn" />
                {t('{key} 已被其他应用占用，目前只能从菜单栏打开速记；请更换快捷键', { key: g.quickKey })}
              </>
            )
          }
          more={keys.more({ ...quick, row: 'kQuick' })}
        >
          {keys.button(quick)}
        </Row>
        <Row id="quickSrc">
          <Toggle on={g.quickSrc} label={t('选中文字时带上来源')} onChange={(v) => set('quickSrc', v, t('选中文字时带上来源'))} />
        </Row>
      </Group>
      <Group title={t('辅助功能')}>
        <Row id="a11y">
          <Seg
            label={t('辅助功能支持')}
            value={g.a11y}
            options={[
              ['auto', t('自动')],
              ['on', t('开启')],
              ['off', t('关闭')],
            ]}
            onChange={(v) => {
              const old = g.a11y
              void props.onChange({ general: { a11y: v } })
              said.saved(t('重新打开 {app} 后生效', { app: BRAND.name }), () => void props.onChange({ general: { a11y: old } }))
            }}
          />
        </Row>
      </Group>
      <UpdateGroup {...props} />
    </>
  )
}

/** 更新：自动检查、现在的版本和「现在检查」（下好了是「重启更新」） */
function UpdateGroup(props: SettingsProps) {
  const t = useT()
  const said = useSaid()
  const st = useUpdateState()
  const [checking, setChecking] = useState(false)
  const [moveErr, setMoveErr] = useState('')
  if (!st) return null
  const off = st.phase === 'off'
  const err = st.phase === 'error' ? updateError(st.error, st.version) : null
  const busy = checking || st.phase === 'checking' || st.phase === 'downloading'
  const line = moveErr ? t('移动失败：{err}', { err: moveErr }) : updateLine(st, props.settings.autoUpdate)
  async function check() {
    setChecking(true)
    try {
      await window.cn.checkUpdate()
    } finally {
      setChecking(false)
    }
  }
  return (
    <Group title={t('更新')}>
      <Row id="autoUpdate" dim={off} desc={off ? t('开发版和自行构建的版本不检查更新') : undefined}>
        <Toggle
          on={props.settings.autoUpdate && !off}
          label={t('自动检查更新')}
          onChange={(v) => {
            if (off) return
            void props.onChange({ autoUpdate: v })
            said.saved(v ? t('打开 30 秒后查一次，之后每 6 小时') : t('不再自己查；点「立即检查」查一次'), () => void props.onChange({ autoUpdate: !v }))
          }}
        />
      </Row>
      <Row
        id="checkNow"
        label={
          <>
            {t('当前版本')} <span className="num">{st.current}</span>
          </>
        }
        desc={
          <span data-testid="update-line" className={err || moveErr ? 'err' : undefined}>
            {(err || moveErr) && <i className="dot warn" />}
            {line}
            {st.phase === 'ready' && (
              <>
                {' · '}
                <button type="button" className="sa-lnk" onClick={() => void window.cn.releaseUrl().then(props.onOpenUrl)}>
                  {t('查看更新内容')}
                </button>
              </>
            )}
            {st.phase === 'downloading' && (
              <span className="upd-bar" aria-hidden>
                <i style={{ width: `${st.percent}%` }} />
              </span>
            )}
          </span>
        }
      >
        {err?.action === 'site' && (
          <button type="button" className="sa-btn" onClick={() => props.onOpenUrl(BRAND.site)}>
            {t('从官网下载')}
          </button>
        )}
        {st.phase === 'ready' ? (
          <button type="button" className="sa-btn primary" onClick={() => void props.onInstallUpdate()}>
            {t('重启更新')}
          </button>
        ) : (
          <button type="button" className="sa-btn" disabled={off || busy} onClick={() => void check()}>
            {st.phase === 'checking' || checking ? t('正在检查') : err ? t('再查一次') : t('立即检查')}
          </button>
        )}
      </Row>
      {!st.inApps && !off && (
        <Row
          id="notInApps"
          label={t('{app}不在「应用程序」文件夹里', { app: BRAND.name })}
          desc={
            <>
              <i className="dot warn" />
              {t('从「下载」或安装盘里直接打开时，新版本可能无法安装')}
            </>
          }
        >
          <button type="button" className="sa-btn ghost" onClick={() => void window.cn.revealApp()}>
            <Codicon name="search" size={14} />
            {t('在 Finder 中显示')}
          </button>
          <button
            type="button"
            className="sa-btn"
            onClick={() => {
              setMoveErr('')
              void window.cn.moveToApps().catch((e: unknown) => setMoveErr(e instanceof Error ? e.message : String(e)))
            }}
          >
            {t('移到「应用程序」并重新打开')}
          </button>
        </Row>
      )}
    </Group>
  )
}
