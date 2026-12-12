/**
 * 底栏「后台在做的事」里课程笔记那一件（设计页「生成的时候：小窗和底栏」）：写「课程笔记 3 / 16」带细进度，
 * 点开是每一项一行（做好的打勾、能点开那一篇；待核对的黄色；在做的写到哪一步；排着的写排队中）和暂停、停止。
 * 用的是底栏现成的那套（shell/StatusBar.tsx 的 Job，建索引也是这样接的），不另画。停了、做完了就不在底栏。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { leftOf, progressOf, stepName } from '../../../shared/course-notes'
import { useT } from '../../i18n'
import type { Job } from '../../shell/StatusBar'
import { pauseJob, resumeJob, stopJob, useCourseJobState } from './api'

const KIND_ICON: Record<string, CodiconName> = { video: 'play-circle', reading: 'book', lab: 'notebook' }

export function useCourseJob(openNote: (path: string) => void): Job | null {
  const t = useT()
  const j = useCourseJobState()
  if (!j || (j.status !== 'running' && j.status !== 'paused')) return null
  const pr = progressOf(j)
  const paused = j.status === 'paused'
  return {
    id: 'course-notes',
    icon: 'note',
    text: paused ? t('课程笔记 {done} / {total} · 已暂停', pr) : t('课程笔记 {done} / {total}', pr),
    progress: pr,
    paused,
    detail: <Detail openNote={openNote} />,
  }
}

function Detail({ openNote }: { openNote(path: string): void }) {
  const t = useT()
  const j = useCourseJobState()
  if (!j) return null
  const pr = progressOf(j)
  const paused = j.status === 'paused'
  const left = leftOf(j)
  return (
    <div className="cnc-jobd" data-testid="course-job-detail">
      <div className="mh">{t('课程笔记 · {done} / {total}', pr)}</div>
      <div className="cnc-jobl">
        {j.queue.map((id) => {
          const it = j.items[id]!
          const path = j.paths?.[id]
          const review = !!j.review?.[id]
          const run = j.running.find((r) => r.id === id)
          const st = path ? (review ? 'review' : 'done') : j.failed[id] ? 'failed' : run ? 'running' : left.includes(id) ? 'queued' : 'none'
          return (
            <button key={id} type="button" className={'cnc-jobr ' + st} disabled={!path} title={j.failed[id]} onClick={() => path && openNote(path)}>
              {st === 'done' ? <Codicon name="check" size={13} /> : st === 'review' ? <Codicon name="warning" size={13} /> : st === 'running' ? <Codicon name="loading" size={13} className="spin" /> : <Codicon name={KIND_ICON[it.kind]!} size={13} />}
              <span className="truncate">{it.title}</span>
              <span className="st">{st === 'review' ? t('待核对') : st === 'running' ? stepName(it.kind, run!.step, t) : st === 'queued' ? t('排队中') : st === 'failed' ? t('未生成') : ''}</span>
            </button>
          )
        })}
      </div>
      <div className="cnc-jobf">
        {paused || j.pausing ? (
          <button type="button" className="cnc-btn" onClick={() => void resumeJob()}>
            <Codicon name="debug-continue" size={14} />
            {t('继续')}
          </button>
        ) : (
          <button type="button" className="cnc-btn" onClick={() => void pauseJob()}>
            <Codicon name="debug-pause" size={14} />
            {t('暂停')}
          </button>
        )}
        <button type="button" className="cnc-btn" onClick={() => void stopJob()}>
          <Codicon name="debug-stop" size={14} />
          {t('停止')}
        </button>
        {j.pausing && <span className="c">{t('完成这一项后暂停')}</span>}
      </div>
    </div>
  )
}
