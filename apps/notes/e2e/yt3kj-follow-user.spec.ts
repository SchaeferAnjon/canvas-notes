// 画布笔记的 AI 跟着这台电脑走（task-yt3kj，方案 1，用户 12-14「按照推荐来吧」）：右栏起的 Claude Code 照用这台电脑上用户自己的规矩、
// 设置、MCP、技能、子 Agent；画布笔记只加库规则、附加的一小段、每问的上下文。用户改了规矩（连同 @ 引用的）、库规则、技能：
// 正在进行的对话不换（和终端里一样），问框上方出「配置已更改 · 新对话起生效」，新对话重垫一个底、用上新的。
// 测试一律和真配置隔离：临时家目录里造一份假的 ~/.claude（假规矩 @ 引用假 GLOBAL.md、技能、子 Agent、MCP），假 Claude Code
// （packages/ai-engines/test/fixtures/fake-cli.mjs）照 Claude Code 的规矩看它看得到的配置，问「你能用哪些技能」就照实报。不联网、不花钱。
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import electronPath from 'electron'
import { _electron as electron } from '@playwright/test'
import { launch, openAi, openNote, type Running, sendButton, testEnv } from './app'
import { shotTone, shotWindow } from './shots'

const FAKE = join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-cli.mjs')
const files = { '课程/第 1 课 实验.md': '# 第 1 课 实验\n\n读一份皮肤电数据，画出整条曲线。\n', '随手记.md': '# 随手记\n\n一段字。\n' }

/** 临时家目录：假的 claude（记下参数、环境变量的名字）和一份假的 Claude Code 用户配置 */
function fakeHome() {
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
  const primes = () => log().filter((a) => a.includes('--session-id'))
  const envs = () => readdirSync(state).filter((f) => f.startsWith('env-')).map((f) => readFileSync(join(state, f), 'utf8').split('\n'))
  /** 改一个文件，修改时间往后挪一点（同一毫秒里改两次也看得出） */
  const edit = (abs: string, line: string) => {
    appendFileSync(abs, line)
    const t = new Date(Date.now() + 2000)
    utimesSync(abs, t, t)
  }
  return { home, env, log, asks, primes, envs, edit, done: () => rmSync(home, { recursive: true, force: true }) }
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
const msgs = (page: Page) => chat(page).getByTestId('ai-msg')
const hint = (page: Page) => chat(page).getByTestId('ai-cfg-changed')
const at = (a: string[], f: string) => a[a.indexOf(f) + 1]

async function ask(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
}
const lastText = (page: Page) => msgs(page).last().locator('.txt')

/** ai：软件设置目录里 ai/settings.json 先存着的（升级前的设置），不给是新装 */
async function start(fake: ReturnType<typeof fakeHome>, ai?: object): Promise<Running> {
  const run = await launch(files, fake.env, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(join(ud, 'ai'), { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: process.env.CN_SHOT_TONE === 'dark' ? 'pine' : 'mint', frame: 'b', winBg: 'aurora' } }))
    if (ai) writeFileSync(join(ud, 'ai', 'settings.json'), JSON.stringify(ai))
  })
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
  await shotTone(run.page)
  await openNote(run.page, '第 1 课 实验')
  await openAi(run.page)
  return run
}

