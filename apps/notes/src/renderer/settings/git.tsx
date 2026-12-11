/**
 * 设置 › Git和同步（方向 A）：提交（署名、自动提交、历史里藏起软件自己的设置文件）、同步（远程地址、自动同步、
 * 打开库时先拉一次、退出前推一次、两边都改了同一篇怎么办）、不进Git的（库里的 .gitignore）、备份（每天一份 git bundle）。
 * 一页只有一颗黑色主按钮：远程地址存前是「保存」，存后是「现在同步」。
 */
import { Codicon } from '@cn/design'
import { useEffect, useRef, useState } from 'react'
import { AUTO_COMMIT_CHOICES } from '../../shared/appearance'
import { AUTO_SYNC_CHOICES, autoSyncLabel, type SyncPrefs } from '../../shared/prefs'
import { when } from '../../shared/when'
import { setHideInternal, useHideInternal } from '../history-hide'
import { Toggle, type SettingsProps } from '../Settings'
import { errText } from '../settings-ai'
import { t as tNow } from '../../shared/i18n'
import { useT } from '../i18n'
import { Group, Lnk, Row, Sel, useSaid } from './ui'
import type { BigFile } from '../../shared/big-gif'
import { convertGifNow, mbText } from '../media/big-gif'
import { ipcOn } from '../crash/ipc'

/** 下次同步的时间：只写钟点（15:50） */
export const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5)

const commitLabel = (m: number) => (m === 0 ? tNow('关') : m < 60 ? tNow('每 {n} 分钟', { n: m }) : tNow('每小时'))

export function GitPage(props: SettingsProps) {
  const t = useT()
  const said = useSaid()
  const hide = useHideInternal()
  const sync = props.settings.sync
  const [plan, setPlan] = useState<{ lastSync: number | null; nextSync: number | null; syncError: { at: number; text: string } | null; hasRemote: boolean } | null>(null)
  const readState = () => window.cn.gitState().then((g) => setPlan({ lastSync: g.lastSync, nextSync: g.nextSync, syncError: g.syncError, hasRemote: g.hasRemote }))
  useEffect(() => {
    void readState()
  }, [sync.autoMinutes])
  const setSync = <K extends keyof SyncPrefs>(k: K, v: SyncPrefs[K], hint: string) => {
    const old = sync[k]
    if (old === v) return
    void props.onChange({ sync: { [k]: v } }).then(() => readState())
    said.saved(hint, () => void props.onChange({ sync: { [k]: old } }).then(() => readState()))
  }
  const min = props.settings.autoCommitMinutes
  return (
    <>
      <Group title={t('提交')}>
        <IdentityRow />
        <Row id="autoCommit">
          <Sel
            label={t('自动提交')}
            value={min}
            options={AUTO_COMMIT_CHOICES.map((m) => [m, commitLabel(m)] as const)}
            onChange={(v) => {
              void props.onChange({ autoCommitMinutes: v }).then(props.onGitChanged)
              said.saved(v === 0 ? t('不再自动提交；退出前照样提交') : t('{every}自动提交一次', { every: commitLabel(v) }), () => void props.onChange({ autoCommitMinutes: min }).then(props.onGitChanged))
            }}
          />
        </Row>
        <Row id="hideInternal">
          <Toggle
            on={hide}
            label={t('在历史中隐藏应用设置文件')}
            onChange={(v) => {
              setHideInternal(v)
              said.saved(v ? t('历史里不列左栏、首页、置顶这些设置的改动；历史头上「⋯」是同一个开关') : t('历史里也列出应用自己的设置文件'), () => setHideInternal(!v))
            }}
          />
        </Row>
      </Group>
      <Group title={t('同步')}>
        <RemoteRow {...props} onSynced={() => void readState()} />
        <Row
          id="autoSync"
          desc={
            sync.autoMinutes === 0
              ? undefined
              : syncLine(t, autoSyncLabel(sync.autoMinutes), plan?.nextSync ? hhmm(plan.nextSync) : null, !!plan && !plan.hasRemote)
          }
        >
          <Sel
            label={t('自动同步')}
            value={sync.autoMinutes}
            options={AUTO_SYNC_CHOICES.map((m) => [m, autoSyncLabel(m)] as const)}
            onChange={(v) =>
              // 不翻：「每」换「每隔」只改中文的说法，英文里没有「每」
              setSync('autoMinutes', v, v === 0 ? t('仅在点击「同步」时联网') : t('{every}同步一次 · 底栏「同步」旁会写下次的时间', { every: autoSyncLabel(v).replace('每', '每隔') }))
            }
          />
        </Row>
        <Row id="pullOpen">
          <Toggle on={sync.pullOnOpen} label={t('打开库时拉取')} onChange={(v) => setSync('pullOnOpen', v, v ? t('下次打开这个库时先拉一次') : t('打开库时不再先拉'))} />
        </Row>
        <Row id="pushQuit">
          <Toggle on={sync.pushOnQuit} label={t('退出前推送')} onChange={(v) => setSync('pushOnQuit', v, v ? t('退出前推送，没网时照常退出') : t('退出时不再推'))} />
        </Row>
        <Row id="conflict" info />
      </Group>
      <Group title={t('大文件')}>
        <LargeFilesRow />
      </Group>
      <Group title={t('Git 忽略')}>
        <IgnoreRow />
      </Group>
      <Group title={t('备份')}>
        <BackupRow {...props} />
      </Group>
      <p className="sa-note">{t('同步 = 提交、拉取、推送。未设置远程时，Git 历史仅保存在本机。')}</p>
    </>
  )
}

