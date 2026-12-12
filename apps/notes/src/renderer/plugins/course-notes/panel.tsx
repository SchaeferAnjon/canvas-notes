/**
 * 课程笔记小窗中间那一块（task-29yit，设计页「学习流程」课程笔记插件一节，演示 demo/ 里的样子）：
 * 认出的是哪门课、三类要不要（视频、阅读、Jupyter Notebook）、按周列出每一项、保存到哪、写笔记的模型、估计、一颗大按钮；
 * 生成中是进度、暂停、停止；做好的打勾，点名字打开那一篇；核对没过的写「待核对」；不是课程网页只说原因。
 *
 * 画布笔记的内置插件（小窗外壳是插件框架那套）和「画布笔记」Chrome 插件用的是这同一个组件：
 * 只依赖 React、@cn/design 的图标和 shared/course-notes.ts，不碰 Electron、window.cn*。要的东西都从 api 来（CourseNotesApi），
 * 界面文字从 t 来（画布笔记传 useT()，Chrome 插件传自己的）。样子在同目录 panel.css。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  type CourseItem,
  type CourseKind,
  type CourseNotesApi,
  type CourseOutline,
  type CourseView,
  emptyNote,
  estimate,
  FOLLOW,
  fmtMin,
  fmtTokens,
  kindName,
  KINDS,
  leftOf,
  type NoteModel,
  progressOf,
  rowState,
  stepName,
  type Translate,
} from '../../../shared/course-notes'
import './panel.css'

const KIND_ICON: Record<CourseKind, CodiconName> = { video: 'play-circle', reading: 'book', lab: 'notebook' }

/** 勾选框：没勾只留细边，勾上强调色底加白勾；mixed 是一道横杠（周头、全选） */
function Check(props: { on: boolean; mixed?: boolean; disabled?: boolean; label: string; onChange(): void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={props.mixed ? 'mixed' : props.on}
      aria-label={props.label}
      disabled={props.disabled}
      className={'cnc-cb' + (props.on ? ' on' : '') + (props.mixed ? ' mixed' : '')}
      onClick={(e) => (e.stopPropagation(), props.onChange())}
    >
      {props.mixed ? <i /> : props.on ? <Codicon name="check" size={12} /> : null}
    </button>
  )
}

/** 照课程顺序排 */
const ordered = (c: CourseOutline, ids: Iterable<string>) => {
  const set = new Set(ids)
  return c.weeks.flatMap((w) => w.items.map((x) => x.id)).filter((id) => set.has(id))
}

