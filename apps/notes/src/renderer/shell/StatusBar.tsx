import { Codicon } from '@cn/design'
import { useToastItem } from '@cn/design/toast'
import { useEffect, useState } from 'react'
import type { FrameStyle } from '../../shared/appearance'
import type { ConflictItem, GitState, StrandedNote } from '../../shared/api'
import { clock, dateText } from '../../shared/when'
import { when } from '../../shared/when'
import '../conflict/conflict.css'
import { sidesOf } from '../conflict/store'
import type { AiJob } from '../../shared/ai-logo'
import { AiIcon } from '../engine-logo'
import type { WantNotice } from '../mobile-ai/phone-wants'
import { keyFor } from '../keys'
import { MenuItem, Popover } from './Shell'
import { autoSyncLabel } from '../../shared/prefs'
import { usePrefs } from '../settings-store'
import { openSettingsAt } from '../settings/jump'
import { useT } from '../i18n'
import { t as tNow } from '../../shared/i18n'
import { syncErrorTitle } from '../../shared/git-errors'

type Kind = 'new' | 'mod' | 'del' | 'mv'
const KIND: Record<string, Kind> = { '??': 'new', A: 'new', M: 'mod', D: 'del', R: 'mv' }
const kindOf = (code: string) => {
  const k = KIND[code] ?? KIND[code.trim()[0] ?? ''] ?? 'mod'
  if (k === 'new') return tNow('新建', { ctx: '没提交的改动' })
  if (k === 'del') return tNow('删除', { ctx: '没提交的改动' })
  return k === 'mv' ? tNow('移动', { ctx: '没提交的改动' }) : tNow('修改', { ctx: '没提交的改动' })
}

/** 后台在做的事（梦游、导入……）：A 每件一项，B 收成「后台 N 件」 */
export interface Job {
  id: string
  icon: 'wand' | 'cloud-download' | 'note' | 'search'
  /** AI 在做的（梦游、视频框一块问）：画跑它的那一家的标志 */
  ai?: AiJob
  text: string
  onClick?(): void
  /** 有几个、共几个：后面画一条细进度（建搜索索引、下本机模型） */
  progress?: { done: number; total: number }
  /** 点了弹出的详情（有它就不走 onClick）；有它或有 progress 的，B 也单独写在底栏，不收进「后台 N 件」 */
  detail?: React.ReactNode
  /** 用户暂停了（建索引）：不转圈，画暂停的图标 */
  paused?: boolean
}

/** 这一件在 B 里也单独写出来（用户要一眼看到进度） */
const inline = (j: Job) => !!(j.detail || j.progress)

/**
 * 底栏：管「后台在发生什么」。A 照 VS Code 写满；B 只留库、没提交、后台几件、新版本、本周提交，
 * 提交、同步、历史收进「没提交」的弹层。梦游预览时 dream/preview.tsx 把预览条放进 #pv-slot，别的项藏起来。
 */
