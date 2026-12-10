/**
 * 检查更新的文案（设置页状态行、底栏、菜单都用这里的），照 MeetCaption 的 updateError 改写。
 * 设计规格：设置 › 更新、底栏最右端「● 重启更新到 x」、装不上时「● 更新没装上」。
 */
import { when } from './when'
import { BRAND } from './brand'
import { t } from './i18n'
import type { UpdateState } from './api'

export interface UpdateError {
  text: string
  /** 找到了新版本却装不上（签名不对、只读位置、安装包下载不到）：底栏出「更新没装上」 */
  blocking: boolean
  /** 额外按钮 */
  action?: 'site' | 'move'
  /** 不算真的出错（GitHub 上还没有能自动更新的版本）：状态点用灰色 */
  soft?: boolean
}

/** electron-updater / Squirrel 的原文报错换成看得懂的话；认不出的给原文第一行（最多 80 字） */
export function updateError(msg: string, version = ''): UpdateError {
  const v = version
  if (/code signature|code requirement|did not pass validation|designated requirement/i.test(msg))
    return { text: t('新版本的签名与已安装的版本不一致，未安装；请从官网重新下载安装'), blocking: true, action: 'site' }
  if (/read-only|EROFS/i.test(msg)) return { text: t('{app}位于只读位置（例如直接从安装盘打开），无法安装新版本；移到「应用程序」后重新打开', { app: BRAND.name }), blocking: true, action: 'move' }
  const dl = /Cannot download "[^"]*", status (\d+)/.exec(msg)
  if (dl) return { text: t('新版本 {v} 的安装包下载不到（{code}），过一会儿再试', { v, code: dl[1] }), blocking: true }
  if (/Cannot find channel/i.test(msg)) return { text: t('GitHub 上尚无可自动更新的新版本'), blocking: false, soft: true }
  if (/403/.test(msg) && /rate limit/i.test(msg)) return { text: t('GitHub 暂时不让查（查得太频繁），一小时后会自动再查'), blocking: false }
  if (/net::|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|getaddrinfo|socket hang up/i.test(msg))
    return { text: t('无法连接 GitHub，请检查网络；稍后将自动重新检查'), blocking: false }
  if (/ENOSPC/.test(msg)) return { text: t('磁盘空间不够，新版本没下完；腾出一些空间再查'), blocking: false }
  const first = msg.split('\n')[0]!.trim()
  return { text: first.length > 80 ? first.slice(0, 80) + '…' : first, blocking: false }
}

/** 时间：今天 18:02 / 昨天 21:05 / 11月12日 09:30（全软件同一种写法） */
export const checkedLabel = (ms: number, now = new Date()) => when(ms, { now: now.getTime(), time: true })

/** 设置页的状态行 */
export function updateLine(s: UpdateState, autoOn: boolean): string {
  switch (s.phase) {
    case 'off':
      return t('开发版')
    case 'checking':
      return t('正在查 GitHub 上有没有新版本…')
    case 'downloading':
      return t('正在下载新版本 {v} · {percent}%', { v: s.version, percent: s.percent })
    case 'ready':
      return t('新版本 {v} 已下载，重启后生效', { v: s.version })
    case 'latest':
      return t('已是最新 · {when}查过', { when: checkedLabel(s.checkedAt) })
    case 'error': {
      const e = updateError(s.error, s.version)
      return e.blocking ? t('安装失败：{text}', { text: e.text }) : t('检查失败：{text}', { text: e.text })
    }
    default:
      if (!autoOn) return t('自动检查已关，点右边查一次')
      return s.checkedAt ? t('上次{when}查过，是最新的', { when: checkedLabel(s.checkedAt) }) : t('尚未检查；打开 30 秒后将自动检查一次')
  }
}

/** 应用菜单里那一项的字；ready 时由调用方换成「重启并更新到 x」 */
export function menuLabel(s: UpdateState): string {
  if (s.phase === 'checking') return t('正在检查更新…', { ctx: '菜单栏' })
  if (s.phase === 'downloading') return t('正在下载新版本…', { ctx: '菜单栏' })
  return t('检查更新…', { ctx: '菜单栏' })
}

/** 这一版在 GitHub 上的发布页 */
export const releaseUrl = (repo: string, version: string) => `https://github.com/${repo}/releases/tag/v${version}`
