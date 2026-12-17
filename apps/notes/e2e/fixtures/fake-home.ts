// 临时家目录里的假 Claude Code（task-yt3kj 写的，画布今日的 t30-ai-ask 也用）：一份假的用户配置，和照着它回答的假命令行
// （packages/ai-engines/test/fixtures/fake-cli.mjs）。和真配置隔离：HOME、CLAUDE_CONFIG_DIR 都指到这里，不联网、不花钱。
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const FAKE = join(__dirname, '../../../../packages/ai-engines/test/fixtures/fake-cli.mjs')

/** 临时家目录：假的 claude（记下参数、环境变量的名字）和一份假的 Claude Code 用户配置 */
export function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), 'cn-e2e-home-'))
  const state = join(home, 'fake-state')
  mkdirSync(state)
  const bin = join(home, '.local/bin/claude')
  mkdirSync(dirname(bin), { recursive: true })
  // 环境变量只记名字（cut 掉等号后面的值）
  writeFileSync(bin, `#!/bin/sh\nenv | cut -d= -f1 | sort > "${state}/env-$$.txt"\nexec "${process.execPath}" "${FAKE}" claude "$@"\n`)
  chmodSync(bin, 0o755)
  writeFileSync(join(state, 'claude.json'), JSON.stringify({ version: '2.1.346' }))
  // Codex（测别的几家也照同一原则）：假的 app-server，回答里写线程号和系统提示
  writeFileSync(join(home, '.local/bin/codex'), `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" codex "$@"\n`)
  chmodSync(join(home, '.local/bin/codex'), 0o755)
  writeFileSync(join(state, 'codex.json'), JSON.stringify({}))
  const put = (rel: string, text: string) => {
    mkdirSync(dirname(join(home, rel)), { recursive: true })
    writeFileSync(join(home, rel), text)
  }
  put('.claude/CLAUDE.md', '# 我的规矩\n\n@~/.agents/rules/GLOBAL.md\n')
  put('.agents/rules/GLOBAL.md', '规矩：先出方案再动手 v1\n')
  put('.claude/skills/lab-courseware/SKILL.md', '---\nname: lab-courseware\ndescription: 做实验课件\n---\n')
  put('.claude/agents/teaching-master.md', '---\nname: teaching-master\ndescription: 讲解大师\n---\n')
  put('.claude/settings.json', '{}\n')
  put('.claude.json', JSON.stringify({ mcpServers: { dispatch: { command: 'true' } } }))
  put('.codex/AGENTS.md', '规矩：Codex 的 v1\n')
  // CLAUDE_CONFIG_DIR 也指到假家目录里（从别的 Claude Code 会话里起测试时环境里带着真的那一个）
  const env = { HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), ZDOTDIR: home, SHELL: '/bin/zsh', PATH: '/usr/bin:/bin', CN_REAL_FIND: '1', CN_CLI_HOME_ONLY: '1', FAKE_CLI_STATE: state, CN_AI_FAKE: '' }
  const log = () => (existsSync(join(state, 'claude.log')) ? readFileSync(join(state, 'claude.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : [])
  // 问话的那几次（垫底的带 --session-id；查命令行认不认参数的那几次系统提示是 x，都不算）
  const asks = () => log().filter((a) => a.includes('-p') && !a.includes('--session-id') && a[a.indexOf('--append-system-prompt') + 1] !== 'x' && a[a.indexOf('--system-prompt') + 1] !== 'x')
  /** 每一问交给 claude 的全文（提示词在内），先问的在前 */
  const said = () => (existsSync(join(state, 'claude.said.log')) ? readFileSync(join(state, 'claude.said.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string) : [])
  /** 点头以后真做了的那几步 */
  const did = () => (existsSync(join(state, 'claude.done.log')) ? readFileSync(join(state, 'claude.done.log'), 'utf8').trim().split('\n') : [])
  const primes = () => log().filter((a) => a.includes('--session-id'))
  const envs = () => readdirSync(state).filter((f) => f.startsWith('env-')).map((f) => readFileSync(join(state, f), 'utf8').split('\n'))
  /** 改一个文件，修改时间往后挪一点（同一毫秒里改两次也看得出） */
  const edit = (abs: string, line: string) => {
    appendFileSync(abs, line)
    const t = new Date(Date.now() + 2000)
    utimesSync(abs, t, t)
  }
  return { home, env, log, asks, said, did, primes, envs, edit, done: () => rmSync(home, { recursive: true, force: true }) }
}
