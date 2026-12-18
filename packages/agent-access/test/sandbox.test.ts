/**
 * 真的沙盒（task-4wcw1，规格第 2 节第 4 条、第 15 节第 4 条）：用 macOS 的 sandbox-exec 跑编好的命令 canvas-today
 * （apps/today/out/main/canvas-today.js，用 node 跑），沙盒规则照 Codex 默认沙盒的两条：不许连 unix socket、不许往工作目录外写。
 * 画布今日开着（这里起真的 today.sock）：沙盒外的命令连得上、写得进；沙盒里的回 SANDBOXED（退出码 5），不拉起、不自己写。
 * 没编过 Today（没有 out/main/canvas-today.js）或不是 macOS 时跳过。
 */
import { Committer, TaskVault } from '@cn/tasks-vault'
import { UndoLog } from '@cn/tasks-vault/agent/undo-log'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { socketPath, writeMcpFile } from '../src/store'
import { todayHandler } from '../src/today-server'
import { serveWire } from '../src/wire'

const CLI = join(__dirname, '../../../apps/today/out/main/canvas-today.js')
const can = process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec') && existsSync(CLI)

let root: string
let vault: string
let server: { close(): Promise<void> } | null = null
let v: TaskVault | null = null

beforeAll(async () => {
  if (!can) return
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ct-sandbox-')))
  vault = join(root, '库')
  mkdirSync(join(vault, '收件箱'), { recursive: true })
  mkdirSync(join(root, 'notes'))
  mkdirSync(join(root, 'today'))
  mkdirSync(join(root, 'work'))
  writeFileSync(join(vault, '收件箱/待办.md'), '# 待办\n\n- [ ] 买打印纸 🆔 a1b2c3\n')
  execFileSync('git', ['init', '-q', '-b', 'main', vault])
  execFileSync('git', ['-C', vault, '-c', 'user.name=T', '-c', 'user.email=t@e', 'add', '-A'])
  execFileSync('git', ['-C', vault, '-c', 'user.name=T', '-c', 'user.email=t@e', 'commit', '-qm', '样本'])
  writeFileSync(join(root, 'today', 'settings.json'), JSON.stringify({ lang: 'zh', lastVault: vault, vaultChosen: true }))
  writeMcpFile(join(root, 'notes'), { on: true, clients: {}, cli: { level: 'read_write' } })
  v = new TaskVault(vault)
  await v.scan()
  const committer = new Committer(vault, 0)
  v.onWrote = (paths, msg) => committer.add(paths, msg)
  server = await serveWire(
    socketPath(join(root, 'today'), 'today'),
    todayHandler({
      access: () => join(root, 'notes'),
      lang: () => 'zh',
      host: () => ({
        vault: v!,
        now: () => new Date('2026-12-17T10:00:00'),
        version: '9.9.9',
        device: 'TestMac',
        app: { running: true, window: false },
        undo: new UndoLog(join(root, 'today')),
        sync: async () => ({ reminders: 'not_needed', calendar: 'not_needed' }),
        flush: async () => (await committer.flush(), 'done'),
        status: async () => ({}),
        calendar: async () => [],
      }),
      ask: async () => true,
    }),
  )
})

afterAll(async () => {
  await server?.close()
  v?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

/** 沙盒规则：照 Codex 默认（workspace-write）的两条，工作目录是 root/work */
const PROFILE = (work: string) => `(version 1)
(allow default)
(deny network-outbound (remote unix-socket))
(deny file-write* (require-not (require-any (subpath "${work}") (subpath "/private/var/folders") (subpath "/dev"))))
(allow file-write* (subpath "${work}"))`

function run(sandboxed: boolean, ...argv: string[]): Promise<{ out: Record<string, unknown>; code: number }> {
  const env = { PATH: process.env.PATH ?? '', HOME: root, LANG: 'zh_CN.UTF-8', CN_USER_DATA: join(root, 'notes'), CT_USER_DATA: join(root, 'today'), CT_LAUNCH: `touch '${join(root, 'launched')}'`, CT_LAUNCH_WAIT_MS: '300' }
  const [cmd, args] = sandboxed ? ['/usr/bin/sandbox-exec', ['-p', PROFILE(join(root, 'work')), process.execPath, CLI, ...argv]] : [process.execPath, [CLI, ...argv]]
  return new Promise((resolve) => {
    execFile(cmd, args as string[], { env, cwd: join(root, 'work'), timeout: 20_000 }, (err, stdout) => {
      resolve({ out: JSON.parse(stdout) as Record<string, unknown>, code: err ? ((err as { code?: number }).code ?? 1) : 0 })
    })
  })
}

it.skipIf(!can)('沙盒外：连上开着的画布今日，写得进', async () => {
  const r = await run(false, '--as', 'codex', 'add', '--title', '沙盒外加的')
  expect(r.code).toBe(0)
  expect(r.out).toMatchObject({ ok: true })
  expect(readFileSync(join(vault, '收件箱/待办.md'), 'utf8')).toContain('沙盒外加的')
})

it.skipIf(!can)('沙盒里（连 socket 是 EPERM）：SANDBOXED、退出码 5，不拉起画布今日、不自己写', async () => {
  const r = await run(true, '--as', 'codex', 'add', '--title', '沙盒里加的')
  expect(r.out).toMatchObject({ ok: false, error: { code: 'SANDBOXED' } })
  expect(r.code).toBe(5)
  expect(existsSync(join(root, 'launched'))).toBe(false)
  expect(readFileSync(join(vault, '收件箱/待办.md'), 'utf8')).not.toContain('沙盒里加的')
  // 读也一样回 SANDBOXED（读的提示照样告诉它改用 MCP 工具）
  const l = await run(true, 'list')
  expect(l.out).toMatchObject({ ok: false, error: { code: 'SANDBOXED' } })
  expect((l.out.error as { fix: string }).fix).toContain('MCP')
})
