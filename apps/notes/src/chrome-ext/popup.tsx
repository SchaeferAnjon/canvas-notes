/**
 * 点 Chrome 工具栏上的画布笔记图标出的小窗（task-katl3，设计页「学习流程」第 10 节的完整小窗）：
 * 头上名字和连接状态 → 课程笔记（课程页上；和画布笔记内置插件同一个组件 CourseNotesPanel）→ 这一页对应的笔记（「这页记过没有」，点了在画布笔记里打开）
 * → 剪藏（正文、选中的内容、截图，保存到哪）→ 划线（选中的一段 + 一句想法）→ 视频页上「记下这一刻」→ 底下设置、待保存几条。
 * 样子用画布笔记插件小窗那一套（plugins.css 的 .ps-*、剪藏小窗 clip.css 的 .c-*、主题变量），浅色石白、深色石墨。
 * 真正做事在后台（sw.ts）：小窗一点网页就关，框选截图、保存都不跟着断。
 */
import '../../../../packages/design/src/tokens.css'
import '../../../../packages/design/src/themes.css'
import '../../../../packages/design/src/settings.css'
import '../renderer/plugins/plugins.css'
import '../../plugins/clip/app/clip.css'
import './popup.css'
import { Codicon, type CodiconName } from '@cn/design'
import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { ChromeDest } from '../shared/chrome-ext'
import type { CourseNotesApi } from '../../plugins/course-notes/shared'
import { CourseNotesPanel } from '../../plugins/course-notes/app/panel'
import { chrome } from './chrome'
import type { Job, JobResult, PopupInfo, ToSw } from './msg'
import { langReady, t } from './t'

type Mode = 'text' | 'sel' | 'shot'
const MODE_ICON: Record<Mode, CodiconName> = { text: 'list-flat', sel: 'list-selection', shot: 'screen-cut' }
const MODE_NAME: Record<Mode, string> = { text: '正文', sel: '选中的内容', shot: '截图' }
const BIG: Record<Mode, string> = { text: '剪藏这一页', sel: '剪藏选中的内容', shot: '截图' }

const ask = <T,>(msg: ToSw) => chrome.runtime.sendMessage<T>(msg)

/** 小窗是给哪个标签页开的：工具栏点开的是当前标签页；测试里开成网页时带 ?tab= */
const tabParam = Number(new URLSearchParams(location.search).get('tab')) || undefined

// 浅色石白、深色石墨（跟着系统）
function applyTheme() {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  document.documentElement.dataset.skin = dark ? 'graphite' : 'stone'
  document.documentElement.dataset.tone = dark ? 'dark' : 'light'
}
applyTheme()
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme)

/** 保存到哪：'' 照内置剪藏（配对的那篇，没配对收件箱）；d:<文件夹> 在那里新建一篇；n:<笔记> 剪进那篇 */
function destOf(v: string): ChromeDest {
  if (v.startsWith('d:')) return { dir: v.slice(2) }
  if (v.startsWith('n:')) return { note: v.slice(2) }
  return null
}
const titleOf = (p: string) => p.split('/').pop()!.replace(/\.md$/i, '')

/** 课程笔记小窗问的东西：经后台转给画布笔记（课程目录在 Chrome 这一页里取好交给画布笔记认，见 sw.ts 的 courseOutline） */
function courseApi(tabId: number): CourseNotesApi {
  const callC = async <T,>(method: string, ...args: unknown[]): Promise<T> => {
    const r = await ask<{ value?: T; error?: string }>({ op: 'course', method, args, tabId })
    if (r.error) throw new Error(r.error)
    return r.value as T
  }
  return {
    outline: () => callC('outline'),
    view: (c) => callC('view', c),
    onChange: (cb) => {
      const timer = setInterval(cb, 2000)
      return () => clearInterval(timer)
    },
    models: () => callC('models'),
    setModel: (id) => callC('setModel', id),
    start: (c, items, kinds) => callC('start', c, items, kinds),
    pause: () => callC('pause'),
    resume: () => callC('resume'),
    stop: () => callC('stop'),
    openNote: (path) => void ask({ op: 'open', path }),
  }
}

