// 全能模式一段对话一个常驻的 Claude Code 进程（task-wejy8）：后台子 Agent 跑完为止、跑的时候能接着问、做完主 Agent 报一条。
// 假的 claude（fixtures/fake-claude.mjs + packages/ai-engines/test/fixtures/fake-claude-agents.mjs）照 2.1.340 真跑看到的事件顺序吐
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { claudeEngine, type EngineAgent, type EngineLater } from '@cn/ai-engines'
import { aiErrorCode } from '../src/shared/ai-errors'

const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'cn-engine-live-')))
afterAll(() => rmSync(cwd, { recursive: true, force: true }))

const fixture = join(__dirname, 'fixtures', 'fake-claude.mjs')

/** 记下后台来的：子 Agent 清单的每一版、主 Agent 自己说的每一轮 */
function recorder() {
  const lists: EngineAgent[][] = []
  const replies: { text: string; error?: string }[] = []
  let closed = 0
  const later: EngineLater = {
    agents: (l) => lists.push(l),
    reply: () => {
      let text = ''
      return {
        onText: (d) => (text += d),
        onStep: () => undefined,
        done: (o) => replies.push({ text: o.text || text, ...(o.error ? { error: o.error } : {}) }),
      }
    },
    closed: () => void closed++,
  }
  return { later, lists, replies, last: () => lists.at(-1) ?? [], closed: () => closed }
}

const until = async (f: () => boolean, ms = 8000) => {
  const end = Date.now() + ms
  while (!f()) {
    if (Date.now() > end) throw new Error('等不到')
    await new Promise((r) => setTimeout(r, 20))
  }
}

describe('Claude Code 全能模式常驻进程（后台子 Agent）', () => {
  const ask = (e: ReturnType<typeof claudeEngine>, prompt: string, o: { session?: string; later?: EngineLater; signal?: AbortSignal } = {}) =>
    e.run({ prompt, system: '系统提示', cwd, omni: true, signal: o.signal ?? new AbortController().signal, onText: () => undefined, ...(o.session ? { session: o.session } : {}), ...(o.later ? { later: o.later } : {}) })

  it('派了后台子 Agent：这一问马上答完（不等子 Agent），进程不退；接着问照样答；子 Agent 做完，主 Agent 自己报一条，清单里是做完和写的文件，最后进程自己退', async () => {
    const e = claudeEngine(process.execPath, [fixture])
    const rec = recorder()
    const t0 = Date.now()
    const first = await ask(e, '用户说：派子 Agent：猫的短诗｜猫.md｜900', { later: rec.later })
    expect(first.text).toBe('派出去了，做好告诉你。')
    // 答完的时候子 Agent 还在跑（以前要等它做完这一问才算完，发送键一直是停止）
    expect(Date.now() - t0).toBeLessThan(900)
    expect(rec.last()).toMatchObject([{ id: 'task-1', name: '猫的短诗', status: 'run', prompt: '做「猫的短诗」，写进 猫.md' }])
    expect(e.live!(first.session!)).not.toBeNull()

    // 子 Agent 在跑时再问一句：写进同一个进程、照常答（不排队到子 Agent 做完）
    const second = await ask(e, '用户说：你好', { session: first.session!, later: rec.later })
    expect(second.session).toBe(first.session)
    expect(second.text).toContain('话 用户说：你好')
    expect(rec.last()[0]!.status).toBe('run')
    // 子 Agent 在做哪一步：和步骤行同一套叫法（工具名 + 参数）
    await until(() => rec.last()[0]?.step?.tool === 'Bash')

    // 做完：清单里 ok、写的文件、报回来的话；主 Agent 自己接着说了一轮
    await until(() => rec.replies.length === 1)
    expect(rec.replies[0]!.text).toBe('「猫的短诗」做好了，在《猫》。')
    expect(rec.last()[0]).toMatchObject({ status: 'ok', summary: '写好了 猫.md', paths: [join(cwd, '猫.md')] })
    expect(rec.last()[0]!.endedAt).toBeGreaterThanOrEqual(rec.last()[0]!.startedAt)
    expect(existsSync(join(cwd, '猫.md'))).toBe(true)
    // 没有在跑的了：关上标准输入，进程自己退
    await until(() => rec.closed() === 1)
    expect(e.live!(first.session!)).toBeNull()
  })

  it('停掉单个子 Agent：stop_task 发过去，它记成中断了，主 Agent 说一句；别的照旧', async () => {
    const e = claudeEngine(process.execPath, [fixture])
    const rec = recorder()
    const r = await ask(e, '用户说：派子 Agent：慢的页面｜慢.html｜20000', { later: rec.later })
    expect(e.stopAgent!(r.session!, 'task-1')).toBe(true)
    await until(() => rec.last()[0]?.status === 'cut')
    await until(() => rec.replies.length === 1)
    expect(rec.replies[0]!.text).toBe('「慢的页面」已停止。')
    // 停过的再停：没有在跑的，停不了
    expect(e.stopAgent!(r.session!, 'task-1')).toBe(false)
    await until(() => rec.closed() === 1)
  })

  it('软件退出（dispose）：进程结束，还在跑的子 Agent 记成中断了', async () => {
    const e = claudeEngine(process.execPath, [fixture])
    const rec = recorder()
    await ask(e, '用户说：派子 Agent：长的活｜长.html｜20000', { later: rec.later })
    expect(rec.last()[0]!.status).toBe('run')
    e.dispose!()
    await until(() => rec.closed() === 1)
    expect(rec.last()[0]).toMatchObject({ status: 'cut' })
  })

  it('子 Agent 在跑时这段对话的常驻进程正在答（主 Agent 在说）：再来一问不叠上去，报「上一问还没答完」', async () => {
    const e = claudeEngine(process.execPath, [fixture])
    const rec = recorder()
    const r = await ask(e, '用户说：派子 Agent：猫｜猫2.md｜20000', { later: rec.later })
    const ac = new AbortController()
    // 假的 claude 看到「等着」就一直不答
    const hang = ask(e, '用户说：等着', { session: r.session!, later: rec.later, signal: ac.signal }).catch((x: Error) => x)
    await new Promise((ok) => setTimeout(ok, 100))
    const err = await ask(e, '用户说：又一句', { session: r.session!, later: rec.later }).then(() => null, (x: Error) => x)
    expect(err?.message).toContain('上一问还没答完')
    ac.abort()
    e.dispose!()
    expect(await hang).toBeInstanceOf(Error)
  })
})

