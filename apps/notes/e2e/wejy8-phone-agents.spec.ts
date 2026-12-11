// iPad 经 Mac 用全能模式派后台子 Agent，派完就断开（关掉对话、断网、锁屏太久）：Mac 那头 server.ts 在连接断了时停下这一问（res.on('close') → abort），
// 停的只是这一问（常驻的 Claude Code 进程收到 interrupt，和右栏按停止一样），后台子 Agent 照跑完；iPad 再连上问进度（POST /v1/agents）看得到它在跑或已做完，
// 做完以后主 Agent 自己报的那一轮也在回话的 replies 里（task-wejy8 丙线）。
// 照 iPad 的做法写的小客户端（src/main/mobile-ai/client.ts）真配对、真走协议；Mac 这头是真的软件，AI 走假的 Claude Code 命令行
// （packages/ai-engines/test/fixtures/fake-cli.mjs + fake-claude-agents.mjs，同 wejy8-subagents.spec.ts），不联网、不花钱。窗口不上屏（CN_E2E=1）
import { expect, test, type Page } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { agents, ask, hello, pairWith } from '../src/main/mobile-ai/client'
import { type Frame, parsePairLink } from '../src/main/mobile-ai/protocol'
import { launch } from './app'

const FAKE = join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-cli.mjs')

/** 临时家目录的 ~/.local/bin 里放假的 claude（同 wejy8-subagents.spec.ts） */
function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), 'cn-e2e-home-'))
  const dir = join(home, 'fake-state')
  mkdirSync(dir)
  const bin = join(home, '.local/bin/claude')
  mkdirSync(dirname(bin), { recursive: true })
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" claude "$@"\n`)
  chmodSync(bin, 0o755)
  writeFileSync(join(dir, 'claude.json'), '{}')
  const env = { HOME: home, ZDOTDIR: home, SHELL: '/bin/zsh', PATH: '/usr/bin:/bin', CN_REAL_FIND: '1', CN_CLI_HOME_ONLY: '1', FAKE_CLI_STATE: dir, CN_AI_FAKE: '', CN_MAC_NAME: '测试 Mac' }
  return { env, done: () => rmSync(home, { recursive: true, force: true }) }
}

const group = (page: Page) => page.getByRole('dialog', { name: '设置' }).getByRole('group', { name: 'iPhone 和 iPad' })
type Agents = Extract<Frame, { t: 'agents' }>

test('iPad 派完后台子 Agent 就断开：Mac 只停这一问，子 Agent 照跑完；再连上问进度看得到它在跑、做完，主 Agent 报的那一轮也拿得到', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  const run = await launch({ '随手记.md': '# 随手记\n\n一段字。\n', '学习笔记/README.md': '# 学习笔记\n' }, fake.env)
  const { page, vault } = run
  try {
    // 设置 › AI：打开「允许 iPhone / iPad 使用本机的 AI」，扫码配对
    await page.keyboard.press('Meta+,')
    await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: 'AI', exact: true }).click()
    await group(page).getByRole('switch', { name: '允许 iPhone / iPad 使用本机的 AI' }).click()
    const qr = group(page).getByRole('img', { name: '配对二维码' })
    await expect(qr).toBeVisible()
    const link = parsePairLink((await qr.getAttribute('data-link'))!)
    const pad = await pairWith(link, `http://127.0.0.1:${link.port}`, '小平板', 'iPad')
    await page.keyboard.press('Escape')
    expect(await hello(pad)).toMatchObject({ t: 'hello', engine: 'claude', omni: true, full: true })

    // 派一个后台子 Agent（跑 5 秒），一看到它出现（步骤行或 agents 帧）就断开连接，不等这一问答完
    const ac = new AbortController()
    const seen: Frame[] = []
    const asked = await ask(
      pad,
      { kind: 'chat', text: '派子 Agent：猫的笔记｜学习笔记/猫的笔记.html｜5000', device: 'iPad', mode: 'full' },
      (f) => {
        seen.push(f)
        if ((f.t === 'step' && f.label.startsWith('启动子 Agent')) || f.t === 'agents') ac.abort()
      },
      { signal: ac.signal },
    ).then(
      () => 'done',
      (e: Error) => e.name,
    )
    expect(asked).toBe('AbortError')
    expect(seen[0]).toMatchObject({ t: 'meta', mode: 'full' })
    expect(seen.some((f) => f.t === 'done')).toBe(false)

    // 再连上问进度：子 Agent 还在（在跑或已经做完），没有被这次断开停掉
    const first = (await agents(pad)) as Agents
    expect(first.t).toBe('agents')
    const cat = first.list.find((a) => a.name === '猫的笔记')
    expect(cat, JSON.stringify(first.list)).toBeTruthy()
    expect(['run', 'ok']).toContain(cat!.status)

    // 接着问：做完，做好的文件在库里，主 Agent 自己报的那一轮在 replies 里（回过一次就不再带）
    const replies: string[] = []
    let last: Agents = first
    await expect
      .poll(
        async () => {
          last = (await agents(pad)) as Agents
          for (const r of last.replies ?? []) if (r.done) replies.push(r.text)
          return `${last.list.find((a) => a.name === '猫的笔记')?.status}|${replies.join('')}`
        },
        { timeout: 60_000, intervals: [500] },
      )
      .toMatch(/^ok\|.*「猫的笔记」做好了/)
    expect(last.list.find((a) => a.name === '猫的笔记')?.result?.paths).toEqual(['学习笔记/猫的笔记.html'])
    expect(existsSync(join(vault, '学习笔记/猫的笔记.html'))).toBe(true)
    expect(readFileSync(join(vault, '学习笔记/猫的笔记.html'), 'utf8')).toContain('<h1>猫的笔记</h1>')
    const again = (await agents(pad)) as Agents
    expect(again.replies ?? []).toEqual([])

    // 收起做完的：清单空了
    const cleared = (await agents(pad, { clear: true })) as Agents
    expect(cleared.list).toEqual([])
  } finally {
    await run.close()
    fake.done()
  }
})
