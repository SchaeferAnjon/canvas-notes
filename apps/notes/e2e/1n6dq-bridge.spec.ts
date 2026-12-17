// 课件桥（task-1n6dq 第二期 A 路，设计页「技能联动」第 4 节）：
// 1. 存储为技能时「课件桥」默认开 → 技能里多 templates/bridge.js 和「课件桥」那一节 → 从 / 用这个技能派子 Agent 做课件 → 打开（技能做的，不问）→
//    第 2 步「问 AI」→ 右栏 AI 问的那句下面挂「课件 · 第 2 步「标题」」→「记录到笔记」记进对应那篇的「先猜再跑」一节、一次提交 → 底部「撤销」拿掉；读同一个文件夹的数据；
// 2. 不是技能做的 HTML：页顶问一次，「拒绝」后按钮是「拷贝问题」、硬发的消息回 error；「允许」后能问、能读文件夹；记在库里，重开不再问；
// 3. 单开课件（无头 Chromium，不在画布笔记里）：0.4 秒没人回，按钮是「拷贝问题」，拷的是「《课件》第 N 步「标题」：问题」和文件路径。
// 走假的 Claude Code（packages/ai-engines/test/fixtures/fake-cli.mjs），全局技能文件夹、家目录都是临时目录，绝不碰真的 ~/.claude。
// 截图：CN_SHOTS=<目录> [CN_SHOT_TONE=dark]；修前（CN_E2E_MAIN 指开发版编好的那份）只截「打开课件」「存储为技能」「不是技能做的 HTML」三张
import { chromium, expect, type Frame, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { failDump, launch, leftView, vaultJson, openAi, openNote, restoreClipboard, type Running, saveClipboard, sendButton, tabOn } from './app'
import { parseSkillMd, skillMd, type Skill } from '../src/shared/skills'
import { withBridgeSection } from '../src/shared/course-bridge'

const SHOTS = process.env.CN_SHOTS
const TONE = process.env.CN_SHOT_TONE === 'dark' ? 'dark' : 'light'
const BEFORE = !!process.env.CN_E2E_MAIN
const TAG = BEFORE ? '修前' : '修后'
const FAKE = join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-cli.mjs')
const BRIDGE_JS = readFileSync(join(__dirname, '../src/shared/bridge.js'), 'utf8')
const COURSE_TPL = readFileSync(join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-course.html'), 'utf8')
const DIR = '课程/机器学习'
const NOTE = `${DIR}/线性回归 笔记.md`
const NOTE_TEXT = '# 线性回归 笔记\n\n最小二乘：让所有点到线的竖直距离平方和最小。\n\n## 读数据\n\n8 个点，x 是学习小时，y 是分数。\n\n## 先猜再跑\n\n先猜斜率，再跑 polyfit。\n\n## 自己算斜率\n\n还没做。\n'
const CSV = 'x,y\n1,52\n2,58\n3,61\n4,67\n5,70\n6,75\n7,79\n8,86\n'
const COURSE = `${DIR}/线性回归实验课件.html`

/** 照模板拼一份课件：head 里写什么、要不要带 bridge.js */
const course = (head: string, bridge = true) => COURSE_TPL.replace('{{HEAD}}', () => head).replace('{{BRIDGE}}', () => (bridge ? `<script>\n${BRIDGE_JS}</script>` : ''))

/** 临时家目录：~/.local/bin 里放假的 claude；全局技能文件夹在这个家目录里（CN_CLAUDE_SKILLS_DIR） */
function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), 'cn-bridge-home-'))
  const state = join(home, 'fake-state')
  mkdirSync(state)
  const bin = join(home, '.local/bin/claude')
  mkdirSync(dirname(bin), { recursive: true })
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" claude "$@"\n`)
  chmodSync(bin, 0o755)
  writeFileSync(join(state, 'claude.json'), '{}')
  const global = join(home, '.claude/skills')
  mkdirSync(global, { recursive: true })
  const env = { HOME: home, ZDOTDIR: home, SHELL: '/bin/zsh', PATH: '/usr/bin:/bin', CN_REAL_FIND: '1', CN_CLI_HOME_ONLY: '1', FAKE_CLI_STATE: state, CN_AI_FAKE: '', CN_CLAUDE_SKILLS_DIR: global }
  return { home, global, env }
}

