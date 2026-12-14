// @vitest-environment jsdom
// 滚网页、滚 AI 对话时屏闪（task-b1xpz）：用户那台 main.log 里 React #185（Maximum update depth exceeded）每秒一次，调用栈都是
// 主进程发来一段字 → ai-chats 的 patch → emit → useSyncExternalStore 同步重画。界面进程忙的时候（一帧几百毫秒），攒着的几十段字一起到，
// 每段一次同步重画、一次提交；提交后 effect 里又排了一个非同步的更新（字变了跟着改一样东西），React 自己的任务排在这串 IPC 后面轮不到，就把这一串
// 同步提交当成套娃更新数着，数到 50 抛 #185。这里照这个样子真跑：真 React、真 ai-chats、假的主进程（onAiEvent 由测试来发）。
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false

type AiEvent = { type: 'text'; delta: string }
let send: ((id: number, e: AiEvent) => void) | null = null

beforeEach(() => {
  vi.resetModules()
  send = null
  const noop = () => () => undefined
  ;(window as unknown as { cn: unknown }).cn = {
    aiParallel: () => Promise.resolve(3),
    onAiPrefsChanged: noop,
    onAiLater: noop,
    onAiEvent: (f: (id: number, e: AiEvent) => void) => {
      send = f
      return () => undefined
    },
    aiChatLoad: () => Promise.resolve([{ id: 1, role: 'user', text: '讲讲' }, { id: 2, role: 'ai', text: '', pending: true, live: true }]),
    aiChatPick: () => Promise.resolve(null),
    aiChatSides: () => Promise.resolve([]),
    aiChatNote: () => Promise.resolve(null),
    aiChatOlder: () => Promise.resolve([]),
    aiChatSave: () => Promise.resolve(),
  }
})

let root: Root | null = null
afterEach(() => {
  root?.unmount()
  root = null
})

/** 下一轮宏任务（React 的非同步更新、rAF 都在宏任务里） */
const tick = () => new Promise<void>((r) => setTimeout(r, 20))

it('界面忙时攒着的 200 段字一起到：不报 #185，界面跟到最后一个字', async () => {
  const C = await import('../src/renderer/ai-chats')
  const place = { key: 'file:a.md', label: 'a' }
  const seen: string[] = []
  function Chat() {
    const c = C.useChat(place)
    const text = c.msgs.find((m) => m.id === 2)?.text ?? ''
    // 字变了在 effect 里跟着改一样东西（同对话目录、跟着到底、记笔记那几处）：这一次更新是非同步的，等下一轮宏任务才做
    const [n, setN] = useState(0)
    useEffect(() => setN(text.length), [text])
    seen.push(text)
    return <div data-n={n}>{text}</div>
  }
  const host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  root.render(<Chat />)
  await act(async () => {
    await tick()
  })
  expect(send).toBeTruthy()
  const errors: unknown[] = []
  const onErr = (e: ErrorEvent) => {
    errors.push(e.error ?? e.message)
    e.preventDefault()
  }
  window.addEventListener('error', onErr)
  // 像攒着的 IPC 一样一段接一段到：每段之间让 React 把同步的那次重画做完（微任务），宏任务不放行（界面忙时 IPC 排在 React 自己的任务前面）
  await new Promise<void>((done) =>
    setTimeout(async () => {
      for (let i = 0; i < 200; i++) {
        try {
          send!(2, { type: 'text', delta: `${i % 10}` })
        } catch (e) {
          errors.push(e)
        }
        await Promise.resolve()
        await Promise.resolve()
      }
      done()
    }, 0),
  )
  await tick()
  await tick()
  window.removeEventListener('error', onErr)
  expect(errors.map(String)).toEqual([])
  expect(seen.at(-1)).toBe(Array.from({ length: 200 }, (_, i) => `${i % 10}`).join(''))
  // 200 段字不该重画 200 次：一帧一次
  expect(seen.length).toBeLessThan(20)
})
