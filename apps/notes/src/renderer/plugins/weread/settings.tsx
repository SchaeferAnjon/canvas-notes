/**
 * 微信读书的设置整页（设计页「自带插件六个」微信读书一节）：常规（划线插入当前文档、同步到「阅读」、书摘位置）、
 * 账户（登录和同步：用的是右栏网页里的登录，CN-53）、权限、关于。原来设置 › 插件里那一块整个搬到这里，只留这一处。
 * 外壳归插件框架（settings-page.tsx），这里只画每一页里面，用软件设置的部件。
 */
import { Codicon } from '@cn/design'
import { Group, Row, Toggle } from '@cn/design/settings'
import { useEffect } from 'react'
import type { PluginPermission } from '../../../shared/plugins'
import { normalizeWeread, WEREAD_FOLDER, type WereadStatus } from '../../../shared/plugins/weread'
import { when } from '../../../shared/when'
import { app } from '../../ctx/actions'
import { useT } from '../../i18n'
import { AboutGroup, PermGroup } from '../common'
import type { PluginSettingsGroup, PluginSettingsProps } from '../types'
import { errText, openWeread, refreshStatus, syncAll, useWereadStatus } from './store'

type T = ReturnType<typeof useT>

/** 「今天 12:00」「12月9日 21:25」 */
export const syncTime = (ms: number) => (ms ? when(ms, { time: true }) : '')

/** 已登录时第二行：同步到哪了 */
export function syncText(t: T, s: WereadStatus): string {
  if (s.syncing) return t('正在同步…')
  if (s.state === 'never' && !s.lastSync) return t('尚未同步')
  const n = s.books ? t('已同步 {books} 本书、{marks} 条划线', { books: s.books, marks: s.marks }) : t('已同步')
  return s.lastSync ? `${n} · ${t('上次 {when}', { when: syncTime(s.lastSync) })}` : n
}

// ---------------------------------------------------------------- 常规

function GeneralPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeWeread(info.settings)
  return (
    <>
      <Group title={t('划线')}>
        <Row id="wrInsert" label={t('划线插入当前文档')} desc={t('在右栏的微信读书里划线后，插入中间开着的文档的光标处，带书名、章节和原文链接')}>
          <Toggle on={s.insert} label={t('划线插入当前文档')} onChange={(v) => onChange({ insert: v })} />
        </Row>
      </Group>
      <Group title={t('同步')}>
        <Row id="wrSync" label={t('同步到「{folder}」', { folder: WEREAD_FOLDER })} desc={t('每本书的划线、想法和书评同步为一篇书摘；只添加新的，不改动已有内容')}>
          <Toggle on={s.sync} label={t('同步到「{folder}」', { folder: WEREAD_FOLDER })} onChange={(v) => onChange({ sync: v })} />
        </Row>
        <Row id="wrWhere" label={t('书摘位置')} desc={`${WEREAD_FOLDER} / ${t('书名')}`} info />
      </Group>
    </>
  )
}

// ---------------------------------------------------------------- 账户

function AccountPane({ info, onNotice }: PluginSettingsProps) {
  const t = useT()
  const st = useWereadStatus()
  useEffect(() => void refreshStatus().catch((e) => onNotice(errText(e))), [])
  const sync = normalizeWeread(info.settings).sync
  return <Group title={t('微信读书账户')}>{st && <Account st={st} canSync={sync} onSync={() => void syncAll().catch((e) => onNotice(errText(e)))} />}</Group>
}

/**
 * 登录和同步那一块（CN-53）：插件用的就是右栏网页里的登录。
 * 已登录：头像、绿点「已登录 · 昵称」、同步到哪了、「立即同步」；没登录 / 过期：「未登录微信读书」和主按钮「在右栏登录」（设置同时关掉）。红字只给真的出错
 */
function Account({ st, canSync, onSync }: { st: WereadStatus; canSync: boolean; onSync(): void }) {
  const t = useT()
  const inn = st.login.state === 'in'
  return (
    <div className={'sa-row wr-acct' + (inn ? ' in' : '')} role="group" aria-label={t('微信读书登录')}>
      {inn && st.login.avatar ? <img className="wr-av" src={st.login.avatar} alt="" /> : <span className="wr-av">{inn ? (st.login.name?.slice(0, 1) ?? '') : <Codicon name="account" size={20} />}</span>}
      <div className="wr-who" aria-label={t('同步状态')}>
        {inn ? (
          <>
            <b>
              <i className="wr-dot" />
              {st.login.name ? t('已登录 · {name}', { name: st.login.name }) : t('已登录')}
            </b>
            <span className={st.state === 'error' ? 'bad' : ''}>{st.state === 'error' ? t('同步失败：{err}', { err: st.error ?? '' }) : syncText(t, st)}</span>
          </>
        ) : (
          <>
            <b>{st.login.state === 'expired' ? t('微信读书登录已过期') : t('未登录微信读书')}</b>
            <span>{t('使用右栏网页的登录状态')}</span>
          </>
        )}
      </div>
      {inn ? (
        <button type="button" className="btn btn-sm" disabled={!canSync || st.syncing} onClick={onSync}>
          <Codicon name="refresh" size={13} className={st.syncing ? 'spin' : ''} />
          {t('立即同步')}
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => {
            app().closeSettingsDialog()
            openWeread()
          }}
        >
          <Codicon name="book" size={13} />
          {t('在右栏登录')}
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- 权限、关于

const PERM_DESC: Record<PluginPermission, string> = {
  page: '在微信读书的阅读页上认出是哪本书、哪一章，发现新划的一段',
  net: '用右栏网页的登录读取微信读书的划线、想法和书评；只读，不写回',
  'notes:read': '找到这本书已有的书摘，合并时不重复',
  'notes:write': '把划线插入当前文档，把每本书的划线同步进「阅读」',
}

const PermPane = ({ info }: PluginSettingsProps) => <PermGroup info={info} desc={PERM_DESC} />

function AboutPane({ onChange }: PluginSettingsProps) {
  const t = useT()
  return <AboutGroup id="wr" resetDesc={t('恢复默认设置；书摘和登录不受影响')} onReset={() => onChange({ insert: true, sync: true })} />
}

/** 设置整页的页（页名、说明在 scripts/i18n.mjs 登记，画的时候翻） */
export const PAGES: PluginSettingsGroup[] = [
  {
    name: '通用',
    pages: [
      { id: 'general', name: '常规', icon: 'settings-gear', desc: '划线插入当前文档、同步到「阅读」', Body: GeneralPane },
      { id: 'account', name: '账户', icon: 'account', desc: '使用右栏网页的登录状态；只读取微信读书，不写回', Body: AccountPane },
    ],
  },
  {
    name: '关于',
    pages: [
      { id: 'perm', name: '权限', icon: 'shield', desc: '微信读书能读写什么', Body: PermPane },
      { id: 'about', name: '关于', icon: 'info', desc: '版本、重置设置', Body: AboutPane },
    ],
  },
]
