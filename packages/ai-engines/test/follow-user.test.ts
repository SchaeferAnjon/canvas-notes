// 跟着这台电脑走（task-yt3kj）：起 Claude Code 的参数不挡用户的配置；配置戳跟着规矩（连同 @ 引用的）、库规则、技能、子 Agent、设置、MCP 变
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync, utimesSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { acpEngine, claudeArgs, claudeSig, codexEngine, type Engine, geminiArgs, PERMISSION_TOOL } from '../src/engines'
import { claudeConfigStamp, engineConfigStamp, stampChanged } from '../src/user-config'
import { claudeEnv } from '../src/claude-proc'
import { claudeNeedsPrime } from '../src/claude-prime'
import { CLAUDE_DEFAULT, convPick, fitPick, INITIAL_PREFS, modelsOf, pickLabel, pickReq } from '../src/shared/features'

const mcp = { url: 'http://127.0.0.1:9/mcp', token: 't', tools: ['notes_list', PERMISSION_TOOL] }
const at = (a: string[], f: string) => a[a.indexOf(f) + 1]

describe('跟着这台电脑走：Claude Code 的参数', () => {
  it('全能模式：不传 --setting-sources、--strict-mcp-config、--permission-mode、--disallowedTools AskUserQuestion；系统提示附加；我们的 MCP 加进去，要点头的交给 permission_prompt', () => {
    const a = claudeArgs({ system: '附加的', omni: true, mcp, userConfig: true }, undefined, '/tmp/mcp.json', '{"hooks":{}}')
    for (const f of ['--setting-sources', '--setting-sources=', '--strict-mcp-config', '--permission-mode', '--disallowedTools', '--system-prompt', '--model', '--effort']) expect(a).not.toContain(f)
    expect(a.join(' ')).not.toContain('AskUserQuestion')
    expect(at(a, '--append-system-prompt')).toBe('附加的')
    expect(at(a, '--mcp-config')).toBe('/tmp/mcp.json')
    expect(at(a, '--permission-prompt-tool')).toBe(`mcp__canvas__${PERMISSION_TOOL}`)
    expect(at(a, '--settings')).toBe('{"hooks":{}}')
  })
  it('选了模型和档才传', () => {
    const a = claudeArgs({ system: 'x', omni: true, mcp, userConfig: true, model: 'sonnet', effort: 'xhigh' }, 'sess', '/tmp/mcp.json')
    expect(at(a, '--model')).toBe('sonnet')
    expect(at(a, '--effort')).toBe('xhigh')
    expect(at(a, '--resume')).toBe('sess')
  })
  it('全能模式关着（用户在画布笔记里点的「只在库里动手」）：系统提示也是附加；规矩、技能照读（不传 --setting-sources），MCP 只接我们的、只读工具加技能', () => {
    const a = claudeArgs({ system: '附加的', omni: false, mcp, userConfig: true }, undefined, '/tmp/mcp.json')
    expect(a).not.toContain('--system-prompt')
    expect(a.some((x) => x.startsWith('--setting-sources'))).toBe(false)
    expect(at(a, '--append-system-prompt')).toBe('附加的')
    expect(at(a, '--permission-mode')).toBe('dontAsk')
    expect(at(a, '--tools')).toBe('Read,Glob,Grep,Skill')
    expect(at(a, '--allowedTools')).toBe('mcp__canvas__notes_list')
    expect(a).toContain('--strict-mcp-config')
  })
  it('不跟着走（软件自己的活、ParaRead、测试用真家目录）照旧隔离', () => {
    const a = claudeArgs({ system: 'x', omni: true, mcp }, undefined, '/tmp/mcp.json')
    expect(a).toContain('--setting-sources=')
    expect(a).toContain('--strict-mcp-config')
    expect(at(a, '--permission-mode')).toBe('bypassPermissions')
  })
  it('跟着走和不跟着走不进同一个常驻进程；环境变量不关自动记忆、带 CN_HOST', () => {
    expect(claudeSig({ omni: true, mcp, userConfig: true })).not.toBe(claudeSig({ omni: true, mcp }))
    expect(claudeEnv({ userConfig: true })).toEqual({ CN_HOST: 'canvas-notes' })
    expect(claudeEnv({})).toEqual({ CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' })
  })
  it('Gemini（agy acp）：omni 传 --dangerously-skip-permissions，ask / locked 走默认权限（不传 --dangerously-skip-permissions）', () => {
    expect(geminiArgs('ask')).toEqual(['acp'])
    expect(geminiArgs('locked')).toEqual(['acp'])
    expect(geminiArgs('omni')).toEqual(['acp', '--dangerously-skip-permissions'])
  })
})

describe('没选模型、档：用 Claude Code 自己的默认（task-yt3kj 第 2 件）', () => {
  const models = modelsOf('claude')
  it('跟着走（own）：模型写成空串、不带档；问框和回答头写「默认」；交给主进程的是空串', () => {
    const p = fitPick('claude', models, {}, { own: true })
    expect(p).toEqual({ engine: 'claude', model: '' })
    expect(pickLabel(p, models)).toBe('Claude Code · 默认')
    // init 里报的完整型号写成叫法（回答头）
    expect(pickLabel({ engine: 'claude', model: 'claude-haiku-5-5' }, models)).toBe('Claude Code · Haiku 5.5')
    expect(pickLabel({ engine: 'claude', model: 'claude-opus-5-5[1m]' }, [])).toBe('Claude Code · Opus 5.5 (1M)')
    expect(pickLabel({ engine: 'claude', model: 'fable-x' }, [])).toBe('Claude Code · fable-x')
    expect(pickReq(p)).toEqual({ model: '' })
    // 选了的照旧
    expect(fitPick('claude', models, { model: 'sonnet', effort: 'low' }, { own: true })).toEqual({ engine: 'claude', model: 'sonnet', effort: 'low' })
    // 只选了档
    expect(fitPick('claude', models, { effort: 'max' }, { own: true })).toEqual({ engine: 'claude', model: '', effort: 'max' })
  })
  it('不跟着走（ParaRead、测试用真家目录）：照旧 Opus 5.5 · High；默认那家不再存死 Opus', () => {
    expect(fitPick('claude', models, {})).toEqual({ engine: 'claude', model: CLAUDE_DEFAULT, effort: 'high' })
    expect(INITIAL_PREFS.default).toEqual({ engine: 'claude' })
    expect(pickLabel(fitPick('claude', models, {}), models)).toBe('Claude Code · Opus 5.5 · High')
  })
  it('输入框：宿主说跟着走（follow）才用 Claude Code 的默认；别家不受影响', () => {
    const engines = [{ id: 'claude', models }] as never
    expect(convPick(engines, { engine: 'claude', model: '' }, null, true)).toEqual({ engine: 'claude', model: '' })
    expect(convPick(engines, { engine: 'claude' }, null, false).model).toBe(CLAUDE_DEFAULT)
    expect(fitPick('codex', modelsOf('codex'), {}, { own: true })).toEqual({ engine: 'codex', effort: 'high' })
  })
  it('没传模型：不传 --model；先垫一句照没写名字的规矩（照垫），只有 Opus 和没写名字的垫', () => {
    const a = claudeArgs({ system: 'x', omni: true, mcp, userConfig: true }, undefined, '/tmp/mcp.json')
    expect(a).not.toContain('--model')
    // 软件自己的活跟着「默认」：空串也不传
    expect(claudeArgs({ system: 'x', model: '' })).not.toContain('--model')
    expect(at(claudeArgs({ system: 'x' }), '--model')).toBe('claude-opus-5-5')
    expect(claudeNeedsPrime('')).toBe(true)
    expect(claudeNeedsPrime(undefined)).toBe(true)
    expect(claudeNeedsPrime('claude-opus-5-5')).toBe(true)
    expect(claudeNeedsPrime('sonnet')).toBe(false)
    expect(claudeNeedsPrime('claude-haiku-5-5')).toBe(false)
  })
  it('跟着走时换了模型另起进程（常驻进程起的时候定了有没有 --model）', () => {
    expect(claudeSig({ omni: true, mcp, userConfig: true })).not.toBe(claudeSig({ omni: true, mcp, userConfig: true, model: 'sonnet' }))
    expect(claudeSig({ omni: true, mcp })).toBe(claudeSig({ omni: true, mcp, model: 'sonnet' } as never))
  })
})

describe('配置戳', () => {
  function world() {
    const home = mkdtempSync(join(tmpdir(), 'cn-stamp-home-'))
    const vault = mkdtempSync(join(tmpdir(), 'cn-stamp-vault-'))
    const conf = join(home, '.claude')
    const rules = join(home, '.agents', 'rules')
    mkdirSync(join(conf, 'skills', 'lab'), { recursive: true })
    mkdirSync(join(conf, 'agents'), { recursive: true })
    mkdirSync(rules, { recursive: true })
    mkdirSync(join(vault, '.claude', 'rules'), { recursive: true })
    mkdirSync(join(vault, '.claude', 'skills', 'vault-skill'), { recursive: true })
    writeFileSync(join(conf, 'CLAUDE.md'), '# 我的规矩\n\n@~/.agents/rules/GLOBAL.md\n`@不算.md`\n')
    writeFileSync(join(rules, 'GLOBAL.md'), '全局一\n@SOUL.md\n')
    writeFileSync(join(rules, 'SOUL.md'), '说话方式\n')
    writeFileSync(join(conf, 'skills', 'lab', 'SKILL.md'), '---\nname: lab\n---\n')
    writeFileSync(join(conf, 'agents', 'teaching-master.md'), '---\nname: teaching-master\n---\n')
    writeFileSync(join(conf, 'settings.json'), '{}')
    writeFileSync(join(home, '.claude.json'), JSON.stringify({ numStartups: 1, mcpServers: { dispatch: { command: 'x' } } }))
    writeFileSync(join(vault, '.claude', 'rules', 'canvas-notes.md'), '库规则\n')
    writeFileSync(join(vault, '.claude', 'skills', 'vault-skill', 'SKILL.md'), '---\nname: vault-skill\n---\n')
    return { home, vault, conf, rules, env: { HOME: home } as NodeJS.ProcessEnv }
  }
  const later = (p: string) => {
    const t = new Date(Date.now() + 5000)
    utimesSync(p, t, t)
  }

  it('@ 引用一层层找到（不写死文件名），代码里的 @ 不算', () => {
    const w = world()
    const s = claudeConfigStamp(w.vault, w.env)
    expect(Object.keys(s.files)).toEqual(expect.arrayContaining([join(w.conf, 'CLAUDE.md'), join(w.rules, 'GLOBAL.md'), join(w.rules, 'SOUL.md'), join(w.vault, '.claude/rules/canvas-notes.md'), join(w.conf, 'skills/lab/SKILL.md'), join(w.vault, '.claude/skills/vault-skill/SKILL.md'), join(w.conf, 'agents/teaching-master.md'), join(w.conf, 'settings.json'), join(w.home, '.claude.json')]))
    expect(Object.keys(s.files).some((p) => p.includes('不算'))).toBe(false)
  })
  it('改 @ 引用的 GLOBAL.md、库规则、技能、子 Agent：戳变，说得出是哪个文件', () => {
    const w = world()
    for (const f of [join(w.rules, 'GLOBAL.md'), join(w.vault, '.claude/rules/canvas-notes.md'), join(w.conf, 'skills/lab/SKILL.md'), join(w.conf, 'agents/teaching-master.md')]) {
      const a = claudeConfigStamp(w.vault, w.env)
      appendFileSync(f, '改了一行\n')
      later(f)
      const b = claudeConfigStamp(w.vault, w.env)
      expect(b.key).not.toBe(a.key)
      expect(stampChanged(a.files, b.files)).toEqual([f])
    }
  })
  it('新加一个技能也算；~/.claude.json 只看 MCP 那两段（启动次数这种变了不算）', () => {
    const w = world()
    const a = claudeConfigStamp(w.vault, w.env)
    writeFileSync(join(w.home, '.claude.json'), JSON.stringify({ numStartups: 2, mcpServers: { dispatch: { command: 'x' } } }))
    later(join(w.home, '.claude.json'))
    expect(claudeConfigStamp(w.vault, w.env).key).toBe(a.key)
    writeFileSync(join(w.home, '.claude.json'), JSON.stringify({ numStartups: 3, mcpServers: { dispatch: { command: 'x' }, atrium: { command: 'y' } } }))
    later(join(w.home, '.claude.json'))
    expect(claudeConfigStamp(w.vault, w.env).key).not.toBe(a.key)
    const b = claudeConfigStamp(w.vault, w.env)
    mkdirSync(join(w.conf, 'skills', 'new'))
    writeFileSync(join(w.conf, 'skills', 'new', 'SKILL.md'), 'x')
    expect(stampChanged(b.files, claudeConfigStamp(w.vault, w.env).files)).toEqual([join(w.conf, 'skills/new/SKILL.md')])
  })
  it('技能、子 Agent 是指向别处的链接（这台电脑上就是这样）：改链接那头的文件也算', () => {
    const w = world()
    const pool = mkdtempSync(join(tmpdir(), 'cn-stamp-pool-'))
    mkdirSync(join(pool, 'designer'))
    writeFileSync(join(pool, 'designer', 'SKILL.md'), 'x')
    symlinkSync(join(pool, 'designer'), join(w.conf, 'skills', 'designer'))
    const a = claudeConfigStamp(w.vault, w.env)
    writeFileSync(join(pool, 'designer', 'SKILL.md'), 'xy')
    expect(claudeConfigStamp(w.vault, w.env).key).not.toBe(a.key)
  })
})

describe('Codex、Gemini、OpenCode 的配置戳（各读各的配置，库规则三家都算）', () => {
  function world() {
    const home = mkdtempSync(join(tmpdir(), 'cn-stamp3-home-'))
    const vault = mkdtempSync(join(tmpdir(), 'cn-stamp3-vault-'))
    const put = (abs: string, text: string) => {
      mkdirSync(join(abs, '..'), { recursive: true })
      writeFileSync(abs, text)
    }
    put(join(home, '.codex/config.toml'), '[mcp_servers.dispatch]\ncommand = "x"\n')
    put(join(home, '.codex/AGENTS.md'), '全局一\n')
    put(join(home, '.codex/skills/lab/SKILL.md'), 'x')
    put(join(home, '.gemini/settings.json'), '{}')
    put(join(home, '.gemini/GEMINI.md'), '# 我的\n@./rules/SOUL.md\n')
    put(join(home, '.gemini/rules/SOUL.md'), '说话方式\n')
    put(join(home, '.config/opencode/opencode.json'), '{}')
    put(join(home, '.config/opencode/AGENTS.md'), '全局\n')
    put(join(home, '.config/opencode/agent/review.md'), 'x')
    put(join(vault, '.claude/rules/canvas-notes.md'), '库规则\n')
    put(join(vault, 'AGENTS.md'), '库里的\n')
    return { home, vault, env: { HOME: home } as NodeJS.ProcessEnv }
  }
  const touch = (f: string) => {
    appendFileSync(f, '改了一行\n')
    const t = new Date(Date.now() + 5000)
    utimesSync(f, t, t)
  }
  it('每家只看自己的文件：改 ~/.codex/AGENTS.md 只动 Codex 的戳；GEMINI.md 的 @ 引用也跟；OpenCode 的子 Agent；库规则三家都动', () => {
    const w = world()
    const all = () => ({ codex: engineConfigStamp('codex', w.vault, w.env), gemini: engineConfigStamp('gemini', w.vault, w.env), opencode: engineConfigStamp('opencode', w.vault, w.env) })
    const a = all()
    expect(Object.keys(a.gemini.files)).toContain(join(w.home, '.gemini/rules/SOUL.md'))
    expect(Object.keys(a.codex.files)).toEqual(expect.arrayContaining([join(w.home, '.codex/config.toml'), join(w.home, '.codex/skills/lab/SKILL.md'), join(w.vault, 'AGENTS.md')]))
    touch(join(w.home, '.codex/AGENTS.md'))
    const b = all()
    expect(stampChanged(a.codex.files, b.codex.files)).toEqual([join(w.home, '.codex/AGENTS.md')])
    expect(b.gemini.key).toBe(a.gemini.key)
    expect(b.opencode.key).toBe(a.opencode.key)
    touch(join(w.home, '.gemini/rules/SOUL.md'))
    touch(join(w.home, '.config/opencode/agent/review.md'))
    const c = all()
    expect(stampChanged(b.gemini.files, c.gemini.files)).toEqual([join(w.home, '.gemini/rules/SOUL.md')])
    expect(stampChanged(b.opencode.files, c.opencode.files)).toEqual([join(w.home, '.config/opencode/agent/review.md')])
    touch(join(w.vault, '.claude/rules/canvas-notes.md'))
    const d = all()
    for (const k of ['codex', 'gemini', 'opencode'] as const) expect(stampChanged(c[k].files, d[k].files)).toEqual([join(w.vault, '.claude/rules/canvas-notes.md')])
  })
  it('OpenCode 没有全局 AGENTS.md 时读 ~/.claude/CLAUDE.md（它自己的规矩），改了也算', () => {
    const w = world()
    mkdirSync(join(w.home, '.claude'), { recursive: true })
    writeFileSync(join(w.home, '.claude/CLAUDE.md'), 'x')
    expect(Object.keys(engineConfigStamp('opencode', w.vault, w.env).files)).not.toContain(join(w.home, '.claude/CLAUDE.md'))
    appendFileSync(join(w.home, '.config/opencode/AGENTS.md'), '')
    const fs = engineConfigStamp('opencode', w.vault, { HOME: w.home, XDG_CONFIG_HOME: join(w.home, 'nowhere') })
    expect(Object.keys(fs.files)).toContain(join(w.home, '.claude/CLAUDE.md'))
  })
})

describe('Codex、Gemini、OpenCode：改了配置，新对话换进程用上新的，正在进行的对话不打断', () => {
  const fixture = (name: string) => join(__dirname, 'fixtures', name)
  const opened: Engine[] = []
  const saved = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME }
  const home = mkdtempSync(join(tmpdir(), 'cn-restart-home-'))
  const cwd = mkdtempSync(join(tmpdir(), 'cn-restart-vault-'))
  process.env.HOME = home
  delete process.env.CODEX_HOME
  delete process.env.XDG_CONFIG_HOME
  afterAll(() => {
    for (const e of opened) e.dispose?.()
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]
    else process.env[k] = v
  })
  const edit = (rel: string) => {
    mkdirSync(join(home, rel, '..'), { recursive: true })
    appendFileSync(join(home, rel), '规矩：改了一行\n')
    const t = new Date(Date.now() + Math.random() * 1e6)
    utimesSync(join(home, rel), t, t)
  }
  const ask = (e: Engine, session?: string) => e.run({ prompt: '用户说：\n你好', system: '系统', cwd, ...(session ? { session } : {}), userConfig: true, signal: new AbortController().signal, onText: () => undefined })

  it('Codex：没改时新对话进同一个进程（th2）；改了 ~/.codex/AGENTS.md 新对话换进程（又从 th1 起）；接着旧线程问不换进程', async () => {
    edit('.codex/AGENTS.md')
    const e = codexEngine(process.execPath, [fixture('fake-codex.mjs')])
    opened.push(e)
    expect((await ask(e)).session).toBe('th1')
    expect((await ask(e)).session).toBe('th2')
    edit('.codex/AGENTS.md')
    // 接着旧对话：不换进程（线程还在手上，不用 resume）
    expect((await ask(e, 'th2')).session).toBe('th2')
    expect((await ask(e, 'th2')).session).toBe('th2')
    // 新对话：换了进程
    expect((await ask(e)).session).toBe('th1')
    // 再开新对话、没再改：还是这个进程
    expect((await ask(e)).session).toBe('th2')
  })

  for (const id of ['gemini', 'opencode'] as const) {
    it(`${id}：没改时新对话进同一个进程；改了它的规矩文件新对话换进程；接着旧会话问不换`, async () => {
      const rel = id === 'gemini' ? '.gemini/GEMINI.md' : '.config/opencode/AGENTS.md'
      edit(rel)
      const e = acpEngine({ id, command: process.execPath, args: () => [fixture('fake-acp.mjs')], loginHint: '去登录' })
      opened.push(e)
      expect((await ask(e)).session).toBe('s1')
      expect((await ask(e)).session).toBe('s2')
      edit(rel)
      expect((await ask(e, 's2')).session).toBe('s2')
      expect((await ask(e)).session).toBe('s1')
    })
  }
})
