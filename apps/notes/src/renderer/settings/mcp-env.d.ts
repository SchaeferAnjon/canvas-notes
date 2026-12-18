import type { CnMcpApi } from '@cn/agent-access/types'

declare global {
  interface Window {
    /** 设置 › 对外接口（main/mcp-ext.ts） */
    cnMcp: CnMcpApi
  }
}
