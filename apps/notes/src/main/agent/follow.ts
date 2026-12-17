/**
 * 画布笔记的 AI 跟着这台电脑走（task-yt3kj，方案 1，用户 12-14「按照推荐来吧」）：右栏起的 Claude Code 就是终端里那个，照用用户自己的
 * 规矩、设置、MCP、技能、子 Agent（@cn/ai-engines EngineRun.userConfig）。
 *
 * 测试一律和真配置隔离：测试实例（CN_E2E=1）只有家目录换成了假的（HOME 不是这个账户真的家目录）才跟着走，读的是假家目录里造的配置；
 * 用真家目录的测试（真 Claude Code 冒烟要登录）照旧隔离（--setting-sources=、--strict-mcp-config、关自动记忆）
 */
import { userInfo } from 'node:os'
import { E2E } from '../test-mode'

export const followUser = (): boolean => {
  if (!E2E) return true
  const home = process.env.HOME ?? ''
  if (!home || home === userInfo().homedir) return false
  // Claude Code 的配置目录换到了假家目录外面（CLAUDE_CONFIG_DIR，比如从别的 Claude Code 会话里起的测试）：那是真的，照旧隔离
  const conf = process.env.CLAUDE_CONFIG_DIR
  return !conf || conf === home || conf.startsWith(home + '/')
}
