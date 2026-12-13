/**
 * 插件给 AI 加的工具（@cn/plugin-api 的 rail.ts 里 AiToolsApi，task-ubzwo B 线）：受信任插件 activate 时登记，
 * AI 对话的工具表（agent/index.ts 的 mcpSpecs）把它们排在软件自己的工具后面，调到了交给插件。插件停用时不给 AI。
 */
import type { AiTool } from '@cn/plugin-api'

const tools = new Map<string, { plugin: string; tool: AiTool }>()
let on: (plugin: string) => boolean = () => true

/** 插件开没开（插件表交进来） */
export const setToolGate = (f: (plugin: string) => boolean) => void (on = f)

const NAME = /^[a-z][a-z0-9_]{2,63}$/

export function addAiTool(plugin: string, tool: AiTool): () => void {
  if (!NAME.test(tool.name)) throw new Error(`AI 工具的名字只能用小写字母、数字和下划线：${tool.name}`)
  if (!tool.name.startsWith(plugin.replace(/-/g, '_') + '_')) throw new Error(`AI 工具的名字要用插件编号开头：${plugin}_…`)
  if (tools.has(tool.name)) throw new Error(`AI 工具 ${tool.name} 已经有了`)
  tools.set(tool.name, { plugin, tool })
  return () => void (tools.get(tool.name)?.tool === tool && tools.delete(tool.name))
}

/** 现在给 AI 的插件工具（开着的插件的） */
export const pluginTools = (): AiTool[] => [...tools.values()].filter((x) => on(x.plugin)).map((x) => x.tool)

export const pluginTool = (name: string): AiTool | null => {
  const x = tools.get(name)
  return x && on(x.plugin) ? x.tool : null
}
