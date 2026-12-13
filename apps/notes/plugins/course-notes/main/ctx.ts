/**
 * 软件交给课程笔记主进程那一半的环境（@cn/plugin-api/main 的 MainContext）：activate 时交进来，生成、读课程目录都从这里取。
 * 课程笔记只经它和 @cn/plugin-api 用软件的本事（库、视频资料、AI、网页里取网址），不引软件里面的代码。
 */
import type { MainContext } from '@cn/plugin-api/main'
import type { CourseSettings } from './settings'

let c: MainContext<CourseSettings> | null = null

export function bind(x: MainContext<CourseSettings>) {
  c = x
}

export function ctx(): MainContext<CourseSettings> {
  if (!c) throw new Error('课程笔记还没启动')
  return c
}
