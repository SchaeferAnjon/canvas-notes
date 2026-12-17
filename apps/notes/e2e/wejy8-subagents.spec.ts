// AI 对话里派出去的子 Agent 在后台跑完、主对话照常能问、输入框上方一条子 Agent 条（task-wejy8，用户 558、560、562、563）。
// 走假的 Claude Code 命令行（packages/ai-engines/test/fixtures/fake-cli.mjs + fake-claude-agents.mjs，照 2.1.340 真跑看到的事件顺序吐），
// 软件里的引擎、常驻进程、清单、界面都是真的；不联网、不花钱。
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import electronPath from 'electron'
import { editorText, launch, openAi, openNote, pane, type Running, sendButton, testEnv, waitSaved } from './app'
import { shotPart, shotTone, shotWindow } from './shots'
import { LECTURE } from './fixtures/pdf'

const files = { '随手记.md': '# 随手记\n\n读论文时的一些问题。\n', '学习笔记/README.md': '# 学习笔记\n' }
const FAKE = join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-cli.mjs')

/** 临时家目录的 ~/.local/bin 里放假的 claude（同 r20-engines.spec.ts） */
function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), 'cn-e2e-home-'))
  const dir = join(home, 'fake-state')
  mkdirSync(dir)
  const bin = join(home, '.local/bin/claude')
  mkdirSync(dirname(bin), { recursive: true })
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" claude "$@"\n`)
  chmodSync(bin, 0o755)
  writeFileSync(join(dir, 'claude.json'), '{}')
  const env = { HOME: home, ZDOTDIR: home, SHELL: '/bin/zsh', PATH: '/usr/bin:/bin', CN_REAL_FIND: '1', CN_CLI_HOME_ONLY: '1', FAKE_CLI_STATE: dir, CN_AI_FAKE: '' }
  const log = () => (existsSync(join(dir, 'claude.log')) ? readFileSync(join(dir, 'claude.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : [])
  return { home, env, log, done: () => rmSync(home, { recursive: true, force: true }) }
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
const bar = (page: Page) => chat(page).getByTestId('subagents')
const rows = (page: Page) => bar(page).getByTestId('subagent')
const msgs = (page: Page) => chat(page).getByTestId('ai-msg')

async function ask(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
}

/** 发送键是「发送」（这一问答完了），不是「停止」 */
const sendBack = (page: Page) => expect(sendButton(chat(page))).toBeVisible({ timeout: 15_000 })

test('派一个后台子 Agent：这一问马上答完、发送键回来；马上再问一句照常答；子 Agent 做完对话里报一条，条里是已完成，点「打开」在软件里打开做好的页面', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const run = await launch(files, fake.env)
  const { page } = run
  try {
    await shotTone(page)
    await openNote(page, '随手记')
    await openAi(page)
    // 没有子 Agent 时没有这一条
    await expect(bar(page)).toHaveCount(0)

    await ask(page, '派子 Agent：信号处理前置知识可视化页｜学习笔记/信号处理前置知识.html｜6000')
    // 这一问马上答完（以前要等子 Agent 做完，发送键一直是停止，再发的话进了队列）
    await expect(msgs(page).last().locator('.txt')).toContainText('派出去了', { timeout: 15_000 })
    await sendBack(page)
    // 输入框正上方一条：收起时一行，写几个在跑、头一个叫什么
    await expect(bar(page)).toBeVisible()
    await expect(bar(page)).toHaveAttribute('data-state', 'run')
    await expect(bar(page).locator('.sag-hd')).toHaveText('1 个子 Agent 运行中')
    await expect(bar(page).locator('.sag-lead')).toHaveText('信号处理前置知识可视化页')
    // 条在输入框正上方、贴着它
    const b = (await bar(page).boundingBox())!
    const inp = (await chat(page).getByTestId('ai-input').boundingBox())!
    expect(Math.abs(b.y + b.height - inp.y)).toBeLessThanOrEqual(6)
    expect(Math.round(b.height)).toBe(28)
    await shotPart(chat(page), 'after-running-collapsed')

    // 子 Agent 在跑时马上再问一句：照常答（进同一个 Claude Code 进程，不排队）
    await ask(page, '这一段先给我讲讲采样率')
    await expect(msgs(page).last().locator('.txt')).toContainText('这是假 Claude Code', { timeout: 15_000 })
    await sendBack(page)
    await expect(bar(page)).toHaveAttribute('data-state', 'run')
    // 同一个进程：只起过一次 claude -p（拉模型那几次不算）（垫底的那次带 --session-id，不算问话，task-42rth）
    expect(fake.log().filter((a) => a.includes('-p') && !a.includes('--session-id')).length).toBe(1)

    // 点开：每个一行，名字、在做哪一步（步骤行的说法）、跑了多久
    await bar(page).getByTestId('subagents-toggle').click()
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText('信号处理前置知识可视化页')
    // 在做的那一步：假 claude 的子 Agent 150 毫秒跑命令、400 毫秒写文件（2a917e88c 起），这时已经在写；库在软链下面（/var → /private/var）也写库里的相对路径
    await expect(rows(page).first().locator('.sag-st')).toHaveText(/^写入.*学习笔记\/信号处理前置知识\.html$/)
    await expect(rows(page).first().locator('.sag-st')).not.toContainText('/private/')
    await expect(rows(page).first().locator('.sag-tm')).toHaveText(/^\d+ 秒$/)
    await expect(rows(page).first().getByTestId('subagent-stop')).toBeVisible()
    // 展开了收起时那一行还是 28 高（列表在它上面长出来）
    expect(Math.round((await bar(page).locator('.sag-head').boundingBox())!.height)).toBe(28)
    await shotPart(chat(page), 'after-running-open')

    // 做完：对话里主 Agent 报一条，条里换成已完成，给「打开」
    await expect(msgs(page).last().locator('.txt')).toContainText('「信号处理前置知识可视化页」做好了', { timeout: 30_000 })
    await expect(bar(page)).toHaveAttribute('data-state', 'ok')
    await expect(bar(page).locator('.sag-hd')).toHaveText('1 个子 Agent 已完成')
    await expect(rows(page).first()).toHaveAttribute('data-status', 'ok')
    await expect(rows(page).first().locator('.sag-st')).toHaveText('已完成')
    expect(existsSync(join(run.vault, '学习笔记/信号处理前置知识.html'))).toBe(true)
    await sendBack(page)
    await shotPart(chat(page), 'after-done-open')
    // 子 Agent 写的文件提交成一次「AI：子 Agent「…」」（能撤销）
    await expect.poll(() => execFileSync('git', ['-C', run.vault, 'log', '--format=%s', '-3'], { encoding: 'utf8' }), { timeout: 15_000 }).toContain('AI：子 Agent「信号处理前置知识可视化页」')
    // 「打开」：做好的页面在软件里打开
    await rows(page).first().getByTestId('subagent-open').click()
    await expect(page.getByTestId('tab-on')).toContainText('信号处理前置知识', { timeout: 15_000 })
    await shotWindow(run, 'after-opened')
    // 都结束了：× 收起这一条
    await bar(page).getByTestId('subagents-clear').click()
    await expect(bar(page)).toHaveCount(0)
  } finally {
    await run.close()
    fake.done()
  }
})

test('停掉单个子 Agent：条里记成已中断、主 Agent 说一句；点「重新运行」照原来的话再派一个，这个跑完', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const run = await launch(files, { ...fake.env, FAKE_AGENT_RERUN_MS: '1500' })
  const { page } = run
  try {
    await shotTone(page)
    await openNote(page, '随手记')
    await openAi(page)
    await ask(page, '派子 Agent：慢的页面｜学习笔记/慢的页面.html｜60000')
    await expect(msgs(page).last().locator('.txt')).toContainText('派出去了', { timeout: 15_000 })
    await sendBack(page)
    await bar(page).getByTestId('subagents-toggle').click()
    await rows(page).first().getByTestId('subagent-stop').click()
    await expect(rows(page).first()).toHaveAttribute('data-status', 'cut', { timeout: 15_000 })
    await expect(rows(page).first().locator('.sag-st')).toHaveText('已中断')
    await expect(msgs(page).last().locator('.txt')).toContainText('「慢的页面」已停止', { timeout: 15_000 })
    await expect(bar(page).locator('.sag-hd')).toHaveText('1 个子 Agent 已中断')
    await sendBack(page)
    await shotPart(chat(page), 'after-stopped')
    // 重新运行：照原来的描述和原话再派一个；中断的那一行换成新的这一个
    await rows(page).first().getByTestId('subagent-rerun').click()
    await expect(msgs(page).last().locator('.txt')).toContainText('派出去了', { timeout: 15_000 })
    await expect(bar(page).locator('.sag-hd')).toHaveText('1 个子 Agent 运行中')
    await bar(page).getByTestId('subagents-toggle').click()
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toHaveAttribute('data-status', 'ok', { timeout: 20_000 })
    expect(existsSync(join(run.vault, '学习笔记/慢的页面.html'))).toBe(true)
  } finally {
    await run.close()
    fake.done()
  }
})

test('子 Agent 在跑时退出软件：再打开，条里是已中断、给「重新运行」；主 Agent 正在答时又发一句，排在输入框里，答完自动发', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  const run = await launch(files, fake.env)
  let again: { page: Page; close(): Promise<void> } | null = null
  try {
    const { page } = run
    await shotTone(page)
    await openNote(page, '随手记')
    await openAi(page)
    await ask(page, '派子 Agent：长的活｜学习笔记/长的活.html｜120000')
    await expect(msgs(page).last().locator('.txt')).toContainText('派出去了', { timeout: 15_000 })
    await expect(bar(page)).toHaveAttribute('data-state', 'run')
    // 关掉软件（子 Agent 跟着 Claude Code 进程没了），同一个库、同一个设置目录再打开
    again = await reopen(run, fake.env)
    const p2 = again.page
    await openNote(p2, '随手记')
    await openAi(p2)
    await expect(bar(p2)).toHaveAttribute('data-state', 'cut', { timeout: 15_000 })
    await expect(bar(p2).locator('.sag-hd')).toHaveText('1 个子 Agent 已中断')
    await bar(p2).getByTestId('subagents-toggle').click()
    await expect(rows(p2).first().getByTestId('subagent-rerun')).toBeVisible()
    await shotPart(chat(p2), 'after-cut-reopen')

    // 主 Agent 正在答（假的 claude 看到「等着」一直不答）时又发一句：Tab 排在输入框里，写清在排（回车是立即发送，task-irkps）；
    // 停下时排着的不发，退回输入框（task-irkps 用户定），再发出去照常答
    await ask(p2, '等着')
    await expect(chat(p2).getByRole('button', { name: '停止', exact: true })).toBeVisible()
    await box(p2).fill('排着的这一句')
    await box(p2).press('Tab')
    await expect(chat(p2).getByTestId('ai-queued')).toHaveText(/排队中：排着的这一句/)
    await expect(box(p2)).toHaveValue('')
    await shotPart(chat(p2), 'after-queued')
    await chat(p2).getByRole('button', { name: '停止', exact: true }).click()
    await expect(chat(p2).getByTestId('ai-queued')).toHaveCount(0, { timeout: 20_000 })
    await expect(box(p2)).toHaveValue('排着的这一句')
    await sendBack(p2)
    await box(p2).press('Enter')
    await expect(msgs(p2).last().locator('.txt')).toContainText('这是假 Claude Code', { timeout: 20_000 })
  } finally {
    if (again) await again.close()
    else await run.close()
    fake.done()
  }
})

