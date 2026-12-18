/**
 * 命令 canvas-today、MCP 工具和开着的画布今日之间（task-4wcw1，规格第 2、3、4、6、15 节）：
 * - 命令和 MCP 工具对同一请求回同一个 JSON（读一模一样；写的形状、出错一样）
 * - 四种情况：画布今日开着（today.sock）、没开着但拉得起来、拉不起来（命令自己读写 / 要问用户的回 NEEDS_APP）、被沙盒挡住（SANDBOXED，不拉起、不自己写）
 * - 开关、钥匙、权限：ACCESS_OFF、BAD_KEY、READ_ONLY_ACCESS；先问用户：允许、拒绝、120 秒没点（客户端算拒绝）
 * - 调用记录：经哪条路、撤销编号、条数，不记标题
 * 都在临时目录里：假的设置目录、假的库，不碰真的家目录。真的沙盒（sandbox-exec）另外走一遍，见交付页。
 */
import { Committer, TaskVault } from '@cn/tasks-vault'
import { AgentError } from '@cn/tasks-vault/agent/errors'
import type { AskRequest } from '@cn/tasks-vault/agent/tools'
import { UndoLog } from '@cn/tasks-vault/agent/undo-log'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runCli } from '../src/cli'
import { readCalls, socketPath, writeMcpFile } from '../src/store'
import { callToday, type ClientEnv, mcpResult, type Out } from '../src/today-client'
import { todayHandler } from '../src/today-server'
import { serveWire } from '../src/wire'

const KEY_CC = 'k'.repeat(43)
const KEY_CODEX = 'x'.repeat(43)
const NOW = new Date('2026-12-17T10:00:00')

let root: string
let vault: string
let notesDir: string
let todayDir: string
let env: ClientEnv
const servers: { close(): Promise<void> }[] = []
const opened: TaskVault[] = []

const git = (...a: string[]) => execFileSync('git', ['-C', vault, '-c', 'user.name=T', '-c', 'user.email=t@e', ...a], { encoding: 'utf8' })
const read = (rel: string) => readFileSync(join(vault, rel), 'utf8')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ct-agent-'))
  vault = join(root, '库')
  notesDir = join(root, 'notes-settings')
  todayDir = join(root, 'today-settings')
  mkdirSync(join(vault, '收件箱'), { recursive: true })
  mkdirSync(join(vault, '科研'), { recursive: true })
  mkdirSync(notesDir)
  mkdirSync(todayDir)
  writeFileSync(join(vault, '收件箱/待办.md'), '# 待办\n\n- [ ] 买打印纸 📅 2026-12-17 🆔 a1b2c3\n- [ ] 取快递 📅 2026-12-17 🆔 d4e5f6\n')
  writeFileSync(join(vault, '科研/组会.md'), '# 组会\n\n- [ ] 准备组会 📅 2026-12-18 ⏫\n')
  execFileSync('git', ['init', '-q', '-b', 'main', vault])
  git('add', '-A')
  git('commit', '-qm', '样本')
  writeFileSync(join(todayDir, 'settings.json'), JSON.stringify({ lang: 'zh', lastVault: vault, vaultChosen: true }))
  writeMcpFile(notesDir, { on: true, clients: { 'claude-code': { key: KEY_CC, level: 'read_write', at: 1 }, codex: { key: KEY_CODEX, level: 'read', at: 1 } }, cli: { level: 'read_write' } })
  // CT_LAUNCH：拉起画布今日的那一下换成什么都不做（各条测试按需要换）；等 0.3 秒
  env = { env: { CN_USER_DATA: notesDir, CT_USER_DATA: todayDir, CT_DEVICE: 'TestMac', CT_LAUNCH: 'true', CT_LAUNCH_WAIT_MS: '300' }, home: root, version: '0.0.0-test', now: () => NOW }
})

afterEach(async () => {
  while (servers.length) await servers.pop()!.close()
  while (opened.length) opened.pop()!.close()
  rmSync(root, { recursive: true, force: true })
})