const look = (v: string) => {
  const ud = join(dirname(v), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: TONE === 'dark' ? 'pine' : 'mint', frame: 'b' } }))
}
async function shot(run: Running, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  // 刚点过的按钮还在指针下面会浮出提示，挡住旁边的字：指针挪到右栏空白处（那里没有带提示的东西）
  await run.page.mouse.move(1200, 600)
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS, `${TAG}-${name}-${TONE}.png`), Buffer.from(b64, 'base64'))
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
const sheet = (page: Page) => page.getByRole('dialog', { name: '存储为技能' })
const readingAi = (page: Page) => page.locator('.reading-ai:not([hidden])')
const git = (vault: string, ...a: string[]) => execFileSync('git', a, { cwd: vault, encoding: 'utf8' }).trim()

async function ask(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
}
async function openFile(page: Page, name: string) {
  await page.keyboard.press('Meta+o')
  await page.getByRole('textbox', { name: '快速打开文件' }).fill(name)
  await page.keyboard.press('Enter')
  await expect(tabOn(page)).toHaveText(name)
}
/** 中间开着的那份 HTML 的小框（沙箱里，没有来源） */
async function frameOf(page: Page): Promise<Frame> {
  const h = page.locator('.htmlpane:not([hidden]) [data-testid="html-frame"]')
  await expect(h).toBeVisible()
  let fr: Frame | null = null
  await expect.poll(async () => !!(fr = await (await h.elementHandle())!.contentFrame()) && fr.url().startsWith('cn-file://'), { timeout: 15_000 }).toBe(true)
  return fr!
}
/** 页面自己往外发一条（课件桥的消息），等外面回的 error */
const forge = (fr: Frame, msg: object) =>
  fr.evaluate(
    (m) =>
      new Promise<string>((ok) => {
        addEventListener('message', (e) => e.data?.cn === 'error' && ok(String(e.data.message)))
        parent.postMessage(m, '*')
        setTimeout(() => ok('no reply'), 3000)
      }),
    msg,
  )

test.setTimeout(300_000)

