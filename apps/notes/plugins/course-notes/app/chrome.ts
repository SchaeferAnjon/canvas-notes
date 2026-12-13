/**
 * 课程笔记接进「画布笔记」Chrome 扩展程序（task-katl3）：扩展程序的小窗用同一个组件 CourseNotesPanel，要的东西经本机端口问到软件，
 * 软件按名字（course，类型在 ../service.ts）找到这一份（ctx.services.provide 交上去）→ 主进程那一半。
 * 课程目录：Chrome 那一页先问 urls 要取哪几个网址，在 Chrome 那一页里取（带着用户在 Chrome 里的登录），取好交给 outline 认；
 * 别的（已生成、生成、暂停、停止、写笔记的模型）和网页栏的小窗同一套（commonApi）。生成在画布笔记里做，进度在底栏。
 * 插件关着时交 null（Chrome 小窗里不画课程那一块）。
 */
import type { ChromeCourseApi } from '../service'
import { call, commonApi } from './api'
import { ctx } from './ctx'

const chromeApi: ChromeCourseApi = {
  ...commonApi,
  urls: (url) => call('chromeUrls', url),
  outline: (page) => call('chromeOutline', page),
}

/** activate 时挂上：开关变了跟着交 / 撤 */
export function wireChrome() {
  const c = ctx()
  let off: (() => void) | null = null
  const sync = () => {
    const on = !!c.info()?.enabled
    if (on && !off) off = c.services.provide('course', chromeApi)
    else if (!on && off) (off(), (off = null))
  }
  c.plugins.onChanged(sync)
  sync()
}