/** 开着的画布今日：真的 today.sock、真的库；ask 由测试决定点哪个 */
async function startApp(o: { ask?: ((q: AskRequest) => Promise<boolean>) | null; noVault?: boolean } = {}) {
  const v = new TaskVault(vault)
  await v.scan()
  opened.push(v)
  const committer = new Committer(vault, 0)
  v.onWrote = (paths, msg) => committer.add(paths, msg)
  const asked: AskRequest[] = []
  const handle = todayHandler({
    access: () => notesDir,
    lang: () => 'zh',
    host: () => {
      if (o.noVault) throw new AgentError('NEEDS_APP', '画布今日还没打开笔记库', '请用户在画布今日里选好笔记库')
      return {
        vault: v,
        now: () => NOW,
        version: '9.9.9',
        device: 'TestMac',
        app: { running: true, window: true },
        undo: new UndoLog(todayDir),
        sync: async (need) => ({ reminders: need.reminders ? 'done' : 'not_needed', calendar: need.calendar ? 'off' : 'not_needed' }),
        flush: async () => (await committer.flush(), committer.pending() ? 'pending' : 'done'),
        status: async () => ({ reminders: { state: 'on', list: '画布今日', count: 2 }, calendar: { state: 'off' } }),
        calendar: async () => [],
      }
    },
    ask:
      o.ask === undefined
        ? async (q) => {
            asked.push(q)
            return true
          }
        : o.ask && (async (q) => (asked.push(q), o.ask!(q))),
  })
  servers.push(await serveWire(socketPath(todayDir, 'today'), handle))
  return { asked }
}

const cli = async (...argv: string[]) => {
  const r = await runCli(argv, env, async () => '')
  return { out: JSON.parse(r.text) as Out, code: r.code }
}
const mcp = (tool: Parameters<typeof callToday>[0]['tool'], args: Record<string, unknown>, key = KEY_CC) => callToday({ tool, args, via: 'mcp', key }, env)
const errCode = (o: Out) => (o.error as { code: string } | undefined)?.code

describe('命令和 MCP 工具对同一请求回同一个 JSON', () => {
  it('画布今日开着：读的一模一样（list、status、agenda、habits）', async () => {
    await startApp()
    for (const [argv, tool, args] of [
      [['list', '--range', 'all'], 'list', { range: 'all' }],
      [['list', '--query', '组会'], 'list', { query: '组会' }],
      [['status'], 'status', {}],
      [['agenda', '--date', '2026-12-18'], 'agenda', { date: '2026-12-18' }],
      [['habits'], 'habits', {}],
    ] as const) {
      const a = await cli('--as', 'claude-code', ...argv)
      const b = await mcp(tool, args)
      expect(a.code).toBe(0)
      expect(a.out).toEqual(b)
      // MCP 回给 AI 的：同一个 JSON，结构化的一份、字的一份
      expect(mcpResult(b).structuredContent).toEqual(a.out)
      expect(JSON.parse(mcpResult(b).content[0]!.text)).toEqual(a.out)
    }
  })

  it('没开着（命令自己读）：读的也一样，app.running 是 false', async () => {
    const a = await cli('--as', 'claude-code', 'list', '--range', 'all')
    const b = await mcp('list', { range: 'all' })
    expect(a.out).toEqual(b)
    const s = await cli('status')
    expect(s.out).toMatchObject({ ok: true, app: { running: false, window: false }, reminders: { state: 'waiting_app' } })
  })

  it('写的：形状一样（items、sync、undo），出错一样', async () => {
    await startApp()
    const a = await cli('--as', 'claude-code', 'add', '--title', '写实验报告', '--date', '2026-12-21')
    const b = await mcp('add', { title: '写周报', date: '2026-12-21' })
    expect(a.code).toBe(0)
    expect(Object.keys(a.out).sort()).toEqual(Object.keys(b).sort())
    expect(a.out.sync).toEqual(b.sync)
    const e1 = await cli('--as', 'claude-code', 'add', '--title', '交作业', '--date', '2026-13-40')
    const e2 = await mcp('add', { title: '交作业', date: '2026-13-40' })
    expect(e1.out).toEqual(e2)
    expect(errCode(e1.out)).toBe('BAD_DATE')
    expect(e1.code).toBe(2)
  })
})