test('跟着这台电脑走：起 Claude Code 不挡用户的配置，右栏用得上假家目录里的技能、子 Agent、MCP、规矩（含 @ 引用的）；库规则建好、单独提交；没选档写「默认」、不传', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  const run = await start(fake)
  const { page, vault } = run
  try {
    // 没选模型、档：问框写「默认」，不传 --model、--effort（用 Claude Code 自己设置里的）
    await expect(chat(page).getByTestId('ai-model')).toHaveText('默认')
    await expect(chat(page).getByTestId('ai-effort')).toHaveText('默认')
    await chat(page).getByTestId('ai-model').click()
    await expect(page.getByRole('menu', { name: '模型' }).getByRole('menuitemradio').first()).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('menu', { name: '模型' }).getByRole('menuitemradio').first()).toContainText('默认Claude Code 设置')
    await page.keyboard.press('Escape')
    await ask(page, '你能用哪些技能？')
    await expect(lastText(page)).toContainText('技能：lab-courseware；')
    await expect(lastText(page)).toContainText('子 Agent：teaching-master')
    await expect(lastText(page)).toContainText('MCP：dispatch、canvas')
    // ~/.claude/CLAUDE.md 用 @ 引用的 ~/.agents/rules/GLOBAL.md 也读到了
    await expect(lastText(page)).toContainText('规矩：先出方案再动手 v1')
    await shotWindow(run, 'after-follow')
    // 回答头写 Claude Code 实际用的模型：init 里报的（假的 claude 没给 --model 时报账户默认 Sonnet 5.5），不写档
    await expect(msgs(page).last().getByTestId('ai-by').or(msgs(page).last().locator('.read')).first()).toContainText('Claude Code · Sonnet 5.5')
    await expect(msgs(page).last()).not.toContainText('High')
    // 参数：上面这些挡用户配置的一个都没有；系统提示附加；我们的 MCP 加进去；要点头的交给 permission_prompt
    const a = fake.asks().at(-1)!
    expect(a.some((x) => x.startsWith('--setting-sources'))).toBe(false)
    for (const f of ['--strict-mcp-config', '--permission-mode', '--system-prompt', '--effort', '--model']) expect(a).not.toContain(f)
    expect(a.join(' ')).not.toContain('AskUserQuestion')
    expect(at(a, '--append-system-prompt')).toMatch(/^你现在在 Canvas Notes 笔记软件的右栏里回答/)
    expect(at(a, '--permission-prompt-tool')).toBe('mcp__canvas__permission_prompt')
    expect(a).toContain('--mcp-config')
    // 垫底那一次也是同样的参数（底里冻的就是用户的配置）
    expect(fake.primes().length).toBeGreaterThanOrEqual(1)
    expect(fake.primes()[0]!.some((x) => x.startsWith('--setting-sources'))).toBe(false)
    // 没传模型照样先垫一句（claudeNeedsPrime 对没写名字的照垫）
    expect(fake.primes()[0]).not.toContain('--model')
    // 环境：不关 Claude Code 自己的自动记忆；给 CN_HOST 让用户的钩子认得出
    const env = fake.envs().at(-1)!
    expect(env).not.toContain('CLAUDE_CODE_DISABLE_AUTO_MEMORY')
    expect(env).toContain('CN_HOST')
    // 库规则：库里 .claude/rules/canvas-notes.md，单独一次提交
    const rules = readFileSync(join(vault, '.claude/rules/canvas-notes.md'), 'utf8')
    expect(rules).toMatch(/^<!-- canvas-notes 库规则 v1 · [0-9a-f]+ -->\n# 画布笔记 · 库规则/)
    expect(execFileSync('git', ['-C', vault, 'log', '--format=%s'], { encoding: 'utf8' })).toContain('库规则：新建')
    expect(execFileSync('git', ['-C', vault, 'show', '--stat', '--format=', ':/库规则：新建'], { encoding: 'utf8' })).toContain('.claude/rules/canvas-notes.md')
    // 设置 › AI › 个性化：看得到库规则，只能查看
    await page.keyboard.press('Meta+,')
    await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
    const row = page.getByTestId('pz-rules')
    await row.scrollIntoViewIfNeeded()
    await expect(row).toContainText('库规则')
    await expect(row).toContainText('.claude/rules/canvas-notes.md · 只能查看')
    await row.click()
    await expect(page.getByTestId('pz-rules-text')).toContainText('库里的提交由画布笔记做')
    await shotWindow(run, 'after-rules-settings')
  } finally {
    await run.close()
    fake.done()
  }
})