/** 自动同步那一行的说明：多久一次，下次几点，还没填远程地址时说一声（几种情况各一句，不拼） */
function syncLine(t: (k: string, p?: Record<string, string>) => string, every: string, next: string | null, noRemote: boolean): string {
  if (next && noRemote) return t('同步 = 提交、拉取、推送；{every}一次，下次 {time}（未填写远程地址，填写后才同步）', { every, time: next })
  if (next) return t('同步 = 先提交，再拉，再推；{every}一次，下次 {time}', { every, time: next })
  if (noRemote) return t('同步 = 提交、拉取、推送；{every}一次（未填写远程地址，填写后才同步）', { every })
  return t('同步 = 先提交，再拉，再推；{every}一次', { every })
}

/**
 * 提交署名：每次提交记进历史的名字和邮箱。这台 Mac 上 git 没设时，打开库时软件按系统用户给这个库设了一个（main/git-identity.ts）；
 * 这里看得到、能改（只改这个库的 .git/config）
 */
function IdentityRow() {
  const t = useT()
  const said = useSaid()
  const [id, setId] = useState<{ name: string; email: string; local: boolean } | null | undefined>(undefined)
  const [draft, setDraft] = useState<{ name: string; email: string } | null>(null)
  /** 存不进去的原因（邮箱格式不对……）：写在框下面 */
  const [bad, setBad] = useState('')
  useEffect(() => void window.cn.gitIdentity().then(setId), [])
  async function save() {
    if (!draft) return
    try {
      setId(await window.cn.setGitIdentity(draft.name, draft.email))
      setDraft(null)
      setBad('')
      said.say(t('已更新提交署名，用于之后的提交'))
    } catch (err) {
      setBad(errText(err))
    }
  }
  const cancel = () => (setDraft(null), setBad(''))
  const where = id === undefined ? '' : id?.local ? t('仅用于此库') : id ? t('使用本机 Git 的全局设置；修改仅作用于此库') : t('填上后仅用于此库')
  if (draft)
    return (
      <Row id="gitId" full desc={where} more={bad ? <div className="sa-kwarn" role="alert">{bad}</div> : undefined}>
        <form
          className="sa-inline"
          aria-label={t('改提交署名')}
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
          onKeyDown={(e) => {
            // Esc 只收起这一行（第 5 轮：以前整个设置关掉，填的字丢了）
            if (e.key !== 'Escape') return
            e.preventDefault()
            e.stopPropagation()
            e.nativeEvent.stopImmediatePropagation()
            cancel()
          }}
        >
          <input className="sa-fld id-name" aria-label={t('署名的名字')} placeholder={t('名字')} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoFocus />
          <input className="sa-fld" aria-label={t('署名的邮箱')} aria-invalid={!!bad || undefined} placeholder={t('邮箱')} value={draft.email} onChange={(e) => (setDraft({ ...draft, email: e.target.value }), setBad(''))} />
          <button className="sa-btn primary" type="submit" disabled={!draft.name.trim() || !draft.email.trim()}>
            {t('保存')}
          </button>
          <button className="sa-btn ghost" type="button" onClick={cancel}>
            {t('取消')}
          </button>
        </form>
      </Row>
    )
  return (
    <Row
      id="gitId"
      desc={
        <span data-testid="git-identity">
          {id === undefined ? (
            t('正在读…')
          ) : id ? (
            <>
              {id.name} · {id.email} · {where}
            </>
          ) : (
            <>
              <i className="dot warn" />
              {t('未设置，提交将失败 · {where}', { where })}
            </>
          )}
        </span>
      }
    >
      <button className="sa-btn" type="button" disabled={id === undefined} onClick={() => setDraft({ name: id?.name ?? '', email: id?.email ?? '' })}>
        {t('改', { ctx: '提交署名' })}
      </button>
    </Row>
  )
}