describe('四种情况', () => {
  it('开着：交给画布今日写，同步回 done，记一个提交，署名（Claude Code）', async () => {
    await startApp()
    const r = await cli('--as', 'claude-code', 'add', '--title', '整理三张实验图', '--date', '2026-12-18', '--time', '14:00')
    expect(r.out).toMatchObject({ ok: true, sync: { reminders: 'done', calendar: 'not_needed' } })
    expect(read('收件箱/待办.md')).toMatch(/- \[ \] 整理三张实验图 📅 2026-12-18 14:00 🆔 \w{6}/)
    expect(git('log', '-1', '--format=%s')).toContain('（Claude Code）')
    expect(git('status', '--porcelain')).toBe('')
  })

  it('没开着、拉得起来：拉起以后交给它（--background）', async () => {
    const flag = join(root, 'launched')
    env.env.CT_LAUNCH = `touch '${flag}'`
    env.env.CT_LAUNCH_WAIT_MS = '5000'
    // 「拉起来」：看到记号文件以后开 today.sock
    const up = (async () => {
      for (let i = 0; i < 100 && !existsSync(flag); i++) await new Promise((r) => setTimeout(r, 50))
      await startApp()
    })()
    const r = await cli('status')
    await up
    expect(existsSync(flag)).toBe(true)
    expect(r.out).toMatchObject({ ok: true, version: '9.9.9', app: { running: true } })
  })

  it('拉不起来：读、不用先问的写自己做，sync 回 waiting_app；要先问的回 NEEDS_APP，不做', async () => {
    // 带钟点的进提醒事项（规格第 11 节）：画布今日没开着，等它开了再同步
    const add = await cli('add', '--title', '订车票', '--date', '2026-12-19', '--time', '09:00')
    expect(add.out).toMatchObject({ ok: true, sync: { reminders: 'waiting_app' } })
    expect(read('收件箱/待办.md')).toContain('订车票')
    expect(git('log', '-1', '--format=%s')).toContain('（命令行）')
    const del = await cli('delete', 'a1b2c3')
    expect(errCode(del.out)).toBe('NEEDS_APP')
    expect(del.code).toBe(4)
    expect(read('收件箱/待办.md')).toContain('买打印纸')
    // 调用记录：命令自己做的记 offline
    const calls = readCalls(notesDir, { since: 0 })
    expect(calls.find((c) => c.tool === 'add_tasks')).toMatchObject({ via: 'cli', client: 'cli', ok: true, offline: true, count: 1 })
    expect(calls.find((c) => c.tool === 'delete_items')).toMatchObject({ ok: false, code: 'NEEDS_APP' })
  })

  it('被沙盒挡住（连 socket 被拒）：SANDBOXED，不拉起、不自己写', async () => {
    await startApp()
    const flag = join(root, 'launched')
    env.env.CT_LAUNCH = `touch '${flag}'`
    // 沙盒里连 unix socket 是 EPERM；这里把 socket 权限拿掉，连的时候是 EACCES，同一条路
    chmodSync(socketPath(todayDir, 'today'), 0o000)
    const r = await cli('add', '--title', '不该写进去')
    expect(errCode(r.out)).toBe('SANDBOXED')
    expect(r.code).toBe(5)
    expect(existsSync(flag)).toBe(false)
    expect(read('收件箱/待办.md')).not.toContain('不该写进去')
  })
})

describe('开关、钥匙、权限', () => {
  it('总开关关着：ACCESS_OFF，不连、不拉起', async () => {
    writeMcpFile(notesDir, { on: false, clients: { 'claude-code': { key: KEY_CC, level: 'read_write', at: 1 } } })
    const flag = join(root, 'launched')
    env.env.CT_LAUNCH = `touch '${flag}'`
    expect(errCode((await cli('list')).out)).toBe('ACCESS_OFF')
    expect(errCode(await mcp('list', {}))).toBe('ACCESS_OFF')
    expect(existsSync(flag)).toBe(false)
  })

  it('钥匙不对：BAD_KEY；开着的画布今日也再认一次', async () => {
    expect(errCode(await mcp('list', {}, 'y'.repeat(43)))).toBe('BAD_KEY')
    await startApp()
    expect(errCode(await mcp('list', {}, 'y'.repeat(43)))).toBe('BAD_KEY')
  })

  it('只读的那家不能写：READ_ONLY_ACCESS（开着、没开着都一样）', async () => {
    const off = await mcp('add', { title: '不该写' }, KEY_CODEX)
    expect(errCode(off)).toBe('READ_ONLY_ACCESS')
    await startApp()
    const on = await cli('--as', 'codex', 'add', '--title', '不该写')
    expect(on.out).toEqual(off)
    expect(on.code).toBe(5)
    expect(read('收件箱/待办.md')).not.toContain('不该写')
  })

  it('命令行那一行改成只读：不带 --as 的写不了', async () => {
    writeMcpFile(notesDir, { on: true, clients: {}, cli: { level: 'read' } })
    expect(errCode((await cli('add', '--title', 'x')).out)).toBe('READ_ONLY_ACCESS')
  })

  it('画布今日开着但没打开库：NEEDS_APP', async () => {
    await startApp({ noVault: true })
    expect(errCode((await cli('list')).out)).toBe('NEEDS_APP')
  })
})