test('读 PDF 时（用户 558 那种）：边读边问里派后台子 Agent，这一问马上答完；在跑时接着问照常答；做完那份的对话里报一条，输入框上方那一条是已完成', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const run = await launch({ ...files, '论文/Emo-01 可穿戴情绪识别.pdf': LECTURE }, fake.env)
  const { page } = run
  try {
    await shotTone(page)
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('Emo-01')
    await page.locator('.pal-row', { hasText: 'Emo-01' }).first().click()
    await expect(page.locator('.pdfpane:not([hidden]) .pdfpage[data-page="1"] canvas[data-ready="1"]')).toBeAttached({ timeout: 15_000 })
    await openAi(page)
    const ai = page.getByRole('complementary', { name: '边读边问 AI' })
    const rbar = ai.getByTestId('subagents')
    const input = ai.getByRole('textbox', { name: '问 AI' })
    await input.fill('派子 Agent：信号处理前置知识可视化页｜学习笔记/信号处理前置知识.html｜5000')
    await input.press('Enter')
    await expect(ai).toContainText('派出去了，做好告诉你。', { timeout: 15_000 })
    await expect(ai.getByRole('button', { name: '停止', exact: true })).toHaveCount(0, { timeout: 15_000 })
    await expect(rbar).toHaveAttribute('data-state', 'run')
    await expect(rbar.locator('.sag-hd')).toHaveText('1 个子 Agent 运行中')
    await shotPart(ai, 'after-reading-running')
    // 在跑时接着问：照常答，不进队列
    await input.fill('采样率是什么')
    await input.press('Enter')
    await expect(ai.getByTestId('reading-queued')).toHaveCount(0)
    await expect(ai).toContainText('这是假 Claude Code', { timeout: 15_000 })
    await expect(rbar).toHaveAttribute('data-state', 'run')
    // 做完：这份的对话里报一条，条里已完成
    await expect(ai).toContainText('「信号处理前置知识可视化页」做好了', { timeout: 30_000 })
    await expect(rbar).toHaveAttribute('data-state', 'ok')
    await expect(rbar.locator('.sag-hd')).toHaveText('1 个子 Agent 已完成')
    await shotPart(ai, 'after-reading-done')
  } finally {
    await run.close()
    fake.done()
  }
})


