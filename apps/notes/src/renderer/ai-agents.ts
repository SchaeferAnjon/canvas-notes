/**
 * 每段对话派过的子 Agent（task-wejy8）界面这一半：主进程记着（@cn/ai-engines 的 agentBook），清单变了发 ai:agents 过来；
 * AI 对话（地方的 key）、读 PDF（reading:<路径>）都从这里拿，输入框上面那一条（@cn/ai-chat 的 SubAgentBar）照它画。
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { SubAgent } from '@cn/ai-engines/shared'
import { ipcOn } from './crash/ipc'

const lists = new Map<string, SubAgent[]>()
const subs = new Set<() => void>()
let version = 0
const NONE: SubAgent[] = []

let listening = false
function listen() {
  if (listening) return
  listening = true
  ipcOn(window.cn.onAiAgents, 'cn.onAiAgents')((key, list) => {
    lists.set(key, list)
    version++
    for (const s of subs) s()
  })
}

const asked = new Set<string>()

/** 这段对话的子 Agent（第一次用到时问主进程要，之后跟着变） */
export function useAgents(key: string): SubAgent[] {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => version,
  )
  useEffect(() => {
    listen()
    if (asked.has(key)) return
    asked.add(key)
    void window.cn.aiAgents(key).then((list) => {
      if (lists.has(key)) return
      lists.set(key, list)
      version++
      for (const s of subs) s()
    })
  }, [key])
  return lists.get(key) ?? NONE
}
