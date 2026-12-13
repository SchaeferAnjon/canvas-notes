/**
 * 照插件规范写的自带插件在右栏网页里的那一半（'@cn/plugin-api/page' 的 definePage）接到网页预加载上（task-ubzwo）：
 * 插件交来 definePage({ id, activate })，这里给它 PageContext（和网页脚本隔开）：开关和设置、调自己主进程那一半、收事件和命令、报状态、
 * 在网页自己的环境里跑脚本、接软件命令表的键、网页里的服务（page-services.ts，软件自己的网页脚本经它用，比如剪藏问翻译要不要带译文），
 * 和软件在网页里的几样本事：框一块、整页剪藏取正文的选项、剪下选着的那段、选中工具条先别弹。都是 state.ts 那一套。
 * 网页预加载是沙箱，只能打成一个文件：这里只引 @cn/plugin-api 的子入口（page 的类型、services），不引整个包（test/plugin-b.test.ts 查）。
 * 加一个插件的网页那一半：webview.ts 里 pagePlugin(它)。
 */
import type { PageContext, PageEntry } from '@cn/plugin-api/page'
import { webFrame } from 'electron'
import { isPageKey } from '../page-keys'
import { setClipOpt } from '../page-extract'
import { armBox } from '../webview-reader'
import { pageServices } from './page-services'
import { callPlugin, onHostCommand, onPageEvent, onPluginState, pluginEnabled, pluginState, tellHost } from './state'

/** 剪下选着的那段：webview.ts 登记（它管着小条和选区） */
let selClip: () => boolean = () => false
export const setSelClip = (f: () => boolean) => void (selClip = f)

/** 插件说选中工具条这时候先别弹（剪藏的高亮模式） */
const mutes: (() => boolean)[] = []
export const selMutedByPlugin = () => mutes.some((f) => f())

export function pagePlugin(entry: PageEntry) {
  const id = entry.id
  const ctx: PageContext = {
    id,
    enabled: () => pluginEnabled(id),
    settings: <T,>() => pluginState(id)?.settings as T | undefined,
    onChanged: (cb) => onPluginState(cb),
    call: (method, ...args) => callPlugin(id, method, ...args),
    onEvent: (event, cb) => onPageEvent(id, event, cb),
    onCommand: (cb) => onHostCommand(id, cb),
    report: (state) => tellHost(id, state),
    mainWorld: <T,>(code: string) => webFrame.executeJavaScript(code) as Promise<T>,
    isKey: (e, command) => isPageKey(e, command as Parameters<typeof isPageKey>[1]),
    services: pageServices,
    box: (cb) => armBox(cb),
    extract: (opts) => setClipOpt(opts),
    selection: { clip: () => selClip(), mute: (when) => void mutes.push(when) },
  }
  entry.activate(ctx)
}