export function StatusBar(props: {
  /** iPhone、iPad 请这台 Mac 打开全能模式、还没人点（底栏左边一块「全能模式请求 · 1」，点开拒绝 / 允许，task-vv9nd） */
  want?: WantNotice | null
  frame: FrameStyle
  vaultName: string
  git: GitState | null
  jobs: Job[]
  previewing: boolean
  onCommit(): Promise<void>
  onSync(): Promise<void>
  onHistory(): void
  onOpen(path: string): void
  /** 库的路径：悬停底栏库名时看到（换库在左图标栏最下面的库图标） */
  vaultPath: string
  /** 检查更新：「● 重启更新到 x」 */
  update?: React.ReactNode
  /** A：底栏最右的 AI 入口 */
  ai?: React.ReactNode
  /** A：右端「译 · Claude Code」（翻译用哪个 AI） */
  translate?: React.ReactNode
  /** A：右端通知铃（AI 入口左边） */
  bell?: React.ReactNode
  /** 打开库时整理了一次（「我的疑惑」不再是文件、两篇笔记并成一篇）：左边一句带「撤回」和 ×，关掉之前一直在（原型 design/workspace/proto-a.html 底栏左边那句） */
  tidy?: { said: string; onUndo(): void; onClose(): void } | null
  /** 点了书桌、换了一整套（书桌回到刚才）：左边「已切到书桌「…」· 回到刚才」和 ×，回去、× 掉、再切别的之前一直在 */
  away?: { name: string; onBack(): void; onClose(): void } | null
  /** 哪都写不进去、字只在内存里的那几篇（stash：设置目录里的备份）：有就不说「都提交了」，醒目地说出来 */
  unsaved?: StrandedNote[]
  /** 在访达里显示那份备份 */
  onRevealStash?(file: string): void
  /** 底栏「冲突 · N」列表里点了「解决冲突」（task-urq7b） */
  onResolveConflict?(c: ConflictItem): void
  /** 梦游新做好、还没看过的可视化（task-o45xb）：「梦游可视化 · N」，点了列出来，每张能打开；都看过、收下或丢掉了就没有 */
  viz?: { list: { id: string; title: string; sub: string }[]; onOpen(id: string): void; onReport(): void }
}) {
  const t = useT()
  const { git, frame } = props
  const [busy, setBusy] = useState<'commit' | 'sync' | null>(null)
  /** 刚提交完那几秒（App 说 at: 'inline'、key 'git'）：「未提交」那一格写「已提交」 */
  const committed = useToastItem('git')
  const [pop, setPop] = useState<{ kind: 'changes' | 'jobs' | 'sync' | 'job' | 'conflicts' | 'viz' | 'want'; el: HTMLElement; id?: string } | null>(null)
  const viz = props.viz?.list.length ? props.viz : null
  // 列表开着时最后一张也看过了：弹层跟着收起
  useEffect(() => {
    if (pop?.kind === 'viz' && !viz) setPop(null)
  }, [pop, viz])
  const popJob = pop?.kind === 'job' ? props.jobs.find((j) => j.id === pop.id && j.detail) : undefined
  // 详情开着时那一件做完了（索引建好了）：弹层跟着收起，下回再忙不会自己又弹出来
  const jobGone = pop?.kind === 'job' && !popJob
  useEffect(() => {
    if (jobGone) setPop(null)
  }, [jobGone])
  const jobBtn = (j: Job) => (
    <button
      key={j.id}
      className="bi job"
      data-testid={`job-${j.id}`}
      aria-expanded={j.detail ? pop?.kind === 'job' && pop.id === j.id : undefined}
      onClick={(e) => (j.detail ? setPop(pop?.kind === 'job' && pop.id === j.id ? null : { kind: 'job', id: j.id, el: e.currentTarget }) : j.onClick?.())}
    >
      {j.paused ? <Codicon name="debug-pause" size={14} /> : <Codicon name="loading" size={14} className="spin" />}
      <span className="num">{j.text}</span>
      {j.progress && (
        <span className={'jbar' + (j.paused ? ' off' : '')} role="progressbar" aria-valuemin={0} aria-valuemax={j.progress.total} aria-valuenow={Math.min(j.progress.done, j.progress.total)}>
          <i style={{ width: `${Math.min(100, (j.progress.done / Math.max(1, j.progress.total)) * 100)}%` }} />
        </span>
      )}
    </button>
  )
  const grouped = frame === 'b' ? props.jobs.filter((j) => !inline(j)) : []
  const autoSyncMinutes = usePrefs((s) => s.sync.autoMinutes)
  // 应用的状态文件（读到哪、书桌、左栏……）不算没提交的改动：不数、不列，跟着下一次提交、同步带上（task-urq7b，偏好「状态文件不算没提交的改动」）
  const userChanges = git?.changes.filter((c) => !c.state) ?? []
  const changed = userChanges.length
  // 一篇算一个（笔记和它的笔迹都冲突了也是「冲突 · 1」，解决页一起解决）
  const conflicts = [...new Map((git?.conflicts ?? []).map((c) => [c.note ?? c.path, c] as const)).values()]
  /** 一条冲突的两台设备和时间：本机的在前（「本机 11月26日 16:43 · iPad 11月26日 16:44」）；一边一整段不拆开，放不下只在「·」处换行（照方案页的图） */
  const sidesText = (c: ConflictItem) => {
    const s = sidesOf(c)
    const one = (x: ConflictItem['copyFrom'], mine: boolean) => {
      const ms = Date.parse(x.at)
      return <span className="nowrap">{`${mine ? t('本机') : x.device} ${Number.isNaN(ms) ? x.at : `${dateText(ms)} ${clock(ms)}`}`}</span>
    }
    return (
      <>
        {one(s.left, s.leftIsMine)} · {one(s.right, false)}
      </>
    )
  }
  /** 同步途中：这里点的、主进程在同步（自动同步、打开时先拉），或库正在 rebase / merge（终端里的）：写「正在同步」，提交、同步先不让点 */
  const syncing = busy === 'sync' || !!git?.busy || !!git?.syncing
  const unsaved = props.unsaved ?? []

  async function run(kind: 'commit' | 'sync', f: () => Promise<void>) {
    setBusy(kind)
    try {
      await f()
    } finally {
      setBusy(null)
    }
  }
  const commitBtn = (cls: string) => (
    <button className={cls} onClick={() => void run('commit', props.onCommit)} disabled={!changed || busy !== null || !!git?.busy} data-tip={t('立即提交')} data-side="above">
      <Codicon name="git-commit" size={14} />
      {busy === 'commit' ? t('正在提交') : t('提交')}
    </button>
  )
  const syncBtn = (cls: string) => (
    <button className={cls} onClick={() => void run('sync', props.onSync)} disabled={busy !== null || !!git?.busy} data-tip={t('和远端同步')} data-side="above">
      <Codicon name="sync" size={14} className={syncing ? 'spin' : ''} />
      {syncing ? syncText : t('同步')}
    </button>
  )
  /** 自动同步开着时下次的时间（设置 › Git和同步） */
  const next = git?.nextSync ? t('下次 {time}', { time: new Date(git.nextSync).toTimeString().slice(0, 5) }) : null
  /** 正在同步时写到哪一步：推送时写「正在推送」，量得到传了多少时加百分比（task-9qvqk：推几百 MB 要好几分钟） */
  const push = git?.syncing?.step === 'push' ? git.syncing : null
  const syncText = push?.total ? t('正在推送 · {n}%', { n: Math.min(99, Math.floor(((push.sent ?? 0) / push.total) * 100)) }) : push ? t('正在推送') : t('正在同步')
  /** 上次同步失败了（成功一次就清掉）：底栏写「推送失败 · 下次 23:31」，原因在悬停提示和弹层里 */
  const failed = !syncing && git?.hasRemote && git.syncError ? git.syncError : null
  const failTitle = failed ? ({ 推送失败: t('推送失败'), 拉取失败: t('拉取失败'), 同步失败: t('同步失败') } as Record<string, string>)[syncErrorTitle(failed.text)] : null
  const failRow = failed && (
    <div className="mwarn" role="status" data-testid="sync-error">
      <Codicon name="warning" size={12} className="ic" />
      {/* 什么时候失败的跟在原因后面，整段不拆开折行 */}
      <span>
        {failed.text} · <span className="nowrap">{when(failed.at, { time: true })}</span>
      </span>
    </div>
  )
  /** 「同步」那一处的一行状态：多久同步一次、下次什么时候 */
  const syncLine = git?.nextSync ? t('{every}同步一次 · {next}', { every: autoSyncLabel(autoSyncMinutes), next }) : git?.hasRemote ? t('仅手动同步') : t('未设置远程仓库')
  /** 菜单最下面一项：到设置 › Git和同步「自动同步」那一行（方向 A 的 A3） */
  const syncSettings = <MenuItem icon="settings-gear" className="go" label={t('同步设置…')} right={<Codicon name="chevron-right" size={12} />} onClick={() => (setPop(null), openSettingsAt('autoSync'))} />

  return (
    <footer className={'status gitbar' + (props.previewing ? ' previewing' : '')}>
      <div id="pv-slot" className="pv-slot" />
      {/* 只显示，不能点：换库、导入在左图标栏最下面的库图标里（库入口只留一个） */}
      <span className="bi vault" data-tip={props.vaultPath.replace(/^\/Users\/[^/]+/, '~')} data-side="above">
        <Codicon name="library" size={14} />
        <b>{props.vaultName}</b>
        {frame === 'b' && git?.branch && <span className="br">· {git.branch}</span>}
      </span>
      {frame === 'a' && git?.branch && (
        <span className="bi">
          <Codicon name="git-branch" size={14} />
          {git.branch}
        </span>
      )}
      {git && (
        <button className={'bi' + (unsaved.length ? ' err' : '')} data-testid="git-changed" onClick={(e) => setPop(pop?.kind === 'changes' ? null : { kind: 'changes', el: e.currentTarget })} disabled={frame === 'a' && !changed && !unsaved.length}>
          {/* 默认状态不挂标记（DESIGN.md）：都提交了只写字，有改动才出黄点；有写不进去的篇先说它（字只在内存里，不能说都提交了） */}
          {(changed > 0 || unsaved.length > 0) && <i className={'gdot ' + (unsaved.length ? 'err' : 'warn')} />}
          {unsaved.length ? (
            <span className="num err">{t('{n} 篇无法写入，内容仅在内存中', { n: unsaved.length })}</span>
          ) : committed && !changed ? (
            // 刚点了「提交」：这一格当场写「已提交」，几秒后换回（不弹提示，task-vv9nd）
            <span className="num" data-testid="git-committed">
              <Codicon name="check" size={14} className="ok" />
              {committed.text as string}
            </span>
          ) : changed ? (
            <span className="num">{t('未提交 · {n}', { n: changed })}</span>
          ) : (
            t('已全部提交')
          )}
        </button>
      )}
      {conflicts.length > 0 && (
        <button className="bi conflicts" data-testid="sync-conflicts" aria-expanded={pop?.kind === 'conflicts'} onClick={(e) => setPop(pop?.kind === 'conflicts' ? null : { kind: 'conflicts', el: e.currentTarget })}>
          <i className="gdot err" />
          <span className="num">{t('冲突 · {n}', { n: conflicts.length })}</span>
        </button>
      )}
      {/* 梦游做好的可视化：和冲突同一个样子（点 + 名词 · 个数），冲突在前 */}
      {viz && (
        <button className="bi" data-testid="dream-viz-status" aria-expanded={pop?.kind === 'viz'} data-tip={t('梦游新建的可视化')} data-side="above" onClick={(e) => setPop(pop?.kind === 'viz' ? null : { kind: 'viz', el: e.currentTarget })}>
          <i className="gdot acc" />
          <span className="num">{t('梦游可视化 · {n}', { n: viz.list.length })}</span>
        </button>
      )}
      {/* 手机请求全能模式：和冲突、梦游可视化同一个样子，处理完才走 */}
      {props.want && (
        <button className="bi" data-testid="phone-want" aria-expanded={pop?.kind === 'want'} data-tip={props.want.text} data-side="above" onClick={(e) => setPop(pop?.kind === 'want' ? null : { kind: 'want', el: e.currentTarget })}>
          <i className="gdot acc" />
          <span className="num">{t('全能模式请求 · {n}', { n: 1 })}</span>
        </button>
      )}
      {frame === 'a' && commitBtn('bi')}
      {frame === 'a' && (
        <button
          className="bi"
          data-testid="sync-btn"
          disabled={busy !== null || !!git?.busy}
          data-tip={failed ? failed.text : t('和远端同步')}
          data-side="above"
          onClick={(e) => setPop(pop?.kind === 'sync' ? null : { kind: 'sync', el: e.currentTarget })}
        >
          {failed ? <i className="gdot warn" /> : <Codicon name="sync" size={14} className={syncing ? 'spin' : ''} />}
          {syncing ? syncText : failed ? failTitle : t('同步')}
          {next && !syncing && <span className="nxt">· {next}</span>}
        </button>
      )}
      {/* B 平时不在底栏放「同步」（在「没提交」的弹层里）：正在同步、上次失败时才单独出一项，点了是同一个同步弹层 */}
      {frame === 'b' && (syncing || failed) && (
        <button className="bi" data-testid="sync-state" data-tip={failed ? failed.text : undefined} data-side="above" onClick={(e) => setPop(pop?.kind === 'sync' ? null : { kind: 'sync', el: e.currentTarget })}>
          {failed ? <i className="gdot warn" /> : <Codicon name="sync" size={14} className="spin" />}
          <span className="num">{syncing ? syncText : failTitle}</span>
          {failed && next && <span className="nxt">· {next}</span>}
        </button>
      )}
      {frame === 'a' && props.jobs.map(jobBtn)}
      {frame === 'b' && props.jobs.filter(inline).map(jobBtn)}
      {grouped.length > 0 && (
        <button className="bi job" onClick={(e) => setPop(pop?.kind === 'jobs' ? null : { kind: 'jobs', el: e.currentTarget })}>
          <Codicon name="loading" size={14} className="spin" />
          <span className="num">{t('后台任务 · {n}', { n: grouped.length })}</span>
        </button>
      )}
      {/* 后台做完的事（同步、拉取、导入、插件后台、更新）：一行字在这里，几秒后消失（@cn/design 提示 at: 'bar'，task-vv9nd） */}
      <span className="toast-bar-slot" />
      {props.away && (
        <span className="bi tidy-msg desk-away" data-testid="desk-away">
          <Codicon name="layout" size={14} />
          <span className="truncate" data-tip={t('已切到书桌「{name}」', { name: props.away.name })} data-side="above">
            {t('已切到书桌「{name}」', { name: props.away.name })}
          </span>
          <button className="lnk" data-tip={t('回到切书桌之前的样子')} data-key={keyFor('undo') ?? undefined} data-side="above" onClick={props.away.onBack}>
            {t('回到刚才')}
          </button>
          <button className="x" aria-label={t('关闭此提示')} onClick={props.away.onClose}>
            <Codicon name="close" size={12} />
          </button>
        </span>
      )}
      {props.tidy && (
        <span className="bi tidy-msg" data-testid="tidy-msg">
          <Codicon name="check" size={14} />
          <span className="truncate" data-tip={t('已整理：{said}', { said: props.tidy.said })} data-side="above">{t('已整理：{said}', { said: props.tidy.said })}</span>
          <button className="lnk" onClick={props.tidy.onUndo}>
            {t('撤销')}
          </button>
          <button className="x" aria-label={t('关闭此提示')} onClick={props.tidy.onClose}>
            <Codicon name="close" size={12} />
          </button>
        </span>
      )}
      {/* 中间空出来，后面几项靠右（提示 2026-12-10 起在左栏最下面，task-ga8e5） */}
      <span className="st-sp" />
      {props.translate}
      {props.update}
      {git && (
        <span className="bi" data-testid="week-commits">
          <span className="num">{t('本周 {n} 次提交', { n: git.weekCommits })}</span>
        </span>
      )}
      {props.bell}
      {props.ai}

      {pop?.kind === 'changes' && git && (
        <Popover anchor={pop.el} label={t('未提交的改动')} onClose={() => setPop(null)}>
          {unsaved.length > 0 && <div className="mh">{t('无法写入 · 内容仅在内存中，请勿退出')}</div>}
          {unsaved.map((u) => {
            return (
              <MenuItem
                key={'u' + u.path}
                className="unsaved"
                icon="warning"
                label={u.path}
                right={u.stash ? t('有备份') : t('没备份')}
                title={`${u.path} · ${u.stash ? t('内容已备份到 {path}，点击在访达中显示', { path: u.stash }) : t('备份也没写进去')}`}
                onClick={() => (setPop(null), u.stash ? props.onRevealStash?.(u.stash) : props.onOpen(u.path))}
              />
            )
          })}
          <div className="mh">{changed ? (
              <>
                {t('未提交的改动')}
                {' · '}
                <span className="num">{t('{n} 个文件', { n: changed })}</span>
              </>
            ) : unsaved.length ? (
              t('其余已全部提交')
            ) : (
              t('已全部提交')
            )}</div>
          {changed > 0 && git.autoCommitError && (
            <div className="mwarn" role="status" data-testid="autocommit-error">
              <Codicon name="warning" size={12} className="ic" />
              <span>
                {t('自动提交失败（{when}）：', { when: when(git.autoCommitError.at, { time: true }) })}
                {git.autoCommitError.text}
              </span>
            </div>
          )}
          {userChanges.map((c) => (
            <MenuItem key={c.path} icon="file-text" label={c.path} right={kindOf(c.code)} onClick={() => (setPop(null), props.onOpen(c.path))} />
          ))}
          <div className="btns">
            {frame === 'b' && commitBtn('btn btn-primary btn-sm')}
            {frame === 'b' && syncBtn('btn btn-sm')}
            <button className="btn btn-sm" onClick={() => (setPop(null), props.onHistory())}>
              <Codicon name="history" size={14} />
              {t('历史')}
            </button>
          </div>
          {frame === 'b' && (
            <>
              <div className="ms" />
              {failRow}
              <div className="mtx" data-testid="sync-line">{syncLine}</div>
              {syncSettings}
            </>
          )}
        </Popover>
      )}
      {pop?.kind === 'conflicts' && git && (
        <Popover anchor={pop.el} label={t('冲突')} className="cf-list" onClose={() => setPop(null)}>
          <div className="h">{t('冲突 · {n}', { n: conflicts.length })}</div>
          {conflicts.map((c) => (
            <div className="cf-row" key={c.id} data-testid="conflict-row">
              <span className="t">
                {c.name}
                <div className="s">{sidesText(c)}</div>
              </span>
              <button className="btn btn-sm" onClick={() => (setPop(null), props.onResolveConflict?.(c))}>
                {t('解决冲突')}
              </button>
            </div>
          ))}
          <div className="h cf-rest">{git.lastSync ? t('其余改动已同步 · {when}', { when: when(git.lastSync, { time: true }) }) : t('其余改动照常同步')}</div>
        </Popover>
      )}
      {pop?.kind === 'viz' && viz && (
        <Popover anchor={pop.el} label={t('梦游可视化')} className="cf-list vz-pop" onClose={() => setPop(null)}>
          <div className="h">{t('梦游可视化 · {n}', { n: viz.list.length })}</div>
          {viz.list.map((v) => (
            <div className="cf-row" key={v.id} data-testid="dream-viz-row">
              <span className="t">
                {v.title}
                <div className="s">{v.sub}</div>
              </span>
              <button className="btn btn-sm" onClick={() => (setPop(null), viz.onOpen(v.id))}>
                {t('打开')}
              </button>
            </div>
          ))}
          <MenuItem icon="wand" className="go" label={t('查看报告')} right={<Codicon name="chevron-right" size={12} />} onClick={() => (setPop(null), viz.onReport())} />
        </Popover>
      )}
      {pop?.kind === 'want' && props.want && (
        <Popover anchor={pop.el} label={t('全能模式请求')} className="cf-list" onClose={() => setPop(null)}>
          <div className="cf-row" data-testid="phone-want-row">
            <Codicon name="device-mobile" size={14} />
            <span className="t">{props.want.text}</span>
          </div>
          <div className="cf-acts">
            <button className="btn btn-sm" onClick={() => (setPop(null), props.want!.no())}>
              {t('拒绝', { ctx: '手机要全能' })}
            </button>
            <button className="btn btn-sm btn-primary" data-tip={props.want.yes.tip} data-side="above" onClick={() => (setPop(null), props.want!.yes.run())}>
              {props.want.yes.label}
            </button>
          </div>
        </Popover>
      )}
      {pop?.kind === 'sync' && (
        <Popover anchor={pop.el} label={t('同步')} onClose={() => setPop(null)}>
          {failRow}
          <div className="mtx" data-testid="sync-line">{syncLine}</div>
          <MenuItem icon="sync" label={t('立即同步')} disabled={syncing} onClick={() => (setPop(null), void run('sync', props.onSync))} />
          <div className="ms" />
          {syncSettings}
        </Popover>
      )}
      {pop?.kind === 'jobs' && (
        <Popover anchor={pop.el} label={t('后台在做的事')} onClose={() => setPop(null)}>
          <div className="mh">{t('后台在做的事')}</div>
          {grouped.map((j) => (
            <MenuItem key={j.id} icon={j.icon} glyph={j.ai && <AiIcon job={j.ai} size={16} fallback={j.icon} />} label={j.text} onClick={() => (setPop(null), j.onClick?.())} />
          ))}
        </Popover>
      )}
      {pop?.kind === 'job' && popJob && (
        <Popover anchor={pop.el} label={t('后台在做的事')} className="idx" onClose={() => setPop(null)}>
          {/* 详情里点了「到设置」那一项：弹层收起（「暂停」「继续」点了还开着，看得到变了） */}
          <div onClick={(e) => (e.target as Element).closest('.mi.go') && setPop(null)}>{popJob.detail}</div>
        </Popover>
      )}
    </footer>
  )
}
