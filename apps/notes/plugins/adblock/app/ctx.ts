/**
 * 软件交给拦广告的环境（@cn/plugin-api/app 的 AppContext）：activate 时交进来，store、小窗、设置整页都从这里取。
 * 拦广告只经它和 @cn/plugin-api 用软件的本事，不引软件里面的代码。
 */
import type { AppContext, Translate } from '@cn/plugin-api/app'

let c: AppContext | null = null

export function bind(x: AppContext) {
  c = x
}

export function ctx(): AppContext {
  if (!c) throw new Error('拦广告还没启动')
  return c
}

/** 翻界面文字（说的那一刻的语言） */
export const t: Translate = (zh, params) => ctx().locale.t(zh, params)
/** 组件里翻界面文字（换语言跟着重画） */
export const useT = (): Translate => ctx().locale.useT()