describe('删除先问用户（规格第 8 节）', () => {
  it('允许：删掉，进最近删除，调用记录有撤销编号、条数，不记标题', async () => {
    const { asked } = await startApp({ ask: async () => true })
    const r = await cli('--as', 'claude-code', 'delete', 'a1b2c3', 'd4e5f6')
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ who: 'Claude Code', action: 'delete', items: [{ title: '买打印纸' }, { title: '取快递' }] })
    expect(r.out).toMatchObject({ ok: true, deleted: [{ id: 'a1b2c3' }, { id: 'd4e5f6' }] })
    expect(read('收件箱/待办.md')).not.toContain('买打印纸')
    const c = readCalls(notesDir, { since: 0 }).find((x) => x.tool === 'delete_items')!
    expect(c).toMatchObject({ via: 'cli', client: 'claude-code', ok: true, count: 2 })
    expect(c.undo).toMatch(/^2026-12-17-\d{3}$/)
    expect(JSON.stringify(c)).not.toContain('买打印纸')
  })

  it('拒绝：不删，USER_DECLINED（退出码 4）；1 分钟内同样的直接拒绝、不再弹', async () => {
    const { asked } = await startApp({ ask: async () => false })
    const r = await cli('--as', 'claude-code', 'delete', 'a1b2c3')
    expect(errCode(r.out)).toBe('USER_DECLINED')
    expect(r.code).toBe(4)
    expect(read('收件箱/待办.md')).toContain('买打印纸')
    const again = await mcp('delete', { ids: ['a1b2c3'] })
    expect(errCode(again)).toBe('USER_DECLINED')
    expect(asked).toHaveLength(1)
  })

  it('Agent 自己过不去：没有 --yes，参数里塞 confirm 也照样问', async () => {
    const { asked } = await startApp({ ask: async () => false })
    expect(errCode((await cli('delete', 'a1b2c3', '--yes')).out)).toBe('BAD_ARGS')
    const r = await mcp('delete', { ids: ['d4e5f6'], confirm: true, yes: true })
    expect(errCode(r)).toBe('USER_DECLINED')
    expect(asked).toHaveLength(1)
    expect(read('收件箱/待办.md')).toContain('取快递')
  })
})

describe('命令行', () => {
  it('help、--version、没有的动作、少参数', async () => {
    const h = await runCli(['help'], env, async () => '')
    expect(h.code).toBe(0)
    expect(h.text).toContain('canvas-today delete')
    expect(h.text).not.toContain('--yes')
    expect((await runCli(['--version'], env, async () => '')).text).toBe('0.0.0-test')
    expect((await cli('frobnicate')).code).toBe(2)
    expect((await cli('update')).code).toBe(2)
    expect((await cli('--as', 'nobody', 'list')).code).toBe(2)
  })

  it('--json -：add 一次几条', async () => {
    await startApp()
    const r = await runCli(['--as', 'claude-code', 'add', '--json', '-'], env, async () => JSON.stringify([{ title: '一' }, { title: '二', date: '2026-12-20' }]))
    const out = JSON.parse(r.text) as Out
    expect(out).toMatchObject({ ok: true })
    expect((out.items as unknown[]).length).toBe(2)
    expect(git('log', '--format=%s').split('\n').filter((l) => l.includes('一')).length).toBe(1)
  })

  it('提示跟画布今日的界面语言', async () => {
    writeFileSync(join(todayDir, 'settings.json'), JSON.stringify({ lang: 'en', lastVault: vault, vaultChosen: true }))
    const r = await cli('add', '--title', 'x', '--date', 'someday')
    expect((r.out.error as { message: string }).message).toMatch(/[A-Za-z]/)
    expect((r.out.error as { message: string }).message).not.toMatch(/\p{Script=Han}/u)
  })
})

it('临时目录里没有留下锁和临时文件', async () => {
  await startApp()
  await cli('--as', 'claude-code', 'add', '--title', '一条')
  expect(readdirSync(join(vault, '收件箱')).filter((n) => n.includes('.tmp'))).toEqual([])
})
