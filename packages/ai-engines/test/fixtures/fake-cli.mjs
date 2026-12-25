// 假的 AI 命令行（task-m55m7）：一个脚本演 claude、codex、gemini、opencode 四家，测拉模型、读版本、自查、更新，不联网、不花钱。
// 用法：node fake-cli.mjs <claude|codex|gemini|opencode> 参数…（e2e 在临时家目录的 ~/.local/bin 放一个 sh 包一层）。
// 状态在 FAKE_CLI_STATE 目录的 <家>.json 里，测试中途改它就是「命令行换了」：
//   version 版本；unknown 不认的参数（claude 照 commander 的原话报 unknown option）；models 模型列表；
//   update 跑「更新」时：{ to: 新版本, then: 换完以后改哪些字段, fail: 失败时的原话 }；missing 没有了的 app-server 方法（codex）
//   loggedIn: false 演没登录（claude，首次问AI引导登录）：-p 照 2.1.332 的原话回「Not logged in · Please run /login」，
//   auth status 报 loggedIn false；auth login 照真的调 $BROWSER 开授权页，loginMs 后（默认 300）记成登好了；loginFail 登录失败的原话
// 每次被调都在 <家>.log 里记一行参数（测试看软件真跑了什么）；claude 收到的每一问的全文记在 claude.said.log（一行一个 JSON 字符串），
// 点头以后真做了的那一步记在 claude.done.log（task-hamet：点「拒绝」时这里不该多一行）。
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fakeAgents } from './fake-claude-agents.mjs'
import { answerPrime, isPrime } from './fake-prime.mjs'

const [name, ...argv] = process.argv.slice(2)
const dir = process.env.FAKE_CLI_STATE
const file = dir ? join(dir, `${name}.json`) : null
const state = (() => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
})()
const version = state.version ?? { claude: '2.1.330', codex: '0.163.0', gemini: '1.6.3', opencode: '1.19.3' }[name]
if (dir) appendFileSync(join(dir, `${name}.log`), JSON.stringify(argv) + '\n')
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n')
const say = (s) => process.stdout.write(s + '\n')
/** 报错退出：写完再退（管道是异步的，直接 process.exit 会丢字）；调的地方 return 它 */
const fail = (s, code = 1) => {
  process.stderr.write(s + '\n')
  process.exitCode = code
}

function update() {
  const u = state.update ?? {}
  if (u.fail) return fail(u.fail)
  const to = u.to ?? version
  writeFileSync(file, JSON.stringify({ ...state, ...(u.then ?? {}), version: to, update: {} }))
  say(to === version ? `${name} is up to date (${version})` : `Successfully updated from ${version} to version ${to}`)
}