test('改了 ~/.claude/CLAUDE.md @ 引用的 GLOBAL.md：旧对话接着问不变；问框上方「配置已更改 · 新对话起生效」；新建对话重垫底、用上新规矩', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  const run = await start(fake)
  const { page } = run
  try {
    // 派一个慢的后台子 Agent：这段对话的 Claude Code 进程一直开着（正在进行的对话）
    await ask(page, '派子 Agent：慢的复审｜课程/复审.md｜120000')
    await ask(page, '你能用哪些技能？')
    await expect(lastText(page)).toContainText('规矩：先出方案再动手 v1')
    const primed = fake.primes().length
    const asked = fake.asks().length
    await expect(hint(page)).toHaveCount(0)
    fake.edit(join(fake.home, '.agents/rules/GLOBAL.md'), '规矩：真用一遍再交 v2\n')
    // 旧对话接着问：同一个进程、还是开的时候那一份（不强行换，和终端里一样）
    await ask(page, '你能用哪些技能？')
    expect(fake.asks().length).toBe(asked)
    await expect(lastText(page)).toContainText('规矩：先出方案再动手 v1')
    await expect(lastText(page)).not.toContainText('v2')
    // 问框上方一行：配置已更改 · 新对话起生效；悬停写改了哪个文件
    await expect(hint(page)).toBeVisible({ timeout: 20_000 })
    await expect(hint(page)).toContainText('配置已更改·新对话起生效')
    await expect(hint(page)).toHaveAttribute('title', /~\/\.agents\/rules\/GLOBAL\.md/)
    await shotWindow(run, 'after-cfg-changed')
    // 新建对话：重垫一个底，新规矩用上；这段没有那一行
    await hint(page).getByTestId('ai-cfg-new').click()
    await expect(msgs(page)).toHaveCount(0)
    await ask(page, '你能用哪些技能？')
    await expect(lastText(page)).toContainText('规矩：真用一遍再交 v2')
    expect(fake.primes().length).toBe(primed + 1)
    await expect(hint(page)).toHaveCount(0)
  } finally {
    await run.close()
    fake.done()
  }
})

test('改了库规则、加了一个技能：各出一次「配置已更改」，新对话用上新的；关掉那一行，同一次改动不再出', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  const run = await start(fake)
  const { page, vault } = run
  try {
    await ask(page, '派子 Agent：慢的复审｜课程/复审.md｜120000')
    await ask(page, '你能用哪些技能？')
    // 库规则（库里 .claude/rules/canvas-notes.md）加一行
    fake.edit(join(vault, '.claude/rules/canvas-notes.md'), '规矩：库里加的一条\n')
    await ask(page, '你能用哪些技能？')
    await expect(lastText(page)).not.toContainText('库里加的一条')
    await expect(hint(page)).toBeVisible({ timeout: 20_000 })
    await expect(hint(page)).toHaveAttribute('title', /\.claude\/rules\/canvas-notes\.md/)
    await hint(page).getByTestId('ai-cfg-new').click()
    await ask(page, '你能用哪些技能？')
    await expect(lastText(page)).toContainText('规矩：库里加的一条')
    // 用户改过的库规则软件不覆盖
    expect(readFileSync(join(vault, '.claude/rules/canvas-notes.md'), 'utf8')).toContain('规矩：库里加的一条')
    // 技能：多一个（这段新对话也先派一个慢的子 Agent，进程开着）
    await ask(page, '派子 Agent：慢的复审二｜课程/复审二.md｜120000')
    mkdirSync(join(fake.home, '.claude/skills/feynman-check'), { recursive: true })
    writeFileSync(join(fake.home, '.claude/skills/feynman-check/SKILL.md'), '---\nname: feynman-check\n---\n')
    await ask(page, '你能用哪些技能？')
    await expect(lastText(page)).not.toContainText('feynman-check')
    await expect(hint(page)).toBeVisible({ timeout: 20_000 })
    await expect(hint(page)).toHaveAttribute('title', /feynman-check\/SKILL\.md/)
    // 关掉：这一次改动不再出
    await hint(page).getByTestId('ai-cfg-close').click()
    await expect(hint(page)).toHaveCount(0)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForTimeout(500)
    await expect(hint(page)).toHaveCount(0)
    // 新对话：新技能用上
    await chat(page).getByTestId('ai-new').click()
    await ask(page, '你能用哪些技能？')
    await expect(lastText(page)).toContainText('feynman-check')
  } finally {
    await run.close()
    fake.done()
  }
})