/** 远程地址：整行宽的框，存前「保存」、存后「现在同步」（这一页唯一的黑色主按钮）；框下面一句说存没存、上次同步怎样 */
function RemoteRow(props: SettingsProps & { onSynced(): void }) {
  const t = useT()
  const said = useSaid()
  const [remote, setRemote] = useState('')
  const typed = useRef(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [lastSync, setLastSync] = useState<number | null>(null)
  const [syncError, setSyncError] = useState<{ at: number; text: string } | null>(null)
  const [nextSync, setNextSync] = useState<number | null>(null)
  const readState = () =>
    window.cn.gitState().then((g) => {
      setLastSync(g.lastSync)
      setSyncError(g.syncError)
      setNextSync(g.nextSync)
    })
  useEffect(() => {
    void window.cn.gitRemote().then((r) => {
      // 读回来之前已经在框里打了字：不拿读到的盖掉
      if (!typed.current) setRemote(r?.url ?? '')
      setSaved(r?.url ?? null)
    })
    void readState()
  }, [])
  // 自动同步做完、失败（设置开着时）：这一行跟着换
  useEffect(() => window.cn.onSyncState(() => void readState()), [])
  const dirty = !!remote.trim() && remote.trim() !== saved
  async function save() {
    try {
      const r = await window.cn.setGitRemote(remote)
      setSaved(r?.url ?? null)
      said.say(t('已保存远程地址'))
      props.onGitChanged()
    } catch (err) {
      said.say(errText(err))
    }
  }
  // 离开这一页（换到别的设置页、关上设置）时，填了没存的地址自动存
  const latest = useRef({ remote, dirty })
  latest.current = { remote, dirty }
  useEffect(
    () => () => {
      const { remote: url, dirty: unsaved } = latest.current
      if (!unsaved) return
      void window.cn.setGitRemote(url).then(
        () => (props.onNotice(tNow('已保存远程地址')), props.onGitChanged()),
        (err: unknown) => props.onNotice(errText(err)),
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const state = dirty ? (
    <>
      <i className="dot warn" />
      {t('地址未保存：按')} <kbd>↵</kbd> {t('或点「保存」 · 离开此页时自动保存')}
    </>
  ) : saved && syncError ? (
    <>
      <i className="dot warn" />
      {/* 推送、拉取卡住的原因自己就以「推送失败：」开头，不再套一层「上次同步失败」 */}
      {/^(推送|拉取)失败/.test(syncError.text) ? `${syncError.text} · ${when(syncError.at, { time: true })}` : t('上次同步失败（{when}）：{text}', { when: when(syncError.at, { time: true }), text: syncError.text })}
      {nextSync ? ` · ${t('下次 {time}', { time: hhmm(nextSync) })}` : ''}
    </>
  ) : saved ? (
    <>
      <i className="dot ok" />
      {t('已保存地址')} · {lastSync ? t('上次同步{when}', { when: when(lastSync, { time: true }) }) : t('尚未同步：点击「立即同步」推送')}
    </>
  ) : (
    t('未设置远程仓库')
  )
  return (
    <Row id="remote" full desc={<span data-testid="git-remote-state">{state}</span>}>
      <form
        className="sa-inline"
        onSubmit={(e) => {
          e.preventDefault()
          if (dirty) void save()
        }}
      >
        <input className="sa-fld mono" aria-label={t('远程地址')} placeholder={t('例如 git@github.com:user/notes.git')} value={remote} onChange={(e) => ((typed.current = true), setRemote(e.target.value))} />
        {saved && !dirty ? (
          <button
            type="button"
            className="sa-btn primary"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true)
              try {
                await props.onSync()
                await readState()
                props.onSynced()
              } finally {
                setSyncing(false)
              }
            }}
          >
            <Codicon name="sync" size={14} className={syncing ? 'spin' : undefined} />
            {syncing ? t('正在同步') : t('立即同步')}
          </button>
        ) : (
          <button type="submit" className="sa-btn primary" disabled={!dirty}>
            <Codicon name="save" size={14} />
            {t('保存')}
          </button>
        )}
      </form>
    </Row>
  )
}

/**
 * 库里大于 20 MB 的文件（推送前「大文件提醒」那道门槛，main/large-files.ts）：一个个列出来，GIF 带「转换」（转成视频，task-va5o6；
 * 点过「不用」的也能在这里再转，media/big-gif.ts）。文件变了（转好了、删了）跟着重读
 */
function LargeFilesRow() {
  const t = useT()
  const [files, setFiles] = useState<BigFile[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const load = () => void window.cnGif.large().then((f) => alive && (setFiles(f), setBusy((b) => (b && f.some((x) => x.path === b) ? b : null))))
    load()
    const off = ipcOn(window.cn.onFilesChanged, 'cn.onFilesChanged')(load)
    return () => ((alive = false), off())
  }, [])
  const desc = files === null ? t('正在读…') : files.length ? t('{n} 个 · 同步会变慢；GIF 可以转换为视频', { n: files.length }) : t('没有大于 20 MB 的文件')
  return (
    <Row
      id="largeFiles"
      full
      desc={desc}
      more={
        files?.length ? (
          <ul className="sa-big" data-testid="large-files">
            {files.map((f) => (
              <li key={f.path}>
                <span className="p truncate" title={f.path}>
                  {f.path}
                </span>
                <span className="sz num">{mbText(f.bytes)}</span>
                {f.gif && (
                  <button
                    type="button"
                    className="sa-btn"
                    disabled={busy !== null}
                    onClick={() => {
                      setBusy(f.path)
                      convertGifNow(f.path)
                    }}
                  >
                    {busy === f.path ? t('正在转换…') : t('转换', { ctx: '大 GIF 转视频' })}
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : undefined
      }
    />
  )
}

/** 不进Git的文件：库里的 .gitignore（每行一个规则），「编辑…」在这一行里改，存了算一次提交 */
function IgnoreRow() {
  const t = useT()
  const said = useSaid()
  const [text, setText] = useState<string | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => void window.cn.gitIgnore().then(setText), [])
  const rules = (text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
  const shown = rules.slice(0, 3).join(t('、', { ctx: '列举' }))
  const desc =
    text === null
      ? t('正在读…')
      : rules.length > 3
        ? t('{rules} 等 {n} 条 · 写入库中的 .gitignore；已纳入 Git 的文件不受影响', { rules: shown, n: rules.length })
        : rules.length
          ? t('{rules} · 写入库中的 .gitignore；已纳入 Git 的文件不受影响', { rules: shown })
          : t('未设置：库中文件全部纳入 Git；写入库中的 .gitignore')
  if (draft !== null)
    return (
      <Row id="ignore" full desc={t('每行一条，例如 *.mp4、大文件夹/；已纳入 Git 的文件保留不变')}>
        <form
          className="sa-inline"
          onSubmit={(e) => {
            e.preventDefault()
            void window.cn.setGitIgnore(draft).then(
              () => {
                setText(draft)
                setDraft(null)
                said.say(t('已保存 · 忽略的文件：已更新 .gitignore 并提交'))
              },
              (err: unknown) => said.say(errText(err)),
            )
          }}
        >
          <textarea className="sa-fld mono" aria-label={t('忽略的文件')} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
          <button type="submit" className="sa-btn">
            {t('保存')}
          </button>
          <button type="button" className="sa-btn ghost" onClick={() => setDraft(null)}>
            {t('取消')}
          </button>
        </form>
      </Row>
    )
  return (
    <Row id="ignore" desc={desc}>
      <button type="button" className="sa-btn" disabled={text === null} onClick={() => setDraft(text ?? '')}>
        {t('编辑…')}
      </button>
    </Row>
  )
}

/** 每天备份一份到：iCloud云盘或自己选的文件夹（外接盘），整个库的历史打成一个文件 */
function BackupRow(props: SettingsProps) {
  const t = useT()
  const said = useSaid()
  const s = props.settings.sync
  const [st, setSt] = useState<{ at: number | null; file: string | null; error: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => void window.cn.backupState().then(setSt), [s.backup, s.backupDir])
  async function now() {
    setBusy(true)
    try {
      setSt(await window.cn.backupNow())
    } finally {
      setBusy(false)
    }
  }
  const value = s.backup
  const label = (v: SyncPrefs['backup']) => (v === 'off' ? t('不备份') : v === 'icloud' ? t('iCloud 云盘') : s.backupDir ? t('{name}（选的文件夹）', { name: s.backupDir.split('/').pop() }) : t('选文件夹…'))
  // 「现在备一份」放在说明后面（不放在下拉旁边，右边那一列只有下拉）
  const desc =
    value === 'off' ? undefined : (
      <span data-testid="backup-state">
        {st?.error ? (
          <>
            <i className="dot warn" />
            {t('上次没备成：{err}', { err: st.error })}
          </>
        ) : busy ? (
          t('正在备份…')
        ) : st?.at ? (
          t('上次备份 · {when} · {file}', { when: when(st.at, { time: true }), file: st.file?.replace(/^\/Users\/[^/]+/, '~') ?? '' })
        ) : (
          t('尚未备份')
        )}
        {!busy && <Lnk onClick={() => void now()}>{t('立即备份')}</Lnk>}
      </span>
    )
  return (
    <Row id="backup" desc={desc}>
      <Sel
        label={t('每日备份到')}
        value={value === 'folder' ? 'folder' : value}
        options={[
          ['off', t('不备份')],
          ['icloud', t('iCloud 云盘')],
          ['folder', label('folder')],
        ]}
        onChange={async (v) => {
          const old = { backup: s.backup, backupDir: s.backupDir }
          if (v === 'folder') {
            // 选文件夹：系统选文件夹的框，取消了就照旧
            const dir = await window.cn.pickBackupDir()
            if (!dir) return
            await props.onChange({ sync: { backup: 'folder', backupDir: dir } })
          } else await props.onChange({ sync: { backup: v } })
          if (v !== 'off') void now()
          said.saved(v === 'off' ? t('不再另存备份') : t('每日备份到「{place}」；现在先备一份', { place: v === 'folder' ? t('选的文件夹') : t('iCloud 云盘') }), () => void props.onChange({ sync: old }))
        }}
      />
    </Row>
  )
}
