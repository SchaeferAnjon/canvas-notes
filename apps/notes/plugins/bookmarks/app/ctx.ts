/**
 * 软件交给书签管家窗口那一半的环境（@cn/plugin-api/app 的 AppContext）：activate 时交进来，小窗、设置整页、store 都从这里取。
 * 只经它和 @cn/plugin-api 用软件的本事，不引软件里面的代码。
 */
import type { AppContext, Translate } from '@cn/plugin-api/app'

let c: AppContext | null = null

export function bind(x: AppContext) {
  c = x
}

export function ctx(): AppContext {
  if (!c) throw new Error('书签管家还没启动')
  return c
}

/** 翻界面文字（说的那一刻的语言） */
export const t: Translate = (zh, params) => ctx().locale.t(zh, params)
/** 组件里翻界面文字（换语言跟着重画） */
export const useT = (): Translate => ctx().locale.useT()