// ---------------------------------------------------------------- claude
const CLAUDE_FLAGS = ['-p, --print', '--output-format <format>', '--input-format <format>', '--verbose', '--include-partial-messages', '--model <model>', '--append-system-prompt <prompt>', '--system-prompt <prompt>', '--setting-sources <sources>', '--settings <file-or-json>', '--strict-mcp-config', '--permission-mode <mode>', '--permission-prompt-tool <tool>', '--disallowedTools, --disallowed-tools <tools...>', '--allowedTools, --allowed-tools <tools...>', '--mcp-config <configs...>', '--tools <tools...>', '--no-session-persistence', '--effort <level>', '-r, --resume [value]', '--fork-session', '-v, --version', '-h, --help']
const MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan']
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']
const CLAUDE_MODELS = [
  { value: 'default', resolvedModel: 'claude-opus-9', displayName: 'Default (recommended)', description: 'Opus 9', supportsEffort: true, supportedEffortLevels: LEVELS },
  { value: 'opus', resolvedModel: 'claude-opus-9', displayName: 'Opus 9', description: 'For complex work', supportsEffort: true, supportedEffortLevels: LEVELS },
  { value: 'sonnet', resolvedModel: 'claude-sonnet-9', displayName: 'Sonnet 9', description: 'Efficient', supportsEffort: true, supportedEffortLevels: LEVELS },
  { value: 'haiku', resolvedModel: 'claude-haiku-9', displayName: 'Haiku 9', description: 'Fastest', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high'] },
]

function claude() {
  if (argv[0] === '--version' || argv[0] === '-v') return say(`${version} (Claude Code)`)
  if (argv[0] === '--help' || argv[0] === '-h') {
    const unknown = new Set(state.unknown ?? [])
    say('Usage: claude [options] [command] [prompt]\n\nOptions:')
    for (const f of CLAUDE_FLAGS) if (!f.split(/[ ,]+/).some((x) => unknown.has(x))) say(`  ${f}`)
    say('\nCommands:\n  update|upgrade   Check for updates and install if available')
    return
  }
  if (argv[0] === 'update' || argv[0] === 'upgrade') return update()
  if (argv[0] === 'auth') return claudeAuth()
  // commander 先认参数：不认的、值不对的直接报，和真的一样
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const flag = a.split('=')[0]
    if ((state.unknown ?? []).includes(flag)) return fail(`error: unknown option '${flag}'`)
    if (flag === '--permission-mode' && !MODES.includes(argv[i + 1])) return fail(`error: option '--permission-mode <mode>' argument '${argv[i + 1]}' is invalid. Allowed choices are ${MODES.join(', ')}.`)
  }
  const flagOf = (n) => {
    const i = argv.indexOf(n)
    return i === -1 ? undefined : argv[i + 1]
  }
  const effort = flagOf('--effort')
  if (effort && !LEVELS.includes(effort)) process.stderr.write(`Warning: Unknown --effort value '${effort}' — ignoring it and using the default effort. Valid values: ${LEVELS.join(', ')}.\n`)
  // 没给 --model：照真的 Claude Code 用「账户的默认模型」，init 里报出来（state.defaultModel，不给是 Sonnet 5.5；测回答头写实际的，task-yt3kj）
  const model = flagOf('--model') ?? state.defaultModel ?? 'claude-sonnet-5-5'
  const session = flagOf('--resume') ?? `fake-${process.pid}`
  // 照 Claude Code 的规矩看得到用户的哪些配置（task-yt3kj）：带 --setting-sources= 时都看不到；--strict-mcp-config 时只有给的 MCP
  const seen = (() => {
    const src = argv.find((a) => a.startsWith('--setting-sources'))
    const list = src === undefined ? ['user', 'project', 'local'] : (src.includes('=') ? src.split('=')[1] : flagOf('--setting-sources') ?? '').split(',').filter(Boolean)
    const home = process.env.HOME ?? ''
    const conf = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude')
    const names = (dir, md) => (existsSync(dir) ? readdirSync(dir).filter((n) => !n.startsWith('.') && (!md || n.endsWith('.md'))).map((n) => n.replace(/\.md$/, '')).sort() : [])
    const rules = []
    const chain = (f, depth = 0) => {
      if (depth > 5 || !existsSync(f)) return
      const text = readFileSync(f, 'utf8')
      for (const line of text.split('\n')) {
        if (/^规矩[:：]/.test(line)) rules.push(line)
        const m = /(?:^|\s)@(\S+)/.exec(line)
        if (m && !line.trim().startsWith('`')) chain(m[1].startsWith('~/') ? join(home, m[1].slice(2)) : isAbsolute(m[1]) ? m[1] : resolve(dirname(f), m[1]), depth + 1)
      }
    }
    const user = list.includes('user')
    const project = list.includes('project')
    if (user) chain(join(conf, 'CLAUDE.md'))
    if (project) for (const n of names(join(process.cwd(), '.claude', 'rules'), true)) chain(join(process.cwd(), '.claude', 'rules', `${n}.md`))
    const skills = [...(user ? names(join(conf, 'skills')) : []), ...(project ? names(join(process.cwd(), '.claude', 'skills')) : [])]
    const agents = [...(user ? names(join(conf, 'agents'), true) : []), ...(project ? names(join(process.cwd(), '.claude', 'agents'), true) : [])]
    let mcp = []
    try {
      if (!argv.includes('--strict-mcp-config')) mcp = Object.keys(JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8')).mcpServers ?? {})
    } catch {
      mcp = []
    }
    if (flagOf('--mcp-config')) mcp.push('canvas')
    return { rules, skills, agents, mcp }
  })()
  const answer = (prompt, uuid) => {
    if (state.silent) return
    out({ type: 'system', subtype: 'init', session_id: session, model, skills: seen.skills, agents: seen.agents, mcp_servers: seen.mcp.map((name) => ({ name, status: 'connected' })) })
    if (state.loggedIn === false) {
      // 2.1.332 没登录时的样子：一条合成的 assistant（error authentication_failed）+ is_error 的 result，退出码 1
      const said = 'Not logged in · Please run /login'
      out({ type: 'assistant', session_id: session, error: 'authentication_failed', message: { model: '<synthetic>', content: [{ type: 'text', text: said }] } })
      out({ type: 'result', subtype: 'success', is_error: true, result: said, session_id: session })
      process.exitCode = 1
      return
    }
    // 画布笔记「存储为技能」起草（task-1n6dq）：回一份技能草稿 JSON（名字、正式名字、步骤带依据、模板文件），同 shared/skills.ts 的 fakeDraft
    // 认出照什么起草（task-xk4yl）：回 claude.pick.json 里写好的那份（没有就说不准）；这两种一问一答的话都记下，测试看交给 AI 的有哪些
    const pick = /^命令：认出照什么起草/.test(prompt)
    if (dir && (pick || /^命令：起草技能/.test(prompt))) appendFileSync(join(dir, pick ? 'claude.pick.log' : 'claude.draft.log'), JSON.stringify(prompt) + '\n')
    const picked = pick ? (dir && existsSync(join(dir, 'claude.pick.json')) ? readFileSync(join(dir, 'claude.pick.json'), 'utf8') : '{"sure":false,"pick":[]}') : null
    const draft = /命令：起草技能/.test(prompt)
      ? JSON.stringify({
          name: /用户说了叫「([^」]+)」/.exec(prompt)?.[1] ?? '实验课件',
          slug: 'lab-courseware',
          description: '把一篇课程笔记或一份讲义做成单个 HTML 的实验课件。用户说「做成实验课件」时用。',
          steps: [
            { t: '读笔记或讲义，拆成 3 到 6 步，每步只讲一件事', e: '子 Agent 写了 3 个分节' },
            { t: '每步左边放代码、右边用大白话讲这几行在干什么', e: '每格是左右两栏' },
            { t: '每格代码先在用户的 Python 里运行，输出写在格子下面', e: '运行了 7 格 python3' },
          ],
          checks: ['每格代码都运行过、没有报错'],
          files: [{ path: 'templates/course.html', content: '<!doctype html>\n<title>{{标题}}</title>\n' }],
        })
      : null
    // 「你能用哪些技能」：照上面看得到的报（测跟着这台电脑走）
    const lists = /你能用哪些技能/.test(prompt) ? `技能：${seen.skills.join('、') || '没有'}；子 Agent：${seen.agents.join('、') || '没有'}；MCP：${seen.mcp.join('、') || '没有'}；${seen.rules.join('；') || '规矩：没有'}` : null
    const text = picked ?? draft ?? lists ?? (/只回一个字/.test(`${flagOf('--system-prompt') ?? ''}${prompt}`) ? '好' : `这是假 Claude Code ${version} 的回答（模型 ${model}，effort ${effort ?? '没给'}）。`)
    if (state.noStream) out({ type: 'assistant', session_id: session, message: { content: [{ type: 'text', text }] } })
    else {
      out({ type: 'stream_event', session_id: session, event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } })
      for (const part of text.match(/.{1,6}/gsu) ?? []) out({ type: 'stream_event', session_id: session, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } } })
    }
    out({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: session, ...(uuid ? { user_message_uuids: [uuid] } : {}) })
  }
  // 跟着这台电脑走（task-yt3kj）：要用户点头的那一步、问用户的选择题，照真的 Claude Code 交给 --permission-prompt-tool 那个 MCP 工具，
  // 照它回的 allow / deny 做或不做（工具结果出错时带上它给的原因）
  let permSeq = 0
  const QS = [
    { question: '课件做几格？', header: '格数', options: [{ label: '6 格', description: '' }, { label: '9 格', description: '' }], multiSelect: false },
    { question: '讲到多深？', header: '深度', options: [{ label: '只讲用法', description: '' }, { label: '连公式一起讲', description: '' }], multiSelect: false },
  ]
  const permAsk = async (text, uuid) => {
    const id = `perm-${process.pid}-${++permSeq}`
    const question = /问我选一个|问我两道题/.test(text)
    const tool = question ? 'AskUserQuestion' : 'Bash'
    const input = question ? { questions: /问我两道题/.test(text) ? QS : QS.slice(0, 1) } : { command: 'git push origin main', description: '推送到课程仓库' }
    const name = flagOf('--permission-prompt-tool').replace(/^mcp__canvas__/, '')
    let verdict = { behavior: 'deny', message: '没问成' }
    try {
      const server = JSON.parse(readFileSync(flagOf('--mcp-config'), 'utf8')).mcpServers.canvas
      const r = await fetch(server.url, { method: 'POST', headers: { 'content-type': 'application/json', ...server.headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: { tool_name: tool, input, tool_use_id: id } } }) })
      verdict = JSON.parse((await r.json()).result.content[0].text)
    } catch (e) {
      verdict = { behavior: 'deny', message: `出错：${e.message}` }
    }
    out({ type: 'system', subtype: 'init', session_id: session, model })
    out({ type: 'assistant', session_id: session, parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id, name: tool, input }] } })
    const ok = verdict.behavior === 'allow'
    if (ok && !question && dir) appendFileSync(join(dir, 'claude.done.log'), `${input.command}\n`)
    out({ type: 'user', session_id: session, parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !ok, content: ok ? '已推送' : verdict.message }] } })
    const said = question ? (ok ? '好。' : '题目在右栏，你选一个。') : ok ? '推送好了。' : '要推送到课程仓库吗？'
    out({ type: 'assistant', session_id: session, message: { content: [{ type: 'text', text: said }] } })
    out({ type: 'result', subtype: 'success', is_error: false, result: said, session_id: session, ...(uuid ? { user_message_uuids: [uuid] } : {}) })
  }
  if (flagOf('--input-format') === 'stream-json') {
    // 控制请求 initialize：报有哪些模型（不调模型）；一条用户消息答一次，标准输入开着就接着等下一条（全能模式一段对话一个常驻进程，task-wejy8）；
    // 话里有「派子 Agent：…」派一个后台子 Agent（fake-claude-agents.mjs）；标准输入关了，等在跑的子 Agent 做完、报完再退
    const agents = fakeAgents(out, () => session, flagOf('--mcp-config'))
    const rl = createInterface({ input: process.stdin })
    rl.on('line', (line) => {
      if (!line.trim()) return
      const m = JSON.parse(line)
      if (m.type === 'control_request' && m.request?.subtype === 'initialize')
        out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { models: state.models ?? CLAUDE_MODELS, claude_code_version: version } } })
      else if (m.type === 'control_request') agents.control(m, out)
      else if (m.type === 'user' && isPrime(m.message?.content)) answerPrime(out, session, m.uuid)
      else if (m.type === 'user') {
        const c = m.message?.content
        const text = typeof c === 'string' ? c : (c ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('')
        if (dir) appendFileSync(join(dir, 'claude.said.log'), JSON.stringify(text) + '\n')
        if (/推送到课程仓库|问我选一个|问我两道题|用户说：\n允许\n/.test(text) && flagOf('--permission-prompt-tool')) void permAsk(/用户说：\n允许\n/.test(text) ? '推送到课程仓库' : text, m.uuid)
        else if (/命令：(?:起草技能|认出照什么起草)/.test(text) || (!agents.spawn(text, m.uuid, process.cwd()) && !agents.hang(text, m.uuid))) answer(text, m.uuid)
      }
    })
    rl.on('close', () => void agents.drain().then(() => process.exit(process.exitCode ?? 0)))
    return
  }
  let prompt = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (d) => (prompt += d))
  process.stdin.on('end', () => {
    if (!prompt.trim()) return fail('Error: Input must be provided either through stdin or as a prompt argument when using --print')
    if (flagOf('--resume') === 'gone') return fail(`No conversation found with session ID: gone`)
    // 一问一答（话从标准输入一次给完）也能派后台子 Agent：和 2.1.340 一样等它做完、报完才退（以前的接法这一问一直算没答完）
    const agents = fakeAgents(out, () => session)
    // 起草技能、认出照什么起草的话里会带着原来那句「派子 Agent：…」，不当成又要派一个（task-1n6dq）
    if (!/命令：(?:起草技能|认出照什么起草)/.test(prompt) && agents.spawn(prompt, undefined, process.cwd())) return void agents.drain().then(() => process.exit(0))
    answer(prompt)
  })
}

