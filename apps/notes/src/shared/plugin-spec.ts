/**
 * 照插件规范（@cn/plugin-api）装的插件，主进程和界面之间说的话：插件表的一行、装插件时那一张、用的那一刻问一句、底栏上插件的东西。
 * 主进程在 main/plugins/spec/，界面在 renderer/plugins/spec/，预加载暴露成 window.cnPluginSpec。
 */
import type { PluginSpec } from '@cn/plugin-api/manifest'

/** 插件表的一行：自带的、本机文件夹装的、从 Chrome 来的，都在这一张 */
export interface PluginRow {
  /** 自带的是插件编号（adblock）；别的是 Chrome 插件的编号（插件页面的网址 chrome-extension://<runtimeId>/ 用它） */
  id: string
  source: 'builtin' | 'folder' | 'chrome'
  name: string
  version: string
  description: string
  /** 装着（自带的在插件页里移除了是 false：开关、设置都留着，在「发现」里装回来） */
  installed: boolean
  enabled: boolean
  /** 彩色图标（别人的插件：清单 icons 里的那张，data: 网址）；自带的用界面里的 logo */
  icon?: string
  spec: PluginSpec
  /** 清单给的默认位置（分工 A）。用户改过的位置另存（顶栏线），不在这里 */
  placement: { webBar: boolean; toolbar: boolean }
  /** 自动停用的原因：连着出错 3 次（error）、上次卡住了画布笔记（hang） */
  disabled?: { reason: 'error' | 'hang'; text: string; at: number }
  /** 加载失败的原话 */
  error?: string
}

/** 装插件时那一张要画的（照 Chrome「添加扩展程序」） */
export interface InstallPreview {
  /** 这次装的凭据（点「添加插件」时交回） */
  token: string
  name: string
  version: string
  /** 「本机文件夹 · 开发者模式」「画布笔记自带」 */
  from: string
  /** 自带插件（「发现」里点「安装」）：它的编号，界面画它自己的彩色图标；装好说「已安装」 */
  builtin?: string
  icon?: string
  /** 能动网页那一组；null 是不动网页。all：写所有网站的那一行（标红） */
  web: { text: string; all: boolean }[] | null
  /** 能动画布笔记那一组；null 是不动画布笔记。atUse：带「使用时询问」 */
  canvas: { text: string; atUse: boolean }[] | null
  /** 在软件里运行（受信任的插件）：两组换成一块橙色说明，勾上「我信任这个插件的作者」才能添加 */
  trusted: boolean
  /** 插件自己写的、为什么要在软件里运行（canvas_notes.run_reason） */
  runReason?: string
  /** 清单里这一版还不认的东西（不挡着装） */
  warnings: string[]
}

/** 装不上：清单哪里不对 */
export interface InstallRefused {
  errors: string[]
}

/** 用的那一刻问一句（改写、删除、提交） */
export interface PluginAsk {
  reqId: number
  text: string
}

/** 底栏上插件的一项、一件后台的事；中间开一篇、右栏开网址、说一句 */
export type PluginUiMessage =
  | { kind: 'status'; plugin: string; name: string; id: string; text: string | null; tooltip?: string }
  | { kind: 'task'; plugin: string; name: string; id: string; title: string; done: number; total: number | null; text?: string; finished?: boolean }
  | { kind: 'notice'; text: string }
  | { kind: 'open-note'; path: string }
  | { kind: 'open-url'; url: string; newTab: boolean }

/** 预加载暴露的 window.cnPluginSpec */
export interface CnPluginSpecApi {
  rows(): Promise<PluginRow[]>
  onRows(cb: (rows: PluginRow[]) => void): () => void
  /** 开发者模式「加载已解压的插件」：选文件夹（测试模式不弹系统对话框，用 CN_PLUGIN_PICK），读清单；取消是 null */
  pickFolder(): Promise<InstallPreview | InstallRefused | null>
  /** 点「添加插件」 */
  install(token: string, trusted: boolean): Promise<PluginRow>
  /** 「发现」里点自带插件的「安装」：给装插件那一张（同「加载已解压的插件」那一张，点「添加插件」交回 install） */
  previewBuiltin(id: string): Promise<InstallPreview>
  setEnabled(id: string, on: boolean): Promise<PluginRow[]>
  reload(id: string): Promise<PluginRow[]>
  /** 移除：本机文件夹、Chrome 来的卸下；自带的只取消登记（开关、设置、库里的东西都留着） */
  remove(id: string): Promise<PluginRow[]>
  /** 撤销移除自带插件：装回来，开关回到移除前 */
  restore(id: string): Promise<PluginRow[]>
  /** 插件的命令（⌘K、快捷键、顶栏图标的 command）被点了 */
  runCommand(id: string, command: string): void
  /** 底栏上插件的一件事点了「停止」 */
  stopTask(id: string, task: string): void
  /** 插件放在右键菜单、选中工具条上的一项被点了（发给它的 menus.onClicked） */
  menuClick(id: string, info: import('@cn/plugin-api').MenuClick): void
  /** 嵌进窗口的插件页面挂好了（不算网页标签） */
  pageShown(wcId: number): void
  /** 卡住的插件页面：结束它所在的进程（同一个插件的页面共用一个进程，不结束的话重新载入、再开小窗都还是卡着，还一直占着 CPU） */
  killPage(wcId: number): void
  /** 插件页面没有响应、崩了（连着 3 次自动停用） */
  fault(id: string, kind: 'unresponsive' | 'crashed', text: string): void
  onAsk(cb: (a: PluginAsk) => void): () => void
  answer(reqId: number, allow: boolean): void
  onUi(cb: (m: PluginUiMessage) => void): () => void
  /** 左栏底下说一句（自动停用了某个插件） */
  onNotice(cb: (text: string) => void): () => void
  /** 自带插件（受信任）在窗口里那一半调公开接口：不查能力 */
  trustedCall(id: string, method: string, args: unknown[]): Promise<unknown>
  /** 发给自带插件的事件（窗口里那一半挂的） */
  onTrustedEvent(cb: (id: string | null, event: string, payload: unknown) => void): () => void
}