test('存储为技能开着课件桥 → 用技能派子 Agent 做课件 → 打开直接能用：第 2 步问 AI、记录到笔记那一节、撤销；读同一个文件夹', async () => {
  const fake = fakeHome()
  const run = await launch({ [NOTE]: NOTE_TEXT, [`${DIR}/数据.csv`]: CSV }, fake.env, look)
  const { page, app, vault } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '线性回归 笔记')
    await openAi(page)
    // 子 Agent 先做一份（没有技能），从它那一行「存储为技能…」
    await ask(page, '派子 Agent：实验课件 · 线性回归｜课程/机器学习/草稿.html｜1200')
    await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toContainText('做好了', { timeout: 60_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
    const bar = chat(page).getByTestId('subagents')
    await bar.getByTestId('subagents-toggle').click()
    await bar.getByTestId('subagent-more').click()
    await page.getByRole('menuitem', { name: '存储为技能…' }).click()
    const d = sheet(page)
    await expect(d.locator('.sc-rule')).toHaveCount(3, { timeout: 30_000 })
    if (BEFORE) {
      await shot(run, '存储为技能')
      return
    }
    // 「课件桥」一行，默认开；技能文件夹里多 templates/bridge.js，SKILL.md 末尾多「课件桥」那一节
    const row = d.getByTestId('skill-bridge')
    await expect(row).toContainText('问 AI · 记录到笔记 · 读所在的文件夹')
    await expect(row.getByRole('switch', { name: '课件桥' })).toHaveAttribute('aria-checked', 'true')
    await expect(d.getByRole('tab', { name: 'templates/bridge.js' })).toBeVisible()
    await expect(d.getByTestId('skill-md')).toContainText('## 课件桥')
    await expect(d.getByTestId('skill-md')).toContainText('<meta name="canvas-notes-skill" content="lab-courseware@1">')
    await d.getByTestId('skill-bridge').scrollIntoViewIfNeeded()
    await shot(run, '存储为技能')
    // 关掉：那一节和文件都不见；再开回来
    await row.getByRole('switch', { name: '课件桥' }).click()
    await expect(d.getByTestId('skill-md')).not.toContainText('## 课件桥')
    await expect(d.getByRole('tab', { name: 'templates/bridge.js' })).toHaveCount(0)
    await row.getByRole('switch', { name: '课件桥' }).click()
    await d.getByRole('button', { name: /^保存/ }).click()
    await expect(d).toHaveCount(0)
    await expect(page.locator('.toast-cn')).toContainText('已保存技能「实验课件」')
    const dir = join(vault, '.claude/skills/lab-courseware')
    await expect.poll(() => readFileSync(join(dir, 'templates/bridge.js'), 'utf8')).toBe(BRIDGE_JS)
    const sk = parseSkillMd('lab-courseware', readFileSync(join(dir, 'SKILL.md'), 'utf8'))!
    expect(sk.meta.bridge).toBe(true)
    expect(sk.rest.some((r) => r.startsWith('## 课件桥'))).toBe(true)
    expect(git(vault, 'status', '--porcelain', '.claude')).toBe('')

    // 现状（没动 claudeArgs）：AI 对话里 Claude Code 自己读得到库里和全局文件夹里的技能
    await ask(page, '你能用哪些技能')
    await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toContainText('lab-courseware', { timeout: 30_000 })
    await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })

    // 从 / 用这个技能，补一句派子 Agent 做课件：照「课件桥」那一节写 <head>、放进 bridge.js；新出的 .html 在文件树里带「新」小点
    const n = await chat(page).getByTestId('ai-msg').count()
    await box(page).click()
    await box(page).pressSequentially('/实验课件 ')
    await box(page).pressSequentially('派子 Agent：线性回归实验课件｜课程/机器学习/线性回归实验课件.html｜800')
    await box(page).press('Enter')
    await expect.poll(() => chat(page).getByTestId('ai-msg').count(), { timeout: 30_000 }).toBeGreaterThan(n)
    await expect(chat(page).getByTestId('ai-msg').last().locator('.txt')).toContainText('做好了', { timeout: 60_000 })
    const html = readFileSync(join(vault, COURSE), 'utf8')
    expect(html).toContain('<meta name="canvas-notes-skill" content="lab-courseware@1">')
    expect(html).toContain('<meta name="来源" content="[[线性回归 笔记]]">')
    expect(html).toContain('<meta name="类型" content="实验课件">')
    await leftView(page, '文件')
    await expect(page.locator(`aside.side [role="treeitem"][data-path="${COURSE}"]`).getByTestId('ft-viz-new')).toBeVisible({ timeout: 15_000 })

    // 打开：技能做的，不问；三张卡片底下「问 AI」
    await openFile(page, '线性回归实验课件')
    const fr = await frameOf(page)
    await expect(fr.locator('.cnb-btn')).toHaveText(['问 AI', '问 AI', '问 AI'], { timeout: 10_000 })
    await expect(page.getByTestId('bridge-perm')).toHaveCount(0)
    await shot(run, '打开课件')

    // 第 2 步：点「问 AI」，卡里出小输入框，回车发送
    // 刚打开时按钮那一排会再画一次（软件那边回两次 hello），等画稳再点，不然按下和松开落在新旧两颗上
    await page.waitForTimeout(500)
    await fr.locator('#s2 .cnb-btn').click()
    await expect(fr.locator('#s2 .cnb-box textarea')).toBeFocused()
    await fr.locator('#s2 .cnb-box textarea').fill('k 为什么是 6.4？')
    await fr.locator('#s2 .cnb-box textarea').press('Enter')
    await expect(fr.locator('#s2 .cnb-said')).toHaveText('已发送到右栏 AI')
    // 右栏 AI：问的那句下面挂着「课件 · 第 2 步「标题」」（引用材料那一行，内容是那一步的字）
    const ai = readingAi(page)
    await expect(ai.getByText('k 为什么是 6.4？').first()).toBeVisible({ timeout: 15_000 })
    await expect(ai.getByText('线性回归实验课件 · 第 2 步「先猜再跑」').first()).toBeVisible()
    // 问题下面那行来源：只写课件和那一步，后面不挂空的「· 」
    await expect(ai.locator('.mat-rows .fni').last()).toHaveText('1线性回归实验课件 · 第 2 步「先猜再跑」')
    const acts = ai.getByTestId('reading-ans-acts').last()
    await expect(acts.getByRole('button', { name: '记录到笔记' })).toBeVisible({ timeout: 60_000 })
    // 没点之前不记
    expect(readFileSync(join(vault, NOTE), 'utf8')).toBe(NOTE_TEXT)
    await shot(run, '问AI')

    // 记录到笔记：记进课件对应的那篇（<head> 里的来源）、「先猜再跑」那一节末尾，一次提交；卡片上写「已记录到《…》」，底部提示带撤销
    const head0 = git(vault, 'rev-parse', 'HEAD')
    // 照笔记核对「记没记过」慢一点：记好以后才回来的是写进去以前的样子，按钮不能被它改回「记录到笔记」（真包上次次撞上，task-2fej8）
    await app.evaluate(({ ipcMain }) => {
      const all = (ipcMain as unknown as { _invokeHandlers: Map<string, (...x: unknown[]) => unknown> })._invokeHandlers
      const has = all.get('ainote:has')!
      const slow = { ms: 150, out: 0, last: 0 }
      ;(globalThis as unknown as { __has: typeof slow }).__has = slow
      all.set('ainote:has', async (...x) => {
        const { ms } = slow
        slow.out++
        const r = await has(...x)
        await new Promise((ok) => setTimeout(ok, ms))
        slow.out--
        slow.last = Date.now()
        return r
      })
    })
    await acts.getByRole('button', { name: '记录到笔记' }).click()
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8')).toContain('k 为什么是 6.4？')
    const noted = readFileSync(join(vault, NOTE), 'utf8')
    const at = noted.indexOf('k 为什么是 6.4？')
    expect(at).toBeGreaterThan(noted.indexOf('先猜斜率，再跑 polyfit。'))
    expect(at).toBeLessThan(noted.indexOf('## 自己算斜率'))
    expect(noted.replace(/\n\n### k 为什么是 6\.4？[\s\S]*?(?=\n\n## 自己算斜率)/, '')).toBe(NOTE_TEXT)
    expect(noted).toContain('\n> ① 线性回归实验课件 · 第 2 步「先猜再跑」\n')
    // 那排里「记录到笔记」换成「已记录到《…》」（原型），不再多一行「已记进」；写进文件以后还要提交一次，机器忙时要好几秒（同 ai-note-doc.spec 的 15 秒）
    await expect(acts.getByRole('button', { name: '已记录到《线性回归 笔记》' })).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(500)
    await expect(acts.getByRole('button', { name: '已记录到《线性回归 笔记》' })).toBeVisible()
    await expect(ai.getByTestId('ai-noted')).toHaveCount(0)
    await expect(fr.locator('#s2 .cnb-said')).toHaveText('已记录到《线性回归 笔记》')
    await expect(page.locator('.toast-cn')).toContainText('已记录到《线性回归 笔记》')
    await expect.poll(() => git(vault, 'rev-list', '--count', `${head0}..HEAD`)).toBe('1')
    expect(git(vault, 'log', '-1', '--format=%s')).toMatch(/^笔记：/)
    expect(git(vault, 'show', '--name-only', '--format=', 'HEAD')).toBe(NOTE)
    await shot(run, '记录到笔记')

    // 撤销：那几行拿掉，卡片上的字也去掉。撤销前先让它核对一次（库里有文件变了），读到的是还记着的样子，撤销完才回来
    await page.waitForTimeout(500)
    await app.evaluate(({ BrowserWindow }) => {
      ;(globalThis as unknown as { __has: { ms: number } }).__has.ms = 1500
      BrowserWindow.getAllWindows()[0]!.webContents.send('files:changed')
    })
    await page.waitForTimeout(200)
    await page.locator('.toast-cn').getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => readFileSync(join(vault, NOTE), 'utf8')).toBe(NOTE_TEXT)
    // 文件先改回去，提交完才告诉卡片（机器忙时提交要好几秒）
    await expect(fr.locator('#s2 .cnb-said')).toHaveText('', { timeout: 20_000 })
    await expect(acts.getByRole('button', { name: '记录到笔记' })).toBeVisible()
    // 撤销以前读的旧结果晚到，也不能把它标回「已记录」（后面一次核对会改回来，所以一直盯着，闪一下也算）
    await page.evaluate(() => {
      const w = window as unknown as { __again: number }
      w.__again = 0
      setInterval(() => {
        if ([...document.querySelectorAll('.reading-ai:not([hidden]) [data-testid="reading-ans-acts"] button')].some((b) => b.textContent?.includes('已记录到《'))) w.__again++
      }, 10)
    })
    // 等核对全部回来（一次核对先后问几篇，中间隔不到半秒）
    const quiet = () =>
      app.evaluate(() => {
        const { out, last } = (globalThis as unknown as { __has: { out: number; last: number } }).__has
        return !out && Date.now() - last > 500
      })
    await expect.poll(quiet, { timeout: 30_000 }).toBe(true)
    await expect(acts.getByRole('button', { name: '记录到笔记', exact: true })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __again: number }).__again)).toBe(0)
    await expect(fr.locator('#s2 .cnb-said')).toHaveText('')

    // 课件自己的脚本读同一个文件夹里的文件；别处、. 开头的读不到
    expect(await fr.evaluate(() => (window as unknown as { cnBridge: { read(n: string): Promise<string> } }).cnBridge.read('数据.csv'))).toBe(CSV)
    expect(await fr.evaluate(() => (window as unknown as { cnBridge: { read(n: string): Promise<string> } }).cnBridge.read('../../外面.md').then(() => 'read', (e: Error) => e.message))).toMatch(/unknown: read/)
    // 没写进能力的消息一律回 error
    expect(await forge(fr, { cn: 'write', id: 9, path: NOTE, text: 'x' })).toBe('unknown: write')
  } finally {
    await run.close()
  }
})

