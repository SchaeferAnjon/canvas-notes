/**
 * 课程笔记在画布笔记里怎么接小窗（CourseNotesApi 的内置那一份）：问主进程的课程笔记插件（main/plugins/course-notes/）。
 * 后台活（这一轮生成到哪）在这里记一份，底栏「后台在做的事」、小窗右上角的状态读它；主进程一变就推过来。
 */
import { useSyncExternalStore } from 'react'
import type { CourseJob, CourseNotesApi } from '../../../shared/course-notes'
import { webHost } from '../host'

export const ID = 'course-notes'

export const call = <T,>(method: string, ...args: unknown[]) => window.cnPlugins.call<T>(ID, method, ...args)

let job: CourseJob | null = null
let started = false
const subs = new Set<() => void>()

function listen() {
  if (started) return
  started = true
  const refresh = () =>
    void call<CourseJob | null>('job').then(
      (j) => {
        job = j
        subs.forEach((f) => f())
      },
      () => undefined,
    )
  window.cnPlugins.on(ID, 'changed', refresh)
  refresh()
}

/** 这一轮生成（没有是 null）；主进程变了跟着变 */
export function useCourseJobState(): CourseJob | null {
  listen()
  return useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => job,
  )
}

export const pauseJob = () => call('pause')
export const resumeJob = () => call('resume')
export const stopJob = () => call('stop')

/** 网页栏的小窗、Chrome 扩展程序的小窗都一样的那几样：认出课以后都问主进程的课程笔记插件 */
export const commonApi: Pick<CourseNotesApi, 'view' | 'models' | 'setModel' | 'start' | 'pause' | 'resume' | 'stop'> = {
  view: (c) => call('view', { key: c.key }),
  models: () => call('models'),
  setModel: (id) => call('setModel', id),
  start: (c, items, kinds) => call('start', { key: c.key }, items, kinds),
  pause: () => call('pause'),
  resume: () => call('resume'),
  stop: () => call('stop'),
}

/** 网页栏这一页的小窗用的接口：读的是这一页（wcId）；同一页同一个网址给同一份（小窗重画时不重新认课） */
const apis = new Map<string, CourseNotesApi>()
export function builtinApi(wcId: number, url: string): CourseNotesApi {
  const k = `${wcId}|${url}`
  let a = apis.get(k)
  if (a) return a
  a = {
    ...commonApi,
    outline: () => call('outline', wcId),
    onChange: (cb) => window.cnPlugins.on(ID, 'changed', cb),
    openNote: (path) => webHost()?.openNote(path),
  }
  apis.clear()
  apis.set(k, a)
  return a
}