/** 小窗中间一块；api 是宿主给的（内置插件、Chrome 插件各一份），t 是界面文字 */
export function CourseNotesPanel({ api, t, pageKey }: { api: CourseNotesApi; t: Translate; /** 网页换了（地址变了）就重新认 */ pageKey: string }) {
  const [course, setCourse] = useState<CourseOutline | null | undefined>(undefined)
  const [view, setView] = useState<CourseView | null>(null)
  const [models, setModels] = useState<NoteModel[]>([])
  const [modelsOpen, setModelsOpen] = useState(false)
  const [picked, setPicked] = useState<string[] | null>(null)
  const [kinds, setKinds] = useState<Record<CourseKind, boolean> | null>(null)
  const [open, setOpen] = useState<number[]>([])
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setCourse(undefined)
    setPicked(null)
    api.outline().then(
      (c) => live && setCourse(c),
      (e: Error) => live && (setErr(e.message), setCourse(null)),
    )
    return () => void (live = false)
  }, [api, pageKey])

  const refresh = useCallback(() => {
    if (course) void api.view(course).then(setView, (e: Error) => setErr(e.message))
  }, [api, course])
  useEffect(() => {
    if (!course) return
    refresh()
    void api.models().then(setModels, () => setModels([]))
    return api.onChange(refresh)
  }, [api, course, refresh])

  // 打开时：这一页那一周展开；勾上这一周还没生成的（停过的：勾上停下时还没做的）
  useEffect(() => {
    if (!course || !view || picked) return
    const ks = view.kinds
    setKinds(ks)
    const j = view.job?.course === course.key ? view.job : null
    const wk = course.week ?? course.weeks.find((w) => w.items.some((x) => ks[x.kind] && !view.made[x.id]))?.n ?? course.weeks[0]?.n ?? 1
    if (j && j.status === 'stopped') setPicked(ordered(course, leftOf(j)))
    else setPicked((course.weeks.find((w) => w.n === wk)?.items ?? []).filter((x) => ks[x.kind] && !view.made[x.id]).map((x) => x.id))
    setOpen([wk])
  }, [course, view, picked])

  const job = view && course && view.job?.course === course.key ? view.job : null
  const other = view?.job && course && view.job.course !== course.key && (view.job.status === 'running' || view.job.status === 'paused') ? view.job : null
  const busy = job?.status === 'running'
  const active = busy || job?.status === 'paused'
  const all = useMemo(() => course?.weeks.flatMap((w) => w.items) ?? [], [course])
  const model = models.find((m) => m.id === view?.model) ?? models[0]

  if (course === undefined)
    return (
      <div className="cnc-wait" aria-busy="true">
        <Codicon name="loading" size={14} className="spin" />
        {t('读取课程目录')}
      </div>
    )
  if (!course)
    return (
      <div className="cnc-none" data-testid="course-none">
        <Codicon name="info" size={16} />
        <div>
          <b>{t('此页面不是课程')}</b>
          <span>{err ?? t('打开课程的目录页或其中一集后可用')}</span>
        </div>
      </div>
    )
  if (!view || !picked || !kinds) return null

  const made = view.made
  const isMade = (id: string) => !!made[id]
  const sel = picked.filter((id) => !isMade(id))
  const selItems = sel.map((id) => all.find((x) => x.id === id)).filter((x): x is CourseItem => !!x)
  const selectable = all.filter((x) => kinds[x.kind] && !isMade(x.id))
  const allOn = selectable.length > 0 && selectable.every((x) => sel.includes(x.id))
  const toggle = (id: string) => !busy && !isMade(id) && setPicked(sel.includes(id) ? sel.filter((x) => x !== id) : ordered(course, [...sel, id]))
  const toggleWeek = (n: number) => {
    if (busy) return
    const ids = (course.weeks.find((w) => w.n === n)?.items ?? []).filter((x) => kinds[x.kind] && !isMade(x.id)).map((x) => x.id)
    const on = ids.every((id) => sel.includes(id))
    setPicked(on ? sel.filter((id) => !ids.includes(id)) : ordered(course, [...sel, ...ids]))
  }
  // 去掉一类：勾着的那一类跟着去掉；勾回来：只补到已经勾过、做过的那几周
  const setKind = (k: CourseKind, on: boolean) => {
    if (busy) return
    setKinds({ ...kinds, [k]: on })
    if (!on) return setPicked(sel.filter((id) => all.find((x) => x.id === id)?.kind !== k))
    const touched = course.weeks.filter((w) => w.items.some((x) => sel.includes(x.id) || isMade(x.id))).map((w) => w.n)
    setPicked(ordered(course, [...sel, ...all.filter((x) => x.kind === k && !isMade(x.id) && touched.includes(weekOf(course, x.id))).map((x) => x.id)]))
  }
  const go = () => {
    setErr(null)
    api.start(course, sel, kinds).catch((e: Error) => setErr(e.message))
  }
  const est = model ? estimate(selItems, model, view.parallel ?? 2, view.check ?? true) : null
  const pr = job ? progressOf(job) : null
  const left = job ? leftOf(job).length : 0
  const stepOf = (id: string) => {
    const r = job?.running.find((x) => x.id === id)
    const it = all.find((x) => x.id === id)
    return r && it ? stepName(it.kind, r.step, t) : ''
  }

  return (
    <div className="cnc" data-testid="course-panel">
      <div className="cnc-course" data-testid="course-info">
        <b className="truncate">{course.title}</b>
        <span className="truncate">{[course.series, course.host].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="cnc-kinds" role="group" aria-label={t('类型')}>
        {KINDS.map((k) => (
          <label key={k} className={'cnc-kind' + (kinds[k] ? ' on' : '')}>
            <Check on={kinds[k]} disabled={busy} label={kindName(k, t)} onChange={() => setKind(k, !kinds[k])} />
            <span>{kindName(k, t)}</span>
            <span className="n">{all.filter((x) => x.kind === k).length}</span>
          </label>
        ))}
      </div>
      <div className="cnc-list" data-testid="course-list">
        {course.weeks.map((w) => {
          const isOpen = open.includes(w.n)
          const items = w.items.filter((x) => kinds[x.kind])
          const todo = items.filter((x) => !isMade(x.id))
          const on = todo.filter((x) => sel.includes(x.id)).length
          const done = items.length - todo.length
          return (
            <div key={w.n} className="cnc-week" data-week={w.n}>
              <div className="cnc-wh">
                <Check on={todo.length > 0 && on === todo.length} mixed={on > 0 && on < todo.length} disabled={busy || !todo.length} label={`Week ${w.n}`} onChange={() => toggleWeek(w.n)} />
                <button type="button" className="cnc-wt" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? open.filter((x) => x !== w.n) : [...open, w.n])}>
                  <b>{`Week ${w.n}`}</b>
                  <span className="truncate">{w.title}</span>
                  <span className="c">{done ? t('{done} / {n} 已生成', { done, n: items.length }) : t('{n} 项', { n: items.length })}</span>
                  <Codicon name={isOpen ? 'chevron-down' : 'chevron-right'} size={13} />
                </button>
              </div>
              {isOpen &&
                items.map((it) => {
                  const st = rowState(job, made, it.id)
                  return (
                    <div key={it.id} className={'cnc-item' + (st === 'made' || st === 'review' ? ' made' : '') + (st === 'running' ? ' cur' : '')} data-item={it.id}>
                      {st === 'made' || st === 'review' ? (
                        <span className={'cnc-tick' + (st === 'review' ? ' warn' : '')} aria-hidden="true">
                          <Codicon name={st === 'review' ? 'warning' : 'check'} size={13} />
                        </span>
                      ) : (
                        <Check on={sel.includes(it.id)} disabled={busy} label={it.title} onChange={() => toggle(it.id)} />
                      )}
                      <Codicon name={KIND_ICON[it.kind]} size={14} />
                      {made[it.id] && api.openNote ? (
                        <button type="button" className="t lnk truncate" onClick={() => api.openNote!(made[it.id]!.path)}>
                          {it.title}
                        </button>
                      ) : (
                        <span className="t truncate" onClick={() => toggle(it.id)}>
                          {it.title}
                        </span>
                      )}
                      {it.graded && <span className="tag">{t('计分')}</span>}
                      {st === 'review' ? (
                        <span className="st warn">{t('待核对')}</span>
                      ) : st === 'made' ? (
                        <span className="st ok">{t('已生成')}</span>
                      ) : st === 'running' ? (
                        <span className="st run">
                          <Codicon name="loading" size={12} className="spin" />
                          {stepOf(it.id)}
                        </span>
                      ) : st === 'queued' ? (
                        <span className="st">{t('排队中')}</span>
                      ) : st === 'failed' ? (
                        <span className="st bad" title={job?.failed[it.id]}>
                          {t('未生成')}
                        </span>
                      ) : (
                        <span className="d">{it.kind === 'video' ? t('{n} 分钟', { n: it.min }) : ''}</span>
                      )}
                    </div>
                  )
                })}
              {isOpen && w.quizzes > 0 && <div className="cnc-quiz">{t('另有 {n} 个测验', { n: w.quizzes })}</div>}
            </div>
          )
        })}
      </div>
      <div className="cnc-allrow">
        <Check on={allOn} mixed={!allOn && sel.length > 0} disabled={busy} label={t('全选')} onChange={() => setPicked(allOn ? [] : selectable.map((x) => x.id))} />
        <span>{t('全选')}</span>
        <span className="c" data-testid="course-count">
          {t('已选 {n} 项', { n: sel.length })}
        </span>
      </div>

      <div className="cnc-opts">
        <div className="cnc-row" data-testid="course-folder">
          <Codicon name="folder" size={15} />
          <span>{t('保存到')}</span>
          <span className="v truncate">{view.folder}</span>
        </div>
        <button type="button" className="cnc-row" aria-expanded={modelsOpen} disabled={busy} data-testid="course-model" onClick={() => setModelsOpen(!modelsOpen)}>
          <Codicon name="edit" size={15} />
          <span>{t('写笔记的模型')}</span>
          <span className="v truncate">{model ? (model.id === FOLLOW ? t('跟随 AI 对话 · {m}', { m: model.label.split(' · ').slice(1).join(' · ') || model.label }) : model.label) : ''}</span>
          <Codicon name={modelsOpen ? 'chevron-up' : 'chevron-down'} size={13} />
        </button>
        {modelsOpen && (
          <div className="cnc-models" role="radiogroup" aria-label={t('写笔记的模型')}>
            {models.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={view.model === m.id}
                disabled={m.state !== 'ok'}
                className={view.model === m.id ? 'on' : ''}
                onClick={() => {
                  setModelsOpen(false)
                  void api.setModel(m.id).then(refresh, (e: Error) => setErr(e.message))
                }}
              >
                <span className="dot" />
                <span className="truncate">{m.id === FOLLOW ? t('跟随 AI 对话（{m}）', { m: m.label }) : m.label}</span>
                {m.state === 'login' && <span className="need">{t('未登录')}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {active && job && pr ? (
        <div className="cnc-run" data-testid="course-run">
          <div className="cnc-runh">
            <b>{job.status === 'paused' ? t('已暂停 · {done} / {total}', pr) : job.pausing ? t('完成这一项后暂停 · {done} / {total}', pr) : t('正在生成 {done} / {total}', pr)}</b>
            <span className="c">{t('剩 {n} 项', { n: left })}</span>
          </div>
          <div className={'cnc-bar' + (job.status === 'paused' ? ' off' : '')} role="progressbar" aria-valuemin={0} aria-valuemax={pr.total} aria-valuenow={pr.done}>
            <i style={{ width: `${(pr.done / Math.max(1, pr.total)) * 100}%` }} />
          </div>
          {job.running[0] && <div className="cnc-now truncate">{`${job.items[job.running[0].id]?.title ?? ''} · ${stepOf(job.running[0].id)}`}</div>}
          <div className="cnc-btns">
            {job.status === 'paused' || job.pausing ? (
              <button type="button" className="cnc-btn" onClick={() => void api.resume()}>
                <Codicon name="debug-continue" size={14} />
                {t('继续')}
              </button>
            ) : (
              <button type="button" className="cnc-btn" onClick={() => void api.pause()}>
                <Codicon name="debug-pause" size={14} />
                {t('暂停')}
              </button>
            )}
            <button type="button" className="cnc-btn" onClick={() => void api.stop()}>
              <Codicon name="debug-stop" size={14} />
              {t('停止')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {sel.length > 0 && est && (
            <div className="cnc-est" data-testid="course-est">
              <span>{est.videoMin ? t('视频 {d}', { d: fmtMin(est.videoMin, t) }) : t('{n} 项', { n: est.items })}</span>
              <span>{t('约 {d}', { d: fmtMin(est.minutes, t) })}</span>
              <span>{fmtTokens(est.tokens, t)}</span>
            </div>
          )}
          {other && <div className="cnc-note">{t('正在生成「{title}」', { title: other.title })}</div>}
          {err && <div className="cnc-note bad">{err}</div>}
          {sel.length > 0 ? (
            <button type="button" className="ps-big cnc-go" disabled={!!other} onClick={go}>
              {job?.status === 'stopped' && leftOf(job).length ? t('继续生成 {n} 项', { n: sel.length }) : t('生成 {n} 项', { n: sel.length })}
            </button>
          ) : (
            <div className="cnc-empty" data-testid="course-empty">
              {emptyNote(selectable.length, t)}
            </div>
          )}
        </>
      )}
    </div>
  )
}

const weekOf = (c: CourseOutline, id: string) => c.weeks.find((w) => w.items.some((x) => x.id === id))?.n ?? 0