test('不是技能做的 HTML：页顶问一次；拒绝后是「拷贝问题」、硬发的回 error；允许后能问、能读文件夹；记在库里，重开不再问', async () => {
  const fake = fakeHome()
  const other = '课程/其他'
  const page1 = `${other}/外来课件.html`
  const page2 = `${other}/另一份.html`
  const run = await launch({ [NOTE]: NOTE_TEXT, [page1]: course('<meta name="类型" content="实验课件">', !BEFORE), [page2]: course('<meta name="类型" content="实验课件">', !BEFORE), [`${other}/数据.csv`]: CSV }, fake.env, look)
  const { page, app, vault } = run
  const clip = await saveClipboard(app)
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '线性回归 笔记')
    await openAi(page)
    await openFile(page, '外来课件')
    const fr = await frameOf(page)
    if (BEFORE) {
      // 修前：课件里没有课件桥，卡片底下什么都没有（只能框一块问、问这一屏）
      await expect(fr.locator('#s2')).toBeVisible({ timeout: 10_000 })
      await shot(run, '打开课件')
      return
    }
    await expect(fr.locator('.cnb-btn').first()).toBeVisible({ timeout: 10_000 })
    const perm = page.getByTestId('bridge-perm')
    await expect(perm).toBeVisible()
    await expect(perm).toContainText('这个网页想用画布笔记的 3 项能力')
    await expect(perm).toContainText('问 AI（会用你的 AI 额度） · 记录到笔记 · 读它所在的「课程 / 其他」文件夹。来源：不是由你的技能生成')
    // 没答应之前：页面里是「拷贝问题」，硬发「问 AI」回 error、右栏没有这一问
    await expect(fr.locator('.cnb-btn')).toHaveText(['拷贝问题', '拷贝问题', '拷贝问题'])
    expect(await forge(fr, { cn: 'ask', q: '偷偷问', n: 1, title: '读数据', card: 's1', text: '' })).toBe('no ask')
    await expect(readingAi(page).getByText('偷偷问')).toHaveCount(0)
    await shot(run, '不是技能做的')

    // 拒绝：条收起，记进库里一次提交；页面照常显示，按钮拷贝问题
    await perm.getByRole('button', { name: '拒绝' }).click()
    await expect(perm).toHaveCount(0)
    await expect.poll(() => vaultJson(vault, '.canvas-notes/课件桥.json'), { timeout: 20_000 }).toEqual({ [page1]: 'deny' })
    // 条一点就收起；写进库、提交在后面（机器忙时提交要好几秒）
    await expect.poll(() => git(vault, 'log', '-1', '--format=%s'), { timeout: 20_000 }).toBe('课件桥：拒绝「外来课件.html」')
    await fr.locator('#s2 .cnb-btn').click()
    await fr.locator('#s2 .cnb-box textarea').fill('k 为什么是 6.4？')
    await fr.locator('#s2 .cnb-box button').click()
    await expect(fr.locator('#s2 .cnb-said')).toHaveText('已拷贝问题')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`《线性回归实验课件》第 2 步「先猜再跑」：k 为什么是 6.4？\n文件：${join(vault, page1)}`)
    expect(await forge(fr, { cn: 'read', id: 1, name: '数据.csv' })).toBe('no folder')
    await shot(run, '拒绝以后')
    // 重新载入：记着拒绝，不再问
    await page.getByTestId('tab-acts').getByRole('button', { name: '重新载入' }).click()
    const fr2 = await frameOf(page)
    await expect(fr2.locator('.cnb-btn').first()).toHaveText('拷贝问题', { timeout: 10_000 })
    await expect(perm).toHaveCount(0)

    // 另一份：允许 → 三样都能用：问 AI 进右栏；读文件夹；没有对应的笔记，不给「记录到笔记」
    await openFile(page, '另一份')
    const fr3 = await frameOf(page)
    await expect(perm).toBeVisible()
    await perm.getByRole('button', { name: '允许' }).click()
    await expect(perm).toHaveCount(0)
    await expect(fr3.locator('.cnb-btn')).toHaveText(['问 AI', '问 AI', '问 AI'], { timeout: 20_000 })
    expect(JSON.parse(readFileSync(join(vault, '.canvas-notes/课件桥.json'), 'utf8'))).toEqual({ [page1]: 'deny', [page2]: 'allow' })
    expect(git(vault, 'log', '-1', '--format=%s')).toBe('课件桥：允许「另一份.html」')
    expect(await fr3.evaluate(() => (window as unknown as { cnBridge: { read(n?: string): Promise<string[]> } }).cnBridge.read())).toEqual(['另一份.html', '外来课件.html', '数据.csv'])
    await fr3.locator('#s1 .cnb-btn').click()
    await fr3.locator('#s1 .cnb-box textarea').fill('一共几个点？')
    await fr3.locator('#s1 .cnb-box textarea').press('Enter')
    const ai = readingAi(page)
    await expect(ai.getByText('线性回归实验课件 · 第 1 步「读数据」').first()).toBeVisible({ timeout: 15_000 })
    await expect(ai.getByTestId('reading-ans-acts').last()).toBeVisible({ timeout: 60_000 })
    await expect(ai.getByTestId('reading-ans-acts').last().getByRole('button', { name: '记录到笔记' })).toHaveCount(0)
    await shot(run, '允许以后')
  } finally {
    await restoreClipboard(app, clip)
    await run.close()
  }
})

