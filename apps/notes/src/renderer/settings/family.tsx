/**
 * 设置 › 软件家族（2026-11-23 用户选方向 A「一张表看全」，task-59o3v）：样子是共用的 @cn/design/settings FamilyPage（画布今日一样），
 * 名单和怎么排是 @cn/family（familyView），这里接上画布笔记自己的说法、图标和去处：
 * 「在插件里设 ›」翻到插件页的书签管家闪一下；窗口重新拿到焦点时再问一次装了哪些（刚装好的软件自己出来）。
 */
import { familyView } from '@cn/family'
import { FamilyPage } from '@cn/design/settings'
import { useEffect, useMemo } from 'react'
import { NOTES_KNOWS } from '../../shared/family'
import { t as tNow } from '../../shared/i18n'
import { when } from '../../shared/when'
import { loadFamily, recheckFamily, setFamilyLink, useFamily } from '../family-store'
import { useLang, useT } from '../i18n'
import { FAMILY_ICONS } from '@cn/family/icons'
import type { SettingsProps } from '../Settings'

export function FamilySettingsPage(props: SettingsProps) {
  const t = useT()
  const lang = useLang()
  const s = useFamily()
  // 开着这一页时窗口拿到焦点（从浏览器下载、装好回来）：再问一次装了哪些
  useEffect(() => {
    void recheckFamily()
    const f = () => void recheckFamily()
    window.addEventListener('focus', f)
    return () => window.removeEventListener('focus', f)
  }, [])
  const view = useMemo(() => (s ? familyView({ host: 'canvas-notes', hostVersion: s.version, list: s.list, installed: s.installed, links: s.links, knows: NOTES_KNOWS, lang, vault: s.vault }) : null), [s, lang])
  const text = useMemo(
    () => ({
      linked: t('可连接的应用'),
      linkedNote: t('设置存储在库中，两个应用共用'),
      more: t('其他应用'),
      moreNote: '',
      installed: (v: string | null) => (v ? tNow('已安装 {version}', { version: v }) : tNow('已安装')),
      open: t('打开', { ctx: '软件' }),
      download: t('下载', { ctx: '按钮' }),
      waiting: t('等待安装'),
      recheck: t('已安装，重新检测'),
      after: t('安装后可开启'),
      update: (name: string) => tNow('先更新{name}', { name }),
      novault: t('先打开库'),
      source: !s?.fetchOn
        ? t('仅使用内置名单（已在「隐私和联网」中关闭每日检查）。家族应用均开源，无需注册账户。')
        : s.checkedAt
          ? t('每天从 apps.us-cloud.uk 检查名单更新（上次检查：{when}）；离线时使用内置名单。家族应用均开源，无需注册账户。', { when: when(s.checkedAt, { time: true }) })
          : t('每天从 apps.us-cloud.uk 检查名单更新；离线时使用内置名单。家族应用均开源，无需注册账户。'),
      hub: t('访问官网'),
      opened: (name: string) => tNow('已打开{name}', { name }),
      openFailed: (name: string) => tNow('无法打开{name}：应用已不在原位置，请重新下载', { name }),
      downloadOpened: (name: string, url: string) => tNow('已在浏览器中打开{name}的下载页：{url}', { name, url }),
      found: (name: string, version: string | null, linked: boolean) =>
        linked ? tNow('已检测到{name} {version}，可开启连接', { name, version: version ?? '' }) : tNow('已检测到{name} {version}', { name, version: version ?? '' }),
      notYet: (name: string) => tNow('未检测到{name}：安装到「应用程序」后重新检测', { name }),
    }),
    [t, s?.fetchOn, s?.checkedAt],
  )
  if (!view) return null
  return (
    <FamilyPage
      view={view}
      icons={FAMILY_ICONS}
      text={text}
      onToggle={(id, on) => setFamilyLink(id, on).catch((e: unknown) => props.onNotice(String((e as Error).message ?? e)))}
      onOpen={async (id) => {
        const ok = await window.cnFamily.open(id)
        if (!ok) await loadFamily()
        return ok
      }}
      onDownload={(id) => void window.cnFamily.download(id).catch((e: unknown) => props.onNotice(String((e as Error).message ?? e)))}
      onRecheck={async (id) => (await recheckFamily()).installed[id] ?? null}
      onGo={(go) => props.onGoRow(go)}
      onHub={() => void window.cnFamily.hub().catch((e: unknown) => props.onNotice(String((e as Error).message ?? e)))}
    />
  )
}
