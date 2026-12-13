/**
 * 两处出现位置（task-ubzwo B 线）：
 * - 窗口最右一列的一格（微信读书「书架」那一格）：清单 canvas_notes.contributes.rail 写一格 { id, title, icon, url }，
 *   点了在右栏打开 url，已经开着这个网站就切过去；插件关着时不出现。网址要在运行时换的（测试用的假网站）用 ctx.rail.setUrl。
 * - 给 AI 加工具：受信任的插件在主进程登记一个工具，AI 对话里和软件自己的工具（看笔记、改白板……）排在一起，
 *   AI 自己决定什么时候调；步骤行写 label 给的那句。只给读的、不动库的工具（要动库的走 notes.* 那几个，每次写一次提交）。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './main'

/** 最右一列的一格 */
export interface RailItem {
  id: string
  /** 鼠标停上去写的名字（中文原句，界面按语言翻） */
  title: string
  /** 单色图标（Codicon 名） */
  icon: string
  url: string
}

/** 读清单里的 contributes.rail（没写是空的；写错的那一格跳过） */
export function railOf(manifest: unknown): RailItem[] {
  const ct = (manifest as { canvas_notes?: { contributes?: { rail?: unknown } } } | null)?.canvas_notes?.contributes?.rail
  if (!Array.isArray(ct)) return []
  return ct.filter(
    (x): x is RailItem =>
      !!x && typeof x === 'object' && ['id', 'title', 'icon', 'url'].every((k) => typeof (x as Record<string, unknown>)[k] === 'string') && /^https:\/\//.test((x as RailItem).url),
  )
}

export interface RailApi {
  /** 换这一格要开的网址（只换网站；格子本身照清单） */
  setUrl(id: string, url: string): void
}

/** 给 AI 的一个工具（MCP 的写法：名字、说明、参数的 JSON Schema） */
export interface AiTool {
  /** 全软件唯一，小写字母、数字、下划线，用插件编号开头（weread_books） */
  name: string
  /** 给 AI 看的：这个工具做什么、什么时候用 */
  description: string
  inputSchema: Record<string, unknown>
  /** 浮窗步骤行里的一句（「看微信读书同步了哪些书」） */
  label(args: Record<string, unknown>): string
  /** 回给 AI 的话 */
  run(args: Record<string, unknown>): Promise<string>
}

export interface AiToolsApi {
  /** 登记一个工具；返回撤掉的函数（插件停用时软件也会撤掉） */
  add(tool: AiTool): () => void
}

declare module './main' {
  interface MainContext<S> {
    rail: RailApi
    aiTools: AiToolsApi
  }
}
