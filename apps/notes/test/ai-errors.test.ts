import { expect, it } from 'vitest'
import { aiErrorCode, aiErrorView } from '../src/shared/ai-errors'

// 录屏 ② 3:37 浮窗里那段原话（编号换成假的）
const BLOCKED =
  "Claude Code 没认完：API Error: Opus 5.5's safeguards flagged this message (https://www.anthropic.com/legal/aup). Please try rephrasing your request. Details: [reasoning_extraction] Request ID: req_011CXYZabc Message ID: msg_01ABCdef"

it('CN-75：录屏里的英文报错认成「被安全检查拦下」，一句中文 + 再问一次 / 换个问法，原话收起来', () => {
  expect(aiErrorCode(BLOCKED)).toBe('blocked')
  const v = aiErrorView(BLOCKED, { id: 'claude', label: 'Claude Code' })
  expect(v.title).toBe('被Claude的安全检查拦截，通常为误判')
  expect(v.title).not.toMatch(/req_|msg_/)
  expect(v.acts).toEqual(['retry', 'rephrase'])
  expect(v.raw).toBe(BLOCKED)
})

it('CN-75：没登录、网络、模型不对、超时各有一句中文和下一步', () => {
  const eng = { id: 'claude', label: 'Claude Code' }
  expect(aiErrorView('Invalid API key · Please run /login', eng)).toMatchObject({ code: 'not-logged-in', title: 'Claude Code未登录：在终端中运行claude登录', acts: ['retry'] })
  expect(aiErrorView('fetch failed: getaddrinfo ENOTFOUND api.anthropic.com', eng)).toMatchObject({ code: 'network', title: '网络已断开，提问失败', acts: ['retry'] })
  expect(aiErrorView('There is an issue with the selected model (claude-haiku-9). It may not exist', eng)).toMatchObject({ code: 'bad-model', acts: ['settings'] })
  expect(aiErrorView('等了 120 秒没回应', eng)).toMatchObject({ code: 'timeout', acts: ['retry'] })
})

it('task-m55m7：命令行更新后不兼容：主进程加的「【不兼容】」那一行说清楚是哪个版本、哪个参数，这一问没答上，给「换一家」和去设置；命令行自己的原话也认得出', () => {
  const eng = { id: 'claude', label: 'Claude Code' }
  const raw = "【不兼容】Claude Code 9.9.0 有 1 个参数无法识别：--mcp-config，AI 对话可能出错\nClaude Code 退出了（1）：error: unknown option '--mcp-config'"
  expect(aiErrorView(raw, eng)).toEqual({ code: 'incompatible', title: 'Claude Code 9.9.0 有 1 个参数无法识别：--mcp-config，这一问没答上', acts: ['switch', 'settings'], raw: "Claude Code 退出了（1）：error: unknown option '--mcp-config'" })
  expect(aiErrorView('【不兼容】Claude Code 9.9.0 不认 --x，多半是命令行更新了\nerror', eng).title).toBe('Claude Code 9.9.0 不认 --x，这一问没答上')
  expect(aiErrorCode("Claude Code 退出了（1）：error: unknown option '--effort'")).toBe('incompatible')
  expect(aiErrorView("error: option '--permission-mode <mode>' argument 'dontAsk' is invalid. Allowed choices are plan.", eng)).toMatchObject({ code: 'incompatible', title: 'Claude Code无法识别传入的参数，本次提问失败', acts: ['switch', 'settings'] })
})

it('我们自己写的中文短话原样显示，不收「看原话」', () => {
  expect(aiErrorView('先打开一块白板')).toMatchObject({ title: '先打开一块白板', raw: null, acts: [] })
  expect(aiErrorView('没答完（软件关了）', { label: 'Claude Code' })).toMatchObject({ code: 'exited', title: '没答完（软件关了）', raw: null })
})

it('task-irkps：OpenCode 配的默认模型的服务商拒了 Key（Authentication Fails）照实说是模型鉴权失败，不说 OpenCode 未登录；Claude 的「Invalid API key · Please run /login」照旧是没登录', () => {
  const oc = { id: 'opencode', label: 'OpenCode' }
  const raw = 'Authentication Fails, Your api key: ****a1b2 is invalid'
  expect(aiErrorCode(raw)).toBe('model-auth')
  expect(aiErrorView(raw, oc)).toMatchObject({ code: 'model-auth', title: 'OpenCode所用模型鉴权失败：在终端中运行opencode auth login更新该服务商的 Key，或换一个模型', acts: ['switch'], raw })
  expect(aiErrorView(raw, oc).title).not.toContain('未登录')
  expect(aiErrorCode('Invalid API key · Please run /login')).toBe('not-logged-in')
})
