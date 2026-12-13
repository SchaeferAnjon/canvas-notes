/**
 * 软件窗口里插件登记的服务（@cn/plugin-api 的 services.ts，task-ubzwo B 线「提供一项服务」）：插件在 activate 时 ctx.services.provide，
 * 软件里要用的地方（PDF、HTML、笔记右键、选中工具条、底栏、视频条、对照读）从这里拿，不引插件的代码。
 */
import { type AppServices, ServiceRegistry } from '@cn/plugin-api'
import type { WebPage } from '@cn/plugin-api/app'
import { DEFAULT_SCOPE, normalizeTranslate, type TranslateAppService, type TranslateSettings, type TrEngineId, type TrScope } from '@cn/plugin-api/translate'
import { useSyncExternalStore } from 'react'

export const appServices = new ServiceRegistry<AppServices>()

/** 翻译服务（翻译插件登记）；还没登记是 null */
export const translateApp = () => appServices.get('translate')

/** 组件里用：服务登记、撤掉了跟着重画 */
export function useTranslateApp() {
  return useSyncExternalStore((f) => appServices.onChanged(f), translateApp)
}

// ---------------------------------------------------------------- 软件里要翻译的地方用的几样（都经翻译服务；翻译插件还没登记时照默认设置、不做事）

/** 现在的翻译设置 */
export const trSettings = (): TranslateSettings => translateApp()?.settings() ?? normalizeTranslate(undefined)
/** 设置 › 翻译 › 范围：这一处出不出「翻译」 */
export const trScopeOn = (where: keyof TrScope): boolean => translateApp()?.scopeOn(where) ?? DEFAULT_SCOPE[where]
/** 开 / 关右栏这一页的翻译 */
export const toggleTranslate = (page: WebPage | null) => translateApp()?.toggle(page)
/** 打开「翻译」的设置整页（给了 row 展开那一家、page 是 engine 到「翻译服务」） */
export const openTranslateSettings = (row?: TrEngineId, how = false, page?: 'general' | 'engine') => translateApp()?.openSettings({ ...(row ? { row } : {}), how, ...(page ? { page } : {}) })
/** 翻一串块，翻好一块回一块 */
export const translateBlocks: TranslateAppService['translateBlocks'] = (blocks, opts, onResult) => translateApp()?.translateBlocks(blocks, opts, onResult) ?? { done: Promise.resolve(), cancel() {} }
/** 整页剪藏完那句提示的尾巴（「 · 带了译文」） */
export const trClipSuffix = (page: WebPage | null) => translateApp()?.clipSuffix(page) ?? ''
/** 引擎情况（底栏「译 · Claude Code」）：hook，打开时问一次，deps 变了再问 */
export function useTranslateEngines(refresh: boolean, deps: unknown[] = []): ReturnType<TranslateAppService['useEngines']> {
  const tr = useTranslateApp()
  if (!tr) throw new Error('翻译插件还没登记翻译服务')
  return tr.useEngines(refresh, deps)
}

/** 视频页上翻译按钮和 ⌥A 是开关字幕（video/keys.ts 交进来）：翻译服务晚登记也接得上 */
let videoToggle: ((wcId: number) => boolean) | null = null
export function setVideoPageToggle(f: (wcId: number) => boolean) {
  videoToggle = f
  translateApp()?.setVideoPageToggle(f)
}
appServices.onChanged(() => videoToggle && translateApp()?.setVideoPageToggle(videoToggle))