test('单开课件（浏览器里，不在画布笔记里）：0.4 秒没人回，按钮是「拷贝问题」，拷的是课件、第几步、标题、问题和文件路径', async () => {
  test.skip(BEFORE, '修前没有 bridge.js')
  const dir = mkdtempSync(join(tmpdir(), 'cn-bridge-solo-'))
  const file = join(dir, '线性回归实验课件.html')
  writeFileSync(file, course('<meta name="类型" content="实验课件">\n<meta name="canvas-notes-skill" content="lab-courseware@1">'))
  const b = await chromium.launch()
  try {
    const ctx = await b.newContext({ viewport: { width: 1000, height: 800 } })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'])
    const p = await ctx.newPage()
    await p.goto('file://' + file)
    // 0.4 秒前还没画（等画布笔记回话）
    await expect(p.locator('.cnb-btn')).toHaveText(['拷贝问题', '拷贝问题', '拷贝问题'])
    await p.locator('#s2 .cnb-btn').click()
    await p.locator('#s2 .cnb-box textarea').fill('k 为什么是 6.4？')
    await p.locator('#s2 .cnb-box textarea').press('Enter')
    await expect(p.locator('#s2 .cnb-said')).toHaveText('已拷贝问题')
    await expect.poll(() => p.evaluate(() => navigator.clipboard.readText())).toBe(`《线性回归实验课件》第 2 步「先猜再跑」：k 为什么是 6.4？\n文件：${file}`)
    // 读文件夹：不在画布笔记里，没有这项能力
    expect(await p.evaluate(() => (window as unknown as { cnBridge: { read(n: string): Promise<string> } }).cnBridge.read('数据.csv').then(() => 'read', (e: Error) => e.message))).toBe('cnBridge: folder')
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      await p.locator('#s2').scrollIntoViewIfNeeded()
      await p.screenshot({ path: join(SHOTS, `修后-浏览器单开-${TONE}.png`) })
    }
  } finally {
    await b.close()
  }
})