test('用户自己的权限设置要问的那一步、AI 问的选择题：右栏「等你点头」那一行问，点「允许」下一轮做；选择题点一个选项等于回一句', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const run = await start(fake)
  const { page } = run
  try {
    await ask(page, '课件做好以后推送到课程仓库')
    const msg = msgs(page).last()
    await expect(msg.getByTestId('ai-step').last()).toContainText('等你点头：')
    await expect(msg.getByTestId('ai-step').last()).toContainText('git push origin main')
    const bar = chat(page).getByTestId('ai-ask-bar')
    await expect(bar.locator('button')).toHaveText(['拒绝', '允许'])
    await shotWindow(run, 'after-perm-ask')
    await bar.getByRole('button', { name: '允许' }).click()
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
    await expect(lastText(page)).toContainText('推送好了。')
    // 选择题
    await ask(page, '问我选一个格数')
    await expect(msgs(page).last().getByTestId('ai-step').last()).toContainText('等你回答：课件做几格？')
    const choices = chat(page).getByTestId('ai-ask-choices')
    await expect(choices.getByTestId('ai-choice')).toHaveText(['6 格', '9 格'])
    await shotWindow(run, 'after-question')
    await choices.getByRole('button', { name: '9 格' }).click()
    await expect(chat(page).getByTestId('ai-msg').locator('..').getByText('9 格', { exact: true }).first()).toBeVisible({ timeout: 15_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
    await expect(chat(page).getByTestId('ai-ask-choices')).toHaveCount(0)
  } finally {
    await run.close()
    fake.done()
  }
})

test('Codex 照同一原则：改了 ~/.codex/AGENTS.md，旧对话不换进程、出「配置已更改」；新对话换一个 Codex 进程（线程号从头起），库规则在系统提示里', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  const run = await start(fake)
  const { page } = run
  try {
    await page.evaluate(() => window.cn.aiSetPrefs({ default: { engine: 'codex' }, features: { chat: { engine: 'codex' } } }))
    await chat(page).getByTestId('ai-new').click()
    await ask(page, '你好')
    await expect(lastText(page)).toContainText('线程 th1；')
    // 库规则正文放在 Codex 的系统提示前面（它读不到 .claude/rules）
    await expect(lastText(page)).toContainText('系统提示 # 画布笔记 · 库规则')
    await ask(page, '再说一句')
    await expect(lastText(page)).toContainText('线程 th1；')
    fake.edit(join(fake.home, '.codex/AGENTS.md'), '规矩：Codex 的 v2\n')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(hint(page)).toBeVisible({ timeout: 20_000 })
    await expect(hint(page)).toHaveAttribute('title', /~\/\.codex\/AGENTS\.md/)
    // 旧对话接着问：还是那个线程、那个进程
    await ask(page, '接着说')
    await expect(lastText(page)).toContainText('线程 th1；')
    // 新对话：换了一个进程（线程号从 th1 起；同一个进程里会是 th2）
    await hint(page).getByTestId('ai-cfg-new').click()
    await ask(page, '你好')
    await expect(lastText(page)).toContainText('线程 th1；')
    await expect(hint(page)).toHaveCount(0)
  } finally {
    await run.close()
    fake.done()
  }
})

test('选了模型照旧传 --model、回答头写它；换回「默认」不传，回答头写 init 里报的', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const run = await start(fake)
  const { page } = run
  try {
    await chat(page).getByTestId('ai-model').click()
    await page.getByRole('menu', { name: '模型' }).getByRole('menuitemradio', { name: 'Haiku', exact: true }).click()
    await expect(chat(page).getByTestId('ai-model')).toHaveText('Haiku')
    await ask(page, '你好')
    expect(at(fake.asks().at(-1)!, '--model')).toBe('haiku')
    await expect(msgs(page).last()).toContainText('Claude Code · Haiku')
    await chat(page).getByTestId('ai-model').click()
    await page.getByRole('menu', { name: '模型' }).getByRole('menuitemradio').first().click()
    await expect(chat(page).getByTestId('ai-model')).toHaveText('默认')
    await ask(page, '再说一句')
    expect(fake.asks().at(-1)!).not.toContain('--model')
    await expect(msgs(page).last()).toContainText('Claude Code · Sonnet 5.5')
  } finally {
    await run.close()
    fake.done()
  }
})

// ---------- 升级：存着的「Opus 5.5 · High」改成「默认」（task-yt3kj，用户定 A），只迁移一次 ----------

const OPUS_HIGH = { engine: 'claude', prefs: { default: { engine: 'claude', model: 'claude-opus-5-5' }, features: { quick: { engine: 'claude', model: 'haiku' } } } }
const notice = (page: Page) => chat(page).getByTestId('ai-model-notice')
const aiPrefsFile = (run: Running) => JSON.parse(readFileSync(join(run.userData, 'ai', 'settings.json'), 'utf8')) as { prefs: { default: object } }