function Popup() {
  const [info, setInfo] = useState<PopupInfo | null>(null)
  const [mode, setMode] = useState<Mode>('text')
  const [range, setRange] = useState<'visible' | 'box'>('visible')
  const [dest, setDest] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null)

  const load = () => void ask<PopupInfo>({ op: 'info', tabId: tabParam }).then(setInfo)
  useEffect(load, [])
  useEffect(() => {
    if (info?.sel && mode === 'text' && !said) setMode('sel')
  }, [!!info?.sel])
  const course = useMemo(() => (info?.tab && info.conn.course ? courseApi(info.tab.id) : null), [info?.tab?.id, info?.conn.course])

  if (!info) return <div className="pshell cx-pop" aria-busy="true" />
  const { conn, tab } = info
  const web = !!tab && /^https?:/i.test(tab.url)

  const run = async (job: Job, key: string) => {
    if (!tab || busy) return
    setBusy(key)
    setSaid(null)
    try {
      // 框选：小窗收起，在网页上拖
      if (job.what === 'shot' && job.range === 'box') {
        void ask({ op: 'job', tabId: tab.id, job })
        return window.close()
      }
      const r = await ask<JobResult>({ op: 'job', tabId: tab.id, job })
      if ('saved' in r) setSaid({ text: t('已保存到《{title}》', { title: r.saved.title }), ok: true })
      else if ('queued' in r) setSaid({ text: t('已加入待保存：画布笔记打开后自动保存'), ok: true })
      else setSaid({ text: r.error, ok: false })
      if (job.what === 'line' && !('error' in r)) setNote('')
      load()
    } finally {
      setBusy(null)
    }
  }

  const status =
    conn.state === 'connected' ? (
      <span className="ps-st" data-testid="cx-state" data-state="connected">
        <i className="ps-dot ok" />
        {t('已连接')}
      </span>
    ) : conn.state === 'unpaired' ? (
      <span className="ps-st" data-testid="cx-state" data-state="unpaired">
        <i className="ps-dot warn" />
        {t('未配对')}
      </span>
    ) : (
      <span className="ps-st" data-testid="cx-state" data-state="offline">
        <i className="ps-dot" />
        {t('画布笔记未打开')}
      </span>
    )

  const paired = info.dests?.paired ?? null
  const destSel = (
    <label className="ps-dest cx-dest">
      <Codicon name="folder" size={14} />
      {t('保存到')}
      <select className="cx-sel" aria-label={t('保存到')} value={dest} onChange={(e) => setDest(e.currentTarget.value)} disabled={!info.dests}>
        <option value="">{paired ? `《${titleOf(paired)}》` : t('收件箱')}</option>
        {info.dests && (
          <>
            {paired && <option value={`d:${info.dests.inbox}`}>{t('收件箱')}</option>}
            <optgroup label={t('文件夹')}>
              {info.dests.folders
                .filter((f) => f !== info.dests!.inbox)
                .map((f) => (
                  <option key={f} value={`d:${f}`}>
                    {f.split('/').join(' / ')}
                  </option>
                ))}
            </optgroup>
            {info.dests.boards.length > 0 && (
              <optgroup label={t('白板')}>
                {info.dests.boards.map((b) => (
                  <option key={b} value={`n:${b}`}>
                    {titleOf(b)}
                  </option>
                ))}
              </optgroup>
            )}
          </>
        )}
      </select>
    </label>
  )

  return (
    <div className="pshell cx-pop">
      <div className="ps-hd">
        <img className="cx-logo" src="icons/32.png" alt="" width={18} height={18} />
        <span className="nm">{t('画布笔记')}</span>
        {status}
      </div>
      <div className="ps-body">
        {conn.state === 'offline' && (
          <div className="ps-sec cx-note" data-testid="cx-offline">
            <span>{t('画布笔记未打开：要保存的内容先留在这里，打开后自动保存')}</span>
            <button type="button" className="c-btn" onClick={() => void ask({ op: 'openApp' })}>
              {t('打开画布笔记')}
            </button>
          </div>
        )}
        {conn.state === 'unpaired' && (
          <div className="ps-sec cx-note" data-testid="cx-unpaired">
            <span>{t('点「配对」后，在画布笔记中点「允许」')}</span>
            <button type="button" className="c-btn" disabled={busy === 'pair'} onClick={() => (setBusy('pair'), void ask<unknown>({ op: 'pair' }).then((r) => (setBusy(null), (r as { error?: string }).error ? setSaid({ text: (r as { error: string }).error, ok: false }) : load())))}>
              {busy === 'pair' && <Codicon name="loading" size={12} className="spin" />}
              {t('配对')}
            </button>
          </div>
        )}

        {course && tab && (
          <>
            <CourseNotesPanel api={course} t={t} pageKey={tab.url} />
            <div className="ps-hr" />
          </>
        )}

        {web && !!info.page?.notes.length && (
          <div className="ps-sec cx-notes" data-testid="cx-notes">
            <div className="ps-lab">{t('这一页的笔记')}</div>
            {info.page.notes.map((n) => (
              <div key={n.path} className="c-pair">
                <Codicon name="file-text" size={16} className="c-pic on" />
                <div className="c-ptx">
                  <div className="c-pt truncate">{n.title}</div>
                  <div className="c-ps truncate">{n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')).split('/').join(' / ') : ''}</div>
                </div>
                <button type="button" className="c-btn" onClick={() => void ask({ op: 'open', path: n.path }).then(() => window.close())}>
                  {t('打开')}
                </button>
              </div>
            ))}
          </div>
        )}

        {web ? (
          <>
            <div className="ps-sec c-act">
              <div className="ps-lab">{t('剪藏')}</div>
              <div className="sa-seg c-seg" role="radiogroup" aria-label={t('剪藏类型')}>
                {(['text', 'sel', 'shot'] as const).map((m) => {
                  const off = m === 'sel' && !info.sel
                  return (
                    <button key={m} type="button" role="radio" aria-checked={mode === m} className={(mode === m ? 'on' : '') + (off ? ' off' : '')} disabled={off} title={off ? t('先在网页上选中文字') : undefined} onClick={() => setMode(m)}>
                      <Codicon name={MODE_ICON[m]} size={14} />
                      {t(MODE_NAME[m])}
                    </button>
                  )
                })}
              </div>
              {mode === 'shot' && (
                <div className="sa-seg c-seg sm" role="radiogroup" aria-label={t('截图范围')}>
                  {(['visible', 'box'] as const).map((r) => (
                    <button key={r} type="button" role="radio" aria-checked={range === r} className={range === r ? 'on' : ''} onClick={() => setRange(r)}>
                      {r === 'visible' ? t('可见区域') : t('框选')}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="ps-big"
                disabled={!!busy || (mode === 'sel' && !info.sel)}
                onClick={() => void run(mode === 'text' ? { what: 'page', dest: destOf(dest) } : mode === 'sel' ? { what: 'sel', dest: destOf(dest) } : { what: 'shot', range, dest: destOf(dest) }, mode)}
              >
                {busy === mode && <Codicon name="loading" size={14} className="spin" />}
                {t(BIG[mode])}
              </button>
              {destSel}
              {said && (
                <div className={'ps-dest cx-said' + (said.ok ? '' : ' err')} role="status" data-testid="cx-said">
                  <Codicon name={said.ok ? 'check' : 'warning'} size={14} />
                  <span className="truncate">{said.text}</span>
                </div>
              )}
            </div>

            <div className="ps-hr" />
            <div className="ps-sec cx-line">
              <div className="ps-lab">{t('划线')}</div>
              {info.sel ? <blockquote className="cx-quote">{info.sel.preview}</blockquote> : <div className="cx-empty">{t('先在网页上选中文字')}</div>}
              <div className="cx-row">
                <input className="cx-in" placeholder={t('想法')} aria-label={t('想法')} value={note} disabled={!info.sel} onChange={(e) => setNote(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && info.sel && void run({ what: 'line', dest: destOf(dest), note }, 'line')} />
                <button type="button" className="c-btn" disabled={!info.sel || !!busy} onClick={() => void run({ what: 'line', dest: destOf(dest), note }, 'line')}>
                  {busy === 'line' && <Codicon name="loading" size={12} className="spin" />}
                  {t('划线')}
                </button>
              </div>
            </div>

            {info.video && (
              <>
                <div className="ps-hr" />
                <div className="ps-sec">
                  <div className="ps-row">
                    <Codicon name="play-circle" size={16} />
                    {t('记下这一刻')}
                    <span className="r">
                      <button type="button" className="c-btn" disabled={!!busy} onClick={() => void run({ what: 'moment', dest: destOf(dest) }, 'moment')}>
                        {busy === 'moment' && <Codicon name="loading" size={12} className="spin" />}
                        {t('记下')}
                      </button>
                    </span>
                  </div>
                </div>
              </>
            )}
          </>
        ) : (
          <div className="ps-sec cx-empty">{t('只能保存 http(s) 网页')}</div>
        )}
      </div>
      <div className="ps-ft">
        <button type="button" className="ps-set" onClick={() => void ask({ op: 'settings' })}>
          <Codicon name="settings-gear" size={14} />
          {t('设置')}
        </button>
        {info.pending > 0 && (
          <span className="r" data-testid="cx-pending">
            {t('待保存 · {n}', { n: info.pending })}
          </span>
        )}
      </div>
    </div>
  )
}

void langReady.then(() => createRoot(document.getElementById('root')!).render(<Popup />))
