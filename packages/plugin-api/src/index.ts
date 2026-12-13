/**
 * @cn/plugin-api：画布笔记插件的公开接口，插件只能引这个包（apps/notes/test/plugin-imports.test.ts 查）。
 * - 别人写的插件（单独运行）：在插件自己的网页和后台里用 chrome.canvasNotes（类型见 CanvasNotesApi），不用引任何东西；
 *   引这个包只为写代码时有类型提示，和用 readManifest 自己先查一遍清单。
 * - 受信任的插件（在软件里运行，画布笔记自带的都是）：主进程那半引 '@cn/plugin-api/main'，窗口那半引 '@cn/plugin-api/app'，
 *   设置页、小窗的界面部件引 '@cn/plugin-api/ui'。
 * 怎么写见 docs/plugins.md。
 */
export * from './api'
export * from './manifest'
export { METHODS, type MethodRule } from './methods'
export { makeApi } from './make'
export * from './places'
export * from './video'
export * from './pairing'
export * from './ai-more'
export * from './host-more'

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace chrome {
    /** 画布笔记的接口：只在画布笔记里有，用 if (chrome.canvasNotes) 判断 */
    const canvasNotes: import('./api').CanvasNotesApi | undefined
  }
}
export * from './services'
export * from './translate'
export * from './editor'
export * from './vault'
export * from './intercept'
export * from './cli'
export * from './secrets'
export * from './rail'
export * from './browser'
export * from './app-places'
export * from './page'
