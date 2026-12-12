/**
 * 课程笔记接进「画布笔记」Chrome 扩展程序（task-katl3）：扩展程序的小窗用同一个组件 CourseNotesPanel，要的东西经本机端口问到这里
 * （main/chrome-ext.ts → renderer/chrome-ext.ts → 这一份 → 主进程的课程笔记插件）。
 * 课程目录：Chrome 那一页先问 urls 要取哪几个网址，在 Chrome 那一页里取（带着用户在 Chrome 里的登录），取好交给 outline 认；
 * 别的（已生成、生成、暂停、停止、写笔记的模型）和网页栏的小窗同一套（commonApi）。生成在画布笔记里做，进度在底栏。
 * 插件关着时不接（Chrome 小窗里不画课程那一块）。
 */
import { setChromeCourse, type ChromeCourseApi } from '../../chrome-ext'
import { onPlugins, pluginInfo } from '../host'
import { call, commonApi, ID } from './api'

const chromeApi: ChromeCourseApi = {
  ...commonApi,
  urls: (url) => call('chromeUrls', url),
  outline: (page) => call('chromeOutline', page),
}

// 只在软件的窗口里接（单元测试的 jsdom 里没有 preload 交的 cnPlugins）
if (typeof window !== 'undefined' && window.cnPlugins) {
  const sync = () => setChromeCourse(pluginInfo(ID)?.enabled ? chromeApi : null)
  onPlugins(sync)
  // 插件表在这之前已经读好了的话 onPlugins 不会再叫：模块都跑完以后对一次
  queueMicrotask(sync)
}
