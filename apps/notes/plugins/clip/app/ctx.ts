/**
 * 软件交给剪藏的环境（@cn/plugin-api/app 的 AppContext）：activate 时交进来，小窗、设置整页、快捷键都从这里取。
 * 剪藏只经它和 @cn/plugin-api 用软件的本事，不引软件里面的代码。
 */
import type { AppContext, Translate } from '@cn/plugin-api/app'
import { type ClipSettings, ID, normalizeClip } from '../shared'

let c: AppContext | null = null

export function bind(x: AppContext) {
  c = x
}

export function ctx(): AppContext {
  if (!c) throw new Error('剪藏还没启动')
  return c
}

/** 翻界面文字（说的那一刻的语言） */
export const t: Translate = (zh, params) => ctx().locale.t(zh, params)
/** 组件里翻界面文字（换语言跟着重画） */
export const useT = (): Translate => ctx().locale.useT()

/** 剪藏现在的设置 */
export const clipNow = (): ClipSettings => normalizeClip(ctx().info()?.settings)
/** 剪藏设置（开关、设置变了重画） */
export function useClipSettings(): ClipSettings {
  ctx().useInfo()
  return clipNow()
}
export const setClip = (patch: Partial<ClipSettings>) => ctx().setSettings(patch).catch((e) => ctx().notice(ctx().errText(e)))

export { ID }