const git = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, ...args], { encoding: 'utf8' }).trim()

test('子 Agent 在跑时用户在笔记里打字：用户的字照常自动提交（不挂 AI）；子 Agent 做完它的提交里只有它的文件；撤销这次 AI 改动，用户打的字一个不少', async () => {
  test.setTimeout(150_000)
  const fake = fakeHome()
  // 自动提交每 10「分钟」，测试里一分钟 200 毫秒（2 秒一回）
  const run = await launch(files, { ...fake.env, CN_MINUTE_MS: '200' })
  const { page } = run
  try {
    await openNote(page, '随手记')
    await openAi(page)
    await ask(page, '派子 Agent：信号页｜学习笔记/信号页.html｜12000')
    await expect(msgs(page).last().locator('.txt')).toContainText('派出去了', { timeout: 15_000 })
    await expect(bar(page)).toHaveAttribute('data-state', 'run')
    // 子 Agent 还在跑，它的页面已经写进库里了
    await expect.poll(() => existsSync(join(run.vault, '学习笔记/信号页.html')), { timeout: 10_000 }).toBe(true)
    // 用户在编辑器里打字（软件自己存）
    await pane(page).locator('.cm-content').click()
    await page.keyboard.press('Meta+ArrowDown')
    await page.keyboard.type('用户在子 Agent 跑时打的字')
    await expect.poll(() => editorText(page)).toContain('用户在子 Agent 跑时打的字')
    await waitSaved(page)
    // 自动提交照常把用户的字提交了：说明不挂 AI，里面没有子 Agent 的页面；子 Agent 的页面还没提交
    await expect.poll(() => git(run.vault, 'log', '-1', '--format=%s'), { timeout: 20_000 }).toMatch(/随手记/)
    expect(git(run.vault, 'log', '-1', '--format=%s')).not.toMatch(/^AI：/)
    expect(git(run.vault, 'show', '--name-only', '--format=', 'HEAD').trim()).toBe('随手记.md')
    expect(git(run.vault, 'status', '--porcelain')).toContain('学习笔记/')
    expect(await bar(page).getAttribute('data-state')).toBe('run')
    // 做完：它的那次提交里只有它的页面
    await expect(msgs(page).last().locator('.txt')).toContainText('「信号页」做好了', { timeout: 30_000 })
    await expect.poll(() => git(run.vault, 'log', '-1', '--format=%s'), { timeout: 15_000 }).toBe('AI：子 Agent「信号页」')
    expect(git(run.vault, 'show', '--name-only', '--format=', 'HEAD').trim()).toBe('学习笔记/信号页.html')
    // 报完的那条下面是「已修改 · 撤销」；撤销：页面没了，用户打的字还在
    const change = msgs(page).last().getByTestId('ai-change')
    await expect(change).toBeVisible({ timeout: 10_000 })
    await shotPart(chat(page), 'after-agent-commit')
    await change.getByRole('button', { name: '撤销' }).click()
    await expect(change).toContainText('已撤销', { timeout: 15_000 })
    expect(existsSync(join(run.vault, '学习笔记/信号页.html'))).toBe(false)
    expect(readFileSync(join(run.vault, '随手记.md'), 'utf8')).toContain('用户在子 Agent 跑时打的字')
    await expect.poll(() => editorText(page)).toContain('用户在子 Agent 跑时打的字')
  } finally {
    await run.close()
    fake.done()
  }
})

