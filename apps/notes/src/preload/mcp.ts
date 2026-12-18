import { mcpApi as shared } from '@cn/agent-access/preload'
import { ipcRenderer } from 'electron'

/** 设置 › 对外接口（task-av5t8）：画布今日同一份（@cn/agent-access/preload），主进程那半是 main/mcp-ext.ts */
export const mcpApi = shared(ipcRenderer)
