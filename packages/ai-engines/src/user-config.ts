/**
 * 这台电脑上用户自己的 Claude Code（还有 Codex、Gemini、OpenCode，见 engineConfigStamp）配置（task-yt3kj，方案 1「画布笔记的 AI
 * 跟着这台电脑走」）：右栏起的命令行照常读这些，这里只算一个「戳」，让软件知道它们改没改：
 * - 垫好的底（claude-prime.ts 的 ClaudeBases）把垫底那一刻的规矩冻在会话里，戳算进底的 key，任何一个文件变了就重垫；
 * - 一段对话开始时记下戳，以后戳变了，问框上方出「配置已更改 · 新对话起生效」（正在进行的对话不强行换，和终端里一样）；
 * - Codex、Gemini、OpenCode 一个常驻进程管好几段对话，配置在进程起的时候读：开新对话时戳变了（又没有别的在答）就换一个进程（engines.ts）。
 *
 * 管哪些（照 Claude Code 文档 code.claude.com/docs/en/memory、settings、mcp、skills、sub-agents 写的位置）：
 * - 规矩：<配置目录>/CLAUDE.md 和 rules/**.md；工作目录和它上面每一层的 CLAUDE.md、CLAUDE.local.md、.claude/CLAUDE.md、AGENTS.md；
 *   工作目录 .claude/rules/**.md（库规则就在这里）。这些文件里的 @ 引用一层层往下找（Claude Code 最多跟四层，这里跟到五层），不写死文件名；
 * - 技能：<配置目录>/skills/<名字>/SKILL.md、工作目录 .claude/skills/<名字>/SKILL.md；
 * - 子 Agent：<配置目录>/agents/*.md、工作目录 .claude/agents/*.md；
 * - 设置：<配置目录>/settings.json、工作目录 .claude/settings.json、settings.local.json；
 * - MCP：工作目录 .mcp.json；~/.claude.json 里的 mcpServers 和这个工作目录那一项的 mcpServers。
 *
 * 开销：每次只 stat（修改时间和大小），几十个文件约 1 毫秒；文件内容只在它的修改时间或大小变了时读一次（找 @ 引用），
 * ~/.claude.json 每次启动 Claude Code 都会被它自己改写（次数、提示），所以只在它变了时读一次、只取 mcpServers 那两段算摘要。
 * 配置目录：CLAUDE_CONFIG_DIR，没有就是 ~/.claude（和 Claude Code 一样）
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import type { CliId } from './shared/sources'

export interface ConfigStamp {
  /** 全部文件合起来的摘要：变了就是有东西改了 */
  key: string
  /** 每个文件（绝对路径）→ 「修改时间:大小」或内容摘要；比两次的这张表看出改了哪几个 */
  files: Record<string, string>
}

const sigOf = (p: string): string | null => {
  try {
    const s = statSync(p)
    return s.isFile() ? `${Math.round(s.mtimeMs)}:${s.size}` : null
  } catch {
    return null
  }
}

const listDir = (p: string): string[] => {
  try {
    return readdirSync(p)
  } catch {
    return []
  }
}