test('子 Agent 在跑时关掉全能模式再问「在库里新建一篇」：这一问另起一个只读的 Claude Code 进程答（不进还开着全能的那个），子 Agent 照跑完', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const run = await launch(files, fake.env)
  const { page } = run
  try {
    await openNote(page, '随手记')
    await openAi(page)
    await ask(page, '派子 Agent：长页面｜学习笔记/长页面.html｜6000')
    await expect(msgs(page).last().locator('.txt')).toContainText('派出去了', { timeout: 15_000 })
    await expect(bar(page)).toHaveAttribute('data-state', 'run')
    const omni = chat(page).getByTestId('ai-omni').getByRole('switch', { name: '全能模式' })
    await omni.click()
    await expect(omni).toHaveAttribute('aria-checked', 'false')
    await ask(page, '在库里新建一篇')
    await expect(msgs(page).last().locator('.txt')).toContainText('这是假 Claude Code', { timeout: 15_000 })
    // 这一问的进程：只读（dontAsk、只给 Read Glob Grep 和我们的工具），接着同一段会话；全能的那个只留给子 Agent
    const runs = fake.log().filter((a) => a.includes('-p') && !a.includes('--session-id')) // （垫底的那次带 --session-id，不算问话，task-42rth）
    expect(runs.length).toBe(2)
    const last = runs.at(-1)!
    expect(last[last.indexOf('--permission-mode') + 1]).toBe('dontAsk')
    // 跟着这台电脑走（task-yt3kj，假家目录）：关着时也读用户的技能（只读的几样加 Skill）
    expect(last[last.indexOf('--tools') + 1]).toBe('Read,Glob,Grep,Skill')
    expect(last).toContain('--resume')
    expect(await bar(page).getAttribute('data-state')).toBe('run')
    // 子 Agent 照派它时的权限跑完、报一条
    await expect(msgs(page).last().locator('.txt')).toContainText('「长页面」做好了', { timeout: 30_000 })
    await expect(bar(page)).toHaveAttribute('data-state', 'ok')
  } finally {
    await run.close()
    fake.done()
  }
})