/** claude auth status / login（2.1.332 的 --help：status 默认 --json；login --claudeai 用会员订阅登） */
function claudeAuth() {
  const loggedIn = state.loggedIn !== false
  if (argv[1] === 'status') {
    if (argv.includes('--text')) say(loggedIn ? 'Logged in with Claude subscription.' : 'Not logged in. Run claude auth login to authenticate.')
    else say(JSON.stringify(loggedIn ? { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty' } : { loggedIn: false, authMethod: 'none', apiProvider: 'firstParty' }, null, 2))
    process.exitCode = loggedIn ? 0 : 1
    return
  }
  if (argv[1] === 'login') {
    say('Opening browser to sign in…')
    // 和真的一样认 BROWSER：给它授权页的网址（回调地址是本机端口）
    const url = 'https://claude.com/cai/oauth/authorize?code=true&client_id=fake&response_type=code&redirect_uri=http%3A%2F%2Flocalhost%3A54545%2Fcallback&state=fake'
    if (process.env.BROWSER) spawnSync(process.env.BROWSER, [url], { stdio: 'ignore' })
    setTimeout(() => {
      if (state.loginFail) return fail(state.loginFail)
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), loggedIn: true }))
      say('Login successful.')
    }, state.loginMs ?? 300)
    return
  }
  return fail(`error: unknown command '${argv[1]}'`)
}