/** 一个文件里的 @ 引用（代码块、行内代码里的不算，和 Claude Code 一样）；按文件和它的「修改时间:大小」记着，没变不再读 */
const importCache = new Map<string, { sig: string; refs: string[] }>()
export function importsOf(file: string, sig: string, home: string): string[] {
  const hit = importCache.get(file)
  if (hit && hit.sig === sig) return hit.refs
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const refs: string[] = []
  let fenced = false
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const plain = line.replace(/`[^`]*`/g, '')
    for (const m of plain.matchAll(/(?:^|\s)@((?:\\ |[^\s])+)/g)) {
      let ref = m[1]!.replace(/\\ /g, ' ').replace(/[),.;:，。；]+$/, '')
      if (!ref || ref.startsWith('@')) continue
      if (ref.startsWith('~/')) ref = join(home, ref.slice(2))
      refs.push(isAbsolute(ref) ? ref : resolve(dirname(file), ref))
    }
  }
  importCache.set(file, { sig, refs })
  return refs
}

/** md 文件夹下（含子文件夹）的全部 .md */
function mdUnder(dir: string, depth = 0, out: string[] = []): string[] {
  if (depth > 4) return out
  for (const n of listDir(dir)) {
    const p = join(dir, n)
    if (n.endsWith('.md')) out.push(p)
    else if (!n.startsWith('.')) {
      try {
        if (statSync(p).isDirectory()) mdUnder(p, depth + 1, out)
      } catch {
        // 断了的链接：不算
      }
    }
  }
  return out
}

/** ~/.claude.json 里和 MCP 有关的两段（用户级、这个工作目录那一项）的摘要；文件没变不再读 */
const jsonCache = new Map<string, { sig: string; cwd: string; digest: string }>()
function mcpDigest(file: string, sig: string, cwd: string): string {
  const hit = jsonCache.get(file)
  if (hit && hit.sig === sig && hit.cwd === cwd) return hit.digest
  let digest = 'unreadable'
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as { mcpServers?: unknown; projects?: Record<string, { mcpServers?: unknown }> }
    digest = createHash('sha256').update(JSON.stringify([j.mcpServers ?? null, j.projects?.[cwd]?.mcpServers ?? null])).digest('hex').slice(0, 16)
  } catch {
    // 写到一半、坏了：照「读不了」算，下次变了再读
  }
  jsonCache.set(file, { sig, cwd, digest })
  return digest
}

/** 收文件的那一套：stat 记「修改时间:大小」，规矩文件跟 @ 引用 */
function collector(home: string) {
  const files: Record<string, string> = {}
  const add = (p: string): string | null => {
    const s = sigOf(p)
    if (s) files[p] = s
    return s
  }
  const seen = new Set<string>()
  /** 规矩文件：一层层跟 @ 引用（Claude Code、Gemini 的 GEMINI.md 都认 @；Codex、OpenCode 不认，文件里没有 @ 就只是它自己） */
  const memory = (p: string, depth = 0) => {
    if (seen.has(p) || depth > 5) return
    seen.add(p)
    const s = add(p)
    if (s && p.endsWith('.md')) for (const ref of importsOf(p, s, home)) memory(ref, depth + 1)
  }
  /** 从工作目录往上每一层的这几个名字 */
  const upward = (cwd: string, names: string[]) => {
    for (let dir = resolve(cwd), i = 0; i < 40; i++) {
      for (const n of names) memory(join(dir, n), 0)
      const up = dirname(dir)
      if (up === dir) break
      dir = up
    }
  }
  /** 技能：<dir>/<名字>/SKILL.md */
  const skills = (dir: string) => {
    for (const n of listDir(dir)) add(join(dir, n, 'SKILL.md'))
  }
  /** 一层 .md（子 Agent、命令） */
  const mds = (dir: string) => {
    for (const n of listDir(dir)) if (n.endsWith('.md')) add(join(dir, n))
  }
  const stamp = (): ConfigStamp => {
    const key = createHash('sha256')
      .update(JSON.stringify(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))))
      .digest('hex')
      .slice(0, 24)
    return { key, files }
  }
  return { files, add, memory, upward, skills, mds, stamp }
}

/** 这台电脑上 Claude Code 在 cwd 里开一段对话会读的配置，算一个戳（见文件头） */
export function claudeConfigStamp(cwd: string, env: NodeJS.ProcessEnv = process.env): ConfigStamp {
  const home = env.HOME || homedir()
  const conf = env.CLAUDE_CONFIG_DIR || join(home, '.claude')
  const c = collector(home)
  // 规矩：一层层跟 @ 引用
  c.memory(join(conf, 'CLAUDE.md'))
  for (const p of mdUnder(join(conf, 'rules'))) c.memory(p)
  c.upward(cwd, ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', 'AGENTS.md'])
  for (const p of mdUnder(join(cwd, '.claude', 'rules'))) c.memory(p)
  // 技能、子 Agent、命令
  for (const root of [conf, join(cwd, '.claude')]) {
    c.skills(join(root, 'skills'))
    c.mds(join(root, 'agents'))
    c.mds(join(root, 'commands'))
  }
  // 设置、MCP
  c.add(join(conf, 'settings.json'))
  c.add(join(cwd, '.claude', 'settings.json'))
  c.add(join(cwd, '.claude', 'settings.local.json'))
  c.add(join(cwd, '.mcp.json'))
  const global = env.CLAUDE_CONFIG_DIR ? join(conf, '.claude.json') : join(home, '.claude.json')
  const gs = sigOf(global)
  if (gs) c.files[global] = mcpDigest(global, gs, resolve(cwd))
  return c.stamp()
}

/**
 * 别的三家在 cwd 里开一段对话会读的配置（照各家文档写的位置，2026-12 核）；库规则（.claude/rules/canvas-notes.md）三家都读不到，
 * 画布笔记每问放进系统提示，也算进来（改了它，新对话起用新的）：
 * - Codex（developers.openai.com/codex）：$CODEX_HOME（默认 ~/.codex）的 config.toml、AGENTS.md、AGENTS.override.md、skills、prompts；
 *   工作目录往上每层的 AGENTS.md、AGENTS.override.md；工作目录 .codex/config.toml；~/.agents/skills、工作目录 .agents/skills；
 * - Gemini CLI（geminicli.com/docs）：~/.gemini 的 settings.json、GEMINI.md（跟 @ 引用）、commands、extensions；
 *   工作目录往上每层的 GEMINI.md；工作目录 .gemini/settings.json；
 * - OpenCode（opencode.ai/docs）：$XDG_CONFIG_HOME/opencode（默认 ~/.config/opencode）的 opencode.json(c)、AGENTS.md、agent(s)、
 *   command(s)、skill(s)；没有全局 AGENTS.md 时读 ~/.claude/CLAUDE.md；工作目录往上每层的 AGENTS.md、CLAUDE.md；工作目录 opencode.json(c)、.opencode 下同样几样
 */
export function engineConfigStamp(engine: CliId, cwd: string, env: NodeJS.ProcessEnv = process.env): ConfigStamp {
  if (engine === 'claude') return claudeConfigStamp(cwd, env)
  const home = env.HOME || homedir()
  const c = collector(home)
  c.add(join(cwd, '.claude', 'rules', 'canvas-notes.md'))
  if (engine === 'codex') {
    const conf = env.CODEX_HOME || join(home, '.codex')
    for (const n of ['config.toml', 'AGENTS.md', 'AGENTS.override.md']) c.memory(join(conf, n))
    c.skills(join(conf, 'skills'))
    c.mds(join(conf, 'prompts'))
    c.upward(cwd, ['AGENTS.md', 'AGENTS.override.md'])
    c.add(join(cwd, '.codex', 'config.toml'))
    c.skills(join(home, '.agents', 'skills'))
    c.skills(join(cwd, '.agents', 'skills'))
  } else if (engine === 'gemini') {
    const conf = join(home, '.gemini')
    c.add(join(conf, 'antigravity-cli', 'settings.json'))
    c.add(join(conf, 'settings.json'))
    c.memory(join(conf, 'GEMINI.md'))
    c.skills(join(conf, 'antigravity', 'skills'))
    c.skills(join(home, '.agents', 'skills'))
    for (const n of listDir(join(conf, 'commands'))) c.add(join(conf, 'commands', n))
    for (const n of listDir(join(conf, 'extensions'))) c.add(join(conf, 'extensions', n, 'gemini-extension.json'))
    c.upward(cwd, ['GEMINI.md'])
    c.add(join(cwd, '.gemini', 'settings.json'))
  } else {
    const conf = join(env.XDG_CONFIG_HOME || join(home, '.config'), 'opencode')
    const own = (root: string) => {
      for (const n of ['opencode.json', 'opencode.jsonc']) c.add(join(root, n))
      for (const d of ['agent', 'agents', 'command', 'commands']) c.mds(join(root, d))
      for (const d of ['skill', 'skills']) c.skills(join(root, d))
    }
    own(conf)
    if (!sigOf(join(conf, 'AGENTS.md'))) c.memory(join(env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'CLAUDE.md'))
    c.memory(join(conf, 'AGENTS.md'))
    if (env.OPENCODE_CONFIG) c.add(env.OPENCODE_CONFIG)
    c.upward(cwd, ['AGENTS.md', 'CLAUDE.md'])
    own(cwd)
    own(join(cwd, '.opencode'))
  }
  return c.stamp()
}

/** 两次戳之间改了、加了、拿掉了哪几个文件 */
export function stampChanged(before: ConfigStamp['files'], now: ConfigStamp['files']): string[] {
  const out = new Set<string>()
  for (const [p, s] of Object.entries(now)) if (before[p] !== s) out.add(p)
  for (const p of Object.keys(before)) if (!(p in now)) out.add(p)
  return [...out].sort()
}
