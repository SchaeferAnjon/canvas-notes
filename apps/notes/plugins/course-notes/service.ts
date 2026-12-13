/**
 * 课程笔记交给软件的服务（'@cn/plugin-api' 的 AppServices，task-ubzwo「提供一项服务」）：名字 course，
 * 「画布笔记」Chrome 扩展程序小窗里的课程笔记经本机端口问到软件（renderer/chrome-ext.ts），软件按名字拿这一份，再问主进程那一半。
 * 方法和小窗的 CourseNotesApi 一样，只是认课程分两步：urls 说要在 Chrome 那一页里取哪几个网址（课程目录的接口），
 * 扩展程序带着 Chrome 里的登录取好，outline 收网址、标题和取到的内容来认。插件关着时撤掉（Chrome 小窗里不画课程那一块）。
 */
import type { CourseNotesApi, CourseOutline } from './shared'

export type ChromeCourseApi = Omit<CourseNotesApi, 'outline' | 'onChange' | 'openNote'> & {
  urls(url: string): Promise<string[]>
  outline(page: { url: string; title: string; fetched: Record<string, string> }): Promise<CourseOutline | null>
}

declare module '@cn/plugin-api' {
  interface AppServices {
    course: ChromeCourseApi
  }
}
