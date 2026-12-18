/**
 * 设置 › 对外接口「命令行工具」（task-4wcw1，规格第 3 节）：装上在 ~/.local/bin 建链接、写两份用法说明（Claude Code、Codex），
 * 移除只拿走我们放的；家目录一律是临时目录，不碰真的 ~/.claude、~/.agents。
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { cliInstall, cliLinkPath, cliRemove, cliState, type ConfigEnv, skillPaths } from '../src/install'
import { accessSettings } from '../src/settings'
import { readMcpFile, writeMcpFile } from '../src/store'

let home: string
let e: ConfigEnv
let source: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ct-home-'))
  e = { home }
  // 「装好的软件里那一份」
  source = join(home, 'Canvas Today.app', 'Contents', 'Resources', 'bin', 'canvas-today')
  mkdirSync(join(source, '..'), { recursive: true })
  writeFileSync(source, '#!/bin/sh\n', { mode: 0o755 })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

it('装上：链接指着软件里那一份，两份用法说明写明 --as；移除拿干净', () => {
  expect(cliState(e, source)).toEqual({ installed: false, path: cliLinkPath(e) })
  cliInstall(e, source)
  expect(readlinkSync(cliLinkPath(e))).toBe(source)
  expect(cliState(e, source).installed).toBe(true)
  const [cc, codex] = skillPaths(e)
  expect(cc!.path).toBe(join(home, '.claude', 'skills', 'canvas-today', 'SKILL.md'))
  expect(codex!.path).toBe(join(home, '.agents', 'skills', 'canvas-today', 'SKILL.md'))
  expect(readFileSync(cc!.path, 'utf8')).toContain('--as claude-code')
  expect(readFileSync(codex!.path, 'utf8')).toContain('--as codex')
  expect(readFileSync(cc!.path, 'utf8')).not.toContain('--yes')
  cliRemove(e)
  expect(existsSync(cliLinkPath(e))).toBe(false)
  expect(existsSync(join(home, '.claude', 'skills', 'canvas-today'))).toBe(false)
  expect(existsSync(join(home, '.agents', 'skills', 'canvas-today'))).toBe(false)
  // 上一层是用户的，不动
  expect(existsSync(join(home, '.claude', 'skills'))).toBe(true)
})

it('CLAUDE_CONFIG_DIR 换了地方：用法说明跟着放', () => {
  const e2 = { home, claudeConfigDir: join(home, 'profile') }
  cliInstall(e2, source)
  expect(existsSync(join(home, 'profile', 'skills', 'canvas-today', 'SKILL.md'))).toBe(true)
})

it('~/.local/bin/canvas-today 是用户自己的文件：不动，报错', () => {
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  writeFileSync(cliLinkPath(e), 'mine')
  expect(cliState(e, source)).toMatchObject({ installed: false, elsewhere: cliLinkPath(e) })
  expect(() => cliInstall(e, source)).toThrow(/not a link/)
  expect(readFileSync(cliLinkPath(e), 'utf8')).toBe('mine')
  cliRemove(e)
  expect(lstatSync(cliLinkPath(e)).isFile()).toBe(true)
})

it('设置页：命令行工具那一行的权限、装上和移除；两个软件同一份 mcp.json', async () => {
  const dir = join(home, 'settings')
  writeMcpFile(dir, { on: true, clients: {} })
  const s = accessSettings({
    dir,
    env: () => e,
    launch: () => null,
    found: async () => ({ found: false }),
    cliSource: () => source,
    onPath: () => false,
    copy: () => undefined,
  })
  let v = await s.view()
  expect(v.cli).toMatchObject({ installed: false, level: 'read' })
  v = await s.setLevel('cli', 'read_write')
  expect(readMcpFile(dir).cli).toEqual({ level: 'read_write' })
  v = await s.cliInstall()
  expect(v.cli).toMatchObject({ installed: true, notOnPath: true, level: 'read_write' })
  v = await s.cliRemove()
  expect(v.cli.installed).toBe(false)
})