/** 同一个库、同一个设置目录再开一次软件（第二次打开） */
async function reopen(run: Running, fake: ReturnType<typeof fakeHome>): Promise<{ page: Page; close(): Promise<void> }> {
  await run.close({ keep: true })
  const root = dirname(run.vault)
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [join(__dirname, '../out/main/index.js')],
    env: { ...testEnv(), CN_VAULT: run.vault, CN_USER_DATA: run.userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: run.trash, CN_ICLOUD_CONTAINER: join(root, 'icloud'), ...fake.env },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  await openNote(page, '第 1 课 实验')
  await openAi(page)
  return { page, close: async () => (await app.close(), rmSync(root, { recursive: true, force: true, maxRetries: 5 })) }
}

test('升级：存着 Opus 5.5 · High 的改成「默认」，问框上方提示一次；点「撤销」换回 Opus 5.5 · High、提示消失；第二次打开不再迁移、不再提示', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  const run = await start(fake, OPUS_HIGH)
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    const { page } = run
    await expect(notice(page)).toBeVisible()
    await expect(notice(page)).toContainText('模型已改为跟随 Claude Code 设置')
    await expect(chat(page).getByTestId('ai-model')).toHaveText('默认')
    expect(aiPrefsFile(run).prefs.default).toEqual({ engine: 'claude' })
    await shotWindow(run, 'after-model-notice')
    await notice(page).getByTestId('ai-model-undo').click()
    await expect(notice(page)).toHaveCount(0)
    await expect(chat(page).getByTestId('ai-model')).toHaveText('Opus 5.5')
    await expect(chat(page).getByTestId('ai-effort')).toHaveText('High')
    expect(aiPrefsFile(run).prefs.default).toEqual({ engine: 'claude', model: 'claude-opus-5-5', effort: 'high' })
    await ask(page, '你好')
    expect(at(fake.asks().at(-1)!, '--model')).toBe('claude-opus-5-5')
    expect(at(fake.asks().at(-1)!, '--effort')).toBe('high')
    again = await reopen(run, fake)
    await expect(again.page.getByRole('complementary', { name: 'AI 对话' }).getByTestId('ai-model')).toHaveText('Opus 5.5')
    await again.page.waitForTimeout(800)
    await expect(notice(again.page)).toHaveCount(0)
  } finally {
    if (again) await again.close()
    else await run.close()
    fake.done()
  }
})

test('升级：发出第一问以后提示不再出，留着「默认」；点关闭也一样；第二次打开不再出', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  const run = await start(fake, OPUS_HIGH)
  let again: Awaited<ReturnType<typeof reopen>> | null = null
  try {
    const { page } = run
    await expect(notice(page)).toBeVisible()
    await ask(page, '你好')
    expect(fake.asks().at(-1)!).not.toContain('--model')
    await expect(notice(page)).toHaveCount(0)
    again = await reopen(run, fake)
    await expect(again.page.getByRole('complementary', { name: 'AI 对话' }).getByTestId('ai-model')).toHaveText('默认')
    await again.page.waitForTimeout(800)
    await expect(notice(again.page)).toHaveCount(0)
  } finally {
    if (again) await again.close()
    else await run.close()
    fake.done()
  }
})

test('升级：存着别的（Sonnet、Opus 加别的档）不动、不提示；新装的没有迁移、没有提示', async () => {
  test.setTimeout(150_000)
  for (const ai of [{ engine: 'claude', prefs: { default: { engine: 'claude', model: 'sonnet' }, features: {} } }, { engine: 'claude', prefs: { default: { engine: 'claude', model: 'claude-opus-5-5', effort: 'max' }, features: {} } }, undefined]) {
    const fake = fakeHome()
    const run = await start(fake, ai)
    try {
      await expect(chat(run.page).getByTestId('ai-model')).toBeVisible()
      await run.page.waitForTimeout(800)
      await expect(notice(run.page)).toHaveCount(0)
      if (ai) expect(aiPrefsFile(run).prefs.default).toEqual(ai.prefs.default)
      else await expect(chat(run.page).getByTestId('ai-model')).toHaveText('默认')
    } finally {
      await run.close()
      fake.done()
    }
  }
})