// 出错时常驻进程（全能模式）和一问一答走同一个 ClaudeProc、报同一句话，画布笔记再照这句同一套认（agent/index.ts 的 diagnose：
// 「没有回答、中途退出」再看 --version、问 auth status；shared/ai-errors.ts 的 aiErrorCode 出哪张卡）。fix1211c 核过这几种
describe('Claude Code 出错：常驻进程和一问一答报同一句、认成同一种', () => {
  const fail = async (omni: boolean, env: Record<string, string>, exe = process.execPath) => {
    const saved = { ...process.env }
    Object.assign(process.env, env)
    try {
      const e = claudeEngine(exe, exe === process.execPath ? [fixture] : [])
      const err = await e.run({ prompt: '用户说：\n你好', system: '系统提示', cwd, omni, signal: new AbortController().signal, onText: () => undefined }).then(() => null, (x: Error) => x)
      e.dispose?.()
      expect(err).toBeInstanceOf(Error)
      return { message: err!.message, code: aiErrorCode(err!.message) }
    } finally {
      for (const k of Object.keys(env)) if (saved[k] === undefined) delete process.env[k]
    }
  }
  const cases: [string, Record<string, string>, string, string?][] = [
    // 老版本没登录：什么都没吐就退 0 → 「没有返回回答」，画布笔记再问 auth status 认没登录（e2e cli-install A7）
    ['读到这一问什么都没吐就退出', { FAKE_CLAUDE_SILENT: '1' }, 'exited'],
    ['没登录（命令行说 Not logged in）', { FAKE_CLAUDE_NOT_LOGGED_IN: '1' }, 'not-logged-in'],
    ['中途退出（退出码、stderr 最后几行带上）', { FAKE_CLAUDE_CRASH: 'Error: socket closed' }, 'exited'],
    // 版本太旧、太新：不认我们给的参数（常驻多给的 --input-format 也一样认）
    ['不认我们给的参数', { FAKE_CLAUDE_REJECT: '--include-partial-messages' }, 'incompatible'],
    ['常驻多给的 --input-format 不认', { FAKE_CLAUDE_REJECT: '--input-format' }, 'incompatible', 'live'],
    ['没装（命令起不来）', {}, 'not-installed'],
  ]
  for (const [name, env, code, only] of cases) {
    it(name, async () => {
      const exe = name.startsWith('没装') ? join(cwd, 'no-such-claude') : process.execPath
      const live = await fail(true, env, exe)
      expect(live.code).toBe(code)
      if (only === 'live') return
      const once = await fail(false, env, exe)
      expect(live).toEqual(once)
    })
  }
})