test('设置 › 个性化 › 技能详情：「课件桥」开关，关了拿掉 SKILL.md 那一节、记一版，开回来放回 bridge.js', async () => {
  const fake = fakeHome()
  const sk: Skill = {
    slug: 'lab-courseware',
    name: '实验课件',
    description: '把课程笔记做成实验课件。',
    version: 1,
    enabled: true,
    steps: ['拆成 3 到 6 步', '每步先猜再跑'],
    checks: [],
    rest: withBridgeSection([], true, { slug: 'lab-courseware', name: '实验课件', version: 1 }),
    files: [{ path: 'templates/bridge.js' }],
    meta: { id: 'own-lab', where: ['doc'], write: 'beside', run: 'chat', bridge: true },
    extra: [],
  }
  const run = await launch({ [NOTE]: NOTE_TEXT, '.claude/skills/lab-courseware/SKILL.md': skillMd(sk), '.claude/skills/lab-courseware/templates/bridge.js': BRIDGE_JS }, fake.env, look)
  const { page, app, vault } = run
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await page.keyboard.press('Meta+,')
    const set = page.getByRole('dialog', { name: '设置' })
    await set.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
    await set.getByTestId('pz-skill').filter({ hasText: '实验课件' }).click()
    const detail = set.getByTestId('pz-skill-page')
    await expect(detail).toBeVisible()
    if (BEFORE) {
      await shot(run, '技能详情')
      return
    }
    const sw = detail.locator('[data-row="skillBridge"]').getByRole('switch', { name: '课件桥' })
    await expect(sw).toHaveAttribute('aria-checked', 'true')
    await expect(detail.locator('[data-row="skillBridge"]')).toContainText('问 AI · 记录到笔记 · 读所在的文件夹')
    await shot(run, '技能详情')
    const file = join(vault, '.claude/skills/lab-courseware/SKILL.md')
    await sw.click()
    await expect(page.getByText('已关闭「实验课件」的课件桥 · 记为 v2')).toBeVisible({ timeout: 20_000 })
    await expect.poll(() => parseSkillMd('lab-courseware', readFileSync(file, 'utf8'))?.meta.bridge).toBeUndefined()
    expect(readFileSync(file, 'utf8')).not.toContain('## 课件桥')
    await expect(sw).toHaveAttribute('aria-checked', 'false')
    await sw.click()
    await expect(page.getByText('已开启「实验课件」的课件桥 · 记为 v3')).toBeVisible({ timeout: 20_000 })
    await expect.poll(() => readFileSync(file, 'utf8')).toContain('<meta name="canvas-notes-skill" content="lab-courseware@3">')
    expect(readFileSync(join(vault, '.claude/skills/lab-courseware/templates/bridge.js'), 'utf8')).toBe(BRIDGE_JS)
    expect(git(vault, 'status', '--porcelain')).toBe('')
  } catch (e) {
    await failDump(run)
    throw e
  } finally {
    await run.close()
  }
})
