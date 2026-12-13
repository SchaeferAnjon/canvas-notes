/**
 * 软件交给课程笔记的环境（@cn/plugin-api/app 的 AppContext）：activate 时交进来，小窗、设置整页、底栏那一件都从这里取。
 * 课程笔记只经它和 @cn/plugin-api 用软件的本事，不引软件里面的代码。
 */
import type { AppContext, Translate } from '@cn/plugin-api/app'

let c: AppContext | null = null

export function bind(x: AppContext) {
  c = x
}

export function ctx(): AppContext {
  if (!c) throw new Error('课程笔记还没启动')
  return c
}

/** 组件里翻界面文字（换语言跟着重画） */
export const useT = (): Translate => ctx().locale.useT()