test('子 Agent 在两问之间调库里的工具（新建一篇笔记）：能成，那篇算进它的那次提交', async () => {
  test.setTimeout(120_000)
  const fake = fakeHome()
  const run = await launch(files, fake.env)
  const { page } = run
  try {
    await openNote(page, '随手记')
    await openAi(page)
    await ask(page, '派子 Agent：工具页｜学习笔记/工具页.html｜4000｜工具')
    await expect(msgs(page).last().locator('.txt')).toContainText('派出去了', { timeout: 15_000 })
    await sendBack(page)
    await expect(msgs(page).last().locator('.txt')).toContainText('「工具页」做好了', { timeout: 30_000 })
    expect(existsSync(join(run.vault, '学习笔记/工具页 笔记.md'))).toBe(true)
    await expect.poll(() => git(run.vault, 'log', '-1', '--format=%s'), { timeout: 15_000 }).toBe('AI：子 Agent「工具页」')
    expect(git(run.vault, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort()).toEqual(['学习笔记/工具页 笔记.md', '学习笔记/工具页.html'])
  } finally {
    await run.close()
    fake.done()
  }
})

/** 关掉再用同一个库、同一个设置目录开（同 ai-note-doc.spec.ts） */
async function reopen(run: Running, env: Record<string, string>): Promise<{ page: Page; close(): Promise<void> }> {
  await run.close({ keep: true })
  const root = dirname(run.vault)
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [join(__dirname, '../out/main/index.js')],
    env: { ...testEnv(), CN_VAULT: run.vault, CN_USER_DATA: run.userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: run.trash, CN_ICLOUD_CONTAINER: join(root, 'icloud'), ...env },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
  return {
    page,
    async close() {
      await app.close()
      rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}