// ---------------------------------------------------------------- codex
const CODEX_METHODS = {
  ClientRequest: ['initialize', 'thread/start', 'thread/resume', 'thread/fork', 'turn/start', 'turn/interrupt', 'model/list'],
  ServerNotification: ['item/agentMessage/delta', 'item/started', 'item/completed', 'turn/completed', 'error'],
  ServerRequest: ['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'mcpServer/elicitation/request', 'execCommandApproval', 'applyPatchApproval'],
  ClientNotification: ['initialized'],
}
const CODEX_PARAMS = {
  ThreadStartParams: ['cwd', 'sandbox', 'approvalPolicy', 'config', 'developerInstructions', 'model'],
  ThreadResumeParams: ['threadId', 'cwd', 'sandbox', 'approvalPolicy', 'config', 'developerInstructions'],
  ThreadForkParams: ['threadId', 'cwd', 'sandbox', 'approvalPolicy', 'config', 'developerInstructions'],
  TurnStartParams: ['threadId', 'input', 'model', 'effort'],
  ModelListParams: ['cursor', 'includeHidden'],
}
const CODEX_FEATURES = ['shell_tool', 'apps', 'browser_use', 'in_app_browser', 'computer_use', 'multi_agent']

function schema(outDir) {
  const missing = new Set(state.missing ?? [])
  mkdirSync(join(outDir, 'v2'), { recursive: true })
  for (const [f, methods] of Object.entries(CODEX_METHODS))
    writeFileSync(join(outDir, `${f}.json`), JSON.stringify({ oneOf: methods.filter((m) => !missing.has(m)).map((m) => ({ type: 'object', properties: { method: { type: 'string', enum: [m] } } })) }))
  for (const [f, props] of Object.entries(CODEX_PARAMS)) writeFileSync(join(outDir, 'v2', `${f}.json`), JSON.stringify({ type: 'object', properties: Object.fromEntries(props.filter((p) => !missing.has(`${f}.${p}`)).map((p) => [p, {}])) }))
  writeFileSync(join(outDir, 'codex_app_server_protocol.v2.schemas.json'), JSON.stringify({ definitions: { SandboxMode: { enum: ['read-only', 'workspace-write', 'danger-full-access'] }, AskForApproval: { enum: ['untrusted', 'on-request', 'never'] } } }))
}

async function codex() {
  if (argv[0] === '--version' || argv[0] === '-V') return say(`codex-cli ${version}`)
  if (argv[0] === '--help' || argv[0] === '-h') return say('Codex CLI\n\nCommands:\n  app-server   [experimental] Run the app server\n  update       Update Codex to the latest version\n  features     Inspect feature flags')
  if (argv[0] === 'update') return update()
  if (argv[0] === 'features' && argv[1] === 'list') {
    for (const f of CODEX_FEATURES) if (!(state.missing ?? []).includes(`features.${f}`)) say(`${f.padEnd(40)} stable             true`)
    return
  }
  if (argv[0] !== 'app-server') return fail(`error: unrecognized subcommand '${argv[0]}'`, 2)
  if (argv[1] === '--help') return say('Usage: codex app-server [OPTIONS] [COMMAND]\n\nOptions:\n  -c, --config <key=value>\n          Override a configuration value')
  if (argv[1] === 'generate-json-schema') {
    const i = argv.indexOf('--out')
    return schema(argv[i + 1])
  }
  // 真跑一轮：交给原来那个假 app-server（模型列表从状态文件里拿）
  await import('./fake-codex.mjs')
}

// ---------------------------------------------------------------- gemini（Antigravity CLI agy）、opencode（ACP）
async function gemini() {
  if (argv[0] === '--version' || argv[0] === '-v') return say(version)
  if (argv[0] === 'update') return update()
  if (argv[0] === 'acp' && argv[1] === '--help') {
    const unknown = new Set(state.unknown ?? [])
    say('Usage: antigravity acp [flags]\n\nFlags:')
    for (const f of ['--dangerously-skip-permissions', '--sandbox', '--stdio']) if (!unknown.has(f)) say(`  ${f}`)
    return
  }
  if (argv[0] === '--help' || argv[0] === '-h') {
    const unknown = new Set(state.unknown ?? [])
    say('Available subcommands:')
    if (!unknown.has('acp')) say('  acp             Start the Agent Client Protocol (ACP) stdio server')
    say('  login           Sign in to your account')
    say('  update          Update CLI')
    return
  }
  if (argv[0] === 'acp') return import('./fake-acp.mjs')
  return fail('不认这个用法')
}

async function opencode() {
  if (argv[0] === '--version' || argv[0] === '-v') return say(version)
  if (argv[0] === 'upgrade') return update()
  if (argv[0] === 'acp' && argv[1] === '--help') return say('opencode acp\n\nOptions:\n  --cwd  working directory')
  if (argv[0] === '--help' || argv[0] === '-h') return say('Commands:\n  opencode acp      start ACP (Agent Client Protocol) server\n  opencode models   list all available models\n  opencode upgrade  upgrade opencode')
  if (argv[0] === 'models') {
    for (const m of state.models ?? [{ id: 'big-pickle', providerID: 'opencode', name: 'Big Pickle', variants: {} }]) {
      say(`${m.providerID}/${m.id}`)
      if (argv.includes('--verbose')) say(JSON.stringify(m, null, 2))
    }
    return
  }
  if (argv[0] === 'acp') return import('./fake-acp.mjs')
  return fail('不认这个用法')
}

const run = { claude, codex, gemini, opencode }[name]
if (run) await run()
else fail(`不认识的命令行 ${name}`)
